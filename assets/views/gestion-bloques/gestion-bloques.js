import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const POR_PAGINA = 10;
let bloques = [], proyectos = [], proyectosCargados = false, modalProyectoId = 0, masivaProyectoId = 0;
let bloqueSeleccionadoId = null;
let paginaActual = 1;
function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function actualizarToolbar() {
  const hay = bloqueSeleccionadoId != null;
  document.getElementById('btn-editar-bloque').classList.toggle('inactivo', !hay);
  document.getElementById('btn-eliminar-bloque').classList.toggle('inactivo', !hay);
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
  if (bloqueSeleccionadoId == null) { showToast('Selecciona un bloque en la tabla primero', 'warn'); return null; }
  return bloques.find(b => b.id === bloqueSeleccionadoId) ?? null;
}

function filtrarYRender() {
  const proyF = document.getElementById('filtro-proyecto-contenido').value;
  const tbody = document.getElementById('tabla-contenido');
  if (!proyF) {
    tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--fg-muted)">Selecciona un proyecto para ver sus bloques</td></tr>';
    document.getElementById('paginador-contenido').innerHTML = '';
    actualizarToolbar();
    return;
  }
  const q = document.getElementById('busqueda-contenido').value.toLowerCase();
  const lista = bloques.filter(b => {
    if (String(b.proyecto_id) !== proyF) return false;
    if (q && !b.titulo.toLowerCase().includes(q)) return false;
    return true;
  });

  if (bloqueSeleccionadoId != null && !lista.some(b => b.id === bloqueSeleccionadoId)) bloqueSeleccionadoId = null;

  const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  if (paginaActual > totalPaginas) paginaActual = totalPaginas;
  const paginaLista = lista.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  tbody.innerHTML = paginaLista.length ? paginaLista.map(b => `
    <tr class="fila-seleccionable${b.id === bloqueSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${b.id}" onclick="seleccionarFilaBloque(${b.id})">
      <td style="color:var(--fg-muted);font-size:.85rem">${b.id}</td>
      <td><strong>${esc(b.titulo)}</strong></td>
      <td>${esc(b.proyecto_nombre || '-')}</td>
      <td style="color:var(--fg-muted)">${esc(b.descripcion || '-')}</td>
      <td style="text-align:center;color:var(--fg-muted)">${b.orden ?? 0}</td>
      <td>${b.activo ? 'Activo' : 'Inactivo'}</td>
    </tr>`).join('')
    : '<tr><td colspan="6" style="text-align:center;padding:32px;color:var(--fg-muted)">No hay bloques para este proyecto</td></tr>';

  renderPaginador(document.getElementById('paginador-contenido'), lista.length, paginaActual, POR_PAGINA, p => { paginaActual = p; filtrarYRender(); });
  actualizarToolbar();
}

async function cargarProyectos() {
  if (!proyectosCargados) {
    const selF = document.getElementById('filtro-proyecto-contenido');
    const valorAnterior = selF.value;

    const d = await apiCall('GET', '/api/projects');
    proyectos = d.proyectos.filter(p => p.activo);
    proyectosCargados = true;

    selF.innerHTML = '<option value="">Sin proyecto</option>';
    proyectos.forEach(p => {
      selF.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`;
    });
    if (valorAnterior) selF.value = valorAnterior;
  }
}

function proyectoSeleccionado() {
  const selF = document.getElementById('filtro-proyecto-contenido');
  const id = selF.value;
  if (!id) return null;
  return proyectos.find(p => String(p.id) === id) || null;
}

async function cargarContenido() {
  try {
    await cargarProyectos();
    const d = await apiCall('GET', '/api/blocks');
    bloques = (d.bloques ?? []).sort((a, b) => a.titulo.localeCompare(b.titulo) || a.id - b.id);
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-contenido').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-proyecto-contenido').addEventListener('change', () => {
  paginaActual = 1;
  filtrarYRender();
});

document.getElementById('b-activo').addEventListener('change', e => {
  document.getElementById('b-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});

document.getElementById('btn-nuevo-bloque').addEventListener('click', async () => {
  await cargarProyectos();
  const proy = proyectoSeleccionado();
  if (!proy) { showToast('Selecciona un proyecto antes de agregar un bloque', 'warn'); return; }
  document.getElementById('bloque-id').value = '';
  document.getElementById('form-bloque').reset();
  document.getElementById('b-activo').checked = true;
  document.getElementById('b-activo-texto').textContent = 'Activo';
  modalProyectoId = proy.id;
  document.getElementById('modal-bloque-titulo').textContent = 'Nuevo bloque';
  document.getElementById('modal-bloque').classList.remove('hidden');
  setTimeout(() => document.getElementById('b-titulo').focus(), 50);
});
document.getElementById('btn-cerrar-bloque').addEventListener('click', () => document.getElementById('modal-bloque').classList.add('hidden'));

document.getElementById('btn-editar-bloque').addEventListener('click', () => {
  const b = exigirSeleccion();
  if (b) editarBloque(b.id);
});

document.getElementById('btn-eliminar-bloque').addEventListener('click', () => {
  const b = exigirSeleccion();
  if (b) eliminarBloque(b.id, b.titulo);
});

document.getElementById('form-bloque').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('bloque-id').value;
  const payload = {
    titulo: document.getElementById('b-titulo').value,
    proyecto_id: modalProyectoId || undefined,
    descripcion: document.getElementById('b-descripcion').value,
    orden: Number(document.getElementById('b-orden').value) || 0,
    activo: document.getElementById('b-activo').checked,
  };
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
    document.getElementById('b-descripcion').value = b.descripcion || '';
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

cargarContenido();

let archivoMasivoContenido = null;
let filasMasivasContenido = [];

function cargarXLSX_contenido() {
  return new Promise(resolve => {
    if (window.XLSX) { resolve(); return; }
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = resolve;
    document.head.appendChild(s);
  });
}

document.getElementById('btn-carga-masiva-contenido').addEventListener('click', async () => {
  await cargarProyectos();
  const proy = proyectoSeleccionado();
  if (!proy) { showToast('Selecciona un proyecto antes de realizar una carga masiva', 'warn'); return; }
  archivoMasivoContenido = null;
  filasMasivasContenido = [];
  document.getElementById('input-file-contenido').value = '';
  document.getElementById('panel-resultado-masiva-contenido').innerHTML =
    '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Sube un archivo para ver el resultado de la validación.</p>';
  document.getElementById('btn-validar-contenido').disabled = true;
  masivaProyectoId = proy.id;
  document.getElementById('masiva-proyecto-nombre').textContent = proy.nombre;
  document.getElementById('modal-carga-masiva-contenido').classList.remove('hidden');
});

document.getElementById('btn-cancelar-carga-contenido').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-contenido').classList.add('hidden');
});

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

async function procesarArchivoContenidoMasivo(archivo) {
  archivoMasivoContenido = archivo;
  const nombreEl = document.getElementById('nombre-archivo-masiva-contenido');
  if (nombreEl) nombreEl.textContent = archivo.name;
  const panel = document.getElementById('panel-resultado-masiva-contenido');
  panel.innerHTML = '<p style="color:var(--fg-muted);text-align:center">Leyendo archivo...</p>';
  try {
    await cargarXLSX_contenido();
    const buf = await archivo.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: '' });
    filasMasivasContenido = validarFilasContenidoMasivo(filas);
    mostrarResultadoMasivoContenido(filasMasivasContenido, panel);
    document.getElementById('btn-validar-contenido').disabled =
      filasMasivasContenido.filter(f => f._error).length === filasMasivasContenido.length;
  } catch (err) {
    panel.innerHTML = `<p style="color:var(--danger);text-align:center">Error al leer el archivo: ${err.message}</p>`;
  }
}

function validarFilasContenidoMasivo(filas) {
  return filas.map((f, i) => {
    const errores = [];
    if (!String(f.titulo || '').trim()) errores.push('Título es requerido');
    return {
      _fila: i + 2,
      titulo: String(f.titulo || '').trim(),
      descripcion: String(f.descripcion || '').trim(),
      orden: Number(f.orden) || 0,
      activo: f.activo === 0 || f.activo === '0' || f.activo === false ? 0 : 1,
      _error: errores.length ? errores.join(', ') : null,
    };
  });
}

function mostrarResultadoMasivoContenido(filas, panel) {
  const mal = filas.filter(f => f._error).length;
  const ok = filas.length - mal;
  if (mal > 0) {
    panel.innerHTML = `
      <div style="margin-bottom:10px;display:flex;align-items:center;gap:8px">
        <svg width="16" height="16" fill="none" stroke="var(--danger)" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <strong style="font-size:.875rem;color:var(--danger)">${mal} fila(s) con error.${ok > 0 ? ` ${ok} fila(s) válida(s).` : ' No se cargará ningún registro.'}</strong>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${filas.filter(f => f._error).map(f => `
          <div style="border-left:3px solid var(--danger);padding:6px 10px;border-radius:0 6px 6px 0;background:rgba(var(--danger-rgb,220,53,69),.07)">
            <div style="font-size:.78rem;font-weight:600;color:var(--danger);margin-bottom:2px">Fila ${f._fila}</div>
            <div style="font-size:.8rem;color:var(--fg)">- ${f._error}</div>
          </div>`).join('')}
      </div>`;
  } else {
    panel.innerHTML = `<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">${filas.length} fila(s) lista(s) para cargar.</p>`;
  }
}

document.getElementById('btn-validar-contenido').addEventListener('click', async () => {
  if (!masivaProyectoId) { showToast('Selecciona un proyecto antes de cargar', 'warn'); return; }
  const validas = filasMasivasContenido.filter(f => !f._error);
  if (!validas.length) { showToast('No hay filas válidas para cargar', 'warn'); return; }
  const btn = document.getElementById('btn-validar-contenido');
  const panel = document.getElementById('panel-resultado-masiva-contenido');
  btn.disabled = true;
  btn.textContent = 'Cargando...';
  panel.innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Cargando registros...</p>';
  let insertados = 0;
  const erroresInsert = [];
  for (const f of validas) {
    try {
      await apiCall('POST', '/api/blocks', {
        titulo: f.titulo,
        proyecto_id: masivaProyectoId,
        descripcion: f.descripcion,
        orden: f.orden,
        activo: f.activo,
      });
      insertados++;
    } catch (err) {
      erroresInsert.push({ fila: f._fila, msg: err.message });
    }
  }
  btn.disabled = false;
  btn.textContent = 'Validar y cargar';
  if (erroresInsert.length) {
    panel.innerHTML = `
      <div style="color:var(--danger);font-size:.875rem;margin-bottom:10px"><strong>${erroresInsert.length} error(es) al guardar.</strong> ${insertados} bloque(s) creado(s) antes del primer fallo.</div>
      ${erroresInsert.map(e => `<div style="font-size:.8rem;color:var(--danger)">Fila ${e.fila}: ${esc(e.msg)}</div>`).join('')}`;
  } else {
    panel.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:10px">
        <svg width="40" height="40" fill="none" stroke="var(--success,#28a745)" stroke-width="1.5" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/></svg>
        <p style="font-size:.95rem;font-weight:600;color:var(--success,#28a745);margin:0">${insertados} bloque(s) creado(s) correctamente</p>
      </div>`;
    showToast(`${insertados} bloque(s) creado(s) correctamente`, 'ok');
    cargarContenido();
  }
});

document.getElementById('btn-plantilla-contenido').addEventListener('click', async () => {
  await cargarXLSX_contenido();
  const ws = XLSX.utils.aoa_to_sheet([['titulo', 'descripcion', 'orden', 'activo']]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Bloques');
  XLSX.writeFile(wb, 'plantilla_bloques.xlsx');
});
