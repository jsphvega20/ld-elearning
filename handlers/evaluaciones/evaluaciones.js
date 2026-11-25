// handlers/evaluaciones.js - Asignaciones, casos y preguntas de un bloque.
// Una sola oportunidad por caso/pregunta: no se controlan intentos ni se
// permite reintentar una vez respondido.
import { ok, err, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, expresion, ejecutar, ErrorSQL } from '../db/sql.js';

async function obtenerBloquesDeProyecto(env, userId, proyectoId) {
    return ejecutar(env.DB,
        `SELECT b.id, b.titulo, b.descripcion, b.orden,
                (SELECT COUNT(*) FROM bloque_caso bc WHERE bc.bloque_id = b.id AND bc.activo = 1) AS total_casos,
                (SELECT COUNT(*) FROM bloque_caso_respuesta bcr
                 JOIN bloque_caso bc ON bc.id = bcr.caso_id
                 WHERE bc.bloque_id = b.id AND bcr.usuario_id = ?) AS casos_completados,
                (SELECT COUNT(*) FROM bloque_pregunta bp WHERE bp.bloque_id = b.id AND bp.activo = 1) AS total_preguntas,
                (SELECT COUNT(*) FROM bloque_pregunta_respuesta qr
                 JOIN bloque_pregunta bp ON bp.id = qr.pregunta_id
                 WHERE bp.bloque_id = b.id AND qr.usuario_id = ?) AS preguntas_completadas
         FROM bloque b
         WHERE b.proyecto_id = ? AND b.activo = 1
         ORDER BY b.orden, b.titulo`,
        [userId, userId, proyectoId], 'all');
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

    const [casosRows, preguntasRows] = await Promise.all([
        new ConsultaSQL(env.DB, 'bloque_caso c')
            .columnas('c.id', 'c.titulo', 'c.contexto', 'c.detalle', 'c.tiempo', 'c.reflexion', 'c.orden',
                      'bcr.respuesta AS respuesta_usuario', 'bcr.creado_en AS respondido_en')
            .unir('LEFT', 'bloque_caso_respuesta bcr', 'bcr.caso_id = c.id AND bcr.usuario_id = ?', session.userId)
            .condicion('c.bloque_id = ?', bloqueId).condicion('c.activo = 1')
            .ordenarPor('c.orden, c.titulo')
            .obtenerTodos(),
        // Nunca se expone aquí la respuesta correcta ni la justificación de una
        // pregunta que el usuario todavía no respondió (se agregan después,
        // solo para las que ya tienen fila en bloque_pregunta_respuesta).
        new ConsultaSQL(env.DB, 'bloque_pregunta bp')
            .columnas('bp.id', 'bp.pregunta', 'bp.tipo', 'bp.opciones', 'bp.escala_max', 'bp.orden',
                      'qr.respuesta AS respuesta_usuario', 'qr.correcto', 'qr.creado_en AS respondido_en')
            .unir('LEFT', 'bloque_pregunta_respuesta qr', 'qr.pregunta_id = bp.id AND qr.usuario_id = ?', session.userId)
            .condicion('bp.bloque_id = ?', bloqueId).condicion('bp.activo = 1')
            .ordenarPor('bp.orden, bp.id')
            .obtenerTodos(),
    ]);

    const idsRespondidas = preguntasRows.filter(p => p.respondido_en != null).map(p => p.id);
    let detalleMap = {};
    if (idsRespondidas.length > 0) {
        const placeholders = idsRespondidas.map(() => '?').join(',');
        const completas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('id', 'respuesta', 'detalle')
            .condicion(`id IN (${placeholders})`, idsRespondidas)
            .obtenerTodos();
        detalleMap = Object.fromEntries(completas.map(p => [p.id, p]));
    }

    const preguntas = preguntasRows.map(p => ({
        ...p,
        opciones: JSON.parse(p.opciones || '[]'),
        respuesta_correcta: detalleMap[p.id]?.respuesta,
        detalle: detalleMap[p.id]?.detalle ?? '',
    }));

    return ok({ bloque, casos: casosRows, preguntas });
}

export async function handleCasoRespuesta(request, env, session) {
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const url = new URL(request.url);
    const casoId = url.searchParams.get('caso_id') ? Number(url.searchParams.get('caso_id')) : null;

    if (request.method === 'GET') {
        if (!casoId) return err('El caso es obligatorio');
        const row = await new ConsultaSQL(env.DB, 'bloque_caso_respuesta')
            .columnas('respuesta', 'creado_en')
            .condicion('usuario_id = ?', session.userId).condicion('caso_id = ?', casoId)
            .obtenerUno();
        return ok({ respuesta: row ?? null });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { caso_id, respuesta } = body;
        if (!caso_id || !respuesta) return err('El caso y la respuesta son obligatorios');
        const existing = await new ConsultaSQL(env.DB, 'bloque_caso_respuesta')
            .columnas('id').condicion('usuario_id = ?', session.userId).condicion('caso_id = ?', Number(caso_id))
            .obtenerUno();
        if (existing) return err('Ya respondiste este caso', 409);
        try {
            await insertar(env.DB, 'bloque_caso_respuesta', {
                usuario_id: session.userId, caso_id: Number(caso_id), respuesta, creado_en: expresion(AHORA_CR),
            });
            return ok({ message: 'Respuesta guardada' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya respondiste este caso', 409);
            throw e;
        }
    }

    return err('Method Not Allowed', 405);
}

// Guarda la respuesta de UNA pregunta (no de todo el quiz del bloque): cada
// pregunta tiene su propio botón de enviar y su propia oportunidad única.
export async function handleQuizRespuesta(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const body = await request.json().catch(() => ({}));
    const { pregunta_id, respuesta } = body;
    if (!pregunta_id || respuesta === undefined || respuesta === null || respuesta === '') {
        return err('La pregunta y la respuesta son obligatorias');
    }

    const pregunta = await new ConsultaSQL(env.DB, 'bloque_pregunta')
        .columnas('tipo', 'respuesta', 'detalle')
        .condicion('id = ?', Number(pregunta_id)).condicion('activo = 1').obtenerUno();
    if (!pregunta) return err('Pregunta no encontrada', 404);

    const existing = await new ConsultaSQL(env.DB, 'bloque_pregunta_respuesta')
        .columnas('id').condicion('usuario_id = ?', session.userId).condicion('pregunta_id = ?', Number(pregunta_id))
        .obtenerUno();
    if (existing) return err('Ya respondiste esta pregunta', 409);

    // Las preguntas de calificación (estrella) no tienen respuesta correcta.
    const esCalificable = pregunta.tipo !== 'estrella';
    const correcto = esCalificable && Number(respuesta) === Number(pregunta.respuesta) ? 1 : 0;

    try {
        await insertar(env.DB, 'bloque_pregunta_respuesta', {
            usuario_id: session.userId, pregunta_id: Number(pregunta_id), respuesta: String(respuesta),
            correcto, creado_en: expresion(AHORA_CR),
        });
    } catch (e) {
        if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya respondiste esta pregunta', 409);
        throw e;
    }

    return ok({
        message: 'Respuesta guardada',
        correcto: esCalificable ? correcto === 1 : null,
        respuesta_correcta: esCalificable ? pregunta.respuesta : null,
        detalle: pregunta.detalle || '',
    }, 201);
}
