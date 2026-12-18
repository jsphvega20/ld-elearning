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

let temporizadorInactividad = null;
let temporizadorIniciado = false;

// Se lee de la sesión (cargada una sola vez al hacer login); 0, vacío o
// ausente deshabilita el cierre por inactividad en todo el sitio.
function obtenerInactividadMs() {
    const minutos = Number(getSession()?.tiempoInactividad);
    if (!Number.isFinite(minutos) || minutos <= 0) return null;
    return minutos * 60 * 1000;
}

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
    const ms = obtenerInactividadMs();
    if (ms == null) return;
    const ahora = Date.now();
    if (ahora - ultimoReinicioInactividad < 1000) return; // evita reiniciar en cada pixel de mousemove
    ultimoReinicioInactividad = ahora;
    clearTimeout(temporizadorInactividad);
    temporizadorInactividad = setTimeout(cerrarSesionPorInactividad, ms);
}

function iniciarTemporizadorInactividad() {
    if (temporizadorIniciado) return;
    temporizadorIniciado = true;
    const ms = obtenerInactividadMs();
    if (ms == null) return; // deshabilitado: no se agregan listeners ni temporizador
    ['click', 'keydown', 'mousemove', 'scroll', 'touchstart'].forEach(evento => {
        document.addEventListener(evento, reiniciarTemporizadorInactividad, { passive: true });
    });
    clearTimeout(temporizadorInactividad);
    temporizadorInactividad = setTimeout(cerrarSesionPorInactividad, ms);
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

// Devuelve { propias, activas }: `propias` son las claves de acción otorgadas
// al rol de la sesión (ver ACCION_ID en handlers/seguridad/seguridad.js);
// `activas` son TODAS las claves con activo = 1, sin importar el rol — sirve
// para ocultar por completo un botón cuya acción fue desactivada del catálogo,
// a diferencia de solo atenuarlo quito por simple falta de permiso.
export async function cargarMisAcciones() {
    try {
        const d = await apiCall('GET', '/api/mis-acciones');
        return { propias: d.acciones ?? [], activas: d.activas ?? [] };
    } catch { return { propias: [], activas: [] }; }
}

// Aplica el estado de un botón de acción a partir de activa/permiso:
// - activa=false (acción desactivada del catálogo): el botón se OCULTA por
//   completo, para cualquier rol.
// - activa=true y permiso=false (el rol no tiene la acción otorgada, o falta
//   otra condición como "hay selección"): el botón queda visible pero
//   atenuado/deshabilitado (igual que antes).
export function actualizarBotonAccion(id, activa, permiso) {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.toggle('hidden', !activa);
    btn.classList.toggle('inactivo', activa && !permiso);
}

// El rol, requiere_proyecto y proyectos asignados de la sesión se cargan una
// sola vez al hacer login y quedan en localStorage; si un administrador
// reasigna el rol o los proyectos del usuario mientras tiene la sesión
// abierta, esos datos quedan desactualizados hasta que se refresquen. Las
// pantallas que filtran por proyecto según el rol llaman esto al iniciar
// para traer el dato vigente desde el servidor (muta el mismo objeto
// `session` que ya está en uso, así que los usos posteriores lo ven al día).
export async function refrescarSesion(session) {
    try {
        const d = await apiCall('GET', '/api/me');
        if (d.ok) {
            Object.assign(session, d.usuario);
            saveSession(session);
        }
    } catch {}
}

// Si el rol de la sesión no exige proyecto, ve todos (sin restricción). Si lo
// exige, solo ve los proyectos que tenga asignados ESE ROL (en Gestión de
// Roles, pestaña Proyectos); si el rol no tiene ninguno asignado, no ve ninguno.
export function proyectosPermitidos(session, proyectos) {
    if (!session?.requiere_proyecto) return proyectos;
    const permitidos = new Set((session.proyectos ?? []).map(Number));
    return proyectos.filter(p => permitidos.has(Number(p.id)));
}

// Para un <select> de filtro por proyecto: si el rol de la sesión exige
// proyecto y no tiene ninguno asignado, lo deja deshabilitado con un aviso
// en vez de una lista vacía sin explicación. Devuelve true si aplicó el aviso.
export function marcarSinProyectosAsignados(selectEl, session, permitidos) {
    if (!session?.requiere_proyecto || permitidos.length) return false;
    selectEl.innerHTML = '<option value="">Sin proyectos asignados</option>';
    selectEl.disabled = true;
    return true;
}

// Botón "Cambiar a estudiante"/"Cambiar a coordinador" del sidebar: solo
// visible si la cuenta es coordinador y estudiante a la vez (`usuario` viene
// de /api/me). Cambia el modo de la sesión ya iniciada sin pedir credenciales
// de nuevo.
export function configurarCambioIdentidad(session, usuario) {
    const btn = document.getElementById('btn-cambiar-modo');
    if (!btn) return;
    const ambos = !!usuario.es_coordinador && !!usuario.es_estudiante;
    btn.classList.toggle('hidden', !ambos);
    if (!ambos) return;

    const modoDestino = usuario.modo === 'coordinador' ? 'estudiante' : 'coordinador';
    const texto = btn.querySelector('span') ?? btn;
    texto.textContent = modoDestino === 'estudiante' ? 'Cambiar a estudiante' : 'Cambiar a coordinador';

    btn.onclick = async () => {
        btn.disabled = true;
        try {
            const data = await apiCall('POST', '/api/auth/cambiar-modo', { modo: modoDestino });
            saveSession({ ...session, ...data.usuario });
            window.location.href = data.usuario.destino;
        } catch (e) {
            showToast(e.message || 'No se pudo cambiar de identidad', 'error');
            btn.disabled = false;
        }
    };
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

const TOAST_BASE_BOTTOM = 24;
const TOAST_GAP = 10;
const toastsActivos = [];

function reacomodarToasts() {
    let offset = TOAST_BASE_BOTTOM;
    for (let i = toastsActivos.length - 1; i >= 0; i--) {
        const el = toastsActivos[i];
        el.style.bottom = `${offset}px`;
        offset += el.offsetHeight + TOAST_GAP;
    }
}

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
    toastsActivos.push(t);
    reacomodarToasts();
    setTimeout(() => t.classList.add('visible'), 10);
    setTimeout(() => {
        t.classList.remove('visible');
        setTimeout(() => {
            t.remove();
            const idx = toastsActivos.indexOf(t);
            if (idx !== -1) toastsActivos.splice(idx, 1);
            reacomodarToasts();
        }, 300);
    }, 6000);
}

// Etiqueta "N resultado(s)" que acompaña a la botonera de una tabla filtrable.
export function renderConteoResultados(elemento, total) {
    if (!elemento) return;
    elemento.textContent = `${total} resultado${total === 1 ? '' : 's'}`;
}

const ICONO_PAG_PRIMERO = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="11 17 6 12 11 7"/><polyline points="18 17 13 12 18 7"/></svg>';
const ICONO_PAG_ANTERIOR = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg>';
const ICONO_PAG_SIGUIENTE = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="9 18 15 12 9 6"/></svg>';
const ICONO_PAG_ULTIMO = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="13 17 18 12 13 7"/><polyline points="6 17 11 12 6 7"/></svg>';

export function renderPaginador(contenedor, totalPaginas, paginaActual, onCambiar) {
    if (!contenedor) return;
    if (totalPaginas <= 1) { contenedor.innerHTML = ''; return; }

    const VENTANA = 3;
    let inicio = Math.max(1, paginaActual - Math.floor(VENTANA / 2));
    const fin = Math.min(totalPaginas, inicio + VENTANA - 1);
    inicio = Math.max(1, fin - VENTANA + 1);

    const numeros = Array.from({ length: fin - inicio + 1 }, (_, i) => inicio + i)
        .map(p => `<button type="button" class="pag-btn${p === paginaActual ? ' activo' : ''}" data-pagina="${p}">${p}</button>`)
        .join('');

    const flecha = (icono, pagina, deshabilitado, titulo) =>
        `<button type="button" class="pag-btn" data-pagina="${pagina}" title="${titulo}" ${deshabilitado ? 'disabled' : ''}>${icono}</button>`;

    contenedor.innerHTML =
        flecha(ICONO_PAG_PRIMERO, 1, paginaActual === 1, 'Primera página') +
        flecha(ICONO_PAG_ANTERIOR, paginaActual - 1, paginaActual === 1, 'Página anterior') +
        numeros +
        flecha(ICONO_PAG_SIGUIENTE, paginaActual + 1, paginaActual === totalPaginas, 'Página siguiente') +
        flecha(ICONO_PAG_ULTIMO, totalPaginas, paginaActual === totalPaginas, 'Última página');

    contenedor.querySelectorAll('.pag-btn:not(:disabled)').forEach(btn => {
        btn.addEventListener('click', () => onCambiar(Number(btn.dataset.pagina)));
    });
}

// Convierte una tabla en tarjetas apiladas cuando el contenedor ya no da
// espacio suficiente para mostrar sus columnas con comodidad (en vez de un
// punto de quiebre fijo de pantalla), usando los atributos data-label que
// cada vista pone en sus <td> al renderizar las filas.
// No se compara scrollWidth de la tabla porque toda tabla usa
// table-layout:fixed (se ajusta siempre al 100% del contenedor y nunca
// desborda por si sola); en vez de eso se calcula un ancho minimo razonable
// a partir de la cantidad de columnas (thead th) y se compara contra el
// ancho real disponible. Se llama una sola vez por tabla al iniciar la
// vista: el ResizeObserver reacciona a cambios de ancho de pantalla o del
// sidebar.
export function activarTablaResponsiva(wrap, anchoPorColumna = 120) {
    if (!wrap) return;
    const tabla = wrap.querySelector('table');
    if (!tabla) return;
    const columnas = tabla.querySelectorAll('thead th').length || 1;
    const anchoMinimo = columnas * anchoPorColumna;
    const verificar = () => {
        wrap.classList.toggle('tabla-tarjetas', wrap.clientWidth < anchoMinimo);
    };
    new ResizeObserver(verificar).observe(wrap);
    verificar();
}

// Pagina una lista por altura real renderizada (en vez de una cantidad fija
// de filas), para que ninguna página supere `maxAltura` px sin importar cuánto
// ocupe el contenido (p. ej. descripciones largas). Renderiza todas las filas
// en `tbody` para medir su alto real, agrupa por página y vuelve a renderizar
// solo las filas de `paginaActual`. Devuelve la página y el total ya ajustados.
export function paginarPorAltura(tbody, items, renderFila, paginaActual, maxAltura = 500) {
    if (!tbody) return { totalPaginas: 1, paginaActual: 1 };
    if (!items.length) { tbody.innerHTML = ''; return { totalPaginas: 1, paginaActual: 1 }; }

    tbody.innerHTML = items.map(renderFila).join('');
    const filas = Array.from(tbody.children);
    const grupos = [];
    let grupoActual = [];
    let altura = 0;
    filas.forEach((tr, i) => {
        const alto = tr.offsetHeight;
        if (grupoActual.length && altura + alto > maxAltura) { grupos.push(grupoActual); grupoActual = []; altura = 0; }
        grupoActual.push(items[i]);
        altura += alto;
    });
    if (grupoActual.length) grupos.push(grupoActual);

    const totalPaginas = grupos.length;
    const pagina = Math.min(Math.max(1, paginaActual), totalPaginas);
    tbody.innerHTML = grupos[pagina - 1].map(renderFila).join('');
    return { totalPaginas, paginaActual: pagina };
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
