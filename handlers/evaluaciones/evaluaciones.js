// handlers/evaluaciones.js - Progreso, asignaciones, casos y quiz
import { ok, err, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, transaccion, expresion, ejecutar } from '../db/sql.js';

export async function handleProgress(request, env, session) {
    const { userId, rol, rolId } = session;

    // El rol decide el alcance: si no exige proyecto, ve todo (vista global);
    // si lo exige, solo su(s) proyecto(s) asignados en Asignar proyectos
    // (ninguno si no tiene ninguno asignado).
    const rolRow = rolId ? await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('requiere_proyecto').condicion('id = ?', rolId).obtenerUno() : null;
    const requiereProyecto = !!rolRow?.requiere_proyecto;
    let misProyectos = [];
    if (requiereProyecto) {
        const asign = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto').columnas('proyecto_id').condicion('usuario_id = ?', userId).obtenerTodos();
        misProyectos = asign.map(a => a.proyecto_id);
    }

    if (request.method === 'GET') {
        if (!requiereProyecto) {
            const url = new URL(request.url);
            const proyectoFilter = url.searchParams.get('proyecto_id');
            const consulta = new ConsultaSQL(env.DB, 'seguridad_usuario u')
                .columnas('u.id', 'u.nombre', 'u.correo',
                          'COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS correctas',
                          '(SELECT COUNT(*) FROM bloque_pregunta WHERE activo = 1) AS total')
                .unir('LEFT', 'X_bloque_progreso pr', 'pr.usuario_id = u.id')
                .unir('INNER', 'seguridad_rol r', 'r.id = u.rol_id')
                .condicion('r.id != 1')
                .agruparPor('u.id')
                .ordenarPor('u.nombre');
            if (proyectoFilter) {
                consulta.unir('INNER', 'seguridad_usuario_x_proyecto uxp_f', 'uxp_f.usuario_id = u.id AND uxp_f.proyecto_id = ?', Number(proyectoFilter));
            }
            const rows = await consulta.obtenerTodos();
            return ok({ progreso_global: rows });
        }

        if (!misProyectos.length) return ok({ progreso_equipo: [] });
        {
            const placeholders = misProyectos.map(() => '?').join(',');
            const rows = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
                .columnas('u.id', 'u.nombre', 'u.correo',
                          'COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS correctas',
                          '(SELECT COUNT(*) FROM bloque_pregunta WHERE activo = 1) AS total')
                .unir('INNER', 'seguridad_usuario_x_proyecto uxp', 'uxp.usuario_id = u.id')
                .unir('LEFT', 'X_bloque_progreso pr', 'pr.usuario_id = u.id')
                .unir('INNER', 'seguridad_rol r', 'r.id = u.rol_id')
                .condicion(`uxp.proyecto_id IN (${placeholders})`, misProyectos)
                .condicion('r.id != 1')
                .condicion('u.activo = 1')
                .agruparPor('u.id')
                .ordenarPor('u.nombre')
                .obtenerTodos();
            return ok({ progreso_equipo: rows });
        }

        const rows = await new ConsultaSQL(env.DB, 'X_bloque_progreso pr')
            .columnas('pr.pregunta_id', 'pr.respuesta', 'pr.correcto', 'pr.intentos', 'pr.completado_en',
                      'p.pregunta', 'p.tipo', 'p.bloque_id', 'b.titulo AS bloque_titulo')
            .unir('INNER', 'bloque_pregunta p', 'p.id = pr.pregunta_id')
            .unir('INNER', 'bloque b', 'b.id = p.bloque_id')
            .condicion('pr.usuario_id = ?', userId)
            .ordenarPor('b.orden, p.orden')
            .obtenerTodos();
        const totalPreguntas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno();
        const correctas = rows.filter(r => r.correcto).length;
        const porcentaje = totalPreguntas?.c > 0 ? Math.round((correctas / totalPreguntas.c) * 100) : 0;
        return ok({ progreso: rows, resumen: { correctas, total: totalPreguntas?.c ?? 0, porcentaje } });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { pregunta_id, respuesta } = body;
        if (!pregunta_id || respuesta === undefined) return err('La pregunta y la respuesta son obligatorias');

        const pregunta = await new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('respuesta').condicion('id = ?', Number(pregunta_id)).condicion('activo = 1').obtenerUno();
        if (!pregunta) return err('Pregunta no encontrada', 404);

        const correcto = Number(respuesta) === Number(pregunta.respuesta) ? 1 : 0;

        const existing = await new ConsultaSQL(env.DB, 'X_bloque_progreso')
            .columnas('intentos').condicion('usuario_id = ?', userId).condicion('pregunta_id = ?', Number(pregunta_id)).obtenerUno();

        if (existing) {
            await ejecutar(env.DB,
                `UPDATE X_bloque_progreso SET respuesta = ?, correcto = ?, intentos = intentos + 1,
                 completado_en = CASE WHEN ? = 1 THEN ${AHORA_CR} ELSE completado_en END
                 WHERE usuario_id = ? AND pregunta_id = ?`,
                [String(respuesta), correcto, correcto, userId, Number(pregunta_id)], 'run');
        } else {
            await ejecutar(env.DB,
                `INSERT INTO X_bloque_progreso (usuario_id, pregunta_id, respuesta, correcto, intentos, completado_en)
                 VALUES (?, ?, ?, ?, 1, CASE WHEN ? = 1 THEN ${AHORA_CR} ELSE NULL END)`,
                [userId, Number(pregunta_id), String(respuesta), correcto, correcto], 'run');
        }

        return ok({ correcto: correcto === 1, mensaje: correcto ? 'Correcto!' : 'Incorrecto, intenta de nuevo.' });
    }

    return err('Method Not Allowed', 405);
}

async function obtenerBloquesDeProyecto(env, userId, proyectoId) {
    return ejecutar(env.DB,
        `SELECT b.id, b.titulo, b.descripcion, b.orden,
                (SELECT COUNT(*) FROM bloque_caso bc WHERE bc.bloque_id = b.id AND bc.activo = 1) AS total_casos,
                (SELECT COUNT(*) FROM X_bloque_caso_respuesta bcr
                 JOIN bloque_caso bc ON bc.id = bcr.caso_id
                 WHERE bc.bloque_id = b.id AND bcr.usuario_id = ?) AS casos_completados,
                (SELECT COUNT(*) FROM bloque_pregunta bp WHERE bp.bloque_id = b.id AND bp.activo = 1) AS total_preguntas,
                (SELECT COUNT(*) FROM X_bloque_quiz_intento qi WHERE qi.bloque_id = b.id AND qi.usuario_id = ?) AS quiz_intentado,
                (SELECT nota FROM X_bloque_quiz_intento qi WHERE qi.bloque_id = b.id AND qi.usuario_id = ?) AS quiz_nota
         FROM bloque b
         WHERE b.proyecto_id = ? AND b.activo = 1
         ORDER BY b.orden, b.titulo`,
        [userId, userId, userId, proyectoId], 'all');
}

export async function handleAsignaciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const usuario = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('r.requiere_proyecto')
        .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
        .condicion('u.id = ?', session.userId).obtenerUno();

    // El rol decide el alcance: si no requiere proyecto, se ven todos los
    // proyectos activos; si lo requiere (o el usuario no tiene rol), solo los
    // proyectos que tenga asignados en Asignar proyectos (ninguno si no
    // tiene ninguno asignado).
    let proyectos;
    if (usuario?.requiere_proyecto === 0) {
        proyectos = await new ConsultaSQL(env.DB, 'proyecto')
            .columnas('id', 'nombre')
            .condicion('activo = 1')
            .ordenarPor('nombre')
            .obtenerTodos();
    } else {
        proyectos = await new ConsultaSQL(env.DB, 'proyecto p')
            .columnas('p.id', 'p.nombre')
            .unir('INNER', 'seguridad_usuario_x_proyecto uxp', 'uxp.proyecto_id = p.id')
            .condicion('uxp.usuario_id = ?', session.userId)
            .condicion('p.activo = 1')
            .ordenarPor('p.nombre')
            .obtenerTodos();
    }

    const resultado = [];
    for (const p of proyectos) {
        // Un bloque sin casos ni preguntas no tiene nada que el usuario pueda
        // responder, así que no se le asigna (se oculta de Asignaciones).
        const bloques = (await obtenerBloquesDeProyecto(env, session.userId, p.id))
            .filter(b => (b.total_casos || 0) > 0 || (b.total_preguntas || 0) > 0);
        resultado.push({ proyecto: { id: p.id, nombre: p.nombre }, bloques });
    }

    return ok({ proyectos: resultado });
}

export async function handleAsignacionDetalle(request, env, session, bloqueId) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const bloque = await new ConsultaSQL(env.DB, 'bloque')
        .columnas('id', 'titulo', 'descripcion').condicion('id = ?', bloqueId).condicion('activo = 1').obtenerUno();
    if (!bloque) return err('Bloque no encontrado', 404);

    const [casosRows, preguntasRows, quizIntentoRows] = await Promise.all([
        new ConsultaSQL(env.DB, 'bloque_caso c')
            .columnas('c.id', 'c.titulo', 'c.contexto', 'c.detalle', 'c.tiempo', 'c.reflexion', 'c.orden',
                      'bcr.respuesta AS respuesta_usuario', 'bcr.creado_en AS respondido_en')
            .unir('LEFT', 'X_bloque_caso_respuesta bcr', 'bcr.caso_id = c.id AND bcr.usuario_id = ?', session.userId)
            .condicion('c.bloque_id = ?', bloqueId).condicion('c.activo = 1')
            .ordenarPor('c.orden, c.titulo')
            .obtenerTodos(),
        new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('id', 'pregunta', 'tipo', 'opciones', 'orden')
            .condicion('bloque_id = ?', bloqueId).condicion('activo = 1')
            .ordenarPor('orden, id')
            .obtenerTodos(),
        new ConsultaSQL(env.DB, 'X_bloque_quiz_intento qi')
            .columnas('qi.id', 'qi.correctas', 'qi.total', 'qi.nota', 'qi.creado_en',
                      'qr.pregunta_id', 'qr.respuesta_dada', 'qr.correcto')
            .unir('LEFT', 'X_bloque_quiz_respuesta qr', 'qr.intento_id = qi.id')
            .condicion('qi.bloque_id = ?', bloqueId).condicion('qi.usuario_id = ?', session.userId)
            .obtenerTodos(),
    ]);

    const preguntas = preguntasRows.map(p => ({ ...p, opciones: JSON.parse(p.opciones || '[]') }));

    let quizResultado = null;
    if (quizIntentoRows.length > 0) {
        const primer = quizIntentoRows[0];
        const respuestasPorPregunta = {};
        for (const r of quizIntentoRows) {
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
        const preguntasCompletas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('id', 'respuesta', 'detalle')
            .condicion('bloque_id = ?', bloqueId).condicion('activo = 1')
            .obtenerTodos();
        const detalleMap = {};
        for (const p of preguntasCompletas) detalleMap[p.id] = p;
        preguntasConDetalle = preguntas.map(p => ({
            ...p,
            respuesta: detalleMap[p.id]?.respuesta,
            detalle: detalleMap[p.id]?.detalle ?? '',
        }));
    }

    return ok({
        bloque,
        casos: casosRows,
        preguntas: preguntasConDetalle,
        quiz_resultado: quizResultado,
    });
}

export async function handleCasoRespuesta(request, env, session) {
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const url = new URL(request.url);
    const casoId = url.searchParams.get('caso_id') ? Number(url.searchParams.get('caso_id')) : null;

    if (request.method === 'GET') {
        if (!casoId) return err('El caso es obligatorio');
        const row = await new ConsultaSQL(env.DB, 'X_bloque_caso_respuesta')
            .columnas('respuesta', 'creado_en')
            .condicion('usuario_id = ?', session.userId).condicion('caso_id = ?', casoId)
            .obtenerUno();
        return ok({ respuesta: row ?? null });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { caso_id, respuesta } = body;
        if (!caso_id || !respuesta) return err('El caso y la respuesta son obligatorios');
        const existing = await new ConsultaSQL(env.DB, 'X_bloque_caso_respuesta')
            .columnas('id').condicion('usuario_id = ?', session.userId).condicion('caso_id = ?', Number(caso_id))
            .obtenerUno();
        if (existing) return err('Ya respondiste este caso', 409);
        await insertar(env.DB, 'X_bloque_caso_respuesta', {
            usuario_id: session.userId, caso_id: Number(caso_id), respuesta, creado_en: expresion(AHORA_CR),
        });
        return ok({ message: 'Respuesta guardada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleQuizSubmit(request, env, session) {
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const url = new URL(request.url);
    const bloqueId = url.searchParams.get('bloque_id') ? Number(url.searchParams.get('bloque_id')) : null;

    if (request.method === 'GET') {
        if (!bloqueId) return err('El bloque es obligatorio');
        const intento = await new ConsultaSQL(env.DB, 'X_bloque_quiz_intento')
            .columnas('id', 'correctas', 'total', 'nota', 'creado_en')
            .condicion('usuario_id = ?', session.userId).condicion('bloque_id = ?', bloqueId)
            .obtenerUno();
        if (!intento) return ok({ intento: null });
        const respuestas = await new ConsultaSQL(env.DB, 'X_bloque_quiz_respuesta qr')
            .columnas('qr.pregunta_id', 'qr.respuesta_dada', 'qr.correcto',
                      'bp.pregunta', 'bp.respuesta', 'bp.detalle', 'bp.opciones')
            .unir('INNER', 'bloque_pregunta bp', 'bp.id = qr.pregunta_id')
            .condicion('qr.intento_id = ?', intento.id)
            .obtenerTodos();
        return ok({
            intento: {
                ...intento,
                respuestas: respuestas.map(r => ({ ...r, opciones: JSON.parse(r.opciones || '[]') })),
            },
        });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { bloque_id, respuestas } = body;
        if (!bloque_id || !Array.isArray(respuestas)) return err('El bloque y las respuestas son obligatorios');

        const existing = await new ConsultaSQL(env.DB, 'X_bloque_quiz_intento')
            .columnas('id').condicion('usuario_id = ?', session.userId).condicion('bloque_id = ?', Number(bloque_id))
            .obtenerUno();
        if (existing) return err('Ya completaste este quiz', 409);

        const preguntas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('id', 'tipo', 'respuesta', 'detalle', 'pregunta', 'opciones')
            .condicion('bloque_id = ?', Number(bloque_id)).condicion('activo = 1')
            .obtenerTodos();
        if (preguntas.length === 0) return err('El bloque no tiene preguntas');

        const correctaMap = {};
        for (const p of preguntas) correctaMap[p.id] = p;

        // Las preguntas de calificación (estrella) no tienen respuesta correcta:
        // se guardan pero no cuentan para la nota ni muestran correcto/incorrecto.
        const totalCalificable = preguntas.filter(p => p.tipo !== 'estrella').length;

        let correctas = 0;
        const detalles = [];
        for (const r of respuestas) {
            const pregunta = correctaMap[r.pregunta_id];
            if (!pregunta) continue;
            const esCalificable = pregunta.tipo !== 'estrella';
            const esCorrecto = esCalificable && Number(r.respuesta_dada) === Number(pregunta.respuesta) ? 1 : 0;
            if (esCorrecto) correctas++;
            detalles.push({
                pregunta_id: r.pregunta_id,
                respuesta_dada: String(r.respuesta_dada),
                correcto: esCorrecto,
            });
        }

        const total = totalCalificable;
        const nota = total > 0 ? Math.round((correctas / total) * 100) / 100 : 0;

        const intentoResult = await insertar(env.DB, 'X_bloque_quiz_intento', {
            usuario_id: session.userId, bloque_id: Number(bloque_id), correctas, total, nota,
            creado_en: expresion(AHORA_CR),
        });

        const intentoId = intentoResult.meta.last_row_id;

        if (detalles.length > 0) {
            await transaccion(env.DB, detalles.map(d => ({
                sql: 'INSERT INTO X_bloque_quiz_respuesta (intento_id, pregunta_id, respuesta_dada, correcto) VALUES (?, ?, ?, ?)',
                valores: [intentoId, d.pregunta_id, d.respuesta_dada, d.correcto],
            })));
        }

        const resultado = detalles.map(d => {
            const p = correctaMap[d.pregunta_id];
            return {
                pregunta_id: d.pregunta_id,
                pregunta: p?.pregunta ?? '',
                tipo: p?.tipo ?? 'opcion_multiple',
                respuesta_dada: d.respuesta_dada,
                correcto: d.correcto === 1,
                respuesta: p?.respuesta ?? '',
                detalle: p?.detalle ?? '',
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
