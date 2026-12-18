// handlers/parametros.js - Parámetros generales (catálogo clave/valor)
import { ok, err, esVacio, validarEntero, AHORA_CR } from '../lib.js';
import { ConsultaSQL, insertar, actualizar, expresion } from '../db/sql.js';
import { tieneAccion, ACCION_ID } from '../seguridad/seguridad.js';

// Parámetros cuyo valor no se expone por GET (se edita "a ciegas": el campo
// llega vacío al front y solo se sobrescribe si el usuario escribe uno nuevo).
const PARAMETROS_OCULTOS = ['smtp_password'];

// Parámetros que solo aceptan dígitos o vacío.
const PARAMETROS_NUMERICOS = ['tiempo_inactividad', 'smtp_puerto'];

// Parámetros SMTP: son configuración de infraestructura de correo del
// sistema (servidor, usuario, dominio, puerto), no algo que un usuario sin
// el permiso de Parámetros necesite leer. `tiempo_inactividad` sigue siendo
// público porque toda sesión (incluyendo estudiantes) lo necesita para su
// temporizador de inactividad.
const PARAMETROS_SOLO_ADMIN = ['smtp_servidor', 'smtp_usuario', 'smtp_dominio', 'smtp_puerto', 'smtp_requiere_ssl'];

export async function handleParametros(request, env, session) {
    if (request.method === 'GET') {
        const rows = await new ConsultaSQL(env.DB, 'parametro')
            .columnas('parametro_nombre', 'parametro_valor')
            .obtenerTodos();
        const puedeVerSmtp = await tieneAccion(env, session.rolId, ACCION_ID.PARAMETROS_EDITAR);
        const parametros = {};
        rows.forEach(r => {
            if (PARAMETROS_OCULTOS.includes(r.parametro_nombre)) { parametros[r.parametro_nombre] = ''; return; }
            if (PARAMETROS_SOLO_ADMIN.includes(r.parametro_nombre) && !puedeVerSmtp) return;
            parametros[r.parametro_nombre] = r.parametro_valor;
        });
        return ok({ parametros });
    }

    if (request.method === 'POST') {
        if (!session.userId) return err('Tu sesión expiró, inicia sesión de nuevo', 401);
        if (!await tieneAccion(env, session.rolId, ACCION_ID.PARAMETROS_EDITAR)) return err('No tienes permisos para realizar esta acción', 403);
        const body = await request.json().catch(() => ({}));
        const { parametros } = body;
        if (!parametros || typeof parametros !== 'object' || Array.isArray(parametros)) return err('Los parámetros son requeridos');

        for (const [nombre, valor] of Object.entries(parametros)) {
            if (PARAMETROS_NUMERICOS.includes(nombre)) {
                const errorValidacion = validarEntero(valor, nombre);
                if (errorValidacion) return err(errorValidacion);
            }
            if (nombre === 'tiempo_inactividad') {
                if (esVacio(valor)) return err('El tiempo de inactividad es requerido');
                const n = Number(valor);
                if (n < 1 || n > 99) return err('El tiempo de inactividad debe estar entre 1 y 99 minutos');
            }
        }

        for (const [nombre, valor] of Object.entries(parametros)) {
            // Un campo oculto vacío significa "no cambiar": se omite por completo.
            if (PARAMETROS_OCULTOS.includes(nombre) && esVacio(valor)) continue;

            const existente = await new ConsultaSQL(env.DB, 'parametro')
                .columnas('id').condicion('parametro_nombre = ?', nombre).obtenerUno();
            if (existente) {
                await actualizar(env.DB, 'parametro', existente.id, {
                    parametro_valor: String(valor ?? ''),
                    actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
                });
            } else {
                await insertar(env.DB, 'parametro', {
                    parametro_nombre: nombre, parametro_valor: String(valor ?? ''),
                    actualizado_en: expresion(AHORA_CR), actualizado_por: session.login ?? '',
                });
            }
        }
        return ok({ message: 'Los parámetros se guardaron correctamente' });
    }

    return err('Method Not Allowed', 405);
}
