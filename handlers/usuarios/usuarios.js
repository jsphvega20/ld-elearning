// handlers/usuarios.js - Roles y usuarios (CRUD)
import { ok, err, hashPassword, validarTexto, validarCorreo, esVacio, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, transaccion, expresion, ErrorSQL, armarInsert, ejecutar } from '../db/sql.js';
import { tieneAccion, ACCION_ID, proyectosDeSesion, rolesEnMiAlcance, alcanceDeRol } from '../seguridad/seguridad.js';

export async function handleRoles(request, env, session) {
    if (request.method === 'GET') {
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.length) return ok({ roles: [] });
        const placeholders = alcance.map(() => '?').join(',');
        const rows = await new ConsultaSQL(env.DB, 'seguridad_rol r')
            .columnas('r.id', 'r.nombre', 'r.activo', 'r.requiere_proyecto', 'r.padre_id', 'p.nombre AS padre_nombre')
            .unir('LEFT', 'seguridad_rol p', 'p.id = r.padre_id')
            .condicion('r.id != 1')
            .condicion(`r.id IN (${placeholders})`, alcance)
            .ordenarPor('r.id')
            .obtenerTodos();
        return ok({ roles: rows });
    }
    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_CREAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, activo = 1, requiere_proyecto = 1, padre_id } = body;
        if (esVacio(nombre)) return err('El nombre es requerido');
        const errorValidacion = validarTexto(nombre, 50, 'El nombre');
        if (errorValidacion) return err(errorValidacion);
        if (esVacio(padre_id)) return err('El rol padre es requerido');
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(padre_id))) return err('Rol padre no válido');

        // Si el rol padre exige proyecto, el hijo nace exigiéndolo también
        // (bloqueado, no se puede elegir lo contrario); si no lo exige, se
        // respeta lo que haya elegido el usuario en el formulario.
        const padreRol = await new ConsultaSQL(env.DB, 'seguridad_rol')
            .columnas('requiere_proyecto').condicion('id = ?', Number(padre_id)).obtenerUno();
        const requiereProyectoFinal = padreRol?.requiere_proyecto ? 1 : (requiere_proyecto ? 1 : 0);
        try {
            const r = await insertar(env.DB, 'seguridad_rol', {
                nombre: nombre.trim(), activo: activo ? 1 : 0, requiere_proyecto: requiereProyectoFinal,
                padre_id: Number(padre_id),
                creado_por: session.login ?? '', actualizado_por: session.login ?? '',
            });
            const nuevoRolId = r.meta.last_row_id;

            // Herencia única al crear: copia las opciones de menú y acciones
            // que el rol padre tiene EN ESE MOMENTO. Es solo la semilla inicial
            // (el admin la ajusta manualmente después); no se vuelve a repetir
            // ni se re-valida al editar.
            const opcionesPadre = await new ConsultaSQL(env.DB, 'seguridad_menu_x_rol')
                .columnas('opcion_id').condicion('rol_id = ?', Number(padre_id)).obtenerTodos();
            const accionesPadre = await new ConsultaSQL(env.DB, 'seguridad_menu_accion_x_rol')
                .columnas('opcion_id', 'accion_id').condicion('rol_id = ?', Number(padre_id)).obtenerTodos();
            const statements = [
                ...opcionesPadre.map(o => armarInsert('seguridad_menu_x_rol', {
                    rol_id: nuevoRolId, opcion_id: o.opcion_id,
                    creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
                })),
                ...accionesPadre.map(a => armarInsert('seguridad_menu_accion_x_rol', {
                    rol_id: nuevoRolId, opcion_id: a.opcion_id, accion_id: a.accion_id,
                    creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
                })),
            ];
            if (statements.length) await transaccion(env.DB, statements);

            return ok({ id: nuevoRolId, message: 'Rol creado' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un rol con ese nombre', 409);
            throw e;
        }
    }
    return err('Method Not Allowed', 405);
}

export async function handleRol(request, env, session, id) {
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    const alcance = await rolesEnMiAlcance(env, session);
    if (!alcance.includes(Number(id))) return err('Rol no encontrado', 404);

    if (request.method === 'GET') {
        const row = await new ConsultaSQL(env.DB, 'seguridad_rol r')
            .columnas('r.id', 'r.nombre', 'r.activo', 'r.requiere_proyecto', 'r.padre_id', 'p.nombre AS padre_nombre')
            .unir('LEFT', 'seguridad_rol p', 'p.id = r.padre_id')
            .condicion('r.id = ?', id)
            .obtenerUno();
        if (!row) return err('Rol no encontrado', 404);
        return ok({ rol: row });
    }
    if (request.method === 'PUT') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, activo, requiere_proyecto, padre_id } = body;
        if (nombre !== undefined && esVacio(nombre)) return err('El nombre es requerido');
        const errorValidacion = validarTexto(nombre, 50, 'El nombre');
        if (errorValidacion) return err(errorValidacion);
        const existente = await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('id', 'padre_id', 'requiere_proyecto').condicion('id = ?', id).obtenerUno();
        if (!existente) return err('Rol no encontrado', 404);
        const datos = {};
        if (nombre !== undefined) datos.nombre = nombre.trim();
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        let padreFinalId = existente.padre_id;
        if (padre_id !== undefined) {
            if (esVacio(padre_id)) return err('El rol padre es requerido');
            // Dejarlo sin cambios siempre se permite, aunque el padre real
            // quede fuera de mi propio alcance (ej. el padre del rol raíz de
            // mi rama). Solo se valida contra mi alcance cuando sí cambia.
            if (Number(padre_id) !== existente.padre_id) {
                if (!alcance.includes(Number(padre_id))) return err('Rol padre no válido');
                const propioSubarbol = await alcanceDeRol(env, id);
                if (propioSubarbol.includes(Number(padre_id))) return err('El rol padre no puede ser el mismo rol ni uno de sus descendientes');
                datos.padre_id = Number(padre_id);
                padreFinalId = Number(padre_id);
            }
        }

        // "Requiere Proyecto" se hereda del padre: si el padre (el actual, o
        // el nuevo si se está reasignando) lo exige, este rol queda forzado
        // en "sí" sin importar lo que haya mandado el formulario (en la UI el
        // campo aparece bloqueado). Si el padre no lo exige, se respeta el
        // valor elegido. Si al quedar en "sí" cambia respecto al valor que
        // tenía, se propaga en cadena a todos sus descendientes.
        const padreRol = padreFinalId
            ? await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('requiere_proyecto').condicion('id = ?', padreFinalId).obtenerUno()
            : null;
        let requiereProyectoFinal = requiere_proyecto !== undefined ? (requiere_proyecto ? 1 : 0) : existente.requiere_proyecto;
        if (padreRol?.requiere_proyecto) requiereProyectoFinal = 1;
        if (requiereProyectoFinal !== existente.requiere_proyecto) datos.requiere_proyecto = requiereProyectoFinal;

        if (!Object.keys(datos).length) return err('Nada que actualizar');
        datos.actualizado_por = session.login ?? '';
        try {
            await actualizar(env.DB, 'seguridad_rol', id, datos);
            if (datos.requiere_proyecto === 1) {
                const subarbol = await alcanceDeRol(env, id);
                const descendientes = subarbol.filter(rid => rid !== id);
                if (descendientes.length) {
                    const placeholders = descendientes.map(() => '?').join(',');
                    await ejecutar(env.DB,
                        `UPDATE seguridad_rol SET requiere_proyecto = 1, actualizado_en = ${AHORA_CR}, actualizado_por = ? WHERE id IN (${placeholders})`,
                        [session.login ?? '', ...descendientes], 'run');
                }
            } else if (datos.requiere_proyecto === 0) {
                // Al dejar de requerir proyecto, sus asignaciones de proyecto quedan
                // sin sentido: se eliminan en vez de dejarlas huérfanas en la BD.
                await ejecutar(env.DB, 'DELETE FROM seguridad_rol_x_proyecto WHERE rol_id = ?', [id], 'run');
            }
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
        const hijos = await new ConsultaSQL(env.DB, 'seguridad_rol')
            .columnas('COUNT(*) AS c').condicion('padre_id = ?', id).obtenerUno();
        if ((hijos?.c ?? 0) > 0) return err('No se puede eliminar un rol con roles hijos', 409);
        await transaccion(env.DB, [
            { sql: 'DELETE FROM seguridad_menu_x_rol WHERE rol_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_menu_accion_x_rol WHERE rol_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_rol_x_proyecto WHERE rol_id = ?', valores: [id] },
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
    if (session.rolId !== 1) {
        const alcanceVer = await rolesEnMiAlcance(env, session);
        const visible = row.rol_id != null && alcanceVer.includes(row.rol_id);
        if (!visible) return err('Usuario no encontrado', 404);
    }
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
            .columnas('u.id', 'u.nombre', 'u.apellido1', 'u.apellido2', 'u.correo', 'u.login', 'u.rol_id', 'r.nombre AS rol',
                      'u.es_coordinador', 'u.es_estudiante', 'u.activo', 'u.cambiar_contrasena')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('(r.id IS NULL OR r.id != 1)')
            .ordenarPor('u.nombre');
        if (proyecto) {
            consulta.unir('INNER', 'seguridad_rol_x_proyecto rxp_f', 'rxp_f.rol_id = u.rol_id AND rxp_f.proyecto_id = ?', Number(proyecto));
        }
        if (rolFilter) consulta.condicion('r.nombre = ?', rolFilter);

        const misProyectos = await proyectosDeSesion(env, session);
        if (misProyectos !== null) {
            if (!misProyectos.length) return ok({ usuarios: [] });
            const placeholders = misProyectos.map(() => '?').join(',');
            consulta.condicion(`u.rol_id IN (SELECT rol_id FROM seguridad_rol_x_proyecto WHERE proyecto_id IN (${placeholders}))`, misProyectos);
        }

        // Igual que con proyectos: un rol restringido (todos menos Administrador)
        // solo ve usuarios cuyo rol esté dentro de su propia rama — nunca a
        // usuarios de otra rama, ni a los que no tengan ningún rol asignado.
        if (session.rolId !== 1) {
            const rolAlcance = await rolesEnMiAlcance(env, session);
            if (!rolAlcance.length) return ok({ usuarios: [] });
            const placeholdersRol = rolAlcance.map(() => '?').join(',');
            consulta.condicion(`u.rol_id IN (${placeholdersRol})`, rolAlcance);
        }

        const usuarios = await consulta.obtenerTodos();

        if (usuarios.length > 0) {
            // Proyectos del ROL (alcance de staff): se muestran los que tiene
            // asignados el rol de cada usuario.
            const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_rol_x_proyecto rxp')
                .columnas('rxp.rol_id', 'rxp.proyecto_id', 'p.nombre AS proyecto_nombre')
                .unir('INNER', 'proyecto p', 'p.id = rxp.proyecto_id')
                .obtenerTodos();
            const proyectosPorRol = {};
            asignaciones.forEach(a => { (proyectosPorRol[a.rol_id] ??= []).push({ id: a.proyecto_id, nombre: a.proyecto_nombre }); });
            usuarios.forEach(u => { u.proyectos = proyectosPorRol[u.rol_id] ?? []; });

            // Proyectos directos del USUARIO (pestaña "Proyectos", solo
            // relevante si es_estudiante = 1).
            const asignacionesDirectas = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto uxp')
                .columnas('uxp.usuario_id', 'uxp.proyecto_id', 'p.nombre AS proyecto_nombre')
                .unir('INNER', 'proyecto p', 'p.id = uxp.proyecto_id')
                .obtenerTodos();
            const proyectosPorUsuario = {};
            asignacionesDirectas.forEach(a => { (proyectosPorUsuario[a.usuario_id] ??= []).push({ id: a.proyecto_id, nombre: a.proyecto_nombre }); });
            usuarios.forEach(u => { u.proyectosDirectos = proyectosPorUsuario[u.id] ?? []; });
        }

        const progresoMap = {};
        if (usuarios.length > 0) {
            const totalPreguntas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
                .columnas('COUNT(*) AS c').condicion('activo = 1').obtenerUno();
            const total = totalPreguntas?.c ?? 0;
            if (total > 0) {
                const progresoRows = await new ConsultaSQL(env.DB, 'bloque_pregunta_respuesta')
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
        const { nombre, apellido1 = '', apellido2 = '', correo, login, rol: newRol, rol_id: newRolId, activo = 1,
                es_coordinador = 1, es_estudiante = 0 } = body;

        if (esVacio(nombre)) return err('El nombre es requerido');
        if (esVacio(apellido1)) return err('El apellido 1 es requerido');
        if (esVacio(apellido2)) return err('El apellido 2 es requerido');
        if (esVacio(correo)) return err('El correo es requerido');
        if (esVacio(login)) return err('El login es requerido');
        if (/\s/.test(login)) return err('El login no puede tener espacios');
        if (!es_coordinador && !es_estudiante) return err('Debe estar activo "Es coordinador" o "Es estudiante", o ambos');
        const errorValidacion = [
            validarTexto(nombre, 50, 'El nombre'),
            validarTexto(apellido1, 50, 'El apellido 1'),
            validarTexto(apellido2, 50, 'El apellido 2'),
            validarTexto(login, 20, 'El login'),
            validarCorreo(correo, 'El correo'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);

        // El rol solo aplica (y es obligatorio) si "Es coordinador" está activo;
        // si no, la cuenta nace sin rol (puro estudiante).
        let finalRolId = null;
        if (es_coordinador) {
            if (esVacio(newRolId) && esVacio(newRol)) return err('El rol es requerido');
            if (!esVacio(newRolId)) {
                const check = await new ConsultaSQL(env.DB, 'seguridad_rol')
                    .columnas('id').condicion('id = ?', Number(newRolId)).condicion('id != 1').obtenerUno();
                if (!check) return err('Rol no encontrado');
                finalRolId = Number(newRolId);
            } else {
                const rolRow = await new ConsultaSQL(env.DB, 'seguridad_rol')
                    .columnas('id').condicion('nombre = ?', newRol).condicion('id != 1').obtenerUno();
                if (!rolRow) return err('Rol no encontrado');
                finalRolId = rolRow.id;
            }
            const alcance = await rolesEnMiAlcance(env, session);
            if (!alcance.includes(finalRolId)) return err('No tienes permisos para asignar ese rol', 403);
        }

        const hash = await hashPassword('12345678');
        try {
            const result = await insertar(env.DB, 'seguridad_usuario', {
                nombre, apellido1, apellido2, correo: correo ?? null, login: login ?? null, password: hash,
                rol_id: finalRolId, es_coordinador: es_coordinador ? 1 : 0, es_estudiante: es_estudiante ? 1 : 0,
                activo: activo ? 1 : 0, cambiar_contrasena: 1,
                creado_en: expresion(AHORA_CR), actualizado_en: expresion(AHORA_CR),
                creado_por: session.login ?? '', actualizado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Usuario creado' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un usuario con ese correo o ese login', 409);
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

    const alcanceRoles = await rolesEnMiAlcance(env, session);
    const rolesPorId = new Set(alcanceRoles.filter(id => id !== 1));
    const hash = await hashPassword('12345678');

    const statements = [];
    for (let i = 0; i < filas.length; i++) {
        const n = i + 2;
        const { nombre, apellido1 = '', apellido2 = '', correo, login, rol_id, activo = 1,
                es_coordinador = 1, es_estudiante = 0 } = filas[i] ?? {};

        if (esVacio(nombre)) return err(`Fila ${n}: el nombre es requerido`);
        if (esVacio(apellido1)) return err(`Fila ${n}: el apellido 1 es requerido`);
        if (esVacio(apellido2)) return err(`Fila ${n}: el apellido 2 es requerido`);
        if (esVacio(correo)) return err(`Fila ${n}: el correo es requerido`);
        if (esVacio(login)) return err(`Fila ${n}: el login es requerido`);
        if (/\s/.test(login)) return err(`Fila ${n}: el login no puede tener espacios`);
        if (!es_coordinador && !es_estudiante) return err(`Fila ${n}: debe estar activo "es_coordinador" o "es_estudiante", o ambos`);
        const errorValidacion = [
            validarTexto(nombre, 50, 'el nombre'),
            validarTexto(apellido1, 50, 'el apellido 1'),
            validarTexto(apellido2, 50, 'el apellido 2'),
            validarTexto(login, 20, 'el login'),
            validarCorreo(correo, 'el correo'),
        ].find(Boolean);
        if (errorValidacion) return err(`Fila ${n}: ${errorValidacion}`);

        // El rol solo aplica (y es obligatorio) si "Es coordinador" está activo.
        let finalRolId = null;
        if (es_coordinador) {
            if (esVacio(rol_id)) return err(`Fila ${n}: el rol es requerido`);
            if (!rolesPorId.has(Number(rol_id))) return err(`Fila ${n}: rol no encontrado o no tienes permisos para asignarlo`);
            finalRolId = Number(rol_id);
        }

        statements.push(armarInsert('seguridad_usuario', {
            nombre, apellido1, apellido2, correo, login, password: hash,
            rol_id: finalRolId, es_coordinador: es_coordinador ? 1 : 0, es_estudiante: es_estudiante ? 1 : 0,
            activo: activo ? 1 : 0, cambiar_contrasena: 1,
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
        if (Number(id) === session.userId) return err('No puedes editar tu propio usuario', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, apellido1, apellido2, correo, login, rol, activo, es_coordinador, es_estudiante } = body;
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
            .columnas('u.id', 'r.nombre AS rol', 'r.id AS rol_id', 'u.es_coordinador', 'u.es_estudiante')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
            .condicion('u.id = ?', id)
            .obtenerUno();
        if (!existing) return err('Usuario no encontrado', 404);
        if (session.rolId !== 1) {
            const alcanceVer = await rolesEnMiAlcance(env, session);
            const visible = existing.rol_id != null && alcanceVer.includes(existing.rol_id);
            if (!visible) return err('Usuario no encontrado', 404);
        }

        const datos = {};
        if (nombre !== undefined) datos.nombre = nombre;
        if (apellido1 !== undefined) datos.apellido1 = apellido1;
        if (apellido2 !== undefined) datos.apellido2 = apellido2;
        if (correo !== undefined) datos.correo = correo;
        if (login !== undefined) datos.login = login || null;

        // "Es coordinador" y "Es estudiante" controlan, respectivamente, si la
        // pestaña Rol y la pestaña Proyectos aplican. Al quedar en No se
        // limpia lo asociado (rol, o proyectos asignados), sin importar lo
        // que se haya mandado en el resto del payload.
        const esCoordinadorFinal = es_coordinador !== undefined ? (es_coordinador ? 1 : 0) : existing.es_coordinador;
        const esEstudianteFinal = es_estudiante !== undefined ? (es_estudiante ? 1 : 0) : existing.es_estudiante;
        if (!esCoordinadorFinal && !esEstudianteFinal) return err('Debe estar activo "Es coordinador" o "Es estudiante", o ambos');
        if (es_coordinador !== undefined) datos.es_coordinador = esCoordinadorFinal;
        if (es_estudiante !== undefined) datos.es_estudiante = esEstudianteFinal;

        if (esCoordinadorFinal) {
            if (rol !== undefined) {
                if (esVacio(rol)) return err('El rol es requerido');
                const rolRow = await new ConsultaSQL(env.DB, 'seguridad_rol')
                    .columnas('id').condicion('nombre = ?', rol).condicion('id != 1').obtenerUno();
                if (!rolRow) return err('Rol no encontrado');
                const alcance = await rolesEnMiAlcance(env, session);
                if (!alcance.includes(rolRow.id)) return err('No tienes permisos para asignar ese rol', 403);
                datos.rol_id = rolRow.id;
            } else if (existing.rol_id == null) {
                return err('El rol es requerido');
            }
        } else if (existing.rol_id != null) {
            datos.rol_id = null;
        }

        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (!Object.keys(datos).length) return err('Nada que actualizar');
        datos.actualizado_en = expresion(AHORA_CR);
        datos.actualizado_por = session.login ?? '';

        try {
            await actualizar(env.DB, 'seguridad_usuario', id, datos);
            if (!esEstudianteFinal) {
                await ejecutar(env.DB, 'DELETE FROM seguridad_usuario_x_proyecto WHERE usuario_id = ?', [id], 'run');
            }
            return ok({ message: 'Usuario actualizado' });
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un usuario con ese correo o ese login', 409);
            throw e;
        }
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_ELIMINAR)) return err('No tienes permisos para realizar esta acción', 403);
        if (Number(id) === session.userId) return err('No puedes eliminar tu propio usuario', 403);
        const row = await new ConsultaSQL(env.DB, 'seguridad_usuario')
            .columnas('id', 'rol_id').condicion('id = ?', id).obtenerUno();
        if (!row) return err('Usuario no encontrado', 404);
        if (session.rolId !== 1) {
            const alcanceVer = await rolesEnMiAlcance(env, session);
            const visible = row.rol_id != null && alcanceVer.includes(row.rol_id);
            if (!visible) return err('Usuario no encontrado', 404);
        }

        await transaccion(env.DB, [
            { sql: 'DELETE FROM bloque_pregunta_respuesta WHERE usuario_id = ?', valores: [id] },
            { sql: 'DELETE FROM bloque_caso_respuesta WHERE usuario_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_usuario_x_proyecto WHERE usuario_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_usuario WHERE id = ?', valores: [id] },
        ]);
        return ok({ message: 'Usuario eliminado' });
    }

    return err('Method Not Allowed', 405);
}
