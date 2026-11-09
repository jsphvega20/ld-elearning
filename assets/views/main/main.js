import { getSession, saveSession, clearSession } from '/assets/app.js';
import { precargarIconos, iconSvgSync } from '/assets/sidebar.js';

const session = getSession();
if (!session) { window.location.href = '/'; }

function initUser(u) {
  const initials = (u.nombre ?? '?').split(' ').slice(0, 2).map(w => w[0]).join('').toUpperCase();
  document.getElementById('user-avatar').textContent = initials;
  document.getElementById('user-name').textContent = u.nombre ?? '';
  document.getElementById('user-apellido').textContent = u.apellido ?? '';
  document.getElementById('user-rol').textContent = u.rol ?? '';
  document.getElementById('welcome-heading').textContent = `Hola, ${[u.nombre, u.apellido].filter(Boolean).join(' ')}`;
}

async function buildMenu(opciones) {
  await precargarIconos(opciones.map(o => o.icono));
  const nav = document.getElementById('sidebar-nav');
  nav.innerHTML = '';

  const inicioEl = document.createElement('a');
  inicioEl.className = 'nav-item active';
  inicioEl.href = '/views/main/main.html';
  inicioEl.innerHTML = '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg><span>Inicio</span>';
  nav.appendChild(inicioEl);

  const panelEl = document.createElement('a');
  panelEl.className = 'nav-item';
  panelEl.href = '/views/panel-estudiante/panel-estudiante.html';
  panelEl.innerHTML = '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg><span>Panel Estudiante</span>';
  nav.appendChild(panelEl);

  if (!opciones.length) {
    return;
  }

  const n1 = opciones.filter(o => !o.padre_id);
  const n2 = opciones.filter(o => o.padre_id);
  const n2ByPadre = {};
  n2.forEach(o => { (n2ByPadre[o.padre_id] ??= []).push(o); });

  if (!n1.length) {
    n2.forEach(o => nav.appendChild(makeNavItem(o)));
    return;
  }

  n1.forEach(grupo => {
    const hijos = n2ByPadre[grupo.id] ?? [];
    if (!hijos.length) return;

    const groupEl = document.createElement('div');

    const titleEl = document.createElement('div');
    titleEl.className = 'nav-group-title';
    titleEl.innerHTML = `<span>${grupo.nombre}</span>
      <svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24">
        <polyline points="6 9 12 15 18 9"/>
      </svg>`;

    const itemsEl = document.createElement('div');
    itemsEl.className = 'nav-group-items';
    let totalH = 0;
    hijos.forEach(o => { itemsEl.appendChild(makeNavItem(o)); totalH += 38; });
    itemsEl.style.maxHeight = totalH + 'px';

    titleEl.addEventListener('click', () => {
      const collapsed = titleEl.classList.toggle('collapsed');
      itemsEl.classList.toggle('hidden', collapsed);
    });

    groupEl.appendChild(titleEl);
    groupEl.appendChild(itemsEl);
    nav.appendChild(groupEl);
  });
}

function makeNavItem(o) {
  const el = document.createElement('a');
  el.className = 'nav-item';
  el.href = o.ruta || '#';
  el.dataset.ruta = o.ruta ?? '';
  el.innerHTML = `${iconSvgSync(o.icono)}<span>${o.nombre}</span>`;
  return el;
}

function closeSidebar() {
  document.getElementById('sidebar').classList.remove('open');
  document.getElementById('overlay').classList.remove('open');
}
document.getElementById('btn-menu-toggle').addEventListener('click', () => {
  document.getElementById('sidebar').classList.toggle('open');
  document.getElementById('overlay').classList.toggle('open');
});
document.getElementById('overlay').addEventListener('click', closeSidebar);

document.getElementById('btn-logout').addEventListener('click', async () => {
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${session.token}` },
    });
  } catch {}
  clearSession();
  window.location.href = '/';
});

async function init() {
  try {
    const [meRes, opRes] = await Promise.all([
      fetch('/api/me', { headers: { 'Authorization': `Bearer ${session.token}` } }),
      fetch('/api/mis-opciones', { headers: { 'Authorization': `Bearer ${session.token}` } }),
    ]);
    const meData = await meRes.json();
    const opData = await opRes.json();

    if (meData.ok) {
      initUser(meData.usuario);
      saveSession({ ...session, ...meData.usuario });
    }
    buildMenu(opData.ok ? opData.opciones : []);
  } catch {
    document.getElementById('sidebar-nav').innerHTML =
      '<div class="empty-menu"><span>Error al cargar</span></div>';
  }
}

init();
