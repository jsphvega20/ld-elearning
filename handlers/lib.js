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

export async function createSession(kv, userId, rol, rolId, proyectoId, login) {
    const token = randomToken(32);
    const data = { userId, rol, rolId: rolId ? Number(rolId) : null, proyectoId: proyectoId ?? null, login: login ?? '' };
    await kv.put(`session:${token}`, JSON.stringify(data), { expirationTtl: SESSION_TTL });
    return token;
}

export async function getSession(kv, token) {
    if (!token) return null;
    const raw = await kv.get(`session:${token}`);
    return raw ? JSON.parse(raw) : null;
}

export async function deleteSession(kv, token) {
    await kv.delete(`session:${token}`);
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
    return null;
}

export function validarOpciones(valor, max, maxItem, nombreCampo) {
    if (valor === undefined || valor === null) return null;
    if (!Array.isArray(valor)) return `${nombreCampo} debe ser una lista`;
    if (valor.length > max) return `${nombreCampo} no puede tener más de ${max} elementos`;
    if (valor.some(v => typeof v !== 'string' || v.length > maxItem)) return `cada elemento de ${nombreCampo} no puede superar los ${maxItem} caracteres`;
    return null;
}
