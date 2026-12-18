// handlers/evaluaciones.js - Asignaciones, casos y preguntas de un bloque.
// Una sola oportunidad por caso/pregunta: no se controlan intentos ni se
// permite reintentar una vez respondido.
import { ok, err, AHORA_CR } from '../lib.js';
import { ConsultaSQL, armarInsert, expresion, ejecutar, transaccion, ErrorSQL } from '../db/sql.js';
import { proyectosDeSesion } from '../seguridad/seguridad.js';

// Proyectos a los que la sesión puede acceder para responder/ver evaluaciones:
// en modo estudiante, la asignación directa (seguridad_usuario_x_proyecto); en
// modo coordinador, todos los proyectos activos si su rol no exige proyecto, o
// solo los que tenga asignados ese rol (seguridad_rol_x_proyecto). Devuelve
// siempre un arreglo de ids (nunca null), para poder validar un bloque_id
// puntual contra el alcance real de la sesión antes de leerlo o mutarlo.
async function proyectosIdDeSesionEvaluacion(env, session) {
    if (session.modo === 'estudiante') {
        const rows = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto uxp')
            .columnas('uxp.proyecto_id').condicion('uxp.usuario_id = ?', session.userId).obtenerTodos();
        return rows.map(r => r.proyecto_id);
    }
    const usuario = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('r.requiere_proyecto')
        .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
        .condicion('u.id = ?', session.userId).obtenerUno();
    if (usuario?.requiere_proyecto === 0) {
        const rows = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('activo = 1').obtenerTodos();
        return rows.map(r => r.id);
    }
    const rows = await new ConsultaSQL(env.DB, 'seguridad_rol_x_proyecto')
        .columnas('proyecto_id').condicion('rol_id = ?', session.rolId).obtenerTodos();
    return rows.map(r => r.proyecto_id);
}

async function obtenerBloquesDeProyecto(env, userId, proyectoId) {
    return ejecutar(env.DB,
        `SELECT b.id, b.titulo, g.nombre AS agrupacion, b.orden,
                (SELECT COUNT(*) FROM bloque_caso bc WHERE bc.bloque_id = b.id AND bc.activo = 1) AS total_casos,
                (SELECT COUNT(*) FROM bloque_caso_respuesta bcr
                 JOIN bloque_caso bc ON bc.id = bcr.caso_id
                 WHERE bc.bloque_id = b.id AND bcr.usuario_id = ?) AS casos_completados,
                (SELECT COUNT(*) FROM bloque_pregunta bp WHERE bp.bloque_id = b.id AND bp.activo = 1) AS total_preguntas,
                (SELECT COUNT(*) FROM bloque_pregunta_respuesta qr
                 JOIN bloque_pregunta bp ON bp.id = qr.pregunta_id
                 WHERE bp.bloque_id = b.id AND qr.usuario_id = ?) AS preguntas_completadas
         FROM bloque b
         LEFT JOIN grupo g ON g.id = b.grupo_id
         WHERE b.proyecto_id = ? AND b.activo = 1 AND b.habilitado = 1
         ORDER BY b.orden, b.titulo`,
        [userId, userId, proyectoId], 'all');
}

export async function handleAsignaciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    // En modo estudiante no hay rol (rolId es null): el alcance es la
    // asignacion directa usuario-proyecto (pestaña "Proyectos" de Gestión de
    // Usuarios), no la asignacion por rol que usa el coordinador.
    let proyectos;
    if (session.modo === 'estudiante') {
        proyectos = await new ConsultaSQL(env.DB, 'proyecto p')
            .columnas('p.id', 'p.nombre')
            .unir('INNER', 'seguridad_usuario_x_proyecto uxp', 'uxp.proyecto_id = p.id')
            .condicion('uxp.usuario_id = ?', session.userId)
            .condicion('p.activo = 1')
            .ordenarPor('p.nombre')
            .obtenerTodos();
    } else {
        const usuario = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
            .columnas('r.requiere_proyecto')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('u.id = ?', session.userId).obtenerUno();

        // El rol decide el alcance: si no requiere proyecto, se ven todos los
        // proyectos activos; si lo requiere (o el usuario no tiene rol), solo los
        // proyectos que tenga asignados ESE ROL (ninguno si el rol no tiene
        // ninguno asignado).
        if (usuario?.requiere_proyecto === 0) {
            proyectos = await new ConsultaSQL(env.DB, 'proyecto')
                .columnas('id', 'nombre')
                .condicion('activo = 1')
                .ordenarPor('nombre')
                .obtenerTodos();
        } else {
            proyectos = await new ConsultaSQL(env.DB, 'proyecto p')
                .columnas('p.id', 'p.nombre')
                .unir('INNER', 'seguridad_rol_x_proyecto rxp', 'rxp.proyecto_id = p.id')
                .condicion('rxp.rol_id = ?', session.rolId)
                .condicion('p.activo = 1')
                .ordenarPor('p.nombre')
                .obtenerTodos();
        }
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
        .columnas('id', 'titulo', 'proyecto_id').condicion('id = ?', bloqueId).condicion('activo = 1').condicion('habilitado = 1').obtenerUno();
    if (!bloque) return err('Bloque no encontrado', 404);
    // Defensa contra acceso directo por URL/API: el bloque pedido debe
    // pertenecer a uno de los proyectos asignados a la sesión, igual que en
    // el listado de Asignaciones (handleAsignaciones). Sin esto, cualquier
    // usuario autenticado podía leer el contenido (y, en la vista de
    // coordinador, las respuestas correctas) de un bloque de un proyecto
    // ajeno con solo cambiar el id en la URL.
    const misProyectos = await proyectosIdDeSesionEvaluacion(env, session);
    if (!misProyectos.includes(bloque.proyecto_id)) return err('Bloque no encontrado', 404);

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

// Vista de solo lectura de un bloque para el coordinador (pantalla
// "asignaciones-vista"/"evaluaciones-vista"): a diferencia de
// handleAsignacionDetalle, no depende de ninguna respuesta previa del
// usuario y siempre trae la respuesta correcta y la justificacion de cada
// pregunta, porque aqui nunca se responde nada. Bloqueada en modo estudiante
// para que un estudiante no pueda ver las respuestas correctas por URL.
export async function handleAsignacionDetalleVista(request, env, session, bloqueId) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (session.modo === 'estudiante') return err('No autorizado', 403);

    const bloque = await new ConsultaSQL(env.DB, 'bloque')
        .columnas('id', 'titulo', 'proyecto_id').condicion('id = ?', bloqueId).condicion('activo = 1').condicion('habilitado = 1').obtenerUno();
    if (!bloque) return err('Bloque no encontrado', 404);
    // Mismo guard de alcance que el resto de pantallas de coordinador: sin
    // esto, un coordinador restringido a un proyecto podía ver por URL las
    // respuestas correctas y justificaciones de bloques de otro proyecto.
    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.includes(bloque.proyecto_id)) return err('Bloque no encontrado', 404);

    const [casos, preguntasRows] = await Promise.all([
        new ConsultaSQL(env.DB, 'bloque_caso')
            .columnas('id', 'titulo', 'contexto', 'detalle', 'tiempo', 'reflexion', 'orden')
            .condicion('bloque_id = ?', bloqueId).condicion('activo = 1')
            .ordenarPor('orden, titulo')
            .obtenerTodos(),
        new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('id', 'pregunta', 'tipo', 'opciones', 'respuesta', 'detalle', 'escala_max', 'orden')
            .condicion('bloque_id = ?', bloqueId).condicion('activo = 1')
            .ordenarPor('orden, id')
            .obtenerTodos(),
    ]);

    const preguntas = preguntasRows.map(p => ({ ...p, opciones: JSON.parse(p.opciones || '[]') }));
    return ok({ bloque, casos, preguntas });
}

// Guarda de una sola vez todas las respuestas pendientes de un bloque (los
// casos y preguntas que el usuario ya respondio antes no se vuelven a
// enviar: el frontend solo manda lo que falta). Todo o nada: si una sola
// fila falla, no se guarda ninguna (transaccion() sobre el batch() nativo
// de D1), para no dejar el bloque a medio guardar.
export async function handleBloqueRespuestas(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const body = await request.json().catch(() => ({}));
    const casos = Array.isArray(body.casos) ? body.casos : [];
    const preguntas = Array.isArray(body.preguntas) ? body.preguntas : [];
    if (!casos.length && !preguntas.length) return err('No hay respuestas para guardar');

    for (const c of casos) {
        if (!c?.caso_id || c.respuesta === undefined || c.respuesta === null) {
            return err('Cada caso debe traer su respuesta');
        }
        if (!String(c.respuesta).trim()) return err('Todos los casos deben tener una respuesta');
    }
    for (const p of preguntas) {
        if (!p?.pregunta_id || p.respuesta === undefined || p.respuesta === null || p.respuesta === '') {
            return err('Todas las preguntas deben tener una respuesta seleccionada');
        }
    }

    const casoIds = casos.map(c => Number(c.caso_id));
    const preguntaIds = preguntas.map(p => Number(p.pregunta_id));

    const [casosInfo, casosYaRespondidos, preguntasInfo] = await Promise.all([
        casoIds.length
            ? new ConsultaSQL(env.DB, 'bloque_caso').columnas('id', 'bloque_id')
                .condicion(`id IN (${casoIds.map(() => '?').join(',')})`, casoIds)
                .condicion('activo = 1')
                .obtenerTodos()
            : [],
        casoIds.length
            ? new ConsultaSQL(env.DB, 'bloque_caso_respuesta').columnas('caso_id')
                .condicion('usuario_id = ?', session.userId)
                .condicion(`caso_id IN (${casoIds.map(() => '?').join(',')})`, casoIds)
                .obtenerTodos()
            : [],
        preguntaIds.length
            ? new ConsultaSQL(env.DB, 'bloque_pregunta').columnas('id', 'bloque_id', 'tipo', 'respuesta', 'detalle')
                .condicion(`id IN (${preguntaIds.map(() => '?').join(',')})`, preguntaIds)
                .condicion('activo = 1')
                .obtenerTodos()
            : [],
    ]);
    if (casoIds.length && casosInfo.length !== casoIds.length) return err('Uno de los casos no existe', 404);
    if (casosYaRespondidos.length) return err('Ya respondiste al menos uno de estos casos', 409);

    const preguntasPorId = Object.fromEntries(preguntasInfo.map(p => [p.id, p]));
    for (const id of preguntaIds) {
        if (!preguntasPorId[id]) return err('Una de las preguntas no existe', 404);
    }

    // Defensa adicional contra el envio directo por URL/API: si el bloque al
    // que pertenecen estos casos/preguntas fue deshabilitado desde Control de
    // Bloques, no se guarda nada aunque ya este cargado en pantalla. También
    // se valida que cada bloque pertenezca a un proyecto asignado a la
    // sesión: sin esto, se podían colar respuestas (y contaminar reportes)
    // para un bloque de un proyecto al que el usuario no está asignado, con
    // solo conocer el id del caso/pregunta.
    const bloqueIds = [...new Set([...casosInfo.map(c => c.bloque_id), ...preguntasInfo.map(p => p.bloque_id)])];
    if (bloqueIds.length) {
        const habilitados = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id')
            .condicion(`id IN (${bloqueIds.map(() => '?').join(',')})`, bloqueIds)
            .condicion('habilitado = 1')
            .obtenerTodos();
        if (habilitados.length !== bloqueIds.length) return err('Este bloque ya no está disponible', 403);
        const misProyectos = await proyectosIdDeSesionEvaluacion(env, session);
        if (habilitados.some(b => !misProyectos.includes(b.proyecto_id))) return err('Este bloque ya no está disponible', 403);
    }
    const yaRespondidas = preguntaIds.length
        ? await new ConsultaSQL(env.DB, 'bloque_pregunta_respuesta').columnas('pregunta_id')
            .condicion('usuario_id = ?', session.userId)
            .condicion(`pregunta_id IN (${preguntaIds.map(() => '?').join(',')})`, preguntaIds)
            .obtenerTodos()
        : [];
    if (yaRespondidas.length) return err('Ya respondiste al menos una de estas preguntas', 409);

    const statements = casos.map(c => armarInsert('bloque_caso_respuesta', {
        usuario_id: session.userId, caso_id: Number(c.caso_id), respuesta: String(c.respuesta).trim(),
        creado_en: expresion(AHORA_CR),
    }));

    const resultadoPreguntas = {};
    for (const p of preguntas) {
        const pregunta = preguntasPorId[Number(p.pregunta_id)];
        const esCalificable = pregunta.tipo !== 'estrella';
        const correcto = esCalificable && Number(p.respuesta) === Number(pregunta.respuesta) ? 1 : 0;
        statements.push(armarInsert('bloque_pregunta_respuesta', {
            usuario_id: session.userId, pregunta_id: Number(p.pregunta_id), respuesta: String(p.respuesta),
            correcto, creado_en: expresion(AHORA_CR),
        }));
        resultadoPreguntas[p.pregunta_id] = {
            correcto: esCalificable ? correcto === 1 : null,
            respuesta_correcta: esCalificable ? pregunta.respuesta : null,
            detalle: pregunta.detalle || '',
        };
    }

    try {
        await transaccion(env.DB, statements);
    } catch (e) {
        if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya respondiste alguno de estos casos o preguntas', 409);
        throw e;
    }

    return ok({ message: 'Respuestas guardadas', preguntas: resultadoPreguntas }, 201);
}
