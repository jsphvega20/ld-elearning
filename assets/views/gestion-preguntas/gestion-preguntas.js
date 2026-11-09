import { checkAuth, apiCall, logout, showToast, showConfirm } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

let preguntas = [], bloques = [], bloquesCargados = false, proyectos = [], proyectosCargados = false;
let preguntaSeleccionadaId = null;
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function tipoLabel(t) {
  return t === 'verdadero_falso' ? 'Verdadero / Falso' : 'Opción múltiple';
}

function actualizarToolbar() {
  const hay = preguntaSeleccionadaId != null;
  document.getElementById('btn-editar-pregunta').classList.toggle('inactivo', !hay);
  document.getElementById('btn-eliminar-pregunta').classList.toggle('inactivo', !hay);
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
  if (preguntaSeleccionadaId == null) { showToast('Selecciona una pregunta en la tabla primero', 'error'); return null; }
  return preguntas.find(p => p.id === preguntaSeleccionadaId) ?? null;
}

function filtrarYRender() {
  const proyF = document.getElementById('filtro-proyecto-preguntas').value;
  const tbody = document.getElementById('tabla-preguntas');
  if (!proyF) {
    tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--fg-muted)">Selecciona un proyecto para ver sus preguntas</td></tr>';
    actualizarToolbar();
    return;
  }
  const bloquesProyecto = new Set(bloques.filter(b => String(b.proyecto_id) === proyF).map(b => b.id));
  const q = document.getElementById('busqueda-preguntas').value.toLowerCase();
  const bloqueF = document.getElementById('filtro-bloque').value;
  const tipoF = document.getElementById('filtro-tipo').value;
  const lista = preguntas.filter(p => {
    if (!bloquesProyecto.has(p.bloque_id)) return false;
    if (bloqueF && String(p.bloque_id) !== bloqueF) return false;
    if (tipoF && p.tipo !== tipoF) return false;
    if (q && !p.pregunta.toLowerCase().includes(q)) return false;
    return true;
  });

  if (preguntaSeleccionadaId != null && !lista.some(p => p.id === preguntaSeleccionadaId)) preguntaSeleccionadaId = null;

  const bloquePorId = Object.fromEntries(bloques.map(b => [b.id, b.titulo]));
  tbody.innerHTML = lista.length ? lista.map(p => `
    <tr class="fila-seleccionable${p.id === preguntaSeleccionadaId ? ' fila-seleccionada' : ''}" data-id="${p.id}" onclick="seleccionarFilaPregunta(${p.id})">
      <td>${esc(bloquePorId[p.bloque_id] || '-')}</td>
      <td>${p.orden}</td>
      <td style="max-width:320px;white-space:normal">${esc(p.pregunta)}</td>
      <td>${esc(tipoLabel(p.tipo))}</td>
      <td>${p.activo ? 'Activo' : 'Inactivo'}</td>
    </tr>`).join('')
    : '<tr><td colspan="5" style="text-align:center;padding:32px;color:var(--fg-muted)">No hay preguntas para este proyecto</td></tr>';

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
    const activos = proyectos.filter(p => p.activo);
    selF.innerHTML = '<option value="">Seleccione...</option>';
    activos.forEach(p => {
      selF.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`;
    });
    if (valorAnterior && activos.some(p => String(p.id) === valorAnterior)) {
      selF.value = valorAnterior;
    } else if (activos.length === 1) {
      selF.value = String(activos[0].id);
    }
  }
}

function actualizarFiltroBloque(proyectoId) {
  const selF = document.getElementById('filtro-bloque');
  const del = proyectoId
    ? bloques.filter(b => String(b.proyecto_id) === String(proyectoId))
    : [];
  selF.innerHTML = '<option value="">Todos</option>';
  del.forEach(b => { selF.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}

function poblarBloquesModal(proyectoId) {
  const sel = document.getElementById('p-bloque');
  const activos = proyectoId
    ? bloques.filter(b => b.activo && String(b.proyecto_id) === String(proyectoId))
    : [];
  sel.innerHTML = '<option value="">Seleccione...</option>';
  activos.forEach(b => { sel.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}

async function cargarPreguntas() {
  try {
    await Promise.all([cargarProyectos(), cargarBloques()]);
    const proyF = document.getElementById('filtro-proyecto-preguntas').value;
    actualizarFiltroBloque(proyF);
    const d = await apiCall('GET', '/api/questions');
    preguntas = d.preguntas;
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-preguntas').addEventListener('input', filtrarYRender);
document.getElementById('filtro-proyecto-preguntas').addEventListener('change', () => {
  actualizarFiltroBloque(document.getElementById('filtro-proyecto-preguntas').value);
  filtrarYRender();
});
document.getElementById('filtro-bloque').addEventListener('change', filtrarYRender);
document.getElementById('filtro-tipo').addEventListener('change', filtrarYRender);

let opcionesActuales = [];
let respuestaCorrectaIdx = null;

function renderOpciones() {
  const tipo = document.getElementById('p-tipo').value;
  const seccion = document.getElementById('seccion-opciones');
  const seccionVf = document.getElementById('seccion-respuesta-vf');
  const list = document.getElementById('opciones-list');
  seccion.style.display = tipo === 'verdadero_falso' ? 'none' : '';
  seccionVf.style.display = tipo === 'verdadero_falso' ? '' : 'none';
  list.innerHTML = '';
  opcionesActuales.forEach((op, i) => {
    const row = document.createElement('div');
    row.className = 'opcion-row';
    row.innerHTML = `<input type="text" value="${esc(op)}" placeholder="Opción ${i+1}" data-idx="${i}">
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
  btnAdd.disabled = opcionesActuales.length >= 4;
  btnAdd.title = opcionesActuales.length >= 4 ? 'Máximo 4 opciones' : 'Agregar opción';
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
  const proyF = document.getElementById('filtro-proyecto-preguntas').value;
  const proy = proyectos.find(p => String(p.id) === proyF);
  if (!proy) { showToast('Selecciona un proyecto antes de agregar una pregunta', 'error'); return; }
  document.getElementById('pregunta-id').value = '';
  document.getElementById('form-pregunta').reset();
  document.getElementById('p-activo').checked = true;
  document.getElementById('p-activo-texto').textContent = 'Activo';
  document.getElementById('p-tipo').value = 'opcion_multiple';
  document.getElementById('p-respuesta-vf').checked = true;
  document.getElementById('p-respuesta-vf-texto').textContent = 'Verdadero';
  opcionesActuales = ['', ''];
  respuestaCorrectaIdx = null;
  renderOpciones();
  poblarBloquesModal(proy.id);
  document.getElementById('modal-pregunta-titulo').textContent = `Nueva pregunta - ${proy.nombre}`;
  document.getElementById('modal-pregunta').classList.remove('hidden');
  setTimeout(() => document.getElementById('p-texto').focus(), 50);
});
document.getElementById('btn-cerrar-pregunta').addEventListener('click', () => document.getElementById('modal-pregunta').classList.add('hidden'));

document.getElementById('btn-editar-pregunta').addEventListener('click', () => {
  const p = exigirSeleccion();
  if (p) editarPregunta(p.id);
});

document.getElementById('btn-eliminar-pregunta').addEventListener('click', () => {
  const p = exigirSeleccion();
  if (p) eliminarPregunta(p.id, p.pregunta.slice(0, 40));
});

document.getElementById('form-pregunta').addEventListener('submit', async e => {
  e.preventDefault();
  const tipo = document.getElementById('p-tipo').value;
  let opciones, respuesta;
  if (tipo === 'verdadero_falso') {
    opciones = ['verdadero', 'falso'];
    respuesta = document.getElementById('p-respuesta-vf').checked ? '1' : '2';
  } else {
    const conIndice = opcionesActuales.map((o, i) => ({ texto: o, i })).filter(x => x.texto.trim());
    opciones = conIndice.map(x => x.texto);
    if (opciones.length < 2) { showToast('Debe agregar al menos dos opciones', 'error'); return; }
    const posicion = respuestaCorrectaIdx == null ? -1 : conIndice.findIndex(x => x.i === respuestaCorrectaIdx);
    if (posicion === -1) { showToast('Marca cuál opción es la correcta', 'error'); return; }
    respuesta = String(posicion + 1);
  }
  const id = document.getElementById('pregunta-id').value;
  const payload = {
    bloque_id: Number(document.getElementById('p-bloque').value),
    pregunta: document.getElementById('p-texto').value,
    tipo,
    opciones,
    respuesta,
    detalle: document.getElementById('p-explicacion').value,
    orden: Number(document.getElementById('p-orden').value) || 0,
    activo: document.getElementById('p-activo').checked,
  };
  try {
    if (id) await apiCall('PUT', `/api/questions/${id}`, payload);
    else await apiCall('POST', '/api/questions', payload);
    document.getElementById('modal-pregunta').classList.add('hidden');
    showToast(id ? 'Pregunta actualizada' : 'Pregunta creada', 'ok');
    bloquesCargados = false;
    cargarPreguntas();
  } catch (err) { showToast(err.message, 'error'); }
});

async function editarPregunta(id) {
  try {
    const p = preguntas.find(x => x.id === id);
    if (!p) return;
    const bloque = bloques.find(b => b.id === p.bloque_id);
    poblarBloquesModal(bloque?.proyecto_id);
    document.getElementById('pregunta-id').value = p.id;
    document.getElementById('p-bloque').value = p.bloque_id;
    document.getElementById('p-tipo').value = p.tipo;
    document.getElementById('p-texto').value = p.pregunta;
    document.getElementById('p-orden').value = p.orden;
    document.getElementById('p-explicacion').value = p.detalle || '';
    document.getElementById('p-activo').checked = !!p.activo;
    document.getElementById('p-activo-texto').textContent = p.activo ? 'Activo' : 'Inactivo';
    opcionesActuales = Array.isArray(p.opciones) ? [...p.opciones] : [];
    respuestaCorrectaIdx = p.tipo === 'verdadero_falso' ? null : Number(p.respuesta) - 1;
    renderOpciones();
    if (p.tipo === 'verdadero_falso') {
      const esVerdadero = String(p.respuesta) === '1';
      document.getElementById('p-respuesta-vf').checked = esVerdadero;
      document.getElementById('p-respuesta-vf-texto').textContent = esVerdadero ? 'Verdadero' : 'Falso';
    }
    document.getElementById('modal-pregunta-titulo').textContent = 'Editar pregunta';
    document.getElementById('modal-pregunta').classList.remove('hidden');
    setTimeout(() => document.getElementById('p-texto').focus(), 50);
  } catch (err) { showToast(err.message, 'error'); }
}

function eliminarPregunta(id, texto) {
  showConfirm(`¿Eliminar la pregunta "${texto}..."?`, async () => {
    try {
      await apiCall('DELETE', `/api/questions/${id}`);
      showToast('Pregunta eliminada', 'ok');
      preguntaSeleccionadaId = null;
      cargarPreguntas();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

cargarPreguntas();

let archivoMasivaPreguntas = null;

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

document.getElementById('btn-carga-masiva-pregunta').addEventListener('click', () => {
  if (!document.getElementById('filtro-proyecto-preguntas').value) {
    showToast('Selecciona un proyecto antes de abrir la carga masiva', 'error');
    return;
  }
  archivoMasivaPreguntas = null;
  document.getElementById('nombre-archivo-preg-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('btn-validar-cargar-preguntas').disabled = true;
  document.getElementById('panel-resultado-preg-masiva').innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Sube un archivo para ver el resultado de la validación.</p>';
  const selP = document.getElementById('filtro-proyecto-preguntas');
  const proyNombre = selP.options[selP.selectedIndex]?.text ?? '-';
  document.getElementById('masiva-proyecto-nombre-preg').textContent = proyNombre;
  document.getElementById('modal-carga-masiva-pregunta').classList.remove('hidden');
});

document.getElementById('btn-cerrar-carga-masiva-pregunta').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-pregunta').classList.add('hidden');
});

document.getElementById('btn-descargar-plantilla-preguntas').addEventListener('click', async () => {
  try {
    await cargarXLSX_preg();
    const wb = XLSX.utils.book_new();
    const encabezados = ['bloque', 'pregunta', 'tipo', 'opcion1', 'opcion2', 'opcion3', 'opcion4', 'respuesta', 'detalle', 'orden'];
    const ws = XLSX.utils.aoa_to_sheet([encabezados]);
    ws['!cols'] = [10, 34, 8, 16, 16, 16, 16, 18, 28, 8].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, 'Preguntas');
    XLSX.writeFile(wb, 'plantilla_preguntas.xlsx');
  } catch (err) { showToast(err.message, 'error'); }
});

const dropZonaPreg = document.getElementById('drop-zone-preguntas');
dropZonaPreg.addEventListener('click', () => document.getElementById('archivo-preguntas-masivo').click());
dropZonaPreg.addEventListener('dragover', e => { e.preventDefault(); dropZonaPreg.style.borderColor = 'var(--primary)'; dropZonaPreg.style.background = 'rgba(79,124,255,.06)'; });
dropZonaPreg.addEventListener('dragleave', () => { dropZonaPreg.style.borderColor = ''; dropZonaPreg.style.background = ''; });
dropZonaPreg.addEventListener('drop', e => { e.preventDefault(); dropZonaPreg.style.borderColor = ''; dropZonaPreg.style.background = ''; procesarArchivoPregMasivo(e.dataTransfer.files[0]); });
document.getElementById('archivo-preguntas-masivo').addEventListener('change', e => procesarArchivoPregMasivo(e.target.files[0]));

async function procesarArchivoPregMasivo(archivo) {
  if (!archivo) return;
  try {
    await cargarXLSX_preg();
    const buffer = await archivo.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: '' });
    archivoMasivaPreguntas = filas;
    document.getElementById('nombre-archivo-preg-masiva').textContent = `${archivo.name} - ${filas.length} fila(s)`;
    document.getElementById('btn-validar-cargar-preguntas').disabled = filas.length === 0;
    document.getElementById('panel-resultado-preg-masiva').innerHTML = `<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">${filas.length} fila(s) listas para validar.</p>`;
  } catch (err) { showToast('Error al leer el archivo: ' + err.message, 'error'); }
}

document.getElementById('btn-validar-cargar-preguntas').addEventListener('click', async () => {
  if (!archivoMasivaPreguntas?.length) return;
  const panel = document.getElementById('panel-resultado-preg-masiva');
  const btn = document.getElementById('btn-validar-cargar-preguntas');
  btn.disabled = true;
  panel.innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Cargando registros...</p>';
  let insertadas = 0;
  const errores = [];
  for (const [idx, fila] of archivoMasivaPreguntas.entries()) {
    const texto = String(fila.pregunta ?? '').trim();
    const bloqueId = Number(fila.bloque);
    const tipoRaw = String(fila.tipo ?? '').trim();
    const tipo = tipoRaw === '1' || tipoRaw === 'opcion_multiple' ? 'opcion_multiple'
      : tipoRaw === '2' || tipoRaw === 'verdadero_falso' ? 'verdadero_falso'
      : '';
    const respNum = Number(fila.respuesta);
    const op1 = String(fila.opcion1 ?? '').trim();
    const op2 = String(fila.opcion2 ?? '').trim();
    const op3 = String(fila.opcion3 ?? '').trim();
    const op4 = String(fila.opcion4 ?? '').trim();

    if (!texto || !bloqueId) {
      errores.push({ fila: idx + 2, msg: 'bloque y pregunta son requeridos' });
      continue;
    }
    const bloqueExiste = bloques.find(b => b.id === bloqueId);
    if (!bloqueExiste) {
      errores.push({ fila: idx + 2, msg: `Bloque ${bloqueId} no existe` });
      continue;
    }
    const proyF = document.getElementById('filtro-proyecto-preguntas').value;
    if (proyF && String(bloqueExiste.proyecto_id) !== proyF) {
      errores.push({ fila: idx + 2, msg: `Bloque ${bloqueId} no pertenece al proyecto seleccionado` });
      continue;
    }
    if (!tipo) {
      errores.push({ fila: idx + 2, msg: 'tipo debe ser 1 (opcion_multiple) o 2 (verdadero/falso)' });
      continue;
    }
    if (!Number.isInteger(respNum) || respNum < 1 || respNum > 4) {
      errores.push({ fila: idx + 2, msg: 'respuesta debe ser un número del 1 al 4' });
      continue;
    }
    let opciones;
    if (tipo === 'opcion_multiple') {
      if (!op1 || !op2) {
        errores.push({ fila: idx + 2, msg: 'opcion_multiple requiere al menos opcion1 y opcion2' });
        continue;
      }
      opciones = [op1, op2, op3, op4].filter(Boolean);
      if (respNum > opciones.length) {
        errores.push({ fila: idx + 2, msg: `respuesta (${respNum}) supera el número de opciones (${opciones.length})` });
        continue;
      }
    } else {
      if (op1 || op2 || op3 || op4) {
        errores.push({ fila: idx + 2, msg: 'verdadero/falso no debe tener opciones; deja las 4 columnas vacías' });
        continue;
      }
      opciones = ['verdadero', 'falso'];
    }
    try {
      await apiCall('POST', '/api/questions', {
        bloque_id: bloqueId,
        pregunta: texto,
        tipo,
        opciones,
        respuesta: String(respNum),
        detalle: String(fila.detalle ?? '').trim(),
        orden: Number(fila.orden) || idx + 1,
      });
      insertadas++;
    } catch (err) { errores.push({ fila: idx + 2, msg: err.message }); }
  }
  if (errores.length) {
    panel.innerHTML = `
      <div style="margin-bottom:10px;display:flex;align-items:center;gap:8px">
        <svg width="16" height="16" fill="none" stroke="var(--danger)" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <strong style="font-size:.875rem;color:var(--danger)">${insertadas} cargadas, ${errores.length} con error.</strong>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${errores.map(e => `<div style="border-left:3px solid var(--danger);padding:6px 10px;border-radius:0 6px 6px 0;background:rgba(239,68,68,.07)"><div style="font-size:.78rem;font-weight:600;color:var(--danger);margin-bottom:2px">Fila ${e.fila}</div><div style="font-size:.8rem">${e.msg}</div></div>`).join('')}
      </div>`;
  } else {
    panel.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin:auto"><svg width="18" height="18" fill="none" stroke="#22c55e" stroke-width="2" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg><strong>${insertadas} preguntas cargadas correctamente.</strong></div>`;
    cargarPreguntas();
  }
  btn.disabled = false;
});
