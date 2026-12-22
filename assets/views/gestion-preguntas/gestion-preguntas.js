import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, renderConteoResultados, paginarPorAltura, cargarMisAcciones, actualizarBotonAccion, refrescarSesion, proyectosPermitidos, marcarSinProyectosAsignados, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { CREAR: 'CAT_PREG_CREAR', EDITAR: 'CAT_PREG_EDIT', ELIMINAR: 'CAT_PREG_ELIM', CARGA_MASIVA: 'CAT_PREG_CARGA' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

let preguntas = [], bloques = [], bloquesCargados = false, proyectos = [], proyectosCargados = false;
let bloquePorIdActual = {};
let preguntaSeleccionadaId = null;
let paginaActual = 1;
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

// El Tipo define qué columnas usa la pregunta (opciones, verdadero/falso o
// estrellas); cambiarlo después de creada dejaría datos huérfanos, así que
// solo es editable al crear.
function habilitarTipoPregunta(habilitado) {
  const select = document.getElementById('p-tipo');
  select.disabled = !habilitado;
  select.closest('.combo-wrap')?.querySelector('.combo-display')?.classList.toggle('combo-disabled', !habilitado);
}

function activarTabPregunta(target) {
  document.querySelectorAll('#modal-pregunta .tab-btn').forEach(b => b.classList.toggle('activo', b.dataset.tabTarget === target));
  document.getElementById('tab-general-pregunta').classList.toggle('activo', target === 'general-pregunta');
  document.getElementById('tab-contenido-pregunta').classList.toggle('activo', target === 'contenido-pregunta');
  document.getElementById('tab-respuesta-pregunta').classList.toggle('activo', target === 'respuesta-pregunta');
}
document.querySelectorAll('#modal-pregunta .tab-btn').forEach(b => {
  b.addEventListener('click', () => activarTabPregunta(b.dataset.tabTarget));
});

function tipoLabel(t) {
  if (t === 'verdadero_falso') return 'Verdadero / Falso';
  if (t === 'estrella') return 'Calificación';
  return 'Opción múltiple';
}

function actualizarToolbar() {
  const hay = preguntaSeleccionadaId != null;
  actualizarBotonAccion('btn-carga-masiva-pregunta', accionActiva(ACCION.CARGA_MASIVA), tienePermiso(ACCION.CARGA_MASIVA));
  actualizarBotonAccion('btn-nueva-pregunta', accionActiva(ACCION.CREAR), tienePermiso(ACCION.CREAR));
  actualizarBotonAccion('btn-editar-pregunta', accionActiva(ACCION.EDITAR), tienePermiso(ACCION.EDITAR) && hay);
  actualizarBotonAccion('btn-eliminar-pregunta', accionActiva(ACCION.ELIMINAR), tienePermiso(ACCION.ELIMINAR) && hay);
}

function seleccionarFila(id) {
  preguntaSeleccionadaId = preguntaSeleccionadaId === id ? null : id;
  document.querySelectorAll('#tabla-preguntas tr').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', Number(tr.dataset.id) === preguntaSeleccionadaId);
  });
  actualizarToolbar();
}
window.seleccionarFilaPregunta = seleccionarFila;

function exigirSeleccion() {
  if (preguntaSeleccionadaId == null) { showToast('Selecciona una pregunta en la tabla', 'warn'); return null; }
  return preguntas.find(p => p.id === preguntaSeleccionadaId) ?? null;
}

function filaPregunta(p) {
  return `
    <tr class="fila-seleccionable${p.id === preguntaSeleccionadaId ? ' fila-seleccionada' : ''}" data-id="${p.id}" onclick="seleccionarFilaPregunta(${p.id})">
      <td data-label="Bloque">${esc(bloquePorIdActual[p.bloque_id] || '-')}</td>
      <td data-label="Pregunta" style="max-width:320px;white-space:normal">${esc(p.pregunta)}</td>
      <td data-label="Tipo">${esc(tipoLabel(p.tipo))}</td>
      <td data-label="Orden">${p.orden}</td>
      <td data-label="Estado"><span class="estado-pill ${p.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${p.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function filtrarYRender() {
  const selFProy = document.getElementById('filtro-proyecto-preguntas');
  const proyF = selFProy.value;
  const tbody = document.getElementById('tabla-preguntas');
  if (!proyF) {
    const mensaje = selFProy.disabled ? 'Sin proyectos asignados' : 'Selecciona un proyecto para ver sus preguntas';
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--fg-muted)">${mensaje}</td></tr>`;
    document.getElementById('paginador-preguntas').innerHTML = '';
    renderConteoResultados(document.getElementById('conteo-preguntas'), 0);
    actualizarToolbar();
    return;
  }
  const bloquesProyecto = new Set(bloques.filter(b => String(b.proyecto_id) === proyF).map(b => b.id));
  const q = document.getElementById('busqueda-preguntas').value.toLowerCase();
  const bloqueF = document.getElementById('filtro-bloque').value;
  const tipoF = document.getElementById('filtro-tipo').value;
  const activoF = document.getElementById('filtro-activo-preguntas').value;
  const lista = preguntas.filter(p => {
    if (!bloquesProyecto.has(p.bloque_id)) return false;
    if (bloqueF && String(p.bloque_id) !== bloqueF) return false;
    if (tipoF && p.tipo !== tipoF) return false;
    if (activoF !== '' && String(p.activo ? 1 : 0) !== activoF) return false;
    if (q && !p.pregunta.toLowerCase().includes(q)) return false;
    return true;
  });

  if (preguntaSeleccionadaId != null && !lista.some(p => p.id === preguntaSeleccionadaId)) preguntaSeleccionadaId = null;

  renderConteoResultados(document.getElementById('conteo-preguntas'), lista.length);
  bloquePorIdActual = Object.fromEntries(bloques.map(b => [b.id, b.titulo]));

  let totalPaginas = 1;
  if (lista.length) {
    ({ totalPaginas, paginaActual } = paginarPorAltura(tbody, lista, filaPregunta, paginaActual));
  } else {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--fg-muted)">No hay preguntas para este proyecto</td></tr>';
  }

  renderPaginador(document.getElementById('paginador-preguntas'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });
  actualizarToolbar();
}

async function cargarBloques() {
  if (!bloquesCargados) {
    const d = await apiCall('GET', '/api/blocks');
    bloques = d.bloques;
    bloquesCargados = true;
  }
}

async function cargarProyectos() {
  if (!proyectosCargados) {
    const selF = document.getElementById('filtro-proyecto-preguntas');
    const valorAnterior = selF.value;
    const d = await apiCall('GET', '/api/projects');
    proyectos = d.proyectos;
    proyectosCargados = true;
    const activos = proyectosPermitidos(session, proyectos.filter(p => p.activo));
    if (!marcarSinProyectosAsignados(selF, session, activos)) {
      selF.innerHTML = '<option value="">Seleccione un proyecto</option>';
      activos.forEach(p => {
        selF.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`;
      });
      if (valorAnterior && activos.some(p => String(p.id) === valorAnterior)) {
        selF.value = valorAnterior;
      }
    }
  }
}

function actualizarFiltroBloque(proyectoId) {
  const selF = document.getElementById('filtro-bloque');
  const del = proyectoId
    ? bloques.filter(b => b.activo && String(b.proyecto_id) === String(proyectoId))
    : [];
  selF.innerHTML = '<option value="">Todos</option>';
  del.forEach(b => { selF.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}

function poblarBloquesModal(proyectoId) {
  const sel = document.getElementById('p-bloque');
  const activos = proyectoId
    ? bloques.filter(b => b.activo && String(b.proyecto_id) === String(proyectoId))
    : [];
  sel.innerHTML = '<option value="">Seleccione el bloque...</option>';
  activos.forEach(b => { sel.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}

async function cargarPreguntas() {
  try {
    await Promise.all([cargarProyectos(), cargarBloques()]);
    const proyF = document.getElementById('filtro-proyecto-preguntas').value;
    actualizarFiltroBloque(proyF);
    const d = await apiCall('GET', '/api/questions');
    const tituloPorBloque = new Map(bloques.map(b => [b.id, b.titulo]));
    preguntas = (d.preguntas ?? []).sort((a, b) =>
      (a.orden - b.orden)
      || (tituloPorBloque.get(a.bloque_id) ?? '').localeCompare(tituloPorBloque.get(b.bloque_id) ?? '', 'es')
      || a.pregunta.localeCompare(b.pregunta, 'es')
      || a.id - b.id
    );
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-preguntas').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-proyecto-preguntas').addEventListener('change', () => {
  actualizarFiltroBloque(document.getElementById('filtro-proyecto-preguntas').value);
  paginaActual = 1;
  filtrarYRender();
});
document.getElementById('filtro-bloque').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-tipo').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-activo-preguntas').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });

let opcionesActuales = [];
let respuestaCorrectaIdx = null;

function renderOpciones() {
  const tipo = document.getElementById('p-tipo').value;
  const seccion = document.getElementById('seccion-opciones');
  const seccionVf = document.getElementById('seccion-respuesta-vf');
  const seccionEstrella = document.getElementById('seccion-estrella');
  const seccionExplicacion = document.getElementById('seccion-explicacion');
  const list = document.getElementById('opciones-list');
  seccion.style.display = tipo === 'opcion_multiple' ? '' : 'none';
  seccionVf.style.display = tipo === 'verdadero_falso' ? '' : 'none';
  seccionEstrella.style.display = tipo === 'estrella' ? '' : 'none';
  seccionExplicacion.style.display = tipo === 'estrella' ? 'none' : '';
  // Calificación no tiene justificación: la pestaña Respuesta no aplica.
  const tabRespuesta = document.querySelector('#modal-pregunta .tab-btn[data-tab-target="respuesta-pregunta"]');
  tabRespuesta.hidden = tipo === 'estrella';
  if (tipo === 'estrella' && tabRespuesta.classList.contains('activo')) activarTabPregunta('contenido-pregunta');
  if (tipo !== 'opcion_multiple') { list.innerHTML = ''; return; }
  list.innerHTML = '';
  opcionesActuales.forEach((op, i) => {
    const row = document.createElement('div');
    row.className = 'opcion-row';
    row.innerHTML = `<input type="text" value="${esc(op)}" maxlength="300" placeholder="Opción ${i+1} — Máx. 300 caracteres" data-idx="${i}">
      <button type="button" data-idx="${i}" class="btn-marcar-correcta${i === respuestaCorrectaIdx ? ' activa' : ''}" title="Marcar como correcta">✓</button>
      <button type="button" data-idx="${i}" class="btn-quitar-op" title="Quitar opción">x</button>`;
    list.appendChild(row);
  });
  list.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('input', () => {
      opcionesActuales[Number(inp.dataset.idx)] = inp.value;
    });
  });
  list.querySelectorAll('.btn-marcar-correcta').forEach(btn => {
    btn.addEventListener('click', () => {
      respuestaCorrectaIdx = Number(btn.dataset.idx);
      renderOpciones();
    });
  });
  list.querySelectorAll('.btn-quitar-op').forEach(btn => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.idx);
      opcionesActuales.splice(idx, 1);
      if (respuestaCorrectaIdx === idx) respuestaCorrectaIdx = null;
      else if (respuestaCorrectaIdx != null && respuestaCorrectaIdx > idx) respuestaCorrectaIdx--;
      renderOpciones();
    });
  });
  const btnAdd = document.getElementById('btn-add-opcion');
  btnAdd.hidden = opcionesActuales.length >= 4;
}

document.getElementById('p-tipo').addEventListener('change', () => {
  respuestaCorrectaIdx = null;
  renderOpciones();
});
document.getElementById('btn-add-opcion').addEventListener('click', () => {
  if (opcionesActuales.length >= 4) return;
  opcionesActuales.push('');
  renderOpciones();
});

document.getElementById('p-activo').addEventListener('change', e => {
  document.getElementById('p-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});

document.getElementById('p-respuesta-vf').addEventListener('change', e => {
  document.getElementById('p-respuesta-vf-texto').textContent = e.target.checked ? 'Verdadero' : 'Falso';
});

document.getElementById('btn-nueva-pregunta').addEventListener('click', async () => {
  if (!tienePermiso(ACCION.CREAR)) { avisarSinPermiso(); return; }
  const proyF = document.getElementById('filtro-proyecto-preguntas').value;
  const proy = proyectos.find(p => String(p.id) === proyF);
  if (!proy) { showToast('Selecciona un proyecto antes de agregar una pregunta', 'warn'); return; }
  document.getElementById('pregunta-id').value = '';
  document.getElementById('form-pregunta').reset();
  document.getElementById('p-activo').checked = true;
  document.getElementById('p-activo-texto').textContent = 'Activo';
  document.getElementById('p-tipo').value = 'opcion_multiple';
  habilitarTipoPregunta(true);
  document.getElementById('p-respuesta-vf').checked = true;
  document.getElementById('p-respuesta-vf-texto').textContent = 'Verdadero';
  document.getElementById('p-escala-max').value = '5';
  document.getElementById('p-etiqueta-min').value = '';
  document.getElementById('p-etiqueta-max').value = '';
  opcionesActuales = ['', ''];
  respuestaCorrectaIdx = null;
  renderOpciones();
  poblarBloquesModal(proy.id);
  document.getElementById('modal-pregunta-titulo').textContent = 'Nueva pregunta';
  activarTabPregunta('general-pregunta');
  document.getElementById('modal-pregunta').classList.remove('hidden');
  setTimeout(() => document.getElementById('p-texto').focus(), 50);
});
document.getElementById('btn-cerrar-pregunta').addEventListener('click', () => document.getElementById('modal-pregunta').classList.add('hidden'));

document.getElementById('btn-editar-pregunta').addEventListener('click', () => {
  if (!tienePermiso(ACCION.EDITAR)) { avisarSinPermiso(); return; }
  const p = exigirSeleccion();
  if (p) editarPregunta(p.id);
});

document.getElementById('btn-eliminar-pregunta').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ELIMINAR)) { avisarSinPermiso(); return; }
  const p = exigirSeleccion();
  if (p) eliminarPregunta(p.id, p.pregunta.slice(0, 40));
});

document.getElementById('form-pregunta').addEventListener('submit', async e => {
  e.preventDefault();
  if (!document.getElementById('p-bloque').value) {
    showToast('El bloque es requerido.', 'warn'); return;
  }
  const tipo = document.getElementById('p-tipo').value;
  if (!document.getElementById('p-texto').value.trim()) {
    showToast('La pregunta es requerida.', 'warn'); return;
  }
  let opciones, respuesta, escalaMax = 5;
  if (tipo === 'verdadero_falso') {
    opciones = ['verdadero', 'falso'];
    respuesta = document.getElementById('p-respuesta-vf').checked ? '1' : '2';
  } else if (tipo === 'estrella') {
    const etiquetaMin = document.getElementById('p-etiqueta-min').value.trim();
    const etiquetaMax = document.getElementById('p-etiqueta-max').value.trim();
    if (!etiquetaMin || !etiquetaMax) { showToast('Las etiquetas de menor y mayor valor son obligatorias', 'warn'); return; }
    opciones = [etiquetaMin, etiquetaMax];
    respuesta = '0';
    escalaMax = Number(document.getElementById('p-escala-max').value);
  } else {
    const conIndice = opcionesActuales.map((o, i) => ({ texto: o.trim(), i })).filter(x => x.texto);
    opciones = conIndice.map(x => x.texto);
    if (opciones.length < 2) { showToast('Debe agregar al menos dos opciones', 'warn'); return; }
    const posicion = respuestaCorrectaIdx == null ? -1 : conIndice.findIndex(x => x.i === respuestaCorrectaIdx);
    if (posicion === -1) { showToast('Marca cuál opción es la correcta', 'warn'); return; }
    respuesta = String(posicion + 1);
  }
  const id = document.getElementById('pregunta-id').value;
  const payload = {
    bloque_id: Number(document.getElementById('p-bloque').value),
    pregunta: document.getElementById('p-texto').value.trim(),
    tipo,
    opciones,
    respuesta,
    escala_max: escalaMax,
    detalle: tipo === 'estrella' ? '' : document.getElementById('p-explicacion').value.trim(),
    orden: Number(document.getElementById('p-orden').value) || 0,
    activo: document.getElementById('p-activo').checked,
  };
  try {
    if (id) await apiCall('PUT', `/api/questions/${id}`, payload);
    else await apiCall('POST', '/api/questions', payload);
    document.getElementById('modal-pregunta').classList.add('hidden');
    showToast(id ? 'La pregunta se actualizó correctamente' : 'La pregunta se creó correctamente', 'ok');
    bloquesCargados = false;
    cargarPreguntas();
  } catch (err) { showToast(err.message, 'warn'); }
});

async function editarPregunta(id) {
  try {
    const p = preguntas.find(x => x.id === id);
    if (!p) return;
    const bloque = bloques.find(b => b.id === p.bloque_id);
    poblarBloquesModal(bloque?.proyecto_id);
    document.getElementById('pregunta-id').value = p.id;
    document.getElementById('p-bloque').value = bloque?.activo ? p.bloque_id : '';
    document.getElementById('p-tipo').value = p.tipo;
    habilitarTipoPregunta(false);
    document.getElementById('p-texto').value = p.pregunta;
    document.getElementById('p-orden').value = p.orden;
    document.getElementById('p-explicacion').value = p.detalle || '';
    document.getElementById('p-activo').checked = !!p.activo;
    document.getElementById('p-activo-texto').textContent = p.activo ? 'Activo' : 'Inactivo';
    opcionesActuales = Array.isArray(p.opciones) ? [...p.opciones] : [];
    respuestaCorrectaIdx = p.tipo === 'opcion_multiple' ? Number(p.respuesta) - 1 : null;
    renderOpciones();
    if (p.tipo === 'verdadero_falso') {
      const esVerdadero = String(p.respuesta) === '1';
      document.getElementById('p-respuesta-vf').checked = esVerdadero;
      document.getElementById('p-respuesta-vf-texto').textContent = esVerdadero ? 'Verdadero' : 'Falso';
    }
    if (p.tipo === 'estrella') {
      document.getElementById('p-escala-max').value = String(p.escala_max ?? 5);
      document.getElementById('p-etiqueta-min').value = p.opciones?.[0] ?? '';
      document.getElementById('p-etiqueta-max').value = p.opciones?.[1] ?? '';
    }
    document.getElementById('modal-pregunta-titulo').textContent = 'Editar pregunta';
    activarTabPregunta('general-pregunta');
    document.getElementById('modal-pregunta').classList.remove('hidden');
    setTimeout(() => document.getElementById('p-texto').focus(), 50);
  } catch (err) { showToast(err.message, 'error'); }
}

function eliminarPregunta(id, texto) {
  showConfirm(`¿Eliminar la pregunta "${texto}..."?`, async () => {
    try {
      await apiCall('DELETE', `/api/questions/${id}`);
      showToast('La pregunta se eliminó correctamente', 'ok');
      preguntaSeleccionadaId = null;
      cargarPreguntas();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

(async () => {
  await refrescarSesion(session);
  ({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
  actualizarToolbar();
  cargarPreguntas();
  activarTablaResponsiva(document.getElementById('tabla-preguntas').closest('.table-wrap'));
})();

let archivoMasivaPreguntas = null;
let archivoMasivaWB = null;

const HOJAS_MASIVA_PREG = {
  opcion_multiple: 'Opcion multiple',
  verdadero_falso: 'Verdadero o Falso',
  estrella: 'Calificacion',
};

// Nombre del archivo de plantilla descargado, uno por tipo: cada carga
// masiva de preguntas es de un solo tipo a la vez, no se mezclan.
const ARCHIVO_PLANTILLA_PREG = {
  opcion_multiple: 'plantilla_preguntas_opcion_multiple.xlsx',
  verdadero_falso: 'plantilla_preguntas_verdadero_o_falso.xlsx',
  estrella: 'plantilla_preguntas_calificacion.xlsx',
};

const REFERENCIA_MASIVA_PREG = {
  opcion_multiple: [
    ['bloque', 'ID del bloque', '*', '-'],
    ['pregunta', 'Texto de la pregunta', '*', 'Máx. 250 caracteres'],
    ['opcion1', 'Primera opción de respuesta', '*', 'Máx. 300 caracteres'],
    ['opcion2', 'Segunda opción de respuesta', '*', 'Máx. 300 caracteres'],
    ['opcion3', 'Tercera opción de respuesta', '', 'Máx. 300 caracteres'],
    ['opcion4', 'Cuarta opción de respuesta', '', 'Máx. 300 caracteres'],
    ['respuesta', 'Número de la opción correcta', '*', '-'],
    ['justificacion', 'Justificación de la respuesta correcta', '', 'Máx. 500 caracteres'],
    ['orden', 'Orden de la pregunta', '', '-'],
    ['estado', '1 = Activo, 0 = Inactivo', '*', '-'],
  ],
  verdadero_falso: [
    ['bloque', 'ID del bloque', '*', '-'],
    ['pregunta', 'Texto de la pregunta', '*', 'Máx. 250 caracteres'],
    ['respuesta', '1 = Verdadero, 0 = Falso', '*', '-'],
    ['justificacion', 'Justificación de la respuesta correcta', '', 'Máx. 500 caracteres'],
    ['orden', 'Orden de la pregunta', '', '-'],
    ['estado', '1 = Activo, 0 = Inactivo', '*', '-'],
  ],
  estrella: [
    ['bloque', 'ID del bloque', '*', '-'],
    ['pregunta', 'Texto de la pregunta', '*', 'Máx. 250 caracteres'],
    ['escala', 'Cantidad de niveles de la escala', '*', 'Entero de 3 a 10'],
    ['etiqueta_min', 'Texto para el nivel mínimo', '*', 'Máx. 100 caracteres'],
    ['etiqueta_max', 'Texto para el nivel máximo', '*', 'Máx. 100 caracteres'],
    ['orden', 'Orden de la pregunta', '', '-'],
    ['estado', '1 = Activo, 0 = Inactivo', '*', '-'],
  ],
};

// Solo cambia lo que se muestra como encabezado de columna en la tabla de
// referencia (no el nombre real de la columna, que sigue siendo el de
// REFERENCIA_MASIVA_PREG: así la plantilla descargable y el parseo del
// archivo real no cambian).
const ETIQUETA_VISUAL_COLUMNA_PREG = {
  etiqueta_min: 'Etiqueta Mínimo',
  etiqueta_max: 'Etiqueta Máximo',
};

// Solo para la tabla de referencia que se muestra antes de cargar el archivo:
// unifica las 4 columnas de opcion1..opcion4 en una sola fila visual. La
// plantilla descargable y el parseo del archivo real siguen usando las 4
// columnas por separado (REFERENCIA_MASIVA_PREG, arriba).
const REFERENCIA_VISUAL_MASIVA_PREG = {
  opcion_multiple: [
    ['bloque', 'ID del bloque', '*', '-'],
    ['pregunta', 'Texto de la pregunta', '*', 'Máx. 250 caracteres'],
    ['opciones', 'Opciones de respuesta (Hasta 4)', 'mixta', 'Máx. 300 caracteres (Cada opción)'],
    ['respuesta', 'Número de la opción correcta', '*', '-'],
    ['justificacion', 'Justificación de la respuesta correcta', '', 'Máx. 500 caracteres'],
    ['orden', 'Orden de la pregunta', '', '-'],
    ['estado', '1 = Activo, 0 = Inactivo', '*', '-'],
  ],
};

async function cargarXLSX_preg() {
  if (window.XLSX) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('No se pudo cargar la librería de Excel.'));
    document.head.appendChild(s);
  });
}

function getTipoMasivaPreg() {
  return document.querySelector('input[name="masiva-tipo-preg-radio"]:checked')?.value ?? 'opcion_multiple';
}

function filaMasivaPreg(celdas, claseFila) {
  const tr = document.createElement('tr');
  if (claseFila) tr.className = claseFila;
  celdas.forEach(c => { const td = document.createElement('td'); td.innerHTML = c; tr.appendChild(td); });
  return tr;
}

function renderTablaReferenciaPreg() {
  const tipo = getTipoMasivaPreg();
  const defs = REFERENCIA_VISUAL_MASIVA_PREG[tipo] ?? REFERENCIA_MASIVA_PREG[tipo];
  const head = document.getElementById('masiva-preguntas-head');
  const body = document.getElementById('masiva-preguntas-body');
  head.innerHTML = '<tr>' + defs.map(([campo]) => `<th>${ETIQUETA_VISUAL_COLUMNA_PREG[campo] ?? campo}</th>`).join('') + '</tr>';
  body.innerHTML = '';
  body.appendChild(filaMasivaPreg(defs.map(([, nota]) => nota), 'fila-notas'));
  body.appendChild(filaMasivaPreg(defs.map(([, , , tamano]) => tamano), 'fila-tamano'));
  body.appendChild(filaMasivaPreg(defs.map(([, , obl]) => {
    if (obl === 'mixta') return '<span class="badge badge-obligatorio">Obligatorio 1 y 2</span> <span class="badge badge-opcional">Opcional 3 y 4</span>';
    return obl === '*'
      ? '<span class="badge badge-obligatorio">Obligatorio</span>'
      : '<span class="badge badge-opcional">Opcional</span>';
  }), 'fila-obligatorio'));
}

function actualizarFilasDesdeTipoPreg() {
  const btn = document.getElementById('btn-validar-cargar-preguntas');
  if (!archivoMasivaWB) {
    archivoMasivaPreguntas = null;
    btn.disabled = true;
    return;
  }
  const tipo = getTipoMasivaPreg();
  const hoja = HOJAS_MASIVA_PREG[tipo];
  // Cada archivo es de un solo tipo: si no hay una pestaña con ese nombre
  // exacto, se usa igual la primera (y única) hoja del archivo.
  const ws = archivoMasivaWB.Sheets[hoja] ?? archivoMasivaWB.Sheets[archivoMasivaWB.SheetNames[0]];
  const filas = ws ? XLSX.utils.sheet_to_json(ws, { defval: '' }) : [];
  archivoMasivaPreguntas = filas;
  btn.disabled = filas.length === 0;
}

// Cambiar de tipo obliga a volver a seleccionar el archivo: cada tipo tiene
// su propia plantilla, nunca se reutiliza un archivo ya cargado para otro tipo.
function limpiarArchivoMasivaPreg() {
  archivoMasivaPreguntas = null;
  archivoMasivaWB = null;
  document.getElementById('nombre-archivo-preg-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('archivo-preguntas-masivo').value = '';
  document.getElementById('btn-validar-cargar-preguntas').disabled = true;
  renderTablaReferenciaPreg();
}

document.querySelectorAll('input[name="masiva-tipo-preg-radio"]').forEach(radio => {
  radio.addEventListener('change', limpiarArchivoMasivaPreg);
});

function estadoInicialMasivaPreguntas() {
  document.querySelector('input[name="masiva-tipo-preg-radio"][value="opcion_multiple"]').checked = true;
  limpiarArchivoMasivaPreg();
}

document.getElementById('btn-carga-masiva-pregunta').addEventListener('click', () => {
  if (!tienePermiso(ACCION.CARGA_MASIVA)) { avisarSinPermiso(); return; }
  if (!document.getElementById('filtro-proyecto-preguntas').value) {
    showToast('Selecciona un proyecto antes de abrir la carga masiva', 'warn');
    return;
  }
  estadoInicialMasivaPreguntas();
  const selP = document.getElementById('filtro-proyecto-preguntas');
  const proyNombre = selP.options[selP.selectedIndex]?.text ?? '-';
  document.getElementById('masiva-proyecto-nombre-preg').textContent = proyNombre;
  document.getElementById('modal-carga-masiva-pregunta').classList.remove('hidden');
});

document.getElementById('btn-cerrar-carga-masiva-pregunta').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-pregunta').classList.add('hidden');
});

document.getElementById('btn-refrescar-preguntas-masiva').addEventListener('click', estadoInicialMasivaPreguntas);

document.getElementById('btn-descargar-plantilla-preguntas').addEventListener('click', async () => {
  try {
    await cargarXLSX_preg();
    const tipo = getTipoMasivaPreg();
    const encabezados = REFERENCIA_MASIVA_PREG[tipo].map(([campo]) => campo);
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([encabezados]);
    XLSX.utils.book_append_sheet(wb, ws, HOJAS_MASIVA_PREG[tipo]);
    XLSX.writeFile(wb, ARCHIVO_PLANTILLA_PREG[tipo]);
    showToast('Plantilla descargada', 'ok');
  } catch (err) { showToast(err.message, 'error'); }
});

const dropZonaPreg = document.getElementById('drop-zone-preguntas');
dropZonaPreg.addEventListener('click', () => document.getElementById('archivo-preguntas-masivo').click());
dropZonaPreg.addEventListener('dragover', e => { e.preventDefault(); dropZonaPreg.style.borderColor = 'var(--primary)'; dropZonaPreg.style.background = 'rgba(79,124,255,.06)'; });
dropZonaPreg.addEventListener('dragleave', () => { dropZonaPreg.style.borderColor = ''; dropZonaPreg.style.background = ''; });
dropZonaPreg.addEventListener('drop', e => { e.preventDefault(); dropZonaPreg.style.borderColor = ''; dropZonaPreg.style.background = ''; procesarArchivoPregMasivo(e.dataTransfer.files[0]); });
document.getElementById('archivo-preguntas-masivo').addEventListener('change', e => procesarArchivoPregMasivo(e.target.files[0]));

const EXTENSIONES_MASIVA_VALIDAS = ['.xlsx', '.xls', '.csv'];
function tieneExtensionValida(archivo) {
  const nombre = archivo.name.toLowerCase();
  return EXTENSIONES_MASIVA_VALIDAS.some(ext => nombre.endsWith(ext));
}

async function procesarArchivoPregMasivo(archivo) {
  if (!archivo) return;
  if (!tieneExtensionValida(archivo)) {
    showToast('No se puede leer el archivo: debe ser .xls, .xlsx o .csv', 'error');
    return;
  }
  try {
    await cargarXLSX_preg();
    const buffer = await archivo.arrayBuffer();
    archivoMasivaWB = XLSX.read(buffer, { type: 'array' });
    document.getElementById('nombre-archivo-preg-masiva').textContent = archivo.name;
    renderTablaReferenciaPreg();
    actualizarFilasDesdeTipoPreg();
  } catch (err) { showToast('Error al leer el archivo: ' + err.message, 'error'); }
}

function validarFilasPreguntasMasivo(filas, tipo) {
  const errores = [];
  const proyF = document.getElementById('filtro-proyecto-preguntas').value;
  filas.forEach((fila, idx) => {
    const n = idx + 2;
    const errs = [];
    const texto = String(fila.pregunta ?? '').trim();
    const bloqueIdStr = String(fila.bloque ?? '').trim();
    const bloqueId = Number(bloqueIdStr);
    if (!bloqueIdStr || !Number.isInteger(bloqueId) || bloqueId <= 0) {
      errs.push('bloque debe ser un número entero positivo');
    } else {
      const bloqueExiste = bloques.find(b => b.id === bloqueId);
      if (!bloqueExiste) errs.push(`bloque ${bloqueId} no existe`);
      else if (proyF && String(bloqueExiste.proyecto_id) !== proyF) errs.push(`bloque ${bloqueId} no pertenece al proyecto seleccionado`);
    }
    if (!texto) errs.push('pregunta es requerida');
    else if (texto.length > 250) errs.push('pregunta no debe superar los 250 caracteres');
    const justificacion = String(fila.justificacion ?? '').trim();
    if (justificacion.length > 500) errs.push('justificacion no debe superar los 500 caracteres');
    const estadoStr = String(fila.estado ?? '').trim();
    if (estadoStr && !['0', '1'].includes(estadoStr)) errs.push('estado debe ser 0 o 1');

    if (tipo === 'opcion_multiple') {
      const op1 = String(fila.opcion1 ?? '').trim();
      const op2 = String(fila.opcion2 ?? '').trim();
      if (!op1 || !op2) {
        errs.push('Opción 1 y opción 2 son requeridas');
      } else {
        const op3 = String(fila.opcion3 ?? '').trim();
        const op4 = String(fila.opcion4 ?? '').trim();
        const opciones = [op1, op2, op3, op4].filter(Boolean);
        if (opciones.some(o => o.length > 300)) errs.push('cada opción no debe superar los 300 caracteres');
        const respNum = Number(fila.respuesta);
        if (!Number.isInteger(respNum) || respNum < 1 || respNum > opciones.length) {
          errs.push(`respuesta debe ser un número del 1 al ${opciones.length}`);
        }
      }
    } else if (tipo === 'verdadero_falso') {
      const respNum = Number(fila.respuesta);
      if (respNum !== 1 && respNum !== 0) errs.push('respuesta debe ser 1 (Verdadero) o 0 (Falso)');
    } else {
      const etiquetaMin = String(fila.etiqueta_min ?? '').trim();
      const etiquetaMax = String(fila.etiqueta_max ?? '').trim();
      if (!etiquetaMin || !etiquetaMax) errs.push('Etiqueta mínimo y Etiqueta máximo son obligatorias');
      else if (etiquetaMin.length > 100 || etiquetaMax.length > 100) errs.push('Etiqueta mínimo y Etiqueta máximo no deben superar los 100 caracteres');
      const escalaStr = String(fila.escala ?? '').trim();
      const escalaNum = Number(escalaStr);
      if (!escalaStr || !Number.isInteger(escalaNum) || escalaNum < 3 || escalaNum > 10) {
        errs.push('escala debe ser un número entero del 3 al 10');
      }
    }
    if (errs.length) errores.push({ fila: n, errores: errs });
  });
  return errores;
}

function construirPayloadPregunta(fila, tipo, idx) {
  const estadoStr = String(fila.estado ?? '').trim();
  let opciones, respuesta;
  let detalle = String(fila.justificacion ?? '').trim();
  if (tipo === 'opcion_multiple') {
    const op1 = String(fila.opcion1 ?? '').trim();
    const op2 = String(fila.opcion2 ?? '').trim();
    const op3 = String(fila.opcion3 ?? '').trim();
    const op4 = String(fila.opcion4 ?? '').trim();
    opciones = [op1, op2, op3, op4].filter(Boolean);
    respuesta = String(Number(fila.respuesta));
  } else if (tipo === 'verdadero_falso') {
    // El archivo usa 1 = Verdadero, 0 = Falso; internamente la respuesta se
    // guarda como posición dentro de opciones (1 = verdadero, 2 = falso),
    // igual que en el resto del sistema (creación manual, quiz, reportes).
    opciones = ['verdadero', 'falso'];
    respuesta = Number(fila.respuesta) === 1 ? '1' : '2';
  } else {
    opciones = [String(fila.etiqueta_min ?? '').trim(), String(fila.etiqueta_max ?? '').trim()];
    respuesta = '0';
    detalle = '';
  }
  return {
    bloque_id: Number(fila.bloque),
    pregunta: String(fila.pregunta ?? '').trim(),
    tipo,
    opciones,
    respuesta,
    detalle,
    escala_max: tipo === 'estrella' ? Number(fila.escala) : 5,
    orden: Number(fila.orden) || idx + 1,
    activo: estadoStr === '0' ? false : true,
  };
}

document.getElementById('btn-validar-cargar-preguntas').addEventListener('click', async () => {
  if (!archivoMasivaPreguntas?.length) return;
  const tipo = getTipoMasivaPreg();
  const campos = REFERENCIA_MASIVA_PREG[tipo].map(([c]) => c);
  const head = document.getElementById('masiva-preguntas-head');
  const body = document.getElementById('masiva-preguntas-body');
  const btn = document.getElementById('btn-validar-cargar-preguntas');
  btn.disabled = true;
  body.innerHTML = `<tr><td colspan="${campos.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Validando...</td></tr>`;

  const errores = validarFilasPreguntasMasivo(archivoMasivaPreguntas, tipo);
  if (errores.length) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    errores.forEach(e => body.appendChild(filaMasivaPreg([`Fila ${e.fila}: ${e.errores.map(esc).join(', ')}`], 'fila-error')));
    showToast(`${errores.length} fila(s) con error. No se cargó ninguna pregunta.`, 'error');
    btn.disabled = false;
    return;
  }

  body.innerHTML = `<tr><td colspan="${campos.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Cargando registros...</td></tr>`;
  const filasPayload = archivoMasivaPreguntas.map((fila, idx) => construirPayloadPregunta(fila, tipo, idx));

  // Todo o nada: una sola transacción en el backend; si una fila falla, no se guarda ninguna.
  try {
    const d = await apiCall('POST', '/api/questions/masivo', { filas: filasPayload });
    head.innerHTML = '<tr>' + campos.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    archivoMasivaPreguntas.forEach(fila => body.appendChild(filaMasivaPreg(campos.map(c => esc(fila[c] ?? '')))));
    showToast(d.message ?? `${d.insertados} pregunta(s) creada(s) correctamente`, 'ok');
    cargarPreguntas();
  } catch (err) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    body.appendChild(filaMasivaPreg([esc(err.message)], 'fila-error'));
    showToast('No se guardó ninguna pregunta: ' + err.message, 'error');
  }
  btn.disabled = false;
});
