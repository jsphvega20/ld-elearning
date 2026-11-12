// Utilidades compartidas para todos los paneles
const SESSION_KEY = 'dp_elearning_session';

export function getSession() {
    try {
        return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    } catch { return null; }
}

export function saveSession(data) {
    try { localStorage.setItem(SESSION_KEY, JSON.stringify(data)); } catch {}
}

export function clearSession() {
    try { localStorage.removeItem(SESSION_KEY); } catch {}
}

export function checkAuth() {
    const session = getSession();
    if (!session) { window.location.href = '/'; return null; }
    if (session.cambiar_contrasena) { window.location.href = '/views/actualizar-contrasena/actualizar-contrasena.html'; return null; }
    iniciarTemporizadorInactividad();
    return session;
}

const INACTIVIDAD_MS = 5 * 60 * 1000;
let temporizadorInactividad = null;
let temporizadorIniciado = false;

async function cerrarSesionPorInactividad() {
    try { await apiCall('POST', '/api/auth/logout'); } catch {}
    clearSession();
    mostrarAvisoSesionExpirada();
}

function mostrarAvisoSesionExpirada() {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="confirm-box">
        <p class="confirm-msg">Tu sesión se cerró por inactividad. Por tu seguridad, debes iniciar sesión de nuevo para continuar.</p>
        <div class="confirm-actions">
            <button class="btn-icon btn-icon-lg btn-icon-primary confirm-btn-ok" title="Aceptar">
                <svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
        </div>
    </div>`;
    document.body.appendChild(overlay);
    overlay.querySelector('.confirm-btn-ok').addEventListener('click', () => { window.location.href = '/'; });
    setTimeout(() => overlay.querySelector('.confirm-btn-ok')?.focus(), 10);
}

let ultimoReinicioInactividad = 0;

function reiniciarTemporizadorInactividad() {
    const ahora = Date.now();
    if (ahora - ultimoReinicioInactividad < 1000) return; // evita reiniciar en cada pixel de mousemove
    ultimoReinicioInactividad = ahora;
    clearTimeout(temporizadorInactividad);
    temporizadorInactividad = setTimeout(cerrarSesionPorInactividad, INACTIVIDAD_MS);
}

function iniciarTemporizadorInactividad() {
    if (temporizadorIniciado) return;
    temporizadorIniciado = true;
    ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(evento => {
        document.addEventListener(evento, reiniciarTemporizadorInactividad, { passive: true });
    });
    clearTimeout(temporizadorInactividad);
    temporizadorInactividad = setTimeout(cerrarSesionPorInactividad, INACTIVIDAD_MS);
}

export function redirigirSiSesionInvalida(status) {
    if (status === 401) {
        clearSession();
        window.location.href = '/';
        return true;
    }
    return false;
}

export async function apiCall(method, path, body) {
    const session = getSession();
    const opts = {
        method,
        headers: { 'Content-Type': 'application/json' },
    };
    if (session?.token) opts.headers['Authorization'] = `Bearer ${session.token}`;
    if (body !== undefined) opts.body = JSON.stringify(body);
    const res = await fetch(path, opts);
    const data = await res.json();
    if (!data.ok) {
        redirigirSiSesionInvalida(res.status);
        throw Object.assign(new Error(data.error || 'Error desconocido'), { status: res.status });
    }
    return data;
}

export async function cargarMisAcciones() {
    try {
        const d = await apiCall('GET', '/api/mis-acciones');
        return d.acciones ?? {};
    } catch { return {}; }
}

export async function logout() {
    try { await apiCall('POST', '/api/auth/logout'); } catch {}
    clearSession();
    window.location.href = '/';
}

export function setNombreUsuario(selector = '#nombre-usuario') {
    const session = getSession();
    const el = document.querySelector(selector);
    if (el && session) el.textContent = session.nombre;
}

const TOAST_ICONS = {
    ok: '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>',
    error: '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>',
    warn: '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>',
    info: '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>',
};

export function showToast(msg, tipo = 'ok') {
    const t = document.createElement('div');
    t.className = `toast toast-${tipo}`;
    const icon = document.createElement('span');
    icon.className = 'toast-icon';
    icon.innerHTML = TOAST_ICONS[tipo] ?? TOAST_ICONS.ok;
    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = msg;
    t.append(icon, text);
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('visible'), 10);
    setTimeout(() => { t.classList.remove('visible'); setTimeout(() => t.remove(), 300); }, 3000);
}

export function renderPaginador(contenedor, total, paginaActual, porPagina, onCambiar) {
    const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
    if (!contenedor) return;
    if (totalPaginas <= 1) { contenedor.innerHTML = ''; return; }
    contenedor.innerHTML = `
      <label class="paginador-label" for="paginador-select">Página</label>
      <select class="filter paginador-select" id="paginador-select">
        ${Array.from({ length: totalPaginas }, (_, i) => i + 1)
            .map(p => `<option value="${p}"${p === paginaActual ? ' selected' : ''}>${p} de ${totalPaginas}</option>`)
            .join('')}
      </select>`;
    contenedor.querySelector('.paginador-select').addEventListener('change', e => onCambiar(Number(e.target.value)));
}

export function showConfirm(mensaje, onConfirm, labelConfirm = 'Eliminar') {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="confirm-box">
        <p class="confirm-msg">${mensaje}</p>
        <div class="confirm-actions">
            <button class="btn-icon btn-icon-lg btn-icon-primary confirm-btn-ok" title="${labelConfirm}">
                <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
            <button class="btn-icon btn-icon-lg confirm-btn-cancel" title="Cancelar">
                <svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
        </div>
    </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('.confirm-btn-cancel').addEventListener('click', close);
    overlay.querySelector('.confirm-btn-ok').addEventListener('click', () => { close(); onConfirm(); });
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    setTimeout(() => overlay.querySelector('.confirm-btn-cancel')?.focus(), 10);
}
