import { saveSession, getSession, clearSession, showToast } from '/assets/app.js';

const existing = getSession();
if (existing && !existing.cambiar_contrasena) {
  redirectByRole(existing.rol, existing.rolId);
}

document.querySelectorAll('.tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    const which = tab.dataset.tab;
    document.getElementById('form-ingreso').classList.toggle('hidden', which !== 'ingreso');
    document.getElementById('form-admin').classList.toggle('hidden', which !== 'admin');
    clearError();
  });
});

document.querySelectorAll('.toggle-password').forEach(btn => {
  btn.addEventListener('click', () => {
    const input = document.getElementById(btn.dataset.target);
    const isHidden = input.type === 'password';
    input.type = isHidden ? 'text' : 'password';
    btn.querySelector('.eye-open').classList.toggle('hidden', isHidden);
    btn.querySelector('.eye-closed').classList.toggle('hidden', !isHidden);
  });
});

function clearError() {}
function showError(msg, tipo = 'warn') { showToast(msg, tipo); }

async function doLogin(payload, btn) {
  clearError();
  btn.disabled = true;
  btn.textContent = 'Ingresando...';
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!data.ok) { showError(data.error || 'Error al ingresar', 'error'); return; }
    saveSession({ token: data.token, ...data.usuario });
    if (data.usuario.cambiar_contrasena) {
      sessionStorage.removeItem('fromMain');
      sessionStorage.setItem('fromLogin', '1');
      window.location.href = '/views/actualizar-contrasena/actualizar-contrasena.html';
    } else {
      redirectByRole(data.usuario.rol, data.usuario.rolId);
    }
  } catch {
    showError('No se pudo conectar con el servidor', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Ingresar';
  }
}

document.getElementById('form-ingreso').addEventListener('submit', async e => {
  e.preventDefault();
  const correo = document.getElementById('correo').value.trim();
  const password = document.getElementById('password').value;
  if (!correo) { showError('El correo electrónico es requerido'); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) { showError('Ingresa un correo electrónico válido'); return; }
  if (!password) { showError('La contraseña es requerida'); return; }
  await doLogin(
    { correo, password },
    document.getElementById('btn-ingresar')
  );
});

document.getElementById('form-admin').addEventListener('submit', async e => {
  e.preventDefault();
  const usuario = document.getElementById('usuario').value.trim();
  const password = document.getElementById('password-admin').value;
  if (!usuario) { showError('El usuario es requerido'); return; }
  if (!password) { showError('La contraseña es requerida'); return; }
  await doLogin({ usuario, password }, document.getElementById('btn-admin'));
});

function redirectByRole(rol, rolId) {
  window.location.href = '/views/main/main.html';
}
