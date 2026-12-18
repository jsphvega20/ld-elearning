// assets/sidebar.js - Sidebar compartido por todas las vistas admin (excepto Main y Actualizar-Contraseña)
import { redirigirSiSesionInvalida, apiCall, showToast, configurarCambioIdentidad } from '/assets/app.js';
import { enhanceSelects } from '/assets/combo.js';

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

// Menú del sidebar: las opciones hijas de cada grupo (ej. Catálogo) no se
// expanden hacia abajo, se muestran en un panel flotante a la derecha del
// grupo. El panel es un único elemento compartido (#flyout-menu) que se
// reposiciona y rellena según el grupo que se haya hecho clic.
let flyoutEl = null;
function getFlyout() {
  if (flyoutEl) return flyoutEl;
  flyoutEl = document.createElement('div');
  flyoutEl.id = 'flyout-menu';
  document.body.appendChild(flyoutEl);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#flyout-menu')) cerrarFlyout();
  });
  return flyoutEl;
}
function cerrarFlyout() {
  flyoutEl?.classList.remove('visible');
  document.querySelectorAll('.nav-group-wrap.activo').forEach(w => w.classList.remove('activo'));
}

function makeNavItem(o, currentPath) {
  const el = document.createElement('a');
  el.className = 'nav-item' + (o.ruta === currentPath ? ' active' : '');
  el.href = o.ruta || '#';
  el.innerHTML = `${iconSvgSync(o.icono)}<span>${o.nombre}</span>`;
  return el;
}

// Menú fijo del Estudiante (Inicio + Asignaciones): a diferencia del
// coordinador, no depende de seguridad_menu_x_rol (un estudiante no tiene
// rol), asi que siempre son las mismas dos opciones en cualquier pantalla
// donde se use initSidebar() en modo estudiante.
function renderNavEstudiante(nav, currentPath) {
  nav.innerHTML = '';
  const items = [
    { href: '/views/main/dashboard.html', clase: ' nav-item-inicio', icono: '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>', texto: 'Inicio' },
    { href: '/views/evaluaciones/asignaciones.html', clase: '', icono: '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/><rect x="8" y="2" width="8" height="4" rx="1" ry="1"/></svg>', texto: 'Asignaciones' },
  ];
  items.forEach(it => {
    const a = document.createElement('a');
    const activo = currentPath === it.href || currentPath === it.href.replace(/\.html$/, '');
    a.className = 'nav-item' + it.clase + (activo ? ' active' : '');
    a.href = it.href;
    a.innerHTML = `${it.icono}<span>${it.texto}</span>`;
    nav.appendChild(a);
  });
}

// Pinta el menú completo (Inicio + grupos) dentro de `nav`, ya con las
// opciones del rol precargadas (ver precargarIconos). Usado por initSidebar()
// y por el Panel Principal, que arma su propio nav con el mismo comportamiento.
export function renderNavMenu(nav, opciones, currentPath, inicioHref = '/views/main/main.html') {
  nav.innerHTML = '';

  const inicio = document.createElement('a');
  const enInicio = currentPath === inicioHref || currentPath === inicioHref.replace(/\.html$/, '');
  inicio.className = 'nav-item nav-item-inicio' + (enInicio ? ' active' : '');
  inicio.href = inicioHref;
  inicio.innerHTML = '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg><span>Inicio</span>';
  nav.appendChild(inicio);

  if (!opciones.length) return;

  const n1 = opciones.filter(o => !o.padre_id);
  const n2 = opciones.filter(o => o.padre_id);
  const byPadre = {};
  n2.forEach(o => { (byPadre[o.padre_id] ??= []).push(o); });

  if (!n1.length) {
    n2.forEach(o => nav.appendChild(makeNavItem(o, currentPath)));
    return;
  }

  const flyout = getFlyout();

  n1.forEach(g => {
    const hijos = byPadre[g.id] ?? [];
    if (!hijos.length) return;

    const wrap = document.createElement('div');
    wrap.className = 'nav-group-wrap';

    const title = document.createElement('div');
    title.className = 'nav-group-title';
    title.innerHTML = `<span class="nav-group-label">${iconSvgSync(g.icono)}<span>${g.nombre}</span></span><svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="9 6 15 12 9 18"/></svg>`;

    const items = document.createElement('div');
    items.className = 'nav-group-items';
    hijos.forEach(o => items.appendChild(makeNavItem(o, currentPath)));

    title.addEventListener('click', (e) => {
      e.stopPropagation();
      const yaActivo = wrap.classList.contains('activo');
      cerrarFlyout();
      if (yaActivo) return;
      wrap.classList.add('activo');
      flyout.innerHTML = items.innerHTML;
      const r = title.getBoundingClientRect();
      const ANCHO_FLYOUT = 200; // debe coincidir con el width fijo de #flyout-menu en app.css
      flyout.style.top = Math.min(r.top, window.innerHeight - 160) + 'px';
      // En pantallas angostas (sidebar abierto en móvil) el flyout no cabe a
      // la derecha del grupo: se recorre hacia la izquierda lo necesario
      // para quedar siempre dentro del viewport, nunca fuera de pantalla.
      flyout.style.left = Math.max(8, Math.min(r.right + 4, window.innerWidth - ANCHO_FLYOUT - 8)) + 'px';
      flyout.classList.add('visible');
    });

    wrap.appendChild(title);
    wrap.appendChild(items);
    nav.appendChild(wrap);
  });
}

const TEMA_KEY = 'ld-tema';
const ICONO_LUNA = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>';
const ICONO_SOL = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>';

function aplicarTema(tema) {
  document.documentElement.setAttribute('data-theme', tema);
  const btn = document.getElementById('btn-tema');
  if (!btn) return;
  btn.innerHTML = tema === 'dark' ? ICONO_SOL : ICONO_LUNA;
  btn.title = tema === 'dark' ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
}

// Botón de Tema (claro/oscuro): igual que Sugerencias, se inyecta por JS junto
// a él para que aparezca en toda la app sin tocar el HTML de cada pantalla.
// Por defecto el sitio siempre entra en claro; el oscuro solo se activa si la
// persona lo elige aquí, y esa elección se recuerda en localStorage.
function injectarBotonTema() {
  if (document.getElementById('btn-tema')) return;
  const wrap = document.createElement('div');
  wrap.innerHTML = `
    <div class="btn-tema-wrap">
      <button class="btn-icon btn-icon-lg" id="btn-tema" title="Cambiar a modo oscuro"></button>
    </div>`;
  document.body.append(...wrap.children);
  document.getElementById('btn-tema').addEventListener('click', () => {
    const actual = document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    const nuevo = actual === 'dark' ? 'light' : 'dark';
    localStorage.setItem(TEMA_KEY, nuevo);
    aplicarTema(nuevo);
  });
  aplicarTema(localStorage.getItem(TEMA_KEY) === 'dark' ? 'dark' : 'light');
}

// Botón de Sugerencias: sin seguridad, igual que Actualizar contraseña / Cerrar
// sesión. Se inyecta por JS (en vez de duplicar el markup en cada vista) para
// que aparezca en toda la app admin sin tocar el HTML de cada pantalla.
export function injectarBotonSugerencias(session) {
  injectarBotonTema();
  if (document.getElementById('modal-sugerencia')) return;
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
          <label>Comentario <span class="text-danger">*</span></label>
          <textarea id="s-comentario" rows="5" maxlength="2000" placeholder="Contanos con el mayor detalle posible..."></textarea>
        </div>
      </div>
    </div>`;
  document.body.append(...wrap.children);

  const modal = document.getElementById('modal-sugerencia');
  const comentarioEl = document.getElementById('s-comentario');

  document.getElementById('btn-sugerencias').addEventListener('click', () => {
    comentarioEl.value = '';
    modal.classList.remove('hidden');
  });
  document.getElementById('btn-cerrar-sugerencia').addEventListener('click', () => modal.classList.add('hidden'));
  document.getElementById('btn-guardar-sugerencia').addEventListener('click', async () => {
    const comentario = comentarioEl.value.trim();
    if (!comentario) { showToast('El comentario es requerido', 'warn'); return; }
    try {
      await apiCall('POST', '/api/sugerencias', { comentario });
      modal.classList.add('hidden');
      showToast('Sugerencia enviada, ¡gracias!', 'ok');
    } catch (e) { showToast(e.message, 'error'); }
  });
}

// Botón "Cambiar a estudiante"/"Cambiar a coordinador": igual que el botón de
// Sugerencias, se inyecta por JS (en vez de duplicar el markup en cada vista)
// para que aparezca en toda la app admin, no solo en el Panel Principal.
// configurarCambioIdentidad() lo oculta de nuevo si la cuenta no tiene ambos
// accesos (coordinador y estudiante a la vez).
function injectarBotonCambiarModo() {
  if (document.getElementById('btn-cambiar-modo')) return;
  const footer = document.querySelector('.sidebar-footer');
  const referencia = document.getElementById('btn-actualizar-contrasena');
  if (!footer || !referencia) return;
  const btn = document.createElement('button');
  btn.className = 'btn-logout-side hidden';
  btn.id = 'btn-cambiar-modo';
  btn.innerHTML = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg><span>Cambiar de modo</span>';
  footer.insertBefore(btn, referencia);
}

export function initSidebar(session, logoutFn) {
  injectarBotonSugerencias(session);
  injectarBotonCambiarModo();
  enhanceSelects(document);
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

  // Menú hamburguesa / overlay (vista móvil)
  const sidebarEl = document.getElementById('sidebar');
  const overlayEl = document.getElementById('overlay');
  document.getElementById('btn-menu-toggle')?.addEventListener('click', () => {
    sidebarEl.classList.toggle('open');
    overlayEl?.classList.toggle('open');
  });
  overlayEl?.addEventListener('click', () => {
    sidebarEl.classList.remove('open');
    overlayEl.classList.remove('open');
  });

  const nav = document.getElementById('sidebar-nav');
  const currentPath = window.location.pathname;

  // El modo (coordinador/estudiante) decide el boton de cambiar de
  // identidad y el menu completo: un estudiante no tiene rol, asi que su
  // menu es fijo (Inicio/Asignaciones) en vez del armado por
  // seguridad_menu_x_rol que usa el coordinador.
  const mePromise = apiCall('GET', '/api/me').then(d => d.usuario).catch(() => null);
  mePromise.then(usuario => { if (usuario) configurarCambioIdentidad(session, usuario); });

  mePromise.then(usuario => {
    if (usuario?.modo === 'estudiante') {
      renderNavEstudiante(nav, currentPath);
      return;
    }
    return fetch('/api/mis-opciones', { headers: { 'Authorization': `Bearer ${session.token}` } })
      .then(async r => {
        if (redirigirSiSesionInvalida(r.status)) return null;
        return r.json();
      })
      .then(async d => {
        if (!d) return;
        const opciones = d.ok ? d.opciones : [];
        await precargarIconos(opciones.map(o => o.icono));
        renderNavMenu(nav, opciones, currentPath);
      })
      .catch(() => { nav.innerHTML = '<div style="padding:16px;color:rgba(255,255,255,.4);font-size:.8rem">Error al cargar</div>'; });
  });
}
