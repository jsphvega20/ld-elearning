// handlers/reportes.js - Dashboard, reportes y progreso de estudiantes
import { ok, err } from '../lib.js';
import { ConsultaSQL, ejecutar } from '../db/sql.js';
import { proyectosDeSesion } from '../seguridad/seguridad.js';

export async function handleUsuariosPorProyecto(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.length) return ok({ usuarios: [] });

    const url = new URL(request.url);
    const proyectoIdsParam = url.searchParams.get('proyecto_id');

    const consulta = new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas(
            'p.id AS proyecto_id', 'p.nombre AS proyecto_nombre',
            'r.id AS rol_id', 'r.nombre AS rol_nombre',
            'u.id AS usuario_id', 'u.nombre AS usuario_nombre', 'u.apellido1 AS usuario_apellido', 'u.apellido2 AS usuario_apellido2',
            'u.login', 'u.correo', 'u.activo', 'u.actualizado_en',
        )
        .unir('LEFT', 'seguridad_usuario_x_proyecto uxp', 'uxp.usuario_id = u.id')
        .unir('LEFT', 'proyecto p', 'p.id = uxp.proyecto_id')
        .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
        .ordenarPor('p.nombre, r.nombre, u.nombre, u.apellido1, u.apellido2')
        // El rol 1 (Admin) nunca debe aparecer en este reporte, ni en pantalla ni en el Excel.
        .condicion('(u.rol_id IS NULL OR u.rol_id != 1)');

    if (proyectoIdsParam) {
        let todosIds = proyectoIdsParam.split(',').map(Number).filter(Number.isFinite);
        // Si la sesión está restringida a ciertos proyectos, nunca puede pedir
        // "sin proyecto" (0) ni un proyecto fuera de los suyos.
        if (misProyectos !== null) todosIds = todosIds.filter(id => id !== 0 && misProyectos.includes(id));
        const sinProyecto = todosIds.includes(0);
        const idsReales = todosIds.filter(id => id !== 0);
        if (sinProyecto && idsReales.length) {
            const placeholders = idsReales.map(() => '?').join(',');
            consulta.condicion(`(uxp.proyecto_id IN (${placeholders}) OR uxp.proyecto_id IS NULL)`, idsReales);
        } else if (sinProyecto) {
            consulta.condicion('uxp.proyecto_id IS NULL');
        } else if (idsReales.length) {
            const placeholders = idsReales.map(() => '?').join(',');
            consulta.condicion(`uxp.proyecto_id IN (${placeholders})`, idsReales);
        } else if (misProyectos !== null) {
            return ok({ usuarios: [] });
        }
    } else if (misProyectos !== null) {
        // "Todos los Proyectos" para una sesión restringida = solo los suyos
        // (nunca incluye usuarios sin proyecto asignado).
        const placeholders = misProyectos.map(() => '?').join(',');
        consulta.condicion(`uxp.proyecto_id IN (${placeholders})`, misProyectos);
    }
    // "Todos los Proyectos" (sin filtro) para una sesión sin restricción: no se
    // agrega condición, así que también incluye a los usuarios sin proyecto
    // asignado (uxp.proyecto_id IS NULL), y a los usuarios con varios proyectos
    // asignados les sale una fila por proyecto.

    const rows = await consulta.obtenerTodos();
    return ok({ usuarios: rows });
}

export async function handleDashboard(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.length) {
        return ok({
            total_usuarios: 0, total_proyectos: 0, total_bloques: 0, promedio_progreso: 0,
            progreso_por_proyecto: [], usuarios_recientes: [],
        });
    }

    const [totalUsuarios, totalProyectos, totalBloques, totalPreguntasRow] = await Promise.all([
        new ConsultaSQL(env.DB, 'seguridad_usuario').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno(),
        new ConsultaSQL(env.DB, 'proyecto').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno(),
        new ConsultaSQL(env.DB, 'bloque').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno(),
        new ConsultaSQL(env.DB, 'bloque_pregunta').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno(),
    ]);
    const totalPreguntasCount = totalPreguntasRow?.c ?? 0;

    // Sin tabla de intento: el progreso de cada usuario es el % de preguntas
    // activas que ya respondió correctamente (una sola oportunidad por pregunta).
    const promedioRow = totalPreguntasCount > 0
        ? await ejecutar(env.DB,
            `SELECT ROUND(AVG(pct), 1) AS promedio FROM (
               SELECT u.id,
                 CAST(COUNT(DISTINCT CASE WHEN qr.correcto = 1 THEN qr.pregunta_id END) AS REAL) / ? * 100 AS pct
               FROM seguridad_usuario u
               JOIN seguridad_rol r ON r.id = u.rol_id
               LEFT JOIN bloque_pregunta_respuesta qr ON qr.usuario_id = u.id
               WHERE r.id != 1 AND u.activo = 1
               GROUP BY u.id
             )`, [totalPreguntasCount], 'first')
        : { promedio: 0 };

    const restriccionProyectoDash = misProyectos !== null
        ? `AND p.id IN (${misProyectos.map(() => '?').join(',')})`
        : '';
    const progresoPorProyecto = await ejecutar(env.DB,
        `SELECT p.nombre,
                ROUND(COALESCE(AVG(
                  CASE WHEN ? = 0 THEN 0 ELSE
                    (SELECT CAST(COUNT(DISTINCT CASE WHEN qr.correcto = 1 THEN qr.pregunta_id END) AS REAL)
                     FROM bloque_pregunta_respuesta qr WHERE qr.usuario_id = u.id) / ? * 100
                  END
                ), 0), 1) AS promedio
         FROM proyecto p
         LEFT JOIN seguridad_usuario_x_proyecto uxp ON uxp.proyecto_id = p.id
         LEFT JOIN seguridad_usuario u ON u.id = uxp.usuario_id AND u.activo = 1
         WHERE p.activo = 1 ${restriccionProyectoDash}
         GROUP BY p.id
         ORDER BY p.nombre`,
        [totalPreguntasCount, totalPreguntasCount, ...(misProyectos ?? [])], 'all');

    const restriccionUsuarioDash = misProyectos !== null
        ? `AND u.id IN (SELECT usuario_id FROM seguridad_usuario_x_proyecto WHERE proyecto_id IN (${misProyectos.map(() => '?').join(',')}))`
        : '';
    const usuariosRecientes = await ejecutar(env.DB,
        `SELECT u.nombre,
                COALESCE((SELECT GROUP_CONCAT(p.nombre, ', ') FROM seguridad_usuario_x_proyecto uxp JOIN proyecto p ON p.id = uxp.proyecto_id WHERE uxp.usuario_id = u.id), '') AS proyecto_nombre,
                ROUND(COALESCE(
                  CASE WHEN ? = 0 THEN 0 ELSE
                    CAST(COUNT(DISTINCT CASE WHEN qr.correcto = 1 THEN qr.pregunta_id END) AS REAL) / ? * 100
                  END
                , 0), 1) AS progreso
         FROM seguridad_usuario u
         LEFT JOIN bloque_pregunta_respuesta qr ON qr.usuario_id = u.id
         WHERE u.activo = 1 ${restriccionUsuarioDash}
         GROUP BY u.id
         ORDER BY u.creado_en DESC
         LIMIT 10`,
        [totalPreguntasCount, totalPreguntasCount, ...(misProyectos ?? [])], 'all');

    return ok({
        total_usuarios: totalUsuarios?.c ?? 0,
        total_proyectos: totalProyectos?.c ?? 0,
        total_bloques: totalBloques?.c ?? 0,
        promedio_progreso: promedioRow?.promedio ?? 0,
        progreso_por_proyecto: progresoPorProyecto,
        usuarios_recientes: usuariosRecientes,
    });
}

export async function handleReports(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.length) {
        return ok({
            resumen: { total_usuarios: 0, total_estudiantes: 0, total_proyectos: 0, total_preguntas: 0, promedio_general: 0 },
            preguntas_dificiles: [],
            progreso_por_proyecto: [],
        });
    }

    const [totalUsuarios, totalEstudiantes, totalProyectos, totalPreguntas] = await Promise.all([
        new ConsultaSQL(env.DB, 'seguridad_usuario u')
            .columnas('COUNT(*) AS c').unir('INNER', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('r.id != 1').obtenerUno(),
        new ConsultaSQL(env.DB, 'seguridad_usuario u')
            .columnas('COUNT(*) AS c').unir('INNER', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('r.id != 1').condicion('u.activo = 1').obtenerUno(),
        new ConsultaSQL(env.DB, 'proyecto').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno(),
        new ConsultaSQL(env.DB, 'bloque_pregunta').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno(),
    ]);

    const totalPreguntasCount = totalPreguntas?.c ?? 0;

    let promedioGeneral = 0;
    if (totalPreguntasCount > 0) {
        const progresoStats = await ejecutar(env.DB,
            `SELECT AVG(pct) AS promedio_general FROM (
               SELECT u.id,
                 CAST(COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS REAL)
                 / ? * 100 AS pct
               FROM seguridad_usuario u
               JOIN seguridad_rol r ON r.id = u.rol_id
               LEFT JOIN bloque_pregunta_respuesta pr ON pr.usuario_id = u.id
               WHERE r.id != 1 AND u.activo = 1
               GROUP BY u.id
             )`,
            [totalPreguntasCount], 'first');
        promedioGeneral = Math.round(progresoStats?.promedio_general ?? 0);
    }

    const preguntasDificilesQuery = new ConsultaSQL(env.DB, 'bloque_pregunta p')
        .columnas('p.id', 'p.pregunta', 'b.titulo AS bloque',
                  'SUM(CASE WHEN pr.correcto = 0 THEN 1 ELSE 0 END) AS errores', 'COUNT(pr.id) AS respuestas')
        .unir('INNER', 'bloque b', 'b.id = p.bloque_id')
        .unir('LEFT', 'bloque_pregunta_respuesta pr', 'pr.pregunta_id = p.id')
        .condicion('p.activo = 1')
        .agruparPor('p.id')
        .ordenarPor('errores DESC')
        .limitar(5);
    if (misProyectos !== null) {
        const placeholders = misProyectos.map(() => '?').join(',');
        preguntasDificilesQuery.condicion(`b.proyecto_id IN (${placeholders})`, misProyectos);
    }
    const preguntasDificiles = await preguntasDificilesQuery.obtenerTodos();

    const restriccionProyecto = misProyectos !== null
        ? `AND proj.id IN (${misProyectos.map(() => '?').join(',')})`
        : '';
    const progresoPorProyecto = await ejecutar(env.DB,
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
         LEFT JOIN seguridad_usuario_x_proyecto uxp ON uxp.proyecto_id = proj.id
         LEFT JOIN seguridad_usuario u ON u.id = uxp.usuario_id AND u.activo = 1
         LEFT JOIN seguridad_rol r ON r.id = u.rol_id AND r.id != 1
         LEFT JOIN bloque_pregunta_respuesta pr ON pr.usuario_id = u.id AND pr.correcto = 1
         WHERE proj.activo = 1 ${restriccionProyecto}
         GROUP BY proj.id
         ORDER BY proj.nombre`,
        [totalPreguntasCount, totalPreguntasCount, ...(misProyectos ?? [])], 'all');

    return ok({
        resumen: {
            total_usuarios: totalUsuarios?.c ?? 0,
            total_estudiantes: totalEstudiantes?.c ?? 0,
            total_proyectos: totalProyectos?.c ?? 0,
            total_preguntas: totalPreguntasCount,
            promedio_general: promedioGeneral,
        },
        preguntas_dificiles: preguntasDificiles,
        progreso_por_proyecto: progresoPorProyecto,
    });
}

export async function handleReporteProgreso(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.length) return ok({ usuarios: [] });

    const url = new URL(request.url);
    const proyectoId = url.searchParams.get('proyecto_id');
    const activo = url.searchParams.get('activo');

    // Sin tabla de intento: el progreso es el % de preguntas activas que el
    // usuario ya respondió correctamente (una sola oportunidad por pregunta).
    const totalPreguntasRow = await new ConsultaSQL(env.DB, 'bloque_pregunta').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno();
    const totalPreguntasCount = totalPreguntasRow?.c ?? 0;

    const condiciones = [];
    const valores = [totalPreguntasCount, totalPreguntasCount];
    let joinProyecto = '';
    if (proyectoId) {
        joinProyecto = 'INNER JOIN seguridad_usuario_x_proyecto uxp_f ON uxp_f.usuario_id = u.id AND uxp_f.proyecto_id = ?';
        valores.push(Number(proyectoId));
    }
    if (activo !== null && activo !== '') { condiciones.push('u.activo = ?'); valores.push(Number(activo)); }
    if (misProyectos !== null) {
        const placeholders = misProyectos.map(() => '?').join(',');
        condiciones.push(`u.id IN (SELECT usuario_id FROM seguridad_usuario_x_proyecto WHERE proyecto_id IN (${placeholders}))`);
        valores.push(...misProyectos);
    }
    const whereExtra = condiciones.length ? `AND ${condiciones.join(' AND ')}` : '';

    const rows = await ejecutar(env.DB,
        `SELECT u.nombre, u.login, r.nombre AS rol,
                COALESCE((SELECT GROUP_CONCAT(p.nombre, ', ') FROM seguridad_usuario_x_proyecto uxp JOIN proyecto p ON p.id = uxp.proyecto_id WHERE uxp.usuario_id = u.id), '') AS proyecto_nombre,
                ROUND(COALESCE(
                  CASE WHEN ? = 0 THEN 0 ELSE
                    CAST(COUNT(DISTINCT CASE WHEN qr.correcto = 1 THEN qr.pregunta_id END) AS REAL) / ? * 100
                  END
                , 0), 1) AS progreso,
                u.activo
         FROM seguridad_usuario u
         LEFT JOIN seguridad_rol r ON r.id = u.rol_id
         LEFT JOIN bloque_pregunta_respuesta qr ON qr.usuario_id = u.id
         ${joinProyecto}
         WHERE 1=1 ${whereExtra}
         GROUP BY u.id
         ORDER BY u.nombre`,
        valores, 'all');
    return ok({ usuarios: rows });
}

export async function handleProgresoEstudiantes(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.length) return ok({ estudiantes: [], respuestas_casos: [] });

    const url = new URL(request.url);
    const proyectoId = url.searchParams.get('proyecto_id');
    const activo = url.searchParams.get('activo');

    const totalPreguntasRow = await new ConsultaSQL(env.DB, 'bloque_pregunta').columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno();
    const totalPreguntasCount = totalPreguntasRow?.c ?? 0;

    const condicionesEst = [];
    const valoresEst = [];
    let joinProyectoEst = '';
    if (proyectoId) {
        joinProyectoEst = 'INNER JOIN seguridad_usuario_x_proyecto uxp_f ON uxp_f.usuario_id = u.id AND uxp_f.proyecto_id = ?';
        valoresEst.push(Number(proyectoId));
    }
    if (activo !== null && activo !== '') { condicionesEst.push('u.activo = ?'); valoresEst.push(Number(activo)); }
    if (misProyectos !== null) {
        const placeholders = misProyectos.map(() => '?').join(',');
        condicionesEst.push(`u.id IN (SELECT usuario_id FROM seguridad_usuario_x_proyecto WHERE proyecto_id IN (${placeholders}))`);
        valoresEst.push(...misProyectos);
    }
    const whereEst = condicionesEst.length ? `WHERE ${condicionesEst.join(' AND ')}` : '';

    // "Bloque completado" = ya respondio todas las preguntas activas de ese
    // bloque (sin tabla de intento, se calcula al vuelo).
    const estudiantes = await ejecutar(env.DB,
        `SELECT u.id AS usuario_id, u.nombre, u.apellido1 AS apellido, u.login, u.activo,
                COALESCE((SELECT GROUP_CONCAT(p.nombre, ', ') FROM seguridad_usuario_x_proyecto uxp JOIN proyecto p ON p.id = uxp.proyecto_id WHERE uxp.usuario_id = u.id), '') AS proyecto_nombre,
                (SELECT COUNT(*) FROM bloque b
                 WHERE b.activo = 1
                   AND (SELECT COUNT(*) FROM bloque_pregunta bp WHERE bp.bloque_id = b.id AND bp.activo = 1) > 0
                   AND (SELECT COUNT(*) FROM bloque_pregunta bp WHERE bp.bloque_id = b.id AND bp.activo = 1) =
                       (SELECT COUNT(*) FROM bloque_pregunta_respuesta qr JOIN bloque_pregunta bp2 ON bp2.id = qr.pregunta_id WHERE bp2.bloque_id = b.id AND qr.usuario_id = u.id)
                ) AS bloques_completados,
                (SELECT COUNT(*) FROM bloque b WHERE b.activo = 1 AND b.proyecto_id IN (SELECT proyecto_id FROM seguridad_usuario_x_proyecto WHERE usuario_id = u.id)) AS total_bloques,
                ROUND(COALESCE(
                  CASE WHEN ? = 0 THEN 0 ELSE
                    CAST(COUNT(DISTINCT CASE WHEN qr.correcto = 1 THEN qr.pregunta_id END) AS REAL) / ? * 100
                  END
                , 0), 1) AS progreso,
                COUNT(DISTINCT bcr.caso_id) AS casos_respondidos
         FROM seguridad_usuario u
         LEFT JOIN bloque_pregunta_respuesta qr ON qr.usuario_id = u.id
         LEFT JOIN bloque_caso_respuesta bcr ON bcr.usuario_id = u.id
         ${joinProyectoEst}
         ${whereEst}
         GROUP BY u.id
         ORDER BY u.nombre`,
        [totalPreguntasCount, totalPreguntasCount, ...valoresEst], 'all');

    // Respuestas de casos por estudiante (para descarga). El proyecto es el
    // del propio caso (via su bloque), no el del estudiante.
    const respuestasQuery = new ConsultaSQL(env.DB, 'bloque_caso_respuesta bcr')
        .columnas('bcr.usuario_id', 'u.nombre AS estudiante', 'p.nombre AS proyecto',
                  'bc.titulo AS caso_titulo', 'bcr.respuesta', 'bcr.creado_en')
        .unir('INNER', 'seguridad_usuario u', 'u.id = bcr.usuario_id')
        .unir('INNER', 'bloque_caso bc', 'bc.id = bcr.caso_id')
        .unir('INNER', 'bloque b', 'b.id = bc.bloque_id')
        .unir('LEFT', 'proyecto p', 'p.id = b.proyecto_id')
        .ordenarPor('u.nombre, bc.titulo');
    if (misProyectos !== null) {
        const placeholders = misProyectos.map(() => '?').join(',');
        respuestasQuery.condicion(`b.proyecto_id IN (${placeholders})`, misProyectos);
    }
    const respuestas = await respuestasQuery.obtenerTodos();

    return ok({
        estudiantes,
        respuestas_casos: respuestas,
    });
}
