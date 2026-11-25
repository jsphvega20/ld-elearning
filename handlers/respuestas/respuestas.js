// handlers/respuestas.js - Monitor de Respuestas: ver y reiniciar las
// respuestas (casos y preguntas) de un usuario en un bloque, para que pueda
// repetir la evaluación. Seguridad de menú y de acción, igual que el resto
// de los sites.
import { ok, err } from '../lib.js';
import { ConsultaSQL, ejecutar, transaccion } from '../db/sql.js';
import { tieneAccion, ACCION_ID, proyectosDeSesion } from '../seguridad/seguridad.js';

export async function handleMonitorRespuestas(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.length) return ok({ respuestas: [] });

    const url = new URL(request.url);
    const proyectoId = url.searchParams.get('proyecto_id');
    const bloqueId = url.searchParams.get('bloque_id');
    const usuarioId = url.searchParams.get('usuario_id');

    const condiciones = [];
    const valores = [];
    if (proyectoId) { condiciones.push('p.id = ?'); valores.push(Number(proyectoId)); }
    if (bloqueId) { condiciones.push('b.id = ?'); valores.push(Number(bloqueId)); }
    if (usuarioId) { condiciones.push('u.id = ?'); valores.push(Number(usuarioId)); }
    if (misProyectos !== null) {
        const placeholders = misProyectos.map(() => '?').join(',');
        condiciones.push(`p.id IN (${placeholders})`);
        valores.push(...misProyectos);
    }
    const where = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';

    // Une las respuestas de casos y de preguntas de un mismo usuario+bloque
    // en una sola fila, con la fecha mas reciente entre ambas.
    const rows = await ejecutar(env.DB,
        `SELECT p.id AS proyecto_id, p.nombre AS proyecto_nombre,
                b.id AS bloque_id, b.titulo AS bloque_titulo,
                u.id AS usuario_id, TRIM(u.nombre || ' ' || u.apellido1 || ' ' || u.apellido2) AS usuario_nombre,
                MAX(r.fecha) AS fecha
         FROM (
           SELECT bcr.usuario_id AS usuario_id, bc.bloque_id AS bloque_id, bcr.creado_en AS fecha
           FROM bloque_caso_respuesta bcr JOIN bloque_caso bc ON bc.id = bcr.caso_id
           UNION ALL
           SELECT qr.usuario_id AS usuario_id, bp.bloque_id AS bloque_id, qr.creado_en AS fecha
           FROM bloque_pregunta_respuesta qr JOIN bloque_pregunta bp ON bp.id = qr.pregunta_id
         ) r
         JOIN bloque b ON b.id = r.bloque_id
         JOIN proyecto p ON p.id = b.proyecto_id
         JOIN seguridad_usuario u ON u.id = r.usuario_id
         ${where}
         GROUP BY r.usuario_id, r.bloque_id
         ORDER BY fecha DESC`,
        valores, 'all');

    return ok({ respuestas: rows });
}

export async function handleReiniciarRespuestas(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.RESPUESTAS_REINICIAR)) return err('No tienes permisos para realizar esta acción', 403);

    const body = await request.json().catch(() => ({}));
    const { usuario_id, bloque_id } = body;
    if (!usuario_id || !bloque_id) return err('El usuario y el bloque son obligatorios');

    // El bloque debe pertenecer a un proyecto dentro del alcance de la sesión.
    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null) {
        const bloque = await new ConsultaSQL(env.DB, 'bloque').columnas('proyecto_id').condicion('id = ?', Number(bloque_id)).obtenerUno();
        if (!bloque || !misProyectos.includes(bloque.proyecto_id)) return err('Bloque no encontrado', 404);
    }

    await transaccion(env.DB, [
        { sql: 'DELETE FROM bloque_caso_respuesta WHERE usuario_id = ? AND caso_id IN (SELECT id FROM bloque_caso WHERE bloque_id = ?)', valores: [Number(usuario_id), Number(bloque_id)] },
        { sql: 'DELETE FROM bloque_pregunta_respuesta WHERE usuario_id = ? AND pregunta_id IN (SELECT id FROM bloque_pregunta WHERE bloque_id = ?)', valores: [Number(usuario_id), Number(bloque_id)] },
    ]);

    return ok({ message: 'Evaluación reiniciada' });
}
