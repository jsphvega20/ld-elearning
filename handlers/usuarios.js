// handlers/usuarios.js - Roles y usuarios (CRUD)
import { ok, err, hashPassword } from './lib.js';

export async function handleRoles(request, env, session) {
    if (request.method === 'GET') {
        const rows = await env.DB.prepare(
            `SELECT id, nombre, activo, requiere_proyecto FROM seguridad_rol WHERE id != 1 ORDER BY id`
        ).all();
        return ok({ roles: rows.results });
    }
    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, activo = 1, requiere_proyecto = 1 } = body;
        if (!nombre) return err('nombre es requerido');
        try {
            const r = await env.DB.prepare(
                `INSERT INTO seguridad_rol (nombre, activo, requiere_proyecto, creado_por, actualizado_por)
                 VALUES (?, ?, ?, ?, ?)`
            ).bind(nombre.trim(), activo ? 1 : 0, requiere_proyecto ? 1 : 0,
                   session.login ?? '', session.login ?? '').run();
            return ok({ id: r.meta.last_row_id, message: 'Rol creado' }, 201);
        } catch (e) {
            if (e.message?.includes('UNIQUE')) return err('Nombre de rol ya existe', 409);
            throw e;
        }
    }
    return err('Method Not Allowed', 405);
}

export async function handleRol(request, env, session, id) {
    if (!session.userId) return err('Acceso denegado', 403);
    if (request.method === 'GET') {
        const row = await env.DB.prepare(
            'SELECT id, nombre, activo, requiere_proyecto FROM seguridad_rol WHERE id = ?'
        ).bind(id).first();
        if (!row) return err('Rol no encontrado', 404);
        return ok({ rol: row });
    }
    if (request.method === 'PUT') {
        const body = await request.json().catch(() => ({}));
        const { nombre, activo, requiere_proyecto } = body;
        const sets = [];
        const vals = [];
        if (nombre !== undefined) { sets.push('nombre = ?'); vals.push(nombre.trim()); }
        if (activo !== undefined) { sets.push('activo = ?'); vals.push(activo ? 1 : 0); }
        if (requiere_proyecto !== undefined) { sets.push('requiere_proyecto = ?'); vals.push(requiere_proyecto ? 1 : 0); }
        if (!sets.length) return err('Nada que actualizar');
        sets.push('actualizado_por = ?'); vals.push(session.login ?? '');
        vals.push(id);
        try {
            await env.DB.prepare(`UPDATE seguridad_rol SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
            return ok({ message: 'Rol actualizado' });
        } catch (e) {
            if (e.message?.includes('UNIQUE')) return err('Nombre de rol ya existe', 409);
            throw e;
        }
    }
    if (request.method === 'DELETE') {
        const existing = await env.DB.prepare('SELECT nombre FROM seguridad_rol WHERE id = ?').bind(id).first();
        if (!existing) return err('Rol no encontrado', 404);
        if (Number(id) === 1) return err('No se puede eliminar el rol administrador', 403);
        const count = await env.DB.prepare(
            'SELECT COUNT(*) AS c FROM seguridad_usuario WHERE rol_id = ?'
        ).bind(id).first();
        if ((count?.c ?? 0) > 0) return err('No se puede eliminar un rol con usuarios asignados', 409);
        await env.DB.prepare('DELETE FROM seguridad_menu_x_rol WHERE rol_id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM seguridad_rol WHERE id = ?').bind(id).run();
        return ok({ message: 'Rol eliminado' });
    }
    return err('Method Not Allowed', 405);
}

export async function handleUserResetPassword(request, env, session, id) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Acceso denegado', 403);
    const row = await env.DB.prepare(
        `SELECT r.id AS rol_id FROM seguridad_usuario u JOIN seguridad_rol r ON r.id = u.rol_id WHERE u.id = ? LIMIT 1`
    ).bind(id).first();
    if (!row) return err('Usuario no encontrado', 404);
    if (row.rol_id === 1) return err('No se puede reiniciar la contrasena del administrador', 403);
    const hash = await hashPassword('12345678');
    await env.DB.prepare(
        `UPDATE seguridad_usuario SET password_hash = ?, primer_ingreso = 1, actualizado_en = datetime('now', '-6 hours'), actualizado_por = ? WHERE id = ?`
    ).bind(hash, session.login ?? '', id).run();
    return ok({ message: 'Contrasena reiniciada' });
}

export async function handleUsers(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const proyecto = url.searchParams.get('proyecto_id');
        const rolFilter = url.searchParams.get('rol');
        let q = `SELECT u.id, u.nombre, u.apellido, u.correo, u.login, r.nombre AS rol, u.proyecto_id, u.activo, u.primer_ingreso,
                        p.nombre AS proyecto_nombre
                 FROM seguridad_usuario u
                 LEFT JOIN proyecto p ON p.id = u.proyecto_id
                 LEFT JOIN seguridad_rol r ON r.id = u.rol_id
                 WHERE (r.id IS NULL OR r.id != 1)`;
        const params = [];
        if (proyecto) { q += ' AND u.proyecto_id = ?'; params.push(Number(proyecto)); }
        if (rolFilter) { q += ' AND r.nombre = ?'; params.push(rolFilter); }
        q += ' ORDER BY u.nombre';
        const rows = await env.DB.prepare(q).bind(...params).all();

        const progresoMap = {};
        if (rows.results.length > 0) {
            const totalPreguntas = await env.DB.prepare('SELECT COUNT(*) AS c FROM bloque_pregunta WHERE activo = 1').first();
            const total = totalPreguntas?.c ?? 0;
            if (total > 0) {
                for (const u of rows.results) {
                    const done = await env.DB.prepare(
                        'SELECT COUNT(*) AS c FROM bloque_progreso WHERE usuario_id = ? AND correcto = 1'
                    ).bind(u.id).first();
                    progresoMap[u.id] = Math.round(((done?.c ?? 0) / total) * 100);
                }
            }
        }

        const result = rows.results.map(r => ({ ...r, progreso: progresoMap[r.id] ?? 0 }));
        return ok({ usuarios: result });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, apellido = '', correo, login, rol: newRol, rol_id: newRolId, proyecto_id, activo = 1 } = body;

        if (!nombre) return err('nombre es requerido');
        if (!correo) return err('correo es requerido');
        if (!login) return err('login es requerido');

        let finalRolId = null;
        if (newRolId != null && newRolId !== '') {
            const check = await env.DB.prepare(
                `SELECT id FROM seguridad_rol WHERE id = ? AND id != 1`
            ).bind(Number(newRolId)).first();
            if (!check) return err('Rol no encontrado');
            finalRolId = Number(newRolId);
        } else if (newRol) {
            const rolRow = await env.DB.prepare(
                `SELECT id FROM seguridad_rol WHERE nombre = ? AND id != 1`
            ).bind(newRol).first();
            if (!rolRow) return err('Rol no encontrado');
            finalRolId = rolRow.id;
        }

        let finalProyectoId = null;
        if (proyecto_id != null && proyecto_id !== '') {
            const pCheck = await env.DB.prepare('SELECT id FROM proyecto WHERE id = ?').bind(Number(proyecto_id)).first();
            if (!pCheck) return err('Proyecto no encontrado');
            finalProyectoId = Number(proyecto_id);
        }

        const hash = await hashPassword('12345678');
        try {
            const result = await env.DB.prepare(
                `INSERT INTO seguridad_usuario (nombre, apellido, correo, login, password_hash, rol_id, proyecto_id, activo, primer_ingreso,
                 creado_en, actualizado_en, creado_por, actualizado_por)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1,
                 datetime('now', '-6 hours'), datetime('now', '-6 hours'), ?, ?)`
            ).bind(nombre, apellido, correo ?? null, login ?? null, hash, finalRolId, finalProyectoId, activo ? 1 : 0,
                   session.login ?? '', session.login ?? '').run();
            return ok({ id: result.meta.last_row_id, message: 'Usuario creado' }, 201);
        } catch (e) {
            if (e.message?.includes('UNIQUE')) return err('Correo o login ya registrado', 409);
            throw e;
        }
    }

    return err('Method Not Allowed', 405);
}

export async function handleUser(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, apellido, correo, login, rol, proyecto_id, activo } = body;

        const existing = await env.DB.prepare(
            `SELECT u.id, r.nombre AS rol, r.id AS rol_id FROM seguridad_usuario u LEFT JOIN seguridad_rol r ON r.id = u.rol_id WHERE u.id = ? LIMIT 1`
        ).bind(id).first();
        if (!existing) return err('Usuario no encontrado', 404);
        if (existing.rol_id === 1) return err('No se puede modificar el administrador', 403);

        const sets = [];
        const vals = [];
        if (nombre !== undefined) { sets.push('nombre = ?'); vals.push(nombre); }
        if (apellido !== undefined) { sets.push('apellido = ?'); vals.push(apellido); }
        if (correo !== undefined) { sets.push('correo = ?'); vals.push(correo); }
        if (login !== undefined) { sets.push('login = ?'); vals.push(login || null); }
        if (rol !== undefined) {
            if (rol) {
                const rolRow = await env.DB.prepare('SELECT id FROM seguridad_rol WHERE nombre = ? AND id != 1').bind(rol).first();
                if (!rolRow) return err('Rol no encontrado');
                sets.push('rol_id = ?'); vals.push(rolRow.id);
            } else {
                sets.push('rol_id = ?'); vals.push(null);
            }
        }
        if (proyecto_id !== undefined) {
            if (proyecto_id != null && proyecto_id !== '') {
                const pCheck = await env.DB.prepare('SELECT id FROM proyecto WHERE id = ?').bind(Number(proyecto_id)).first();
                if (!pCheck) return err('Proyecto no encontrado');
                sets.push('proyecto_id = ?'); vals.push(Number(proyecto_id));
            } else {
                sets.push('proyecto_id = ?'); vals.push(null);
            }
        }
        if (activo !== undefined) { sets.push('activo = ?'); vals.push(activo ? 1 : 0); }
        sets.push("actualizado_en = datetime('now', '-6 hours')");
        sets.push('actualizado_por = ?'); vals.push(session.login ?? '');
        vals.push(id);

        await env.DB.prepare(`UPDATE seguridad_usuario SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
        return ok({ message: 'Usuario actualizado' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Acceso denegado', 403);
        const row = await env.DB.prepare(
            `SELECT u.id, r.id AS rol_id FROM seguridad_usuario u LEFT JOIN seguridad_rol r ON r.id = u.rol_id WHERE u.id = ? LIMIT 1`
        ).bind(id).first();
        if (!row) return err('Usuario no encontrado', 404);
        if (row.rol_id === 1) return err('No se puede eliminar el administrador', 403);

        await env.DB.prepare('DELETE FROM bloque_progreso WHERE usuario_id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM seguridad_usuario WHERE id = ?').bind(id).run();
        return ok({ message: 'Usuario eliminado' });
    }

    return err('Method Not Allowed', 405);
}
