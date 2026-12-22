import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, renderConteoResultados, paginarPorAltura, cargarMisAcciones, actualizarBotonAccion, refrescarSesion, proyectosPermitidos, marcarSinProyectosAsignados, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { CREAR: 'CAT_CASO_CREAR', EDITAR: 'CAT_CASO_EDIT', ELIMINAR: 'CAT_CASO_ELIM', CARGA_MASIVA: 'CAT_CASO_CARGA' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

function activarTabCaso(target) {
  document.querySelectorAll('#modal-caso .tab-btn').forEach(b => b.classList.toggle('activo', b.dataset.tabTarget === target));
  document.getElementById('tab-general-caso').classList.toggle('activo', target === 'general-caso');
  document.getElementById('tab-contexto-caso').classList.toggle('activo', target === 'contexto-caso');
  document.getElementById('tab-contenido-caso').classList.toggle('activo', target === 'contenido-caso');
}
document.querySelectorAll('#modal-caso .tab-btn').forEach(b => {
  b.addEventListener('click', () => activarTabCaso(b.dataset.tabTarget));
});

let casos = [], bloques = [], proyectos = [], bloquesCargados = false;
let bloquePorIdActual = {};
let casoSeleccionadoId = null;
let paginaActual = 1;

function actualizarToolbar() {
  const hay = casoSeleccionadoId != null;
  actualizarBotonAccion('btn-carga-masiva-caso', accionActiva(ACCION.CARGA_MASIVA), tienePermiso(ACCION.CARGA_MASIVA));
  actualizarBotonAccion('btn-nuevo-caso', accionActiva(ACCION.CREAR), tienePermiso(ACCION.CREAR));
  actualizarBotonAccion('btn-editar-caso', accionActiva(ACCION.EDITAR), tienePermiso(ACCION.EDITAR) && hay);
  actualizarBotonAccion('btn-eliminar-caso', accionActiva(ACCION.ELIMINAR), tienePermiso(ACCION.ELIMINAR) && hay);
}

function seleccionarFila(id) {
  casoSeleccionadoId = casoSeleccionadoId === id ? null : id;
  document.querySelectorAll('#tabla-casos tr').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', Number(tr.dataset.id) === casoSeleccionadoId);
  });
  actualizarToolbar();
}
window.seleccionarFilaCaso = seleccionarFila;

function exigirSeleccion() {
  if (casoSeleccionadoId == null) { showToast('Selecciona un caso en la tabla', 'warn'); return null; }
  return casos.find(c => c.id === casoSeleccionadoId) ?? null;
}

function proyectoSeleccionado() {
  const selF = document.getElementById('filtro-proyecto-caso');
  const id = selF.value;
  if (!id) return null;
  const p = proyectos.find(x => String(x.id) === String(id));
  return p ? { id: p.id, nombre: p.nombre } : null;
}

async function cargarProyectos() {
  const d = await apiCall('GET', '/api/projects');
  proyectos = proyectosPermitidos(session, (d.proyectos || d.projects || []).filter(p => p.activo));
  const sel = document.getElementById('filtro-proyecto-caso');
  if (!marcarSinProyectosAsignados(sel, session, proyectos)) {
    sel.innerHTML = '<option value="">Seleccione un proyecto</option>';
    proyectos.forEach(p => { sel.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`; });
  }
}

function actualizarFiltroBloque(proyectoId) {
  const selF = document.getElementById('filtro-bloque-caso');
  selF.innerHTML = '<option value="">Todos</option>';
  const lista = proyectoId ? bloques.filter(b => b.activo && String(b.proyecto_id) === String(proyectoId)) : bloques.filter(b => b.activo);
  lista.forEach(b => { selF.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}

function poblarBloquesModal(proyectoId) {
  const selM = document.getElementById('c-bloque');
  selM.innerHTML = '<option value="">Seleccione el bloque...</option>';
  const lista = bloques.filter(b => b.activo && String(b.proyecto_id) === String(proyectoId));
  lista.forEach(b => { selM.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// Convierte el formato estilo WhatsApp usado en la columna "contenido" de la
// carga masiva al HTML que espera el editor Trix: *texto* -> negrita,
// _texto_ -> cursiva, una línea que inicia con "* " -> viñeta de punto, y una
// línea que inicia con "1. " (número, punto, espacio) -> viñeta numerada.
function formatoWhatsAppAHtml(texto) {
  const original = String(texto ?? '');
  if (!original.trim()) return '';
  const lineas = original.split(/\r\n|\r|\n/);

  function conFormatoEnLinea(linea) {
    return esc(linea)
      .replace(/\*(\S(?:[^*]*\S)?)\*/g, '<strong>$1</strong>')
      .replace(/_(\S(?:[^_]*\S)?)_/g, '<em>$1</em>');
  }

  if (lineas.length === 1 && !/^\*\s+/.test(lineas[0]) && !/^\d+\.\s+/.test(lineas[0])) {
    return conFormatoEnLinea(lineas[0]);
  }

  const bloques = [];
  let listaActual = null; // { tipo: 'ul' | 'ol', items: [] }
  function cerrarLista() {
    if (!listaActual) return;
    bloques.push(`<${listaActual.tipo}>${listaActual.items.map(i => `<li>${i}</li>`).join('')}</${listaActual.tipo}>`);
    listaActual = null;
  }
  lineas.forEach(linea => {
    const vineta = /^\*\s+(.*)$/.exec(linea);
    const numerada = /^\d+\.\s+(.*)$/.exec(linea);
    if (vineta) {
      if (!listaActual || listaActual.tipo !== 'ul') { cerrarLista(); listaActual = { tipo: 'ul', items: [] }; }
      listaActual.items.push(conFormatoEnLinea(vineta[1]));
    } else if (numerada) {
      if (!listaActual || listaActual.tipo !== 'ol') { cerrarLista(); listaActual = { tipo: 'ol', items: [] }; }
      listaActual.items.push(conFormatoEnLinea(numerada[1]));
    } else {
      cerrarLista();
      bloques.push(linea.trim() === '' ? '<br>' : `<div>${conFormatoEnLinea(linea)}</div>`);
    }
  });
  cerrarLista();
  return bloques.join('');
}

function filaCaso(c) {
  return `
    <tr class="fila-seleccionable${c.id === casoSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${c.id}" onclick="seleccionarFilaCaso(${c.id})">
      <td data-label="Bloque">${esc(bloquePorIdActual[c.bloque_id] || '-')}</td>
      <td data-label="Título">${esc(c.titulo)}</td>
      <td data-label="Contexto" style="color:var(--fg-muted)">${esc(c.contexto || '-')}</td>
      <td data-label="Tiempo">${c.tiempo ?? 0} min</td>
      <td data-label="Orden">${c.orden}</td>
      <td data-label="Estado"><span class="estado-pill ${c.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${c.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function filtrarYRender() {
  const proy = proyectoSeleccionado();
  const q = document.getElementById('busqueda-casos').value.toLowerCase();
  const bloqueF = document.getElementById('filtro-bloque-caso').value;
  const activoF = document.getElementById('filtro-activo-caso').value;
  if (!proy) {
    const selFProy = document.getElementById('filtro-proyecto-caso');
    const mensaje = selFProy.disabled ? 'Sin proyectos asignados' : 'Selecciona un proyecto para ver los casos.';
    document.getElementById('tabla-casos').innerHTML = `<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--fg-muted)">${mensaje}</td></tr>`;
    document.getElementById('paginador-casos').innerHTML = '';
    renderConteoResultados(document.getElementById('conteo-casos'), 0);
    actualizarToolbar();
    return;
  }
  const bloquesProyecto = new Set(bloques.filter(b => String(b.proyecto_id) === String(proy.id)).map(b => b.id));
  const lista = casos.filter(c => {
    if (!bloquesProyecto.has(c.bloque_id)) return false;
    if (bloqueF && String(c.bloque_id) !== bloqueF) return false;
    if (activoF !== '' && String(c.activo ? 1 : 0) !== activoF) return false;
    if (q && !c.titulo.toLowerCase().includes(q)) return false;
    return true;
  });

  if (casoSeleccionadoId != null && !lista.some(c => c.id === casoSeleccionadoId)) casoSeleccionadoId = null;

  renderConteoResultados(document.getElementById('conteo-casos'), lista.length);
  bloquePorIdActual = Object.fromEntries(bloques.map(b => [b.id, b.titulo]));
  const { totalPaginas, paginaActual: pa } = paginarPorAltura(document.getElementById('tabla-casos'), lista, filaCaso, paginaActual);
  paginaActual = pa;

  renderPaginador(document.getElementById('paginador-casos'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });
  actualizarToolbar();
}

async function cargarBloques() {
  if (!bloquesCargados) {
    const d = await apiCall('GET', '/api/blocks');
    bloques = d.bloques;
    bloquesCargados = true;
  }
}

async function cargarCasos() {
  try {
    await Promise.all([cargarProyectos(), cargarBloques()]);
    await refrescarTablaCasos();
  } catch (e) { showToast(e.message, 'error'); }
}

// Solo refresca los casos (la tabla), sin tocar los filtros de Proyecto/Bloque
// ya seleccionados: crear, editar o cargar casos de forma masiva no cambia
// los proyectos ni los bloques existentes.
async function refrescarTablaCasos() {
  try {
    const d = await apiCall('GET', '/api/casos');
    const tituloPorBloque = new Map(bloques.map(b => [b.id, b.titulo]));
    casos = (d.casos ?? []).sort((a, b) =>
      (a.orden - b.orden)
      || (tituloPorBloque.get(a.bloque_id) ?? '').localeCompare(tituloPorBloque.get(b.bloque_id) ?? '', 'es')
      || a.titulo.localeCompare(b.titulo, 'es')
      || a.id - b.id
    );
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('c-activo').addEventListener('change', e => {
  document.getElementById('c-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});

document.getElementById('busqueda-casos').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-bloque-caso').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-activo-caso').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-proyecto-caso').addEventListener('change', async () => {
  const proy = proyectoSeleccionado();
  if (proy) actualizarFiltroBloque(proy.id);
  else {
    document.getElementById('filtro-bloque-caso').innerHTML = '<option value="">Todos</option>';
  }
  paginaActual = 1;
  filtrarYRender();
});

document.getElementById('btn-nuevo-caso').addEventListener('click', async () => {
  if (!tienePermiso(ACCION.CREAR)) { avisarSinPermiso(); return; }
  const proy = proyectoSeleccionado();
  if (!proy) { showToast('Selecciona un proyecto primero.', 'warn'); return; }
  await cargarBloques();
  document.getElementById('caso-id').value = '';
  document.getElementById('form-caso').reset();
  document.getElementById('c-contenido-editor').editor.loadHTML('');
  document.getElementById('c-activo').checked = true;
  document.getElementById('c-activo-texto').textContent = 'Activo';
  document.getElementById('modal-caso-titulo').textContent = 'Nuevo caso';
  poblarBloquesModal(proy.id);
  activarTabCaso('general-caso');
  document.getElementById('modal-caso').classList.remove('hidden');
  setTimeout(() => document.getElementById('c-titulo').focus(), 50);
});
document.getElementById('btn-cerrar-caso').addEventListener('click', () => document.getElementById('modal-caso').classList.add('hidden'));

document.getElementById('btn-editar-caso').addEventListener('click', () => {
  if (!tienePermiso(ACCION.EDITAR)) { avisarSinPermiso(); return; }
  const c = exigirSeleccion();
  if (c) editarCaso(c.id);
});

document.getElementById('btn-eliminar-caso').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ELIMINAR)) { avisarSinPermiso(); return; }
  const c = exigirSeleccion();
  if (c) eliminarCaso(c.id, c.titulo);
});

document.getElementById('form-caso').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('caso-id').value;
  if (!document.getElementById('c-bloque').value) {
    showToast('El bloque es requerido.', 'warn'); return;
  }
  if (!document.getElementById('c-titulo').value.trim()) {
    showToast('El título es requerido.', 'warn'); return;
  }
  if (Number(document.getElementById('c-tiempo-min').value) < 1) {
    showToast('El tiempo debe ser al menos 1 minuto.', 'warn'); return;
  }
  if (!document.getElementById('c-pregunta-final').value.trim()) {
    showToast('La pregunta es obligatoria.', 'warn'); return;
  }
  const contenidoEditor = document.getElementById('c-contenido-editor');
  if (contenidoEditor.editor.getDocument().isEmpty()) {
    showToast('El contenido es obligatorio.', 'warn'); return;
  }
  const payload = {
    bloque_id: Number(document.getElementById('c-bloque').value) || undefined,
    titulo: document.getElementById('c-titulo').value.trim(),
    subtitulo: document.getElementById('c-subtitulo').value.trim(),
    contexto: document.getElementById('c-contexto').value.trim(),
    detalle: document.getElementById('c-contenido').value,
    reflexion: document.getElementById('c-pregunta-final').value.trim(),
    tiempo: Number(document.getElementById('c-tiempo-min').value) || 0,
    orden: Number(document.getElementById('c-orden').value) || 0,
    activo: document.getElementById('c-activo').checked,
  };
  try {
    if (id) await apiCall('PUT', `/api/casos/${id}`, payload);
    else await apiCall('POST', '/api/casos', payload);
    document.getElementById('modal-caso').classList.add('hidden');
    document.getElementById('c-contenido-editor').editor.loadHTML('');
    showToast(id ? 'El caso se actualizó correctamente' : 'El caso se creó correctamente', 'ok');
    await refrescarTablaCasos();
  } catch (err) { showToast(err.message, 'warn'); }
});

async function editarCaso(id) {
  try {
    await cargarBloques();
    const c = casos.find(x => x.id === id);
    if (!c) return;
    const proy = proyectoSeleccionado();
    if (proy) poblarBloquesModal(proy.id);
    document.getElementById('caso-id').value = c.id;
    const bloqueActivo = bloques.find(b => b.id === c.bloque_id && b.activo);
    document.getElementById('c-bloque').value = bloqueActivo ? c.bloque_id : '';
    document.getElementById('c-titulo').value = c.titulo;
    document.getElementById('c-subtitulo').value = c.subtitulo || '';
    document.getElementById('c-contexto').value = c.contexto || '';
    document.getElementById('c-contenido-editor').editor.loadHTML(c.detalle || '');
    document.getElementById('c-pregunta-final').value = c.reflexion || '';
    document.getElementById('c-tiempo-min').value = c.tiempo || 0;
    document.getElementById('c-orden').value = c.orden;
    document.getElementById('c-activo').checked = !!c.activo;
    document.getElementById('c-activo-texto').textContent = c.activo ? 'Activo' : 'Inactivo';
    document.getElementById('modal-caso-titulo').textContent = 'Editar caso';
    activarTabCaso('general-caso');
    document.getElementById('modal-caso').classList.remove('hidden');
    setTimeout(() => document.getElementById('c-titulo').focus(), 50);
  } catch (err) { showToast(err.message, 'error'); }
}

function eliminarCaso(id, titulo) {
  showConfirm(`¿Eliminar caso "${titulo}"?`, async () => {
    try {
      await apiCall('DELETE', `/api/casos/${id}`);
      showToast('El caso se eliminó correctamente', 'ok');
      casoSeleccionadoId = null;
      await refrescarTablaCasos();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

(async () => {
  await refrescarSesion(session);
  ({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
  actualizarToolbar();
  cargarCasos();
  activarTablaResponsiva(document.getElementById('tabla-casos').closest('.table-wrap'));
})();

let archivoMasivaCasos = null;

const CAMPOS_MASIVA_CASOS = ['bloque', 'titulo', 'subtitulo', 'orden', 'tiempo', 'estado', 'contexto', 'pregunta', 'contenido'];
const NOTAS_MASIVA_CASOS = ['ID del bloque', 'Título del caso', 'Subtítulo del caso', 'Orden del caso', 'Minutos estimados', '1 = Activo, 0 = Inactivo', 'Contexto del caso', 'Pregunta final al estudiante', 'Contenido del caso'];
const TAMANO_MASIVA_CASOS = ['-', 'Máx. 150 caracteres', 'Máx. 200 caracteres', '-', '-', '-', 'Máx. 400 caracteres', 'Máx. 250 caracteres', '*texto* = negrita, _texto_ = cursiva, "* texto" = viñeta, "1. texto" = viñeta'];
const OBLIGATORIO_MASIVA_CASOS = [true, true, false, false, false, true, false, true, true];

async function cargarXLSX_casos() {
  if (window.XLSX) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('No se pudo cargar la librería de Excel.'));
    document.head.appendChild(s);
  });
}

function filaMasivaCaso(celdas, claseFila) {
  const tr = document.createElement('tr');
  if (claseFila) tr.className = claseFila;
  celdas.forEach(c => { const td = document.createElement('td'); td.innerHTML = c; tr.appendChild(td); });
  return tr;
}

function estadoInicialMasivaCaso() {
  const head = document.getElementById('masiva-casos-head');
  const body = document.getElementById('masiva-casos-body');
  head.innerHTML = '<tr>' + CAMPOS_MASIVA_CASOS.map(c => `<th>${c}</th>`).join('') + '</tr>';
  body.innerHTML = '';
  body.appendChild(filaMasivaCaso(NOTAS_MASIVA_CASOS, 'fila-notas'));
  body.appendChild(filaMasivaCaso(TAMANO_MASIVA_CASOS, 'fila-tamano'));
  body.appendChild(filaMasivaCaso(OBLIGATORIO_MASIVA_CASOS.map(o => o
    ? '<span class="badge badge-obligatorio">Obligatorio</span>'
    : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
  archivoMasivaCasos = null;
  document.getElementById('nombre-archivo-casos-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('btn-validar-cargar-casos').disabled = true;
  document.getElementById('archivo-casos-masivo').value = '';
}

document.getElementById('btn-carga-masiva-caso').addEventListener('click', async () => {
  if (!tienePermiso(ACCION.CARGA_MASIVA)) { avisarSinPermiso(); return; }
  const proy = proyectoSeleccionado();
  if (!proy) { showToast('Selecciona un proyecto primero.', 'warn'); return; }
  estadoInicialMasivaCaso();
  document.getElementById('masiva-proyecto-nombre-caso').textContent = proy.nombre;
  document.getElementById('modal-carga-masiva-caso').classList.remove('hidden');
});

document.getElementById('btn-cerrar-carga-masiva-caso').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-caso').classList.add('hidden');
});

document.getElementById('btn-refrescar-casos-masiva').addEventListener('click', estadoInicialMasivaCaso);

document.getElementById('btn-descargar-plantilla-casos').addEventListener('click', async () => {
  try {
    await cargarXLSX_casos();
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([CAMPOS_MASIVA_CASOS]);
    XLSX.utils.book_append_sheet(wb, ws, 'Casos');
    XLSX.writeFile(wb, 'plantilla_casos.xlsx');
  } catch (err) { showToast(err.message, 'error'); }
});

const dropZonaCasos = document.getElementById('drop-zone-casos');
dropZonaCasos.addEventListener('click', () => document.getElementById('archivo-casos-masivo').click());
dropZonaCasos.addEventListener('dragover', e => { e.preventDefault(); dropZonaCasos.style.borderColor = 'var(--primary)'; dropZonaCasos.style.background = 'rgba(79,124,255,.06)'; });
dropZonaCasos.addEventListener('dragleave', () => { dropZonaCasos.style.borderColor = ''; dropZonaCasos.style.background = ''; });
dropZonaCasos.addEventListener('drop', e => { e.preventDefault(); dropZonaCasos.style.borderColor = ''; dropZonaCasos.style.background = ''; procesarArchivoCasosMasivo(e.dataTransfer.files[0]); });
document.getElementById('archivo-casos-masivo').addEventListener('change', e => procesarArchivoCasosMasivo(e.target.files[0]));

const EXTENSIONES_MASIVA_VALIDAS = ['.xlsx', '.xls', '.csv'];
function tieneExtensionValida(archivo) {
  const nombre = archivo.name.toLowerCase();
  return EXTENSIONES_MASIVA_VALIDAS.some(ext => nombre.endsWith(ext));
}

async function procesarArchivoCasosMasivo(archivo) {
  if (!archivo) return;
  if (!tieneExtensionValida(archivo)) {
    showToast('No se puede leer el archivo: debe ser .xls, .xlsx o .csv', 'error');
    return;
  }
  try {
    await cargarXLSX_casos();
    const buffer = await archivo.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: '' });
    archivoMasivaCasos = filas;
    document.getElementById('nombre-archivo-casos-masiva').textContent = `${archivo.name} - ${filas.length} fila(s)`;
    document.getElementById('btn-validar-cargar-casos').disabled = filas.length === 0;
    const head = document.getElementById('masiva-casos-head');
    const body = document.getElementById('masiva-casos-body');
    head.innerHTML = '<tr>' + CAMPOS_MASIVA_CASOS.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    body.appendChild(filaMasivaCaso(NOTAS_MASIVA_CASOS, 'fila-notas'));
    body.appendChild(filaMasivaCaso(OBLIGATORIO_MASIVA_CASOS.map(o => o
      ? '<span class="badge badge-obligatorio">Obligatorio</span>'
      : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
  } catch (err) { showToast('Error al leer el archivo: ' + err.message, 'error'); }
}

function validarFilasCasosMasivo(filas) {
  const errores = [];
  const bloquesIds = new Set(bloques.map(b => b.id));
  filas.forEach((fila, idx) => {
    const n = idx + 2;
    const errs = [];
    const titulo = String(fila.titulo ?? '').trim();
    const bloqueIdStr = String(fila.bloque ?? '').trim();
    const bloqueId = Number(bloqueIdStr);
    if (!bloqueIdStr || !Number.isInteger(bloqueId) || bloqueId <= 0) {
      errs.push('bloque debe ser un número entero positivo');
    } else if (!bloquesIds.has(bloqueId)) {
      errs.push(`bloque ${bloqueId} no existe`);
    }
    if (!titulo) errs.push('titulo es requerido');
    else if (titulo.length > 150) errs.push('titulo no debe superar los 150 caracteres');
    const subtitulo = String(fila.subtitulo ?? '').trim();
    if (subtitulo.length > 200) errs.push('subtitulo no debe superar los 200 caracteres');
    const contexto = String(fila.contexto ?? '').trim();
    if (contexto.length > 400) errs.push('contexto no debe superar los 400 caracteres');
    if (!String(fila.contenido ?? '').trim()) errs.push('contenido es obligatorio');
    const pregunta = String(fila.pregunta ?? '').trim();
    if (!pregunta) errs.push('pregunta es obligatoria');
    else if (pregunta.length > 250) errs.push('pregunta no debe superar los 250 caracteres');
    const tiempoNum = Number(fila.tiempo);
    if (!Number.isInteger(tiempoNum) || tiempoNum < 1) errs.push('tiempo debe ser un número entero de al menos 1 minuto');
    const estadoStr = String(fila.estado ?? '').trim();
    if (estadoStr && !['0', '1'].includes(estadoStr)) errs.push('estado debe ser 0 o 1');
    if (errs.length) errores.push({ fila: n, errores: errs });
  });
  return errores;
}

document.getElementById('btn-validar-cargar-casos').addEventListener('click', async () => {
  if (!archivoMasivaCasos?.length) return;
  const head = document.getElementById('masiva-casos-head');
  const body = document.getElementById('masiva-casos-body');
  const btn = document.getElementById('btn-validar-cargar-casos');
  btn.disabled = true;
  body.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_CASOS.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Validando...</td></tr>`;

  const errores = validarFilasCasosMasivo(archivoMasivaCasos);
  if (errores.length) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    errores.forEach(e => body.appendChild(filaMasivaCaso([`Fila ${e.fila}: ${e.errores.map(esc).join(', ')}`], 'fila-error')));
    showToast(`${errores.length} fila(s) con error. No se cargó ningún registro.`, 'error');
    btn.disabled = false;
    return;
  }

  body.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_CASOS.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Cargando registros...</td></tr>`;
  const filasPayload = archivoMasivaCasos.map((fila, idx) => {
    const estadoStr = String(fila.estado ?? '1').trim();
    return {
      bloque_id: Number(fila.bloque),
      titulo: String(fila.titulo ?? '').trim(),
      subtitulo: String(fila.subtitulo ?? '').trim(),
      contexto: String(fila.contexto ?? '').trim(),
      detalle: formatoWhatsAppAHtml(fila.contenido),
      reflexion: String(fila.pregunta ?? '').trim(),
      tiempo: Number(fila.tiempo) || 0,
      orden: Number(fila.orden) || idx + 1,
      activo: estadoStr === '0' ? false : true,
    };
  });

  // Todo o nada: una sola transacción en el backend; si una fila falla, no se guarda ninguna.
  try {
    const d = await apiCall('POST', '/api/casos/masivo', { filas: filasPayload });
    head.innerHTML = '<tr>' + CAMPOS_MASIVA_CASOS.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    archivoMasivaCasos.forEach(fila => body.appendChild(filaMasivaCaso(CAMPOS_MASIVA_CASOS.map(c => esc(fila[c] ?? '')))));
    showToast(d.message ?? `${d.insertados} caso(s) creado(s) correctamente`, 'ok');
    await refrescarTablaCasos();
  } catch (err) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    body.appendChild(filaMasivaCaso([esc(err.message)], 'fila-error'));
    showToast('No se guardó ningún registro: ' + err.message, 'error');
  }
  btn.disabled = false;
});
