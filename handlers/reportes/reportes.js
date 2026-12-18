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
            'u.login', 'u.correo', 'u.es_coordinador', 'u.es_estudiante', 'u.activo', 'u.actualizado_en',
        )
        .unir('LEFT', 'seguridad_rol_x_proyecto uxp', 'uxp.rol_id = u.rol_id')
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
         LEFT JOIN seguridad_rol_x_proyecto rxp ON rxp.proyecto_id = p.id
         LEFT JOIN seguridad_usuario u ON u.rol_id = rxp.rol_id AND u.activo = 1
         WHERE p.activo = 1 ${restriccionProyectoDash}
         GROUP BY p.id
         ORDER BY p.nombre`,
        [totalPreguntasCount, totalPreguntasCount, ...(misProyectos ?? [])], 'all');

    const restriccionUsuarioDash = misProyectos !== null
        ? `AND u.rol_id IN (SELECT rol_id FROM seguridad_rol_x_proyecto WHERE proyecto_id IN (${misProyectos.map(() => '?').join(',')}))`
        : '';
    const usuariosRecientes = await ejecutar(env.DB,
        `SELECT u.nombre,
                COALESCE((SELECT GROUP_CONCAT(p.nombre, ', ') FROM seguridad_rol_x_proyecto rxp JOIN proyecto p ON p.id = rxp.proyecto_id WHERE rxp.rol_id = u.rol_id), '') AS proyecto_nombre,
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
        joinProyecto = 'INNER JOIN seguridad_rol_x_proyecto uxp_f ON uxp_f.rol_id = u.rol_id AND uxp_f.proyecto_id = ?';
        valores.push(Number(proyectoId));
    }
    if (activo !== null && activo !== '') { condiciones.push('u.activo = ?'); valores.push(Number(activo)); }
    if (misProyectos !== null) {
        const placeholders = misProyectos.map(() => '?').join(',');
        condiciones.push(`u.rol_id IN (SELECT rol_id FROM seguridad_rol_x_proyecto WHERE proyecto_id IN (${placeholders}))`);
        valores.push(...misProyectos);
    }
    const whereExtra = condiciones.length ? `AND ${condiciones.join(' AND ')}` : '';

    const rows = await ejecutar(env.DB,
        `SELECT u.nombre, u.login, r.nombre AS rol,
                COALESCE((SELECT GROUP_CONCAT(p.nombre, ', ') FROM seguridad_rol_x_proyecto rxp JOIN proyecto p ON p.id = rxp.proyecto_id WHERE rxp.rol_id = u.rol_id), '') AS proyecto_nombre,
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

// Reporte "Progreso por Estudiante": sigue el mismo patron de wizard que
// Usuarios por Proyecto (paso 1 Proyectos, paso 2 Estudiantes, paso 3
// Bloques, paso 4 Resumen). Cada paso acota al siguiente: sin estudiantes o
// bloques en el alcance resultante, no hay nada que calcular.
export async function handleProgresoPorEstudiante(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.length) return ok({ estudiantes: [], respuestas: [] });

    const url = new URL(request.url);
    const parseIds = (param) => {
        const v = url.searchParams.get(param);
        if (!v) return null;
        return v.split(',').map(Number).filter(Number.isFinite);
    };
    const proyectoIdsParam = parseIds('proyecto_id');
    const estudianteIdsParam = parseIds('estudiante_id');
    const bloqueIdsParam = parseIds('bloque_id');

    // null = sin restricción (todos los proyectos); si la sesión está
    // restringida, nunca puede salirse de su propio alcance.
    let proyectoScope = null;
    if (proyectoIdsParam) {
        proyectoScope = misProyectos !== null ? proyectoIdsParam.filter(id => misProyectos.includes(id)) : proyectoIdsParam;
    } else if (misProyectos !== null) {
        proyectoScope = misProyectos;
    }
    if (proyectoScope !== null && !proyectoScope.length) return ok({ estudiantes: [], respuestas: [] });

    // Estudiantes en alcance: es_estudiante = 1, asignados (asignación
    // directa, pestaña "Proyectos" de Usuarios) a alguno de los proyectos en
    // alcance, y dentro de lo elegido explícitamente en el paso 2.
    const estQuery = new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('u.id', 'u.nombre', 'u.apellido1 AS apellido', 'u.apellido2', 'u.login', 'u.activo')
        .condicion('u.es_estudiante = 1')
        .ordenarPor('u.nombre, u.apellido1');
    if (proyectoScope !== null) {
        const ph = proyectoScope.map(() => '?').join(',') || 'NULL';
        estQuery.condicion(`EXISTS (SELECT 1 FROM seguridad_usuario_x_proyecto uxp WHERE uxp.usuario_id = u.id AND uxp.proyecto_id IN (${ph}))`, proyectoScope);
    }
    if (estudianteIdsParam) {
        const ph = estudianteIdsParam.map(() => '?').join(',') || 'NULL';
        estQuery.condicion(`u.id IN (${ph})`, estudianteIdsParam);
    }
    const estudiantes = await estQuery.obtenerTodos();
    if (!estudiantes.length) return ok({ estudiantes: [], respuestas: [] });
    const estudianteIds = estudiantes.map(e => e.id);

    // Bloques en alcance: activos, dentro de los proyectos en alcance, y
    // dentro de lo elegido explícitamente en el paso 3.
    const bloqueQuery = new ConsultaSQL(env.DB, 'bloque b')
        .columnas('b.id', 'b.titulo', 'b.proyecto_id')
        .condicion('b.activo = 1');
    if (proyectoScope !== null) {
        const ph = proyectoScope.map(() => '?').join(',') || 'NULL';
        bloqueQuery.condicion(`b.proyecto_id IN (${ph})`, proyectoScope);
    }
    if (bloqueIdsParam) {
        const ph = bloqueIdsParam.map(() => '?').join(',') || 'NULL';
        bloqueQuery.condicion(`b.id IN (${ph})`, bloqueIdsParam);
    }
    const bloques = await bloqueQuery.obtenerTodos();
    const bloquesPorProyecto = {};
    bloques.forEach(b => { (bloquesPorProyecto[b.proyecto_id] ??= []).push(b.id); });
    const bloqueIds = bloques.map(b => b.id);

    const nombreEstudiante = e => ({ nombre: e.nombre, apellido: [e.apellido, e.apellido2].filter(Boolean).join(' ') });
    // Sin bloques en alcance no hay nada que nadie haya podido responder: el
    // reporte solo muestra estudiantes con al menos una respuesta (ver más
    // abajo), así que aquí ya se sabe que la lista va a salir vacía.
    if (!bloqueIds.length) return ok({ estudiantes: [], respuestas: [] });

    // Proyectos asignados a cada estudiante: define la columna "Proyecto" y,
    // junto con bloquesPorProyecto, cuáles de los bloqueIds le aplican a
    // cada quien (solo los de SUS proyectos, no los de otro estudiante).
    const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto uxp')
        .columnas('uxp.usuario_id', 'uxp.proyecto_id', 'p.nombre AS proyecto_nombre')
        .unir('INNER', 'proyecto p', 'p.id = uxp.proyecto_id')
        .condicion(`uxp.usuario_id IN (${estudianteIds.map(() => '?').join(',')})`, estudianteIds)
        .obtenerTodos();
    const proyectosPorEstudiante = {};
    asignaciones.forEach(a => { (proyectosPorEstudiante[a.usuario_id] ??= []).push(a); });

    const phBloques = bloqueIds.map(() => '?').join(',');
    const phEst = estudianteIds.map(() => '?').join(',');
    const [casosPorBloque, preguntasPorBloque] = await Promise.all([
        new ConsultaSQL(env.DB, 'bloque_caso').columnas('id', 'bloque_id')
            .condicion('activo = 1').condicion(`bloque_id IN (${phBloques})`, bloqueIds).obtenerTodos(),
        new ConsultaSQL(env.DB, 'bloque_pregunta').columnas('id', 'bloque_id')
            .condicion('activo = 1').condicion(`bloque_id IN (${phBloques})`, bloqueIds).obtenerTodos(),
    ]);
    const totalItemsPorBloque = {};
    casosPorBloque.forEach(c => { totalItemsPorBloque[c.bloque_id] = (totalItemsPorBloque[c.bloque_id] ?? 0) + 1; });
    preguntasPorBloque.forEach(p => { totalItemsPorBloque[p.bloque_id] = (totalItemsPorBloque[p.bloque_id] ?? 0) + 1; });

    // Detalle de respuestas (casos y preguntas) para la tabla que se abre con
    // la flecha de cada estudiante. "Correcta/Incorrecta" solo aplica a
    // preguntas de opción múltiple o verdadero/falso; para casos y preguntas
    // de calificación ("estrella") no existe ese concepto, así que va "NA".
    const [casoRespuestas, preguntaRespuestas] = await Promise.all([
        new ConsultaSQL(env.DB, 'bloque_caso_respuesta bcr')
            .columnas('bcr.usuario_id', 'bc.bloque_id', 'bc.titulo AS pregunta', 'bcr.respuesta', 'bcr.creado_en')
            .unir('INNER', 'bloque_caso bc', 'bc.id = bcr.caso_id')
            .condicion(`bcr.usuario_id IN (${phEst})`, estudianteIds)
            .condicion(`bc.bloque_id IN (${phBloques})`, bloqueIds)
            .obtenerTodos(),
        new ConsultaSQL(env.DB, 'bloque_pregunta_respuesta qr')
            .columnas('qr.usuario_id', 'bp.bloque_id', 'bp.pregunta', 'bp.tipo', 'qr.respuesta', 'qr.correcto', 'qr.creado_en')
            .unir('INNER', 'bloque_pregunta bp', 'bp.id = qr.pregunta_id')
            .condicion(`qr.usuario_id IN (${phEst})`, estudianteIds)
            .condicion(`bp.bloque_id IN (${phBloques})`, bloqueIds)
            .obtenerTodos(),
    ]);

    const TIPOS_CALIFICABLES = ['opcion_multiple', 'verdadero_falso'];
    const bloqueNombre = Object.fromEntries(bloques.map(b => [b.id, b.titulo]));
    const respondidosPorUsuarioBloque = {};
    const marcarRespondido = (usuarioId, bloqueId) => {
        respondidosPorUsuarioBloque[usuarioId] ??= {};
        respondidosPorUsuarioBloque[usuarioId][bloqueId] = (respondidosPorUsuarioBloque[usuarioId][bloqueId] ?? 0) + 1;
    };
    const respuestas = [];
    casoRespuestas.forEach(r => {
        marcarRespondido(r.usuario_id, r.bloque_id);
        respuestas.push({
            usuario_id: r.usuario_id, tipo: 'Caso', pregunta: r.pregunta, respuesta: r.respuesta,
            bloque_nombre: bloqueNombre[r.bloque_id] ?? '', correcta: 'NA', creado_en: r.creado_en,
        });
    });
    preguntaRespuestas.forEach(r => {
        marcarRespondido(r.usuario_id, r.bloque_id);
        const correcta = TIPOS_CALIFICABLES.includes(r.tipo) ? (r.correcto ? 'Correcta' : 'Incorrecta') : 'NA';
        respuestas.push({
            usuario_id: r.usuario_id, tipo: 'Pregunta', pregunta: r.pregunta, respuesta: r.respuesta,
            bloque_nombre: bloqueNombre[r.bloque_id] ?? '', correcta, creado_en: r.creado_en,
        });
    });
    respuestas.sort((a, b) => (a.creado_en < b.creado_en ? -1 : a.creado_en > b.creado_en ? 1 : 0));

    // Solo interesan estudiantes con progreso real: al menos una pregunta o
    // un caso respondido dentro del alcance elegido (proyectos/bloques). Un
    // "0 de 40" para alguien que no ha empezado no aporta nada al reporte.
    const idsConProgreso = new Set(Object.keys(respondidosPorUsuarioBloque).map(Number));
    const resultado = estudiantes.filter(e => idsConProgreso.has(e.id)).map(e => {
        const proyectosEst = proyectosPorEstudiante[e.id] ?? [];
        const bloqueIdsEst = proyectosEst.flatMap(p => bloquesPorProyecto[p.proyecto_id] ?? []);
        const totalBloques = bloqueIdsEst.length;
        const completados = bloqueIdsEst.filter(bId => {
            const total = totalItemsPorBloque[bId] ?? 0;
            return total > 0 && (respondidosPorUsuarioBloque[e.id]?.[bId] ?? 0) >= total;
        }).length;
        return {
            usuario_id: e.id, ...nombreEstudiante(e), login: e.login, activo: e.activo,
            proyecto_nombre: proyectosEst.map(p => p.proyecto_nombre).join(', '),
            total_bloques: totalBloques, bloques_completados: completados,
            progreso: totalBloques ? Math.round((completados / totalBloques) * 100) : 0,
        };
    });

    return ok({ estudiantes: resultado, respuestas });
}
