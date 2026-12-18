import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, renderConteoResultados, paginarPorAltura, cargarMisAcciones, actualizarBotonAccion, proyectosPermitidos, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';
import { crearSelectorDual } from '/assets/widgets.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { CREAR: 'SEG_ROL_CREAR', EDITAR: 'SEG_ROL_EDIT', ELIMINAR: 'SEG_ROL_ELIM', OPCIONES_MENU: 'SEG_ROL_MENU' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

let roles = [];
let rolSeleccionadoId = null;
let paginaActual = 1;

function actualizarToolbar() {
  const hay = rolSeleccionadoId != null;
  actualizarBotonAccion('btn-nuevo-rol', accionActiva(ACCION.CREAR), tienePermiso(ACCION.CREAR));
  actualizarBotonAccion('btn-editar-rol', accionActiva(ACCION.EDITAR), tienePermiso(ACCION.EDITAR) && hay);
  actualizarBotonAccion('btn-eliminar-rol', accionActiva(ACCION.ELIMINAR), tienePermiso(ACCION.ELIMINAR) && hay);
  actualizarBotonAccion('btn-opciones-rol', accionActiva(ACCION.OPCIONES_MENU), tienePermiso(ACCION.OPCIONES_MENU) && hay);
}

function seleccionarFila(id) {
  rolSeleccionadoId = rolSeleccionadoId === id ? null : id;
  document.querySelectorAll('#tabla-roles tr').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', Number(tr.dataset.id) === rolSeleccionadoId);
  });
  actualizarToolbar();
}

function exigirSeleccion() {
  if (rolSeleccionadoId == null) { showToast('Selecciona un rol en la tabla', 'warn'); return null; }
  return roles.find(r => r.id === rolSeleccionadoId) ?? null;
}

function filaRol(r) {
  return `
    <tr class="fila-seleccionable${r.id === rolSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${r.id}" onclick="seleccionarFilaRol(${r.id})">
      <td data-label="ID" style="color:var(--fg-muted);font-size:.85rem">${r.id}</td>
      <td data-label="Nombre"><strong>${esc(r.nombre)}</strong></td>
      <td data-label="Rol padre">${esc(r.padre_nombre ?? '-')}</td>
      <td data-label="Requiere Proyecto"><span class="si-no-pill ${r.requiere_proyecto ? 'si' : 'no'}">${r.requiere_proyecto ? 'Sí' : 'No'}</span></td>
      <td data-label="Estado"><span class="estado-pill ${r.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${r.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function filtrarYRender() {
  const q = document.getElementById('busqueda-rol').value.toLowerCase();
  const activoF = document.getElementById('filtro-activo-rol').value;

  const lista = roles.filter(r => {
    if (activoF !== '' && String(r.activo ? 1 : 0) !== activoF) return false;
    if (q && !r.nombre.toLowerCase().includes(q)) return false;
    return true;
  });

  if (rolSeleccionadoId != null && !lista.some(r => r.id === rolSeleccionadoId)) rolSeleccionadoId = null;

  renderConteoResultados(document.getElementById('conteo-roles'), lista.length);
  const tbody = document.getElementById('tabla-roles');
  const { totalPaginas, paginaActual: pa } = paginarPorAltura(tbody, lista, filaRol, paginaActual);
  paginaActual = pa;

  renderPaginador(document.getElementById('paginador-roles'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });
  actualizarToolbar();
}

window.seleccionarFilaRol = seleccionarFila;

async function cargarRoles() {
  try {
    const d = await apiCall('GET', '/api/roles');
    roles = (d.roles ?? []).sort((a, b) => a.nombre.localeCompare(b.nombre) || a.id - b.id);
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

// El propio rol + todos sus descendientes, buscando dentro de `roles` (que ya
// viene restringido al alcance de la sesión). Sirve para excluir la rama
// propia del combo "Rol padre" al editar (evita que un rol termine siendo
// ancestro de su propio ancestro).
function descendientesDeRol(rolId) {
  const resultado = new Set([rolId]);
  let agregado = true;
  while (agregado) {
    agregado = false;
    roles.forEach(r => {
      if (resultado.has(r.padre_id) && !resultado.has(r.id)) { resultado.add(r.id); agregado = true; }
    });
  }
  return resultado;
}

// Opciones válidas de "Rol padre": mi alcance (roles, ya restringido), más mi
// propio rol si no viene incluido (pasa solo con Administrador, que /api/roles
// nunca devuelve), menos los ids a excluir (la rama propia al editar).
// valorActual/nombreActual: si se está editando un rol cuyo padre real queda
// fuera de lo que esta sesión puede ver (ej. el padre del rol raíz de mi
// rama), se agrega igual como única opción (con su nombre real, que el
// backend ya manda) y el combo se bloquea — ya no se puede cambiar, pero se
// deja ver cuál es, para no impedir guardar el resto del formulario.
function poblarSelectPadre(excluir = new Set(), valorActual = null, nombreActual = null) {
  const sel = document.getElementById('r-padre');
  const base = roles.some(r => r.id === session.rolId) ? roles : [{ id: session.rolId, nombre: session.rol }, ...roles];
  let opciones = base.filter(r => !excluir.has(r.id));
  const faltaValorActual = valorActual != null && !opciones.some(r => r.id === valorActual);
  if (faltaValorActual) {
    opciones = [{ id: valorActual, nombre: nombreActual || 'Rol actual (sin cambios)' }, ...opciones];
  }
  opciones.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  // Sin esto, el <select> queda con su primera opción real pre-seleccionada
  // por defecto (comportamiento normal del navegador) y se puede guardar sin
  // que el usuario haya elegido nada a propósito.
  const placeholder = faltaValorActual ? '' : '<option value="">Seleccione un rol padre...</option>';
  sel.innerHTML = placeholder + opciones.map(r => `<option value="${r.id}">${esc(r.nombre)}</option>`).join('');
  sel.disabled = faltaValorActual;
}

document.getElementById('busqueda-rol').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-activo-rol').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });

document.getElementById('r-activo').addEventListener('change', e => {
  document.getElementById('r-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});
document.getElementById('r-req-proyecto').addEventListener('change', e => {
  document.getElementById('r-req-proyecto-texto').textContent = e.target.checked ? 'Si requiere' : 'No requiere';
});

// "Requiere Proyecto" se hereda del rol padre elegido en el combo: si ese
// padre lo exige, este rol queda forzado en "sí" y bloqueado (no se puede
// elegir lo contrario); si no lo exige, el campo queda libre para elegir.
function padreSeleccionadoRequiereProyecto() {
  const padreId = Number(document.getElementById('r-padre').value) || null;
  if (!padreId) return false;
  const padre = roles.find(r => r.id === padreId);
  return !!padre?.requiere_proyecto;
}

function aplicarBloqueoRequiereProyecto() {
  const cb = document.getElementById('r-req-proyecto');
  const bloqueado = padreSeleccionadoRequiereProyecto();
  cb.disabled = bloqueado;
  if (bloqueado) {
    cb.checked = true;
    document.getElementById('r-req-proyecto-texto').textContent = 'Si requiere';
  }
  actualizarTabProyectosRol();
  if (cb.checked && !selectorProyectosRol) {
    cargarProyectosRol(document.getElementById('rol-id').value || null);
  }
}

document.getElementById('r-padre').addEventListener('change', aplicarBloqueoRequiereProyecto);

// Pestañas Detalle/Proyectos del modal de roles. "Proyectos" solo tiene
// sentido si "Requiere Proyecto" está activo, incluso en un rol nuevo: los
// proyectos elegidos se guardan justo después de crear el rol, con el id que
// devuelve el POST.
function activarTabRol(target) {
  document.querySelectorAll('#modal-rol .tab-btn').forEach(b => b.classList.toggle('activo', b.dataset.tabTarget === target));
  document.querySelectorAll('#modal-rol .tab-content').forEach(c => c.classList.toggle('activo', c.id === `tab-${target}`));
}

function actualizarTabProyectosRol() {
  const tabBtn = document.getElementById('tab-btn-proyectos-rol');
  const habilitado = document.getElementById('r-req-proyecto').checked;
  tabBtn.classList.toggle('inactivo', !habilitado);
  document.getElementById('selector-proyectos-rol').classList.toggle('hidden', !habilitado);
  if (!habilitado && tabBtn.classList.contains('activo')) activarTabRol('detalle-rol');
}

document.querySelectorAll('#modal-rol .tab-btn').forEach(b => {
  b.addEventListener('click', () => activarTabRol(b.dataset.tabTarget));
});

let originalProyRol = new Set();
let selectorProyectosRol = null;

async function cargarProyectosRol(rolId) {
  selectorProyectosRol = null;
  try {
    const [dProy, dAsig] = await Promise.all([
      apiCall('GET', '/api/projects'),
      rolId ? apiCall('GET', `/api/roles-x-proyecto?rol_id=${rolId}`) : Promise.resolve({ asignaciones: [] }),
    ]);
    const asignados = (dAsig.asignaciones ?? []).map(a => a.proyecto_id);
    originalProyRol = new Set(asignados);

    const relevantes = (dProy.proyectos ?? []).filter(p => p.activo || asignados.includes(p.id));
    const todosProy = proyectosPermitidos(session, relevantes)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

    selectorProyectosRol = crearSelectorDual({
      contenedor: document.getElementById('selector-proyectos-rol'),
      datos: todosProy,
      seleccionadosIniciales: asignados,
      colEstadoAgregados: true,
    });
  } catch (err) { showToast(err.message, 'error'); }
}

document.getElementById('r-req-proyecto').addEventListener('change', () => {
  actualizarTabProyectosRol();
  // Si se activa "Requiere Proyecto" a mitad de una edición (se abrió el modal
  // con el campo desactivado, por lo que cargarProyectosRol nunca corrió), hay
  // que cargar el selector ahora; si no, queda sin inicializar y "Guardar" no
  // sincroniza nada aunque la pestaña ya se vea habilitada. Igual aplica a un
  // rol nuevo (rolId vacío): cargarProyectosRol(null) solo trae el catálogo.
  if (document.getElementById('r-req-proyecto').checked && !selectorProyectosRol) {
    cargarProyectosRol(document.getElementById('rol-id').value || null);
  }
});

document.getElementById('btn-nuevo-rol').addEventListener('click', () => {
  if (!tienePermiso(ACCION.CREAR)) { avisarSinPermiso(); return; }
  document.getElementById('rol-id').value = '';
  document.getElementById('form-rol').reset();
  poblarSelectPadre();
  document.getElementById('r-padre').disabled = false;
  document.getElementById('r-activo').checked = true;
  document.getElementById('r-activo-texto').textContent = 'Activo';
  document.getElementById('r-req-proyecto').checked = true;
  document.getElementById('r-req-proyecto-texto').textContent = 'Si requiere';
  originalProyRol = new Set();
  selectorProyectosRol = null;
  aplicarBloqueoRequiereProyecto();
  activarTabRol('detalle-rol');
  actualizarTabProyectosRol();
  document.getElementById('modal-rol-titulo').textContent = 'Nuevo rol';
  document.getElementById('modal-rol').classList.remove('hidden');
  setTimeout(() => document.getElementById('r-nombre').focus(), 50);
});

document.getElementById('btn-cerrar-rol').addEventListener('click', () => document.getElementById('modal-rol').classList.add('hidden'));

document.getElementById('btn-editar-rol').addEventListener('click', () => {
  if (!tienePermiso(ACCION.EDITAR)) { avisarSinPermiso(); return; }
  const r = exigirSeleccion();
  if (r) editarRol(r.id);
});

document.getElementById('btn-eliminar-rol').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ELIMINAR)) { avisarSinPermiso(); return; }
  const r = exigirSeleccion();
  if (r) eliminarRol(r.id, r.nombre);
});

document.getElementById('btn-opciones-rol').addEventListener('click', () => {
  if (!tienePermiso(ACCION.OPCIONES_MENU)) { avisarSinPermiso(); return; }
  const r = exigirSeleccion();
  if (!r) return;
  if (r.id === session.rolId) { showToast('No puedes editar las opciones de tu propio rol', 'warn'); return; }
  abrirOpciones(r.id);
});

// El orden de las validaciones sigue el orden visual del formulario (arriba a
// abajo, pestaña Detalle -> Proyectos) para que el primer error que vea la
// persona sea el del campo que tiene más arriba, no el que el código revisó
// primero.
document.getElementById('form-rol').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('rol-id').value;
  const nombre = document.getElementById('r-nombre').value.trim();
  const padreValor = document.getElementById('r-padre').value;
  const requiereProyecto = document.getElementById('r-req-proyecto').checked;

  if (!nombre) { showToast('El nombre es requerido', 'warn'); return; }
  if (!padreValor) { showToast('El rol padre es requerido', 'warn'); return; }
  if (requiereProyecto && !(selectorProyectosRol?.getSeleccionados().length)) {
    showToast('Debe asignar al menos un proyecto', 'warn');
    return;
  }

  const payload = {
    nombre,
    padre_id: Number(padreValor),
    activo: document.getElementById('r-activo').checked,
    requiere_proyecto: requiereProyecto,
  };
  try {
    let rolId = id ? Number(id) : null;
    if (id) await apiCall('PUT', `/api/roles/${id}`, payload);
    else rolId = (await apiCall('POST', '/api/roles', payload)).id;

    // Las asignaciones de proyecto se sincronizan si la pestaña Proyectos
    // llegó a cargarse (requiere proyecto activo, sea un rol nuevo recién
    // creado o uno existente) y sigue requiriendo proyecto al guardar; si se
    // desactivó, el backend ya las borró todas.
    if (rolId && payload.requiere_proyecto && selectorProyectosRol) {
      const currentProy = new Set(selectorProyectosRol.getSeleccionados().map(p => p.id));
      const toAdd = [...currentProy].filter(pid => !originalProyRol.has(pid));
      const toRemove = [...originalProyRol].filter(pid => !currentProy.has(pid));
      await Promise.all([
        ...toAdd.map(pid => apiCall('POST', '/api/roles-x-proyecto', { rol_id: rolId, proyecto_id: pid })),
        ...toRemove.map(pid => apiCall('DELETE', '/api/roles-x-proyecto', { rol_id: rolId, proyecto_id: pid })),
      ]);
    }

    document.getElementById('modal-rol').classList.add('hidden');
    showToast(id ? 'El rol se actualizó correctamente' : 'El rol se creó correctamente', 'ok');
    cargarRoles();
  } catch (err) { showToast(err.message, 'warn'); }
});

function editarRol(id) {
  const r = roles.find(x => x.id === id);
  if (!r) return;
  document.getElementById('rol-id').value = r.id;
  document.getElementById('r-nombre').value = r.nombre;
  poblarSelectPadre(descendientesDeRol(r.id), r.padre_id ?? null, r.padre_nombre ?? null);
  document.getElementById('r-padre').value = r.padre_id ?? '';
  // El rol padre solo se define al crear el rol; una vez creado, la jerarquía
  // queda fija y no se puede reasignar desde este formulario.
  document.getElementById('r-padre').disabled = true;
  document.getElementById('r-activo').checked = !!r.activo;
  document.getElementById('r-activo-texto').textContent = r.activo ? 'Activo' : 'Inactivo';
  document.getElementById('r-req-proyecto').checked = !!r.requiere_proyecto;
  document.getElementById('r-req-proyecto-texto').textContent = r.requiere_proyecto ? 'Si requiere' : 'No requiere';
  aplicarBloqueoRequiereProyecto();
  originalProyRol = new Set();
  selectorProyectosRol = null;
  activarTabRol('detalle-rol');
  actualizarTabProyectosRol();
  if (document.getElementById('r-req-proyecto').checked) cargarProyectosRol(r.id);
  document.getElementById('modal-rol-titulo').textContent = 'Editar rol';
  document.getElementById('modal-rol').classList.remove('hidden');
  setTimeout(() => document.getElementById('r-nombre').focus(), 50);
}

function eliminarRol(id, nombre) {
  showConfirm(`¿Eliminar el rol "${nombre}"? Los usuarios asignados no se verán afectados.`, async () => {
    try {
      await apiCall('DELETE', `/api/roles/${id}`);
      showToast('El rol se eliminó correctamente', 'ok');
      rolSeleccionadoId = null;
      cargarRoles();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

let rolOpcionesActivo = null;
let originalAsig = new Set();
let currentAsig = new Set();
let originalAcciones = new Set();
let currentAcciones = new Set();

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
    const toAddAcc = [...currentAcciones].filter(id => !originalAcciones.has(id));
    const toRemoveAcc = [...originalAcciones].filter(id => !currentAcciones.has(id));
    await Promise.all([
      ...toAdd.map(id => apiCall('POST', '/api/opciones-x-rol', { rol_id: rolOpcionesActivo, opcion_id: id })),
      ...toRemove.map(id => apiCall('DELETE', '/api/opciones-x-rol', { rol_id: rolOpcionesActivo, opcion_id: id })),
      ...toAddAcc.map(id => apiCall('POST', '/api/acciones-x-rol', { rol_id: rolOpcionesActivo, accion_id: id })),
      ...toRemoveAcc.map(id => apiCall('DELETE', '/api/acciones-x-rol', { rol_id: rolOpcionesActivo, accion_id: id })),
    ]);
    showToast('Las opciones de menú se guardaron correctamente', 'ok');
    cerrarModalOpciones();
  } catch (err) { showToast(err.message, 'warn'); }
  finally { btn.disabled = false; }
});

window.abrirOpciones = async (rolId) => {
  rolOpcionesActivo = rolId;
  originalAsig = new Set();
  currentAsig = new Set();
  originalAcciones = new Set();
  currentAcciones = new Set();
  document.getElementById('modal-opciones-titulo').textContent = 'Asignar opciones';
  document.getElementById('lista-opciones').innerHTML = '<div style="text-align:center;padding:24px;color:var(--fg-muted);font-size:.875rem">Cargando...</div>';
  document.getElementById('modal-opciones').classList.remove('hidden');

  try {
    const rolActivo = roles.find(r => r.id === rolId);
    const padreId = rolActivo?.padre_id || null;

    const peticiones = [
      apiCall('GET', '/api/opciones'),
      apiCall('GET', `/api/opciones-x-rol?rol_id=${rolId}`),
      apiCall('GET', '/api/acciones'),
      apiCall('GET', `/api/acciones-x-rol?rol_id=${rolId}`),
    ];
    if (padreId) {
      peticiones.push(apiCall('GET', `/api/opciones-x-rol?rol_id=${padreId}`));
      peticiones.push(apiCall('GET', `/api/acciones-x-rol?rol_id=${padreId}`));
    }
    const [dOpc, dAsig, dAcc, dAccAsig, dAsigPadre, dAccAsigPadre] = await Promise.all(peticiones);

    const todasOpc = dOpc.opciones ?? [];
    const asignadas = new Set((dAsig.asignaciones ?? []).map(a => a.opcion_id));
    originalAsig = new Set(asignadas);
    currentAsig = new Set(asignadas);

    const todasAcciones = dAcc.acciones ?? [];
    const accionesAsignadas = new Set((dAccAsig.asignaciones ?? []).map(a => a.accion_id));
    originalAcciones = new Set(accionesAsignadas);
    currentAcciones = new Set(accionesAsignadas);
    const accionesPorOpcion = {};
    todasAcciones.forEach(a => { (accionesPorOpcion[a.opcion_id] ??= []).push(a); });

    // Techo: un rol con padre solo puede ver/marcar lo que su padre tiene
    // habilitado ahora mismo (nunca más que él) — por eso se OCULTA, no se
    // muestra deshabilitado. La raíz (sin padre) no tiene techo.
    const techoOpc = padreId ? new Set((dAsigPadre.asignaciones ?? []).map(a => a.opcion_id)) : null;
    const techoAcc = padreId ? new Set((dAccAsigPadre.asignaciones ?? []).map(a => a.accion_id)) : null;

    const n1Opc = todasOpc.filter(o => !o.padre_id);
    const n2OpcTodas = todasOpc.filter(o => o.padre_id);
    const n2Opc = techoOpc ? n2OpcTodas.filter(o => techoOpc.has(o.id)) : n2OpcTodas;
    const byGrupo = {};
    n2Opc.forEach(o => { (byGrupo[o.padre_id] ??= []).push(o); });

    const lista = document.getElementById('lista-opciones');
    lista.innerHTML = '';

    if (!n2Opc.length) {
      const mensaje = techoOpc ? 'El rol padre no tiene ninguna opción de menú habilitada.' : 'No hay opciones de menú configuradas.';
      lista.innerHTML = `<div style="text-align:center;padding:24px;color:var(--fg-muted);font-size:.875rem">${mensaje}</div>`;
      return;
    }

    n1Opc.forEach(g => {
      const hijos = byGrupo[g.id] ?? [];
      if (!hijos.length) return;

      const bloque = document.createElement('div');
      bloque.style.cssText = 'margin-bottom:10px;border:1px solid var(--border);border-radius:8px;overflow:hidden';

      const header = document.createElement('div');
      header.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:8px 10px;background:rgba(0,212,255,.1)';

      const checkLbl = document.createElement('label');
      checkLbl.className = 'parent-check-label';
      checkLbl.style.cssText = 'flex:1;min-width:0';
      const pCb = document.createElement('input');
      pCb.type = 'checkbox';
      pCb.style.cssText = 'width:16px;height:16px;flex-shrink:0';
      checkLbl.appendChild(pCb);
      const span = document.createElement('span');
      span.textContent = g.nombre;
      checkLbl.appendChild(span);
      header.appendChild(checkLbl);

      const btnColapsar = document.createElement('button');
      btnColapsar.type = 'button';
      btnColapsar.className = 'btn-icon';
      btnColapsar.title = 'Colapsar/expandir';
      btnColapsar.innerHTML = '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>';
      header.appendChild(btnColapsar);

      bloque.appendChild(header);

      const hijosDiv = document.createElement('div');
      hijosDiv.style.cssText = 'padding:6px 10px';
      btnColapsar.addEventListener('click', () => {
        const colapsado = hijosDiv.style.display === 'none';
        hijosDiv.style.display = colapsado ? '' : 'none';
        btnColapsar.style.transform = colapsado ? '' : 'rotate(-90deg)';
      });
      hijos.forEach(h => {
        const filaHijo = document.createElement('div');

        const lbl = document.createElement('label');
        lbl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:6px;cursor:pointer';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'cb-opcion';
        cb.dataset.opcionId = h.id;
        cb.checked = asignadas.has(h.id);
        cb.style.cssText = 'width:16px;height:16px;flex-shrink:0';
        lbl.appendChild(cb);
        const t = document.createElement('span');
        t.style.fontSize = '.875rem';
        t.textContent = h.nombre;
        lbl.appendChild(t);
        filaHijo.appendChild(lbl);

        const accionesDeH = (accionesPorOpcion[h.id] ?? []).filter(a => !techoAcc || techoAcc.has(a.id));
        if (accionesDeH.length) {
          const accionesDiv = document.createElement('div');
          accionesDiv.style.cssText = 'display:grid;grid-template-columns:repeat(2,1fr);gap:4px 10px;padding:0 10px 8px 36px';
          accionesDeH.forEach(accion => {
            const accLbl = document.createElement('label');
            accLbl.style.cssText = 'display:flex;align-items:center;gap:6px;cursor:pointer;font-size:.78rem;color:var(--fg-muted)';
            const accCb = document.createElement('input');
            accCb.type = 'checkbox';
            accCb.className = 'cb-accion';
            accCb.dataset.accionId = accion.id;
            accCb.checked = accionesAsignadas.has(accion.id);
            accCb.style.cssText = 'width:14px;height:14px;flex-shrink:0';
            accCb.addEventListener('change', () => {
              if (accCb.checked) {
                currentAcciones.add(Number(accCb.dataset.accionId));
                if (!cb.checked) {
                  cb.checked = true;
                  currentAsig.add(Number(cb.dataset.opcionId));
                  updateParent();
                }
              } else {
                currentAcciones.delete(Number(accCb.dataset.accionId));
              }
            });
            accLbl.appendChild(accCb);
            const accSpan = document.createElement('span');
            accSpan.textContent = accion.nombre;
            accLbl.appendChild(accSpan);
            accionesDiv.appendChild(accLbl);
          });
          filaHijo.appendChild(accionesDiv);
        }

        hijosDiv.appendChild(filaHijo);
      });
      bloque.appendChild(hijosDiv);
      lista.appendChild(bloque);

      const children = () => hijosDiv.querySelectorAll('input.cb-opcion');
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

          const filaHijo = c.closest('div');
          filaHijo?.querySelectorAll('input.cb-accion').forEach(accCb => {
            accCb.checked = pCb.checked;
            if (pCb.checked) currentAcciones.add(Number(accCb.dataset.accionId));
            else currentAcciones.delete(Number(accCb.dataset.accionId));
          });
        });
      });

      children().forEach(c => {
        c.addEventListener('change', () => {
          if (c.checked) currentAsig.add(Number(c.dataset.opcionId));
          else currentAsig.delete(Number(c.dataset.opcionId));

          const filaHijo = c.closest('div');
          filaHijo?.querySelectorAll('input.cb-accion').forEach(accCb => {
            accCb.checked = c.checked;
            if (c.checked) currentAcciones.add(Number(accCb.dataset.accionId));
            else currentAcciones.delete(Number(accCb.dataset.accionId));
          });

          updateParent();
        });
      });
    });

  } catch (e) {
    document.getElementById('lista-opciones').innerHTML = `<div style="color:var(--danger);padding:16px">${e.message}</div>`;
  }
};

(async () => {
  ({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
  actualizarToolbar();
  cargarRoles();
  activarTablaResponsiva(document.getElementById('tabla-roles').closest('.table-wrap'));
})();
