import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const POR_PAGINA = 10;
let casos = [], bloques = [], proyectos = [], bloquesCargados = false;
let casoSeleccionadoId = null;
let paginaActual = 1;

function actualizarToolbar() {
  const hay = casoSeleccionadoId != null;
  document.getElementById('btn-editar-caso').classList.toggle('inactivo', !hay);
  document.getElementById('btn-eliminar-caso').classList.toggle('inactivo', !hay);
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
  if (casoSeleccionadoId == null) { showToast('Selecciona un caso en la tabla primero', 'warn'); return null; }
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
  proyectos = (d.proyectos || d.projects || []).filter(p => p.activo);
  const sel = document.getElementById('filtro-proyecto-caso');
  sel.innerHTML = '<option value="">Todos los proyectos</option>';
  proyectos.forEach(p => { sel.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`; });
}

function actualizarFiltroBloque(proyectoId) {
  const selF = document.getElementById('filtro-bloque-caso');
  selF.innerHTML = '<option value="">Todos</option>';
  const lista = proyectoId ? bloques.filter(b => b.activo && String(b.proyecto_id) === String(proyectoId)) : bloques.filter(b => b.activo);
  lista.forEach(b => { selF.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}

function poblarBloquesModal(proyectoId) {
  const selM = document.getElementById('c-bloque');
  selM.innerHTML = '<option value="">Seleccione...</option>';
  const lista = bloques.filter(b => b.activo && String(b.proyecto_id) === String(proyectoId));
  lista.forEach(b => { selM.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`; });
}
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function filtrarYRender() {
  const proy = proyectoSeleccionado();
  const q = document.getElementById('busqueda-casos').value.toLowerCase();
  const bloqueF = document.getElementById('filtro-bloque-caso').value;
  if (!proy) {
    document.getElementById('tabla-casos').innerHTML = '<tr><td colspan="6" style="text-align:center;padding:28px;color:var(--fg-muted)">Selecciona un proyecto para ver los casos.</td></tr>';
    document.getElementById('paginador-casos').innerHTML = '';
    actualizarToolbar();
    return;
  }
  const bloquesProyecto = new Set(bloques.filter(b => String(b.proyecto_id) === String(proy.id)).map(b => b.id));
  const lista = casos.filter(c => {
    if (!bloquesProyecto.has(c.bloque_id)) return false;
    if (bloqueF && String(c.bloque_id) !== bloqueF) return false;
    if (q && !c.titulo.toLowerCase().includes(q)) return false;
    return true;
  });

  if (casoSeleccionadoId != null && !lista.some(c => c.id === casoSeleccionadoId)) casoSeleccionadoId = null;

  const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  if (paginaActual > totalPaginas) paginaActual = totalPaginas;
  const paginaLista = lista.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  const bloquePorId = Object.fromEntries(bloques.map(b => [b.id, b.titulo]));
  document.getElementById('tabla-casos').innerHTML = paginaLista.map(c => `
    <tr class="fila-seleccionable${c.id === casoSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${c.id}" onclick="seleccionarFilaCaso(${c.id})">
      <td>${esc(bloquePorId[c.bloque_id] || '-')}</td>
      <td><strong>${esc(c.titulo)}</strong></td>
      <td style="color:var(--fg-muted)">${esc(c.contexto || '-')}</td>
      <td>${c.tiempo ?? 0} min</td>
      <td>${c.orden}</td>
      <td>${c.activo ? 'Activo' : 'Inactivo'}</td>
    </tr>`).join('');

  renderPaginador(document.getElementById('paginador-casos'), lista.length, paginaActual, POR_PAGINA, p => { paginaActual = p; filtrarYRender(); });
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
    const d = await apiCall('GET', '/api/casos');
    casos = (d.casos ?? []).sort((a, b) => a.titulo.localeCompare(b.titulo) || a.id - b.id);
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('c-activo').addEventListener('change', e => {
  document.getElementById('c-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});

document.getElementById('busqueda-casos').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-bloque-caso').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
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
  document.getElementById('modal-caso').classList.remove('hidden');
  setTimeout(() => document.getElementById('c-titulo').focus(), 50);
});
document.getElementById('btn-cerrar-caso').addEventListener('click', () => document.getElementById('modal-caso').classList.add('hidden'));

document.getElementById('btn-editar-caso').addEventListener('click', () => {
  const c = exigirSeleccion();
  if (c) editarCaso(c.id);
});

document.getElementById('btn-eliminar-caso').addEventListener('click', () => {
  const c = exigirSeleccion();
  if (c) eliminarCaso(c.id, c.titulo);
});

document.getElementById('form-caso').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('caso-id').value;
  const contenidoEditor = document.getElementById('c-contenido-editor');
  if (contenidoEditor.editor.getDocument().isEmpty()) {
    showToast('El contenido es obligatorio.', 'warn'); return;
  }
  const payload = {
    bloque_id: Number(document.getElementById('c-bloque').value) || undefined,
    titulo: document.getElementById('c-titulo').value,
    subtitulo: document.getElementById('c-subtitulo').value,
    contexto: document.getElementById('c-contexto').value,
    detalle: document.getElementById('c-contenido').value,
    reflexion: document.getElementById('c-pregunta-final').value,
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
    bloquesCargados = false;
    (async () => {
  await cargarProyectos();
  await cargarBloques();
  actualizarFiltroBloque(null);
  await cargarCasos();
})();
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
    document.getElementById('c-bloque').value = c.bloque_id || '';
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
      cargarCasos();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

cargarCasos();

let archivoMasivaCasos = null;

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

document.getElementById('btn-carga-masiva-caso').addEventListener('click', async () => {
  const proy = proyectoSeleccionado();
  if (!proy) { showToast('Selecciona un proyecto primero.', 'warn'); return; }
  archivoMasivaCasos = null;
  document.getElementById('nombre-archivo-casos-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('btn-validar-cargar-casos').disabled = true;
  document.getElementById('panel-resultado-casos-masiva').innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Sube un archivo para ver el resultado de la validación.</p>';
  document.getElementById('masiva-proyecto-nombre-caso').textContent = proy.nombre;
  document.getElementById('modal-carga-masiva-caso').classList.remove('hidden');
});

document.getElementById('btn-cerrar-carga-masiva-caso').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-caso').classList.add('hidden');
});

document.getElementById('btn-descargar-plantilla-casos').addEventListener('click', async () => {
  try {
    await cargarXLSX_casos();
    const wb = XLSX.utils.book_new();
    const encabezados = ['bloque_id', 'titulo', 'subtitulo', 'contexto', 'detalle', 'reflexion', 'tiempo', 'orden', 'activo'];
    const ws = XLSX.utils.aoa_to_sheet([encabezados]);
    ws['!cols'] = [10, 28, 22, 22, 30, 30, 12, 8, 8].map(w => ({ wch: w }));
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

async function procesarArchivoCasosMasivo(archivo) {
  if (!archivo) return;
  try {
    await cargarXLSX_casos();
    const buffer = await archivo.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: '' });
    archivoMasivaCasos = filas;
    document.getElementById('nombre-archivo-casos-masiva').textContent = `${archivo.name} - ${filas.length} fila(s)`;
    document.getElementById('btn-validar-cargar-casos').disabled = filas.length === 0;
    document.getElementById('panel-resultado-casos-masiva').innerHTML = `<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">${filas.length} fila(s) listas para validar.</p>`;
  } catch (err) { showToast('Error al leer el archivo: ' + err.message, 'error'); }
}

document.getElementById('btn-validar-cargar-casos').addEventListener('click', async () => {
  if (!archivoMasivaCasos?.length) return;
  const panel = document.getElementById('panel-resultado-casos-masiva');
  const btn = document.getElementById('btn-validar-cargar-casos');
  btn.disabled = true;
  panel.innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Cargando registros...</p>';
  let insertados = 0;
  const errores = [];
  const bloquesIds = new Set(bloques.map(b => b.id));
  for (const [idx, fila] of archivoMasivaCasos.entries()) {
    const titulo = String(fila.titulo ?? '').trim();
    const detalle = String(fila.detalle ?? '').trim();
    const bloqueId = Number(fila.bloque_id);
    if (!titulo || !bloqueId) {
      errores.push({ fila: idx + 2, msg: 'bloque_id y titulo son requeridos' });
      continue;
    }
    if (!bloquesIds.has(bloqueId)) {
      errores.push({ fila: idx + 2, msg: `bloque_id ${bloqueId} no existe en la base de datos` });
      continue;
    }
    if (!detalle) {
      errores.push({ fila: idx + 2, msg: 'detalle es obligatorio' });
      continue;
    }
    const activoStr = String(fila.activo ?? '').trim();
    if (activoStr && !['0', '1'].includes(activoStr)) {
      errores.push({ fila: idx + 2, msg: 'activo debe ser 0 o 1' });
      continue;
    }
    try {
      await apiCall('POST', '/api/casos', {
        bloque_id: bloqueId,
        titulo,
        subtitulo: String(fila.subtitulo ?? '').trim(),
        contexto: String(fila.contexto ?? '').trim(),
        detalle,
        reflexion: String(fila.reflexion ?? '').trim(),
        tiempo: Number(fila.tiempo) || 0,
        orden: Number(fila.orden) || idx + 1,
        activo: activoStr === '0' ? false : true,
      });
      insertados++;
    } catch (err) { errores.push({ fila: idx + 2, msg: err.message }); }
  }
  if (errores.length) {
    panel.innerHTML = `
      <div style="margin-bottom:10px;display:flex;align-items:center;gap:8px">
        <svg width="16" height="16" fill="none" stroke="var(--danger)" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <strong style="font-size:.875rem;color:var(--danger)">${insertados} cargados, ${errores.length} con error.</strong>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${errores.map(e => `<div style="border-left:3px solid var(--danger);padding:6px 10px;border-radius:0 6px 6px 0;background:rgba(239,68,68,.07)"><div style="font-size:.78rem;font-weight:600;color:var(--danger);margin-bottom:2px">Fila ${e.fila}</div><div style="font-size:.8rem">${e.msg}</div></div>`).join('')}
      </div>`;
  } else {
    panel.innerHTML = `<div style="display:flex;align-items:center;gap:8px;margin:auto"><svg width="18" height="18" fill="none" stroke="#22c55e" stroke-width="2" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg><strong>${insertados} casos cargados correctamente.</strong></div>`;
    bloquesCargados = false;
    cargarCasos();
  }
  btn.disabled = false;
});
