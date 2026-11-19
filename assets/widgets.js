// assets/widgets.js - Utilidades genéricas de UI reutilizadas por varias pantallas:
// barra de pasos tipo wizard (anterior/siguiente/generar), selector de doble lista
// (disponibles/asignados) y export a Excel/PDF. No es exclusivo de pantallas de reporte
// (lo usa también "Asignar proyectos" en Usuarios).

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

export function initWizard({ pasos, btnAnterior, btnSiguiente, btnGenerar, labelPaso, onCambiarPaso, onGenerar }) {
  let actual = 0;
  const maxReal = pasos.length - 1;
  // Paso virtual "Max + 1": el resultado ya generado. No tiene elemento en
  // `pasos` ni se refleja en el contador ("Paso X de Y"), pero sí se contabiliza
  // en `actual` para que "Anterior" regrese al resumen (paso Max) y no se salte
  // directo al primer paso.
  const virtual = pasos.length;

  function render() {
    pasos.forEach((el, i) => el.classList.toggle('hidden', i !== actual));
    const esPrimero = actual === 0;
    const esUltimoReal = actual === maxReal;
    const esVirtual = actual === virtual;
    labelPaso.textContent = `Paso ${Math.min(actual + 1, pasos.length)} de ${pasos.length}`;
    btnAnterior.disabled = esPrimero;
    btnSiguiente.classList.toggle('hidden', esUltimoReal);
    btnSiguiente.disabled = esUltimoReal || esVirtual;
    btnGenerar.classList.toggle('hidden', !esUltimoReal);
    if (onCambiarPaso) onCambiarPaso(actual);
  }

  btnAnterior.addEventListener('click', () => { if (actual > 0) { actual--; render(); } });
  btnSiguiente.addEventListener('click', () => { if (actual < maxReal) { actual++; render(); } });
  btnGenerar.addEventListener('click', () => { if (onGenerar) onGenerar(); });

  render();
  return {
    irA(i) { actual = i; render(); },
    actual: () => actual,
    avanzarAResultado() { actual = virtual; render(); },
  };
}

// contenedor debe tener dentro: [data-selector-busqueda], [data-selector-disponibles] (tbody),
// [data-selector-agregados] (tbody), [data-selector-agregar-todos], [data-selector-quitar-todos]
// colEstadoAgregados: si es true, la tabla de agregados muestra una columna extra "Estado"
// (requiere que cada dato traiga `activo`) y los inactivos nunca aparecen en disponibles,
// aunque estén en `datos` para poder mostrarse del lado de agregados.
export function crearSelectorDual({ contenedor, datos, seleccionadosIniciales = [], colEstadoAgregados = false }) {
  const disponiblesBox = contenedor.querySelector('[data-selector-disponibles]');
  const agregadosBox = contenedor.querySelector('[data-selector-agregados]');
  const inputBusqueda = contenedor.querySelector('[data-selector-busqueda]');
  const btnAgregarTodos = contenedor.querySelector('[data-selector-agregar-todos]');
  const btnQuitarTodos = contenedor.querySelector('[data-selector-quitar-todos]');

  let seleccionados = new Set(seleccionadosIniciales);

  function filaVacia(colspan) { return `<tr><td colspan="${colspan}" class="selector-dual-vacio">No se encontraron registros</td></tr>`; }

  function filaHtml(d, conEstado) {
    const tdEstado = conEstado
      ? `<td><span class="estado-pill ${d.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${d.activo ? 'Activo' : 'Inactivo'}</span></td>`
      : '';
    return `<tr class="fila-seleccionable" data-id="${d.id}"><td style="color:var(--fg-muted);font-size:.85rem">${d.id}</td><td>${esc(d.nombre)}</td>${tdEstado}</tr>`;
  }

  function coincide(d, q) { return !q || d.nombre.toLowerCase().includes(q) || String(d.id).includes(q); }

  // `activo` puede venir como booleano o como 0/1 de SQLite; si el dato no trae
  // ese campo (p. ej. el reporte de usuarios por proyecto), se asume activo.
  function esInactivo(d) { return d.activo === false || d.activo === 0; }

  // El mismo buscador filtra ambas tablas a la vez (disponibles y agregados).
  function render() {
    const q = (inputBusqueda.value || '').trim().toLowerCase();
    const disponibles = datos.filter(d => !esInactivo(d) && !seleccionados.has(d.id) && coincide(d, q));
    disponiblesBox.innerHTML = disponibles.length ? disponibles.map(d => filaHtml(d, false)).join('') : filaVacia(2);

    const agregados = datos.filter(d => seleccionados.has(d.id) && coincide(d, q));
    agregadosBox.innerHTML = agregados.length ? agregados.map(d => filaHtml(d, colEstadoAgregados)).join('') : filaVacia(colEstadoAgregados ? 3 : 2);

    disponiblesBox.querySelectorAll('tr[data-id]').forEach(tr => {
      tr.addEventListener('click', () => { seleccionados.add(Number(tr.dataset.id)); render(); });
    });
    agregadosBox.querySelectorAll('tr[data-id]').forEach(tr => {
      tr.addEventListener('click', () => { seleccionados.delete(Number(tr.dataset.id)); render(); });
    });
  }

  inputBusqueda.addEventListener('input', render);
  btnAgregarTodos.addEventListener('click', () => {
    const q = (inputBusqueda.value || '').trim().toLowerCase();
    datos.filter(d => !esInactivo(d) && !seleccionados.has(d.id) && coincide(d, q)).forEach(d => seleccionados.add(d.id));
    render();
  });
  btnQuitarTodos.addEventListener('click', () => { seleccionados.clear(); render(); });

  render();

  return {
    getSeleccionados: () => datos.filter(d => seleccionados.has(d.id)),
    limpiarSeleccion() { seleccionados.clear(); render(); },
    setDatos(nuevos, seleccionAnterior = true) {
      datos = nuevos;
      if (!seleccionAnterior) seleccionados = new Set();
      render();
    },
  };
}

// columnas: array de encabezados (strings). filas: cuerpo ya armado para
// jspdf-autotable (cada celda puede ser un string o un objeto con
// `content`/`rowSpan` para replicar celdas combinadas, igual que en pantalla).
// Las columnas se ajustan al ancho de su contenido en cada generación
// (cellWidth 'auto' de autoTable) en vez de usar anchos fijos: así una
// palabra corta como "Activo" nunca se corta a mitad de línea, aunque otra
// columna de la misma tabla tenga ese día un dato más largo. Si el contenido
// real no cabe en una página horizontal, `horizontalPageBreak` continúa la
// tabla en páginas adicionales en vez de forzar columnas más angostas.
export function exportarPDF({ titulo, encabezado = [], columnas, filas, nombreArchivo }) {
  if (!window.jspdf) throw new Error('No se pudo cargar la librería de PDF');
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ orientation: 'landscape' });

  let y = 14;
  doc.setFontSize(14);
  doc.text(titulo, 14, y);
  y += 7;
  doc.setFontSize(9);
  encabezado.forEach(linea => { doc.text(linea, 14, y); y += 5; });

  doc.autoTable({
    startY: y + 2,
    head: [columnas],
    body: filas,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2, valign: 'middle', overflow: 'linebreak' },
    headStyles: { fillColor: [51, 65, 85] },
    horizontalPageBreak: true,
    margin: { left: 10, right: 10 },
  });

  doc.save(nombreArchivo);
}

export function exportarExcel({ columnas, filas, nombreArchivo, encabezado }) {
  if (!window.XLSX) throw new Error('No se pudo cargar la librería de Excel');
  const filasEncabezado = encabezado && encabezado.length ? [...encabezado.map(linea => [linea]), []] : [];
  const datos = [...filasEncabezado, columnas.map(c => c.titulo), ...filas.map(f => columnas.map(c => f[c.clave] ?? ''))];
  const hoja = window.XLSX.utils.aoa_to_sheet(datos);
  const libro = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(libro, hoja, 'Reporte');
  window.XLSX.writeFile(libro, nombreArchivo);
}
