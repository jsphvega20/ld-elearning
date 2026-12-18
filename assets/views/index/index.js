import { saveSession, getSession, clearSession, showToast } from '/assets/app.js';

const existing = getSession();
if (existing && !existing.cambiar_contrasena) {
  irADestino(existing.destino);
}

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

// Credenciales retenidas solo en memoria mientras se muestra la elección de
// identidad (cuenta coordinador + estudiante a la vez). Nunca se persisten: un
// refresh de la página las borra y vuelve a pedirlas.
let credencialesPendientes = null;

function finalizarLogin(data) {
  saveSession({ token: data.token, ...data.usuario });
  if (data.usuario.cambiar_contrasena) {
    sessionStorage.removeItem('fromMain');
    sessionStorage.setItem('fromLogin', '1');
    window.location.href = '/views/actualizar-contrasena/actualizar-contrasena.html';
  } else {
    irADestino(data.usuario.destino);
  }
}

async function doLogin(payload, btn, textoCargando) {
  clearError();
  btn.disabled = true;
  const textoOriginal = btn.textContent;
  btn.textContent = textoCargando;
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!data.ok) { showError(data.error || 'Error al ingresar', 'error'); return; }
    if (data.requiereEleccion) {
      credencialesPendientes = payload;
      mostrarEleccionIdentidad();
      return;
    }
    finalizarLogin(data);
  } catch {
    showError('No se pudo conectar con el servidor', 'error');
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}

document.getElementById('form-ingreso').addEventListener('submit', async e => {
  e.preventDefault();
  const usuario = document.getElementById('usuario').value.trim();
  const password = document.getElementById('password').value;
  if (!usuario) { showError('El usuario es requerido'); return; }
  if (!password) { showError('La contraseña es requerida'); return; }
  await doLogin(
    { usuario, password },
    document.getElementById('btn-ingresar'),
    'Ingresando...'
  );
});

function irADestino(destino) {
  window.location.href = destino || '/views/main/main.html';
}

// ============================================================
// Elección de identidad (cuenta coordinador + estudiante a la vez)
// ============================================================
const modalIdentidad = document.getElementById('modal-identidad');

function mostrarEleccionIdentidad() {
  modalIdentidad.querySelectorAll('.identidad-opcion').forEach(b => b.classList.remove('activo'));
  modalIdentidad.classList.remove('hidden');
}

modalIdentidad.querySelectorAll('.identidad-opcion').forEach(boton => {
  boton.addEventListener('click', async () => {
    if (!credencialesPendientes) return;
    modalIdentidad.querySelectorAll('.identidad-opcion').forEach(b => b.classList.toggle('activo', b === boton));
    await doLogin({ ...credencialesPendientes, modo: boton.dataset.modo }, boton, 'Ingresando...');
  });
});
