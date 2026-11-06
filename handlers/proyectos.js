// handlers/proyectos.js - Proyectos (CRUD)
import { ok, err } from './lib.js';

export async function handleProjects(request, env, session) {
    if (request.method === 'GET') {
        const rows = await env.DB.prepare(
            `SELECT p.id, p.nombre, p.descripcion, p.activo, p.creado_en, p.creado_por,
                    p.actualizado_en, p.actualizado_por,
                    COUNT(DISTINCT u.id) AS participantes
             FROM proyecto p
             LEFT JOIN seguridad_usuario u ON u.proyecto_id = p.id AND u.activo = 1
             LEFT JOIN seguridad_rol r ON r.id = u.rol_id
             GROUP BY p.id ORDER BY p.nombre`
        ).all();
        return ok({ proyectos: rows.results });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, descripcion = '', activo = 1 } = body;
        if (!nombre) return err('nombre es requerido');
        const result = await env.DB.prepare(
            `INSERT INTO proyecto (nombre, descripcion, activo, creado_en, actualizado_en, creado_por, actualizado_por)
             VALUES (?, ?, ?, datetime('now', '-6 hours'), datetime('now', '-6 hours'), ?, ?)`
        ).bind(nombre, descripcion, activo ? 1 : 0, session.login ?? '', session.login ?? '').run();
        return ok({ id: result.meta.last_row_id, message: 'Proyecto creado' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleProject(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, descripcion, activo } = body;
        const sets = [];
        const vals = [];
        if (nombre !== undefined) { sets.push('nombre = ?'); vals.push(nombre); }
        if (descripcion !== undefined) { sets.push('descripcion = ?'); vals.push(descripcion); }
        if (activo !== undefined) { sets.push('activo = ?'); vals.push(activo ? 1 : 0); }
        sets.push("actualizado_en = datetime('now', '-6 hours')");
        sets.push('actualizado_por = ?'); vals.push(session.login ?? '');
        vals.push(id);
        await env.DB.prepare(`UPDATE proyecto SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
        return ok({ message: 'Proyecto actualizado' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Acceso denegado', 403);
        const usuarios = await env.DB.prepare('SELECT COUNT(*) AS c FROM seguridad_usuario WHERE proyecto_id = ?').bind(id).first();
        if (usuarios?.c > 0) return err('No se puede eliminar un proyecto con usuarios asignados', 409);
        const bloques = await env.DB.prepare('SELECT COUNT(*) AS c FROM bloque WHERE proyecto_id = ?').bind(id).first();
        if (bloques?.c > 0) return err('No se puede eliminar un proyecto que tiene bloques asignados', 409);
        await env.DB.prepare('DELETE FROM proyecto WHERE id = ?').bind(id).run();
        return ok({ message: 'Proyecto eliminado' });
    }

    return err('Method Not Allowed', 405);
}
