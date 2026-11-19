import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, paginarPorAltura, cargarMisAcciones, refrescarSesion, proyectosPermitidos, marcarSinProyectosAsignados } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';
import { crearSelectorDual } from '/assets/widgets.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

const OPCION_ID = 4; // Usuarios
const ACCION = { CREAR: 8, EDITAR: 9, ELIMINAR: 10, CARGA_MASIVA: 11, RESET_PASSWORD: 24, ASIGNAR_PROYECTOS: 27 };
let misAcciones = [];
function tienePermiso(accionId) { return misAcciones.includes(accionId); }
function avisarSinPermiso() { showToast('No tienes permisos para realizar esta acción', 'error'); }

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function displayRol(n) { return n === 'admin' ? 'Administrador' : (n ?? '-'); }
function nombreCompleto(u) { return [u.nombre, u.apellido1, u.apellido2].filter(Boolean).join(' '); }

let usuarios = [];
let rolesDisponibles = [];
let proyectosDisponibles = [];
let usuarioSeleccionadoId = null;
let paginaActual = 1;

function rolDeUsuarioRequiereProyecto(u) {
  const rol = rolesDisponibles.find(r => r.nombre === u?.rol);
  return !!rol?.requiere_proyecto;
}

function actualizarToolbar() {
  const hay = usuarioSeleccionadoId != null;
  const u = hay ? usuarios.find(x => x.id === usuarioSeleccionadoId) : null;
  document.getElementById('btn-carga-masiva-usuario').classList.toggle('inactivo', !tienePermiso(ACCION.CARGA_MASIVA));
  document.getElementById('btn-nuevo-usuario').classList.toggle('inactivo', !tienePermiso(ACCION.CREAR));
  document.getElementById('btn-editar-usuario').classList.toggle('inactivo', !tienePermiso(ACCION.EDITAR) || !hay);
  document.getElementById('btn-eliminar-usuario').classList.toggle('inactivo', !tienePermiso(ACCION.ELIMINAR) || !hay);
  document.getElementById('btn-reset-password-usuario').classList.toggle('inactivo', !tienePermiso(ACCION.RESET_PASSWORD) || !hay);
  document.getElementById('btn-asignar-proyectos-usuario').classList.toggle('inactivo',
    !tienePermiso(ACCION.ASIGNAR_PROYECTOS) || !hay || !rolDeUsuarioRequiereProyecto(u));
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

function filaUsuario(u) {
  return `
    <tr class="fila-seleccionable${u.id === usuarioSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${u.id}" onclick="seleccionarFilaUsuario(${u.id})">
      <td style="color:var(--fg-muted);font-size:.85rem">${u.id}</td>
      <td><strong>${esc(nombreCompleto(u))}</strong></td>
      <td><span style="font-size:.8rem;color:var(--fg-muted)">${esc(u.login ?? '-')}</span></td>
      <td>${esc(u.correo ?? '-')}</td>
      <td>${esc(displayRol(u.rol))}</td>
      <td><span class="estado-pill ${u.activo ? 'activo' : 'inactivo'}"><span class="estado-dot"></span>${u.activo ? 'Activo' : 'Inactivo'}</span></td>
    </tr>`;
}

function filtrarYRender() {
  const q = document.getElementById('busqueda-usuario').value.toLowerCase();
  const rolF = document.getElementById('filtro-rol-usuario').value;
  const proyF = document.getElementById('filtro-proyecto-usuario').value;
  const activoF = document.getElementById('filtro-activo-usuario').value;

  const lista = usuarios.filter(u => {
    if (q && !nombreCompleto(u).toLowerCase().includes(q)) return false;
    if (rolF && u.rol !== rolF) return false;
    if (proyF && !(u.proyectos ?? []).some(p => String(p.id) === proyF)) return false;
    if (activoF !== '' && String(u.activo ? 1 : 0) !== activoF) return false;
    return true;
  });

  if (usuarioSeleccionadoId != null && !lista.some(u => u.id === usuarioSeleccionadoId)) usuarioSeleccionadoId = null;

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
  poblarSelectRol();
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

document.getElementById('btn-asignar-proyectos-usuario').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ASIGNAR_PROYECTOS)) { avisarSinPermiso(); return; }
  const u = exigirSeleccion();
  if (!u) return;
  if (!rolDeUsuarioRequiereProyecto(u)) {
    showToast('El rol de este usuario no requiere proyecto', 'warn');
    return;
  }
  abrirAsignarProyectos(u.id);
});

function reiniciarPasswordUsuario(id, nombre) {
  showConfirm(`¿Reiniciar la contraseña de "${nombre}" a la contraseña por defecto (12345678)?`, async () => {
    try {
      await apiCall('POST', `/api/users/${id}/reset-password`);
      showToast('La contraseña se reinició correctamente', 'ok');
    } catch (err) { showToast(err.message, 'error'); }
  }, 'Reiniciar');
}

async function validarDuplicados(correo, login, idActual) {
  let ok = true;
  const correoEl = document.getElementById('u-correo-error');
  const loginEl = document.getElementById('u-login-error');
  correoEl.classList.add('hidden');
  loginEl.classList.add('hidden');
  usuarios.forEach(u => {
    if (idActual && u.id === Number(idActual)) return;
    if (u.correo && correo && u.correo.toLowerCase() === correo.toLowerCase()) {
      showToast('Ya existe un usuario con este correo', 'warn');
      ok = false;
    }
    if (u.login && login && u.login.toLowerCase() === login.toLowerCase()) {
      showToast('Ya existe un usuario con este login', 'warn');
      ok = false;
    }
  });
  return ok;
}

document.getElementById('form-usuario').addEventListener('submit', async e => {
  e.preventDefault();
  const id = document.getElementById('usu-id').value;
  const correo = document.getElementById('u-correo').value.trim();
  const login = document.getElementById('u-login').value.trim();

  if (!await validarDuplicados(correo, login, id)) return;

  const rolValor = document.getElementById('u-rol').value;
  if (!rolValor) { showToast('El rol es requerido', 'warn'); return; }

  const payload = {
    nombre: document.getElementById('u-nombre').value.trim(),
    apellido1: document.getElementById('u-apellido1').value.trim(),
    apellido2: document.getElementById('u-apellido2').value.trim(),
    correo,
    login,
    rol: rolValor,
    activo: document.getElementById('u-activo').checked,
  };

  const btn = document.getElementById('btn-guardar-usuario');
  btn.disabled = true;
  try {
    if (id) await apiCall('PUT', `/api/users/${id}`, payload);
    else await apiCall('POST', '/api/users', payload);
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
  document.getElementById('u-rol').value = u.rol ?? '';
  document.getElementById('u-activo').checked = !!u.activo;
  document.getElementById('u-activo-texto').textContent = u.activo ? 'Activo' : 'Inactivo';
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

let usuarioProyectosActivo = null;
let originalProy = new Set();
let selectorAsignarProyectos = null;

async function abrirAsignarProyectos(usuarioId) {
  usuarioProyectosActivo = usuarioId;
  originalProy = new Set();
  document.getElementById('modal-asignar-proyectos-titulo').textContent = 'Asignar proyectos';
  document.getElementById('modal-asignar-proyectos').classList.remove('hidden');

  try {
    const [dProy, dAsig] = await Promise.all([
      apiCall('GET', '/api/projects'),
      apiCall('GET', `/api/usuarios-x-proyecto?usuario_id=${usuarioId}`),
    ]);
    const todosProy = proyectosPermitidos(session, (dProy.proyectos ?? []).filter(p => p.activo))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const asignados = (dAsig.asignaciones ?? []).map(a => a.proyecto_id);
    originalProy = new Set(asignados);

    selectorAsignarProyectos = crearSelectorDual({
      contenedor: document.getElementById('selector-asignar-proyectos'),
      datos: todosProy,
      seleccionadosIniciales: asignados,
    });
  } catch (err) {
    showToast(err.message, 'error');
    document.getElementById('modal-asignar-proyectos').classList.add('hidden');
  }
}

document.getElementById('btn-cerrar-asignar-proyectos').addEventListener('click', () => {
  document.getElementById('modal-asignar-proyectos').classList.add('hidden');
});

document.getElementById('btn-guardar-asignar-proyectos').addEventListener('click', async () => {
  if (!usuarioProyectosActivo || !selectorAsignarProyectos) return;
  const btn = document.getElementById('btn-guardar-asignar-proyectos');
  btn.disabled = true;
  try {
    const currentProy = new Set(selectorAsignarProyectos.getSeleccionados().map(p => p.id));
    const toAdd = [...currentProy].filter(id => !originalProy.has(id));
    const toRemove = [...originalProy].filter(id => !currentProy.has(id));
    await Promise.all([
      ...toAdd.map(id => apiCall('POST', '/api/usuarios-x-proyecto', { usuario_id: usuarioProyectosActivo, proyecto_id: id })),
      ...toRemove.map(id => apiCall('DELETE', '/api/usuarios-x-proyecto', { usuario_id: usuarioProyectosActivo, proyecto_id: id })),
    ]);
    showToast('Los proyectos se asignaron correctamente', 'ok');
    document.getElementById('modal-asignar-proyectos').classList.add('hidden');
    cargarUsuarios();
  } catch (err) { showToast(err.message, 'warn'); }
  finally { btn.disabled = false; }
});

function activarTabMasivaUsuario(target) {
  document.querySelectorAll('#modal-carga-masiva-usuario .tab-btn').forEach(b => b.classList.toggle('activo', b.dataset.tabTarget === target));
  document.getElementById('tab-masiva-usuarios').classList.toggle('activo', target === 'masiva-usuarios');
  document.getElementById('tab-masiva-proyectos').classList.toggle('activo', target === 'masiva-proyectos');
}
document.querySelectorAll('#modal-carga-masiva-usuario .tab-btn').forEach(b => {
  b.addEventListener('click', () => activarTabMasivaUsuario(b.dataset.tabTarget));
});

let archivoMasivaData = null;
let archivoMasivaProyectos = null;

const CAMPOS_MASIVA_USUARIO = ['nombre', 'apellido1', 'apellido2', 'correo', 'login', 'rol', 'activo'];
const NOTAS_MASIVA_USUARIO = ['Nombre del usuario', 'Apellido 1 del usuario', 'Apellido 2 del usuario', 'Correo único, sin espacios', 'Login único, sin espacios', 'ID del rol', '1 = Activo, 0 = Inactivo'];
const TAMANO_MASIVA_USUARIO = ['Máx. 50 caracteres', 'Máx. 50 caracteres', 'Máx. 50 caracteres', '-', 'Máx. 20 caracteres', '-', '-'];
const OBLIGATORIO_MASIVA_USUARIO = [true, true, true, true, true, true, true];

const CAMPOS_MASIVA_PROYECTO = ['login', 'proyecto'];
const NOTAS_MASIVA_PROYECTO = ['Login ya existente, o de un usuario incluido en la pestaña Usuarios', 'ID del proyecto'];
const TAMANO_MASIVA_PROYECTO = ['Máx. 20 caracteres', '-'];
const OBLIGATORIO_MASIVA_PROYECTO = [true, true];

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

// Deja explícito en la tabla que esa pestaña no trajo datos en este archivo,
// en vez de dejar visible el resultado de una validación anterior.
function marcarSinCargaMasiva(head, body, colspan, etiqueta) {
  head.innerHTML = `<tr><th colspan="${colspan}">Resultado</th></tr>`;
  body.innerHTML = `<tr><td colspan="${colspan}" style="color:var(--fg-muted);font-style:italic;text-align:center">No hubo carga: el archivo no incluye datos en la pestaña "${etiqueta}".</td></tr>`;
}

function estadoInicialTablaMasiva(headId, bodyId, campos, notas, tamanos, obligatorios) {
  const head = document.getElementById(headId);
  const body = document.getElementById(bodyId);
  head.innerHTML = '<tr>' + campos.map(c => `<th>${c}</th>`).join('') + '</tr>';
  body.innerHTML = '';
  body.appendChild(filaMasiva(notas, 'fila-notas'));
  body.appendChild(filaMasiva(tamanos, 'fila-tamano'));
  body.appendChild(filaMasiva(obligatorios.map(o => o
    ? '<span class="badge badge-obligatorio">Obligatorio</span>'
    : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
}

function estadoInicialMasivaUsuario() {
  estadoInicialTablaMasiva('masiva-usuarios-head', 'masiva-usuarios-body', CAMPOS_MASIVA_USUARIO, NOTAS_MASIVA_USUARIO, TAMANO_MASIVA_USUARIO, OBLIGATORIO_MASIVA_USUARIO);
  estadoInicialTablaMasiva('masiva-proyectos-head', 'masiva-proyectos-body', CAMPOS_MASIVA_PROYECTO, NOTAS_MASIVA_PROYECTO, TAMANO_MASIVA_PROYECTO, OBLIGATORIO_MASIVA_PROYECTO);
  archivoMasivaData = null;
  archivoMasivaProyectos = null;
  document.getElementById('nombre-archivo-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('btn-validar-cargar-usuarios').disabled = true;
  document.getElementById('archivo-usuarios-masivo').value = '';
  activarTabMasivaUsuario('masiva-usuarios');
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
    const wb = XLSX.utils.book_new();
    const wsUsuarios = XLSX.utils.aoa_to_sheet([CAMPOS_MASIVA_USUARIO]);
    XLSX.utils.book_append_sheet(wb, wsUsuarios, 'Usuarios');
    const wsProyectos = XLSX.utils.aoa_to_sheet([CAMPOS_MASIVA_PROYECTO]);
    XLSX.utils.book_append_sheet(wb, wsProyectos, 'Proyectos');
    XLSX.writeFile(wb, 'plantilla_usuarios.xlsx');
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
    const wsUsuarios = wb.Sheets['Usuarios'] ?? wb.Sheets[wb.SheetNames[0]];
    const wsProyectos = wb.Sheets['Proyectos'];
    const filas = wsUsuarios ? XLSX.utils.sheet_to_json(wsUsuarios, { defval: '' }) : [];
    const filasProyectos = wsProyectos ? XLSX.utils.sheet_to_json(wsProyectos, { defval: '' }) : [];
    archivoMasivaData = filas;
    archivoMasivaProyectos = filasProyectos;
    document.getElementById('nombre-archivo-masiva').textContent = `${archivo.name} - ${filas.length} usuario(s), ${filasProyectos.length} asignación(es) de proyecto`;
    document.getElementById('btn-validar-cargar-usuarios').disabled = filas.length === 0 && filasProyectos.length === 0;
    estadoInicialTablaMasiva('masiva-usuarios-head', 'masiva-usuarios-body', CAMPOS_MASIVA_USUARIO, NOTAS_MASIVA_USUARIO, TAMANO_MASIVA_USUARIO, OBLIGATORIO_MASIVA_USUARIO);
    estadoInicialTablaMasiva('masiva-proyectos-head', 'masiva-proyectos-body', CAMPOS_MASIVA_PROYECTO, NOTAS_MASIVA_PROYECTO, TAMANO_MASIVA_PROYECTO, OBLIGATORIO_MASIVA_PROYECTO);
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
    const rolIdStr = String(fila.rol ?? '').trim();
    if (!rolIdStr) {
      errs.push('rol requerido');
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
    const activoStr = String(fila.activo ?? '').trim().toLowerCase();
    if (activoStr && !['0', '1'].includes(activoStr)) errs.push('activo debe ser 0 o 1');
    if (errs.length) errores.push({ fila: n, errores: errs });
  });
  return errores;
}

// Rol del usuario (existente, o por crear en la misma operación vía la
// pestaña Usuarios) para saber si su rol requiere proyecto. Si no se puede
// determinar el rol (login desconocido o rol inválido), no bloquea por este
// motivo: ya se reporta aparte el error que corresponda.
function rolRequiereProyectoPorLogin(login, filasUsuarios) {
  const existente = usuarios.find(u => (u.login ?? '').toLowerCase() === login);
  const rolId = existente ? Number(existente.rol_id)
    : Number((filasUsuarios ?? []).find(f => String(f.login ?? '').trim().toLowerCase() === login)?.rol);
  const rol = rolesDisponibles.find(r => Number(r.id) === rolId);
  return rol ? !!rol.requiere_proyecto : true;
}

// Un login es válido si ya existe en el sistema, o si viene incluido en la
// pestaña Usuarios del mismo archivo (se va a crear en la misma operación).
function validarFilasMasivaProyecto(filas, filasUsuarios) {
  const errores = [];
  const loginsPorCrear = new Set((filasUsuarios ?? []).map(f => String(f.login ?? '').trim().toLowerCase()).filter(Boolean));
  const vistos = new Set();
  filas.forEach((fila, idx) => {
    const n = idx + 2;
    const errs = [];
    const login = String(fila.login ?? '').trim().toLowerCase();
    if (!login) {
      errs.push('login requerido');
    } else if (!usuarios.some(u => (u.login ?? '').toLowerCase() === login) && !loginsPorCrear.has(login)) {
      errs.push(`el login "${login}" no existe`);
    } else if (!rolRequiereProyectoPorLogin(login, filasUsuarios)) {
      errs.push(`el usuario "${login}" tiene un rol que no requiere proyecto`);
    }
    const proyIdStr = String(fila.proyecto ?? '').trim();
    if (!proyIdStr) {
      errs.push('proyecto requerido');
    } else {
      const proyId = Number(proyIdStr);
      if (!Number.isInteger(proyId) || proyId <= 0) {
        errs.push(`proyecto "${proyIdStr}" debe ser un número entero positivo`);
      } else {
        const proy = proyectosDisponibles.find(p => Number(p.id) === proyId);
        if (!proy) errs.push(`proyecto ${proyId} no existe`);
        else if (!proy.activo) errs.push(`proyecto ${proyId} no está activo`);
      }
    }
    if (login && proyIdStr) {
      const clave = `${login}|${proyIdStr}`;
      if (vistos.has(clave)) errs.push('login y proyecto duplicados en el archivo');
      else vistos.add(clave);
    }
    if (errs.length) errores.push({ fila: n, errores: errs });
  });
  return errores;
}

document.getElementById('btn-validar-cargar-usuarios').addEventListener('click', async () => {
  const filasUsuarios = archivoMasivaData ?? [];
  const filasProyectos = archivoMasivaProyectos ?? [];
  if (!filasUsuarios.length && !filasProyectos.length) return;

  const headU = document.getElementById('masiva-usuarios-head');
  const bodyU = document.getElementById('masiva-usuarios-body');
  const headP = document.getElementById('masiva-proyectos-head');
  const bodyP = document.getElementById('masiva-proyectos-body');
  const btn = document.getElementById('btn-validar-cargar-usuarios');
  btn.disabled = true;
  if (filasUsuarios.length) bodyU.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_USUARIO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Validando...</td></tr>`;
  if (filasProyectos.length) bodyP.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_PROYECTO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Validando...</td></tr>`;

  const mensajes = [];
  let huboError = false;

  // Usuarios: carga independiente de Proyectos.
  if (filasUsuarios.length) {
    const errores = validarFilasMasiva(filasUsuarios);
    if (errores.length) {
      huboError = true;
      headU.innerHTML = '<tr><th class="th-error">Error</th></tr>';
      bodyU.innerHTML = '';
      errores.forEach(e => bodyU.appendChild(filaMasiva([`Fila ${e.fila}: ${e.errores.map(esc).join(', ')}`], 'fila-error')));
      mensajes.push(`Usuarios: ${errores.length} fila(s) con error, no se cargó ningún usuario.`);
    } else {
      bodyU.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_USUARIO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Cargando registros...</td></tr>`;
      const filasPayload = filasUsuarios.map(fila => {
        const rolIdStr = String(fila.rol ?? '').trim();
        const activoStr = String(fila.activo ?? '1').trim();
        return {
          nombre: String(fila.nombre ?? '').trim(),
          apellido1: String(fila.apellido1 ?? '').trim(),
          apellido2: String(fila.apellido2 ?? '').trim(),
          correo: String(fila.correo ?? '').trim(),
          login: String(fila.login ?? '').trim(),
          rol_id: rolIdStr !== '' ? Number(rolIdStr) : null,
          activo: activoStr === '0' ? false : true,
        };
      });
      try {
        const d = await apiCall('POST', '/api/users/masivo', { filas: filasPayload });
        headU.innerHTML = '<tr>' + CAMPOS_MASIVA_USUARIO.map(c => `<th>${c}</th>`).join('') + '</tr>';
        bodyU.innerHTML = '';
        filasUsuarios.forEach(fila => bodyU.appendChild(filaMasiva(CAMPOS_MASIVA_USUARIO.map(c => esc(fila[c] ?? '')))));
        mensajes.push(d.message ?? `${d.insertados} usuario(s) creado(s) correctamente`);
        await cargarUsuarios();
      } catch (err) {
        huboError = true;
        headU.innerHTML = '<tr><th class="th-error">Error</th></tr>';
        bodyU.innerHTML = '';
        bodyU.appendChild(filaMasiva([esc(err.message)], 'fila-error'));
        mensajes.push('Usuarios: no se guardó ningún registro: ' + err.message);
      }
    }
  } else {
    marcarSinCargaMasiva(headU, bodyU, CAMPOS_MASIVA_USUARIO.length, 'Usuarios');
  }

  // Proyectos: valida login contra BD + usuarios por crear de la pestaña Usuarios.
  if (filasProyectos.length) {
    const errores = validarFilasMasivaProyecto(filasProyectos, filasUsuarios);
    if (errores.length) {
      huboError = true;
      headP.innerHTML = '<tr><th class="th-error">Error</th></tr>';
      bodyP.innerHTML = '';
      errores.forEach(e => bodyP.appendChild(filaMasiva([`Fila ${e.fila}: ${e.errores.map(esc).join(', ')}`], 'fila-error')));
      mensajes.push(`Proyectos: ${errores.length} fila(s) con error, no se cargó ninguna asignación.`);
    } else {
      bodyP.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_PROYECTO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Cargando registros...</td></tr>`;
      const filasPayload = filasProyectos.map(fila => ({
        login: String(fila.login ?? '').trim(),
        proyecto_id: Number(String(fila.proyecto ?? '').trim()),
      }));
      try {
        const d = await apiCall('POST', '/api/usuarios-x-proyecto/masivo', { filas: filasPayload });
        headP.innerHTML = '<tr>' + CAMPOS_MASIVA_PROYECTO.map(c => `<th>${c}</th>`).join('') + '</tr>';
        bodyP.innerHTML = '';
        filasProyectos.forEach(fila => bodyP.appendChild(filaMasiva(CAMPOS_MASIVA_PROYECTO.map(c => esc(fila[c] ?? '')))));
        mensajes.push(d.message ?? `${d.insertados} asignación(es) de proyecto creada(s) correctamente`);
        await cargarUsuarios();
      } catch (err) {
        huboError = true;
        headP.innerHTML = '<tr><th class="th-error">Error</th></tr>';
        bodyP.innerHTML = '';
        bodyP.appendChild(filaMasiva([esc(err.message)], 'fila-error'));
        mensajes.push('Proyectos: no se guardó ningún registro: ' + err.message);
      }
    }
  } else {
    marcarSinCargaMasiva(headP, bodyP, CAMPOS_MASIVA_PROYECTO.length, 'Proyectos');
  }

  showToast(mensajes.join(' '), huboError ? 'error' : 'ok');
  btn.disabled = false;
});

await refrescarSesion(session);
misAcciones = (await cargarMisAcciones())[OPCION_ID] ?? [];
actualizarToolbar();
await cargarFiltros();
cargarUsuarios();
