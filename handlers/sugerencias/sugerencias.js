// handlers/sugerencias.js - Sugerencias enviadas desde el botón global (sin
// seguridad, igual que Actualizar contraseña / Cerrar sesión) y su revisión
// en el Monitor de Sugerencias (con seguridad de menú y de acción).
import { ok, err, esVacio, validarTexto, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, expresion } from '../db/sql.js';
import { tieneAccion, ACCION_ID } from '../seguridad/seguridad.js';

export async function handleSugerencias(request, env, session) {
    if (request.method === 'GET') {
        const rows = await new ConsultaSQL(env.DB, 'sugerencia')
            .columnas('id', 'login', 'titulo', 'comentario', 'atendido', 'creado_en')
            .ordenarPor('creado_en DESC, id DESC')
            .obtenerTodos();
        return ok({ sugerencias: rows });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { titulo, comentario } = body;
        if (esVacio(titulo)) return err('El título es requerido');
        if (esVacio(comentario)) return err('El comentario es requerido');
        const errorValidacion = [
            validarTexto(titulo, 150, 'El título'),
            validarTexto(comentario, 2000, 'El comentario'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const result = await insertar(env.DB, 'sugerencia', {
            login: session.login ?? '', titulo, comentario, atendido: 0,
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
