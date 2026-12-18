import { checkAuth, apiCall, logout, showToast, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

async function cargarDashboard() {
  try {
    const d = await apiCall('GET', '/api/dashboard');
    document.getElementById('stat-usuarios').textContent = d.total_usuarios ?? 0;
    document.getElementById('stat-proyectos').textContent = d.total_proyectos ?? 0;
    document.getElementById('stat-bloques').textContent = d.total_bloques ?? 0;
    document.getElementById('stat-promedio').textContent = (d.promedio_progreso ?? 0) + '%';

    const progEl = document.getElementById('progreso-proyectos');
    if (!d.progreso_por_proyecto?.length) {
      progEl.innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;padding:16px">Sin datos de proyectos.</p>';
    } else {
      progEl.innerHTML = d.progreso_por_proyecto.map(p => `
        <div style="margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;margin-bottom:6px;font-size:.875rem">
            <span>${esc(p.nombre)}</span>
            <span style="color:var(--fg-muted)">${p.promedio}%</span>
          </div>
          <div class="progress-bar" style="height:10px"><div class="progress-fill" style="width:${p.promedio}%"></div></div>
        </div>`).join('');
    }

    const tbody = document.getElementById('tabla-progreso-usuarios');
    if (!d.usuarios_recientes?.length) {
      tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--fg-muted)">Sin datos.</td></tr>';
    } else {
      tbody.innerHTML = d.usuarios_recientes.map(u => `
        <tr>
          <td data-label="Estudiante">${esc([u.nombre, u.apellido].filter(Boolean).join(' '))}</td>
          <td data-label="Login">${esc(u.login)}</td>
          <td data-label="Proyecto">${esc(u.proyecto_nombre || '-')}</td>
          <td data-label="Progreso">
            <div style="display:flex;align-items:center;gap:6px">
              <div class="progress-bar" style="width:80px"><div class="progress-fill" style="width:${u.progreso}%"></div></div>
              <span style="font-size:.8rem">${u.progreso}%</span>
            </div>
          </td>
        </tr>`).join('');
    }
  } catch (e) { showToast(e.message, 'error'); }
}

cargarDashboard();
activarTablaResponsiva(document.getElementById('tabla-progreso-usuarios').closest('.table-wrap'));
