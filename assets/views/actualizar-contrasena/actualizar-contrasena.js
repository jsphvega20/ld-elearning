import { getSession, saveSession, showToast, logout } from '/assets/app.js';

const session = getSession();
if (!session) { window.location.href = '/'; }
if (session && !session.cambiar_contrasena) { window.location.href = '/views/main/main.html'; }

document.getElementById('btn-cancelar').addEventListener('click', () => { logout(); });

const inputNueva = document.getElementById('password-nueva');
const fill = document.getElementById('strength-fill');
const label = document.getElementById('strength-label');

function checkReqs(val) {
  return {
    len: val.length >= 8,
    upper: /[A-Z]/.test(val),
    num: /[0-9]/.test(val),
    special: /[^A-Za-z0-9]/.test(val),
  };
}

inputNueva.addEventListener('input', () => {
  const val = inputNueva.value;
  const reqs = checkReqs(val);
  const met = Object.values(reqs).filter(Boolean).length;
  document.querySelectorAll('#req-list li').forEach(li => {
    li.classList.toggle('met', reqs[li.dataset.req]);
  });
  const pct = (met / 4) * 100;
  const colors = ['', '#e74c3c', '#e67e22', '#f1c40f', '#2ecc71'];
  const labels = ['', 'Muy débil', 'Débil', 'Aceptable', 'Fuerte'];
  fill.style.width = pct + '%';
  fill.style.background = colors[met] || '';
  label.textContent = val ? labels[met] : 'Ingrese una contraseña';
});

function showError(msg, tipo = 'warn') { showToast(msg, tipo); }

document.getElementById('form-cambio').addEventListener('submit', async e => {
  e.preventDefault();
  const nueva = document.getElementById('password-nueva').value;
  const confirmar = document.getElementById('password-confirmar').value;
  const actual = document.getElementById('password-actual').value;

  if (!actual) { showError('La contraseña actual es requerida'); return; }
  if (!nueva) { showError('La nueva contraseña es requerida'); return; }
  if (!confirmar) { showError('Confirmar la contraseña es requerido'); return; }

  const reqs = checkReqs(nueva);
  if (!reqs.len) { showError('La contraseña debe tener al menos 8 caracteres'); return; }
  if (!reqs.upper || !reqs.num || !reqs.special) {
    showError('La contraseña debe incluir una mayúscula, un número y un carácter especial');
    return;
  }
  if (nueva !== confirmar) { showError('Las contraseñas no coinciden'); return; }

  const btn = document.getElementById('btn-cambiar');
  btn.disabled = true; btn.textContent = 'Guardando...';

  try {
    const body = { password_nueva: nueva, password_actual: actual };
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${session.token}` },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!data.ok) { showError(data.error || 'Error al cambiar'); return; }
    saveSession({ ...session, cambiar_contrasena: false });
    window.location.href = '/views/main/main.html';
  } catch { showError('Error de conexión', 'error'); }
  finally { btn.disabled = false; btn.textContent = 'Cambiar Contraseña'; }
});
