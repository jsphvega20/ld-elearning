// handlers/seguridad.js - Opciones de menú y permisos por rol
import { ok, err, esVacio, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, eliminarDonde, transaccion, expresion, ErrorSQL, ejecutar } from '../db/sql.js';

// Claves estables (columna `clave` de seguridad_menu_accion), NUNCA el `id`
// autoincremental: el id depende del orden de inserción y cambia cada vez que
// la tabla se reordena o se reconstruye (reset de datos, nueva semilla, etc.);
// la clave de texto no, así que tieneAccion()/handleMisAcciones() siempre
// encuentran la fila correcta sin importar qué número le tocó hoy al `id`.
// Ver documentacion/diccionario-datos.html (seguridad_menu / seguridad_menu_accion)
// para la convención de nombres (<GRUPO>_<OPCION>_<ACCION>).
// Los nombres de estas constantes (la izquierda) no cambiaron — solo el
// valor, de un id numérico a la clave de texto — para no tener que tocar los
// ~29 lugares que ya llaman tieneAccion(..., ACCION_ID.ALGO) en otros handlers.
export const ACCION_ID = {
    ROLES_CREAR: 'SEG_ROL_CREAR',
    ROLES_EDITAR: 'SEG_ROL_EDIT',
    ROLES_ELIMINAR: 'SEG_ROL_ELIM',
    ROLES_OPCIONES_MENU: 'SEG_ROL_MENU',
    USUARIOS_CREAR: 'SEG_USR_CREAR',
    USUARIOS_EDITAR: 'SEG_USR_EDIT',
    USUARIOS_ELIMINAR: 'SEG_USR_ELIM',
    USUARIOS_CARGA_MASIVA: 'SEG_USR_CARGA',
    USUARIOS_RESET_PASSWORD: 'SEG_USR_RESET',
    USUARIOS_ASIGNAR_PROYECTOS: 'SEG_USR_ASIGN',
    PROYECTOS_CREAR: 'CAT_PROY_CREAR',
    PROYECTOS_EDITAR: 'CAT_PROY_EDIT',
    PROYECTOS_ELIMINAR: 'CAT_PROY_ELIM',
    BLOQUES_CREAR: 'CAT_BLQ_CREAR',
    BLOQUES_EDITAR: 'CAT_BLQ_EDIT',
    BLOQUES_ELIMINAR: 'CAT_BLQ_ELIM',
    BLOQUES_CARGA_MASIVA: 'CAT_BLQ_CARGA',
    PREGUNTAS_CREAR: 'CAT_PREG_CREAR',
    PREGUNTAS_EDITAR: 'CAT_PREG_EDIT',
    PREGUNTAS_ELIMINAR: 'CAT_PREG_ELIM',
    PREGUNTAS_CARGA_MASIVA: 'CAT_PREG_CARGA',
    CASOS_CREAR: 'CAT_CASO_CREAR',
    CASOS_EDITAR: 'CAT_CASO_EDIT',
    CASOS_ELIMINAR: 'CAT_CASO_ELIM',
    CASOS_CARGA_MASIVA: 'CAT_CASO_CARGA',
    PARAMETROS_EDITAR: 'GEN_PARAM_EDIT',
    SUGERENCIAS_ATENDER: 'MON_SUG_ATEND',
    RESPUESTAS_REINICIAR: 'MON_RESP_REIN',
};

export async function handleOpciones(request, env, session) {
    if (request.method === 'GET') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        const rows = await new ConsultaSQL(env.DB, 'seguridad_menu')
            .columnas('id', 'padre_id', 'nombre', 'icono', 'ruta', 'orden', 'activo')
            .ordenarPor('orden, nombre')
            .obtenerTodos();
        return ok({ opciones: rows });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        const body = await request.json().catch(() => ({}));
        const { padre_id = null, nombre, icono = '', ruta = '', orden = 0 } = body;
        if (!nombre) return err('El nombre es requerido');
        const result = await insertar(env.DB, 'seguridad_menu', {
            padre_id, nombre, icono, ruta, orden,
            creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
        });
        return ok({ id: result.meta.last_row_id, message: 'Opción creada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleOpcion(request, env, session, id) {
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    if (request.method === 'PUT') {
        const body = await request.json().catch(() => ({}));
        const { nombre, icono, ruta, orden, activo, padre_id } = body;
        const datos = {};
        if (nombre !== undefined) datos.nombre = nombre;
        if (icono !== undefined) datos.icono = icono;
        if (ruta !== undefined) datos.ruta = ruta;
        if (orden !== undefined) datos.orden = orden;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (padre_id !== undefined) datos.padre_id = padre_id;
        if (!Object.keys(datos).length) return err('Nada que actualizar');
        await actualizar(env.DB, 'seguridad_menu', id, datos);
        return ok({ message: 'Opción actualizada' });
    }

    if (request.method === 'DELETE') {
        const hijos = await new ConsultaSQL(env.DB, 'seguridad_menu')
            .columnas('COUNT(*) AS c').condicion('padre_id = ?', id).obtenerUno();
        if (hijos?.c > 0) return err('No se puede eliminar una opción con hijos', 409);
        await transaccion(env.DB, [
            { sql: 'DELETE FROM seguridad_menu_x_rol WHERE opcion_id = ?', valores: [id] },
            { sql: 'DELETE FROM seguridad_menu WHERE id = ?', valores: [id] },
        ]);
        return ok({ message: 'Opción eliminada' });
    }

    return err('Method Not Allowed', 405);
}

// Catálogo de acciones (botones) disponibles dentro de una opción de menú.
export async function handleAcciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    const url = new URL(request.url);
    const opcionId = url.searchParams.get('opcion_id');
    const consulta = new ConsultaSQL(env.DB, 'seguridad_menu_accion')
        .columnas('id', 'opcion_id', 'nombre', 'activo')
        .condicion('activo = 1')
        .ordenarPor('opcion_id, id');
    if (opcionId) consulta.condicion('opcion_id = ?', Number(opcionId));
    const rows = await consulta.obtenerTodos();
    return ok({ acciones: rows });
}

// Asignación de acciones a roles (quién puede usar cada botón).
export async function handleAccionesXRol(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const rolId = url.searchParams.get('rol_id');
        if (!rolId) return err('El rol es requerido');
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(rolId))) return err('Rol no encontrado', 404);
        const rows = await new ConsultaSQL(env.DB, 'seguridad_menu_accion_x_rol axr')
            .columnas('axr.id', 'axr.rol_id', 'axr.opcion_id', 'axr.accion_id', 'a.nombre AS accion_nombre')
            .unir('INNER', 'seguridad_menu_accion a', 'a.id = axr.accion_id')
            .condicion('axr.rol_id = ?', Number(rolId))
            .ordenarPor('axr.opcion_id, axr.accion_id')
            .obtenerTodos();
        return ok({ asignaciones: rows });
    }

    if (request.method === 'POST') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_OPCIONES_MENU)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { rol_id, accion_id } = body;
        if (!rol_id || !accion_id) return err('El rol y la acción son obligatorios');
        if (Number(rol_id) === session.rolId) return err('No puedes editar las opciones de tu propio rol', 403);
        // El rol de destino debe estar dentro de mi propia rama (nunca puedo
        // tocar los permisos de un rol fuera de mi alcance, aunque tenga el
        // permiso general de ROLES_OPCIONES_MENU).
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(rol_id))) return err('Rol no encontrado', 404);
        const accion = await new ConsultaSQL(env.DB, 'seguridad_menu_accion')
            .columnas('opcion_id').condicion('id = ?', Number(accion_id)).obtenerUno();
        if (!accion) return err('Acción no encontrada', 404);
        // Un rol nunca puede tener una acción que su propio rol padre no tenga
        // habilitada en este momento (evita escalar más allá de lo que ya
        // puede hacer quien lo creó). La raíz (sin padre_id) no tiene techo.
        const rol = await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('padre_id').condicion('id = ?', Number(rol_id)).obtenerUno();
        if (!rol) return err('Rol no encontrado', 404);
        if (rol.padre_id) {
            const tienePadre = await new ConsultaSQL(env.DB, 'seguridad_menu_accion_x_rol')
                .columnas('id').condicion('rol_id = ?', rol.padre_id).condicion('accion_id = ?', Number(accion_id)).obtenerUno();
            if (!tienePadre) return err('El rol padre no tiene esa acción habilitada', 403);
        }
        try {
            const result = await insertar(env.DB, 'seguridad_menu_accion_x_rol', {
                rol_id: Number(rol_id), opcion_id: accion.opcion_id, accion_id: Number(accion_id),
                creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Asignación creada' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Esa acción ya está asignada a ese rol', 409);
            throw e;
        }
    }

    if (request.method === 'DELETE') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_OPCIONES_MENU)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { rol_id, accion_id } = body;
        if (!rol_id || !accion_id) return err('El rol y la acción son obligatorios');
        if (Number(rol_id) === session.rolId) return err('No puedes editar las opciones de tu propio rol', 403);
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(rol_id))) return err('Rol no encontrado', 404);
        // En cadena: si se le quita la acción a este rol, se le quita también a
        // TODOS sus descendientes que la tengan (un hijo nunca puede terminar
        // con más de lo que le quedó a su padre), sin importar cuántos niveles
        // de rol-hijo-de-rol-hijo haya.
        const subarbol = await alcanceDeRol(env, Number(rol_id));
        const placeholdersSub = subarbol.map(() => '?').join(',');
        await eliminarDonde(env.DB, 'seguridad_menu_accion_x_rol', `accion_id = ? AND rol_id IN (${placeholdersSub})`, [Number(accion_id), ...subarbol]);
        return ok({ message: 'Asignación eliminada' });
    }

    return err('Method Not Allowed', 405);
}

// Acciones que tiene otorgadas el rol de la sesión actual: lista plana de
// claves (ver ACCION_ID arriba). Ya no se agrupa por opcion_id — la clave es
// autodescriptiva (incluye el grupo y la opción), así que el frontend solo
// necesita `misAcciones.includes('SEG_USR_CREAR')`.
export async function handleMisAcciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);
    const rows = await new ConsultaSQL(env.DB, 'seguridad_menu_accion_x_rol axr')
        .columnas('a.clave')
        .unir('INNER', 'seguridad_menu_accion a', 'a.id = axr.accion_id')
        .condicion('axr.rol_id = ?', session.rolId)
        .obtenerTodos();
    return ok({ acciones: rows.map(r => r.clave) });
}

// Helper de autorización: ¿el rol tiene otorgada alguna de estas acciones?
// Usado por los handlers de cada módulo antes de crear/editar/eliminar o
// aceptar una carga masiva. Las acciones que comparten el mismo endpoint
// (crear y carga_masiva) se pasan juntas: basta con tener una de las dos.
// Recibe claves de texto (ACCION_ID.*), no ids — ver nota junto a ACCION_ID.
export async function tieneAccion(env, rolId, ...accionClaves) {
    const placeholders = accionClaves.map(() => '?').join(',');
    const row = await new ConsultaSQL(env.DB, 'seguridad_menu_accion_x_rol axr')
        .columnas('axr.id')
        .unir('INNER', 'seguridad_menu_accion a', 'a.id = axr.accion_id')
        .condicion('axr.rol_id = ?', rolId)
        .condicion(`a.clave IN (${placeholders})`, accionClaves)
        .obtenerUno();
    return !!row;
}

// Alcance de proyecto de la sesión: null = sin restricción (su rol no exige
// proyecto, ve todo); array (puede ser vacío) = restringido a esos proyecto_id
// (vacío = no debe ver ningún proyecto). Nunca se confía en lo que mande el
// cliente: se recalcula siempre desde la BD con el rolId/userId de la sesión.
export async function proyectosDeSesion(env, session) {
    if (!session?.rolId) return null;
    const rol = await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('requiere_proyecto').condicion('id = ?', session.rolId).obtenerUno();
    if (!rol?.requiere_proyecto) return null;
    const asignaciones = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto').columnas('proyecto_id').condicion('usuario_id = ?', session.userId).obtenerTodos();
    return asignaciones.map(a => a.proyecto_id);
}

// Alcance de un rol: su propio id + todos sus descendientes (recursivo por
// padre_id). Administrador (id 1, sin padre_id) es la raíz: su alcance
// termina incluyendo a todos los roles. Un rol sin hijos solo se ve a sí
// mismo. Nunca puede dar vacío (al menos trae el propio id).
export async function alcanceDeRol(env, rolId) {
    if (!rolId) return [];
    const rows = await ejecutar(env.DB,
        `WITH RECURSIVE alcance(id) AS (
            SELECT ?
            UNION ALL
            SELECT r.id FROM seguridad_rol r JOIN alcance a ON r.padre_id = a.id
         )
         SELECT id FROM alcance`,
        [rolId], 'all');
    return rows.map(r => r.id);
}

// Alcance de la sesión: su propio rol + todos sus descendientes. Se usa para
// restringir qué roles puede ver/asignar/usar como padre, siempre recalculado
// en el backend (nunca se confía en lo que mande el cliente).
export async function rolesEnMiAlcance(env, session) {
    return alcanceDeRol(env, session?.rolId);
}

export async function handleOpcionesXRol(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const rolId = url.searchParams.get('rol_id');
        if (!rolId) return err('El rol es requerido');
        const alcanceGet = await rolesEnMiAlcance(env, session);
        if (!alcanceGet.includes(Number(rolId))) return err('Rol no encontrado', 404);
        const rows = await new ConsultaSQL(env.DB, 'seguridad_menu_x_rol oxr')
            .columnas('oxr.id', 'oxr.rol_id', 'oxr.opcion_id', 'r.nombre AS rol_nombre',
                      'o.nombre AS opcion_nombre', 'o.padre_id')
            .unir('INNER', 'seguridad_rol r', 'r.id = oxr.rol_id')
            .unir('INNER', 'seguridad_menu o', 'o.id = oxr.opcion_id')
            .condicion('oxr.rol_id = ?', Number(rolId))
            .ordenarPor('r.nombre, o.orden')
            .obtenerTodos();
        return ok({ asignaciones: rows });
    }

    if (request.method === 'POST') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_OPCIONES_MENU)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { rol_id, opcion_id } = body;
        if (!rol_id || !opcion_id) return err('El rol y la opción son obligatorios');
        if (Number(rol_id) === session.rolId) return err('No puedes editar las opciones de tu propio rol', 403);
        // El rol de destino debe estar dentro de mi propia rama.
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(rol_id))) return err('Rol no encontrado', 404);
        // Mismo techo que en acciones: nunca más opciones de menú que las que
        // tenga habilitadas el rol padre en este momento.
        const rol = await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('padre_id').condicion('id = ?', Number(rol_id)).obtenerUno();
        if (!rol) return err('Rol no encontrado', 404);
        if (rol.padre_id) {
            const tienePadre = await new ConsultaSQL(env.DB, 'seguridad_menu_x_rol')
                .columnas('id').condicion('rol_id = ?', rol.padre_id).condicion('opcion_id = ?', Number(opcion_id)).obtenerUno();
            if (!tienePadre) return err('El rol padre no tiene esa opción habilitada', 403);
        }
        try {
            const result = await insertar(env.DB, 'seguridad_menu_x_rol', {
                rol_id: Number(rol_id), opcion_id: Number(opcion_id),
                creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Asignación creada' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Esa opción ya está asignada a ese rol', 409);
            throw e;
        }
    }

    if (request.method === 'DELETE') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_OPCIONES_MENU)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { rol_id, opcion_id } = body;
        if (!rol_id || !opcion_id) return err('El rol y la opción son obligatorios');
        if (Number(rol_id) === session.rolId) return err('No puedes editar las opciones de tu propio rol', 403);
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(rol_id))) return err('Rol no encontrado', 404);
        // En cadena: igual que con las acciones, se quita de este rol y de
        // TODOS sus descendientes que la tengan, sin importar cuántos niveles.
        const subarbol = await alcanceDeRol(env, Number(rol_id));
        const placeholdersSub = subarbol.map(() => '?').join(',');
        await eliminarDonde(env.DB, 'seguridad_menu_x_rol', `opcion_id = ? AND rol_id IN (${placeholdersSub})`, [Number(opcion_id), ...subarbol]);
        return ok({ message: 'Asignación eliminada' });
    }

    return err('Method Not Allowed', 405);
}

// Asignación de proyectos a usuarios (quién puede ver/trabajar en cada proyecto).
export async function handleUsuariosXProyecto(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const usuarioId = url.searchParams.get('usuario_id');
        const consulta = new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto uxp')
            .columnas('uxp.id', 'uxp.usuario_id', 'uxp.proyecto_id', 'p.nombre AS proyecto_nombre')
            .unir('INNER', 'proyecto p', 'p.id = uxp.proyecto_id')
            .ordenarPor('p.nombre');
        if (usuarioId) consulta.condicion('uxp.usuario_id = ?', Number(usuarioId));
        const rows = await consulta.obtenerTodos();
        return ok({ asignaciones: rows });
    }

    if (request.method === 'POST') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_ASIGNAR_PROYECTOS)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { usuario_id, proyecto_id } = body;
        if (!usuario_id || !proyecto_id) return err('El usuario y el proyecto son obligatorios');
        try {
            const result = await insertar(env.DB, 'seguridad_usuario_x_proyecto', {
                usuario_id: Number(usuario_id), proyecto_id: Number(proyecto_id),
                creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Asignación creada' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ese proyecto ya está asignado a ese usuario', 409);
            throw e;
        }
    }

    if (request.method === 'DELETE') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_ASIGNAR_PROYECTOS)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { usuario_id, proyecto_id } = body;
        if (!usuario_id || !proyecto_id) return err('El usuario y el proyecto son obligatorios');
        await eliminarDonde(env.DB, 'seguridad_usuario_x_proyecto', 'usuario_id = ? AND proyecto_id = ?', [Number(usuario_id), Number(proyecto_id)]);
        return ok({ message: 'Asignación eliminada' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleUsuariosXProyectoMasivo(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.USUARIOS_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
    const body = await request.json().catch(() => ({}));
    const filas = Array.isArray(body.filas) ? body.filas : [];
    if (!filas.length) return err('No hay filas para cargar');

    const usuariosDB = await new ConsultaSQL(env.DB, 'seguridad_usuario').columnas('id', 'login', 'rol_id').obtenerTodos();
    const usuarioPorLogin = new Map(usuariosDB.map(u => [String(u.login ?? '').trim().toLowerCase(), u]));
    const rolesDB = await new ConsultaSQL(env.DB, 'seguridad_rol').columnas('id', 'requiere_proyecto').obtenerTodos();
    const rolPorId = new Map(rolesDB.map(r => [r.id, r]));
    const proyectosDB = await new ConsultaSQL(env.DB, 'proyecto').columnas('id', 'activo').obtenerTodos();
    const proyectoPorId = new Map(proyectosDB.map(p => [p.id, p]));
    const asignacionesDB = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto')
        .columnas('usuario_id', 'proyecto_id').obtenerTodos();
    const yaAsignados = new Set(asignacionesDB.map(a => `${a.usuario_id}|${a.proyecto_id}`));

    const statements = [];
    for (let i = 0; i < filas.length; i++) {
        const n = i + 2;
        const { login, proyecto_id } = filas[i] ?? {};
        if (esVacio(login)) return err(`Fila ${n}: el login es requerido`);
        const usuario = usuarioPorLogin.get(String(login).trim().toLowerCase());
        if (!usuario) return err(`Fila ${n}: el login "${login}" no existe`);
        const usuarioId = usuario.id;
        const rol = rolPorId.get(usuario.rol_id);
        if (!rol?.requiere_proyecto) return err(`Fila ${n}: el usuario "${login}" tiene un rol que no requiere proyecto`);
        if (!proyecto_id) return err(`Fila ${n}: el proyecto es requerido`);
        const proy = proyectoPorId.get(Number(proyecto_id));
        if (!proy) return err(`Fila ${n}: el proyecto ${proyecto_id} no existe`);
        if (!proy.activo) return err(`Fila ${n}: el proyecto ${proyecto_id} no está activo`);
        if (yaAsignados.has(`${usuarioId}|${Number(proyecto_id)}`)) return err(`Fila ${n}: el usuario "${login}" ya tiene asignado el proyecto ${proyecto_id}`);

        statements.push({
            sql: `INSERT OR IGNORE INTO seguridad_usuario_x_proyecto (usuario_id, proyecto_id, creado_en, creado_por) VALUES (?, ?, ${AHORA_CR}, ?)`,
            valores: [usuarioId, Number(proyecto_id), session.login ?? ''],
        });
    }

    await transaccion(env.DB, statements);
    return ok({ insertados: filas.length, message: `${filas.length} asignación(es) de proyecto creada(s) correctamente` }, 201);
}

export async function handleRolesXProyecto(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const rolId = url.searchParams.get('rol_id');
        if (rolId) {
            const alcance = await rolesEnMiAlcance(env, session);
            if (!alcance.includes(Number(rolId))) return err('Rol no encontrado', 404);
        }
        const consulta = new ConsultaSQL(env.DB, 'seguridad_rol_x_proyecto rxp')
            .columnas('rxp.id', 'rxp.rol_id', 'rxp.proyecto_id', 'p.nombre AS proyecto_nombre')
            .unir('INNER', 'proyecto p', 'p.id = rxp.proyecto_id')
            .ordenarPor('p.nombre');
        if (rolId) consulta.condicion('rxp.rol_id = ?', Number(rolId));
        const rows = await consulta.obtenerTodos();
        return ok({ asignaciones: rows });
    }

    if (request.method === 'POST') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { rol_id, proyecto_id } = body;
        if (!rol_id || !proyecto_id) return err('El rol y el proyecto son obligatorios');
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(rol_id))) return err('Rol no encontrado', 404);
        try {
            const result = await insertar(env.DB, 'seguridad_rol_x_proyecto', {
                rol_id: Number(rol_id), proyecto_id: Number(proyecto_id),
                creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Asignación creada' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ese proyecto ya está asignado a ese rol', 409);
            throw e;
        }
    }

    if (request.method === 'DELETE') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.ROLES_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { rol_id, proyecto_id } = body;
        if (!rol_id || !proyecto_id) return err('El rol y el proyecto son obligatorios');
        const alcance = await rolesEnMiAlcance(env, session);
        if (!alcance.includes(Number(rol_id))) return err('Rol no encontrado', 404);
        await eliminarDonde(env.DB, 'seguridad_rol_x_proyecto', 'rol_id = ? AND proyecto_id = ?', [Number(rol_id), Number(proyecto_id)]);
        return ok({ message: 'Asignación eliminada' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleMisOpciones(request, env, session) {
    if (request.method !== 'GET') return err('Method Not Allowed', 405);

    const n2Rows = await new ConsultaSQL(env.DB, 'seguridad_menu sm')
        .columnas('sm.id', 'sm.padre_id', 'sm.nombre', 'sm.icono', 'sm.ruta', 'sm.orden')
        .unir('INNER', 'seguridad_menu_x_rol smr', 'smr.opcion_id = sm.id AND smr.rol_id = ?', session.rolId)
        .condicion('sm.activo = 1 AND sm.padre_id IS NOT NULL')
        .ordenarPor('sm.orden, sm.nombre')
        .obtenerTodos();

    const padreIds = [...new Set(n2Rows.map(r => r.padre_id).filter(Boolean))];

    let n1 = [];
    if (padreIds.length > 0) {
        const placeholders = padreIds.map(() => '?').join(',');
        n1 = await new ConsultaSQL(env.DB, 'seguridad_menu')
            .columnas('id', 'NULL AS padre_id', 'nombre', 'icono', "'' AS ruta", 'orden')
            .condicion(`id IN (${placeholders})`, padreIds)
            .condicion('activo = 1')
            .ordenarPor('orden, nombre')
            .obtenerTodos();
    }

    return ok({ opciones: [...n1, ...n2Rows] });
}
