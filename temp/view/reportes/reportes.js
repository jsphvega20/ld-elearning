import { checkAuth, apiCall, logout, showToast } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

async function cargarFiltros() {
  try {
    const d = await apiCall('GET', '/api/projects');
    const sel = document.getElementById('reporte-proyecto');
    sel.innerHTML = '<option value="">Todos</option>';
    d.proyectos.forEach(p => { sel.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`; });
  } catch {}
}

async function generarReporte() {
  const proyId = document.getElementById('reporte-proyecto').value;
  const activo = document.getElementById('reporte-activo').value;
  let url = '/api/reporte-progreso?';
  if (proyId) url += `proyecto_id=${proyId}&`;
  if (activo !== '') url += `activo=${activo}&`;
  const card = document.querySelector('.card');
  const placeholder = document.getElementById('reporte-placeholder');
  try {
    const d = await apiCall('GET', url);
    const lista = d.usuarios ?? [];
    placeholder.style.display = 'none';
    card.style.display = '';
    const tbody = document.getElementById('tabla-reporte');
    if (!lista.length) {
      tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--fg-muted);padding:24px">Sin resultados con los filtros seleccionados.</td></tr>';
      return;
    }
    tbody.innerHTML = lista.map(u => `
      <tr>
        <td>${esc(u.nombre)}</td>
        <td style="font-family:monospace;font-size:.85rem">${esc(u.login || '-')}</td>
        <td><span class="badge badge-info">${esc(u.rol || '-')}</span></td>
        <td>${esc(u.proyecto_nombre || '-')}</td>
        <td>
          <div style="display:flex;align-items:center;gap:6px">
            <div class="progress-bar" style="width:80px"><div class="progress-fill" style="width:${u.progreso}%"></div></div>
            <span style="font-size:.8rem">${u.progreso}%</span>
          </div>
        </td>
        <td><span class="badge ${u.activo ? 'badge-success' : 'badge-danger'}">${u.activo ? 'Activo' : 'Inactivo'}</span></td>
      </tr>`).join('');
  } catch (e) { showToast(e.message, 'error'); }
}

document.querySelector('.card').style.display = 'none';
document.getElementById('btn-generar-reporte').addEventListener('click', generarReporte);

cargarFiltros();
