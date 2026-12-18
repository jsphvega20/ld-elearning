import { checkAuth, saveSession, clearSession, redirigirSiSesionInvalida, configurarCambioIdentidad, showToast } from '/assets/app.js';
import { precargarIconos, renderNavMenu, injectarBotonSugerencias } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

injectarBotonSugerencias(session);

// El guard de _worker.js manda aquí con ?sinAcceso=1 cuando una cuenta de
// una sola identidad intenta entrar por URL directa al site del otro rol.
const parametrosUrl = new URLSearchParams(window.location.search);
if (parametrosUrl.get('sinAcceso') === '1') {
  showToast('No tienes acceso a esa sección', 'warn');
  parametrosUrl.delete('sinAcceso');
  const resto = parametrosUrl.toString();
  window.history.replaceState(null, '', window.location.pathname + (resto ? `?${resto}` : ''));
}

function initUser(u) {
  const initials = [u.nombre, u.apellido].filter(Boolean).map(w => w[0]).join('').toUpperCase() || '?';
  document.getElementById('user-avatar').textContent = initials;
  document.getElementById('user-name').textContent = u.nombre ?? '';
  document.getElementById('user-apellido').textContent = u.apellido ?? '';
  document.getElementById('user-rol').textContent = u.rol ?? (u.modo === 'estudiante' ? 'Estudiante' : 'Sin rol asignado');
  document.getElementById('welcome-heading').textContent = `Hola, ${[u.nombre, u.apellido].filter(Boolean).join(' ')}`;
}

async function buildMenu(opciones) {
  await precargarIconos(opciones.map(o => o.icono));
  const nav = document.getElementById('sidebar-nav');
  renderNavMenu(nav, opciones, window.location.pathname);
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

document.getElementById('btn-actualizar-contrasena').addEventListener('click', () => {
  sessionStorage.removeItem('fromLogin');
  sessionStorage.setItem('fromMain', '1');
  window.location.href = '/views/actualizar-contrasena/actualizar-contrasena.html';
});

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
    if (redirigirSiSesionInvalida(meRes.status) || redirigirSiSesionInvalida(opRes.status)) return;

    const meData = await meRes.json();
    const opData = await opRes.json();

    if (meData.ok) {
      initUser(meData.usuario);
      saveSession({ ...session, ...meData.usuario });
      configurarCambioIdentidad(session, meData.usuario);
    }
    buildMenu(opData.ok ? opData.opciones : []);
  } catch {
    document.getElementById('sidebar-nav').innerHTML =
      '<div class="empty-menu"><span>Error al cargar</span></div>';
  }
}

init();
