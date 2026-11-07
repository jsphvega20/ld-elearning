// handlers/contenido.js - Bloques, preguntas y casos (CRUD)
import { ok, err, validarTexto, validarEntero, validarOpciones, AHORA_CR } from './lib.js';
import { ConsultaSQL, insertar, actualizar, eliminar, transaccion, expresion } from './db/capaSql.js';

export async function handleBlocks(request, env, session) {
    if (request.method === 'GET') {
        let rows;
        try {
            rows = await new ConsultaSQL(env.DB, 'bloque b')
                .columnas('b.id', 'b.titulo', 'b.descripcion', 'b.orden', 'b.activo', 'b.proyecto_id',
                          'pr.nombre AS proyecto_nombre', 'b.creado_en', 'b.actualizado_en',
                          'b.creado_por AS creado_por_nombre', 'b.actualizado_por AS actualizado_por_nombre')
                .unir('LEFT', 'proyecto pr', 'pr.id = b.proyecto_id')
                .ordenarPor('b.orden, b.titulo')
                .obtenerTodos();
        } catch (_) {
            rows = await new ConsultaSQL(env.DB, 'bloque')
                .columnas('id', 'titulo', 'descripcion', 'orden', 'activo',
                          'NULL AS proyecto_id', 'NULL AS proyecto_nombre',
                          'creado_en', 'actualizado_en', 'NULL AS creado_por_nombre', 'NULL AS actualizado_por_nombre')
                .ordenarPor('orden, titulo')
                .obtenerTodos();
        }
        return ok({ bloques: rows });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { titulo, descripcion = '', orden = 0, proyecto_id, activo = 1 } = body;
        if (!titulo) return err('titulo es requerido');
        const errorValidacion = [
            validarTexto(titulo, 150, 'El titulo'),
            validarTexto(descripcion, 2000, 'La descripcion'),
            validarEntero(orden, 'El orden'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        let finalPId = null;
        if (proyecto_id != null && proyecto_id !== '') {
            const pCheck = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
            if (!pCheck) return err('Proyecto no encontrado');
            finalPId = Number(proyecto_id);
        }
        const result = await insertar(env.DB, 'bloque', {
            titulo, descripcion, orden, proyecto_id: finalPId, activo: activo ? 1 : 0,
            creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
        });
        return ok({ id: result.meta.last_row_id, message: 'Bloque creado' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleBlock(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { titulo, descripcion, orden, activo, proyecto_id } = body;
        const errorValidacion = [
            validarTexto(titulo, 150, 'El titulo'),
            validarTexto(descripcion, 2000, 'La descripcion'),
            validarEntero(orden, 'El orden'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const datos = {};
        if (titulo !== undefined) datos.titulo = titulo;
        if (descripcion !== undefined) datos.descripcion = descripcion;
        if (orden !== undefined) datos.orden = orden;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (proyecto_id !== undefined) {
            if (proyecto_id != null && proyecto_id !== '') {
                const pCheck = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
                if (!pCheck) return err('Proyecto no encontrado');
                datos.proyecto_id = Number(proyecto_id);
            } else {
                datos.proyecto_id = null;
            }
        }
        datos.actualizado_por = session.login ?? '';
        datos.actualizado_en = expresion(AHORA_CR);
        await actualizar(env.DB, 'bloque', id, datos);
        return ok({ message: 'Bloque actualizado' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Acceso denegado', 403);
        const preguntas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('COUNT(*) AS c').condicion('bloque_id = ?', id).obtenerUno();
        if (preguntas?.c > 0) return err('No se puede eliminar un bloque con preguntas', 409);
        await eliminar(env.DB, 'bloque', id);
        return ok({ message: 'Bloque eliminado' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleQuestions(request, env, session) {
    if (request.method === 'GET') {
        const url = new URL(request.url);
        const bloqueId = url.searchParams.get('bloque_id');
        const consulta = new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('id', 'bloque_id', 'texto', 'tipo', 'opciones', 'respuesta_correcta', 'explicacion', 'orden', 'activo')
            .ordenarPor('orden, id');
        if (bloqueId) consulta.condicion('bloque_id = ?', Number(bloqueId));
        const rows = await consulta.obtenerTodos();
        const preguntas = rows.map(r => ({ ...r, opciones: JSON.parse(r.opciones || '[]') }));
        return ok({ preguntas });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, texto, tipo = 'opcion_multiple', opciones = [], respuesta_correcta, explicacion = '', orden = 0 } = body;
        if (!bloque_id || !texto || respuesta_correcta === undefined)
            return err('bloque_id, texto y respuesta_correcta son requeridos');
        const errorValidacion = [
            validarTexto(texto, 2000, 'El texto'),
            validarTexto(explicacion, 2000, 'La explicacion'),
            validarOpciones(opciones, 20, 500, 'las opciones'),
            validarEntero(orden, 'El orden'),
            validarEntero(respuesta_correcta, 'respuesta_correcta'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const result = await insertar(env.DB, 'bloque_pregunta', {
            bloque_id, texto, tipo, opciones: JSON.stringify(opciones), respuesta_correcta: Number(respuesta_correcta),
            explicacion, orden, creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
        });
        return ok({ id: result.meta.last_row_id, message: 'Pregunta creada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleQuestion(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { texto, tipo, opciones, respuesta_correcta, explicacion, orden, activo } = body;
        const errorValidacion = [
            validarTexto(texto, 2000, 'El texto'),
            validarTexto(explicacion, 2000, 'La explicacion'),
            validarOpciones(opciones, 20, 500, 'las opciones'),
            validarEntero(orden, 'El orden'),
            validarEntero(respuesta_correcta, 'respuesta_correcta'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const datos = {};
        if (texto !== undefined) datos.texto = texto;
        if (tipo !== undefined) datos.tipo = tipo;
        if (opciones !== undefined) datos.opciones = JSON.stringify(opciones);
        if (respuesta_correcta !== undefined) datos.respuesta_correcta = Number(respuesta_correcta);
        if (explicacion !== undefined) datos.explicacion = explicacion;
        if (orden !== undefined) datos.orden = orden;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        datos.actualizado_en = expresion(AHORA_CR);
        datos.actualizado_por = session.login ?? '';
        await actualizar(env.DB, 'bloque_pregunta', id, datos);
        return ok({ message: 'Pregunta actualizada' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Acceso denegado', 403);
        await transaccion(env.DB, [
            { sql: 'DELETE FROM bloque_progreso WHERE pregunta_id = ?', valores: [id] },
            { sql: 'DELETE FROM bloque_pregunta WHERE id = ?', valores: [id] },
        ]);
        return ok({ message: 'Pregunta eliminada' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleCasos(request, env, session) {
    if (request.method === 'GET') {
        if (!session.userId) return err('No autorizado', 401);
        const url = new URL(request.url);
        const bloqueId = url.searchParams.get('bloque_id');
        const consulta = new ConsultaSQL(env.DB, 'bloque_caso c')
            .columnas('c.id', 'c.bloque_id', 'c.titulo', 'c.subtitulo', 'c.contexto', 'c.contenido',
                      'c.tiempo_min', 'c.pregunta_final', 'c.orden', 'c.activo', 'b.titulo AS bloque_titulo')
            .unir('LEFT', 'bloque b', 'b.id = c.bloque_id')
            .ordenarPor('c.orden, c.titulo');
        if (bloqueId) consulta.condicion('c.bloque_id = ?', Number(bloqueId));
        const rows = await consulta.obtenerTodos();
        return ok({ casos: rows });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Acceso denegado', 403);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, titulo, subtitulo = '', contexto = '', contenido = '', tiempo_min = 0, pregunta_final = '', orden = 0, activo = 1 } = body;
        if (!titulo) return err('titulo es requerido');
        const errorValidacion = [
            validarTexto(titulo, 150, 'El titulo'),
            validarTexto(subtitulo, 200, 'El subtitulo'),
            validarTexto(contexto, 2000, 'El contexto'),
            validarTexto(contenido, 20000, 'El contenido'),
            validarTexto(pregunta_final, 2000, 'La pregunta final'),
            validarEntero(orden, 'El orden'),
            validarEntero(tiempo_min, 'El tiempo estimado'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const login = session.login || '';
        const result = await insertar(env.DB, 'bloque_caso', {
            bloque_id: bloque_id ? Number(bloque_id) : null, titulo, subtitulo, contexto, contenido,
            tiempo_min, pregunta_final, orden, activo: activo ? 1 : 0,
            creado_en: expresion(AHORA_CR), creado_por: login,
            actualizado_por: login, actualizado_en: expresion(AHORA_CR),
        });
        return ok({ id: result.meta.last_row_id, message: 'Caso creado' }, 201);
    }

    return err('Method Not Allowed', 405);
}

export async function handleCaso(request, env, session, id) {
    if (!session.userId) return err('Acceso denegado', 403);

    if (request.method === 'PUT') {
        const body = await request.json().catch(() => ({}));
        const { bloque_id, titulo, subtitulo, contexto, contenido, tiempo_min, pregunta_final, orden, activo } = body;
        const errorValidacion = [
            validarTexto(titulo, 150, 'El titulo'),
            validarTexto(subtitulo, 200, 'El subtitulo'),
            validarTexto(contexto, 2000, 'El contexto'),
            validarTexto(contenido, 20000, 'El contenido'),
            validarTexto(pregunta_final, 2000, 'La pregunta final'),
            validarEntero(orden, 'El orden'),
            validarEntero(tiempo_min, 'El tiempo estimado'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const datos = {};
        if (bloque_id !== undefined) datos.bloque_id = bloque_id ? Number(bloque_id) : null;
        if (titulo !== undefined) datos.titulo = titulo;
        if (subtitulo !== undefined) datos.subtitulo = subtitulo;
        if (contexto !== undefined) datos.contexto = contexto;
        if (contenido !== undefined) datos.contenido = contenido;
        if (tiempo_min !== undefined) datos.tiempo_min = Number(tiempo_min);
        if (pregunta_final !== undefined) datos.pregunta_final = pregunta_final;
        if (orden !== undefined) datos.orden = orden;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (!Object.keys(datos).length) return err('Nada que actualizar');
        datos.actualizado_por = session.login || '';
        datos.actualizado_en = expresion(AHORA_CR);
        await actualizar(env.DB, 'bloque_caso', id, datos);
        return ok({ message: 'Caso actualizado' });
    }

    if (request.method === 'DELETE') {
        await eliminar(env.DB, 'bloque_caso', id);
        return ok({ message: 'Caso eliminado' });
    }

    return err('Method Not Allowed', 405);
}
