// _worker.js - Single bundled ESM worker for Cloudflare Pages
// All API routes handled here; static files delegated to env.ASSETS

// ============================================================
// LIB: crypto
// ============================================================
async function hashPassword(password) {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        key, 256
    );
    const hashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
    const saltB64 = btoa(String.fromCharCode(...salt));
    return `pbkdf2:${saltB64}:${hashB64}`;
}

async function verifyPassword(password, stored) {
    if (!stored || !stored.startsWith('pbkdf2:')) return false;
    const [, saltB64, storedHash] = stored.split(':');
    const enc = new TextEncoder();
    const salt = new Uint8Array(atob(saltB64).split('').map(c => c.charCodeAt(0)));
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        key, 256
    );
    const hashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
    return hashB64 === storedHash;
}

function randomToken(bytes = 32) {
    const arr = crypto.getRandomValues(new Uint8Array(bytes));
    return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ============================================================
// LIB: respond
// ============================================================
const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};

function ok(data, status = 200) {
    return Response.json({ ok: true, ...data }, { status, headers: CORS });
}

function err(message, status = 400) {
    return Response.json({ ok: false, error: message }, { status, headers: CORS });
}

function cors() {
    return new Response(null, { status: 204, headers: CORS });
}

// ============================================================
// LIB: session
// ============================================================
const SESSION_TTL = 86400;

async function createSession(kv, userId, rol, rolId, proyectoId, login) {
    const token = randomToken(32);
    const data = { userId, rol, rolId: rolId ? Number(rolId) : null, proyectoId: proyectoId ?? null, login: login ?? '' };
    await kv.put(`session:${token}`, JSON.stringify(data), { expirationTtl: SESSION_TTL });
    return token;
}

function isAdmin(session) { return session.rolId === 1; }

async function getSession(kv, token) {
    if (!token) return null;
    const raw = await kv.get(`session:${token}`);
    return raw ? JSON.parse(raw) : null;
}

async function deleteSession(kv, token) {
    await kv.delete(`session:${token}`);
}

function tokenFromRequest(request) {
    const auth = request.headers.get('Authorization') ?? '';
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return null;
}

function tokenFromCookie(request) {
    const cookie = request.headers.get('Cookie') ?? '';
    const match = cookie.match(/(?:^|;\s*)session=([^;]+)/);
    return match ? match[1] : null;
}

// ============================================================
// API: /api/setup  (POST, public)
// ============================================================
async function handleSetup(request, env) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    if (body.token !== env.SETUP_TOKEN) return err('Token invalido', 403);

    const existing = await env.DB.prepare(
        `SELECT u.id FROM seguridad_usuario u JOIN seguridad_rol r ON r.id = u.rol_id WHERE r.id = 1 LIMIT 1`
    ).first();
    if (existing) return err('El sistema ya fue inicializado', 409);

    const users = [
        { nombre: 'Administrador',  correo: null,                   login: 'logical',     password: 'P@ssword.2026', rol: 'admin',       proyecto_id: null, primer_ingreso: 0 },
        { nombre: 'Coordinador LD', correo: 'coordinador@ld.co.cr', login: null,          password: '12345678',       rol: 'coordinador', proyecto_id: null, primer_ingreso: 1 },
        { nombre: 'Gestor DP',      correo: 'gestor@ld.co.cr',      login: null,          password: '12345678',       rol: 'gestor',      proyecto_id: 1,    primer_ingreso: 1 },
        { nombre: 'Estudiante DP',  correo: 'estudiante@ld.co.cr',  login: null,          password: '12345678',       rol: 'estudiante',  proyecto_id: 1,    primer_ingreso: 1 },
    ];

    await env.DB.prepare(
        `INSERT INTO proyecto (nombre, descripcion, creado_en, actualizado_en) VALUES (?, ?, datetime('now', '-6 hours'), datetime('now', '-6 hours'))`
    ).bind('Dos Pinos - Demo', 'Proyecto de prueba inicial').run();

    const stmts = [];
    for (const u of users) {
        const hash = await hashPassword(u.password);
        stmts.push(
            env.DB.prepare(
                `INSERT INTO seguridad_usuario (nombre, correo, login, password_hash, rol_id, proyecto_id, activo, primer_ingreso, creado_por, actualizado_por)
                 VALUES (?, ?, ?, ?, (SELECT id FROM seguridad_rol WHERE nombre = ?), ?, 1, ?, 'system', 'system')`
            ).bind(u.nombre, u.correo, u.login, hash, u.rol, u.proyecto_id, u.primer_ingreso)
        );
    }

    await env.DB.batch(stmts);
    return ok({ message: 'Sistema inicializado correctamente', usuarios: users.length });
}

// ============================================================
// API: /api/auth/login  (POST, public)
// ============================================================
async function handleLogin(request, env) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    const { correo, usuario, password } = body;
    if (!password) return err('Contrasena requerida');

    let row;
    if (usuario) {
        row = await env.DB.prepare(
            `SELECT u.*, r.nombre AS rol, r.id AS rol_id FROM seguridad_usuario u
             JOIN seguridad_rol r ON r.id = u.rol_id
             WHERE u.login = ? AND r.id = 1 LIMIT 1`
        ).bind(usuario).first();
    } else if (correo) {
        row = await env.DB.prepare(
            `SELECT u.*, r.nombre AS rol, r.id AS rol_id FROM seguridad_usuario u
             JOIN seguridad_rol r ON r.id = u.rol_id
             WHERE u.correo = ? AND r.id != 1 LIMIT 1`
        ).bind(correo).first();
    } else {
        return err('Correo o usuario requerido');
    }

    if (!row) return err('Credenciales incorrectas', 401);
    if (!row.activo) return err('Usuario inactivo. Contacta al administrador.', 403);

    const valid = await verifyPassword(password, row.password_hash);
    if (!valid) return err('Credenciales incorrectas', 401);

    const token = await createSession(env.SESSIONS, row.id, row.rol, row.rol_id, row.proyecto_id, row.login ?? '');
    // Cookie siempre se setea para que el page-guard funcione al activar ENFORCE_PAGE_AUTH
    return new Response(JSON.stringify({
        ok: true,
        token,
        usuario: {
            id: row.id,
            nombre: row.nombre,
            apellido: row.apellido ?? '',
            correo: row.correo,
            login: row.login,
            rol: row.rol,
            rolId: row.rol_id,
            proyecto_id: row.proyecto_id,
            primer_ingreso: row.primer_ingreso === 1,
        },
    }), {
        status: 200,
        headers: {
            ...CORS,
            'Content-Type': 'application/json',
            'Set-Cookie': `session=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL}`,
        },
    });
}

// ============================================================
// API: /api/auth/logout  (POST, authed)
// ============================================================
async function handleLogout(request, env, session, token) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (token) await deleteSession(env.SESSIONS, token);
    return new Response(JSON.stringify({ ok: true, message: 'Sesion cerrada' }), {
        status: 200,
        headers: {
            ...CORS,
            'Content-Type': 'application/json',
            'Set-Cookie': 'session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0',
        },
    });
}

// ============================================================
// API: /api/auth/change-password  (POST, authed)
// ============================================================
async function handleChangePassword(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    const { password_actual, password_nueva } = body;

    if (!password_nueva || password_nueva.length < 8)
        return err('La contrasena debe tener al menos 8 caracteres');

    const row = await env.DB.prepare(
        `SELECT u.password_hash FROM seguridad_usuario u WHERE u.id = ? LIMIT 1`
    ).bind(session.userId).first();
    if (!row) return err('Usuario no encontrado', 404);

    if (isAdmin(session) && password_actual) {
        const valid = await verifyPassword(password_actual, row.password_hash);
        if (!valid) return err('Contrasena actual incorrecta', 401);
    }

    const hash = await hashPassword(password_nueva);
    await env.DB.prepare(
        `UPDATE seguridad_usuario SET password_hash = ?, primer_ingreso = 0,
         actualizado_en = datetime('now', '-6 hours'), actualizado_por = ? WHERE id = ?`
    ).bind(hash, session.login ?? '', session.userId).run();

    return ok({ message: 'Contrasena actualizada correctamente' });
}

// ============================================================
// API: /api/me  (GET, authed)
// ============================================================
async function handleMe(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    const row = await env.DB.prepare(
        `SELECT u.id, u.nombre, u.apellido, u.correo, u.login, r.nombre AS rol, u.proyecto_id, u.activo, u.primer_ingreso
         FROM seguridad_usuario u LEFT JOIN seguridad_rol r ON r.id = u.rol_id WHERE u.id = ? LIMIT 1`
    ).bind(session.userId).first();
    if (!row) return err('Usuario no encontrado', 404);
    return ok({ usuario: row });
}

// ============================================================
// API: /api/roles  (GET, authed)
// ============================================================
async function handleRoles(request, env, session) {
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

async function handleRol(request, env, session, id) {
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

async function handleUserResetPassword(request, env, session, id) {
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

// ============================================================
// API: /api/users  (GET/POST, authed)
// ============================================================
async function handleUsers(request, env, session) {
    const { rol, proyectoId } = session;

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

// ============================================================
// API: /api/users/:id  (PUT/DELETE, authed)
// ============================================================
async function handleUser(request, env, session, id) {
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

// ============================================================
// API: /api/projects  (GET/POST, authed)
// ============================================================
async function handleProjects(request, env, session) {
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

// ============================================================
// API: /api/projects/:id  (PUT/DELETE, authed)
// ============================================================
async function handleProject(request, env, session, id) {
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

// ============================================================
// API: /api/blocks  (GET/POST, authed)
// ============================================================
async function handleBlocks(request, env, session) {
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

// ============================================================
// API: /api/blocks/:id  (PUT/DELETE, authed)
// ============================================================
async function handleBlock(request, env, session, id) {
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

// ============================================================
// API: /api/questions  (GET/POST, authed)
// ============================================================
async function handleQuestions(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const bloqueId = url.searchParams.get('bloque_id');
        let q = 'SELECT id, bloque_id, texto, tipo, opciones, respuesta_correcta, explicacion, orden, activo FROM bloque_pregunta WHERE 1=1';
        const params = [];
        if (!isAdmin(session)) q += ' AND activo = 1';
        if (bloqueId) { q += ' AND bloque_id = ?'; params.push(Number(bloqueId)); }
        q += ' ORDER BY orden, id';
        const rows = await env.DB.prepare(q).bind(...params).all();
        const preguntas = rows.results.map(r => {
            const p = { ...r, opciones: JSON.parse(r.opciones || '[]') };
            if (!isAdmin(session)) delete p.respuesta_correcta;
            return p;
        });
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

// ============================================================
// API: /api/questions/:id  (PUT/DELETE, authed)
// ============================================================
async function handleQuestion(request, env, session, id) {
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

// ============================================================
// API: /api/progress  (GET/POST, authed)
// ============================================================
async function handleProgress(request, env, session) {
    const { userId, rol, proyectoId } = session;

    if (request.method === 'GET') {
        if (isAdmin(session)) {
            const url = new URL(request.url);
            const proyectoFilter = url.searchParams.get('proyecto_id');
            let q = `SELECT u.id, u.nombre, u.correo, u.proyecto_id, p.nombre AS proyecto_nombre,
                            COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS correctas,
                            (SELECT COUNT(*) FROM bloque_pregunta WHERE activo = 1) AS total
                     FROM seguridad_usuario u
                     LEFT JOIN proyecto p ON p.id = u.proyecto_id
                     LEFT JOIN bloque_progreso pr ON pr.usuario_id = u.id
                     JOIN seguridad_rol r ON r.id = u.rol_id
                     WHERE r.id != 1`;
            const params = [];
            if (proyectoFilter) { q += ' AND u.proyecto_id = ?'; params.push(Number(proyectoFilter)); }
            q += ' GROUP BY u.id ORDER BY u.nombre';
            const rows = await env.DB.prepare(q).bind(...params).all();
            return ok({ progreso_global: rows.results });
        }

        if (proyectoId) {
            const rows = await env.DB.prepare(
                `SELECT u.id, u.nombre, u.correo,
                        COUNT(DISTINCT CASE WHEN pr.correcto = 1 THEN pr.pregunta_id END) AS correctas,
                        (SELECT COUNT(*) FROM bloque_pregunta WHERE activo = 1) AS total
                 FROM seguridad_usuario u
                 LEFT JOIN bloque_progreso pr ON pr.usuario_id = u.id
                 JOIN seguridad_rol r ON r.id = u.rol_id
                 WHERE u.proyecto_id = ? AND r.id != 1 AND u.activo = 1
                 GROUP BY u.id ORDER BY u.nombre`
            ).bind(proyectoId).all();
            return ok({ progreso_equipo: rows.results });
        }

        const rows = await env.DB.prepare(
            `SELECT pr.pregunta_id, pr.respuesta, pr.correcto, pr.intentos, pr.completado_en,
                    p.texto, p.tipo, p.bloque_id, b.titulo AS bloque_titulo
             FROM bloque_progreso pr
             JOIN bloque_pregunta p ON p.id = pr.pregunta_id
             JOIN bloque b ON b.id = p.bloque_id
             WHERE pr.usuario_id = ?
             ORDER BY b.orden, p.orden`
        ).bind(userId).all();
        const totalPreguntas = await env.DB.prepare('SELECT COUNT(*) AS c FROM bloque_pregunta WHERE activo = 1').first();
        const correctas = rows.results.filter(r => r.correcto).length;
        const porcentaje = totalPreguntas?.c > 0 ? Math.round((correctas / totalPreguntas.c) * 100) : 0;
        return ok({ progreso: rows.results, resumen: { correctas, total: totalPreguntas?.c ?? 0, porcentaje } });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { pregunta_id, respuesta } = body;
        if (!pregunta_id || respuesta === undefined) return err('pregunta_id y respuesta son requeridos');

        const pregunta = await env.DB.prepare(
            'SELECT respuesta_correcta FROM bloque_pregunta WHERE id = ? AND activo = 1 LIMIT 1'
        ).bind(Number(pregunta_id)).first();
        if (!pregunta) return err('Pregunta no encontrada', 404);

        const correcto = Number(respuesta) === Number(pregunta.respuesta_correcta) ? 1 : 0;

        const existing = await env.DB.prepare(
            'SELECT intentos FROM bloque_progreso WHERE usuario_id = ? AND pregunta_id = ? LIMIT 1'
        ).bind(userId, Number(pregunta_id)).first();

        if (existing) {
            await env.DB.prepare(
                `UPDATE bloque_progreso SET respuesta = ?, correcto = ?, intentos = intentos + 1,
                 completado_en = CASE WHEN ? = 1 THEN datetime('now', '-6 hours') ELSE completado_en END
                 WHERE usuario_id = ? AND pregunta_id = ?`
            ).bind(String(respuesta), correcto, correcto, userId, Number(pregunta_id)).run();
        } else {
            await env.DB.prepare(
                `INSERT INTO bloque_progreso (usuario_id, pregunta_id, respuesta, correcto, intentos, completado_en)
                 VALUES (?, ?, ?, ?, 1, CASE WHEN ? = 1 THEN datetime('now', '-6 hours') ELSE NULL END)`
            ).bind(userId, Number(pregunta_id), String(respuesta), correcto, correcto).run();
        }

        return ok({ correcto: correcto === 1, mensaje: correcto ? 'Correcto!' : 'Incorrecto, intenta de nuevo.' });
    }

    return err('Method Not Allowed', 405);
}

// ============================================================
// API: /api/reports  (GET, authed)
// ============================================================
async function handleReports(request, env, session) {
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

// ============================================================
// API: /api/opciones  (GET/POST, authed)
// ============================================================
async function handleOpciones(request, env, session) {
    if (request.method === 'GET') {
        const rows = await env.DB.prepare(
            `SELECT id, padre_id, nombre, icono, ruta, orden, activo FROM seguridad_menu ORDER BY orden, nombre`
        ).all();
        return ok({ opciones: rows.results });
    }

    if (request.method === 'POST') {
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

// ============================================================
// API: /api/opciones/:id  (PUT/DELETE, authed admin)
// ============================================================
async function handleOpcion(request, env, session, id) {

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

// ============================================================
// API: /api/opciones-x-rol  (GET/POST/DELETE, authed admin)
// ============================================================
async function handleOpcionesXRol(request, env, session) {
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

// ============================================================
// API: /api/mis-opciones  (GET, authed)
// Returns the N1+N2 menu tree for the current user's rol
// ============================================================
async function handleMisOpciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    let n2Rows;
    if (isAdmin(session)) {
        n2Rows = await env.DB.prepare(
            `SELECT id, padre_id, nombre, icono, ruta, orden
             FROM seguridad_menu
             WHERE activo = 1 AND padre_id IS NOT NULL
             ORDER BY orden, nombre`
        ).all();
    } else {
        n2Rows = await env.DB.prepare(
            `SELECT sm.id, sm.padre_id, sm.nombre, sm.icono, sm.ruta, sm.orden
             FROM seguridad_menu sm
             INNER JOIN seguridad_menu_x_rol smr ON smr.opcion_id = sm.id AND smr.rol_id = ?
             WHERE sm.activo = 1 AND sm.padre_id IS NOT NULL
             ORDER BY sm.orden, sm.nombre`
        ).bind(session.rolId).all();
    }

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

// ============================================================
// API: /api/casos  (GET/POST, authed admin)
// ============================================================
async function handleCasos(request, env, session) {
    if (request.method === 'GET') {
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

// ============================================================
// API: /api/casos/:id  (PUT/DELETE, authed admin)
// ============================================================
async function handleCaso(request, env, session, id) {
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


// ============================================================
// API: /api/dashboard  (GET, admin)
// ============================================================
async function handleDashboard(request, env, session) {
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

// ============================================================
// API: /api/reporte-progreso  (GET, admin)
// ============================================================
async function handleReporteProgreso(request, env, session) {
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

// ============================================================
// API: /api/asignaciones  (GET, authed)
// ============================================================
async function handleAsignaciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('No autorizado', 401);

    const usuario = await env.DB.prepare(
        `SELECT proyecto_id FROM seguridad_usuario WHERE id = ?`
    ).bind(session.userId).first();

    if (!usuario?.proyecto_id) return ok({ bloques: [] });

    const bloques = await env.DB.prepare(
        `SELECT b.id, b.titulo, b.descripcion, b.orden,
                (SELECT COUNT(*) FROM bloque_caso bc WHERE bc.bloque_id = b.id AND bc.activo = 1) AS total_casos,
                (SELECT COUNT(*) FROM bloque_caso_respuesta bcr
                 JOIN bloque_caso bc ON bc.id = bcr.caso_id
                 WHERE bc.bloque_id = b.id AND bcr.usuario_id = ?) AS casos_completados,
                (SELECT COUNT(*) FROM bloque_pregunta bp WHERE bp.bloque_id = b.id AND bp.activo = 1) AS total_preguntas,
                (SELECT COUNT(*) FROM bloque_quiz_intento qi WHERE qi.bloque_id = b.id AND qi.usuario_id = ?) AS quiz_intentado,
                (SELECT nota FROM bloque_quiz_intento qi WHERE qi.bloque_id = b.id AND qi.usuario_id = ?) AS quiz_nota
         FROM bloque b
         WHERE b.proyecto_id = ? AND b.activo = 1
         ORDER BY b.orden, b.titulo`
    ).bind(session.userId, session.userId, session.userId, usuario.proyecto_id).all();

    return ok({ bloques: bloques.results });
}

// ============================================================
// API: /api/asignaciones/:bloqueId  (GET, authed)
// ============================================================
async function handleAsignacionDetalle(request, env, session, bloqueId) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    if (!session.userId) return err('No autorizado', 401);

    const bloque = await env.DB.prepare(
        `SELECT id, titulo, descripcion FROM bloque WHERE id = ? AND activo = 1`
    ).bind(bloqueId).first();
    if (!bloque) return err('Bloque no encontrado', 404);

    const [casosRows, preguntasRows, quizIntento] = await Promise.all([
        env.DB.prepare(
            `SELECT c.id, c.titulo, c.contexto, c.contenido, c.tiempo_min, c.pregunta_final, c.orden,
                    bcr.respuesta AS respuesta_usuario, bcr.creado_en AS respondido_en
             FROM bloque_caso c
             LEFT JOIN bloque_caso_respuesta bcr ON bcr.caso_id = c.id AND bcr.usuario_id = ?
             WHERE c.bloque_id = ? AND c.activo = 1
             ORDER BY c.orden, c.titulo`
        ).bind(session.userId, bloqueId).all(),
        env.DB.prepare(
            `SELECT id, texto, tipo, opciones, orden FROM bloque_pregunta
             WHERE bloque_id = ? AND activo = 1 ORDER BY orden, id`
        ).bind(bloqueId).all(),
        env.DB.prepare(
            `SELECT qi.id, qi.correctas, qi.total, qi.nota, qi.creado_en,
                    qr.pregunta_id, qr.respuesta_dada, qr.correcto
             FROM bloque_quiz_intento qi
             LEFT JOIN bloque_quiz_respuesta qr ON qr.intento_id = qi.id
             WHERE qi.bloque_id = ? AND qi.usuario_id = ?`
        ).bind(bloqueId, session.userId).all(),
    ]);

    const preguntas = preguntasRows.results.map(p => ({
        ...p,
        opciones: JSON.parse(p.opciones || '[]'),
    }));

    let quizResultado = null;
    if (quizIntento.results.length > 0) {
        const primer = quizIntento.results[0];
        const respuestasPorPregunta = {};
        for (const r of quizIntento.results) {
            if (r.pregunta_id != null) {
                respuestasPorPregunta[r.pregunta_id] = {
                    respuesta_dada: r.respuesta_dada,
                    correcto: r.correcto === 1,
                };
            }
        }
        quizResultado = {
            correctas: primer.correctas,
            total: primer.total,
            nota: primer.nota,
            creado_en: primer.creado_en,
            respuestas: respuestasPorPregunta,
        };
    }

    // Para el quiz ya respondido, anotar respuestas correctas y explicaciones
    let preguntasConDetalle = preguntas;
    if (quizResultado) {
        const preguntasCompletas = await env.DB.prepare(
            `SELECT id, respuesta_correcta, explicacion FROM bloque_pregunta WHERE bloque_id = ? AND activo = 1`
        ).bind(bloqueId).all();
        const detalleMap = {};
        for (const p of preguntasCompletas.results) detalleMap[p.id] = p;
        preguntasConDetalle = preguntas.map(p => ({
            ...p,
            respuesta_correcta: detalleMap[p.id]?.respuesta_correcta,
            explicacion: detalleMap[p.id]?.explicacion ?? '',
        }));
    }

    return ok({
        bloque,
        casos: casosRows.results,
        preguntas: preguntasConDetalle,
        quiz_resultado: quizResultado,
    });
}

// ============================================================
// API: /api/caso-respuesta  (GET/POST, authed)
// ============================================================
async function handleCasoRespuesta(request, env, session) {
    if (!session.userId) return err('No autorizado', 401);

    const url = new URL(request.url);
    const casoId = url.searchParams.get('caso_id') ? Number(url.searchParams.get('caso_id')) : null;

    if (request.method === 'GET') {
        if (!casoId) return err('caso_id es requerido');
        const row = await env.DB.prepare(
            `SELECT respuesta, creado_en FROM bloque_caso_respuesta WHERE usuario_id = ? AND caso_id = ?`
        ).bind(session.userId, casoId).first();
        return ok({ respuesta: row ?? null });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { caso_id, respuesta } = body;
        if (!caso_id || !respuesta) return err('caso_id y respuesta son requeridos');
        const existing = await env.DB.prepare(
            `SELECT id FROM bloque_caso_respuesta WHERE usuario_id = ? AND caso_id = ?`
        ).bind(session.userId, Number(caso_id)).first();
        if (existing) return err('Ya respondiste este caso', 409);
        await env.DB.prepare(
            `INSERT INTO bloque_caso_respuesta (usuario_id, caso_id, respuesta, creado_en)
             VALUES (?, ?, ?, datetime('now', '-6 hours'))`
        ).bind(session.userId, Number(caso_id), respuesta).run();
        return ok({ message: 'Respuesta guardada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

// ============================================================
// API: /api/quiz-submit  (GET/POST, authed)
// ============================================================
async function handleQuizSubmit(request, env, session) {
    if (!session.userId) return err('No autorizado', 401);

    const url = new URL(request.url);
    const bloqueId = url.searchParams.get('bloque_id') ? Number(url.searchParams.get('bloque_id')) : null;

    if (request.method === 'GET') {
        if (!bloqueId) return err('bloque_id es requerido');
        const intento = await env.DB.prepare(
            `SELECT id, correctas, total, nota, creado_en FROM bloque_quiz_intento WHERE usuario_id = ? AND bloque_id = ?`
        ).bind(session.userId, bloqueId).first();
        if (!intento) return ok({ intento: null });
        const respuestas = await env.DB.prepare(
            `SELECT qr.pregunta_id, qr.respuesta_dada, qr.correcto,
                    bp.texto, bp.respuesta_correcta, bp.explicacion, bp.opciones
             FROM bloque_quiz_respuesta qr
             JOIN bloque_pregunta bp ON bp.id = qr.pregunta_id
             WHERE qr.intento_id = ?`
        ).bind(intento.id).all();
        return ok({
            intento: {
                ...intento,
                respuestas: respuestas.results.map(r => ({
                    ...r,
                    opciones: JSON.parse(r.opciones || '[]'),
                })),
            },
        });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { bloque_id, respuestas } = body;
        if (!bloque_id || !Array.isArray(respuestas)) return err('bloque_id y respuestas son requeridos');

        const existing = await env.DB.prepare(
            `SELECT id FROM bloque_quiz_intento WHERE usuario_id = ? AND bloque_id = ?`
        ).bind(session.userId, Number(bloque_id)).first();
        if (existing) return err('Ya completaste este quiz', 409);

        const preguntasRows = await env.DB.prepare(
            `SELECT id, respuesta_correcta, explicacion, texto, opciones FROM bloque_pregunta WHERE bloque_id = ? AND activo = 1`
        ).bind(Number(bloque_id)).all();
        const preguntas = preguntasRows.results;
        const total = preguntas.length;
        if (total === 0) return err('El bloque no tiene preguntas');

        const correctaMap = {};
        for (const p of preguntas) correctaMap[p.id] = p;

        let correctas = 0;
        const detalles = [];
        for (const r of respuestas) {
            const pregunta = correctaMap[r.pregunta_id];
            if (!pregunta) continue;
            const esCorrecto = Number(r.respuesta_dada) === Number(pregunta.respuesta_correcta) ? 1 : 0;
            if (esCorrecto) correctas++;
            detalles.push({
                pregunta_id: r.pregunta_id,
                respuesta_dada: String(r.respuesta_dada),
                correcto: esCorrecto,
            });
        }

        const nota = total > 0 ? Math.round((correctas / total) * 100) / 100 : 0;

        const intentoResult = await env.DB.prepare(
            `INSERT INTO bloque_quiz_intento (usuario_id, bloque_id, correctas, total, nota, creado_en)
             VALUES (?, ?, ?, ?, ?, datetime('now', '-6 hours'))`
        ).bind(session.userId, Number(bloque_id), correctas, total, nota).run();

        const intentoId = intentoResult.meta.last_row_id;

        for (const d of detalles) {
            await env.DB.prepare(
                `INSERT INTO bloque_quiz_respuesta (intento_id, pregunta_id, respuesta_dada, correcto)
                 VALUES (?, ?, ?, ?)`
            ).bind(intentoId, d.pregunta_id, d.respuesta_dada, d.correcto).run();
        }

        const resultado = detalles.map(d => {
            const p = correctaMap[d.pregunta_id];
            return {
                pregunta_id: d.pregunta_id,
                texto: p?.texto ?? '',
                respuesta_dada: d.respuesta_dada,
                correcto: d.correcto === 1,
                respuesta_correcta: p?.respuesta_correcta ?? '',
                explicacion: p?.explicacion ?? '',
                opciones: JSON.parse(p?.opciones || '[]'),
            };
        });

        return ok({
            correctas,
            total,
            nota: Math.round(nota * 100),
            resultado,
        }, 201);
    }

    return err('Method Not Allowed', 405);
}

// ============================================================
// API: /api/progreso-estudiantes  (GET, admin)
// ============================================================
async function handleProgresoEstudiantes(request, env, session) {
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

// ============================================================
// ROUTER
// ============================================================
const PUBLIC_PATHS = ['/api/auth/login', '/api/setup'];

// ============================================================
// PAGE AUTH GUARD
// ENFORCE_PAGE_AUTH = false -> codigo presente pero inactivo
// Cambiar a true cuando las ventanas esten auditadas y aprobadas
// ============================================================
const ENFORCE_PAGE_AUTH = false;

const PAGE_ROLES = {
    '/panel-estudiante.html':                     ['admin', 'estudiante'],
    '/view/credenciales/primer-ingreso.html':     ['admin', 'coordinador', 'gestor', 'estudiante'],
};

const ROLE_HOME = {
    admin:       '/view/main/main.html',
    coordinador: '/view/main/main.html',
    gestor:      '/view/main/main.html',
    estudiante:  '/panel-estudiante.html',
};

export default {
    async fetch(request, env, ctx) {
        const url = new URL(request.url);
        const path = url.pathname;

        if (request.method === 'OPTIONS') return cors();

        if (!path.startsWith('/api/')) {
            if (ENFORCE_PAGE_AUTH && path in PAGE_ROLES) {
                const cookieToken = tokenFromCookie(request);
                if (!cookieToken) {
                    return Response.redirect(new URL('/', request.url).href, 302);
                }
                const pageSession = await getSession(env.SESSIONS, cookieToken);
                if (!pageSession) {
                    return new Response(null, {
                        status: 302,
                        headers: {
                            Location: new URL('/', request.url).href,
                            'Set-Cookie': 'session=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0',
                        },
                    });
                }
                if (!PAGE_ROLES[path].includes(pageSession.rol)) {
                    const home = ROLE_HOME[pageSession.rol] ?? '/';
                    return Response.redirect(new URL(home, request.url).href, 302);
                }
            }
            return env.ASSETS.fetch(request);
        }

        let session = null;
        let token = null;
        if (!PUBLIC_PATHS.includes(path)) {
            token = tokenFromRequest(request);
            if (!token) return err('No autorizado', 401);
            session = await getSession(env.SESSIONS, token);
            if (!session) return err('No autorizado', 401);
        }

        try {
            if (path === '/api/setup') return await handleSetup(request, env);
            if (path === '/api/auth/login') return await handleLogin(request, env);
            if (path === '/api/auth/logout') return await handleLogout(request, env, session, token);
            if (path === '/api/auth/change-password') return await handleChangePassword(request, env, session);
            if (path === '/api/me') return await handleMe(request, env, session);
            if (path === '/api/roles') return await handleRoles(request, env, session);
            if (path === '/api/users') return await handleUsers(request, env, session);
            if (path === '/api/projects') return await handleProjects(request, env, session);
            if (path === '/api/blocks') return await handleBlocks(request, env, session);
            if (path === '/api/questions') return await handleQuestions(request, env, session);
            if (path === '/api/progress') return await handleProgress(request, env, session);
            if (path === '/api/reports') return await handleReports(request, env, session);
            if (path === '/api/dashboard') return await handleDashboard(request, env, session);
            if (path === '/api/reporte-progreso') return await handleReporteProgreso(request, env, session);
            if (path === '/api/asignaciones') return await handleAsignaciones(request, env, session);
            if (path === '/api/caso-respuesta') return await handleCasoRespuesta(request, env, session);
            if (path === '/api/quiz-submit') return await handleQuizSubmit(request, env, session);
            if (path === '/api/progreso-estudiantes') return await handleProgresoEstudiantes(request, env, session);

            const asignacionDetalleMatch = path.match(/^\/api\/asignaciones\/(\d+)$/);
            if (asignacionDetalleMatch) return await handleAsignacionDetalle(request, env, session, Number(asignacionDetalleMatch[1]));

            const userResetMatch = path.match(/^\/api\/users\/(\d+)\/reset-password$/);
            if (userResetMatch) return await handleUserResetPassword(request, env, session, Number(userResetMatch[1]));

            const userMatch = path.match(/^\/api\/users\/(\d+)$/);
            if (userMatch) return await handleUser(request, env, session, Number(userMatch[1]));

            const rolMatch = path.match(/^\/api\/roles\/(\d+)$/);
            if (rolMatch) return await handleRol(request, env, session, Number(rolMatch[1]));

            const projectMatch = path.match(/^\/api\/projects\/(\d+)$/);
            if (projectMatch) return await handleProject(request, env, session, Number(projectMatch[1]));

            const blockMatch = path.match(/^\/api\/blocks\/(\d+)$/);
            if (blockMatch) return await handleBlock(request, env, session, Number(blockMatch[1]));

            const questionMatch = path.match(/^\/api\/questions\/(\d+)$/);
            if (questionMatch) return await handleQuestion(request, env, session, Number(questionMatch[1]));

            if (path === '/api/opciones') return await handleOpciones(request, env, session);
            if (path === '/api/opciones-x-rol') return await handleOpcionesXRol(request, env, session);
            if (path === '/api/mis-opciones') return await handleMisOpciones(request, env, session);
            if (path === '/api/casos') return await handleCasos(request, env, session);

            const opcionMatch = path.match(/^\/api\/opciones\/(\d+)$/);
            if (opcionMatch) return await handleOpcion(request, env, session, Number(opcionMatch[1]));

            const casoMatch = path.match(/^\/api\/casos\/(\d+)$/);
            if (casoMatch) return await handleCaso(request, env, session, Number(casoMatch[1]));

            return err('Not Found', 404);
        } catch (e) {
            console.error(e);
            return err('Error interno del servidor', 500);
        }
    },
};

