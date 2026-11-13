// handlers/usuarios.js - Roles y usuarios (CRUD)
import { ok, err, hashPassword, validarTexto, validarCorreo, esVacio, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, transaccion, expresion, ErrorSQL, armarInsert } from '../db/sql.js';
import { tieneAccion, ACCION_ID } from '../seguridad/seguridad.js';

export async function handleRoles(request, env, session) {
    if (request.method === 'GET') {
        const rows = await new ConsultaSQL(env.DB, 'seguridad_rol')
            .columnas('id', 'nombre', 'activo', 'requiere_proyecto')
            .condicion('id != 1')
            .ordenarPor('id')
            .obtenerTodos();
        return ok({ roles: rows });
    }
    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_CREAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, activo = 1, requiere_proyecto = 1 } = body;
        if (esVacio(nombre)) return err('El nombre es requerido');
        const errorValidacion = validarTexto(nombre, 50, 'El nombre');
        if (errorValidacion) return err(errorValidacion);
        try {
            const r = await insertar(env.DB, 'seguridad_rol', {
                nombre: nombre.trim(), activo: activo ? 1 : 0, requiere_proyecto: requiere_proyecto ? 1 : 0,
                creado_por: session.login ?? '', actualizado_por: session.login ?? '',
            });
            return ok({ id: r.meta.last_row_id, message: 'Rol creado' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un rol con ese nombre', 409);
            throw e;
        }
    }
    return err('Method Not Allowed', 405);
}

export async function handleRol(request, env, session, id) {
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (request.method === 'GET') {
        const row = await new ConsultaSQL(env.DB, 'seguridad_rol')
            .columnas('id', 'nombre', 'activo', 'requiere_proyecto')
            .condicion('id = ?', id)
            .obtenerUno();
        if (!row) return err('Rol no encontrado', 404);
        return ok({ rol: row });
    }
    if (request.method === 'PUT') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, activo, requiere_proyecto } = body;
        if (nombre !== undefined && esVacio(nombre)) return err('El nombre es requerido');
        const errorValidacion = validarTexto(nombre, 50, 'El nombre');
        if (errorValidacion) return err(errorValidacion);
        const existente = await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('id').condicion('id = ?', id).obtenerUno();
        if (!existente) return err('Rol no encontrado', 404);
        const datos = {};
        if (nombre !== undefined) datos.nombre = nombre.trim();
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (requiere_proyecto !== undefined) datos.requiere_proyecto = requiere_proyecto ? 1 : 0;
        if (!Object.keys(datos).length) return err('Nada que actualizar');
        datos.actualizado_por = session.login ?? '';
        try {
            await actualizar(env.DB, 'seguridad_rol', id, datos);
            return ok({ message: 'Rol actualizado' });
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un rol con ese nombre', 409);
            throw e;
        }
    }
    if (request.method === 'DELETE') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_ELIMINAR)) return err('No tienes permisos para realizar esta acción', 403);
        const existing = await new ConsultaSQL(env.DB, 'seguridad_rol')
            .columnas('nombre').condicion('id = ?', id).obtenerUno();
        if (!existing) return err('Rol no encontrado', 404);
        const count = await new ConsultaSQL(env.DB, 'seguridad_usuario')
            .columnas('COUNT(*) AS c').condicion('rol_id = ?', id).obtenerUno();
        if ((count?.c ?? 0) > 0) return err('No se puede eliminar un rol con usuarios asignados', 409);
        await transaccion(env.DB, [
            { sql: 'DELETE FROM seguridad_menu_x_rol WHERE rol_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_menu_accion_x_rol WHERE rol_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_rol WHERE id = ?', valores: [id] },
        ]);
        return ok({ message: 'Rol eliminado' });
    }
    return err('Method Not Allowed', 405);
}

export async function handleUserResetPassword(request, env, session, id) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_RESET_PASSWORD)) return err('No tienes permisos para realizar esta acción', 403);
    const row = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
        .columnas('r.id AS rol_id')
        .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
        .condicion('u.id = ?', id)
        .obtenerUno();
    if (!row) return err('Usuario no encontrado', 404);
    const hash = await hashPassword('12345678');
    await actualizar(env.DB, 'seguridad_usuario', id, {
        password: hash, cambiar_contrasena: 1,
        actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
    });
    return ok({ message: 'Contraseña reiniciada' });
}

export async function handleUsers(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const proyecto = url.searchParams.get('proyecto_id');
        const rolFilter = url.searchParams.get('rol');
        const consulta = new ConsultaSQL(env.DB, 'seguridad_usuario u')
            .columnas('u.id', 'u.nombre', 'u.apellido1', 'u.apellido2', 'u.correo', 'u.login', 'r.nombre AS rol',
                      'u.proyecto_id', 'u.activo', 'u.cambiar_contrasena', 'p.nombre AS proyecto_nombre')
            .unir('LEFT', 'proyecto p', 'p.id = u.proyecto_id')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('(r.id IS NULL OR r.id != 1)')
            .ordenarPor('u.nombre');
        if (proyecto) consulta.condicion('u.proyecto_id = ?', Number(proyecto));
        if (rolFilter) consulta.condicion('r.nombre = ?', rolFilter);
        const usuarios = await consulta.obtenerTodos();

        const progresoMap = {};
        if (usuarios.length > 0) {
            const totalPreguntas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
                .columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno();
            const total = totalPreguntas?.c ?? 0;
            if (total > 0) {
                const progresoRows = await new ConsultaSQL(env.DB, 'X_bloque_progreso')
                    .columnas('usuario_id', 'COUNT(*) AS c').condicion('correcto = 1')
                    .agruparPor('usuario_id').obtenerTodos();
                for (const row of progresoRows) {
                    progresoMap[row.usuario_id] = Math.round((row.c / total) * 100);
                }
            }
        }

        const result = usuarios.map(r => ({ ...r, progreso: progresoMap[r.id] ?? 0 }));
        return ok({ usuarios: result });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_CREAR, ACCION_ID.USUARIOS_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, apellido1 = '', apellido2 = '', correo, login, rol: newRol, rol_id: newRolId, proyecto_id, activo = 1 } = body;

        if (esVacio(nombre)) return err('El nombre es requerido');
        if (esVacio(apellido1)) return err('El apellido 1 es requerido');
        if (esVacio(apellido2)) return err('El apellido 2 es requerido');
        if (esVacio(correo)) return err('El correo es requerido');
        if (esVacio(login)) return err('El login es requerido');
        if (/\s/.test(login)) return err('El login no puede tener espacios');
        const errorValidacion = [
            validarTexto(nombre, 50, 'El nombre'),
            validarTexto(apellido1, 50, 'El apellido 1'),
            validarTexto(apellido2, 50, 'El apellido 2'),
            validarTexto(login, 20, 'El login'),
            validarCorreo(correo, 'El correo'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);

        let finalRolId = null;
        let rolRequiereProyecto = false;
        if (newRolId != null && newRolId !== '') {
            const check = await new ConsultaSQL(env.DB, 'seguridad_rol')
                .columnas('id', 'requiere_proyecto').condicion('id = ?', Number(newRolId)).condicion('id != 1').obtenerUno();
            if (!check) return err('Rol no encontrado');
            finalRolId = Number(newRolId);
            rolRequiereProyecto = !!check.requiere_proyecto;
        } else if (newRol) {
            const rolRow = await new ConsultaSQL(env.DB, 'seguridad_rol')
                .columnas('id', 'requiere_proyecto').condicion('nombre = ?', newRol).condicion('id != 1').obtenerUno();
            if (!rolRow) return err('Rol no encontrado');
            finalRolId = rolRow.id;
            rolRequiereProyecto = !!rolRow.requiere_proyecto;
        }

        let finalProyectoId = null;
        if (proyecto_id != null && proyecto_id !== '') {
            const pCheck = await new ConsultaSQL(env.DB, 'proyecto')
                .columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
            if (!pCheck) return err('Proyecto no encontrado');
            finalProyectoId = Number(proyecto_id);
        }

        if (rolRequiereProyecto && !finalProyectoId) return err('El rol seleccionado requiere un proyecto');

        const hash = await hashPassword('12345678');
        try {
            const result = await insertar(env.DB, 'seguridad_usuario', {
                nombre, apellido1, apellido2, correo: correo ?? null, login: login ?? null, password: hash,
                rol_id: finalRolId, proyecto_id: finalProyectoId, activo: activo ? 1 : 0, cambiar_contrasena: 1,
                creado_en: expresion(AHORA_CR), actualizado_en: expresion(AHORA_CR),
                creado_por: session.login ?? '', actualizado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Usuario creado' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un usuario con ese correo o login', 409);
            throw e;
        }
    }

    return err('Method Not Allowed', 405);
}

// Carga masiva: todo o nada. Valida todas las filas antes de intentar
// guardar nada, y mete todos los INSERT en una sola transaccion() atomica
// (si una fila falla al guardar, el batch completo de D1 se revierte).
export async function handleUsersMasivo(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
    const body = await request.json().catch(() => ({}));
    const filas = Array.isArray(body.filas) ? body.filas : [];
    if (!filas.length) return err('No hay filas para cargar');

    const roles = await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('id', 'requiere_proyecto').condicion('id != 1').obtenerTodos();
    const rolesPorId = new Map(roles.map(r => [r.id, r]));
    const proyectos = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').obtenerTodos();
    const proyectosPorId = new Map(proyectos.map(p => [p.id, p]));
    const hash = await hashPassword('12345678');

    const statements = [];
    for (let i = 0; i < filas.length; i++) {
        const n = i + 2;
        const { nombre, apellido1 = '', apellido2 = '', correo, login, rol_id, proyecto_id, activo = 1 } = filas[i] ?? {};

        if (esVacio(nombre)) return err(`Fila ${n}: el nombre es requerido`);
        if (esVacio(apellido1)) return err(`Fila ${n}: el apellido 1 es requerido`);
        if (esVacio(apellido2)) return err(`Fila ${n}: el apellido 2 es requerido`);
        if (esVacio(correo)) return err(`Fila ${n}: el correo es requerido`);
        if (esVacio(login)) return err(`Fila ${n}: el login es requerido`);
        if (/\s/.test(login)) return err(`Fila ${n}: el login no puede tener espacios`);
        const errorValidacion = [
            validarTexto(nombre, 50, 'el nombre'),
            validarTexto(apellido1, 50, 'el apellido 1'),
            validarTexto(apellido2, 50, 'el apellido 2'),
            validarTexto(login, 20, 'el login'),
            validarCorreo(correo, 'el correo'),
        ].find(Boolean);
        if (errorValidacion) return err(`Fila ${n}: ${errorValidacion}`);

        let finalRolId = null;
        let rolRequiereProyecto = false;
        if (rol_id != null && rol_id !== '') {
            const rol = rolesPorId.get(Number(rol_id));
            if (!rol) return err(`Fila ${n}: rol no encontrado`);
            finalRolId = Number(rol_id);
            rolRequiereProyecto = !!rol.requiere_proyecto;
        }
        let finalProyectoId = null;
        if (proyecto_id != null && proyecto_id !== '') {
            if (!proyectosPorId.has(Number(proyecto_id))) return err(`Fila ${n}: proyecto no encontrado`);
            finalProyectoId = Number(proyecto_id);
        }
        if (rolRequiereProyecto && !finalProyectoId) return err(`Fila ${n}: el rol seleccionado requiere un proyecto`);

        statements.push(armarInsert('seguridad_usuario', {
            nombre, apellido1, apellido2, correo, login, password: hash,
            rol_id: finalRolId, proyecto_id: finalProyectoId, activo: activo ? 1 : 0, cambiar_contrasena: 1,
            creado_en: expresion(AHORA_CR), actualizado_en: expresion(AHORA_CR),
            creado_por: session.login ?? '', actualizado_por: session.login ?? '',
        }));
    }

    try {
        await transaccion(env.DB, statements);
    } catch (e) {
        if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('No se guardó ningún registro: algún correo o login ya existe (duplicado dentro del archivo o ya registrado)', 409);
        throw e;
    }
    return ok({ insertados: filas.length, message: `${filas.length} usuario(s) creado(s) correctamente` }, 201);
}

export async function handleUser(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, apellido1, apellido2, correo, login, rol, proyecto_id, activo } = body;
        if (nombre !== undefined && esVacio(nombre)) return err('El nombre es requerido');
        if (apellido1 !== undefined && esVacio(apellido1)) return err('El apellido 1 es requerido');
        if (apellido2 !== undefined && esVacio(apellido2)) return err('El apellido 2 es requerido');
        if (correo !== undefined && esVacio(correo)) return err('El correo es requerido');
        if (login !== undefined && esVacio(login)) return err('El login es requerido');
        if (login !== undefined && /\s/.test(login)) return err('El login no puede tener espacios');
        const errorValidacion = [
            validarTexto(nombre, 50, 'El nombre'),
            validarTexto(apellido1, 50, 'El apellido 1'),
            validarTexto(apellido2, 50, 'El apellido 2'),
            validarTexto(login, 20, 'El login'),
            validarCorreo(correo, 'El correo'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);

        const existing = await new ConsultaSQL(env.DB, 'seguridad_usuario u')
            .columnas('u.id', 'u.proyecto_id', 'r.nombre AS rol', 'r.id AS rol_id', 'r.requiere_proyecto')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('u.id = ?', id)
            .obtenerUno();
        if (!existing) return err('Usuario no encontrado', 404);

        const datos = {};
        if (nombre !== undefined) datos.nombre = nombre;
        if (apellido1 !== undefined) datos.apellido1 = apellido1;
        if (apellido2 !== undefined) datos.apellido2 = apellido2;
        if (correo !== undefined) datos.correo = correo;
        if (login !== undefined) datos.login = login || null;

        let requiereProyectoFinal = !!existing.requiere_proyecto;
        if (rol !== undefined) {
            if (rol) {
                const rolRow = await new ConsultaSQL(env.DB, 'seguridad_rol')
                    .columnas('id', 'requiere_proyecto').condicion('nombre = ?', rol).condicion('id != 1').obtenerUno();
                if (!rolRow) return err('Rol no encontrado');
                datos.rol_id = rolRow.id;
                requiereProyectoFinal = !!rolRow.requiere_proyecto;
            } else {
                datos.rol_id = null;
                requiereProyectoFinal = false;
            }
        }

        let proyectoIdFinal = existing.proyecto_id;
        if (proyecto_id !== undefined) {
            if (proyecto_id != null && proyecto_id !== '') {
                const pCheck = await new ConsultaSQL(env.DB, 'proyecto')
                    .columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
                if (!pCheck) return err('Proyecto no encontrado');
                datos.proyecto_id = Number(proyecto_id);
                proyectoIdFinal = Number(proyecto_id);
            } else {
                datos.proyecto_id = null;
                proyectoIdFinal = null;
            }
        }
        if (requiereProyectoFinal && !proyectoIdFinal) return err('El rol seleccionado requiere un proyecto');

        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (!Object.keys(datos).length) return err('Nada que actualizar');
        datos.actualizado_en = expresion(AHORA_CR);
        datos.actualizado_por = session.login ?? '';

        await actualizar(env.DB, 'seguridad_usuario', id, datos);
        return ok({ message: 'Usuario actualizado' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_ELIMINAR)) return err('No tienes permisos para realizar esta acción', 403);
        const row = await new ConsultaSQL(env.DB, 'seguridad_usuario')
            .columnas('id').condicion('id = ?', id).obtenerUno();
        if (!row) return err('Usuario no encontrado', 404);

        await transaccion(env.DB, [
            { sql: 'DELETE FROM X_bloque_progreso WHERE usuario_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_usuario WHERE id = ?', valores: [id] },
        ]);
        return ok({ message: 'Usuario eliminado' });
    }

    return err('Method Not Allowed', 405);
}
