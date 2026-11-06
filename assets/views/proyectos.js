import { checkAuth, apiCall, logout, showToast, showConfirm } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

let proyectos = [];
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function filtrarYRender() {
  const q = document.getElementById('busqueda-proyectos').value.toLowerCase();
  const activoF = document.getElementById('filtro-activo-proyecto').value;
  const lista = proyectos.filter(p => {
    if (activoF !== '' && String(p.activo ? 1 : 0) !== activoF) return false;
    if (q && !p.nombre.toLowerCase().includes(q) && !(p.descripcion || '').toLowerCase().includes(q)) return false;
    return true;
  });
  document.getElementById('tabla-proyectos').innerHTML = lista.map(p => `
    <tr>
      <td style="color:var(--fg-muted);font-size:.85rem">${p.id}</td>
      <td><strong>${esc(p.nombre)}</strong></td>
      <td style="color:var(--fg-muted)">${esc(p.descripcion || '-')}</td>
      <td><span class="badge ${p.activo ? 'badge-success' : 'badge-danger'}">${p.activo ? 'Activo' : 'Inactivo'}</span></td>
      <td style="white-space:nowrap;text-align:right">
        <div style="display:inline-flex;gap:6px">
          <button class="btn-icon" title="Editar" onclick="editarProyecto(${p.id})">
            <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" title="Eliminar" onclick="eliminarProyecto(${p.id},'${esc(p.nombre)}')">
            <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div>
      </td>
    </tr>`).join('');
}

async function cargarProyectos() {
  try { const d = await apiCall('GET', '/api/projects'); proyectos = d.proyectos; filtrarYRender(); }
  catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-proyectos').addEventListener('input', filtrarYRender);
document.getElementById('filtro-activo-proyecto').addEventListener('change', filtrarYRender);

document.getElementById('btn-nuevo-proyecto').addEventListener('click', () => {
  document.getElementById('proyecto-id').value = '';
  document.getElementById('form-proyecto').reset();
  document.getElementById('p-activo').checked = true;
  document.getElementById('modal-proyecto-titulo').textContent = 'Nuevo proyecto';
  document.getElementById('modal-proyecto').classList.remove('hidden');
  setTimeout(() => document.getElementById('p-nombre').focus(), 50);
});
document.getElementById('btn-cancelar-proyecto').addEventListener('click', () => document.getElementById('modal-proyecto').classList.add('hidden'));

document.getElementById('form-proyecto').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('proyecto-id').value;
  const payload = { nombre: document.getElementById('p-nombre').value, descripcion: document.getElementById('p-descripcion').value, activo: document.getElementById('p-activo').checked };
  try {
    if (id) await apiCall('PUT', `/api/projects/${id}`, payload);
    else await apiCall('POST', '/api/projects', payload);
    document.getElementById('modal-proyecto').classList.add('hidden');
    showToast(id ? 'Proyecto actualizado' : 'Proyecto creado', 'ok');
    cargarProyectos();
  } catch (err) { showToast(err.message, 'error'); }
});

window.editarProyecto = (id) => {
  const p = proyectos.find(x => x.id === id);
  if (!p) return;
  document.getElementById('proyecto-id').value = p.id;
  document.getElementById('p-nombre').value = p.nombre;
  document.getElementById('p-descripcion').value = p.descripcion || '';
  document.getElementById('p-activo').checked = !!p.activo;
  document.getElementById('modal-proyecto-titulo').textContent = 'Editar proyecto';
  document.getElementById('modal-proyecto').classList.remove('hidden');
  setTimeout(() => document.getElementById('p-nombre').focus(), 50);
};

window.eliminarProyecto = (id, nombre) => {
  showConfirm(`Eliminar proyecto "${nombre}"?`, async () => {
    try { await apiCall('DELETE', `/api/projects/${id}`); showToast('Proyecto eliminado', 'ok'); cargarProyectos(); }
    catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
};

cargarProyectos();
