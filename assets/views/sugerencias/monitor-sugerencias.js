import { checkAuth, apiCall, logout, showToast, renderPaginador, paginarPorAltura, cargarMisAcciones } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const OPCION_ID = 20; // Monitor de Sugerencias
const ACCION = { ATENDER: 26 };
let misAcciones = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }

let sugerencias = [];
let paginaActual = 1;

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function formatearFecha(f) {
  if (!f) return '-';
  const d = new Date(String(f).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return f;
  return d.toLocaleString('es-CR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function filaSugerencia(s) {
  return `
    <tr data-id="${s.id}">
      <td>${esc(s.login)}</td>
      <td>${esc(s.titulo)}</td>
      <td style="color:var(--fg-muted)">${formatearFecha(s.creado_en)}</td>
      <td>
        <label class="status-toggle">
          <input type="checkbox" class="chk-atendido" data-id="${s.id}" ${s.atendido ? 'checked' : ''} ${tienePermiso(ACCION.ATENDER) ? '' : 'disabled'}>
          <span class="toggle-track"></span>
          <span>${s.atendido ? 'Atendida' : 'Sin atender'}</span>
        </label>
      </td>
      <td><button class="btn-icon btn-detalle-sugerencia" data-id="${s.id}" title="Ver detalle">
        <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z"/><circle cx="12" cy="12" r="3"/></svg>
      </button></td>
    </tr>`;
}

function filtrarYRender() {
  const q = document.getElementById('busqueda-sugerencia').value.trim().toLowerCase();
  const estadoF = document.getElementById('filtro-estado-sugerencia').value;
  const lista = sugerencias.filter(s => {
    if (q && !s.titulo.toLowerCase().includes(q)) return false;
    if (estadoF !== '' && String(s.atendido) !== estadoF) return false;
    return true;
  });

  const tbody = document.getElementById('tabla-sugerencias');
  if (!lista.length) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--fg-muted)">No se encontraron sugerencias</td></tr>';
    document.getElementById('paginador-sugerencias').innerHTML = '';
    return;
  }

  const { totalPaginas, paginaActual: pa } = paginarPorAltura(tbody, lista, filaSugerencia, paginaActual);
  paginaActual = pa;
  renderPaginador(document.getElementById('paginador-sugerencias'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });

  tbody.querySelectorAll('.chk-atendido').forEach(chk => {
    chk.addEventListener('change', async () => {
      const id = Number(chk.dataset.id);
      const atendido = chk.checked;
      chk.disabled = true;
      try {
        await apiCall('PUT', `/api/sugerencias/${id}`, { atendido });
        const s = sugerencias.find(x => x.id === id);
        if (s) s.atendido = atendido;
        chk.nextElementSibling.nextElementSibling.textContent = atendido ? 'Atendida' : 'Sin atender';
      } catch (e) {
        showToast(e.message, 'error');
        chk.checked = !atendido;
      } finally {
        chk.disabled = !tienePermiso(ACCION.ATENDER);
      }
    });
  });

  tbody.querySelectorAll('.btn-detalle-sugerencia').forEach(btn => {
    btn.addEventListener('click', () => {
      const s = sugerencias.find(x => x.id === Number(btn.dataset.id));
      if (!s) return;
      document.getElementById('detalle-sugerencia-titulo').textContent = s.titulo;
      document.getElementById('detalle-sugerencia-meta').textContent = `${s.login} — ${formatearFecha(s.creado_en)}`;
      document.getElementById('detalle-sugerencia-comentario').textContent = s.comentario;
      document.getElementById('modal-detalle-sugerencia').classList.remove('hidden');
    });
  });
}

document.getElementById('btn-cerrar-detalle-sugerencia').addEventListener('click', () => {
  document.getElementById('modal-detalle-sugerencia').classList.add('hidden');
});

document.getElementById('busqueda-sugerencia').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-estado-sugerencia').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });

async function cargarSugerencias() {
  try {
    const d = await apiCall('GET', '/api/sugerencias');
    sugerencias = d.sugerencias ?? [];
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

(async () => {
  misAcciones = (await cargarMisAcciones())[OPCION_ID] ?? [];
  cargarSugerencias();
})();
