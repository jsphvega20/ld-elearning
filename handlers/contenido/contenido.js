// handlers/contenido.js - Bloques, preguntas y casos (CRUD)
import { ok, err, validarTexto, validarEntero, validarOpciones, validarRespuestaEnRango, validarEnum, TIPOS_PREGUNTA, esVacio, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, eliminar, transaccion, expresion, armarInsert } from '../db/sql.js';
import { tieneAccion, ACCION_ID, proyectosDeSesion } from '../seguridad/seguridad.js';

function validarOrdenNoNegativo(valor, nombreCampo) {
    if (valor === undefined || valor === null || valor === '') return null;
    return Number(valor) < 0 ? `${nombreCampo} no puede ser negativo` : null;
}

// A diferencia de Orden, Tiempo no admite 0: un caso siempre debe tener al
// menos 1 minuto asignado.
function validarTiempoMinimo(valor, nombreCampo) {
    if (valor === undefined || valor === null || valor === '') return null;
    return Number(valor) < 1 ? `${nombreCampo} debe ser al menos 1 minuto` : null;
}

// Solo aplica al tipo 'estrella': cuantos niveles tiene la escala (1 a N).
function validarEscalaMax(valor, nombreCampo) {
    if (valor === undefined || valor === null || valor === '') return null;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < 3 || n > 10) return `${nombreCampo} debe ser un número entero entre 3 y 10`;
    return null;
}

// El grupo (si viene) debe existir y pertenecer al mismo proyecto del
// bloque; devuelve el id numérico final o null si no se indicó ninguno.
async function resolverGrupoId(env, grupo_id, proyectoId) {
    if (grupo_id == null || grupo_id === '') return { grupoId: null };
    const gCheck = await new ConsultaSQL(env.DB, 'grupo').columnas('id', 'proyecto_id').condicion('id = ?', Number(grupo_id)).obtenerUno();
    if (!gCheck) return { error: 'Grupo no encontrado' };
    if (proyectoId == null || gCheck.proyecto_id !== proyectoId) return { error: 'El grupo no pertenece al proyecto seleccionado' };
    return { grupoId: Number(grupo_id) };
}

export async function handleBlocks(request, env, session) {
    if (request.method === 'GET') {
        const misProyectos = await proyectosDeSesion(env, session);
        if (misProyectos !== null && !misProyectos.length) return ok({ bloques: [] });

        let rows;
        try {
            const consulta = new ConsultaSQL(env.DB, 'bloque b')
                .columnas('b.id', 'b.titulo', 'b.grupo_id', 'g.nombre AS grupo_nombre', 'b.orden', 'b.activo', 'b.habilitado', 'b.proyecto_id',
                          'pr.nombre AS proyecto_nombre', 'b.creado_en', 'b.actualizado_en',
                          'b.creado_por AS creado_por_nombre', 'b.actualizado_por AS actualizado_por_nombre')
                .unir('LEFT', 'proyecto pr', 'pr.id = b.proyecto_id')
                .unir('LEFT', 'grupo g', 'g.id = b.grupo_id')
                .ordenarPor('b.orden, b.titulo');
            if (misProyectos !== null) {
                const placeholders = misProyectos.map(() => '?').join(',');
                consulta.condicion(`b.proyecto_id IN (${placeholders})`, misProyectos);
            }
            rows = await consulta.obtenerTodos();
        } catch (_) {
            rows = await new ConsultaSQL(env.DB, 'bloque')
                .columnas('id', 'titulo', 'NULL AS grupo_id', 'NULL AS grupo_nombre', 'orden', 'activo', 'habilitado',
                          'NULL AS proyecto_id', 'NULL AS proyecto_nombre',
                          'creado_en', 'actualizado_en', 'NULL AS creado_por_nombre', 'NULL AS actualizado_por_nombre')
                .ordenarPor('orden, titulo')
                .obtenerTodos();
        }
        return ok({ bloques: rows });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.BLOQUES_CREAR, ACCION_ID.BLOQUES_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { titulo, grupo_id = null, orden = 0, proyecto_id, activo = 1 } = body;
        if (esVacio(titulo)) return err('El título es requerido');
        const errorValidacion = [
            validarTexto(titulo, 100, 'El título'),
            validarEntero(orden, 'El orden'),
            validarOrdenNoNegativo(orden, 'El orden'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        let finalPId = null;
        if (proyecto_id != null && proyecto_id !== '') {
            const pCheck = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
            if (!pCheck) return err('Proyecto no encontrado');
            finalPId = Number(proyecto_id);
        }
        // Un coordinador restringido a ciertos proyectos no puede crear
        // contenido en uno fuera de su alcance, aunque tenga el permiso
        // general de crear bloques.
        const misProyectosCrear = await proyectosDeSesion(env, session);
        if (misProyectosCrear !== null && (finalPId === null || !misProyectosCrear.includes(finalPId))) return err('Proyecto no encontrado');
        const { grupoId: finalGId, error: errorGrupo } = await resolverGrupoId(env, grupo_id, finalPId);
        if (errorGrupo) return err(errorGrupo);
        const result = await insertar(env.DB, 'bloque', {
            titulo, grupo_id: finalGId, orden, proyecto_id: finalPId, activo: activo ? 1 : 0,
            creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
        });
        return ok({ id: result.meta.last_row_id, message: 'Bloque creado' }, 201);
    }

    return err('Method Not Allowed', 405);
}

// Carga masiva: todo o nada, un solo batch atomico de D1.
export async function handleBlocksMasivo(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.BLOQUES_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
    const body = await request.json().catch(() => ({}));
    const filas = Array.isArray(body.filas) ? body.filas : [];
    if (!filas.length) return err('No hay filas para cargar');
    const misProyectosCarga = await proyectosDeSesion(env, session);

    const statements = [];
    for (let i = 0; i < filas.length; i++) {
        const n = i + 2;
        const { titulo, grupo = '', orden = 0, proyecto_id, activo = 1 } = filas[i] ?? {};
        if (esVacio(titulo)) return err(`Fila ${n}: el título es requerido`);
        const errorValidacion = [
            validarTexto(titulo, 100, 'el título'),
            validarEntero(orden, 'el orden'),
            validarOrdenNoNegativo(orden, 'el orden'),
        ].find(Boolean);
        if (errorValidacion) return err(`Fila ${n}: ${errorValidacion}`);
        let finalPId = null;
        if (proyecto_id != null && proyecto_id !== '') {
            const pCheck = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
            if (!pCheck) return err(`Fila ${n}: proyecto no encontrado`);
            finalPId = Number(proyecto_id);
        }
        if (misProyectosCarga !== null && (finalPId === null || !misProyectosCarga.includes(finalPId))) return err(`Fila ${n}: proyecto no encontrado`);
        let finalGId = null;
        const grupoStr = String(grupo ?? '').trim();
        if (grupoStr) {
            if (finalPId == null) return err(`Fila ${n}: no se puede asignar un grupo sin proyecto`);
            if (!/^\d+$/.test(grupoStr)) return err(`Fila ${n}: el grupo debe ser un ID numérico`);
            const { grupoId, error: errorGrupo } = await resolverGrupoId(env, grupoStr, finalPId);
            if (errorGrupo) return err(`Fila ${n}: ${errorGrupo}`);
            finalGId = grupoId;
        }
        statements.push(armarInsert('bloque', {
            titulo, grupo_id: finalGId, orden, proyecto_id: finalPId, activo: activo ? 1 : 0,
            creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
        }));
    }
    await transaccion(env.DB, statements);
    return ok({ insertados: filas.length, message: `${filas.length} bloque(s) creado(s) correctamente` }, 201);
}

export async function handleBlock(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.BLOQUES_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        // El bloque a editar debe pertenecer al alcance de proyecto de la
        // sesión (ver nota en handleBlockHabilitar): sin esto, un coordinador
        // restringido a un proyecto podía editar o borrar el bloque de otro
        // proyecto con solo cambiar el id en la URL/API.
        const bloqueActual = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', id).obtenerUno();
        if (!bloqueActual) return err('Bloque no encontrado', 404);
        const misProyectosEdit = await proyectosDeSesion(env, session);
        if (misProyectosEdit !== null && !misProyectosEdit.includes(bloqueActual.proyecto_id)) return err('Bloque no encontrado', 404);
        const body = await request.json().catch(() => ({}));
        const { titulo, grupo_id, orden, activo, proyecto_id } = body;
        if (titulo !== undefined && esVacio(titulo)) return err('El título es requerido');
        const errorValidacion = [
            validarTexto(titulo, 100, 'El título'),
            validarEntero(orden, 'El orden'),
            validarOrdenNoNegativo(orden, 'El orden'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const datos = {};
        if (titulo !== undefined) datos.titulo = titulo;
        if (orden !== undefined) datos.orden = orden;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        let finalPId;
        if (proyecto_id !== undefined) {
            if (proyecto_id != null && proyecto_id !== '') {
                const pCheck = await new ConsultaSQL(env.DB, 'proyecto').columnas('id').condicion('id = ?', Number(proyecto_id)).obtenerUno();
                if (!pCheck) return err('Proyecto no encontrado');
                // Tampoco puede mover el bloque a un proyecto fuera de su alcance.
                if (misProyectosEdit !== null && !misProyectosEdit.includes(Number(proyecto_id))) return err('Proyecto no encontrado');
                finalPId = Number(proyecto_id);
            } else {
                finalPId = null;
            }
            datos.proyecto_id = finalPId;
        }
        if (grupo_id !== undefined) {
            if (finalPId === undefined) finalPId = bloqueActual.proyecto_id;
            const { grupoId: finalGId, error: errorGrupo } = await resolverGrupoId(env, grupo_id, finalPId);
            if (errorGrupo) return err(errorGrupo);
            datos.grupo_id = finalGId;
        }
        datos.actualizado_por = session.login ?? '';
        datos.actualizado_en = expresion(AHORA_CR);
        await actualizar(env.DB, 'bloque', id, datos);
        return ok({ message: 'Bloque actualizado' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.BLOQUES_ELIMINAR)) return err('No tienes permisos para realizar esta acción', 403);
        const bloqueABorrar = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', id).obtenerUno();
        if (!bloqueABorrar) return err('Bloque no encontrado', 404);
        const misProyectosDel = await proyectosDeSesion(env, session);
        if (misProyectosDel !== null && !misProyectosDel.includes(bloqueABorrar.proyecto_id)) return err('Bloque no encontrado', 404);
        const preguntas = await new ConsultaSQL(env.DB, 'bloque_pregunta')
            .columnas('COUNT(*) AS c').condicion('bloque_id = ?', id).obtenerUno();
        if (preguntas?.c > 0) return err('No se puede eliminar un bloque con preguntas', 409);
        const casos = await new ConsultaSQL(env.DB, 'bloque_caso')
            .columnas('COUNT(*) AS c').condicion('bloque_id = ?', id).obtenerUno();
        if (casos?.c > 0) return err('No se puede eliminar un bloque con casos', 409);
        await eliminar(env.DB, 'bloque', id);
        return ok({ message: 'Bloque eliminado' });
    }

    return err('Method Not Allowed', 405);
}

// Endpoint dedicado para "Control de Bloques": solo cambia habilitado, sin
// pedir la accion CAT_BLQ_EDIT (esa es de Gestion de Bloques, una pantalla
// distinta). El acceso ya queda protegido con que el menu de Control de
// Bloques este asignado al rol (seguridad a nivel de menu, pedida tal cual).
export async function handleBlockHabilitar(request, env, session, id) {
    if (request.method !== 'PUT') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    const body = await request.json().catch(() => ({}));
    if (body.habilitado === undefined) return err('habilitado es requerido');
    const bloque = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', id).obtenerUno();
    if (!bloque) return err('Bloque no encontrado', 404);
    const misProyectos = await proyectosDeSesion(env, session);
    if (misProyectos !== null && !misProyectos.includes(bloque.proyecto_id)) return err('Bloque no encontrado', 404);
    await actualizar(env.DB, 'bloque', id, {
        habilitado: body.habilitado ? 1 : 0,
        actualizado_por: session.login ?? '',
        actualizado_en: expresion(AHORA_CR),
    });
    return ok({ message: 'Bloque actualizado' });
}

export async function handleQuestions(request, env, session) {
    if (request.method === 'GET') {
        const misProyectos = await proyectosDeSesion(env, session);
        if (misProyectos !== null && !misProyectos.length) return ok({ preguntas: [] });

        const url = new URL(request.url);
        const bloqueId = url.searchParams.get('bloque_id');
        const consulta = new ConsultaSQL(env.DB, 'bloque_pregunta bp')
            .columnas('bp.id', 'bp.bloque_id', 'bp.pregunta', 'bp.tipo', 'bp.opciones', 'bp.respuesta', 'bp.detalle', 'bp.escala_max', 'bp.orden', 'bp.activo')
            .unir('LEFT', 'bloque b', 'b.id = bp.bloque_id')
            .ordenarPor('bp.orden, b.titulo, bp.pregunta');
        if (bloqueId) consulta.condicion('bp.bloque_id = ?', Number(bloqueId));
        if (misProyectos !== null) {
            const placeholders = misProyectos.map(() => '?').join(',');
            consulta.condicion(`bp.bloque_id IN (SELECT id FROM bloque WHERE proyecto_id IN (${placeholders}))`, misProyectos);
        }
        const rows = await consulta.obtenerTodos();
        const preguntas = rows.map(r => ({ ...r, opciones: JSON.parse(r.opciones || '[]') }));
        return ok({ preguntas });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PREGUNTAS_CREAR, ACCION_ID.PREGUNTAS_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, pregunta, tipo = 'opcion_multiple', opciones = [], respuesta, detalle = '', escala_max = 5, orden = 0, activo = 1 } = body;
        if (!bloque_id || esVacio(pregunta) || respuesta === undefined)
            return err('El bloque, la pregunta y la respuesta son obligatorios');
        const errorValidacion = [
            validarTexto(pregunta, 250, 'La pregunta'),
            validarTexto(detalle, 500, 'El detalle'),
            validarEnum(tipo, TIPOS_PREGUNTA, 'El tipo'),
            validarOpciones(opciones, 20, 150, 'Las opciones', 2),
            validarEntero(orden, 'El orden'),
            validarEntero(respuesta, 'La respuesta'),
            validarRespuestaEnRango(respuesta, opciones, tipo, 'La respuesta'),
            validarEscalaMax(escala_max, 'La escala'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const bloqueDestinoPreg = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', Number(bloque_id)).obtenerUno();
        if (!bloqueDestinoPreg) return err('El bloque no existe');
        const misProyectosCrearPreg = await proyectosDeSesion(env, session);
        if (misProyectosCrearPreg !== null && !misProyectosCrearPreg.includes(bloqueDestinoPreg.proyecto_id)) return err('El bloque no existe');
        const result = await insertar(env.DB, 'bloque_pregunta', {
            bloque_id, pregunta, tipo, opciones: JSON.stringify(opciones), respuesta: Number(respuesta),
            detalle, escala_max: Number(escala_max), orden, activo: activo ? 1 : 0, creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
        });
        return ok({ id: result.meta.last_row_id, message: 'Pregunta creada' }, 201);
    }

    return err('Method Not Allowed', 405);
}

// Carga masiva: todo o nada, un solo batch atomico de D1.
export async function handleQuestionsMasivo(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.PREGUNTAS_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
    const body = await request.json().catch(() => ({}));
    const filas = Array.isArray(body.filas) ? body.filas : [];
    if (!filas.length) return err('No hay filas para cargar');
    const misProyectosCargaPreg = await proyectosDeSesion(env, session);

    const statements = [];
    for (let i = 0; i < filas.length; i++) {
        const n = i + 2;
        const { bloque_id, pregunta, tipo = 'opcion_multiple', opciones = [], respuesta, detalle = '', escala_max = 5, orden = 0, activo = 1 } = filas[i] ?? {};
        if (!bloque_id || esVacio(pregunta) || respuesta === undefined)
            return err(`Fila ${n}: el bloque, la pregunta y la respuesta son obligatorios`);
        const errorValidacion = [
            validarTexto(pregunta, 250, 'la pregunta'),
            validarTexto(detalle, 500, 'el detalle'),
            validarEnum(tipo, TIPOS_PREGUNTA, 'el tipo'),
            validarOpciones(opciones, 20, 150, 'las opciones', 2),
            validarEntero(orden, 'el orden'),
            validarEntero(respuesta, 'la respuesta'),
            validarRespuestaEnRango(respuesta, opciones, tipo, 'la respuesta'),
            validarEscalaMax(escala_max, 'la escala'),
        ].find(Boolean);
        if (errorValidacion) return err(`Fila ${n}: ${errorValidacion}`);
        const bloqueExiste = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', Number(bloque_id)).obtenerUno();
        if (!bloqueExiste) return err(`Fila ${n}: el bloque no existe`);
        if (misProyectosCargaPreg !== null && !misProyectosCargaPreg.includes(bloqueExiste.proyecto_id)) return err(`Fila ${n}: el bloque no existe`);
        statements.push(armarInsert('bloque_pregunta', {
            bloque_id: Number(bloque_id), pregunta, tipo, opciones: JSON.stringify(opciones), respuesta: Number(respuesta),
            detalle, escala_max: Number(escala_max), orden, activo: activo ? 1 : 0, creado_en: expresion(AHORA_CR), creado_por: session.login ?? '',
            actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
        }));
    }
    await transaccion(env.DB, statements);
    return ok({ insertados: filas.length, message: `${filas.length} pregunta(s) creada(s) correctamente` }, 201);
}

export async function handleQuestion(request, env, session, id) {
    if (request.method === 'PUT') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PREGUNTAS_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        // La pregunta a editar (y, si se reasigna, el bloque destino) deben
        // pertenecer al alcance de proyecto de la sesión. Mismo IDOR que en
        // handleBlock: sin esto, se podía editar la pregunta de un bloque de
        // otro proyecto con solo cambiar el id en la URL/API.
        const preguntaActual = await new ConsultaSQL(env.DB, 'bloque_pregunta bp')
            .columnas('bp.id', 'b.proyecto_id')
            .unir('LEFT', 'bloque b', 'b.id = bp.bloque_id')
            .condicion('bp.id = ?', id).obtenerUno();
        if (!preguntaActual) return err('Pregunta no encontrada', 404);
        const misProyectosPreg = await proyectosDeSesion(env, session);
        if (misProyectosPreg !== null && !misProyectosPreg.includes(preguntaActual.proyecto_id)) return err('Pregunta no encontrada', 404);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, pregunta, tipo, opciones, respuesta, detalle, escala_max, orden, activo } = body;
        if (bloque_id !== undefined && !bloque_id) return err('El bloque es requerido');
        if (bloque_id) {
            const bloqueDestino = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', Number(bloque_id)).obtenerUno();
            if (!bloqueDestino) return err('El bloque no existe');
            if (misProyectosPreg !== null && !misProyectosPreg.includes(bloqueDestino.proyecto_id)) return err('El bloque no existe');
        }
        if (pregunta !== undefined && esVacio(pregunta)) return err('La pregunta es requerida');
        if (respuesta !== undefined && (respuesta === null || respuesta === '')) return err('La respuesta es requerida');
        const errorValidacion = [
            validarTexto(pregunta, 250, 'La pregunta'),
            validarTexto(detalle, 500, 'El detalle'),
            validarEnum(tipo, TIPOS_PREGUNTA, 'El tipo'),
            validarOpciones(opciones, 20, 150, 'Las opciones', 2),
            validarEntero(orden, 'El orden'),
            validarEntero(respuesta, 'La respuesta'),
            validarRespuestaEnRango(respuesta, opciones, tipo, 'La respuesta'),
            validarEscalaMax(escala_max, 'La escala'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const datos = {};
        if (bloque_id !== undefined) datos.bloque_id = Number(bloque_id);
        if (pregunta !== undefined) datos.pregunta = pregunta;
        if (tipo !== undefined) datos.tipo = tipo;
        if (opciones !== undefined) datos.opciones = JSON.stringify(opciones);
        if (respuesta !== undefined) datos.respuesta = Number(respuesta);
        if (detalle !== undefined) datos.detalle = detalle;
        if (escala_max !== undefined) datos.escala_max = Number(escala_max);
        if (orden !== undefined) datos.orden = orden;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        datos.actualizado_en = expresion(AHORA_CR);
        datos.actualizado_por = session.login ?? '';
        await actualizar(env.DB, 'bloque_pregunta', id, datos);
        return ok({ message: 'Pregunta actualizada' });
    }

    if (request.method === 'DELETE') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PREGUNTAS_ELIMINAR)) return err('No tienes permisos para realizar esta acción', 403);
        const preguntaABorrar = await new ConsultaSQL(env.DB, 'bloque_pregunta bp')
            .columnas('bp.id', 'b.proyecto_id')
            .unir('LEFT', 'bloque b', 'b.id = bp.bloque_id')
            .condicion('bp.id = ?', id).obtenerUno();
        if (!preguntaABorrar) return err('Pregunta no encontrada', 404);
        const misProyectosDelPreg = await proyectosDeSesion(env, session);
        if (misProyectosDelPreg !== null && !misProyectosDelPreg.includes(preguntaABorrar.proyecto_id)) return err('Pregunta no encontrada', 404);
        await transaccion(env.DB, [
            { sql: 'DELETE FROM bloque_pregunta_respuesta WHERE pregunta_id = ?', valores: [id] },
            { sql: 'DELETE FROM bloque_pregunta WHERE id = ?', valores: [id] },
        ]);
        return ok({ message: 'Pregunta eliminada' });
    }

    return err('Method Not Allowed', 405);
}

export async function handleCasos(request, env, session) {
    if (request.method === 'GET') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        const misProyectos = await proyectosDeSesion(env, session);
        if (misProyectos !== null && !misProyectos.length) return ok({ casos: [] });

        const url = new URL(request.url);
        const bloqueId = url.searchParams.get('bloque_id');
        const consulta = new ConsultaSQL(env.DB, 'bloque_caso c')
            .columnas('c.id', 'c.bloque_id', 'c.titulo', 'c.subtitulo', 'c.contexto', 'c.detalle',
                      'c.tiempo', 'c.reflexion', 'c.orden', 'c.activo', 'b.titulo AS bloque_titulo')
            .unir('LEFT', 'bloque b', 'b.id = c.bloque_id')
            .ordenarPor('c.orden, b.titulo, c.titulo');
        if (bloqueId) consulta.condicion('c.bloque_id = ?', Number(bloqueId));
        if (misProyectos !== null) {
            const placeholders = misProyectos.map(() => '?').join(',');
            consulta.condicion(`c.bloque_id IN (SELECT id FROM bloque WHERE proyecto_id IN (${placeholders}))`, misProyectos);
        }
        const rows = await consulta.obtenerTodos();
        return ok({ casos: rows });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.CASOS_CREAR, ACCION_ID.CASOS_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, titulo, subtitulo = '', contexto = '', detalle, tiempo, reflexion, orden = 0, activo = 1 } = body;
        if (!bloque_id) return err('El bloque es requerido');
        const bloqueExiste = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', Number(bloque_id)).obtenerUno();
        if (!bloqueExiste) return err('El bloque no existe');
        const misProyectosCrearCaso = await proyectosDeSesion(env, session);
        if (misProyectosCrearCaso !== null && !misProyectosCrearCaso.includes(bloqueExiste.proyecto_id)) return err('El bloque no existe');
        if (esVacio(titulo)) return err('El título es requerido');
        if (esVacio(tiempo)) return err('El tiempo es obligatorio');
        if (esVacio(detalle)) return err('El detalle es obligatorio');
        if (esVacio(reflexion)) return err('La pregunta es obligatoria');
        const errorValidacion = [
            validarTexto(titulo, 150, 'El título'),
            validarTexto(subtitulo, 150, 'El subtítulo'),
            validarEntero(orden, 'El orden'),
            validarOrdenNoNegativo(orden, 'El orden'),
            validarEntero(tiempo, 'El tiempo'),
            validarTiempoMinimo(tiempo, 'El tiempo'),
            validarTexto(contexto, 400, 'El contexto'),
            validarTexto(reflexion, 250, 'La reflexión'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const login = session.login || '';
        const result = await insertar(env.DB, 'bloque_caso', {
            bloque_id: Number(bloque_id), titulo, subtitulo, contexto, detalle,
            tiempo, reflexion, orden, activo: activo ? 1 : 0,
            creado_en: expresion(AHORA_CR), creado_por: login,
            actualizado_por: login, actualizado_en: expresion(AHORA_CR),
        });
        return ok({ id: result.meta.last_row_id, message: 'Caso creado' }, 201);
    }

    return err('Method Not Allowed', 405);
}

// Carga masiva: todo o nada, un solo batch atomico de D1. A diferencia de
// crear un caso individual, aquí el detalle sí es obligatorio.
export async function handleCasosMasivo(request, env, session) {
    if (request.method !== 'POST') return err('Method Not Allowed', 405);
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
    if (!await tieneAccion(env, session.rolId, ACCION_ID.CASOS_CARGA_MASIVA)) return err('No tienes permisos para realizar esta acción', 403);
    const body = await request.json().catch(() => ({}));
    const filas = Array.isArray(body.filas) ? body.filas : [];
    if (!filas.length) return err('No hay filas para cargar');
    const misProyectosCargaCaso = await proyectosDeSesion(env, session);

    const statements = [];
    for (let i = 0; i < filas.length; i++) {
        const n = i + 2;
        const { bloque_id, titulo, subtitulo = '', contexto = '', detalle, tiempo, reflexion, orden = 0, activo = 1 } = filas[i] ?? {};
        if (!bloque_id) return err(`Fila ${n}: el bloque_id debe ser un número entero positivo`);
        if (esVacio(titulo)) return err(`Fila ${n}: el título es requerido`);
        if (esVacio(tiempo)) return err(`Fila ${n}: el tiempo es obligatorio`);
        if (esVacio(detalle)) return err(`Fila ${n}: el detalle es obligatorio`);
        if (esVacio(reflexion)) return err(`Fila ${n}: la pregunta es obligatoria`);
        const errorValidacion = [
            validarTexto(titulo, 150, 'el título'),
            validarTexto(subtitulo, 150, 'el subtítulo'),
            validarEntero(orden, 'el orden'),
            validarOrdenNoNegativo(orden, 'el orden'),
            validarEntero(tiempo, 'el tiempo'),
            validarTiempoMinimo(tiempo, 'el tiempo'),
            validarTexto(contexto, 400, 'el contexto'),
            validarTexto(reflexion, 250, 'la reflexión'),
        ].find(Boolean);
        if (errorValidacion) return err(`Fila ${n}: ${errorValidacion}`);
        const bloqueExiste = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', Number(bloque_id)).obtenerUno();
        if (!bloqueExiste) return err(`Fila ${n}: el bloque_id no existe`);
        if (misProyectosCargaCaso !== null && !misProyectosCargaCaso.includes(bloqueExiste.proyecto_id)) return err(`Fila ${n}: el bloque_id no existe`);
        const login = session.login || '';
        statements.push(armarInsert('bloque_caso', {
            bloque_id: Number(bloque_id), titulo, subtitulo, contexto, detalle,
            tiempo, reflexion, orden, activo: activo ? 1 : 0,
            creado_en: expresion(AHORA_CR), creado_por: login,
            actualizado_por: login, actualizado_en: expresion(AHORA_CR),
        }));
    }
    await transaccion(env.DB, statements);
    return ok({ insertados: filas.length, message: `${filas.length} caso(s) creado(s) correctamente` }, 201);
}

export async function handleCaso(request, env, session, id) {
    if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);

    if (request.method === 'PUT') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.CASOS_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        // El caso a editar (y, si se reasigna, el bloque destino) deben
        // pertenecer al alcance de proyecto de la sesión. Mismo IDOR que en
        // handleBlock/handleQuestion.
        const casoActual = await new ConsultaSQL(env.DB, 'bloque_caso bc')
            .columnas('bc.id', 'b.proyecto_id')
            .unir('LEFT', 'bloque b', 'b.id = bc.bloque_id')
            .condicion('bc.id = ?', id).obtenerUno();
        if (!casoActual) return err('Caso no encontrado', 404);
        const misProyectosCaso = await proyectosDeSesion(env, session);
        if (misProyectosCaso !== null && !misProyectosCaso.includes(casoActual.proyecto_id)) return err('Caso no encontrado', 404);
        const body = await request.json().catch(() => ({}));
        const { bloque_id, titulo, subtitulo, contexto, detalle, tiempo, reflexion, orden, activo } = body;
        if (bloque_id !== undefined && !bloque_id) return err('El bloque es requerido');
        if (bloque_id) {
            const bloqueExiste = await new ConsultaSQL(env.DB, 'bloque').columnas('id', 'proyecto_id').condicion('id = ?', Number(bloque_id)).obtenerUno();
            if (!bloqueExiste) return err('El bloque no existe');
            if (misProyectosCaso !== null && !misProyectosCaso.includes(bloqueExiste.proyecto_id)) return err('El bloque no existe');
        }
        if (titulo !== undefined && esVacio(titulo)) return err('El título es requerido');
        if (tiempo !== undefined && esVacio(tiempo)) return err('El tiempo es obligatorio');
        if (detalle !== undefined && esVacio(detalle)) return err('El detalle es obligatorio');
        if (reflexion !== undefined && esVacio(reflexion)) return err('La pregunta es obligatoria');
        const errorValidacion = [
            validarTexto(titulo, 150, 'El título'),
            validarTexto(subtitulo, 150, 'El subtítulo'),
            validarEntero(orden, 'El orden'),
            validarOrdenNoNegativo(orden, 'El orden'),
            validarEntero(tiempo, 'El tiempo'),
            validarTiempoMinimo(tiempo, 'El tiempo'),
            validarTexto(contexto, 400, 'El contexto'),
            validarTexto(reflexion, 250, 'La reflexión'),
        ].find(Boolean);
        if (errorValidacion) return err(errorValidacion);
        const datos = {};
        if (bloque_id !== undefined) datos.bloque_id = bloque_id ? Number(bloque_id) : null;
        if (titulo !== undefined) datos.titulo = titulo;
        if (subtitulo !== undefined) datos.subtitulo = subtitulo;
        if (contexto !== undefined) datos.contexto = contexto;
        if (detalle !== undefined) datos.detalle = detalle;
        if (tiempo !== undefined) datos.tiempo = Number(tiempo);
        if (reflexion !== undefined) datos.reflexion = reflexion;
        if (orden !== undefined) datos.orden = orden;
        if (activo !== undefined) datos.activo = activo ? 1 : 0;
        if (!Object.keys(datos).length) return err('Nada que actualizar');
        datos.actualizado_por = session.login || '';
        datos.actualizado_en = expresion(AHORA_CR);
        await actualizar(env.DB, 'bloque_caso', id, datos);
        return ok({ message: 'Caso actualizado' });
    }

    if (request.method === 'DELETE') {
        if (!await tieneAccion(env, session.rolId, ACCION_ID.CASOS_ELIMINAR)) return err('No tienes permisos para realizar esta acción', 403);
        const casoABorrar = await new ConsultaSQL(env.DB, 'bloque_caso bc')
            .columnas('bc.id', 'b.proyecto_id')
            .unir('LEFT', 'bloque b', 'b.id = bc.bloque_id')
            .condicion('bc.id = ?', id).obtenerUno();
        if (!casoABorrar) return err('Caso no encontrado', 404);
        const misProyectosDelCaso = await proyectosDeSesion(env, session);
        if (misProyectosDelCaso !== null && !misProyectosDelCaso.includes(casoABorrar.proyecto_id)) return err('Caso no encontrado', 404);
        await eliminar(env.DB, 'bloque_caso', id);
        return ok({ message: 'Caso eliminado' });
    }

    return err('Method Not Allowed', 405);
}
