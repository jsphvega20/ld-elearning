// handlers/auth.js - Login, logout, cambio de contraseña, perfil
import { CORS, SESSION_TTL, ok, err, hashPassword, verifyPassword, createSession, deleteSession, AHORA_CR, esperaLoginPendiente, registrarIntentoFallido, limpiarIntentosFallidos } from '../lib.js';
import { ConsultaSQL, actualizar, expresion } from '../db/sql.js';

export async function handleLogin(request, env) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    const { correo, usuario, password } = body;
    if (!password) return err('Contraseña requerida');

    const identificador = (usuario ?? correo ?? '').toLowerCase();
    const espera = await esperaLoginPendiente(env.SESSIONS, identificador);
    if (espera > 0) return err(`Demasiados intentos. Espera ${espera} segundos antes de volver a intentar.`, 429);

    let row;
    if (usuario) {
        row = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
            .columnas('u.*', 'r.nombre AS rol', 'r.id AS rol_id', 'r.requiere_proyecto')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('u.login = ?', usuario)
            .obtenerUno();
    } else if (correo) {
        row = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
            .columnas('u.*', 'r.nombre AS rol', 'r.id AS rol_id', 'r.requiere_proyecto')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('u.correo = ?', correo)
            .obtenerUno();
    } else {
        return err('Correo o usuario requerido');
    }

    if (!row) {
        await registrarIntentoFallido(env.SESSIONS, identificador);
        return err('Credenciales incorrectas', 401);
    }
    if (!row.activo) return err('Usuario inactivo. Contacta al administrador.', 403);

    const valid = await verifyPassword(password, row.password);
    if (!valid) {
        await registrarIntentoFallido(env.SESSIONS, identificador);
        return err('Credenciales incorrectas', 401);
    }
    await limpiarIntentosFallidos(env.SESSIONS, identificador);

    const token = await createSession(env.SESSIONS, row.id, row.rol, row.rol_id, row.login ?? '');

    // Proyectos que puede ver/trabajar: si su rol exige proyecto, solo los
    // que tenga asignados en seguridad_usuario_x_proyecto (puede ser ninguno,
    // en cuyo caso no ve ningún proyecto); si el rol no exige, ve todos.
    const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto')
        .columnas('proyecto_id').condicion('usuario_id = ?', row.id).obtenerTodos();
    const proyectosAsignados = asignaciones.map(a => a.proyecto_id);

    // Se lee una sola vez al loguearse: un cambio posterior en Parámetros solo
    // se toma en cuenta hasta el próximo login, no en la sesión ya iniciada.
    const paramInactividad = await new ConsultaSQL(env.DB, 'parametro')
        .columnas('parametro_valor').condicion('parametro_nombre = ?', 'tiempo_inactividad').obtenerUno();
    const tiempoInactividad = Number(paramInactividad?.parametro_valor) || 0;

    // Cookie siempre se setea para que el page-guard funcione al activar ENFORCE_PAGE_AUTH
    return new Response(JSON.stringify({
        ok: true,
        token,
        usuario: {
            id: row.id,
            nombre: row.nombre,
            apellido: [row.apellido1, row.apellido2].filter(Boolean).join(' '),
            correo: row.correo,
            login: row.login,
            rol: row.rol,
            rolId: row.rol_id,
            requiere_proyecto: !!row.requiere_proyecto,
            proyectos: proyectosAsignados,
            cambiar_contrasena: row.cambiar_contrasena === 1,
            tiempoInactividad,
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
    return new Response(JSON.stringify({ ok: true, message: 'Sesión cerrada' }), {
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
        return err('La contraseña debe tener al menos 8 caracteres');
    if (!/[A-Z]/.test(password_nueva) || !/[0-9]/.test(password_nueva) || !/[^A-Za-z0-9]/.test(password_nueva))
        return err('La contraseña debe incluir una mayúscula, un número y un carácter especial');

    const row = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('u.password').condicion('u.id = ?', session.userId).obtenerUno();
    if (!row) return err('Usuario no encontrado', 404);

    if (!password_actual) return err('La contraseña actual es requerida');
    const valid = await verifyPassword(password_actual, row.password);
    if (!valid) return err('Contraseña actual incorrecta', 401);
    if (password_nueva === password_actual) return err('La nueva contraseña no puede ser igual a la actual');

    const hash = await hashPassword(password_nueva);
    await actualizar(env.DB, 'seguridad_usuario', session.userId, {
        password: hash, cambiar_contrasena: 0,
        actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
    });

    return ok({ message: 'Contraseña actualizada correctamente' });
}

export async function handleMe(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    const row = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('u.id', 'u.nombre', 'u.apellido1', 'u.apellido2', 'u.correo', 'u.login', 'r.nombre AS rol',
                  'r.requiere_proyecto', 'u.activo', 'u.cambiar_contrasena')
        .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
        .condicion('u.id = ?', session.userId)
        .obtenerUno();
    if (!row) return err('Usuario no encontrado', 404);
    row.apellido = [row.apellido1, row.apellido2].filter(Boolean).join(' ');
    const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto')
        .columnas('proyecto_id').condicion('usuario_id = ?', session.userId).obtenerTodos();
    row.proyectos = asignaciones.map(a => a.proyecto_id);
    return ok({ usuario: row });
}
