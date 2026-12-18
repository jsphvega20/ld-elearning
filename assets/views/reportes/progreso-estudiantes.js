import { checkAuth, apiCall, logout, showToast, refrescarSesion, proyectosPermitidos, renderPaginador, paginarPorAltura } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';
import { initWizard, crearSelectorDual, exportarExcel, exportarPDF } from '/assets/widgets.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

let proyectos = [];
let estudiantesBase = []; // todos los es_estudiante = 1, con sus proyectos directos
let bloquesBase = []; // todos los bloques activos, con su proyecto_id
let resultado = []; // estudiantes del reporte ya generado
let respuestasPorUsuario = {}; // usuario_id -> [{ tipo, pregunta, bloque_nombre, correcta, creado_en }]
let filaExpandida = null; // usuario_id de la fila con el detalle abierto
let paginaActual = 1;

const pasos = [...document.querySelectorAll('.wizard-paso')];
const wizard = initWizard({
  pasos,
  btnAnterior: document.getElementById('btn-paso-anterior'),
  btnSiguiente: document.getElementById('btn-paso-siguiente'),
  btnGenerar: document.getElementById('btn-generar-reporte'),
  labelPaso: document.getElementById('wizard-paso-label'),
  onCambiarPaso: (i) => {
    const esResultado = i === pasos.length;
    document.getElementById('seccion-resultado').classList.toggle('hidden', !esResultado);
    document.getElementById('btn-exportar-excel').classList.toggle('hidden', !esResultado);
    document.getElementById('btn-exportar-pdf').classList.toggle('hidden', !esResultado);
    if (i === 1) {
      actualizarListaEstudiantes();
      if (proyectoIdsElegidos()?.length === 0) showToast('Selecciona al menos un proyecto en el paso anterior, o activa "Todos los Proyectos"', 'warn');
    }
    if (i === 2) {
      actualizarListaBloques();
      if (proyectoIdsElegidos()?.length === 0) showToast('Selecciona al menos un proyecto en el paso 1, o activa "Todos los Proyectos"', 'warn');
    }
    if (i === pasos.length - 1) renderResumen();
  },
  onGenerar: generarReporte,
});

// Paso 1: Proyectos
const toggleTodosProyectos = document.getElementById('toggle-todos-proyectos');
const toggleTodosProyectosTexto = document.getElementById('toggle-todos-proyectos-texto');
const selectorProyectosEl = document.getElementById('selector-proyectos');
let selectorProyectos = null;

toggleTodosProyectos.addEventListener('change', () => {
  toggleTodosProyectosTexto.textContent = toggleTodosProyectos.checked ? 'Sí' : 'No';
  selectorProyectosEl.classList.toggle('deshabilitado', toggleTodosProyectos.checked);
  if (toggleTodosProyectos.checked && selectorProyectos) selectorProyectos.limpiarSeleccion();
});

// Paso 2: Estudiantes
const toggleTodosEstudiantes = document.getElementById('toggle-todos-estudiantes');
const toggleTodosEstudiantesTexto = document.getElementById('toggle-todos-estudiantes-texto');
const selectorEstudiantesEl = document.getElementById('selector-estudiantes');
const selectorEstudiantes = crearSelectorDual({ contenedor: selectorEstudiantesEl, datos: [] });

toggleTodosEstudiantes.addEventListener('change', () => {
  toggleTodosEstudiantesTexto.textContent = toggleTodosEstudiantes.checked ? 'Sí' : 'No';
  selectorEstudiantesEl.classList.toggle('deshabilitado', toggleTodosEstudiantes.checked);
  if (toggleTodosEstudiantes.checked) selectorEstudiantes.limpiarSeleccion();
});

// Paso 3: Bloques
const toggleTodosBloques = document.getElementById('toggle-todos-bloques');
const toggleTodosBloquesTexto = document.getElementById('toggle-todos-bloques-texto');
const selectorBloquesEl = document.getElementById('selector-bloques');
const selectorBloques = crearSelectorDual({ contenedor: selectorBloquesEl, datos: [] });

toggleTodosBloques.addEventListener('change', () => {
  toggleTodosBloquesTexto.textContent = toggleTodosBloques.checked ? 'Sí' : 'No';
  selectorBloquesEl.classList.toggle('deshabilitado', toggleTodosBloques.checked);
  if (toggleTodosBloques.checked) selectorBloques.limpiarSeleccion();
});

function proyectoIdsElegidos() {
  if (toggleTodosProyectos.checked) return null; // sin restricción
  return (selectorProyectos ? selectorProyectos.getSeleccionados() : []).map(p => p.id);
}

function actualizarListaEstudiantes() {
  const proyectoIds = proyectoIdsElegidos();
  const datos = proyectoIds === null
    ? estudiantesBase
    : estudiantesBase.filter(e => e.proyectosDirectos.some(id => proyectoIds.includes(id)));
  selectorEstudiantes.setDatos(datos);
}

function actualizarListaBloques() {
  const proyectoIds = proyectoIdsElegidos();
  const datos = proyectoIds === null ? bloquesBase : bloquesBase.filter(b => proyectoIds.includes(b.proyecto_id));
  selectorBloques.setDatos(datos);
}

function renderResumen() {
  const cont = document.getElementById('resumen-filtros');
  const grupo = (titulo, todos, seleccionados) => `
    <div class="resumen-grupo">
      <div class="resumen-grupo-titulo">${todos ? titulo : `${titulo} (${seleccionados.length})`}</div>
      <div class="resumen-lista">${
        todos
          ? `<span class="resumen-chip">Todos los ${titulo.toLowerCase()}</span>`
          : (seleccionados.length ? seleccionados.map(s => `<span class="resumen-chip">${esc(s.nombre)}</span>`).join('') : '<span class="resumen-chip">Ninguno seleccionado</span>')
      }</div>
    </div>`;
  cont.innerHTML =
    grupo('Proyectos', toggleTodosProyectos.checked, selectorProyectos ? selectorProyectos.getSeleccionados() : []) +
    grupo('Estudiantes', toggleTodosEstudiantes.checked, selectorEstudiantes.getSeleccionados()) +
    grupo('Bloques', toggleTodosBloques.checked, selectorBloques.getSeleccionados());
}

async function cargarDatosIniciales() {
  try {
    await refrescarSesion(session);
    const [dProyectos, dUsuarios, dBloques] = await Promise.all([
      apiCall('GET', '/api/projects'),
      apiCall('GET', '/api/users'),
      apiCall('GET', '/api/blocks'),
    ]);

    const todosProyectos = (dProyectos.proyectos ?? []).map(p => ({ id: p.id, nombre: p.nombre }));
    const permitidos = proyectosPermitidos(session, todosProyectos).sort((a, b) => a.nombre.localeCompare(b.nombre));

    if (session?.requiere_proyecto && !permitidos.length) {
      toggleTodosProyectos.disabled = true;
      selectorProyectosEl.classList.add('deshabilitado');
      selectorProyectosEl.innerHTML = '<div class="selector-dual-vacio" style="padding:24px;text-align:center;color:var(--fg-muted)">Sin proyectos asignados</div>';
      proyectos = [];
    } else {
      proyectos = permitidos;
      selectorProyectos = crearSelectorDual({ contenedor: selectorProyectosEl, datos: proyectos });
    }

    estudiantesBase = (dUsuarios.usuarios ?? [])
      .filter(u => u.es_estudiante)
      .map(u => ({
        id: u.id,
        nombre: [u.nombre, u.apellido1, u.apellido2].filter(Boolean).join(' '),
        activo: u.activo,
        proyectosDirectos: (u.proyectosDirectos ?? []).map(p => p.id),
      }));

    bloquesBase = (dBloques.bloques ?? [])
      .filter(b => b.activo)
      .map(b => ({ id: b.id, nombre: b.titulo, activo: b.activo, proyecto_id: b.proyecto_id }));
  } catch (e) { showToast(e.message, 'error'); }
}

async function generarReporte() {
  const proyectoIds = proyectoIdsElegidos();
  if (proyectoIds !== null && !proyectoIds.length) {
    showToast(selectorProyectos ? 'Selecciona al menos un proyecto, o activa "Todos los Proyectos"' : 'Sin proyectos asignados', 'warn');
    return;
  }
  const estudianteIds = toggleTodosEstudiantes.checked ? null : selectorEstudiantes.getSeleccionados().map(e => e.id);
  if (estudianteIds !== null && !estudianteIds.length) {
    showToast('Selecciona al menos un estudiante, o activa "Todos los Estudiantes"', 'warn');
    return;
  }
  const bloqueIds = toggleTodosBloques.checked ? null : selectorBloques.getSeleccionados().map(b => b.id);
  if (bloqueIds !== null && !bloqueIds.length) {
    showToast('Selecciona al menos un bloque, o activa "Todos los Bloques"', 'warn');
    return;
  }

  try {
    const params = [];
    if (proyectoIds !== null) params.push(`proyecto_id=${proyectoIds.join(',')}`);
    if (estudianteIds !== null) params.push(`estudiante_id=${estudianteIds.join(',')}`);
    if (bloqueIds !== null) params.push(`bloque_id=${bloqueIds.join(',')}`);
    const qs = params.length ? `?${params.join('&')}` : '';

    const d = await apiCall('GET', `/api/reportes/progreso-por-estudiante${qs}`);
    resultado = d.estudiantes ?? [];
    respuestasPorUsuario = {};
    (d.respuestas ?? []).forEach(r => { (respuestasPorUsuario[r.usuario_id] ??= []).push(r); });
    filaExpandida = null;
    paginaActual = 1;
    renderTablaResultado();
    wizard.avanzarAResultado();
  } catch (e) { showToast(e.message, 'error'); }
}

function clasePct(pct) {
  if (pct >= 75) return 'alta';
  if (pct >= 40) return 'media';
  return 'baja';
}

function detalleTablaHtml(respuestas) {
  if (!respuestas.length) return '<p style="font-size:.82rem;color:var(--fg-muted);padding:8px 0">Este estudiante no ha respondido ningún caso o pregunta todavía.</p>';
  return `<div class="table-wrap"><table class="tabla-detalle-respuestas">
    <thead><tr><th>Tipo</th><th>Bloque</th><th>Pregunta</th><th>Respuesta</th><th>Correcta</th><th>Fecha</th></tr></thead>
    <tbody>${respuestas.map(r => `
      <tr>
        <td>${esc(r.tipo)}</td>
        <td>${esc(r.bloque_nombre)}</td>
        <td>${esc(r.pregunta)}</td>
        <td>${esc(r.respuesta)}</td>
        <td>${esc(r.correcta)}</td>
        <td>${esc(r.creado_en ?? '')}</td>
      </tr>`).join('')}</tbody>
  </table></div>`;
}

function toggleDetalle(usuarioId) {
  const trDet = document.getElementById(`det-${usuarioId}`);
  const btn = document.querySelector(`.expand-btn[data-usuario-id="${usuarioId}"] svg`);

  if (filaExpandida === usuarioId) {
    trDet.style.display = 'none';
    btn.style.transform = '';
    filaExpandida = null;
    return;
  }

  if (filaExpandida !== null) {
    const prev = document.getElementById(`det-${filaExpandida}`);
    const prevBtn = document.querySelector(`.expand-btn[data-usuario-id="${filaExpandida}"] svg`);
    if (prev) prev.style.display = 'none';
    if (prevBtn) prevBtn.style.transform = '';
  }

  btn.style.transform = 'rotate(180deg)';
  filaExpandida = usuarioId;
  trDet.style.display = '';
}

// La fila principal se identifica por usuario_id (no por índice de arreglo):
// paginarPorAltura puede re-renderizar solo la página actual, así que el
// índice dentro de `resultado.map()` no es estable entre páginas.
function filaPrincipal(e) {
  const pct = e.progreso ?? 0;
  const cls = clasePct(pct);
  return `
    <tr data-usuario-id="${e.usuario_id}">
      <td><button class="expand-btn" data-usuario-id="${e.usuario_id}" title="Ver detalle">
        <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
      </button></td>
      <td>${esc(e.nombre)} ${esc(e.apellido ?? '')}</td>
      <td>${esc(e.login)}</td>
      <td>${esc(e.proyecto_nombre || '-')}</td>
      <td style="text-align:center">${e.bloques_completados ?? 0}/${e.total_bloques ?? 0}</td>
      <td style="min-width:140px">
        <div style="display:flex;align-items:center;gap:8px">
          <div class="progress-bar-wrap" style="flex:1"><div class="progress-bar-fill ${cls}" style="width:${pct}%"></div></div>
          <span class="badge-pct ${cls}">${pct}%</span>
        </div>
      </td>
      <td><span class="estado-pill ${e.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${e.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function renderTablaResultado() {
  const tbody = document.getElementById('tabla-resultado');
  let totalPaginas = 1;
  if (resultado.length) {
    ({ totalPaginas, paginaActual } = paginarPorAltura(tbody, resultado, filaPrincipal, paginaActual));

    // `paginarPorAltura` solo conoce la fila principal; la fila de detalle
    // (oculta) se inserta aparte para cada fila de la página mostrada.
    tbody.querySelectorAll('tr[data-usuario-id]').forEach(tr => {
      const usuarioId = Number(tr.dataset.usuarioId);
      const det = document.createElement('tr');
      det.className = 'detalle-row';
      det.id = `det-${usuarioId}`;
      det.style.display = usuarioId === filaExpandida ? '' : 'none';
      det.innerHTML = `<td colspan="7"><div class="detalle-inner">${detalleTablaHtml(respuestasPorUsuario[usuarioId] ?? [])}</div></td>`;
      tr.after(det);
      if (usuarioId === filaExpandida) tr.querySelector('.expand-btn svg').style.transform = 'rotate(180deg)';
    });
  } else {
    tbody.innerHTML = '<tr><td colspan="7" style="text-align:center;color:var(--fg-muted)">No se encontraron registros</td></tr>';
  }

  tbody.querySelectorAll('.expand-btn').forEach(btn => {
    btn.addEventListener('click', () => toggleDetalle(Number(btn.dataset.usuarioId)));
  });

  renderPaginador(document.getElementById('paginador-resultado'), totalPaginas, paginaActual, p => { paginaActual = p; renderTablaResultado(); });
}

document.getElementById('btn-exportar-excel').addEventListener('click', () => {
  if (!resultado.length) { showToast('No hay datos para exportar', 'warn'); return; }
  exportarExcel({
    columnas: [
      { titulo: 'ID', clave: 'usuario_id' },
      { titulo: 'Estudiante', clave: 'nombre_completo' },
      { titulo: 'Login', clave: 'login' },
      { titulo: 'Proyecto', clave: 'proyecto_nombre' },
      { titulo: 'Bloques Completados', clave: 'bloques_completados' },
      { titulo: 'Total Bloques', clave: 'total_bloques' },
      { titulo: 'Progreso', clave: 'progreso' },
      { titulo: 'Estado', clave: 'activo' },
    ],
    filas: resultado.map(e => ({
      ...e,
      nombre_completo: [e.nombre, e.apellido].filter(Boolean).join(' '),
      proyecto_nombre: e.proyecto_nombre || '-',
      progreso: `${e.progreso ?? 0}%`,
      activo: e.activo ? 'Activo' : 'Inactivo',
    })),
    nombreArchivo: 'progreso-por-estudiante.xlsx',
    encabezado: [
      'Progreso por Estudiante',
      `Generado por: ${session.login} - ${session.nombre} ${session.apellido}`,
      `Fecha de generación: ${new Date().toLocaleString('es-CR')}`,
    ],
  });
});

document.getElementById('btn-exportar-pdf').addEventListener('click', () => {
  if (!resultado.length) { showToast('No hay datos para exportar', 'warn'); return; }
  exportarPDF({
    titulo: 'Progreso por Estudiante',
    encabezado: [
      `Generado por: ${session.login} - ${session.nombre} ${session.apellido}`,
      `Fecha de generación: ${new Date().toLocaleString('es-CR')}`,
    ],
    columnas: ['ID', 'Estudiante', 'Login', 'Proyecto', 'Bloques Completados', 'Total Bloques', 'Progreso', 'Estado'],
    filas: resultado.map(e => [
      String(e.usuario_id),
      [e.nombre, e.apellido].filter(Boolean).join(' '),
      e.login,
      e.proyecto_nombre || '-',
      String(e.bloques_completados ?? 0),
      String(e.total_bloques ?? 0),
      `${e.progreso ?? 0}%`,
      e.activo ? 'Activo' : 'Inactivo',
    ]),
    nombreArchivo: 'progreso-por-estudiante.pdf',
  });
});

cargarDatosIniciales();
