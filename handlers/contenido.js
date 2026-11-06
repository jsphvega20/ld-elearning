// handlers/contenido.js - Bloques, preguntas y casos (CRUD)
import { ok, err } from './lib.js';

export async function handleBlocks(request, env, session) {
    if (request.method === 'GET') {
        let rows;
        try {
            rows = await env.DB.prepare(
                `SELECT b.id, b.titulo, b.descripcion, b.orden, b.activo, b.proyecto_id,
                        pr.nombre AS proyecto_nombre,
                        b.creado_en, b.actualizado_en,
                        b.creado_por AS creado_por_nombre,
                        b.actualizado_por AS actualizado_por_nombre
                 FROM bloque b
                 LEFT JOIN proyecto pr ON pr.id = b.proyecto_id
                 ORDER BY b.orden, b.titulo`
            ).all();
        } catch (_) {
            rows = await env.DB.prepare(
                `SELECT id, titulo, descripcion, orden, activo,
                        NULL AS proyecto_id, NULL AS proyecto_nombre,
                        creado_en, actualizado_en, NULL AS creado_por_nombre, NULL AS actualizado_por_nombre
                 FROM bloque ORDER BY orden, titulo`
            ).all();
        }
        return ok({ bloques: rows.results });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { titulo, descripcion = '', orden = 0, proyecto_id, activo = 1 } = body;
        if (!titulo) return err('titulo es requerido');
        let finalPId = null;
        if (proyecto_id != null && proyecto_id !== '') {
            const pCheck = await env.DB.prepare('SELECT id FROM proyecto WHERE id = ?').bind(Number(proyecto_id)).first();
            if (!pCheck) return err('Proyecto no encontrado');
            finalPId = Number(proyecto_id);
        }
        const result = await env.DB.prepare(
            `INSERT INTO bloque (titulo, descripcion, orden, proyecto_id, activo, creado_en, creado_por, actualizado_en, actualizado_por) VALUES (?, ?, ?, ?, ?, datetime('now', '-6 hours'), ?, datetime('now', '-6 hours'), ?)`
        ).bind(titulo, descripcion, orden, finalPId, activo ? 1 : 0, session.login ?? '', session.login ?? '').run();
        return ok({ id: result.meta.last_row_id, message: 'Bloque creado' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleBlock(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { titulo, descripcion, orden, activo, proyecto_id } = body;
        const sets = [];
        const vals = [];
        if (titulo !== undefined) { sets.push('titulo = ?'); vals.push(titulo); }
        if (descripcion !== undefined) { sets.push('descripcion = ?'); vals.push(descripcion); }
        if (orden !== undefined) { sets.push('orden = ?'); vals.push(orden); }
        if (activo !== undefined) { sets.push('activo = ?'); vals.push(activo ? 1 : 0); }
        if (proyecto_id !== undefined) {
            if (proyecto_id != null && proyecto_id !== '') {
                const pCheck = await env.DB.prepare('SELECT id FROM proyecto WHERE id = ?').bind(Number(proyecto_id)).first();
                if (!pCheck) return err('Proyecto no encontrado');
                sets.push('proyecto_id = ?'); vals.push(Number(proyecto_id));
            } else {
                sets.push('proyecto_id = ?'); vals.push(null);
            }
        }
        sets.push("actualizado_por = ?"); vals.push(session.login ?? '');
        sets.push("actualizado_en = datetime('now', '-6 hours')");
        vals.push(id);
        await env.DB.prepare(`UPDATE bloque SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
        return ok({ message: 'Bloque actualizado' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Acceso denegado', 403);
        const preguntas = await env.DB.prepare('SELECT COUNT(*) AS c FROM bloque_pregunta WHERE bloque_id = ?').bind(id).first();
        if (preguntas?.c > 0) return err('No se puede eliminar un bloque con preguntas', 409);
        await env.DB.prepare('DELETE FROM bloque WHERE id = ?').bind(id).run();
        return ok({ message: 'Bloque eliminado' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleQuestions(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const bloqueId = url.searchParams.get('bloque_id');
        let q = 'SELECT id, bloque_id, texto, tipo, opciones, respuesta_correcta, explicacion, orden, activo FROM bloque_pregunta WHERE 1=1';
        const params = [];
        if (bloqueId) { q += ' AND bloque_id = ?'; params.push(Number(bloqueId)); }
        q += ' ORDER BY orden, id';
        const rows = await env.DB.prepare(q).bind(...params).all();
        const preguntas = rows.results.map(r => ({ ...r, opciones: JSON.parse(r.opciones || '[]') }));
        return ok({ preguntas });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, texto, tipo = 'opcion_multiple', opciones = [], respuesta_correcta, explicacion = '', orden = 0 } = body;
        if (!bloque_id || !texto || respuesta_correcta === undefined)
            return err('bloque_id, texto y respuesta_correcta son requeridos');
        const result = await env.DB.prepare(
            `INSERT INTO bloque_pregunta (bloque_id, texto, tipo, opciones, respuesta_correcta, explicacion, orden, creado_en, creado_por, actualizado_en, actualizado_por)
             VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now', '-6 hours'), ?, datetime('now', '-6 hours'), ?)`
        ).bind(bloque_id, texto, tipo, JSON.stringify(opciones), Number(respuesta_correcta), explicacion, orden, session.login ?? '', session.login ?? '').run();
        return ok({ id: result.meta.last_row_id, message: 'Pregunta creada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleQuestion(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { texto, tipo, opciones, respuesta_correcta, explicacion, orden, activo } = body;
        const sets = [];
        const vals = [];
        if (texto !== undefined) { sets.push('texto = ?'); vals.push(texto); }
        if (tipo !== undefined) { sets.push('tipo = ?'); vals.push(tipo); }
        if (opciones !== undefined) { sets.push('opciones = ?'); vals.push(JSON.stringify(opciones)); }
        if (respuesta_correcta !== undefined) { sets.push('respuesta_correcta = ?'); vals.push(Number(respuesta_correcta)); }
        if (explicacion !== undefined) { sets.push('explicacion = ?'); vals.push(explicacion); }
        if (orden !== undefined) { sets.push('orden = ?'); vals.push(orden); }
        if (activo !== undefined) { sets.push('activo = ?'); vals.push(activo ? 1 : 0); }
        sets.push("actualizado_en = datetime('now', '-6 hours')");
        sets.push('actualizado_por = ?'); vals.push(session.login ?? '');
        vals.push(id);
        await env.DB.prepare(`UPDATE bloque_pregunta SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
        return ok({ message: 'Pregunta actualizada' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Acceso denegado', 403);
        await env.DB.prepare('DELETE FROM bloque_progreso WHERE pregunta_id = ?').bind(id).run();
        await env.DB.prepare('DELETE FROM bloque_pregunta WHERE id = ?').bind(id).run();
        return ok({ message: 'Pregunta eliminada' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleCasos(request, env, session) {
    if (request.method === 'GET') {
        if (!session.userId) return err('No autorizado', 401);
        const url = new URL(request.url);
        const bloqueId = url.searchParams.get('bloque_id');
        let q = `SELECT c.id, c.bloque_id, c.titulo, c.subtitulo, c.contexto, c.contenido, c.tiempo_min, c.pregunta_final, c.orden, c.activo,
                        b.titulo AS bloque_titulo
                 FROM bloque_caso c
                 LEFT JOIN bloque b ON b.id = c.bloque_id
                 WHERE 1=1`;
        const params = [];
        if (bloqueId) { q += ' AND c.bloque_id = ?'; params.push(Number(bloqueId)); }
        q += ' ORDER BY c.orden, c.titulo';
        const rows = await env.DB.prepare(q).bind(...params).all();
        return ok({ casos: rows.results });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, titulo, subtitulo = '', contexto = '', contenido = '', tiempo_min = 0, pregunta_final = '', orden = 0, activo = 1 } = body;
        if (!titulo) return err('titulo es requerido');
        const login = session.login || '';
        const result = await env.DB.prepare(
            `INSERT INTO bloque_caso (bloque_id, titulo, subtitulo, contexto, contenido, tiempo_min, pregunta_final, orden, activo, creado_en, creado_por, actualizado_por, actualizado_en)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '-6 hours'), ?, ?, datetime('now', '-6 hours'))`
        ).bind(bloque_id ? Number(bloque_id) : null, titulo, subtitulo, contexto, contenido, tiempo_min, pregunta_final, orden, activo ? 1 : 0, login, login).run();
        return ok({ id: result.meta.last_row_id, message: 'Caso creado' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleCaso(request, env, session, id) {
    if (!session.userId) return err('Acceso denegado', 403);

    if (request.method === 'PUT') {
        const body = await request.json().catch(() => ({}));
        const { bloque_id, titulo, subtitulo, contexto, contenido, tiempo_min, pregunta_final, orden, activo } = body;
        const sets = [];
        const vals = [];
        if (bloque_id !== undefined) { sets.push('bloque_id = ?'); vals.push(bloque_id ? Number(bloque_id) : null); }
        if (titulo !== undefined) { sets.push('titulo = ?'); vals.push(titulo); }
        if (subtitulo !== undefined) { sets.push('subtitulo = ?'); vals.push(subtitulo); }
        if (contexto !== undefined) { sets.push('contexto = ?'); vals.push(contexto); }
        if (contenido !== undefined) { sets.push('contenido = ?'); vals.push(contenido); }
        if (tiempo_min !== undefined) { sets.push('tiempo_min = ?'); vals.push(Number(tiempo_min)); }
        if (pregunta_final !== undefined) { sets.push('pregunta_final = ?'); vals.push(pregunta_final); }
        if (orden !== undefined) { sets.push('orden = ?'); vals.push(orden); }
        if (activo !== undefined) { sets.push('activo = ?'); vals.push(activo ? 1 : 0); }
        if (!sets.length) return err('Nada que actualizar');
        sets.push("actualizado_por = ?"); vals.push(session.login || '');
        sets.push("actualizado_en = datetime('now', '-6 hours')");
        vals.push(id);
        await env.DB.prepare(`UPDATE bloque_caso SET ${sets.join(', ')} WHERE id = ?`).bind(...vals).run();
        return ok({ message: 'Caso actualizado' });
    }

    if (request.method === 'DELETE') {
        await env.DB.prepare('DELETE FROM bloque_caso WHERE id = ?').bind(id).run();
        return ok({ message: 'Caso eliminado' });
    }

    return err('Method Not Allowed', 405);
}
