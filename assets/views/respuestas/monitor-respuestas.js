import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, paginarPorAltura, renderConteoResultados, cargarMisAcciones, actualizarBotonAccion, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { REINICIAR: 'MON_RESP_REIN' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

let bloques = [];
let respuestas = [];
let filaSeleccionada = null; // { usuario_id, bloque_id, bloque_titulo, usuario_nombre }
let paginaActual = 1;

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

function formatearFecha(f) {
  if (!f) return '-';
  const d = new Date(String(f).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) return f;
  return d.toLocaleString('es-CR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function claveFila(r) { return `${r.usuario_id}-${r.bloque_id}`; }

function filaRespuesta(r) {
  const clave = claveFila(r);
  return `
    <tr data-clave="${clave}" class="${filaSeleccionada && claveFila(filaSeleccionada) === clave ? 'fila-seleccionada' : ''}">
      <td data-label="Proyecto">${esc(r.proyecto_nombre)}</td>
      <td data-label="Bloque">${esc(r.bloque_titulo)}</td>
      <td data-label="Usuario">${esc(r.usuario_nombre)}</td>
      <td data-label="Fecha" style="color:var(--fg-muted)">${formatearFecha(r.fecha)}</td>
    </tr>`;
}

function actualizarToolbar() {
  actualizarBotonAccion('btn-reiniciar-respuesta', accionActiva(ACCION.REINICIAR), tienePermiso(ACCION.REINICIAR) && !!filaSeleccionada);
}

function seleccionarFila(clave) {
  const r = respuestas.find(x => claveFila(x) === clave);
  filaSeleccionada = (filaSeleccionada && claveFila(filaSeleccionada) === clave) ? null : r;
  document.querySelectorAll('#tabla-respuestas tr[data-clave]').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', filaSeleccionada && tr.dataset.clave === claveFila(filaSeleccionada));
  });
  actualizarToolbar();
}

function filtrarYRender() {
  const proyF = document.getElementById('filtro-proyecto-respuestas').value;
  const bloqueF = document.getElementById('filtro-bloque-respuestas').value;
  const usuarioF = document.getElementById('filtro-usuario-respuestas').value;
  const tbody = document.getElementById('tabla-respuestas');

  if (!proyF) {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:32px;color:var(--fg-muted)">Selecciona un proyecto para ver las respuestas</td></tr>';
    document.getElementById('paginador-respuestas').innerHTML = '';
    renderConteoResultados(document.getElementById('conteo-respuestas'), 0);
    filaSeleccionada = null;
    actualizarToolbar();
    return;
  }

  const lista = respuestas.filter(r => {
    if (bloqueF && String(r.bloque_id) !== bloqueF) return false;
    if (usuarioF && String(r.usuario_id) !== usuarioF) return false;
    return true;
  });

  if (filaSeleccionada && !lista.some(r => claveFila(r) === claveFila(filaSeleccionada))) filaSeleccionada = null;

  renderConteoResultados(document.getElementById('conteo-respuestas'), lista.length);

  let totalPaginas = 1;
  if (lista.length) {
    ({ totalPaginas, paginaActual } = paginarPorAltura(tbody, lista, filaRespuesta, paginaActual));
  } else {
    tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;padding:32px;color:var(--fg-muted)">No se encontraron respuestas</td></tr>';
  }

  renderPaginador(document.getElementById('paginador-respuestas'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });

  tbody.querySelectorAll('tr[data-clave]').forEach(tr => {
    tr.addEventListener('click', () => seleccionarFila(tr.dataset.clave));
  });
  actualizarToolbar();
}

async function cargarRespuestas(proyectoId) {
  try {
    const d = await apiCall('GET', `/api/monitor-respuestas?proyecto_id=${proyectoId}`);
    respuestas = d.respuestas ?? [];
    paginaActual = 1;
    filaSeleccionada = null;
    actualizarFiltroUsuario();
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

function actualizarFiltroBloque(proyectoId) {
  const selBloque = document.getElementById('filtro-bloque-respuestas');
  selBloque.innerHTML = '<option value="">Todos</option>';
  if (!proyectoId) return;
  bloques.filter(b => String(b.proyecto_id) === proyectoId).forEach(b => {
    selBloque.innerHTML += `<option value="${b.id}">${esc(b.titulo)}</option>`;
  });
}

// El combo de Usuario sale de las respuestas ya cargadas (quien tiene algo
// que reiniciar en este proyecto), no de "Usuarios por Proyecto": ese reporte
// solo resuelve el proyecto de un usuario por su rol, y los estudiantes
// reales se asignan directo (seguridad_usuario_x_proyecto), así que nunca
// aparecían aquí.
function actualizarFiltroUsuario() {
  const selUsuario = document.getElementById('filtro-usuario-respuestas');
  const valorPrevio = selUsuario.value;
  const usuarios = new Map();
  respuestas.forEach(r => { if (!usuarios.has(r.usuario_id)) usuarios.set(r.usuario_id, r.usuario_nombre); });
  const ordenados = [...usuarios.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  selUsuario.innerHTML = '<option value="">Todos</option>' + ordenados.map(([id, nombre]) => `<option value="${id}">${esc(nombre)}</option>`).join('');
  if (usuarios.has(Number(valorPrevio))) selUsuario.value = valorPrevio;
}

document.getElementById('filtro-proyecto-respuestas').addEventListener('change', async e => {
  const proyectoId = e.target.value;
  actualizarFiltroBloque(proyectoId);
  if (proyectoId) cargarRespuestas(proyectoId);
  else { respuestas = []; actualizarFiltroUsuario(); filtrarYRender(); }
});
document.getElementById('filtro-bloque-respuestas').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-usuario-respuestas').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });

document.getElementById('btn-reiniciar-respuesta').addEventListener('click', () => {
  if (!tienePermiso(ACCION.REINICIAR)) { avisarSinPermiso(); return; }
  if (!filaSeleccionada) { showToast('Selecciona una fila primero', 'warn'); return; }
  const r = filaSeleccionada;
  showConfirm(
    `¿Confirmas reiniciar la evaluación del bloque "${esc(r.bloque_titulo)}" para ${esc(r.usuario_nombre)}? Se eliminarán todas sus respuestas de casos y preguntas de ese bloque, y podrá volver a realizarla.`,
    async () => {
      try {
        await apiCall('POST', '/api/respuestas/reiniciar', { usuario_id: r.usuario_id, bloque_id: r.bloque_id });
        showToast('Evaluación reiniciada correctamente', 'ok');
        cargarRespuestas(document.getElementById('filtro-proyecto-respuestas').value);
      } catch (e) { showToast(e.message, 'error'); }
    },
    'Reiniciar'
  );
});

async function cargarProyectos() {
  const d = await apiCall('GET', '/api/projects');
  const sel = document.getElementById('filtro-proyecto-respuestas');
  sel.innerHTML = '<option value="">Seleccione un proyecto</option>';
  (d.proyectos ?? []).filter(p => p.activo).forEach(p => {
    sel.innerHTML += `<option value="${p.id}">${esc(p.nombre)}</option>`;
  });
}

async function cargarBloques() {
  const d = await apiCall('GET', '/api/blocks');
  bloques = d.bloques ?? [];
}

(async () => {
  ({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
  actualizarToolbar();
  await Promise.all([cargarProyectos(), cargarBloques()]);
  filtrarYRender();
  activarTablaResponsiva(document.getElementById('tabla-respuestas').closest('.table-wrap'));
})();
