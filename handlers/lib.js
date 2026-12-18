// handlers/lib.js - Utilidades compartidas: crypto, CORS, respuestas, sesión

// ============================================================
// Crypto
// ============================================================
export async function hashPassword(password) {
    const enc = new TextEncoder();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        key, 256
    );
    const hashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
    const saltB64 = btoa(String.fromCharCode(...salt));
    return `pbkdf2:${saltB64}:${hashB64}`;
}

export async function verifyPassword(password, stored) {
    if (!stored || !stored.startsWith('pbkdf2:')) return false;
    const [, saltB64, storedHash] = stored.split(':');
    const enc = new TextEncoder();
    const salt = new Uint8Array(atob(saltB64).split('').map(c => c.charCodeAt(0)));
    const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
        { name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' },
        key, 256
    );
    const hashB64 = btoa(String.fromCharCode(...new Uint8Array(bits)));
    return hashB64 === storedHash;
}

export function randomToken(bytes = 32) {
    const arr = crypto.getRandomValues(new Uint8Array(bytes));
    return Array.from(arr).map(b => b.toString(16).padStart(2, '0')).join('');
}

// ============================================================
// CORS y respuestas
// ============================================================
export const CORS = {
    'Access-Control-Allow-Origin': 'https://ld-elearning.jvega-e03.workers.dev',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};

export function initCORS(env) {
    if (env?.ALLOWED_ORIGIN) {
        CORS['Access-Control-Allow-Origin'] = env.ALLOWED_ORIGIN;
    }
}

export function ok(data, status = 200) {
    return Response.json({ ok: true, ...data }, { status, headers: CORS });
}

export function err(message, status = 400) {
    return Response.json({ ok: false, error: message }, { status, headers: CORS });
}

export function cors() {
    return new Response(null, { status: 204, headers: CORS });
}

// ============================================================
// Sesión (KV)
// ============================================================
export const SESSION_TTL = 86400;

export async function createSession(kv, userId, rol, rolId, login, modo = null) {
    const token = randomToken(32);
    const data = { userId, rol, rolId: rolId ? Number(rolId) : null, login: login ?? '', modo };
    await kv.put(`session:${token}`, JSON.stringify(data), { expirationTtl: SESSION_TTL });
    return token;
}

export async function getSession(kv, token) {
    if (!token) return null;
    const raw = await kv.get(`session:${token}`);
    return raw ? JSON.parse(raw) : null;
}

// Actualiza una sesión ya creada (ej. cambio de identidad usuario/estudiante)
// sin generar un token nuevo: la cookie y el Authorization del cliente siguen
// siendo válidos. Devuelve null si el token ya no existe.
export async function actualizarSesion(kv, token, cambios) {
    const raw = await kv.get(`session:${token}`);
    if (!raw) return null;
    const data = { ...JSON.parse(raw), ...cambios };
    await kv.put(`session:${token}`, JSON.stringify(data), { expirationTtl: SESSION_TTL });
    return data;
}

export async function deleteSession(kv, token) {
    await kv.delete(`session:${token}`);
}

// ============================================================
// Backoff progresivo de intentos fallidos de login (KV, por login/correo)
// ============================================================
const LOGIN_BACKOFF_TTL = 300; // el contador expira solo si no hay mas fallos en 5 min
const LOGIN_BACKOFF_TOPE = 30; // segundos maximos de espera

export async function esperaLoginPendiente(kv, identificador) {
    const raw = await kv.get(`login_intentos:${identificador}`);
    if (!raw) return 0;
    const { intentos, ultimoIntento } = JSON.parse(raw);
    const espera = Math.min(2 ** (intentos - 1), LOGIN_BACKOFF_TOPE);
    const transcurrido = (Date.now() - ultimoIntento) / 1000;
    return transcurrido < espera ? Math.ceil(espera - transcurrido) : 0;
}

export async function registrarIntentoFallido(kv, identificador) {
    const raw = await kv.get(`login_intentos:${identificador}`);
    const intentos = raw ? JSON.parse(raw).intentos + 1 : 1;
    await kv.put(`login_intentos:${identificador}`, JSON.stringify({ intentos, ultimoIntento: Date.now() }),
        { expirationTtl: LOGIN_BACKOFF_TTL });
}

export async function limpiarIntentosFallidos(kv, identificador) {
    await kv.delete(`login_intentos:${identificador}`);
}

export function tokenFromRequest(request) {
    const auth = request.headers.get('Authorization') ?? '';
    if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
    return null;
}

export function tokenFromCookie(request) {
    const cookie = request.headers.get('Cookie') ?? '';
    const match = cookie.match(/(?:^|;\s*)session=([^;]+)/);
    return match ? match[1] : null;
}

// ============================================================
// Fecha/hora
// ============================================================
// Costa Rica no tiene horario de verano, por lo que el ajuste UTC-6 es fijo.
export const AHORA_CR = "datetime('now', '-6 hours')";

// ============================================================
// Validación de inputs
// ============================================================
export function esVacio(valor) {
    return valor === undefined || valor === null || String(valor).trim() === '';
}

export function validarTexto(valor, max, nombreCampo) {
    if (valor === undefined || valor === null) return null;
    if (typeof valor !== 'string') return `${nombreCampo} debe ser texto`;
    if (valor.length > max) return `${nombreCampo} no puede superar los ${max} caracteres`;
    return null;
}

export function validarEntero(valor, nombreCampo) {
    if (valor === undefined || valor === null || valor === '') return null;
    const n = Number(valor);
    if (!Number.isFinite(n) || !Number.isInteger(n)) return `${nombreCampo} debe ser un número entero`;
    return null;
}

export function validarCorreo(valor, nombreCampo) {
    if (valor === undefined || valor === null || valor === '') return null;
    if (typeof valor !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(valor)) return `${nombreCampo} no es un correo válido`;
    if (valor.length > 150) return `${nombreCampo} no puede superar los 150 caracteres`;
    return null;
}

export function validarOpciones(valor, max, maxItem, nombreCampo, min = 0) {
    if (valor === undefined || valor === null) return null;
    if (!Array.isArray(valor)) return `${nombreCampo} debe ser una lista`;
    if (valor.length < min) return `${nombreCampo} debe tener al menos ${min} elementos`;
    if (valor.length > max) return `${nombreCampo} no puede tener más de ${max} elementos`;
    if (valor.some(v => typeof v !== 'string' || v.length > maxItem)) return `cada elemento de ${nombreCampo} no puede superar los ${maxItem} caracteres`;
    return null;
}

export function validarEnum(valor, valoresValidos, nombreCampo) {
    if (valor === undefined || valor === null) return null;
    if (!valoresValidos.includes(valor)) return `${nombreCampo} debe ser uno de: ${valoresValidos.join(', ')}`;
    return null;
}

// Para 'opcion_multiple' y 'verdadero_falso', respuesta es el indice (1..N) de la
// opcion correcta dentro de `opciones`. El tipo 'estrella' no usa respuesta como
// indice (siempre guarda 0), asi que no se valida contra opciones.
export const TIPOS_PREGUNTA = ['opcion_multiple', 'verdadero_falso', 'estrella'];

export function validarRespuestaEnRango(respuesta, opciones, tipo, nombreCampo) {
    if (respuesta === undefined || respuesta === null || tipo === 'estrella') return null;
    const n = Number(respuesta);
    const max = Array.isArray(opciones) ? opciones.length : 0;
    if (n < 1 || n > max) return `${nombreCampo} debe estar entre 1 y ${max}`;
    return null;
}
