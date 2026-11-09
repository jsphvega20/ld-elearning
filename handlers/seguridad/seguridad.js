// handlers/seguridad.js - Opciones de menú y permisos por rol
import { ok, err, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, eliminarDonde, transaccion, expresion, ErrorSQL } from '../db/sql.js';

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

export async function handleOpcionesXRol(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const rolId = url.searchParams.get('rol_id');
        const consulta = new ConsultaSQL(env.DB, 'seguridad_menu_x_rol oxr')
            .columnas('oxr.id', 'oxr.rol_id', 'oxr.opcion_id', 'r.nombre AS rol_nombre',
                      'o.nombre AS opcion_nombre', 'o.padre_id')
            .unir('INNER', 'seguridad_rol r', 'r.id = oxr.rol_id')
            .unir('INNER', 'seguridad_menu o', 'o.id = oxr.opcion_id')
            .ordenarPor('r.nombre, o.orden');
        if (rolId) consulta.condicion('oxr.rol_id = ?', Number(rolId));
        const rows = await consulta.obtenerTodos();
        return ok({ asignaciones: rows });
    }

    if (request.method === 'POST') {
        const body = await request.json().catch(() => ({}));
        const { rol_id, opcion_id } = body;
        if (!rol_id || !opcion_id) return err('El rol y la opción son obligatorios');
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
        const body = await request.json().catch(() => ({}));
        const { rol_id, opcion_id } = body;
        if (!rol_id || !opcion_id) return err('El rol y la opción son obligatorios');
        await eliminarDonde(env.DB, 'seguridad_menu_x_rol', 'rol_id = ? AND opcion_id = ?', [Number(rol_id), Number(opcion_id)]);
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
