import { checkAuth, apiCall, logout, showToast, renderPaginador, renderConteoResultados, paginarPorAltura, proyectosPermitidos, marcarSinProyectosAsignados, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

let bloques = [], proyectos = [], proyectosCargados = false;
let paginaActual = 1;
function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function filaBloque(b) {
  return `
    <tr data-id="${b.id}">
      <td data-label="ID" style="color:var(--fg-muted);font-size:.85rem">${b.id}</td>
      <td data-label="Título"><strong>${esc(b.titulo)}</strong></td>
      <td data-label="Grupo" style="color:var(--fg-muted)">${esc(b.grupo_nombre || '-')}</td>
      <td data-label="Orden" class="text-center" style="color:var(--fg-muted)">${b.orden ?? 0}</td>
      <td data-label="Habilitado">
        <label class="status-toggle">
          <input type="checkbox" class="chk-habilitado" data-id="${b.id}" ${b.habilitado ? 'checked' : ''}>
          <span class="toggle-track"></span>
          <span>${b.habilitado ? 'Sí' : 'No'}</span>
        </label>
      </td>
    </tr>`;
}

function filtrarYRender() {
  const selF = document.getElementById('filtro-proyecto-control');
  const proyF = selF.value;
  const tbody = document.getElementById('tabla-control-bloques');
  if (!proyF) {
    const mensaje = selF.disabled ? 'Sin proyectos asignados' : 'Selecciona un proyecto para ver sus bloques';
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--fg-muted)">${mensaje}</td></tr>`;
    document.getElementById('paginador-control-bloques').innerHTML = '';
    renderConteoResultados(document.getElementById('conteo-control-bloques'), 0);
    return;
  }

  const q = document.getElementById('busqueda-control-bloques').value.trim().toLowerCase();
  const estadoF = document.getElementById('filtro-estado-control').value;
  const lista = bloques.filter(b => {
    if (String(b.proyecto_id) !== proyF) return false;
    if (q && !b.titulo.toLowerCase().includes(q)) return false;
    if (estadoF !== '' && String(b.habilitado ? 1 : 0) !== estadoF) return false;
    return true;
  });
  renderConteoResultados(document.getElementById('conteo-control-bloques'), lista.length);

  let totalPaginas = 1;
  if (lista.length) {
    ({ totalPaginas, paginaActual } = paginarPorAltura(tbody, lista, filaBloque, paginaActual));
  } else {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--fg-muted)">No hay bloques para este proyecto</td></tr>';
  }
  renderPaginador(document.getElementById('paginador-control-bloques'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });

  tbody.querySelectorAll('.chk-habilitado').forEach(chk => {
    chk.addEventListener('change', async () => {
      const id = Number(chk.dataset.id);
      const habilitado = chk.checked;
      chk.disabled = true;
      try {
        await apiCall('PUT', `/api/blocks/${id}/habilitar`, { habilitado });
        const b = bloques.find(x => x.id === id);
        if (b) b.habilitado = habilitado ? 1 : 0;
        showToast('Bloque actualizado correctamente', 'ok');
        filtrarYRender();
      } catch (e) {
        showToast(e.message || 'No se pudo actualizar el bloque, revisa tu conexión', 'error');
        chk.checked = !habilitado;
        chk.disabled = false;
      }
    });
  });
}

async function cargarProyectos() {
  if (!proyectosCargados) {
    const selF = document.getElementById('filtro-proyecto-control');
    const valorAnterior = selF.value;

    const d = await apiCall('GET', '/api/projects');
    proyectos = proyectosPermitidos(session, d.proyectos.filter(p => p.activo)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    proyectosCargados = true;

    if (!marcarSinProyectosAsignados(selF, session, proyectos)) {
      selF.innerHTML = '<option value="">Sin proyecto</option>';
      proyectos.forEach(p => {
        selF.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`;
      });
      if (valorAnterior) selF.value = valorAnterior;
    }
  }
}

document.getElementById('filtro-proyecto-control').addEventListener('change', () => {
  paginaActual = 1;
  filtrarYRender();
});
document.getElementById('filtro-estado-control').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('busqueda-control-bloques').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });

async function cargarContenido() {
  try {
    await cargarProyectos();
    const d = await apiCall('GET', '/api/blocks');
    bloques = (d.bloques ?? []).sort((a, b) => (a.orden - b.orden) || a.titulo.localeCompare(b.titulo, 'es') || a.id - b.id);
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

cargarContenido();
activarTablaResponsiva(document.getElementById('tabla-control-bloques').closest('.table-wrap'));
