// handlers/auth.js - Login, logout, cambio de contraseña, perfil
import { CORS, SESSION_TTL, ok, err, hashPassword, verifyPassword, createSession, deleteSession, actualizarSesion, AHORA_CR, esperaLoginPendiente, registrarIntentoFallido, limpiarIntentosFallidos } from '../lib.js';
import { ConsultaSQL, actualizar, expresion } from '../db/sql.js';

// Una persona puede ser coordinador (staff) y/o estudiante a la vez.
const SITIO_COORDINADOR = '/views/main/main.html';
const SITIO_ESTUDIANTE = '/views/dashboard/dashboard.html';

// Guard de acceso directo por URL a main.html/dashboard.html: una cuenta con
// una sola identidad nunca puede entrar al site del otro rol, aunque conozca
// la ruta (ni siquiera con sesión válida). Cuentas con ambas identidades no
// se restringen aquí: ya eligieron cuál usar al loguearse, o pueden cambiar
// con el botón "Cambiar a..." del sidebar. Devuelve la ruta a la que hay que
// redirigir si el acceso no es válido, o null si puede servirse tal cual.
export async function verificarAccesoSite(env, session, path) {
    if (path !== SITIO_COORDINADOR && path !== SITIO_ESTUDIANTE) return null;
    const row = await new ConsultaSQL(env.DB, 'seguridad_usuario')
        .columnas('es_coordinador', 'es_estudiante').condicion('id = ?', session.userId).obtenerUno();
    if (!row) return null;
    if (row.es_coordinador && row.es_estudiante) return null;
    if (path === SITIO_COORDINADOR && !row.es_coordinador) return SITIO_ESTUDIANTE;
    if (path === SITIO_ESTUDIANTE && !row.es_estudiante) return SITIO_COORDINADOR;
    return null;
}

export async function handleLogin(request, env) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    const { usuario, password, modo } = body;
    if (!usuario) return err('Usuario requerido');
    if (!password) return err('Contraseña requerida');

    const identificador = usuario.toLowerCase();
    const espera = await esperaLoginPendiente(env.SESSIONS, identificador);
    if (espera > 0) return err(`Demasiados intentos. Espera ${espera} segundos antes de volver a intentar.`, 429);

    const row = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('u.*', 'r.nombre AS rol', 'r.id AS rol_id', 'r.requiere_proyecto')
        .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
        .condicion('u.login = ?', usuario)
        .obtenerUno();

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

    if (!row.es_coordinador && !row.es_estudiante) {
        return err('Esta cuenta no tiene acceso al sistema. Contacta al administrador.', 403);
    }

    // Si la cuenta es coordinador y estudiante a la vez, y todavía no eligió con
    // cuál identidad entrar, se le pregunta antes de crear la sesión: no se
    // guarda nada hasta que elige, así que un refresh de la pantalla de login
    // vuelve a pedir las credenciales en vez de retomar la elección.
    const esAmbos = !!row.es_coordinador && !!row.es_estudiante;
    if (esAmbos && modo !== 'coordinador' && modo !== 'estudiante') {
        return ok({ requiereEleccion: true });
    }
    const modoFinal = esAmbos ? modo : (row.es_coordinador ? 'coordinador' : 'estudiante');

    const rolIdEfectivo = modoFinal === 'coordinador' ? row.rol_id : null;
    const rolEfectivo = modoFinal === 'coordinador' ? row.rol : null;
    const requiereProyectoEfectivo = modoFinal === 'coordinador' ? !!row.requiere_proyecto : false;

    const token = await createSession(env.SESSIONS, row.id, rolEfectivo, rolIdEfectivo, row.login ?? '', modoFinal);

    // Proyectos que puede ver/trabajar: si su rol exige proyecto, solo los
    // que tenga asignados su ROL en seguridad_rol_x_proyecto (puede ser
    // ninguno, en cuyo caso no ve ningún proyecto); si el rol no exige, ve todos.
    let proyectosAsignados = [];
    if (rolIdEfectivo) {
        const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_rol_x_proyecto')
            .columnas('proyecto_id').condicion('rol_id = ?', rolIdEfectivo).obtenerTodos();
        proyectosAsignados = asignaciones.map(a => a.proyecto_id);
    }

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
            rol: rolEfectivo,
            rolId: rolIdEfectivo,
            modo: modoFinal,
            requiere_proyecto: requiereProyectoEfectivo,
            proyectos: proyectosAsignados,
            cambiar_contrasena: row.cambiar_contrasena === 1,
            tiempoInactividad,
            destino: modoFinal === 'estudiante' ? SITIO_ESTUDIANTE : SITIO_COORDINADOR,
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

// Cambia la identidad (coordinador/estudiante) de una sesión ya iniciada, sin
// pedir credenciales de nuevo: solo para cuentas que son coordinador y estudiante
// a la vez (botón "Cambiar a estudiante"/"Cambiar a coordinador" en el sidebar).
export async function handleCambiarModo(request, env, session, token) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    const body = await request.json().catch(() => ({}));
    const { modo } = body;
    if (modo !== 'coordinador' && modo !== 'estudiante') return err('Modo inválido');

    const row = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('u.es_coordinador', 'u.es_estudiante', 'u.activo', 'r.id AS rol_id', 'r.nombre AS rol', 'r.requiere_proyecto')
        .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
        .condicion('u.id = ?', session.userId)
        .obtenerUno();
    if (!row) return err('Usuario no encontrado', 404);
    if (!row.activo) return err('Usuario inactivo. Contacta al administrador.', 403);
    if (!row.es_coordinador || !row.es_estudiante) return err('No tienes ambos accesos habilitados', 403);

    const rolIdEfectivo = modo === 'coordinador' ? row.rol_id : null;
    const rolEfectivo = modo === 'coordinador' ? row.rol : null;
    const requiereProyectoEfectivo = modo === 'coordinador' ? !!row.requiere_proyecto : false;

    let proyectosAsignados = [];
    if (rolIdEfectivo) {
        const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_rol_x_proyecto')
            .columnas('proyecto_id').condicion('rol_id = ?', rolIdEfectivo).obtenerTodos();
        proyectosAsignados = asignaciones.map(a => a.proyecto_id);
    }

    await actualizarSesion(env.SESSIONS, token, { rol: rolEfectivo, rolId: rolIdEfectivo, modo });

    return ok({
        usuario: {
            rol: rolEfectivo,
            rolId: rolIdEfectivo,
            modo,
            requiere_proyecto: requiereProyectoEfectivo,
            proyectos: proyectosAsignados,
            destino: modo === 'estudiante' ? SITIO_ESTUDIANTE : SITIO_COORDINADOR,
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
        .columnas('u.id', 'u.nombre', 'u.apellido1', 'u.apellido2', 'u.correo', 'u.login',
                  'u.es_coordinador', 'u.es_estudiante', 'u.activo', 'u.cambiar_contrasena')
        .condicion('u.id = ?', session.userId)
        .obtenerUno();
    if (!row) return err('Usuario no encontrado', 404);
    row.apellido = [row.apellido1, row.apellido2].filter(Boolean).join(' ');
    row.modo = session.modo ?? null;
    // El rol/proyectos reflejan la sesión (qué identidad eligió al entrar), no
    // la cuenta: si entró como estudiante, no debe ver su rol de staff aunque
    // la cuenta también lo tenga.
    row.rolId = session.rolId ?? null;
    if (row.rolId) {
        const rolRow = await new ConsultaSQL(env.DB, 'seguridad_rol')
            .columnas('nombre', 'requiere_proyecto').condicion('id = ?', row.rolId).obtenerUno();
        row.rol = rolRow?.nombre ?? null;
        row.requiere_proyecto = !!rolRow?.requiere_proyecto;
        const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_rol_x_proyecto')
            .columnas('proyecto_id').condicion('rol_id = ?', row.rolId).obtenerTodos();
        row.proyectos = asignaciones.map(a => a.proyecto_id);
    } else {
        row.rol = null;
        row.requiere_proyecto = false;
        row.proyectos = [];
    }
    return ok({ usuario: row });
}
