import { checkAuth, apiCall, logout, showToast, renderPaginador, paginarPorAltura, refrescarSesion, proyectosPermitidos } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';
import { initWizard, crearSelectorDual, exportarExcel, exportarPDF } from '/assets/widgets.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

let proyectos = [];
let resultado = [];
let paginaActual = 1;

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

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
    if (i === pasos.length - 1) renderResumen();
  },
  onGenerar: generarReporte,
});

const toggleTodos = document.getElementById('toggle-todos-proyectos');
const toggleTodosTexto = document.getElementById('toggle-todos-proyectos-texto');
const selectorProyectosEl = document.getElementById('selector-proyectos');
let selectorProyectos = null;

toggleTodos.addEventListener('change', () => {
  toggleTodosTexto.textContent = toggleTodos.checked ? 'Sí' : 'No';
  selectorProyectosEl.classList.toggle('deshabilitado', toggleTodos.checked);
  if (toggleTodos.checked && selectorProyectos) selectorProyectos.limpiarSeleccion();
});

function renderResumen() {
  const cont = document.getElementById('resumen-filtros');
  if (toggleTodos.checked) {
    cont.innerHTML = `
      <div class="resumen-grupo">
        <div class="resumen-grupo-titulo">Proyectos</div>
        <div class="resumen-lista"><span class="resumen-chip">Todos los proyectos</span></div>
      </div>`;
    return;
  }
  const seleccionados = selectorProyectos ? selectorProyectos.getSeleccionados() : [];
  cont.innerHTML = `
    <div class="resumen-grupo">
      <div class="resumen-grupo-titulo">Proyectos (${seleccionados.length})</div>
      <div class="resumen-lista">${
        seleccionados.length
          ? seleccionados.map(p => `<span class="resumen-chip">${esc(p.nombre)}</span>`).join('')
          : '<span class="resumen-chip">Ninguno seleccionado</span>'
      }</div>
    </div>`;
}

async function cargarProyectos() {
  try {
    await refrescarSesion(session);
    const d = await apiCall('GET', '/api/projects');
    const todos = (d.proyectos ?? []).map(p => ({ id: p.id, nombre: p.nombre }));
    const permitidos = proyectosPermitidos(session, todos).sort((a, b) => a.nombre.localeCompare(b.nombre));

    // Un rol restringido a proyecto no ve "Sin proyecto" (usuarios sin ningún
    // proyecto están fuera de su alcance) ni, si no tiene ninguno asignado, la
    // opción "Todos los Proyectos".
    if (session?.requiere_proyecto && !permitidos.length) {
      toggleTodos.disabled = true;
      selectorProyectosEl.classList.add('deshabilitado');
      selectorProyectosEl.innerHTML = '<div class="selector-dual-vacio" style="padding:24px;text-align:center;color:var(--fg-muted)">Sin proyectos asignados</div>';
      proyectos = [];
      return;
    }

    proyectos = session?.requiere_proyecto ? permitidos : [{ id: 0, nombre: 'Sin proyecto' }, ...permitidos];
    selectorProyectos = crearSelectorDual({ contenedor: selectorProyectosEl, datos: proyectos });
  } catch (e) { showToast(e.message, 'error'); }
}

async function generarReporte() {
  const seleccionados = toggleTodos.checked ? [] : (selectorProyectos ? selectorProyectos.getSeleccionados() : []);
  if (!toggleTodos.checked && !seleccionados.length) {
    showToast(selectorProyectos ? 'Selecciona al menos un proyecto, o activa "Todos los Proyectos"' : 'Sin proyectos asignados', 'warn');
    return;
  }
  try {
    const qs = seleccionados.length ? `?proyecto_id=${seleccionados.map(p => p.id).join(',')}` : '';
    const d = await apiCall('GET', `/api/reportes/usuarios-por-proyecto${qs}`);
    resultado = d.usuarios ?? [];
    paginaActual = 1;
    renderTablaResultado();
    // Avanza al paso virtual "resultado" (Max + 1): oculta los pasos reales y
    // "Generar", deja "Siguiente" visible pero bloqueado, y permite que
    // "Anterior" regrese correctamente al resumen (y no al primer paso).
    wizard.avanzarAResultado();
  } catch (e) { showToast(e.message, 'error'); }
}

function nombreRol(r) { return r.rol_nombre || 'Estudiante'; }

function filaResultado(r) {
  const nombreCompleto = [r.usuario_nombre, r.usuario_apellido, r.usuario_apellido2].filter(Boolean).join(' ');
  return `<tr data-proyecto-id="${r.proyecto_id ?? ''}" data-rol-id="${r.rol_id ?? ''}">
        <td>${r.proyecto_id ?? 0}</td>
        <td>${esc(r.proyecto_nombre || 'Sin proyecto')}</td>
        <td>${r.rol_id ?? 0}</td>
        <td>${esc(nombreRol(r))}</td>
        <td>${r.usuario_id}</td>
        <td>${esc(nombreCompleto)}</td>
        <td>${esc(r.login)}</td>
        <td>${esc(r.correo)}</td>
        <td><span class="si-no-pill ${r.es_coordinador ? 'si' : 'no'}">${r.es_coordinador ? 'Sí' : 'No'}</span></td>
        <td><span class="si-no-pill ${r.es_estudiante ? 'si' : 'no'}">${r.es_estudiante ? 'Sí' : 'No'}</span></td>
        <td><span class="estado-pill ${r.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${r.activo ? 'Activo' : 'Inactivo'}</span></td>
        <td>${esc(r.actualizado_en)}</td>
      </tr>`;
}

// Fusiona verticalmente (rowspan) las celdas de una columna cuando filas
// consecutivas comparten el mismo grupo, para no repetir el mismo valor.
function fusionarColumnas(filas, colIndices, mismoGrupo) {
  // Procesar de mayor a menor índice: `.remove()` desplaza los índices de las
  // celdas restantes de la fila, así que fusionar primero una de menor índice
  // invalidaría el `tr.children[ci]` de la siguiente columna a fusionar.
  const indices = [...colIndices].sort((a, b) => b - a);
  let inicio = 0;
  while (inicio < filas.length) {
    let fin = inicio + 1;
    while (fin < filas.length && mismoGrupo(filas[inicio], filas[fin])) fin++;
    const span = fin - inicio;
    if (span > 1) {
      indices.forEach(ci => {
        const celdas = filas.slice(inicio, fin).map(tr => tr.children[ci]);
        celdas[0].rowSpan = span;
        celdas[0].style.verticalAlign = 'middle';
        for (let k = 1; k < celdas.length; k++) celdas[k].remove();
      });
    }
    inicio = fin;
  }
}

function fusionarFilasResultado(tbody) {
  const filas = Array.from(tbody.children).filter(tr => tr.dataset.proyectoId !== undefined);
  if (!filas.length) return;
  // Importante: fusionar de mayor a menor índice de columna. `fusionarColumnas`
  // elimina celdas del DOM, así que si se fusiona primero un par de columnas de
  // índice menor (ID Proyecto/Proyecto=0,1), las filas afectadas pierden celdas y
  // los índices 2,3 dejan de apuntar a ID Rol/Rol (apuntan a las celdas que
  // quedaron en su lugar).
  fusionarColumnas(filas, [2, 3], (a, b) => a.dataset.proyectoId === b.dataset.proyectoId && a.dataset.rolId === b.dataset.rolId);
  fusionarColumnas(filas, [0, 1], (a, b) => a.dataset.proyectoId === b.dataset.proyectoId);
}

// Arma el cuerpo para jspdf-autotable replicando la misma fusión (rowSpan)
// de Proyecto y Rol que se ve en pantalla, pero sobre TODO el resultado
// (no solo la página actual).
function construirCuerpoPDF() {
  const filas = [];
  let i = 0;
  while (i < resultado.length) {
    let finProyecto = i + 1;
    while (finProyecto < resultado.length && resultado[finProyecto].proyecto_id === resultado[i].proyecto_id) finProyecto++;
    let j = i;
    while (j < finProyecto) {
      let finRol = j + 1;
      while (finRol < finProyecto && resultado[finRol].rol_id === resultado[j].rol_id) finRol++;
      for (let k = j; k < finRol; k++) {
        const r = resultado[k];
        const nombreCompleto = [r.usuario_nombre, r.usuario_apellido, r.usuario_apellido2].filter(Boolean).join(' ');
        const fila = [];
        if (k === i) {
          fila.push({ content: String(r.proyecto_id ?? 0), rowSpan: finProyecto - i });
          fila.push({ content: r.proyecto_nombre || 'Sin proyecto', rowSpan: finProyecto - i });
        }
        if (k === j) {
          fila.push({ content: String(r.rol_id ?? 0), rowSpan: finRol - j });
          fila.push({ content: nombreRol(r), rowSpan: finRol - j });
        }
        fila.push(
          String(r.usuario_id),
          nombreCompleto,
          r.login,
          r.correo,
          r.es_coordinador ? 'Sí' : 'No',
          r.es_estudiante ? 'Sí' : 'No',
          r.activo ? 'Activo' : 'Inactivo',
          r.actualizado_en ?? '',
        );
        filas.push(fila);
      }
      j = finRol;
    }
    i = finProyecto;
  }
  return filas;
}

function renderTablaResultado() {
  const tbody = document.getElementById('tabla-resultado');
  let totalPaginas = 1;
  if (resultado.length) {
    ({ totalPaginas, paginaActual } = paginarPorAltura(tbody, resultado, filaResultado, paginaActual));
    fusionarFilasResultado(tbody);
  } else {
    tbody.innerHTML = `<tr><td colspan="12" style="text-align:center;color:var(--fg-muted)">No se encontraron registros</td></tr>`;
  }

  renderPaginador(document.getElementById('paginador-resultado'), totalPaginas, paginaActual, p => { paginaActual = p; renderTablaResultado(); });
}

document.getElementById('btn-exportar-excel').addEventListener('click', () => {
  if (!resultado.length) { showToast('No hay datos para exportar', 'warn'); return; }
  exportarExcel({
    columnas: [
      { titulo: 'ID Proyecto', clave: 'proyecto_id' },
      { titulo: 'Proyecto', clave: 'proyecto_nombre' },
      { titulo: 'ID Rol', clave: 'rol_id' },
      { titulo: 'Rol', clave: 'rol_nombre' },
      { titulo: 'ID Usuario', clave: 'usuario_id' },
      { titulo: 'Usuario', clave: 'usuario_completo' },
      { titulo: 'Login', clave: 'login' },
      { titulo: 'Correo Electrónico', clave: 'correo' },
      { titulo: 'Coordinador', clave: 'es_coordinador' },
      { titulo: 'Estudiante', clave: 'es_estudiante' },
      { titulo: 'Estado', clave: 'activo' },
      { titulo: 'Última Actualización', clave: 'actualizado_en' },
    ],
    filas: resultado.map(r => ({
      ...r,
      activo: r.activo ? 'Activo' : 'Inactivo',
      es_coordinador: r.es_coordinador ? 'Sí' : 'No',
      es_estudiante: r.es_estudiante ? 'Sí' : 'No',
      proyecto_nombre: r.proyecto_nombre ?? 'Sin proyecto',
      rol_nombre: nombreRol(r),
      usuario_completo: [r.usuario_nombre, r.usuario_apellido, r.usuario_apellido2].filter(Boolean).join(' '),
    })),
    nombreArchivo: 'usuarios-por-proyecto.xlsx',
    encabezado: [
      'Usuarios por Proyecto',
      `Generado por: ${session.login} - ${session.nombre} ${session.apellido}`,
      `Fecha de generación: ${new Date().toLocaleString('es-CR')}`,
    ],
  });
});

document.getElementById('btn-exportar-pdf').addEventListener('click', () => {
  if (!resultado.length) { showToast('No hay datos para exportar', 'warn'); return; }
  exportarPDF({
    titulo: 'Usuarios por Proyecto',
    encabezado: [
      `Generado por: ${session.login} - ${session.nombre} ${session.apellido}`,
      `Fecha de generación: ${new Date().toLocaleString('es-CR')}`,
    ],
    columnas: ['ID', 'Proyecto', 'ID', 'Rol', 'ID', 'Usuario', 'Login', 'Correo Electrónico', 'Coordinador', 'Estudiante', 'Estado', 'Última Actualización'],
    filas: construirCuerpoPDF(),
    nombreArchivo: 'usuarios-por-proyecto.pdf',
  });
});

cargarProyectos();
