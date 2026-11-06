// handlers/seguridad.js - Opciones de menu y permisos por rol
import { ok, err } from './lib.js';

export async function handleOpciones(request, env, session) {
    if (request.method === 'GET') {
        if (!session.userId) return err('No autorizado', 401);
        const rows = await env.DB.prepare(
            `SELECT id, padre_id, nombre, icono, ruta, orden, activo FROM seguridad_menu ORDER BY orden, nombre`
        ).all();
        return ok({ opciones: rows.results });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('No autorizado', 401);
        const body = await request.json().catch(() => ({}));
        const { padre_id = null, nombre, icono = '', ruta = '', orden = 0 } = body;
        if (!nombre) return err('nombre es requerido');
        const result = await env.DB.prepare(
            `INSERT INTO seguridad_menu (padre_id, nombre, icono, ruta, orden, creado_en, creado_por)
             VALUES (?, ?, ?, ?, ?, datetime('now', '-6 hours'), ?)`
        ).bind(padre_id, nombre, icono, ruta, orden, session.login ?? '').run();
        return ok({ id: result.meta.last_row_id, message: 'Opcion creada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleOpcion(request, env, session, id) {
    if (!session.userId) return err('No autorizado', 401);

    if (request.method === 'PUT') {
        const body = await request.json().catch(() => ({}));
        const { nombre, icono, ruta, orden, activo, padre_id } = body;
        const sets = [];
        const vals = [];
        if (nombre !== undefined) { sets.push('nombre = ?'); vals.push(nombre); }
        if (icono !== undefined) { sets.push('icono = ?'); vals.push(icono); }
        if (ruta !== undefined) { sets.push('ruta = ?'); vals.push(ruta); }
        if (orden !== undefined) { sets.push('orden = ?'); vals.push(orden); }
        if (activo !== undefined) { sets.push('activo = ?'); vals.push(activo ? 1 : 0); }
        if (padre_id !== undefined) { sets.push('padre_id = ?'); vals.push(padre_id); }
        if (!sets.length) return err('Nada que actualizar');
        vals.push(id);
        await env.DB.prepare(`UPDATE seguridad_menu SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
        return ok({ message: 'Opcion actualizada' });
    }

    if (request.method === 'DELETE') {
        const hijos = await env.DB.prepare('SELECT COUNT(*) AS c FROM seguridad_menu WHERE padre_id = ?').bind(id).first();
        if (hijos?.c > 0) return err('No se puede eliminar una opcion con hijos', 409);
        await env.DB.prepare('DELETE FROM seguridad_menu_x_rol WHERE opcion_id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM seguridad_menu WHERE id = ?').bind(id).run();
        return ok({ message: 'Opcion eliminada' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleOpcionesXRol(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const rolId = url.searchParams.get('rol_id');
        let q = `SELECT oxr.id, oxr.rol_id, oxr.opcion_id, r.nombre AS rol_nombre,
                        o.nombre AS opcion_nombre, o.padre_id
                 FROM seguridad_menu_x_rol oxr
                 JOIN seguridad_rol r ON r.id = oxr.rol_id
                 JOIN seguridad_menu o ON o.id = oxr.opcion_id`;
        const params = [];
        if (rolId) { q += ' WHERE oxr.rol_id = ?'; params.push(Number(rolId)); }
        q += ' ORDER BY r.nombre, o.orden';
        const rows = await env.DB.prepare(q).bind(...params).all();
        return ok({ asignaciones: rows.results });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { rol_id, opcion_id } = body;
        if (!rol_id || !opcion_id) return err('rol_id y opcion_id son requeridos');
        try {
            const result = await env.DB.prepare(
                `INSERT INTO seguridad_menu_x_rol (rol_id, opcion_id, creado_en, creado_por)
                 VALUES (?, ?, datetime('now', '-6 hours'), ?)`
            ).bind(Number(rol_id), Number(opcion_id), session.login ?? '').run();
            return ok({ id: result.meta.last_row_id, message: 'Asignacion creada' }, 201);
        } catch (e) {
            if (e.message?.includes('UNIQUE')) return err('Esa opcion ya esta asignada a ese rol', 409);
            throw e;
        }
    }

    if (request.method === 'DELETE') {
        const body = await request.json().catch(() => ({}));
        const { rol_id, opcion_id } = body;
        if (!rol_id || !opcion_id) return err('rol_id y opcion_id son requeridos');
        await env.DB.prepare('DELETE FROM seguridad_menu_x_rol WHERE rol_id = ? AND opcion_id = ?')
            .bind(Number(rol_id), Number(opcion_id)).run();
        return ok({ message: 'Asignacion eliminada' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleMisOpciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const n2Rows = await env.DB.prepare(
        `SELECT sm.id, sm.padre_id, sm.nombre, sm.icono, sm.ruta, sm.orden
         FROM seguridad_menu sm
         INNER JOIN seguridad_menu_x_rol smr ON smr.opcion_id = sm.id AND smr.rol_id = ?
         WHERE sm.activo = 1 AND sm.padre_id IS NOT NULL
         ORDER BY sm.orden, sm.nombre`
    ).bind(session.rolId).all();

    const padreIds = [...new Set(n2Rows.results.map(r => r.padre_id).filter(Boolean))];

    let n1 = [];
    if (padreIds.length > 0) {
        const placeholders = padreIds.map(() => '?').join(',');
        const n1Rows = await env.DB.prepare(
            `SELECT id, NULL AS padre_id, nombre, icono, '' AS ruta, orden
             FROM seguridad_menu WHERE id IN (${placeholders}) AND activo = 1
             ORDER BY orden, nombre`
        ).bind(...padreIds).all();
        n1 = n1Rows.results;
    }

    return ok({ opciones: [...n1, ...n2Rows.results] });
}
