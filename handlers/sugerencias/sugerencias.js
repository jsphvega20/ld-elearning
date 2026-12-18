// handlers/sugerencias.js - Sugerencias enviadas desde el botón global (sin
// seguridad, igual que Actualizar contraseña / Cerrar sesión) y su revisión
// en el Monitor de Sugerencias (con seguridad de menú y de acción).
import { ok, err, esVacio, validarTexto, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, expresion } from '../db/sql.js';
import { tieneAccion, ACCION_ID } from '../seguridad/seguridad.js';

export async function handleSugerencias(request, env, session) {
    if (request.method === 'GET') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.SUGERENCIAS_ATENDER)) return err('No tienes permisos para realizar esta acción', 403);
        const rows = await new ConsultaSQL(env.DB, 'sugerencia s')
            .columnas(
                's.id', 's.login', 's.comentario', 's.atendido', 's.creado_en',
                "TRIM(COALESCE(u.nombre || ' ' || u.apellido1 || ' ' || u.apellido2, s.login)) AS usuario_nombre",
            )
            .unir('LEFT', 'seguridad_usuario u', 'u.login = s.login')
            .ordenarPor('s.creado_en DESC, s.id DESC')
            .obtenerTodos();
        return ok({ sugerencias: rows });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { comentario } = body;
        if (esVacio(comentario)) return err('El comentario es requerido');
        const errorValidacion = validarTexto(comentario, 2000, 'El comentario');
        if (errorValidacion) return err(errorValidacion);
        const result = await insertar(env.DB, 'sugerencia', {
            login: session.login ?? '', comentario, atendido: 0,
            creado_en: expresion(AHORA_CR),
        });
        return ok({ id: result.meta.last_row_id, message: 'Sugerencia enviada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleSugerencia(request, env, session, id) {
    if (request.method !== 'PUT') return err('Method Not Allowed', 405);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.SUGERENCIAS_ATENDER)) return err('No tienes permisos para realizar esta acción', 403);
    const body = await request.json().catch(() => ({}));
    const { atendido } = body;
    if (atendido === undefined) return err('Nada que actualizar');
    await actualizar(env.DB, 'sugerencia', id, { atendido: atendido ? 1 : 0 });
    return ok({ message: 'Sugerencia actualizada' });
}
