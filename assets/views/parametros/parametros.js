import { checkAuth, apiCall, logout, showToast, cargarMisAcciones, actualizarBotonAccion } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { EDITAR: 'GEN_PARAM_EDIT' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

const CHEVRON_SVG = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>';
const EYE_OPEN_SVG = '<svg class="eye-open" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_CLOSED_SVG = '<svg class="eye-closed hidden" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>';

// Estructura genérica: cada cuadro agrupa un título y sus campos. Para agregar
// un parámetro nuevo basta con sumar una entrada aquí; nada más del archivo
// necesita cambiar.
const CUADROS = [
  {
    titulo: 'Seguridad',
    campos: [
      { tipo: 'numero', nombre: 'tiempo_inactividad', etiqueta: 'Tiempo de inactividad (minutos)' },
    ],
  },
  {
    titulo: 'Envío de correos',
    // Oculto hasta que el envío de correos esté implementado: el cuadro se
    // deja completo (sin borrar) para reactivarlo quitando esta bandera.
    oculto: true,
    campos: [
      { tipo: 'texto', nombre: 'smtp_servidor', etiqueta: 'Servidor' },
      { tipo: 'texto', nombre: 'smtp_usuario', etiqueta: 'Usuario' },
      { tipo: 'password', nombre: 'smtp_password', etiqueta: 'Password' },
      { tipo: 'password_confirmar', nombre: 'smtp_password', etiqueta: 'Confirmar' },
      { tipo: 'texto', nombre: 'smtp_dominio', etiqueta: 'Dominio' },
      { tipo: 'numero', nombre: 'smtp_puerto', etiqueta: 'Puerto' },
      { tipo: 'si_no', nombre: 'smtp_requiere_ssl', etiqueta: 'Requiere SSL' },
    ],
  },
];

function campoId(campo) {
  return campo.tipo === 'password_confirmar' ? `p-${campo.nombre}-confirmar` : `p-${campo.nombre}`;
}

function renderCampo(campo) {
  const id = campoId(campo);
  if (campo.tipo === 'texto') {
    return `<div class="form-group"><label>${esc(campo.etiqueta)}</label><input type="text" id="${id}" data-parametro="${campo.nombre}"></div>`;
  }
  if (campo.tipo === 'numero') {
    return `<div class="form-group"><label>${esc(campo.etiqueta)}</label><input type="text" inputmode="numeric" id="${id}" data-parametro="${campo.nombre}" data-numero></div>`;
  }
  if (campo.tipo === 'password' || campo.tipo === 'password_confirmar') {
    const dataAttr = campo.tipo === 'password' ? `data-parametro="${campo.nombre}"` : `data-confirma="${campo.nombre}"`;
    return `<div class="form-group"><label>${esc(campo.etiqueta)}</label>
      <div class="password-wrapper">
        <input type="password" id="${id}" ${dataAttr} autocomplete="new-password">
        <button type="button" class="toggle-password" data-target="${id}" aria-label="Mostrar contraseña">${EYE_OPEN_SVG}${EYE_CLOSED_SVG}</button>
      </div>
    </div>`;
  }
  if (campo.tipo === 'si_no') {
    return `<div class="form-group"><label>${esc(campo.etiqueta)}</label>
      <label class="status-toggle"><input type="checkbox" id="${id}" data-parametro="${campo.nombre}"><span class="toggle-track"></span><span data-texto-si-no>No</span></label>
    </div>`;
  }
  return '';
}

function renderCuadro(cuadro) {
  return `
    <div class="card parametro-cuadro">
      <div class="parametro-cuadro-titulo">
        <h3 class="wizard-paso-titulo">${esc(cuadro.titulo)}</h3>
        ${CHEVRON_SVG}
      </div>
      <div class="parametro-cuadro-body">
        ${cuadro.campos.map(renderCampo).join('')}
      </div>
    </div>`;
}

function initColapsables() {
  document.querySelectorAll('.parametro-cuadro-titulo').forEach(titulo => {
    titulo.addEventListener('click', () => {
      titulo.classList.toggle('colapsado');
      titulo.nextElementSibling.classList.toggle('hidden');
    });
  });
}

function initTogglePassword() {
  document.querySelectorAll('.toggle-password').forEach(btn => {
    btn.addEventListener('click', () => {
      const input = document.getElementById(btn.dataset.target);
      const isHidden = input.type === 'password';
      input.type = isHidden ? 'text' : 'password';
      btn.querySelector('.eye-open').classList.toggle('hidden', isHidden);
      btn.querySelector('.eye-closed').classList.toggle('hidden', !isHidden);
    });
  });
}

function initSiNo() {
  document.querySelectorAll('.status-toggle input[type=checkbox]').forEach(cb => {
    cb.addEventListener('change', () => {
      cb.parentElement.querySelector('[data-texto-si-no]').textContent = cb.checked ? 'Sí' : 'No';
    });
  });
}

function initSoloNumeros() {
  document.querySelectorAll('[data-numero]').forEach(input => {
    input.addEventListener('input', () => { input.value = input.value.replace(/[^0-9]/g, ''); });
  });
}

function aplicarValores(parametros) {
  document.querySelectorAll('[data-parametro]').forEach(el => {
    const valor = parametros[el.dataset.parametro];
    if (valor === undefined) return;
    if (el.type === 'checkbox') {
      el.checked = valor === '1';
      el.parentElement.querySelector('[data-texto-si-no]').textContent = el.checked ? 'Sí' : 'No';
    } else if (el.type !== 'password') {
      el.value = valor;
    }
  });
}

async function cargarParametros() {
  try {
    const d = await apiCall('GET', '/api/parametros');
    aplicarValores(d.parametros ?? {});
  } catch (e) { showToast(e.message, 'error'); }
}

function recolectarValores() {
  const parametros = {};
  document.querySelectorAll('[data-parametro]').forEach(el => {
    parametros[el.dataset.parametro] = el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value.trim();
  });
  return parametros;
}

function validarConfirmaciones() {
  for (const confirmaEl of document.querySelectorAll('[data-confirma]')) {
    const original = document.querySelector(`[data-parametro="${confirmaEl.dataset.confirma}"]`);
    if (!original) continue;
    if ((original.value || confirmaEl.value) && original.value !== confirmaEl.value) return false;
  }
  return true;
}

// Siempre requerido: un valor vacío o 0 desactivaba el cierre por inactividad
// para todo el sitio, sin ninguna advertencia. Rango 1-99 minutos.
function validarTiempoInactividad() {
  const valor = document.getElementById('p-tiempo_inactividad').value.trim();
  if (!valor) return 'El tiempo de inactividad es requerido';
  const n = Number(valor);
  if (n < 1 || n > 99) return 'El tiempo de inactividad debe estar entre 1 y 99 minutos';
  return null;
}

document.getElementById('btn-guardar-parametros').addEventListener('click', async () => {
  if (!tienePermiso(ACCION.EDITAR)) { avisarSinPermiso(); return; }
  if (!validarConfirmaciones()) { showToast('Las contraseñas no coinciden', 'warn'); return; }
  const errorTiempo = validarTiempoInactividad();
  if (errorTiempo) { showToast(errorTiempo, 'warn'); return; }
  try {
    await apiCall('POST', '/api/parametros', { parametros: recolectarValores() });
    showToast('Los parámetros se guardaron correctamente', 'ok');
  } catch (err) { showToast(err.message, 'warn'); }
});

document.getElementById('grupos-parametros').innerHTML = CUADROS.filter(c => !c.oculto).map(renderCuadro).join('');
initColapsables();
initTogglePassword();
initSiNo();
initSoloNumeros();

(async () => {
  ({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
  actualizarBotonAccion('btn-guardar-parametros', accionActiva(ACCION.EDITAR), tienePermiso(ACCION.EDITAR));
  cargarParametros();
})();
