// handlers/correo/correo.js - Cascaron de envio de correos (SMTP real, sin pantalla todavia).
//
// Uso: import { enviarCorreo } from '../correo/correo.js'; dentro de otro handler,
// nunca desde una ruta publica propia (no existe ruta /api/correo todavia).
//
// Lee la configuracion SMTP desde la tabla `parametro` (pantalla Parametros
// Generales): smtp_servidor, smtp_usuario, smtp_password, smtp_dominio,
// smtp_puerto, smtp_requiere_ssl. Cada intento (exitoso o no) queda registrado
// en `correo_enviado` (destinatario, asunto, cuerpo, estado, error, quien y
// cuando lo disparo).
//
// Cloudflare Workers no soporta nodemailer ni sockets TCP de Node: se habla
// SMTP a mano sobre `cloudflare:sockets` (EHLO, STARTTLS si aplica, AUTH LOGIN,
// MAIL FROM, RCPT TO, DATA, QUIT). El puerto 25 esta bloqueado por la plataforma;
// hay que usar 587 (STARTTLS) o 465 (TLS implicito).
import { connect } from 'cloudflare:sockets';
import { ConsultaSQL, insertar, expresion } from '../db/sql.js';
import { AHORA_CR } from '../lib.js';

const PARAMETROS_SMTP = ['smtp_servidor', 'smtp_usuario', 'smtp_password', 'smtp_dominio', 'smtp_puerto', 'smtp_requiere_ssl'];

async function obtenerConfigSmtp(env) {
    const filas = await new ConsultaSQL(env.DB, 'parametro')
        .columnas('parametro_nombre', 'parametro_valor')
        .condicion(`parametro_nombre IN (${PARAMETROS_SMTP.map(() => '?').join(',')})`, PARAMETROS_SMTP)
        .obtenerTodos();
    const mapa = Object.fromEntries(filas.map(f => [f.parametro_nombre, f.parametro_valor]));
    return {
        servidor: mapa.smtp_servidor || '',
        usuario: mapa.smtp_usuario || '',
        password: mapa.smtp_password || '',
        dominio: mapa.smtp_dominio || '',
        puerto: Number(mapa.smtp_puerto) || 587,
        requiereSsl: mapa.smtp_requiere_ssl === '1',
    };
}

function base64(texto) {
    return btoa(unescape(encodeURIComponent(texto)));
}

// Dot-stuffing (RFC 5321): una linea que empieza con "." se duplica para que
// el servidor no la confunda con el "." final que cierra el DATA.
function dotStuff(cuerpo) {
    return cuerpo.replace(/\r\n/g, '\n').split('\n').map(l => (l.startsWith('.') ? '.' + l : l)).join('\r\n');
}

// Lector de respuestas SMTP: acumula bytes hasta tener una linea final
// completa (el ultimo renglon del bloque usa "XXX " con espacio, no "XXX-").
function crearLector(reader) {
    const decoder = new TextDecoder();
    let buffer = '';
    return async function leer() {
        while (true) {
            const lineas = buffer.split('\r\n').filter(Boolean);
            const ultima = lineas[lineas.length - 1];
            if (ultima && /^\d{3} /.test(ultima)) {
                const texto = buffer;
                buffer = '';
                return { codigo: Number(ultima.slice(0, 3)), texto };
            }
            const { value, done } = await reader.read();
            if (value) buffer += decoder.decode(value, { stream: true });
            if (done) {
                const texto = buffer;
                buffer = '';
                return { codigo: 0, texto };
            }
        }
    };
}

async function escribir(writer, linea) {
    await writer.write(new TextEncoder().encode(linea + '\r\n'));
}

function esperar(codigoEsperado, respuesta, paso) {
    if (respuesta.codigo !== codigoEsperado) {
        throw new Error(`${paso}: el servidor respondió "${respuesta.texto.trim() || '(sin respuesta)'}"`);
    }
}

async function enviarSmtp(config, { remitente, destinatario, asunto, cuerpo, html }) {
    const heloDominio = config.dominio || 'localhost';
    const secureTransport = !config.requiereSsl ? 'off' : (config.puerto === 465 ? 'on' : 'starttls');

    let socket = connect({ hostname: config.servidor, port: config.puerto }, { secureTransport });
    let reader = socket.readable.getReader();
    let writer = socket.writable.getWriter();
    let leer = crearLector(reader);

    esperar(220, await leer(), 'Saludo inicial');

    await escribir(writer, `EHLO ${heloDominio}`);
    esperar(250, await leer(), 'EHLO');

    if (config.requiereSsl && config.puerto !== 465) {
        await escribir(writer, 'STARTTLS');
        esperar(220, await leer(), 'STARTTLS');
        reader.releaseLock();
        writer.releaseLock();
        socket = socket.startTls();
        reader = socket.readable.getReader();
        writer = socket.writable.getWriter();
        leer = crearLector(reader);
        await escribir(writer, `EHLO ${heloDominio}`);
        esperar(250, await leer(), 'EHLO (tras STARTTLS)');
    }

    if (config.usuario) {
        await escribir(writer, 'AUTH LOGIN');
        esperar(334, await leer(), 'AUTH LOGIN');
        await escribir(writer, base64(config.usuario));
        esperar(334, await leer(), 'Usuario SMTP');
        await escribir(writer, base64(config.password));
        esperar(235, await leer(), 'Autenticación SMTP');
    }

    await escribir(writer, `MAIL FROM:<${remitente}>`);
    esperar(250, await leer(), 'MAIL FROM');

    await escribir(writer, `RCPT TO:<${destinatario}>`);
    esperar(250, await leer(), 'RCPT TO');

    await escribir(writer, 'DATA');
    esperar(354, await leer(), 'DATA');

    const fecha = new Date().toUTCString();
    const encabezados = [
        `From: ${remitente}`,
        `To: ${destinatario}`,
        `Subject: ${asunto}`,
        `Date: ${fecha}`,
        'MIME-Version: 1.0',
        `Content-Type: text/${html ? 'html' : 'plain'}; charset=UTF-8`,
    ].join('\r\n');
    await escribir(writer, `${encabezados}\r\n\r\n${dotStuff(cuerpo)}\r\n.`);
    esperar(250, await leer(), 'Envío del mensaje');

    await escribir(writer, 'QUIT');
    await leer().catch(() => {});
    await socket.close().catch(() => {});
}

/**
 * Envía un correo usando la configuración SMTP guardada en Parámetros Generales
 * y registra el intento (exitoso o no) en `correo_enviado`.
 * @param {{destinatario: string, asunto: string, cuerpo: string, enviadoPor?: string, html?: boolean}} datos
 * @returns {Promise<{exito: boolean, error?: string}>}
 */
export async function enviarCorreo(env, { destinatario, asunto, cuerpo, enviadoPor = '', html = false }) {
    let resultado;
    try {
        const config = await obtenerConfigSmtp(env);
        if (!config.servidor || !config.usuario || !config.password) {
            throw new Error('Los parámetros de correo (servidor, usuario o contraseña) no están configurados');
        }
        const remitente = config.usuario.includes('@') ? config.usuario : `${config.usuario}@${config.dominio || 'localhost'}`;
        await enviarSmtp(config, { remitente, destinatario, asunto, cuerpo, html });
        resultado = { exito: true };
    } catch (e) {
        resultado = { exito: false, error: e.message };
    }

    await insertar(env.DB, 'correo_enviado', {
        destinatario,
        asunto: asunto ?? '',
        cuerpo: cuerpo ?? '',
        estado: resultado.exito ? 'enviado' : 'error',
        error: resultado.error ?? null,
        enviado_en: expresion(AHORA_CR),
        enviado_por: enviadoPor ?? '',
    });

    return resultado;
}
