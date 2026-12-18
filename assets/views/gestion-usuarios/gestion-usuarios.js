import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, renderConteoResultados, paginarPorAltura, cargarMisAcciones, actualizarBotonAccion, refrescarSesion, proyectosPermitidos, marcarSinProyectosAsignados, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';
import { crearSelectorDual } from '/assets/widgets.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const ACCION = { CREAR: 'SEG_USR_CREAR', EDITAR: 'SEG_USR_EDIT', ELIMINAR: 'SEG_USR_ELIM', CARGA_MASIVA: 'SEG_USR_CARGA', RESET_PASSWORD: 'SEG_USR_RESET' };
let misAcciones = [];
let accionesActivas = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function accionActiva(accionId) { return accionesActivas.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function displayRol(n) { return n === 'admin' ? 'Administrador' : (n ?? '-'); }
function nombreCompleto(u) { return [u.nombre, u.apellido1, u.apellido2].filter(Boolean).join(' '); }

let usuarios = [];
let rolesDisponibles = [];
let proyectosDisponibles = [];
let usuarioSeleccionadoId = null;
let paginaActual = 1;

function actualizarToolbar() {
  const hay = usuarioSeleccionadoId != null;
  actualizarBotonAccion('btn-carga-masiva-usuario', accionActiva(ACCION.CARGA_MASIVA), tienePermiso(ACCION.CARGA_MASIVA));
  actualizarBotonAccion('btn-nuevo-usuario', accionActiva(ACCION.CREAR), tienePermiso(ACCION.CREAR));
  actualizarBotonAccion('btn-editar-usuario', accionActiva(ACCION.EDITAR), tienePermiso(ACCION.EDITAR) && hay);
  actualizarBotonAccion('btn-eliminar-usuario', accionActiva(ACCION.ELIMINAR), tienePermiso(ACCION.ELIMINAR) && hay);
  actualizarBotonAccion('btn-reset-password-usuario', accionActiva(ACCION.RESET_PASSWORD), tienePermiso(ACCION.RESET_PASSWORD) && hay);
}

function seleccionarFila(id) {
  usuarioSeleccionadoId = usuarioSeleccionadoId === id ? null : id;
  document.querySelectorAll('#tabla-usuarios tr').forEach(tr => {
    tr.classList.toggle('fila-seleccionada', Number(tr.dataset.id) === usuarioSeleccionadoId);
  });
  actualizarToolbar();
}
window.seleccionarFilaUsuario = seleccionarFila;

function exigirSeleccion() {
  if (usuarioSeleccionadoId == null) { showToast('Selecciona un usuario en la tabla', 'warn'); return null; }
  return usuarios.find(u => u.id === usuarioSeleccionadoId) ?? null;
}

async function cargarFiltros() {
  try {
    const dr = await apiCall('GET', '/api/roles');
    rolesDisponibles = (dr.roles ?? []).sort((a, b) => displayRol(a.nombre).localeCompare(displayRol(b.nombre), 'es'));
    const selRol = document.getElementById('filtro-rol-usuario');
    rolesDisponibles.filter(r => r.activo).forEach(r => {
      const o = document.createElement('option');
      o.value = r.nombre;
      o.textContent = displayRol(r.nombre);
      selRol.appendChild(o);
    });
  } catch {}
  try {
    const dp = await apiCall('GET', '/api/projects');
    proyectosDisponibles = (dp.proyectos ?? []).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const selProy = document.getElementById('filtro-proyecto-usuario');
    const permitidos = proyectosPermitidos(session, proyectosDisponibles.filter(p => p.activo));
    if (!marcarSinProyectosAsignados(selProy, session, permitidos)) {
      permitidos.forEach(p => {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = p.nombre;
        selProy.appendChild(o);
      });
    }
  } catch {}
  poblarSelectRol();
}

function poblarSelectRol() {
  const sel = document.getElementById('u-rol');
  sel.innerHTML = '<option value="">Seleccione un rol...</option>';
  rolesDisponibles.filter(r => r.activo).forEach(r => {
    const o = document.createElement('option');
    o.value = r.nombre;
    o.textContent = displayRol(r.nombre);
    sel.appendChild(o);
  });
}

// Pestañas Detalle/Rol/Proyectos del modal de usuarios. "Rol" solo aplica si
// "Es coordinador" está activo; "Proyectos" solo si "Es estudiante" está
// activo (incluso en un usuario nuevo: los proyectos elegidos se guardan justo
// después de crear el usuario, con el id que devuelve el POST).
function activarTabUsuario(target) {
  document.querySelectorAll('#modal-usuario .tab-btn').forEach(b => b.classList.toggle('activo', b.dataset.tabTarget === target));
  document.querySelectorAll('#modal-usuario .tab-content').forEach(c => c.classList.toggle('activo', c.id === `tab-${target}`));
}

function actualizarTabRolUsuario() {
  const tabBtn = document.getElementById('tab-btn-rol-usuario');
  const habilitado = document.getElementById('u-es-coordinador').checked;
  tabBtn.classList.toggle('inactivo', !habilitado);
  if (!habilitado && tabBtn.classList.contains('activo')) activarTabUsuario('detalle-usuario');
}

function actualizarTabProyectosUsuario() {
  const tabBtn = document.getElementById('tab-btn-proyectos-usuario');
  const habilitado = document.getElementById('u-es-estudiante').checked;
  tabBtn.classList.toggle('inactivo', !habilitado);
  document.getElementById('selector-proyectos-usuario').classList.toggle('hidden', !habilitado);
  if (!habilitado && tabBtn.classList.contains('activo')) activarTabUsuario('detalle-usuario');
}

document.querySelectorAll('#modal-usuario .tab-btn').forEach(b => {
  b.addEventListener('click', () => {
    if (b.classList.contains('inactivo')) return;
    activarTabUsuario(b.dataset.tabTarget);
  });
});

document.getElementById('u-es-coordinador').addEventListener('change', e => {
  document.getElementById('u-es-coordinador-texto').textContent = e.target.checked ? 'Sí' : 'No';
  actualizarTabRolUsuario();
});

let originalProyUsuario = new Set();
let selectorProyectosUsuario = null;

async function cargarProyectosUsuario(usuarioId) {
  selectorProyectosUsuario = null;
  try {
    const [dProy, dAsig] = await Promise.all([
      apiCall('GET', '/api/projects'),
      usuarioId ? apiCall('GET', `/api/usuarios-x-proyecto?usuario_id=${usuarioId}`) : Promise.resolve({ asignaciones: [] }),
    ]);
    const asignados = (dAsig.asignaciones ?? []).map(a => a.proyecto_id);
    originalProyUsuario = new Set(asignados);

    const relevantes = (dProy.proyectos ?? []).filter(p => p.activo || asignados.includes(p.id));
    const todosProy = proyectosPermitidos(session, relevantes)
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));

    selectorProyectosUsuario = crearSelectorDual({
      contenedor: document.getElementById('selector-proyectos-usuario'),
      datos: todosProy,
      seleccionadosIniciales: asignados,
      colEstadoAgregados: true,
    });
  } catch (err) { showToast(err.message, 'error'); }
}

document.getElementById('u-es-estudiante').addEventListener('change', () => {
  document.getElementById('u-es-estudiante-texto').textContent = document.getElementById('u-es-estudiante').checked ? 'Sí' : 'No';
  actualizarTabProyectosUsuario();
  if (document.getElementById('u-es-estudiante').checked && !selectorProyectosUsuario) {
    cargarProyectosUsuario(document.getElementById('usu-id').value || null);
  }
});

function filaUsuario(u) {
  return `
    <tr class="fila-seleccionable${u.id === usuarioSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${u.id}" onclick="seleccionarFilaUsuario(${u.id})">
      <td data-label="ID" style="color:var(--fg-muted);font-size:.85rem">${u.id}</td>
      <td data-label="Nombre"><strong>${esc(nombreCompleto(u))}</strong></td>
      <td data-label="Login">${esc(u.login ?? '-')}</td>
      <td data-label="Correo">${esc(u.correo ?? '-')}</td>
      <td data-label="Rol">${esc(displayRol(u.rol))}</td>
      <td data-label="Es coordinador"><span class="si-no-pill ${u.es_coordinador ? 'si' : 'no'}">${u.es_coordinador ? 'Sí' : 'No'}</span></td>
      <td data-label="Es estudiante"><span class="si-no-pill ${u.es_estudiante ? 'si' : 'no'}">${u.es_estudiante ? 'Sí' : 'No'}</span></td>
      <td data-label="Estado"><span class="estado-pill ${u.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${u.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function filtrarYRender() {
  const q = document.getElementById('busqueda-usuario').value.toLowerCase();
  const tipoF = document.getElementById('filtro-tipo-usuario').value;
  const rolF = document.getElementById('filtro-rol-usuario').value;
  const proyF = document.getElementById('filtro-proyecto-usuario').value;
  const activoF = document.getElementById('filtro-activo-usuario').value;

  const lista = usuarios.filter(u => {
    if (q && !nombreCompleto(u).toLowerCase().includes(q)) return false;
    if (tipoF === 'estudiante' && !u.es_estudiante) return false;
    if (tipoF === 'coordinador' && !u.es_coordinador) return false;
    if (rolF && u.rol !== rolF) return false;
    if (proyF && !(u.proyectos ?? []).some(p => String(p.id) === proyF)) return false;
    if (activoF !== '' && String(u.activo ? 1 : 0) !== activoF) return false;
    return true;
  });

  if (usuarioSeleccionadoId != null && !lista.some(u => u.id === usuarioSeleccionadoId)) usuarioSeleccionadoId = null;

  renderConteoResultados(document.getElementById('conteo-usuarios'), lista.length);
  const tbody = document.getElementById('tabla-usuarios');
  const { totalPaginas, paginaActual: pa } = paginarPorAltura(tbody, lista, filaUsuario, paginaActual);
  paginaActual = pa;

  renderPaginador(document.getElementById('paginador-usuarios'), totalPaginas, paginaActual, p => { paginaActual = p; filtrarYRender(); });
  actualizarToolbar();
}

async function cargarUsuarios() {
  try {
    const d = await apiCall('GET', '/api/users');
    usuarios = (d.usuarios ?? []).sort((a, b) =>
      (a.nombre ?? '').localeCompare(b.nombre ?? '') ||
      (a.login ?? '').localeCompare(b.login ?? '') ||
      a.id - b.id);
    filtrarYRender();
  } catch (e) { showToast(e.message, 'error'); }
}

document.getElementById('busqueda-usuario').addEventListener('input', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-tipo-usuario').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-rol-usuario').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-proyecto-usuario').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });
document.getElementById('filtro-activo-usuario').addEventListener('change', () => { paginaActual = 1; filtrarYRender(); });

function abrirModal(modoEdicion) {
  document.getElementById('modal-usuario-titulo').textContent = modoEdicion ? 'Editar usuario' : 'Nuevo usuario';
  limpiarErrores();
  document.getElementById('modal-usuario').classList.remove('hidden');
  setTimeout(() => document.getElementById('u-nombre').focus(), 50);
}

function limpiarErrores() {
  document.getElementById('u-correo-error').classList.add('hidden');
  document.getElementById('u-login-error').classList.add('hidden');
}

document.getElementById('u-activo').addEventListener('change', e => {
  document.getElementById('u-activo-texto').textContent = e.target.checked ? 'Activo' : 'Inactivo';
});

document.getElementById('btn-nuevo-usuario').addEventListener('click', () => {
  if (!tienePermiso(ACCION.CREAR)) { avisarSinPermiso(); return; }
  document.getElementById('usu-id').value = '';
  document.getElementById('form-usuario').reset();
  document.getElementById('u-activo').checked = true;
  document.getElementById('u-activo-texto').textContent = 'Activo';
  document.getElementById('u-es-coordinador').checked = false;
  document.getElementById('u-es-coordinador-texto').textContent = 'No';
  document.getElementById('u-es-estudiante').checked = true;
  document.getElementById('u-es-estudiante-texto').textContent = 'Sí';
  poblarSelectRol();
  originalProyUsuario = new Set();
  selectorProyectosUsuario = null;
  activarTabUsuario('detalle-usuario');
  actualizarTabRolUsuario();
  actualizarTabProyectosUsuario();
  cargarProyectosUsuario(null);
  abrirModal(false);
});

document.getElementById('btn-cerrar-usuario').addEventListener('click', () => {
  document.getElementById('modal-usuario').classList.add('hidden');
});

document.getElementById('btn-editar-usuario').addEventListener('click', () => {
  if (!tienePermiso(ACCION.EDITAR)) { avisarSinPermiso(); return; }
  const u = exigirSeleccion();
  if (!u) return;
  if (u.id === session.id) { showToast('No puedes editar tu propio usuario', 'warn'); return; }
  editarUsuario(u.id);
});

document.getElementById('btn-eliminar-usuario').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ELIMINAR)) { avisarSinPermiso(); return; }
  const u = exigirSeleccion();
  if (!u) return;
  if (u.id === session.id) { showToast('No puedes eliminar tu propio usuario', 'warn'); return; }
  eliminarUsuario(u.id, nombreCompleto(u));
});

document.getElementById('btn-reset-password-usuario').addEventListener('click', () => {
  if (!tienePermiso(ACCION.RESET_PASSWORD)) { avisarSinPermiso(); return; }
  const u = exigirSeleccion();
  if (u) reiniciarPasswordUsuario(u.id, nombreCompleto(u));
});

function reiniciarPasswordUsuario(id, nombre) {
  showConfirm(`¿Reiniciar la contraseña de "${nombre}" a la contraseña por defecto (12345678)?`, async () => {
    try {
      await apiCall('POST', `/api/users/${id}/reset-password`);
      showToast('La contraseña se reinició correctamente', 'ok');
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Reiniciar');
}

function existeLoginDuplicado(login, idActual) {
  return usuarios.some(u => (!idActual || u.id !== Number(idActual)) && u.login && u.login.toLowerCase() === login.toLowerCase());
}

function existeCorreoDuplicado(correo, idActual) {
  return usuarios.some(u => (!idActual || u.id !== Number(idActual)) && u.correo && u.correo.toLowerCase() === correo.toLowerCase());
}

// El orden de las validaciones sigue el orden visual del formulario (arriba a
// abajo, izquierda a derecha, pestaña Detalle -> Rol -> Proyectos) para que el
// primer error que vea la persona sea siempre el del campo que tiene más
// arriba, no el que el código revisó primero.
document.getElementById('form-usuario').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('usu-id').value;
  const correo = document.getElementById('u-correo').value.trim();
  const login = document.getElementById('u-login').value.trim();
  const nombre = document.getElementById('u-nombre').value.trim();
  const apellido1 = document.getElementById('u-apellido1').value.trim();
  const apellido2 = document.getElementById('u-apellido2').value.trim();
  const esCoordinador = document.getElementById('u-es-coordinador').checked;
  const esEstudiante = document.getElementById('u-es-estudiante').checked;
  const rolValor = document.getElementById('u-rol').value;

  if (!login) { showToast('El login es requerido', 'warn'); return; }
  if (/\s/.test(login)) { showToast('El login no puede tener espacios', 'warn'); return; }
  if (existeLoginDuplicado(login, id)) { showToast('Ya existe un usuario con este login', 'warn'); return; }
  if (!nombre) { showToast('El nombre es requerido', 'warn'); return; }
  if (!apellido1) { showToast('El apellido 1 es requerido', 'warn'); return; }
  if (!apellido2) { showToast('El apellido 2 es requerido', 'warn'); return; }
  if (!correo) { showToast('El correo es requerido', 'warn'); return; }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) { showToast('El correo no tiene un formato válido', 'warn'); return; }
  if (existeCorreoDuplicado(correo, id)) { showToast('Ya existe un usuario con este correo', 'warn'); return; }
  if (!esCoordinador && !esEstudiante) { showToast('Debe estar activo "Es coordinador" o "Es estudiante", o ambos', 'warn'); return; }
  if (esCoordinador && !rolValor) { showToast('El rol es requerido', 'warn'); return; }
  if (esEstudiante && !(selectorProyectosUsuario?.getSeleccionados().length)) {
    showToast('Debe asignar al menos un proyecto al estudiante', 'warn');
    return;
  }

  const payload = {
    nombre,
    apellido1,
    apellido2,
    correo,
    login,
    activo: document.getElementById('u-activo').checked,
    es_coordinador: esCoordinador,
    es_estudiante: esEstudiante,
  };
  if (esCoordinador) payload.rol = rolValor;

  const btn = document.getElementById('btn-guardar-usuario');
  btn.disabled = true;
  try {
    let usuarioId = id ? Number(id) : null;
    if (id) await apiCall('PUT', `/api/users/${id}`, payload);
    else usuarioId = (await apiCall('POST', '/api/users', payload)).id;

    // Las asignaciones de proyecto se sincronizan si la pestaña Proyectos
    // llegó a cargarse (es_estudiante activo, sea un usuario nuevo recién
    // creado o uno existente) y sigue activa al guardar; si se desactivó, el
    // backend ya las borró todas.
    if (usuarioId && esEstudiante && selectorProyectosUsuario) {
      const currentProy = new Set(selectorProyectosUsuario.getSeleccionados().map(p => p.id));
      const toAdd = [...currentProy].filter(pid => !originalProyUsuario.has(pid));
      const toRemove = [...originalProyUsuario].filter(pid => !currentProy.has(pid));
      await Promise.all([
        ...toAdd.map(pid => apiCall('POST', '/api/usuarios-x-proyecto', { usuario_id: usuarioId, proyecto_id: pid })),
        ...toRemove.map(pid => apiCall('DELETE', '/api/usuarios-x-proyecto', { usuario_id: usuarioId, proyecto_id: pid })),
      ]);
    }

    document.getElementById('modal-usuario').classList.add('hidden');
    showToast(id ? 'El usuario se actualizó correctamente' : 'El usuario se creó correctamente', 'ok');
    cargarUsuarios();
  } catch (err) { showToast(err.message, 'warn'); }
  finally { btn.disabled = false; }
});

function editarUsuario(id) {
  const u = usuarios.find(x => x.id === id);
  if (!u) return;
  poblarSelectRol();
  document.getElementById('usu-id').value = u.id;
  document.getElementById('u-nombre').value = u.nombre ?? '';
  document.getElementById('u-apellido1').value = u.apellido1 ?? '';
  document.getElementById('u-apellido2').value = u.apellido2 ?? '';
  document.getElementById('u-correo').value = u.correo ?? '';
  document.getElementById('u-login').value = u.login ?? '';
  const rolActivo = rolesDisponibles.find(r => r.nombre === u.rol && r.activo);
  document.getElementById('u-rol').value = rolActivo ? u.rol : '';
  document.getElementById('u-activo').checked = !!u.activo;
  document.getElementById('u-activo-texto').textContent = u.activo ? 'Activo' : 'Inactivo';
  document.getElementById('u-es-coordinador').checked = !!u.es_coordinador;
  document.getElementById('u-es-coordinador-texto').textContent = u.es_coordinador ? 'Sí' : 'No';
  document.getElementById('u-es-estudiante').checked = !!u.es_estudiante;
  document.getElementById('u-es-estudiante-texto').textContent = u.es_estudiante ? 'Sí' : 'No';
  originalProyUsuario = new Set();
  selectorProyectosUsuario = null;
  activarTabUsuario('detalle-usuario');
  actualizarTabRolUsuario();
  actualizarTabProyectosUsuario();
  if (u.es_estudiante) cargarProyectosUsuario(u.id);
  abrirModal(true);
}

function eliminarUsuario(id, nombre) {
  showConfirm(`¿Eliminar el usuario "${nombre}"? Esta acción no se puede deshacer.`, async () => {
    try {
      await apiCall('DELETE', `/api/users/${id}`);
      showToast('El usuario se eliminó correctamente', 'ok');
      usuarioSeleccionadoId = null;
      cargarUsuarios();
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Eliminar');
}

function getTipoMasivaUsuario() {
  return document.querySelector('input[name="masiva-tipo-usuario-radio"]:checked')?.value ?? 'usuarios';
}

let archivoMasivaFilas = null;

const REFERENCIA_MASIVA_USUARIO = {
  usuarios: {
    campos: ['nombre', 'apellido1', 'apellido2', 'correo', 'login', 'rol', 'es_coordinador', 'es_estudiante', 'estado'],
    notas: ['Nombre del usuario', 'Apellido 1 del usuario', 'Apellido 2 del usuario', 'Correo único, sin espacios', 'Login único, sin espacios',
            'ID del rol (requerido si es_coordinador = 1)', '1 = Es coordinador, 0 = No (por defecto 1)', '1 = Es estudiante, 0 = No (por defecto 0)', '1 = Activo, 0 = Inactivo'],
    tamanos: ['Máx. 50 caracteres', 'Máx. 50 caracteres', 'Máx. 50 caracteres', 'Máx. 150 caracteres', 'Máx. 20 caracteres', '-', '-', '-', '-'],
    obligatorios: [true, true, true, true, true, false, false, false, true],
    hoja: 'Usuarios',
    nombrePlantilla: 'plantilla_usuarios.xlsx',
    etiquetaConteo: 'usuario(s)',
  },
};

async function cargarXLSX() {
  if (window.XLSX) return;
  await new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
    s.onload = resolve;
    s.onerror = () => reject(new Error('No se pudo cargar la librería de Excel.'));
    document.head.appendChild(s);
  });
}

function filaMasiva(celdas, claseFila) {
  const tr = document.createElement('tr');
  if (claseFila) tr.className = claseFila;
  celdas.forEach(c => { const td = document.createElement('td'); td.innerHTML = c; tr.appendChild(td); });
  return tr;
}

function renderTablaReferenciaMasivaUsuario() {
  const { campos, notas, tamanos, obligatorios } = REFERENCIA_MASIVA_USUARIO[getTipoMasivaUsuario()];
  const head = document.getElementById('masiva-head');
  const body = document.getElementById('masiva-body');
  head.innerHTML = '<tr>' + campos.map(c => `<th>${c}</th>`).join('') + '</tr>';
  body.innerHTML = '';
  body.appendChild(filaMasiva(notas, 'fila-notas'));
  body.appendChild(filaMasiva(tamanos, 'fila-tamano'));
  body.appendChild(filaMasiva(obligatorios.map(o => o
    ? '<span class="badge badge-obligatorio">Obligatorio</span>'
    : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
}

// Cambiar de tipo obliga a volver a seleccionar el archivo: son dos Excel
// totalmente distintos, nunca se reutiliza uno cargado para el otro tipo.
function limpiarArchivoMasivaUsuario() {
  archivoMasivaFilas = null;
  document.getElementById('nombre-archivo-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('archivo-usuarios-masivo').value = '';
  document.getElementById('btn-validar-cargar-usuarios').disabled = true;
  renderTablaReferenciaMasivaUsuario();
}

document.querySelectorAll('input[name="masiva-tipo-usuario-radio"]').forEach(radio => {
  radio.addEventListener('change', limpiarArchivoMasivaUsuario);
});

function estadoInicialMasivaUsuario() {
  document.querySelector('input[name="masiva-tipo-usuario-radio"][value="usuarios"]').checked = true;
  limpiarArchivoMasivaUsuario();
}

document.getElementById('btn-carga-masiva-usuario').addEventListener('click', async () => {
  if (!tienePermiso(ACCION.CARGA_MASIVA)) { avisarSinPermiso(); return; }
  estadoInicialMasivaUsuario();
  document.getElementById('modal-carga-masiva-usuario').classList.remove('hidden');
  if (!rolesDisponibles.length || !proyectosDisponibles.length) await cargarFiltros();
});

document.getElementById('btn-cerrar-carga-masiva').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-usuario').classList.add('hidden');
});

document.getElementById('btn-refrescar-masiva-usuario').addEventListener('click', estadoInicialMasivaUsuario);

document.getElementById('btn-descargar-plantilla-usuario').addEventListener('click', async () => {
  try {
    await cargarXLSX();
    const { campos, hoja, nombrePlantilla } = REFERENCIA_MASIVA_USUARIO[getTipoMasivaUsuario()];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([campos]);
    XLSX.utils.book_append_sheet(wb, ws, hoja);
    XLSX.writeFile(wb, nombrePlantilla);
    showToast('Plantilla descargada', 'ok');
  } catch (err) {
    showToast(err.message, 'error');
  }
});

const dropZona = document.getElementById('drop-zone-usuarios');
dropZona.addEventListener('click', () => document.getElementById('archivo-usuarios-masivo').click());
dropZona.addEventListener('dragover', e => { e.preventDefault(); dropZona.style.borderColor = 'var(--primary)'; dropZona.style.background = 'rgba(79,124,255,.06)'; });
dropZona.addEventListener('dragleave', () => { dropZona.style.borderColor = ''; dropZona.style.background = ''; });
dropZona.addEventListener('drop', e => { e.preventDefault(); dropZona.style.borderColor = ''; dropZona.style.background = ''; procesarArchivoMasivo(e.dataTransfer.files[0]); });
document.getElementById('archivo-usuarios-masivo').addEventListener('change', e => procesarArchivoMasivo(e.target.files[0]));

const EXTENSIONES_MASIVA_VALIDAS = ['.xlsx', '.xls', '.csv'];
function tieneExtensionValida(archivo) {
  const nombre = archivo.name.toLowerCase();
  return EXTENSIONES_MASIVA_VALIDAS.some(ext => nombre.endsWith(ext));
}

async function procesarArchivoMasivo(archivo) {
  if (!archivo) return;
  if (!tieneExtensionValida(archivo)) {
    showToast('No se puede leer el archivo: debe ser .xls, .xlsx o .csv', 'error');
    return;
  }
  try {
    await cargarXLSX();
    const buffer = await archivo.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const { hoja, etiquetaConteo } = REFERENCIA_MASIVA_USUARIO[getTipoMasivaUsuario()];
    const ws = wb.Sheets[hoja] ?? wb.Sheets[wb.SheetNames[0]];
    const filas = ws ? XLSX.utils.sheet_to_json(ws, { defval: '' }) : [];
    archivoMasivaFilas = filas;
    document.getElementById('nombre-archivo-masiva').textContent = `${archivo.name} - ${filas.length} ${etiquetaConteo}`;
    document.getElementById('btn-validar-cargar-usuarios').disabled = filas.length === 0;
    renderTablaReferenciaMasivaUsuario();
  } catch (err) {
    showToast('Error al leer el archivo: ' + err.message, 'error');
  }
}

function validarFilasMasiva(filas) {
  const errores = [];
  const correosVistos = new Set();
  const loginsVistos = new Set();
  filas.forEach((fila, idx) => {
    const n = idx + 2;
    const errs = [];
    const nombre = String(fila.nombre ?? '').trim();
    if (!nombre) errs.push('nombre requerido');
    else if (nombre.length > 50) errs.push('nombre no debe superar los 50 caracteres');
    const apellido1 = String(fila.apellido1 ?? '').trim();
    if (!apellido1) errs.push('apellido1 requerido');
    else if (apellido1.length > 50) errs.push('apellido1 no debe superar los 50 caracteres');
    const apellido2 = String(fila.apellido2 ?? '').trim();
    if (!apellido2) errs.push('apellido2 requerido');
    else if (apellido2.length > 50) errs.push('apellido2 no debe superar los 50 caracteres');
    const correo = String(fila.correo ?? '').trim().toLowerCase();
    if (!correo) {
      errs.push('correo requerido');
    } else if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(correo)) {
      errs.push('correo con formato inválido');
    } else if (correo.length > 150) {
      errs.push('correo no debe superar los 150 caracteres');
    } else if (correosVistos.has(correo)) {
      errs.push('correo duplicado en el archivo');
    } else if (usuarios.some(u => (u.correo ?? '').toLowerCase() === correo)) {
      errs.push('correo ya registrado en el sistema');
    }
    if (correo) correosVistos.add(correo);
    const login = String(fila.login ?? '').trim().toLowerCase();
    if (!login) {
      errs.push('login requerido');
    } else if (/\s/.test(login)) {
      errs.push('login no puede tener espacios');
    } else if (login.length > 20) {
      errs.push('login no debe superar los 20 caracteres');
    } else if (loginsVistos.has(login)) {
      errs.push('login duplicado en el archivo');
    } else if (usuarios.some(u => (u.login ?? '').toLowerCase() === login)) {
      errs.push('login ya registrado en el sistema');
    }
    if (login) loginsVistos.add(login);

    const esCoordinadorStr = String(fila.es_coordinador ?? '').trim().toLowerCase();
    if (esCoordinadorStr && !['0', '1'].includes(esCoordinadorStr)) errs.push('es_coordinador debe ser 0 o 1');
    const esCoordinador = esCoordinadorStr === '0' ? false : true;

    const esEstudianteStr = String(fila.es_estudiante ?? '').trim().toLowerCase();
    if (esEstudianteStr && !['0', '1'].includes(esEstudianteStr)) errs.push('es_estudiante debe ser 0 o 1');
    const esEstudiante = esEstudianteStr === '1';
    if (!esCoordinador && !esEstudiante) errs.push('debe estar activo es_coordinador o es_estudiante, o ambos');

    const rolIdStr = String(fila.rol ?? '').trim();
    if (esCoordinador) {
      if (!rolIdStr) {
        errs.push('rol requerido cuando es_coordinador = 1');
      } else {
        const rolId = Number(rolIdStr);
        if (!Number.isInteger(rolId) || rolId <= 0) {
          errs.push(`rol "${rolIdStr}" debe ser un número entero positivo`);
        } else {
          const rolObj = rolesDisponibles.find(r => Number(r.id) === rolId);
          if (!rolObj) errs.push(`rol ${rolId} no existe o no tienes permisos para asignarlo`);
          else if (!rolObj.activo) errs.push(`rol ${rolId} no está activo`);
        }
      }
    }
    const estadoStr = String(fila.estado ?? '').trim().toLowerCase();
    if (estadoStr && !['0', '1'].includes(estadoStr)) errs.push('estado debe ser 0 o 1');
    if (errs.length) errores.push({ fila: n, errores: errs });
  });
  return errores;
}

document.getElementById('btn-validar-cargar-usuarios').addEventListener('click', async () => {
  const filas = archivoMasivaFilas ?? [];
  if (!filas.length) return;

  const tipo = getTipoMasivaUsuario();
  const { campos } = REFERENCIA_MASIVA_USUARIO[tipo];
  const head = document.getElementById('masiva-head');
  const body = document.getElementById('masiva-body');
  const btn = document.getElementById('btn-validar-cargar-usuarios');
  btn.disabled = true;
  body.innerHTML = `<tr><td colspan="${campos.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Validando...</td></tr>`;

  const errores = validarFilasMasiva(filas);
  if (errores.length) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    errores.forEach(e => body.appendChild(filaMasiva([`Fila ${e.fila}: ${e.errores.map(esc).join(', ')}`], 'fila-error')));
    showToast(`${errores.length} fila(s) con error, no se cargó ningún registro.`, 'error');
    btn.disabled = false;
    return;
  }

  body.innerHTML = `<tr><td colspan="${campos.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Cargando registros...</td></tr>`;
  try {
    const filasPayload = filas.map(fila => {
      const rolIdStr = String(fila.rol ?? '').trim();
      const estadoStr = String(fila.estado ?? '1').trim();
      const esCoordinadorStr = String(fila.es_coordinador ?? '').trim();
      const esEstudianteStr = String(fila.es_estudiante ?? '').trim();
      return {
        nombre: String(fila.nombre ?? '').trim(),
        apellido1: String(fila.apellido1 ?? '').trim(),
        apellido2: String(fila.apellido2 ?? '').trim(),
        correo: String(fila.correo ?? '').trim(),
        login: String(fila.login ?? '').trim(),
        rol_id: rolIdStr !== '' ? Number(rolIdStr) : null,
        es_coordinador: esCoordinadorStr === '0' ? false : true,
        es_estudiante: esEstudianteStr === '1' ? true : false,
        activo: estadoStr === '0' ? false : true,
      };
    });
    const d = await apiCall('POST', '/api/users/masivo', { filas: filasPayload });
    head.innerHTML = '<tr>' + campos.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    filas.forEach(fila => body.appendChild(filaMasiva(campos.map(c => esc(fila[c] ?? '')))));
    showToast(d.message ?? `${d.insertados} registro(s) creado(s) correctamente`, 'ok');
    await cargarUsuarios();
  } catch (err) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    body.appendChild(filaMasiva([esc(err.message)], 'fila-error'));
    showToast('No se guardó ningún registro: ' + err.message, 'error');
  }
  btn.disabled = false;
});

await refrescarSesion(session);
({ propias: misAcciones, activas: accionesActivas } = await cargarMisAcciones());
actualizarToolbar();
await cargarFiltros();
cargarUsuarios();
activarTablaResponsiva(document.getElementById('tabla-usuarios').closest('.table-wrap'));
