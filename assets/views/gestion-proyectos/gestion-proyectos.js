import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, renderConteoResultados, paginarPorAltura, cargarMisAcciones, actualizarBotonAccion, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { CREAR: 'CAT_PROY_CREAR', EDITAR: 'CAT_PROY_EDIT', ELIMINAR: 'CAT_PROY_ELIM' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

let proyectos = [];
let proyectoSeleccionadoId = null;
let paginaActual = 1;
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function actualizarToolbar() {
  const hay = proyectoSeleccionadoId != null;
  actualizarBotonAccion('btn-nuevo-proyecto', accionActiva(ACCION.CREAR), tienePermiso(ACCION.CREAR));
  actualizarBotonAccion('btn-editar-proyecto', accionActiva(ACCION.EDITAR), tienePermiso(ACCION.EDITAR) && hay);
  actualizarBotonAccion('btn-eliminar-proyecto', accionActiva(ACCION.ELIMINAR), tienePermiso(ACCION.ELIMINAR) && hay);
}

function seleccionarFila(id) {
  proyectoSeleccionadoId = proyectoSeleccionadoId === id ? null : id;
  document.querySelectorAll('#tabla-proyectos tr').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', Number(tr.dataset.id) === proyectoSeleccionadoId);
  });
  actualizarToolbar();
}
window.seleccionarFilaProyecto = seleccionarFila;

function exigirSeleccion() {
  if (proyectoSeleccionadoId == null) { showToast('Selecciona un proyecto en la tabla', 'warn'); return null; }
  return proyectos.find(p => p.id === proyectoSeleccionadoId) ?? null;
}

function filaProyecto(p) {
  return `
    <tr class="fila-seleccionable${p.id === proyectoSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${p.id}" onclick="seleccionarFilaProyecto(${p.id})">
      <td data-label="ID" style="color:var(--fg-muted);font-size:.85rem">${p.id}</td>
      <td data-label="Nombre"><strong>${esc(p.nombre)}</strong></td>
      <td data-label="Descripción" style="color:var(--fg-muted)">${esc(p.descripcion || '-')}</td>
      <td data-label="Estado"><span class="estado-pill ${p.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${p.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function filtrarYRender() {
  const q = document.getElementById('busqueda-proyectos').value.toLowerCase();
  const activoF = document.getElementById('filtro-activo-proyecto').value;
  const lista = proyectos.filter(p => {
    if (activoF !== '' && String(p.activo ? 1 : 0) !== activoF) return false;
    if (q && !p.nombre.toLowerCase().includes(q) && !(p.descripcion || '').toLowerCase().includes(q)) return false;
    return true;
  });

  if (proyectoSeleccionadoId != null && !lista.some(p => p.id === proyectoSeleccionadoId)) proyectoSeleccionadoId = null;

  renderConteoResultados(document.getElementById('conteo-proyectos'), lista.length);
  const tbody = document.getElementById('tabla-proyectos');
  const { totalPaginas, paginaActual: pa } = paginarPorAltura(tbody, lista, filaProyecto, paginaActual);
  paginaActual = pa;

  renderPaginador(document.getElementById('paginador-proyectos'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });
  actualizarToolbar();
}

async function cargarProyectos() {
  try {
    const d = await apiCall('GET', '/api/projects');
    proyectos = (d.proyectos ?? []).sort((a, b) => a.nombre.localeCompare(b.nombre) || a.id - b.id);
    filtrarYRender();
  }
  catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-proyectos').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-activo-proyecto').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });

document.getElementById('p-activo').addEventListener('change', e => {
  document.getElementById('p-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});

// Pestañas Detalle/Grupo del modal de proyecto.
function activarTabProyecto(target) {
  document.querySelectorAll('#modal-proyecto .tab-btn').forEach(b => b.classList.toggle('activo', b.dataset.tabTarget === target));
  document.querySelectorAll('#modal-proyecto .tab-content').forEach(c => c.classList.toggle('activo', c.id === `tab-${target}`));
}
document.querySelectorAll('#modal-proyecto .tab-btn').forEach(b => {
  b.addEventListener('click', () => activarTabProyecto(b.dataset.tabTarget));
});

// Grupos del proyecto (pestaña "Grupo"): solo insertar/eliminar, sin editar
// nombre. Se manejan en memoria y se sincronizan con el backend hasta que se
// da "Guardar" al proyecto, igual que la asignación de proyectos en Roles.
let grupos = [];
let gruposOriginalesIds = new Set();
let grupoSeleccionadoKey = null;
let tempGrupoCounter = 0;

function renderGruposProyecto() {
  const tbody = document.getElementById('tabla-grupos-proyecto');
  if (!grupos.length) {
    tbody.innerHTML = '<tr><td style="text-align:center;padding:20px;color:var(--fg-muted)">No hay grupos registrados</td></tr>';
  } else {
    tbody.innerHTML = grupos.map(g => `
      <tr class="fila-seleccionable${g.key === grupoSeleccionadoKey ? ' fila-seleccionada' : ''}" onclick="seleccionarFilaGrupo('${g.key}')">
        <td>${esc(g.nombre)}</td>
      </tr>`).join('');
  }
  document.getElementById('btn-eliminar-grupo').classList.toggle('inactivo', grupoSeleccionadoKey == null);
}

function seleccionarFilaGrupo(key) {
  grupoSeleccionadoKey = grupoSeleccionadoKey === key ? null : key;
  renderGruposProyecto();
}
window.seleccionarFilaGrupo = seleccionarFilaGrupo;

async function cargarGruposProyecto(proyectoId) {
  grupos = [];
  gruposOriginalesIds = new Set();
  grupoSeleccionadoKey = null;
  if (proyectoId) {
    try {
      const d = await apiCall('GET', `/api/grupos?proyecto_id=${proyectoId}`);
      grupos = (d.grupos ?? []).map(g => ({ key: String(g.id), id: g.id, nombre: g.nombre, bloques_count: g.bloques_count ?? 0 }));
      gruposOriginalesIds = new Set(grupos.map(g => g.id));
    } catch (err) { showToast(err.message, 'error'); }
  }
  renderGruposProyecto();
}

document.getElementById('btn-add-grupo').addEventListener('click', () => {
  const input = document.getElementById('g-nombre-nuevo');
  const nombre = input.value.trim();
  if (!nombre) { showToast('Escribe un nombre de grupo', 'warn'); return; }
  if (nombre.length > 100) { showToast('El nombre del grupo no debe superar los 100 caracteres', 'warn'); return; }
  if (grupos.some(g => g.nombre.toLowerCase() === nombre.toLowerCase())) {
    showToast('Ya existe un grupo con ese nombre', 'warn');
    return;
  }
  grupos.push({ key: `tmp-${tempGrupoCounter++}`, id: null, nombre, bloques_count: 0 });
  input.value = '';
  renderGruposProyecto();
  input.focus();
});

document.getElementById('btn-eliminar-grupo').addEventListener('click', () => {
  if (grupoSeleccionadoKey == null) { showToast('Selecciona un grupo en la tabla', 'warn'); return; }
  const g = grupos.find(x => x.key === grupoSeleccionadoKey);
  if (!g) return;
  if (g.bloques_count > 0) { showToast('No se puede eliminar un grupo con bloques asignados', 'warn'); return; }
  grupos = grupos.filter(x => x.key !== grupoSeleccionadoKey);
  grupoSeleccionadoKey = null;
  renderGruposProyecto();
});

document.getElementById('btn-nuevo-proyecto').addEventListener('click', () => {
  if (!tienePermiso(ACCION.CREAR)) { avisarSinPermiso(); return; }
  document.getElementById('proyecto-id').value = '';
  document.getElementById('form-proyecto').reset();
  document.getElementById('p-activo').checked = true;
  document.getElementById('p-activo-texto').textContent = 'Activo';
  cargarGruposProyecto(null);
  activarTabProyecto('detalle-proyecto');
  document.getElementById('modal-proyecto-titulo').textContent = 'Nuevo proyecto';
  document.getElementById('modal-proyecto').classList.remove('hidden');
  setTimeout(() => document.getElementById('p-nombre').focus(), 50);
});
document.getElementById('btn-cerrar-proyecto').addEventListener('click', () => document.getElementById('modal-proyecto').classList.add('hidden'));

document.getElementById('btn-editar-proyecto').addEventListener('click', () => {
  if (!tienePermiso(ACCION.EDITAR)) { avisarSinPermiso(); return; }
  const p = exigirSeleccion();
  if (p) editarProyecto(p.id);
});

document.getElementById('btn-eliminar-proyecto').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ELIMINAR)) { avisarSinPermiso(); return; }
  const p = exigirSeleccion();
  if (p) eliminarProyecto(p.id, p.nombre);
});

function validarNombreDuplicado(nombre, idActual) {
  const duplicado = proyectos.some(p =>
    (!idActual || p.id !== Number(idActual)) && p.nombre && p.nombre.toLowerCase() === nombre.toLowerCase());
  if (duplicado) showToast('Ya existe un proyecto con ese nombre', 'warn');
  return !duplicado;
}

document.getElementById('form-proyecto').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('proyecto-id').value;
  const payload = { nombre: document.getElementById('p-nombre').value.trim(), descripcion: document.getElementById('p-descripcion').value.trim(), activo: document.getElementById('p-activo').checked };
  if (!payload.nombre) { showToast('El nombre es requerido', 'warn'); return; }
  if (!validarNombreDuplicado(payload.nombre, id)) return;
  if (!grupos.length) { showToast('Debe existir al menos un grupo registrado', 'warn'); return; }
  try {
    let proyectoId = id ? Number(id) : null;
    if (id) await apiCall('PUT', `/api/projects/${id}`, payload);
    else proyectoId = (await apiCall('POST', '/api/projects', payload)).id;

    const porAgregar = grupos.filter(g => !g.id);
    const porEliminar = [...gruposOriginalesIds].filter(gid => !grupos.some(g => g.id === gid));
    await Promise.all([
      ...porAgregar.map(g => apiCall('POST', '/api/grupos', { proyecto_id: proyectoId, nombre: g.nombre })),
      ...porEliminar.map(gid => apiCall('DELETE', `/api/grupos/${gid}`)),
    ]);

    document.getElementById('modal-proyecto').classList.add('hidden');
    showToast(id ? 'El proyecto se actualizó correctamente' : 'El proyecto se creó correctamente', 'ok');
    cargarProyectos();
  } catch (err) { showToast(err.message, 'warn'); }
});

async function editarProyecto(id) {
  const p = proyectos.find(x => x.id === id);
  if (!p) return;
  document.getElementById('proyecto-id').value = p.id;
  document.getElementById('p-nombre').value = p.nombre;
  document.getElementById('p-descripcion').value = p.descripcion || '';
  document.getElementById('p-activo').checked = !!p.activo;
  document.getElementById('p-activo-texto').textContent = p.activo ? 'Activo' : 'Inactivo';
  await cargarGruposProyecto(p.id);
  activarTabProyecto('detalle-proyecto');
  document.getElementById('modal-proyecto-titulo').textContent = 'Editar proyecto';
  document.getElementById('modal-proyecto').classList.remove('hidden');
  setTimeout(() => document.getElementById('p-nombre').focus(), 50);
}

function eliminarProyecto(id, nombre) {
  showConfirm(`¿Eliminar proyecto "${nombre}"?`, async () => {
    try {
      await apiCall('DELETE', `/api/projects/${id}`);
      showToast('El proyecto se eliminó correctamente', 'ok');
      proyectoSeleccionadoId = null;
      cargarProyectos();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

(async () => {
  ({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
  actualizarToolbar();
  cargarProyectos();
  activarTablaResponsiva(document.getElementById('tabla-proyectos').closest('.table-wrap'));
})();
