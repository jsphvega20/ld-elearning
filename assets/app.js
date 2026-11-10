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
    return session;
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
    if (!data.ok) throw Object.assign(new Error(data.error || 'Error desconocido'), { status: res.status });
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

export function showToast(msg, tipo = 'ok') {
    const t = document.createElement('div');
    t.className = `toast toast-${tipo}`;
    t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(() => t.classList.add('visible'), 10);
    setTimeout(() => { t.classList.remove('visible'); setTimeout(() => t.remove(), 300); }, 3000);
}

export function renderPaginador(contenedor, total, paginaActual, porPagina, onCambiar) {
    const totalPaginas = Math.max(1, Math.ceil(total / porPagina));
    if (!contenedor) return;
    if (totalPaginas <= 1) { contenedor.innerHTML = ''; return; }
    contenedor.innerHTML = Array.from({ length: totalPaginas }, (_, i) => i + 1)
        .map(p => `<button type="button" class="pag-btn${p === paginaActual ? ' activo' : ''}" data-pagina="${p}">${p}</button>`)
        .join('');
    contenedor.querySelectorAll('.pag-btn').forEach(btn => {
        btn.addEventListener('click', () => onCambiar(Number(btn.dataset.pagina)));
    });
}

export function showConfirm(mensaje, onConfirm, labelConfirm = 'Eliminar') {
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `<div class="confirm-box">
        <p class="confirm-msg">${mensaje}</p>
        <div class="confirm-actions">
            <button class="btn btn-secondary confirm-btn-cancel">Cancelar</button>
            <button class="btn btn-danger confirm-btn-ok">${labelConfirm}</button>
        </div>
    </div>`;
    document.body.appendChild(overlay);
    const close = () => overlay.remove();
    overlay.querySelector('.confirm-btn-cancel').addEventListener('click', close);
    overlay.querySelector('.confirm-btn-ok').addEventListener('click', () => { close(); onConfirm(); });
    overlay.addEventListener('click', e => { if (e.target === overlay) close(); });
    setTimeout(() => overlay.querySelector('.confirm-btn-cancel')?.focus(), 10);
}
