import { checkAuth, apiCall, logout, showToast, showConfirm } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

let roles = [];
let opcionesAsig = {};
let rolSeleccionadoId = null;

function actualizarToolbar() {
  const hay = rolSeleccionadoId != null;
  document.getElementById('btn-editar-rol').classList.toggle('inactivo', !hay);
  document.getElementById('btn-eliminar-rol').classList.toggle('inactivo', !hay);
}

function seleccionarFila(id) {
  rolSeleccionadoId = rolSeleccionadoId === id ? null : id;
  document.querySelectorAll('#tabla-roles tr').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', Number(tr.dataset.id) === rolSeleccionadoId);
  });
  actualizarToolbar();
}

function exigirSeleccion() {
  if (rolSeleccionadoId == null) { showToast('Selecciona un rol en la tabla primero', 'error'); return null; }
  return roles.find(r => r.id === rolSeleccionadoId) ?? null;
}

async function cargarFiltroOpciones() {
  try {
    const d = await apiCall('GET', '/api/opciones');
    const n2 = (d.opciones ?? []).filter(o => o.padre_id);
    const sel = document.getElementById('filtro-opciones-rol');
    n2.forEach(o => {
      const opt = document.createElement('option');
      opt.value = o.id;
      opt.textContent = o.nombre;
      sel.appendChild(opt);
    });
  } catch {}
}

function filtrarYRender() {
  const q = document.getElementById('busqueda-rol').value.toLowerCase();
  const activoF = document.getElementById('filtro-activo-rol').value;
  const opcionF = document.getElementById('filtro-opciones-rol').value;

  const lista = roles.filter(r => {
    if (activoF !== '' && String(r.activo ? 1 : 0) !== activoF) return false;
    if (q && !r.nombre.toLowerCase().includes(q)) return false;
    if (opcionF) {
      const asig = opcionesAsig[r.id] ?? new Set();
      if (!asig.has(Number(opcionF))) return false;
    }
    return true;
  });

  if (rolSeleccionadoId != null && !lista.some(r => r.id === rolSeleccionadoId)) rolSeleccionadoId = null;

  document.getElementById('tabla-roles').innerHTML = lista.map(r => `
    <tr class="fila-seleccionable${r.id === rolSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${r.id}" onclick="seleccionarFilaRol(${r.id})">
      <td style="color:var(--fg-muted);font-size:.85rem">${r.id}</td>
      <td><strong>${esc(r.nombre)}</strong></td>
      <td>${r.requiere_proyecto ? 'Si' : 'No'}</td>
      <td><span class="badge badge-neutral">${r.activo ? 'Activo' : 'Inactivo'}</span></td>
      <td style="text-align:right">
        <button class="btn-icon" title="Opciones de menu" onclick="event.stopPropagation(); abrirOpciones(${r.id},'${esc(r.nombre)}')">
          <svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
        </button>
      </td>
    </tr>`).join('');

  actualizarToolbar();
}

window.seleccionarFilaRol = seleccionarFila;

async function cargarRoles() {
  try {
    const d = await apiCall('GET', '/api/roles');
    roles = d.roles ?? [];
    await Promise.all(roles.map(async r => {
      try {
        const da = await apiCall('GET', `/api/opciones-x-rol?rol_id=${r.id}`);
        opcionesAsig[r.id] = new Set((da.asignaciones ?? []).map(a => a.opcion_id));
      } catch { opcionesAsig[r.id] = new Set(); }
    }));
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-rol').addEventListener('input', filtrarYRender);
document.getElementById('filtro-activo-rol').addEventListener('change', filtrarYRender);
document.getElementById('filtro-opciones-rol').addEventListener('change', filtrarYRender);

document.getElementById('r-activo').addEventListener('change', e => {
  document.getElementById('r-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});
document.getElementById('r-req-proyecto').addEventListener('change', e => {
  document.getElementById('r-req-proyecto-texto').textContent = e.target.checked ? 'Si requiere' : 'No requiere';
});

document.getElementById('btn-nuevo-rol').addEventListener('click', () => {
  document.getElementById('rol-id').value = '';
  document.getElementById('form-rol').reset();
  document.getElementById('r-activo').checked = true;
  document.getElementById('r-activo-texto').textContent = 'Activo';
  document.getElementById('r-req-proyecto').checked = true;
  document.getElementById('r-req-proyecto-texto').textContent = 'Si requiere';
  document.getElementById('btn-opciones-rol-modal').classList.add('inactivo');
  document.getElementById('modal-rol-titulo').textContent = 'Nuevo rol';
  document.getElementById('modal-rol').classList.remove('hidden');
  setTimeout(() => document.getElementById('r-nombre').focus(), 50);
});

document.getElementById('btn-cerrar-rol').addEventListener('click', () => document.getElementById('modal-rol').classList.add('hidden'));

document.getElementById('btn-opciones-rol-modal').addEventListener('click', () => {
  const id = document.getElementById('rol-id').value;
  if (!id) { showToast('Guarda el rol primero para asignarle opciones de menú', 'error'); return; }
  const nombre = document.getElementById('r-nombre').value;
  abrirOpciones(Number(id), nombre);
});

document.getElementById('btn-editar-rol').addEventListener('click', () => {
  const r = exigirSeleccion();
  if (r) editarRol(r.id);
});

document.getElementById('btn-eliminar-rol').addEventListener('click', () => {
  const r = exigirSeleccion();
  if (r) eliminarRol(r.id, r.nombre);
});

document.getElementById('form-rol').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('rol-id').value;
  const payload = {
    nombre: document.getElementById('r-nombre').value.trim(),
    activo: document.getElementById('r-activo').checked,
    requiere_proyecto: document.getElementById('r-req-proyecto').checked,
  };
  try {
    if (id) {
      await apiCall('PUT', `/api/roles/${id}`, payload);
      document.getElementById('modal-rol').classList.add('hidden');
      showToast('Rol actualizado', 'ok');
    } else {
      const r = await apiCall('POST', '/api/roles', payload);
      document.getElementById('rol-id').value = r.id;
      document.getElementById('modal-rol-titulo').textContent = 'Editar rol';
      document.getElementById('btn-opciones-rol-modal').classList.remove('inactivo');
      showToast('Rol creado', 'ok');
    }
    cargarRoles();
  } catch (err) { showToast(err.message, 'error'); }
});

function editarRol(id) {
  const r = roles.find(x => x.id === id);
  if (!r) return;
  document.getElementById('rol-id').value = r.id;
  document.getElementById('r-nombre').value = r.nombre;
  document.getElementById('r-activo').checked = !!r.activo;
  document.getElementById('r-activo-texto').textContent = r.activo ? 'Activo' : 'Inactivo';
  document.getElementById('r-req-proyecto').checked = !!r.requiere_proyecto;
  document.getElementById('r-req-proyecto-texto').textContent = r.requiere_proyecto ? 'Si requiere' : 'No requiere';
  document.getElementById('btn-opciones-rol-modal').classList.remove('inactivo');
  document.getElementById('modal-rol-titulo').textContent = 'Editar rol';
  document.getElementById('modal-rol').classList.remove('hidden');
  setTimeout(() => document.getElementById('r-nombre').focus(), 50);
}

function eliminarRol(id, nombre) {
  showConfirm(`Eliminar el rol "${nombre}"? Los usuarios asignados no se veran afectados.`, async () => {
    try {
      await apiCall('DELETE', `/api/roles/${id}`);
      showToast('Rol eliminado', 'ok');
      rolSeleccionadoId = null;
      cargarRoles();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

let rolOpcionesActivo = null;
let originalAsig = new Set();
let currentAsig = new Set();

function cerrarModalOpciones() {
  document.getElementById('modal-opciones').classList.add('hidden');
  rolOpcionesActivo = null;
}

document.getElementById('btn-cancelar-opciones').addEventListener('click', cerrarModalOpciones);

document.getElementById('btn-guardar-opciones').addEventListener('click', async () => {
  if (!rolOpcionesActivo) return;
  const btn = document.getElementById('btn-guardar-opciones');
  btn.disabled = true;
  try {
    const toAdd = [...currentAsig].filter(id => !originalAsig.has(id));
    const toRemove = [...originalAsig].filter(id => !currentAsig.has(id));
    await Promise.all([
      ...toAdd.map(id => apiCall('POST', '/api/opciones-x-rol', { rol_id: rolOpcionesActivo, opcion_id: id })),
      ...toRemove.map(id => apiCall('DELETE', '/api/opciones-x-rol', { rol_id: rolOpcionesActivo, opcion_id: id })),
    ]);
    opcionesAsig[rolOpcionesActivo] = new Set(currentAsig);
    showToast('Opciones guardadas', 'ok');
    cerrarModalOpciones();
    filtrarYRender();
  } catch (err) { showToast(err.message, 'error'); }
  finally { btn.disabled = false; }
});

window.abrirOpciones = async (rolId, rolNombre) => {
  rolOpcionesActivo = rolId;
  originalAsig = new Set();
  currentAsig = new Set();
  document.getElementById('modal-opciones-titulo').textContent = `Opciones: ${rolNombre}`;
  document.getElementById('lista-opciones').innerHTML = '<div style="text-align:center;padding:24px;color:var(--fg-muted);font-size:.875rem">Cargando...</div>';
  document.getElementById('modal-opciones').classList.remove('hidden');

  try {
    const [dOpc, dAsig] = await Promise.all([
      apiCall('GET', '/api/opciones'),
      apiCall('GET', `/api/opciones-x-rol?rol_id=${rolId}`),
    ]);

    const todasOpc = dOpc.opciones ?? [];
    const asignadas = new Set((dAsig.asignaciones ?? []).map(a => a.opcion_id));
    originalAsig = new Set(asignadas);
    currentAsig = new Set(asignadas);

    const n1Opc = todasOpc.filter(o => !o.padre_id);
    const n2Opc = todasOpc.filter(o => o.padre_id);
    const byGrupo = {};
    n2Opc.forEach(o => { (byGrupo[o.padre_id] ??= []).push(o); });

    const lista = document.getElementById('lista-opciones');
    lista.innerHTML = '';

    if (!n2Opc.length) {
      lista.innerHTML = '<div style="text-align:center;padding:24px;color:var(--fg-muted);font-size:.875rem">No hay opciones de menu configuradas.</div>';
      return;
    }

    n1Opc.forEach(g => {
      const hijos = byGrupo[g.id] ?? [];
      if (!hijos.length) return;

      const bloque = document.createElement('div');
      bloque.style.cssText = 'margin-bottom:10px;border:1px solid var(--border);border-radius:8px;overflow:hidden';

      const header = document.createElement('label');
      header.className = 'parent-check-label';
      const pCb = document.createElement('input');
      pCb.type = 'checkbox';
      pCb.style.cssText = 'width:16px;height:16px;flex-shrink:0';
      header.appendChild(pCb);
      const span = document.createElement('span');
      span.textContent = g.nombre;
      header.appendChild(span);
      bloque.appendChild(header);

      const hijosDiv = document.createElement('div');
      hijosDiv.style.cssText = 'padding:6px 10px';
      hijos.forEach(h => {
        const lbl = document.createElement('label');
        lbl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:6px;cursor:pointer';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.dataset.opcionId = h.id;
        cb.checked = asignadas.has(h.id);
        cb.style.cssText = 'width:16px;height:16px;flex-shrink:0';
        lbl.appendChild(cb);
        const t = document.createElement('span');
        t.style.fontSize = '.875rem';
        t.textContent = h.nombre;
        lbl.appendChild(t);
        hijosDiv.appendChild(lbl);
      });
      bloque.appendChild(hijosDiv);
      lista.appendChild(bloque);

      const children = () => hijosDiv.querySelectorAll('input[type=checkbox]');
      const updateParent = () => {
        const total = children().length;
        const checked = [...children()].filter(c => c.checked).length;
        pCb.indeterminate = checked > 0 && checked < total;
        pCb.checked = checked === total && total > 0;
      };
      updateParent();

      pCb.addEventListener('change', () => {
        children().forEach(c => {
          c.checked = pCb.checked;
          if (pCb.checked) currentAsig.add(Number(c.dataset.opcionId));
          else currentAsig.delete(Number(c.dataset.opcionId));
        });
      });

      children().forEach(c => {
        c.addEventListener('change', () => {
          if (c.checked) currentAsig.add(Number(c.dataset.opcionId));
          else currentAsig.delete(Number(c.dataset.opcionId));
          updateParent();
        });
      });
    });

  } catch (e) {
    document.getElementById('lista-opciones').innerHTML = `<div style="color:var(--danger);padding:16px">${e.message}</div>`;
  }
};

cargarFiltroOpciones();
cargarRoles();
