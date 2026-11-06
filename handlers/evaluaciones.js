// handlers/evaluaciones.js - Progreso, asignaciones, casos y quiz
import { ok, err } from './lib.js';

export async function handleProgress(request, env, session) {
    const { userId, rol, proyectoId } = session;

    if (request.method === 'GET') {
        if (!proyectoId) {
            const url = new URL(request.url);
            const proyectoFilter = url.searchParams.get('proyecto_id');
            let q = `SELECT u.id, u.nombre, u.correo, u.proyecto_id, p.nombre AS proyecto_nombre,
                            COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS correctas,
                            (SELECT COUNT(*) FROM bloque_pregunta WHERE activo = 1) AS total
                     FROM seguridad_usuario u
                     LEFT JOIN proyecto p ON p.id = u.proyecto_id
                     LEFT JOIN bloque_progreso pr ON pr.usuario_id = u.id
                     JOIN seguridad_rol r ON r.id = u.rol_id
                     WHERE r.id != 1`;
            const params = [];
            if (proyectoFilter) { q += ' AND u.proyecto_id = ?'; params.push(Number(proyectoFilter)); }
            q += ' GROUP BY u.id ORDER BY u.nombre';
            const rows = await env.DB.prepare(q).bind(...params).all();
            return ok({ progreso_global: rows.results });
        }

        if (proyectoId) {
            const rows = await env.DB.prepare(
                `SELECT u.id, u.nombre, u.correo,
                        COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS correctas,
                        (SELECT COUNT(*) FROM bloque_pregunta WHERE activo = 1) AS total
                 FROM seguridad_usuario u
                 LEFT JOIN bloque_progreso pr ON pr.usuario_id = u.id
                 JOIN seguridad_rol r ON r.id = u.rol_id
                 WHERE u.proyecto_id = ? AND r.id != 1 AND u.activo = 1
                 GROUP BY u.id ORDER BY u.nombre`
            ).bind(proyectoId).all();
            return ok({ progreso_equipo: rows.results });
        }

        const rows = await env.DB.prepare(
            `SELECT pr.pregunta_id, pr.respuesta, pr.correcto, pr.intentos, pr.completado_en,
                    p.texto, p.tipo, p.bloque_id, b.titulo AS bloque_titulo
             FROM bloque_progreso pr
             JOIN bloque_pregunta p ON p.id = pr.pregunta_id
             JOIN bloque b ON b.id = p.bloque_id
             WHERE pr.usuario_id = ?
             ORDER BY b.orden, p.orden`
        ).bind(userId).all();
        const totalPreguntas = await env.DB.prepare('SELECT COUNT(*) AS c FROM bloque_pregunta WHERE activo = 1').first();
        const correctas = rows.results.filter(r => r.correcto).length;
        const porcentaje = totalPreguntas?.c > 0 ? Math.round((correctas / totalPreguntas.c) * 100) : 0;
        return ok({ progreso: rows.results, resumen: { correctas, total: totalPreguntas?.c ?? 0, porcentaje } });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { pregunta_id, respuesta } = body;
        if (!pregunta_id || respuesta === undefined) return err('pregunta_id y respuesta son requeridos');

        const pregunta = await env.DB.prepare(
            'SELECT respuesta_correcta FROM bloque_pregunta WHERE id = ? AND activo = 1 LIMIT 1'
        ).bind(Number(pregunta_id)).first();
        if (!pregunta) return err('Pregunta no encontrada', 404);

        const correcto = Number(respuesta) === Number(pregunta.respuesta_correcta) ? 1 : 0;

        const existing = await env.DB.prepare(
            'SELECT intentos FROM bloque_progreso WHERE usuario_id = ? AND pregunta_id = ? LIMIT 1'
        ).bind(userId, Number(pregunta_id)).first();

        if (existing) {
            await env.DB.prepare(
                `UPDATE bloque_progreso SET respuesta = ?, correcto = ?, intentos = intentos + 1,
                 completado_en = CASE WHEN ? = 1 THEN datetime('now', '-6 hours') ELSE completado_en END
                 WHERE usuario_id = ? AND pregunta_id = ?`
            ).bind(String(respuesta), correcto, correcto, userId, Number(pregunta_id)).run();
        } else {
            await env.DB.prepare(
                `INSERT INTO bloque_progreso (usuario_id, pregunta_id, respuesta, correcto, intentos, completado_en)
                 VALUES (?, ?, ?, ?, 1, CASE WHEN ? = 1 THEN datetime('now', '-6 hours') ELSE NULL END)`
            ).bind(userId, Number(pregunta_id), String(respuesta), correcto, correcto).run();
        }

        return ok({ correcto: correcto === 1, mensaje: correcto ? 'Correcto!' : 'Incorrecto, intenta de nuevo.' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleAsignaciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('No autorizado', 401);

    const usuario = await env.DB.prepare(
        `SELECT proyecto_id FROM seguridad_usuario WHERE id = ?`
    ).bind(session.userId).first();

    if (!usuario?.proyecto_id) return ok({ bloques: [] });

    const bloques = await env.DB.prepare(
        `SELECT b.id, b.titulo, b.descripcion, b.orden,
                (SELECT COUNT(*) FROM bloque_caso bc WHERE bc.bloque_id = b.id AND bc.activo = 1) AS total_casos,
                (SELECT COUNT(*) FROM bloque_caso_respuesta bcr
                 JOIN bloque_caso bc ON bc.id = bcr.caso_id
                 WHERE bc.bloque_id = b.id AND bcr.usuario_id = ?) AS casos_completados,
                (SELECT COUNT(*) FROM bloque_pregunta bp WHERE bp.bloque_id = b.id AND bp.activo = 1) AS total_preguntas,
                (SELECT COUNT(*) FROM bloque_quiz_intento qi WHERE qi.bloque_id = b.id AND qi.usuario_id = ?) AS quiz_intentado,
                (SELECT nota FROM bloque_quiz_intento qi WHERE qi.bloque_id = b.id AND qi.usuario_id = ?) AS quiz_nota
         FROM bloque b
         WHERE b.proyecto_id = ? AND b.activo = 1
         ORDER BY b.orden, b.titulo`
    ).bind(session.userId, session.userId, session.userId, usuario.proyecto_id).all();

    return ok({ bloques: bloques.results });
}

export async function handleAsignacionDetalle(request, env, session, bloqueId) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('No autorizado', 401);

    const bloque = await env.DB.prepare(
        `SELECT id, titulo, descripcion FROM bloque WHERE id = ? AND activo = 1`
    ).bind(bloqueId).first();
    if (!bloque) return err('Bloque no encontrado', 404);

    const [casosRows, preguntasRows, quizIntento] = await Promise.all([
        env.DB.prepare(
            `SELECT c.id, c.titulo, c.contexto, c.contenido, c.tiempo_min, c.pregunta_final, c.orden,
                    bcr.respuesta AS respuesta_usuario, bcr.creado_en AS respondido_en
             FROM bloque_caso c
             LEFT JOIN bloque_caso_respuesta bcr ON bcr.caso_id = c.id AND bcr.usuario_id = ?
             WHERE c.bloque_id = ? AND c.activo = 1
             ORDER BY c.orden, c.titulo`
        ).bind(session.userId, bloqueId).all(),
        env.DB.prepare(
            `SELECT id, texto, tipo, opciones, orden FROM bloque_pregunta
             WHERE bloque_id = ? AND activo = 1 ORDER BY orden, id`
        ).bind(bloqueId).all(),
        env.DB.prepare(
            `SELECT qi.id, qi.correctas, qi.total, qi.nota, qi.creado_en,
                    qr.pregunta_id, qr.respuesta_dada, qr.correcto
             FROM bloque_quiz_intento qi
             LEFT JOIN bloque_quiz_respuesta qr ON qr.intento_id = qi.id
             WHERE qi.bloque_id = ? AND qi.usuario_id = ?`
        ).bind(bloqueId, session.userId).all(),
    ]);

    const preguntas = preguntasRows.results.map(p => ({
        ...p,
        opciones: JSON.parse(p.opciones || '[]'),
    }));

    let quizResultado = null;
    if (quizIntento.results.length > 0) {
        const primer = quizIntento.results[0];
        const respuestasPorPregunta = {};
        for (const r of quizIntento.results) {
            if (r.pregunta_id != null) {
                respuestasPorPregunta[r.pregunta_id] = {
                    respuesta_dada: r.respuesta_dada,
                    correcto: r.correcto === 1,
                };
            }
        }
        quizResultado = {
            correctas: primer.correctas,
            total: primer.total,
            nota: primer.nota,
            creado_en: primer.creado_en,
            respuestas: respuestasPorPregunta,
        };
    }

    // Para el quiz ya respondido, anotar respuestas correctas y explicaciones
    let preguntasConDetalle = preguntas;
    if (quizResultado) {
        const preguntasCompletas = await env.DB.prepare(
            `SELECT id, respuesta_correcta, explicacion FROM bloque_pregunta WHERE bloque_id = ? AND activo = 1`
        ).bind(bloqueId).all();
        const detalleMap = {};
        for (const p of preguntasCompletas.results) detalleMap[p.id] = p;
        preguntasConDetalle = preguntas.map(p => ({
            ...p,
            respuesta_correcta: detalleMap[p.id]?.respuesta_correcta,
            explicacion: detalleMap[p.id]?.explicacion ?? '',
        }));
    }

    return ok({
        bloque,
        casos: casosRows.results,
        preguntas: preguntasConDetalle,
        quiz_resultado: quizResultado,
    });
}

export async function handleCasoRespuesta(request, env, session) {
    if (!session.userId) return err('No autorizado', 401);

    const url = new URL(request.url);
    const casoId = url.searchParams.get('caso_id') ? Number(url.searchParams.get('caso_id')) : null;

    if (request.method === 'GET') {
        if (!casoId) return err('caso_id es requerido');
        const row = await env.DB.prepare(
            `SELECT respuesta, creado_en FROM bloque_caso_respuesta WHERE usuario_id = ? AND caso_id = ?`
        ).bind(session.userId, casoId).first();
        return ok({ respuesta: row ?? null });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { caso_id, respuesta } = body;
        if (!caso_id || !respuesta) return err('caso_id y respuesta son requeridos');
        const existing = await env.DB.prepare(
            `SELECT id FROM bloque_caso_respuesta WHERE usuario_id = ? AND caso_id = ?`
        ).bind(session.userId, Number(caso_id)).first();
        if (existing) return err('Ya respondiste este caso', 409);
        await env.DB.prepare(
            `INSERT INTO bloque_caso_respuesta (usuario_id, caso_id, respuesta, creado_en)
             VALUES (?, ?, ?, datetime('now', '-6 hours'))`
        ).bind(session.userId, Number(caso_id), respuesta).run();
        return ok({ message: 'Respuesta guardada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleQuizSubmit(request, env, session) {
    if (!session.userId) return err('No autorizado', 401);

    const url = new URL(request.url);
    const bloqueId = url.searchParams.get('bloque_id') ? Number(url.searchParams.get('bloque_id')) : null;

    if (request.method === 'GET') {
        if (!bloqueId) return err('bloque_id es requerido');
        const intento = await env.DB.prepare(
            `SELECT id, correctas, total, nota, creado_en FROM bloque_quiz_intento WHERE usuario_id = ? AND bloque_id = ?`
        ).bind(session.userId, bloqueId).first();
        if (!intento) return ok({ intento: null });
        const respuestas = await env.DB.prepare(
            `SELECT qr.pregunta_id, qr.respuesta_dada, qr.correcto,
                    bp.texto, bp.respuesta_correcta, bp.explicacion, bp.opciones
             FROM bloque_quiz_respuesta qr
             JOIN bloque_pregunta bp ON bp.id = qr.pregunta_id
             WHERE qr.intento_id = ?`
        ).bind(intento.id).all();
        return ok({
            intento: {
                ...intento,
                respuestas: respuestas.results.map(r => ({
                    ...r,
                    opciones: JSON.parse(r.opciones || '[]'),
                })),
            },
        });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { bloque_id, respuestas } = body;
        if (!bloque_id || !Array.isArray(respuestas)) return err('bloque_id y respuestas son requeridos');

        const existing = await env.DB.prepare(
            `SELECT id FROM bloque_quiz_intento WHERE usuario_id = ? AND bloque_id = ?`
        ).bind(session.userId, Number(bloque_id)).first();
        if (existing) return err('Ya completaste este quiz', 409);

        const preguntasRows = await env.DB.prepare(
            `SELECT id, respuesta_correcta, explicacion, texto, opciones FROM bloque_pregunta WHERE bloque_id = ? AND activo = 1`
        ).bind(Number(bloque_id)).all();
        const preguntas = preguntasRows.results;
        const total = preguntas.length;
        if (total === 0) return err('El bloque no tiene preguntas');

        const correctaMap = {};
        for (const p of preguntas) correctaMap[p.id] = p;

        let correctas = 0;
        const detalles = [];
        for (const r of respuestas) {
            const pregunta = correctaMap[r.pregunta_id];
            if (!pregunta) continue;
            const esCorrecto = Number(r.respuesta_dada) === Number(pregunta.respuesta_correcta) ? 1 : 0;
            if (esCorrecto) correctas++;
            detalles.push({
                pregunta_id: r.pregunta_id,
                respuesta_dada: String(r.respuesta_dada),
                correcto: esCorrecto,
            });
        }

        const nota = total > 0 ? Math.round((correctas / total) * 100) / 100 : 0;

        const intentoResult = await env.DB.prepare(
            `INSERT INTO bloque_quiz_intento (usuario_id, bloque_id, correctas, total, nota, creado_en)
             VALUES (?, ?, ?, ?, ?, datetime('now', '-6 hours'))`
        ).bind(session.userId, Number(bloque_id), correctas, total, nota).run();

        const intentoId = intentoResult.meta.last_row_id;

        await env.DB.batch(
            detalles.map(d =>
                env.DB.prepare(
                    `INSERT INTO bloque_quiz_respuesta (intento_id, pregunta_id, respuesta_dada, correcto)
                     VALUES (?, ?, ?, ?)`
                ).bind(intentoId, d.pregunta_id, d.respuesta_dada, d.correcto)
            )
        );

        const resultado = detalles.map(d => {
            const p = correctaMap[d.pregunta_id];
            return {
                pregunta_id: d.pregunta_id,
                texto: p?.texto ?? '',
                respuesta_dada: d.respuesta_dada,
                correcto: d.correcto === 1,
                respuesta_correcta: p?.respuesta_correcta ?? '',
                explicacion: p?.explicacion ?? '',
                opciones: JSON.parse(p?.opciones || '[]'),
            };
        });

        return ok({
            correctas,
            total,
            nota: Math.round(nota * 100),
            resultado,
        }, 201);
    }

    return err('Method Not Allowed', 405);
}
