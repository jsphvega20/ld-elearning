import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, renderConteoResultados, paginarPorAltura, cargarMisAcciones, actualizarBotonAccion, refrescarSesion, proyectosPermitidos, marcarSinProyectosAsignados, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { CREAR: 'CAT_BLQ_CREAR', EDITAR: 'CAT_BLQ_EDIT', ELIMINAR: 'CAT_BLQ_ELIM', CARGA_MASIVA: 'CAT_BLQ_CARGA' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

let bloques = [], proyectos = [], proyectosCargados = false, modalProyectoId = 0, masivaProyectoId = 0;
let gruposModal = [], gruposCargaMasiva = [];
let bloqueSeleccionadoId = null;
let paginaActual = 1;
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function actualizarToolbar() {
  const hay = bloqueSeleccionadoId != null;
  actualizarBotonAccion('btn-carga-masiva-contenido', accionActiva(ACCION.CARGA_MASIVA), tienePermiso(ACCION.CARGA_MASIVA));
  actualizarBotonAccion('btn-nuevo-bloque', accionActiva(ACCION.CREAR), tienePermiso(ACCION.CREAR));
  actualizarBotonAccion('btn-editar-bloque', accionActiva(ACCION.EDITAR), tienePermiso(ACCION.EDITAR) && hay);
  actualizarBotonAccion('btn-eliminar-bloque', accionActiva(ACCION.ELIMINAR), tienePermiso(ACCION.ELIMINAR) && hay);
}

function seleccionarFila(id) {
  bloqueSeleccionadoId = bloqueSeleccionadoId === id ? null : id;
  document.querySelectorAll('#tabla-contenido tr').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', Number(tr.dataset.id) === bloqueSeleccionadoId);
  });
  actualizarToolbar();
}
window.seleccionarFilaBloque = seleccionarFila;

function exigirSeleccion() {
  if (bloqueSeleccionadoId == null) { showToast('Selecciona un bloque en la tabla', 'warn'); return null; }
  return bloques.find(b => b.id === bloqueSeleccionadoId) ?? null;
}

function filaBloque(b) {
  return `
    <tr class="fila-seleccionable${b.id === bloqueSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${b.id}" onclick="seleccionarFilaBloque(${b.id})">
      <td data-label="ID" style="color:var(--fg-muted);font-size:.85rem">${b.id}</td>
      <td data-label="Título"><strong>${esc(b.titulo)}</strong></td>
      <td data-label="Proyecto">${esc(b.proyecto_nombre || '-')}</td>
      <td data-label="Grupo" style="color:var(--fg-muted)">${esc(b.grupo_nombre || '-')}</td>
      <td data-label="Orden" style="text-align:center;color:var(--fg-muted)">${b.orden ?? 0}</td>
      <td data-label="Estado"><span class="estado-pill ${b.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${b.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function filtrarYRender() {
  const selF = document.getElementById('filtro-proyecto-contenido');
  const proyF = selF.value;
  const tbody = document.getElementById('tabla-contenido');
  if (!proyF) {
    bloqueSeleccionadoId = null;
    const mensaje = selF.disabled ? 'Sin proyectos asignados' : 'Selecciona un proyecto para ver sus bloques';
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--fg-muted)">${mensaje}</td></tr>`;
    document.getElementById('paginador-contenido').innerHTML = '';
    renderConteoResultados(document.getElementById('conteo-bloques'), 0);
    actualizarToolbar();
    return;
  }
  const q = document.getElementById('busqueda-contenido').value.toLowerCase();
  const activoF = document.getElementById('filtro-activo-contenido').value;
  const lista = bloques.filter(b => {
    if (String(b.proyecto_id) !== proyF) return false;
    if (activoF !== '' && String(b.activo ? 1 : 0) !== activoF) return false;
    if (q && !b.titulo.toLowerCase().includes(q)) return false;
    return true;
  });

  if (bloqueSeleccionadoId != null && !lista.some(b => b.id === bloqueSeleccionadoId)) bloqueSeleccionadoId = null;

  renderConteoResultados(document.getElementById('conteo-bloques'), lista.length);
  let totalPaginas = 1;
  if (lista.length) {
    ({ totalPaginas, paginaActual } = paginarPorAltura(tbody, lista, filaBloque, paginaActual));
  } else {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--fg-muted)">No hay bloques para este proyecto</td></tr>';
  }

  renderPaginador(document.getElementById('paginador-contenido'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });
  actualizarToolbar();
}

async function cargarProyectos() {
  if (!proyectosCargados) {
    const selF = document.getElementById('filtro-proyecto-contenido');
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

function proyectoSeleccionado() {
  const selF = document.getElementById('filtro-proyecto-contenido');
  const id = selF.value;
  if (!id) return null;
  return proyectos.find(p => String(p.id) === id) || null;
}

async function cargarGruposDelProyecto(proyectoId) {
  if (!proyectoId) return [];
  try {
    const d = await apiCall('GET', `/api/grupos?proyecto_id=${proyectoId}`);
    return d.grupos ?? [];
  } catch (err) { showToast(err.message, 'error'); return []; }
}

async function poblarSelectGrupo(proyectoId, grupoIdSeleccionado) {
  const sel = document.getElementById('b-grupo');
  gruposModal = await cargarGruposDelProyecto(proyectoId);
  sel.innerHTML = '<option value="">-- Sin grupo --</option>' +
    gruposModal.map(g => `<option value="${g.id}">${esc(g.nombre)}</option>`).join('');
  sel.value = grupoIdSeleccionado ? String(grupoIdSeleccionado) : '';
}

async function cargarContenido() {
  try {
    await cargarProyectos();
    const d = await apiCall('GET', '/api/blocks');
    bloques = (d.bloques ?? []).sort((a, b) => (a.orden - b.orden) || a.titulo.localeCompare(b.titulo, 'es') || a.id - b.id);
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-contenido').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-activo-contenido').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-proyecto-contenido').addEventListener('change', () => {
  paginaActual = 1;
  filtrarYRender();
});

document.getElementById('b-activo').addEventListener('change', e => {
  document.getElementById('b-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});

document.getElementById('btn-nuevo-bloque').addEventListener('click', async () => {
  if (!tienePermiso(ACCION.CREAR)) { avisarSinPermiso(); return; }
  await cargarProyectos();
  const proy = proyectoSeleccionado();
  if (!proy) { showToast('Selecciona un proyecto antes de agregar un bloque', 'warn'); return; }
  document.getElementById('bloque-id').value = '';
  document.getElementById('form-bloque').reset();
  document.getElementById('b-activo').checked = true;
  document.getElementById('b-activo-texto').textContent = 'Activo';
  modalProyectoId = proy.id;
  await poblarSelectGrupo(modalProyectoId, null);
  document.getElementById('modal-bloque-titulo').textContent = 'Nuevo bloque';
  document.getElementById('modal-bloque').classList.remove('hidden');
  setTimeout(() => document.getElementById('b-titulo').focus(), 50);
});
document.getElementById('btn-cerrar-bloque').addEventListener('click', () => document.getElementById('modal-bloque').classList.add('hidden'));

document.getElementById('btn-editar-bloque').addEventListener('click', () => {
  if (!tienePermiso(ACCION.EDITAR)) { avisarSinPermiso(); return; }
  const b = exigirSeleccion();
  if (b) editarBloque(b.id);
});

document.getElementById('btn-eliminar-bloque').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ELIMINAR)) { avisarSinPermiso(); return; }
  const b = exigirSeleccion();
  if (b) eliminarBloque(b.id, b.titulo);
});

document.getElementById('form-bloque').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('bloque-id').value;
  const payload = {
    titulo: document.getElementById('b-titulo').value.trim(),
    proyecto_id: modalProyectoId || undefined,
    grupo_id: document.getElementById('b-grupo').value || null,
    orden: Number(document.getElementById('b-orden').value) || 0,
    activo: document.getElementById('b-activo').checked,
  };
  if (!payload.titulo) { showToast('El título es requerido', 'warn'); return; }
  try {
    if (id) await apiCall('PUT', `/api/blocks/${id}`, payload);
    else await apiCall('POST', '/api/blocks', payload);
    document.getElementById('modal-bloque').classList.add('hidden');
    showToast(id ? 'El bloque se actualizó correctamente' : 'El bloque se creó correctamente', 'ok');
    cargarContenido();
  } catch (err) { showToast(err.message, 'warn'); }
});

async function editarBloque(id) {
  try {
    await cargarProyectos();
    const b = bloques.find(x => x.id === id);
    if (!b) return;
    document.getElementById('bloque-id').value = b.id;
    document.getElementById('b-titulo').value = b.titulo;
    modalProyectoId = b.proyecto_id || 0;
    await poblarSelectGrupo(modalProyectoId, b.grupo_id);
    document.getElementById('b-orden').value = b.orden ?? 0;
    document.getElementById('b-activo').checked = !!b.activo;
    document.getElementById('b-activo-texto').textContent = b.activo ? 'Activo' : 'Inactivo';
    document.getElementById('modal-bloque-titulo').textContent = 'Editar bloque';
    document.getElementById('modal-bloque').classList.remove('hidden');
    setTimeout(() => document.getElementById('b-titulo').focus(), 50);
  } catch (err) { showToast(err.message, 'error'); }
}

function eliminarBloque(id, titulo) {
  showConfirm(`¿Eliminar bloque "${titulo}"?`, async () => {
    try {
      await apiCall('DELETE', `/api/blocks/${id}`);
      showToast('El bloque se eliminó correctamente', 'ok');
      bloqueSeleccionadoId = null;
      cargarContenido();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

(async () => {
  await refrescarSesion(session);
  ({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
  actualizarToolbar();
  cargarContenido();
  activarTablaResponsiva(document.getElementById('tabla-contenido').closest('.table-wrap'));
})();

let archivoMasivoContenido = null;
let filasMasivasContenido = [];

const CAMPOS_MASIVA_CONTENIDO = ['titulo', 'grupo', 'orden', 'estado'];
const NOTAS_MASIVA_CONTENIDO = ['Título del bloque', 'Nombre del grupo (debe existir ya en el proyecto)', 'Número de orden', '1 = Activo, 0 = Inactivo'];
const TAMANO_MASIVA_CONTENIDO = ['Máx. 100 caracteres', 'Máx. 100 caracteres', '-', '-'];
const OBLIGATORIO_MASIVA_CONTENIDO = [true, false, false, true];

function cargarXLSX_contenido() {
  return new Promise((resolve, reject) => {
    if (window.XLSX) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('No se pudo cargar la librería de Excel.'));
    document.head.appendChild(s);
  });
}

function filaMasivaContenido(celdas, claseFila) {
  const tr = document.createElement('tr');
  if (claseFila) tr.className = claseFila;
  celdas.forEach(c => { const td = document.createElement('td'); td.innerHTML = c; tr.appendChild(td); });
  return tr;
}

function estadoInicialMasivaContenido() {
  const head = document.getElementById('masiva-contenido-head');
  const body = document.getElementById('masiva-contenido-body');
  head.innerHTML = '<tr>' + CAMPOS_MASIVA_CONTENIDO.map(c => `<th>${c}</th>`).join('') + '</tr>';
  body.innerHTML = '';
  body.appendChild(filaMasivaContenido(NOTAS_MASIVA_CONTENIDO, 'fila-notas'));
  body.appendChild(filaMasivaContenido(TAMANO_MASIVA_CONTENIDO, 'fila-tamano'));
  body.appendChild(filaMasivaContenido(OBLIGATORIO_MASIVA_CONTENIDO.map(o => o
    ? '<span class="badge badge-obligatorio">Obligatorio</span>'
    : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
  archivoMasivoContenido = null;
  filasMasivasContenido = [];
  document.getElementById('input-file-contenido').value = '';
  document.getElementById('nombre-archivo-masiva-contenido').textContent = 'Ninguno seleccionado';
  document.getElementById('btn-validar-contenido').disabled = true;
}

document.getElementById('btn-carga-masiva-contenido').addEventListener('click', async () => {
  if (!tienePermiso(ACCION.CARGA_MASIVA)) { avisarSinPermiso(); return; }
  await cargarProyectos();
  const proy = proyectoSeleccionado();
  if (!proy) { showToast('Selecciona un proyecto antes de realizar una carga masiva', 'warn'); return; }
  estadoInicialMasivaContenido();
  masivaProyectoId = proy.id;
  gruposCargaMasiva = await cargarGruposDelProyecto(masivaProyectoId);
  document.getElementById('masiva-proyecto-nombre').textContent = proy.nombre;
  document.getElementById('modal-carga-masiva-contenido').classList.remove('hidden');
});

document.getElementById('btn-cancelar-carga-contenido').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-contenido').classList.add('hidden');
});

document.getElementById('btn-refrescar-contenido').addEventListener('click', estadoInicialMasivaContenido);

const dropZoneC = document.getElementById('drop-zone-contenido');
dropZoneC.addEventListener('dragover', e => { e.preventDefault(); dropZoneC.style.borderColor = 'var(--primary)'; });
dropZoneC.addEventListener('dragleave', () => { dropZoneC.style.borderColor = 'var(--border)'; });
dropZoneC.addEventListener('drop', e => {
  e.preventDefault();
  dropZoneC.style.borderColor = 'var(--border)';
  const f = e.dataTransfer.files[0];
  if (f) procesarArchivoContenidoMasivo(f);
});
dropZoneC.addEventListener('click', () => document.getElementById('input-file-contenido').click());
document.getElementById('input-file-contenido').addEventListener('change', e => {
  if (e.target.files[0]) procesarArchivoContenidoMasivo(e.target.files[0]);
});

const EXTENSIONES_MASIVA_VALIDAS = ['.xlsx', '.xls', '.csv'];
function tieneExtensionValida(archivo) {
  const nombre = archivo.name.toLowerCase();
  return EXTENSIONES_MASIVA_VALIDAS.some(ext => nombre.endsWith(ext));
}

async function procesarArchivoContenidoMasivo(archivo) {
  if (!tieneExtensionValida(archivo)) {
    showToast('No se puede leer el archivo: debe ser .xls, .xlsx o .csv', 'error');
    return;
  }
  archivoMasivoContenido = archivo;
  document.getElementById('nombre-archivo-masiva-contenido').textContent = archivo.name;
  try {
    await cargarXLSX_contenido();
    const buf = await archivo.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: '' });
    filasMasivasContenido = filas;
    document.getElementById('btn-validar-contenido').disabled = filas.length === 0;
    const head = document.getElementById('masiva-contenido-head');
    const body = document.getElementById('masiva-contenido-body');
    head.innerHTML = '<tr>' + CAMPOS_MASIVA_CONTENIDO.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    body.appendChild(filaMasivaContenido(NOTAS_MASIVA_CONTENIDO, 'fila-notas'));
    body.appendChild(filaMasivaContenido(TAMANO_MASIVA_CONTENIDO, 'fila-tamano'));
    body.appendChild(filaMasivaContenido(OBLIGATORIO_MASIVA_CONTENIDO.map(o => o
      ? '<span class="badge badge-obligatorio">Obligatorio</span>'
      : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
  } catch (err) {
    showToast('Error al leer el archivo: ' + err.message, 'error');
  }
}

function validarFilasContenidoMasivo(filas) {
  const errores = [];
  filas.forEach((f, i) => {
    const errs = [];
    const titulo = String(f.titulo || '').trim();
    if (!titulo) errs.push('titulo es requerido');
    else if (titulo.length > 100) errs.push('titulo no debe superar los 100 caracteres');
    const grupo = String(f.grupo ?? '').trim();
    if (grupo && !gruposCargaMasiva.some(g => g.nombre.toLowerCase() === grupo.toLowerCase())) {
      errs.push(`el grupo "${grupo}" no existe en este proyecto`);
    }
    const estadoStr = String(f.estado ?? '').trim();
    if (estadoStr && !['0', '1'].includes(estadoStr)) errs.push('estado debe ser 0 o 1');
    if (errs.length) errores.push({ fila: i + 2, errores: errs });
  });
  return errores;
}

document.getElementById('btn-validar-contenido').addEventListener('click', async () => {
  if (!masivaProyectoId) { showToast('Selecciona un proyecto antes de cargar', 'warn'); return; }
  if (!filasMasivasContenido.length) return;
  const head = document.getElementById('masiva-contenido-head');
  const body = document.getElementById('masiva-contenido-body');
  const btn = document.getElementById('btn-validar-contenido');
  btn.disabled = true;
  body.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_CONTENIDO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Validando...</td></tr>`;

  const errores = validarFilasContenidoMasivo(filasMasivasContenido);
  if (errores.length) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    errores.forEach(e => body.appendChild(filaMasivaContenido([`Fila ${e.fila}: ${e.errores.map(esc).join(', ')}`], 'fila-error')));
    showToast(`${errores.length} fila(s) con error. No se cargó ningún registro.`, 'error');
    btn.disabled = false;
    return;
  }

  body.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_CONTENIDO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Cargando registros...</td></tr>`;
  const filasPayload = filasMasivasContenido.map(f => {
    const estadoStr = String(f.estado ?? '1').trim();
    return {
      titulo: String(f.titulo || '').trim(),
      proyecto_id: masivaProyectoId,
      grupo: String(f.grupo || '').trim(),
      orden: Number(f.orden) || 0,
      activo: estadoStr === '0' ? false : true,
    };
  });

  // Todo o nada: una sola transacción en el backend; si una fila falla, no se guarda ninguna.
  try {
    const d = await apiCall('POST', '/api/blocks/masivo', { filas: filasPayload });
    head.innerHTML = '<tr>' + CAMPOS_MASIVA_CONTENIDO.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    filasMasivasContenido.forEach(f => body.appendChild(filaMasivaContenido(CAMPOS_MASIVA_CONTENIDO.map(c => esc(f[c] ?? '')))));
    showToast(d.message ?? `${d.insertados} bloque(s) creado(s) correctamente`, 'ok');
    cargarContenido();
  } catch (err) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    body.appendChild(filaMasivaContenido([esc(err.message)], 'fila-error'));
    showToast('No se guardó ningún registro: ' + err.message, 'error');
  }
  btn.disabled = false;
});

document.getElementById('btn-plantilla-contenido').addEventListener('click', async () => {
  try {
    await cargarXLSX_contenido();
    const ws = XLSX.utils.aoa_to_sheet([['titulo', 'grupo', 'orden', 'estado']]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Bloques');
    XLSX.writeFile(wb, 'plantilla_bloques.xlsx');
  } catch (err) { showToast(err.message, 'error'); }
});
