// assets/sidebar.js - Sidebar compartido por todas las vistas admin (excepto Main y Actualizar-Contraseña)
import { redirigirSiSesionInvalida, apiCall, showToast } from '/assets/app.js';

const DEFAULT_ICON = '/assets/icons/book.svg';
const iconCache = new Map();

async function fetchIcono(path) {
  try {
    const res = await fetch(path);
    if (res.ok) return await res.text();
  } catch {}
  if (path === DEFAULT_ICON) return '';
  return fetchIcono(DEFAULT_ICON);
}

export async function precargarIconos(rutas) {
  const unicas = [...new Set(rutas.map(r => r || DEFAULT_ICON))];
  const faltantes = unicas.filter(p => !iconCache.has(p));
  const textos = await Promise.all(faltantes.map(fetchIcono));
  faltantes.forEach((path, i) => iconCache.set(path, textos[i]));
}

export function iconSvgSync(ruta) {
  return iconCache.get(ruta || DEFAULT_ICON) ?? '';
}

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

// Botón de Sugerencias: sin seguridad, igual que Actualizar contraseña / Cerrar
// sesión. Se inyecta por JS (en vez de duplicar el markup en cada vista) para
// que aparezca en toda la app admin sin tocar el HTML de cada pantalla.
function injectarBotonSugerencias(session) {
  if (document.getElementById('modal-sugerencia')) return;
  const nombreCompleto = `${session.nombre ?? ''} ${session.apellido ?? ''}`.trim();
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="btn-sugerencias-wrap">
      <button class="btn-icon btn-icon-lg" id="btn-sugerencias" title="Enviar sugerencia">
        <svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.75V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.25A7 7 0 0 0 12 2Z"/></svg>
      </button>
    </div>
    <div class="modal-overlay hidden" id="modal-sugerencia">
      <div class="modal">
        <div class="modal-head">
          <h3>Enviar sugerencia</h3>
          <div class="flex gap-6">
            <button class="btn-icon btn-icon-primary" id="btn-guardar-sugerencia" title="Guardar">
              <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
            <button class="btn-icon" id="btn-cerrar-sugerencia" title="Cerrar">
              <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
        <div class="form-group">
          <label>Usuario</label>
          <div class="usuario-readonly">${esc(nombreCompleto)} (${esc(session.login)}) — no editable</div>
        </div>
        <div class="form-group">
          <label>Título <span class="text-danger">*</span></label>
          <input type="text" id="s-titulo" maxlength="150" placeholder="Resumen breve de tu sugerencia">
        </div>
        <div class="form-group">
          <label>Comentario <span class="text-danger">*</span></label>
          <textarea id="s-comentario" rows="5" maxlength="2000" placeholder="Contanos con el mayor detalle posible..."></textarea>
        </div>
      </div>
    </div>`;
  document.body.append(...wrap.children);

  const modal = document.getElementById('modal-sugerencia');
  const tituloEl = document.getElementById('s-titulo');
  const comentarioEl = document.getElementById('s-comentario');

  document.getElementById('btn-sugerencias').addEventListener('click', () => {
    tituloEl.value = '';
    comentarioEl.value = '';
    modal.classList.remove('hidden');
  });
  document.getElementById('btn-cerrar-sugerencia').addEventListener('click', () => modal.classList.add('hidden'));
  document.getElementById('btn-guardar-sugerencia').addEventListener('click', async () => {
    const titulo = tituloEl.value.trim();
    const comentario = comentarioEl.value.trim();
    if (!titulo) { showToast('El título es requerido', 'warn'); return; }
    if (!comentario) { showToast('El comentario es requerido', 'warn'); return; }
    try {
      await apiCall('POST', '/api/sugerencias', { titulo, comentario });
      modal.classList.add('hidden');
      showToast('Sugerencia enviada, ¡gracias!', 'ok');
    } catch (e) { showToast(e.message, 'error'); }
  });
}

export function initSidebar(session, logoutFn) {
  injectarBotonSugerencias(session);
  const initials = (session.nombre ?? '?').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
  document.getElementById('user-avatar').textContent = initials;
  document.getElementById('user-name').textContent = session.nombre ?? '';
  document.getElementById('user-apellido').textContent = session.apellido ?? '';
  document.getElementById('user-rol').textContent = session.rol ?? '';
  document.getElementById('btn-logout').addEventListener('click', logoutFn);
  document.getElementById('btn-actualizar-contrasena')?.addEventListener('click', () => {
    sessionStorage.removeItem('fromLogin');
    sessionStorage.setItem('fromMain', '1');
    window.location.href = '/views/actualizar-contrasena/actualizar-contrasena.html';
  });

  const nav = document.getElementById('sidebar-nav');
  const currentPath = window.location.pathname;

  fetch('/api/mis-opciones', { headers: { 'Authorization': `Bearer ${session.token}` } })
    .then(async r => {
      if (redirigirSiSesionInvalida(r.status)) return null;
      return r.json();
    })
    .then(async d => {
      if (!d) return;
      const opciones = d.ok ? d.opciones : [];
      await precargarIconos(opciones.map(o => o.icono));
      nav.innerHTML = '';

      const inicio = document.createElement('a');
      inicio.className = 'nav-item' + (currentPath === '/views/main/main.html' ? ' active' : '');
      inicio.href = '/views/main/main.html';
      inicio.innerHTML = '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg><span>Inicio</span>';
      nav.appendChild(inicio);

      const n1 = opciones.filter(o => !o.padre_id);
      const n2 = opciones.filter(o => o.padre_id);
      const byPadre = {};
      n2.forEach(o => { (byPadre[o.padre_id] ??= []).push(o); });

      n1.forEach(g => {
        const hijos = byPadre[g.id] ?? [];
        if (!hijos.length) return;
        const wrap = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'nav-group-title';
        title.innerHTML = `<span>${g.nombre}</span><svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>`;
        const items = document.createElement('div');
        items.className = 'nav-group-items';
        let h = 0;
        hijos.forEach(o => { items.appendChild(makeItem(o, currentPath)); h += 38; });
        items.style.maxHeight = h + 'px';
        title.addEventListener('click', () => { const c = title.classList.toggle('collapsed'); items.classList.toggle('hidden', c); });
        wrap.appendChild(title);
        wrap.appendChild(items);
        nav.appendChild(wrap);
      });
    })
    .catch(() => { nav.innerHTML = '<div style="padding:16px;color:rgba(255,255,255,.4);font-size:.8rem">Error al cargar</div>'; });

  function makeItem(o, currentPath) {
    const el = document.createElement('a');
    el.className = 'nav-item' + (o.ruta === currentPath ? ' active' : '');
    el.href = o.ruta || '#';
    el.innerHTML = `${iconSvgSync(o.icono)}<span>${o.nombre}</span>`;
    return el;
  }
}
