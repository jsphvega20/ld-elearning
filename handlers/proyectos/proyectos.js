// handlers/proyectos.js - Proyectos (CRUD)
import { ok, err, validarTexto, esVacio, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, eliminar, expresion, ErrorSQL } from '../db/sql.js';
import { tieneAccion, ACCION_ID } from '../seguridad/seguridad.js';

export async function handleProjects(request, env, session) {
    if (request.method === 'GET') {
        const rows = await new ConsultaSQL(env.DB, 'proyecto p')
            .columnas('p.id', 'p.nombre', 'p.descripcion', 'p.activo', 'p.creado_en', 'p.creado_por',
                      'p.actualizado_en', 'p.actualizado_por', 'COUNT(DISTINCT u.id) AS participantes')
            .unir('LEFT', 'seguridad_usuario_x_proyecto uxp', 'uxp.proyecto_id = p.id')
            .unir('LEFT', 'seguridad_usuario u', 'u.id = uxp.usuario_id AND u.activo = 1')
            .unir('LEFT', 'seguridad_rol r', 'r.id = u.rol_id')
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
        const usuarios = await new ConsultaSQL(env.DB, 'seguridad_usuario_x_proyecto')
            .columnas('COUNT(*) AS c').condicion('proyecto_id = ?', id).obtenerUno();
        if (usuarios?.c > 0) return err('No se puede eliminar un proyecto con usuarios asignados', 409);
        const bloques = await new ConsultaSQL(env.DB, 'bloque')
            .columnas('COUNT(*) AS c').condicion('proyecto_id = ?', id).obtenerUno();
        if (bloques?.c > 0) return err('No se puede eliminar un proyecto con bloques asignados', 409);
        await eliminar(env.DB, 'proyecto', id);
        return ok({ message: 'Proyecto eliminado' });
    }

    return err('Method Not Allowed', 405);
}
