import { checkAuth, apiCall, logout, showToast, renderPaginador, paginarPorAltura, renderConteoResultados, proyectosPermitidos, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

let usuarios = [];
let paginaActual = 1;

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function filaReporte(u) {
  return `
    <tr>
      <td data-label="Nombre">${esc(u.nombre)}</td>
      <td data-label="Login" style="font-family:monospace;font-size:.85rem">${esc(u.login || '-')}</td>
      <td data-label="Rol"><span class="badge badge-info">${esc(u.rol || '-')}</span></td>
      <td data-label="Proyecto">${esc(u.proyecto_nombre || '-')}</td>
      <td data-label="Progreso">
        <div style="display:flex;align-items:center;gap:6px">
          <div class="progress-bar" style="width:80px"><div class="progress-fill" style="width:${u.progreso}%"></div></div>
          <span style="font-size:.8rem">${u.progreso}%</span>
        </div>
      </td>
      <td data-label="Estado"><span class="badge ${u.activo ? 'badge-success' : 'badge-danger'}">${u.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function render() {
  const tbody = document.getElementById('tabla-reporte');
  renderConteoResultados(document.getElementById('conteo-reporte'), usuarios.length);
  let totalPaginas = 1;
  if (usuarios.length) {
    ({ totalPaginas, paginaActual } = paginarPorAltura(tbody, usuarios, filaReporte, paginaActual));
  } else {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--fg-muted);padding:24px">Sin resultados con los filtros seleccionados.</td></tr>';
  }
  renderPaginador(document.getElementById('paginador-reporte'), totalPaginas, paginaActual, p => { paginaActual = p; render(); });
}

async function cargarReporte() {
  const proyId = document.getElementById('reporte-proyecto').value;
  const activo = document.getElementById('reporte-activo').value;
  let url = '/api/reporte-progreso?';
  if (proyId) url += `proyecto_id=${proyId}&`;
  if (activo !== '') url += `activo=${activo}&`;
  try {
    const d = await apiCall('GET', url);
    usuarios = d.usuarios ?? [];
    paginaActual = 1;
    render();
  } catch (e) { showToast(e.message, 'error'); }
}

async function cargarFiltros() {
  try {
    const d = await apiCall('GET', '/api/projects');
    const sel = document.getElementById('reporte-proyecto');
    proyectosPermitidos(session, (d.proyectos ?? []).filter(p => p.activo))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      .forEach(p => {
        sel.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`;
      });
  } catch { /* el combo de proyectos queda en "Todos" si falla */ }
}

document.getElementById('reporte-proyecto').addEventListener('change', () => { paginaActual = 1; cargarReporte(); });
document.getElementById('reporte-activo').addEventListener('change', () => { paginaActual = 1; cargarReporte(); });

(async () => {
  await cargarFiltros();
  cargarReporte();
  activarTablaResponsiva(document.getElementById('tabla-reporte').closest('.table-wrap'));
})();
