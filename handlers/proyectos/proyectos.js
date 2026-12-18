// handlers/proyectos.js - Proyectos (CRUD)
import { ok, err, validarTexto, esVacio, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, eliminar, eliminarDonde, expresion, ErrorSQL } from '../db/sql.js';
import { tieneAccion, ACCION_ID } from '../seguridad/seguridad.js';

export async function handleProjects(request, env, session) {
    if (request.method === 'GET') {
        const rows = await new ConsultaSQL(env.DB, 'proyecto p')
            .columnas('p.id', 'p.nombre', 'p.descripcion', 'p.activo', 'p.creado_en', 'p.creado_por',
                      'p.actualizado_en', 'p.actualizado_por', 'COUNT(DISTINCT u.id) AS participantes')
            .unir('LEFT', 'seguridad_rol_x_proyecto rxp', 'rxp.proyecto_id = p.id')
            .unir('LEFT', 'seguridad_usuario u', 'u.rol_id = rxp.rol_id AND u.activo = 1')
            .agruparPor('p.id')
            .ordenarPor('p.nombre')
            .obtenerTodos();
        return ok({ proyectos: rows });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PROYECTOS_CREAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, descripcion = '', activo = 1 } = body;
        if (esVacio(nombre)) return err('El nombre es requerido');
        const errorValidacion = [
            validarTexto(nombre, 50, 'El nombre'),
            validarTexto(descripcion, 200, 'La descripción'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        try {
            const result = await insertar(env.DB, 'proyecto', {
                nombre, descripcion, activo: activo ? 1 : 0,
                creado_en: expresion(AHORA_CR), actualizado_en: expresion(AHORA_CR),
                creado_por: session.login ?? '', actualizado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Proyecto creado' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un proyecto con ese nombre', 409);
            throw e;
        }
    }

    return err('Method Not Allowed', 405);
}

export async function handleProject(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PROYECTOS_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { nombre, descripcion, activo } = body;
        if (nombre !== undefined && esVacio(nombre)) return err('El nombre es requerido');
        const errorValidacion = [
            validarTexto(nombre, 50, 'El nombre'),
            validarTexto(descripcion, 200, 'La descripción'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const existente = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', id).obtenerUno();
        if (!existente) return err('Proyecto no encontrado', 404);
        const datos = {};
        if (nombre !== undefined) datos.nombre = nombre;
        if (descripcion !== undefined) datos.descripcion = descripcion;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (!Object.keys(datos).length) return err('Nada que actualizar');
        datos.actualizado_en = expresion(AHORA_CR);
        datos.actualizado_por = session.login ?? '';
        try {
            await actualizar(env.DB, 'proyecto', id, datos);
            return ok({ message: 'Proyecto actualizado' });
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un proyecto con ese nombre', 409);
            throw e;
        }
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PROYECTOS_ELIMINAR)) return err('No tienes permisos para realizar esta acción', 403);
        const existente = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', id).obtenerUno();
        if (!existente) return err('Proyecto no encontrado', 404);
        const roles = await new ConsultaSQL(env.DB, 'seguridad_rol_x_proyecto')
            .columnas('COUNT(*) AS c').condicion('proyecto_id = ?', id).obtenerUno();
        if (roles?.c > 0) return err('No se puede eliminar un proyecto con roles asignados', 409);
        const bloques = await new ConsultaSQL(env.DB, 'bloque')
            .columnas('COUNT(*) AS c').condicion('proyecto_id = ?', id).obtenerUno();
        if (bloques?.c > 0) return err('No se puede eliminar un proyecto con bloques asignados', 409);
        // Sin bloques, los grupos del proyecto (si los hay) están vacíos: se
        // pueden borrar en cascada junto con el proyecto sin perder nada.
        await eliminarDonde(env.DB, 'grupo', 'proyecto_id = ?', [id]);
        await eliminar(env.DB, 'proyecto', id);
        return ok({ message: 'Proyecto eliminado' });
    }

    return err('Method Not Allowed', 405);
}

// Grupos de un proyecto (pestaña "Grupo" en Gestión de Proyectos): sirven
// para clasificar los bloques de ese proyecto. Solo insertar/eliminar, sin
// edición de nombre; mismo patrón de permisos que handleRolesXProyecto:
// POST/DELETE comparten el permiso de edición del proyecto.
export async function handleGrupos(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const proyectoId = url.searchParams.get('proyecto_id');
        if (!proyectoId) return ok({ grupos: [] });
        const rows = await new ConsultaSQL(env.DB, 'grupo g')
            .columnas('g.id', 'g.proyecto_id', 'g.nombre', '(SELECT COUNT(*) FROM bloque b WHERE b.grupo_id = g.id) AS bloques_count')
            .condicion('g.proyecto_id = ?', Number(proyectoId))
            .ordenarPor('g.nombre')
            .obtenerTodos();
        return ok({ grupos: rows });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PROYECTOS_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { proyecto_id, nombre } = body;
        if (!proyecto_id || esVacio(nombre)) return err('El proyecto y el nombre son obligatorios');
        const errorValidacion = validarTexto(nombre, 100, 'El nombre');
        if (errorValidacion) return err(errorValidacion);
        const proyectoExiste = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
        if (!proyectoExiste) return err('Proyecto no encontrado', 404);
        try {
            const result = await insertar(env.DB, 'grupo', {
                proyecto_id: Number(proyecto_id), nombre,
                creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
                actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
            });
            return ok({ id: result.meta.last_row_id, message: 'Grupo creado' }, 201);
        } catch (e) {
            if (e instanceof ErrorSQL && e.tipo === 'UNIQUE') return err('Ya existe un grupo con ese nombre en este proyecto', 409);
            throw e;
        }
    }

    return err('Method Not Allowed', 405);
}

export async function handleGrupo(request, env, session, id) {
    if (request.method === 'DELETE') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PROYECTOS_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const existente = await new ConsultaSQL(env.DB, 'grupo').columnas('id').condicion('id = ?', id).obtenerUno();
        if (!existente) return err('Grupo no encontrado', 404);
        const bloques = await new ConsultaSQL(env.DB, 'bloque')
            .columnas('COUNT(*) AS c').condicion('grupo_id = ?', id).obtenerUno();
        if (bloques?.c > 0) return err('No se puede eliminar un grupo con bloques asignados', 409);
        await eliminar(env.DB, 'grupo', id);
        return ok({ message: 'Grupo eliminado' });
    }

    return err('Method Not Allowed', 405);
}
