// handlers/reportes.js - Dashboard, reportes y progreso de estudiantes
import { ok, err } from './lib.js';

export async function handleDashboard(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const [totalUsuarios, totalProyectos, totalBloques] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS c FROM seguridad_usuario WHERE activo = 1`).first(),
        env.DB.prepare(`SELECT COUNT(*) AS c FROM proyecto WHERE activo = 1`).first(),
        env.DB.prepare(`SELECT COUNT(*) AS c FROM bloque WHERE activo = 1`).first(),
    ]);

    const promedioRow = await env.DB.prepare(
        `SELECT ROUND(AVG(nota) * 100, 1) AS promedio FROM bloque_quiz_intento`
    ).first();

    const progresoPorProyecto = await env.DB.prepare(
        `SELECT p.nombre,
                ROUND(COALESCE(AVG(qi.nota) * 100, 0), 1) AS promedio
         FROM proyecto p
         LEFT JOIN seguridad_usuario u ON u.proyecto_id = p.id AND u.activo = 1
         LEFT JOIN bloque_quiz_intento qi ON qi.usuario_id = u.id
         WHERE p.activo = 1
         GROUP BY p.id
         ORDER BY p.nombre`
    ).all();

    const usuariosRecientes = await env.DB.prepare(
        `SELECT u.nombre,
                COALESCE(p.nombre, '') AS proyecto_nombre,
                ROUND(COALESCE(AVG(qi.nota) * 100, 0), 1) AS progreso
         FROM seguridad_usuario u
         LEFT JOIN proyecto p ON p.id = u.proyecto_id
         LEFT JOIN bloque_quiz_intento qi ON qi.usuario_id = u.id
         WHERE u.activo = 1
         GROUP BY u.id
         ORDER BY u.creado_en DESC
         LIMIT 10`
    ).all();

    return ok({
        total_usuarios: totalUsuarios?.c ?? 0,
        total_proyectos: totalProyectos?.c ?? 0,
        total_bloques: totalBloques?.c ?? 0,
        promedio_progreso: promedioRow?.promedio ?? 0,
        progreso_por_proyecto: progresoPorProyecto.results,
        usuarios_recientes: usuariosRecientes.results,
    });
}

export async function handleReports(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const [totalUsuarios, totalEstudiantes, totalProyectos, totalPreguntas] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS c FROM seguridad_usuario u JOIN seguridad_rol r ON r.id = u.rol_id WHERE r.id != 1`).first(),
        env.DB.prepare(`SELECT COUNT(*) AS c FROM seguridad_usuario u JOIN seguridad_rol r ON r.id = u.rol_id WHERE r.id != 1 AND u.activo = 1`).first(),
        env.DB.prepare('SELECT COUNT(*) AS c FROM proyecto WHERE activo = 1').first(),
        env.DB.prepare('SELECT COUNT(*) AS c FROM bloque_pregunta WHERE activo = 1').first(),
    ]);

    const totalPreguntasCount = totalPreguntas?.c ?? 0;

    let promedioGeneral = 0;
    if (totalPreguntasCount > 0) {
        const progresoStats = await env.DB.prepare(
            `SELECT AVG(pct) AS promedio_general FROM (
               SELECT u.id,
                 CAST(COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS REAL)
                 / ? * 100 AS pct
               FROM seguridad_usuario u
               JOIN seguridad_rol r ON r.id = u.rol_id
               LEFT JOIN bloque_progreso pr ON pr.usuario_id = u.id
               WHERE r.id != 1 AND u.activo = 1
               GROUP BY u.id
             )`
        ).bind(totalPreguntasCount).first();
        promedioGeneral = Math.round(progresoStats?.promedio_general ?? 0);
    }

    const preguntasDificiles = await env.DB.prepare(
        `SELECT p.id, p.texto, b.titulo AS bloque,
                SUM(CASE WHEN pr.correcto = 0 THEN 1 ELSE 0 END) AS errores,
                COUNT(pr.id) AS intentos
         FROM bloque_pregunta p
         JOIN bloque b ON b.id = p.bloque_id
         LEFT JOIN bloque_progreso pr ON pr.pregunta_id = p.id
         WHERE p.activo = 1
         GROUP BY p.id
         ORDER BY errores DESC
         LIMIT 5`
    ).all();

    const progresoPorProyecto = await env.DB.prepare(
        `SELECT proj.id, proj.nombre,
                COUNT(DISTINCT u.id) AS estudiantes,
                CASE
                  WHEN COUNT(DISTINCT u.id) = 0 OR ? = 0 THEN 0
                  ELSE ROUND(
                    CAST(COUNT(CASE WHEN pr.correcto = 1 THEN 1 END) AS REAL)
                    / (COUNT(DISTINCT u.id) * ?) * 100, 1
                  )
                END AS avance_promedio
         FROM proyecto proj
         LEFT JOIN seguridad_usuario u ON u.proyecto_id = proj.id AND u.activo = 1
         LEFT JOIN seguridad_rol r ON r.id = u.rol_id AND r.id != 1
         LEFT JOIN bloque_progreso pr ON pr.usuario_id = u.id AND pr.correcto = 1
         WHERE proj.activo = 1
         GROUP BY proj.id
         ORDER BY proj.nombre`
    ).bind(totalPreguntasCount, totalPreguntasCount).all();

    return ok({
        resumen: {
            total_usuarios: totalUsuarios?.c ?? 0,
            total_estudiantes: totalEstudiantes?.c ?? 0,
            total_proyectos: totalProyectos?.c ?? 0,
            total_preguntas: totalPreguntasCount,
            promedio_general: promedioGeneral,
        },
        preguntas_dificiles: preguntasDificiles.results,
        progreso_por_proyecto: progresoPorProyecto.results,
    });
}

export async function handleReporteProgreso(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const url = new URL(request.url);
    const proyectoId = url.searchParams.get('proyecto_id');
    const activo = url.searchParams.get('activo');

    let q = `SELECT u.nombre, u.login, r.nombre AS rol,
                    COALESCE(p.nombre, '') AS proyecto_nombre,
                    ROUND(COALESCE(AVG(qi.nota) * 100, 0), 1) AS progreso,
                    u.activo
             FROM seguridad_usuario u
             LEFT JOIN seguridad_rol r ON r.id = u.rol_id
             LEFT JOIN proyecto p ON p.id = u.proyecto_id
             LEFT JOIN bloque_quiz_intento qi ON qi.usuario_id = u.id
             WHERE 1=1`;
    const params = [];
    if (proyectoId) { q += ' AND u.proyecto_id = ?'; params.push(Number(proyectoId)); }
    if (activo !== null && activo !== '') { q += ' AND u.activo = ?'; params.push(Number(activo)); }
    q += ' GROUP BY u.id ORDER BY u.nombre';

    const rows = await env.DB.prepare(q).bind(...params).all();
    return ok({ usuarios: rows.results });
}

export async function handleProgresoEstudiantes(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const url = new URL(request.url);
    const proyectoId = url.searchParams.get('proyecto_id');

    let q = `SELECT u.id AS usuario_id, u.nombre, u.login,
                    COALESCE(p.nombre, '') AS proyecto_nombre,
                    COUNT(DISTINCT qi.bloque_id) AS bloques_completados,
                    (SELECT COUNT(*) FROM bloque b WHERE b.proyecto_id = u.proyecto_id AND b.activo = 1) AS total_bloques,
                    ROUND(COALESCE(AVG(qi.nota) * 100, 0), 1) AS promedio,
                    COUNT(DISTINCT bcr.caso_id) AS casos_respondidos
             FROM seguridad_usuario u
             LEFT JOIN proyecto p ON p.id = u.proyecto_id
             LEFT JOIN bloque_quiz_intento qi ON qi.usuario_id = u.id
             LEFT JOIN bloque_caso_respuesta bcr ON bcr.usuario_id = u.id
             WHERE u.activo = 1`;
    const params = [];
    if (proyectoId) { q += ' AND u.proyecto_id = ?'; params.push(Number(proyectoId)); }
    q += ' GROUP BY u.id ORDER BY u.nombre';

    const estudiantesRows = await env.DB.prepare(q).bind(...params).all();

    // Respuestas de casos por estudiante (para descarga)
    const respuestasRows = await env.DB.prepare(
        `SELECT bcr.usuario_id, u.nombre AS estudiante, p.nombre AS proyecto,
                bc.titulo AS caso_titulo, bcr.respuesta, bcr.creado_en
         FROM bloque_caso_respuesta bcr
         JOIN seguridad_usuario u ON u.id = bcr.usuario_id
         LEFT JOIN proyecto p ON p.id = u.proyecto_id
         JOIN bloque_caso bc ON bc.id = bcr.caso_id
         ORDER BY u.nombre, bc.titulo`
    ).all();

    return ok({
        estudiantes: estudiantesRows.results,
        respuestas_casos: respuestasRows.results,
    });
}
