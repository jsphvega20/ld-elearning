// handlers/auth.js - Login, logout, cambio de contrasena, perfil
import { CORS, SESSION_TTL, ok, err, hashPassword, verifyPassword, createSession, deleteSession } from './lib.js';

export async function handleLogin(request, env) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    const { correo, usuario, password } = body;
    if (!password) return err('Contrasena requerida');

    let row;
    if (usuario) {
        row = await env.DB.prepare(
            `SELECT u.*, r.nombre AS rol, r.id AS rol_id FROM seguridad_usuario u
             JOIN seguridad_rol r ON r.id = u.rol_id
             WHERE u.login = ? LIMIT 1`
        ).bind(usuario).first();
    } else if (correo) {
        row = await env.DB.prepare(
            `SELECT u.*, r.nombre AS rol, r.id AS rol_id FROM seguridad_usuario u
             JOIN seguridad_rol r ON r.id = u.rol_id
             WHERE u.correo = ? LIMIT 1`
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

export async function handleLogout(request, env, session, token) {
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

export async function handleChangePassword(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    const { password_actual, password_nueva } = body;

    if (!password_nueva || password_nueva.length < 8)
        return err('La contrasena debe tener al menos 8 caracteres');

    const row = await env.DB.prepare(
        `SELECT u.password_hash FROM seguridad_usuario u WHERE u.id = ? LIMIT 1`
    ).bind(session.userId).first();
    if (!row) return err('Usuario no encontrado', 404);

    if (password_actual) {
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

export async function handleMe(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    const row = await env.DB.prepare(
        `SELECT u.id, u.nombre, u.apellido, u.correo, u.login, r.nombre AS rol, u.proyecto_id, u.activo, u.primer_ingreso
         FROM seguridad_usuario u LEFT JOIN seguridad_rol r ON r.id = u.rol_id WHERE u.id = ? LIMIT 1`
    ).bind(session.userId).first();
    if (!row) return err('Usuario no encontrado', 404);
    return ok({ usuario: row });
}
