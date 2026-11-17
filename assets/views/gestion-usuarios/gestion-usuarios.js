import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador, paginarPorAltura, cargarMisAcciones, proyectosPermitidos } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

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
    proyectosPermitidos(session, proyectosDisponibles.filter(p => p.activo)).forEach(p => {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.nombre;
      selProy.appendChild(o);
    });
  } catch {}
  poblarSelectRol();
}

function poblarSelectRol() {
  const sel = document.getElementById('u-rol');
  sel.innerHTML = '<option value="">Sin rol</option>';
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
      <td>${esc((u.proyectos ?? []).map(p => p.nombre).join(', ') || '-')}</td>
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
  if (u) editarUsuario(u.id);
});

document.getElementById('btn-eliminar-usuario').addEventListener('click', () => {
  if (!tienePermiso(ACCION.ELIMINAR)) { avisarSinPermiso(); return; }
  const u = exigirSeleccion();
  if (u) eliminarUsuario(u.id, nombreCompleto(u));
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
  abrirAsignarProyectos(u.id, nombreCompleto(u));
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

  const payload = {
    nombre: document.getElementById('u-nombre').value.trim(),
    apellido1: document.getElementById('u-apellido1').value.trim(),
    apellido2: document.getElementById('u-apellido2').value.trim(),
    correo,
    login,
    rol: document.getElementById('u-rol').value || null,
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
let currentProy = new Set();

async function abrirAsignarProyectos(usuarioId, nombre) {
  usuarioProyectosActivo = usuarioId;
  originalProy = new Set();
  currentProy = new Set();
  document.getElementById('modal-asignar-proyectos-titulo').textContent = `Asignar proyectos: ${nombre}`;
  document.getElementById('lista-asignar-proyectos').innerHTML = '<div style="text-align:center;padding:24px;color:var(--fg-muted);font-size:.875rem">Cargando...</div>';
  document.getElementById('modal-asignar-proyectos').classList.remove('hidden');

  try {
    const [dProy, dAsig] = await Promise.all([
      apiCall('GET', '/api/projects'),
      apiCall('GET', `/api/usuarios-x-proyecto?usuario_id=${usuarioId}`),
    ]);
    const todosProy = (dProy.proyectos ?? []).filter(p => p.activo).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    const asignados = new Set((dAsig.asignaciones ?? []).map(a => a.proyecto_id));
    originalProy = new Set(asignados);
    currentProy = new Set(asignados);

    const lista = document.getElementById('lista-asignar-proyectos');
    lista.innerHTML = '';
    if (!todosProy.length) {
      lista.innerHTML = '<div style="text-align:center;padding:24px;color:var(--fg-muted);font-size:.875rem">No hay proyectos activos.</div>';
      return;
    }
    todosProy.forEach(p => {
      const lbl = document.createElement('label');
      lbl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 10px;border-radius:6px;cursor:pointer';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.style.cssText = 'width:16px;height:16px;flex-shrink:0';
      cb.checked = asignados.has(p.id);
      cb.addEventListener('change', () => {
        if (cb.checked) currentProy.add(p.id);
        else currentProy.delete(p.id);
      });
      const span = document.createElement('span');
      span.style.fontSize = '.875rem';
      span.textContent = p.nombre;
      lbl.appendChild(cb);
      lbl.appendChild(span);
      lista.appendChild(lbl);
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
  if (!usuarioProyectosActivo) return;
  const btn = document.getElementById('btn-guardar-asignar-proyectos');
  btn.disabled = true;
  try {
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

let archivoMasivaData = null;

const CAMPOS_MASIVA_USUARIO = ['nombre', 'apellido1', 'apellido2', 'correo', 'login', 'rol', 'activo'];
const NOTAS_MASIVA_USUARIO = ['Nombre del usuario', 'Apellido 1 del usuario', 'Apellido 2 del usuario', 'Correo único, sin espacios', 'Login único, sin espacios', 'ID del rol', '1 = Activo, 0 = Inactivo'];
const TAMANO_MASIVA_USUARIO = ['Máx. 50 caracteres', 'Máx. 50 caracteres', 'Máx. 50 caracteres', '-', 'Máx. 20 caracteres', '-', '-'];
const OBLIGATORIO_MASIVA_USUARIO = [true, true, true, true, true, false, true];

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

function estadoInicialMasivaUsuario() {
  const head = document.getElementById('masiva-usuarios-head');
  const body = document.getElementById('masiva-usuarios-body');
  head.innerHTML = '<tr>' + CAMPOS_MASIVA_USUARIO.map(c => `<th>${c}</th>`).join('') + '</tr>';
  body.innerHTML = '';
  body.appendChild(filaMasiva(NOTAS_MASIVA_USUARIO, 'fila-notas'));
  body.appendChild(filaMasiva(TAMANO_MASIVA_USUARIO, 'fila-tamano'));
  body.appendChild(filaMasiva(OBLIGATORIO_MASIVA_USUARIO.map(o => o
    ? '<span class="badge badge-obligatorio">Obligatorio</span>'
    : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
  archivoMasivaData = null;
  document.getElementById('nombre-archivo-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('btn-validar-cargar-usuarios').disabled = true;
  document.getElementById('archivo-usuarios-masivo').value = '';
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
    const ws = XLSX.utils.aoa_to_sheet([CAMPOS_MASIVA_USUARIO]);
    XLSX.utils.book_append_sheet(wb, ws, 'Usuarios');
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
    const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: '' });
    archivoMasivaData = filas;
    document.getElementById('nombre-archivo-masiva').textContent = `${archivo.name} - ${filas.length} fila(s)`;
    document.getElementById('btn-validar-cargar-usuarios').disabled = filas.length === 0;
    const head = document.getElementById('masiva-usuarios-head');
    const body = document.getElementById('masiva-usuarios-body');
    head.innerHTML = '<tr>' + CAMPOS_MASIVA_USUARIO.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    body.appendChild(filaMasiva(NOTAS_MASIVA_USUARIO, 'fila-notas'));
    body.appendChild(filaMasiva(TAMANO_MASIVA_USUARIO, 'fila-tamano'));
    body.appendChild(filaMasiva(OBLIGATORIO_MASIVA_USUARIO.map(o => o
      ? '<span class="badge badge-obligatorio">Obligatorio</span>'
      : '<span class="badge badge-opcional">Opcional</span>'), 'fila-obligatorio'));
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
    if (rolIdStr !== '') {
      const rolId = Number(rolIdStr);
      if (!Number.isInteger(rolId) || rolId <= 0) {
        errs.push(`rol "${rolIdStr}" debe ser un número entero positivo`);
      } else {
        const rolObj = rolesDisponibles.find(r => Number(r.id) === rolId);
        if (!rolObj) errs.push(`rol ${rolId} no existe`);
        else if (!rolObj.activo) errs.push(`rol ${rolId} no está activo`);
      }
    }
    const activoStr = String(fila.activo ?? '').trim().toLowerCase();
    if (activoStr && !['0', '1'].includes(activoStr)) errs.push('activo debe ser 0 o 1');
    if (errs.length) errores.push({ fila: n, errores: errs });
  });
  return errores;
}

document.getElementById('btn-validar-cargar-usuarios').addEventListener('click', async () => {
  if (!archivoMasivaData?.length) return;
  const head = document.getElementById('masiva-usuarios-head');
  const body = document.getElementById('masiva-usuarios-body');
  const btn = document.getElementById('btn-validar-cargar-usuarios');
  btn.disabled = true;
  body.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_USUARIO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Validando...</td></tr>`;

  const errores = validarFilasMasiva(archivoMasivaData);
  if (errores.length) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    errores.forEach(e => body.appendChild(filaMasiva([`Fila ${e.fila}: ${e.errores.map(esc).join(', ')}`], 'fila-error')));
    showToast(`${errores.length} fila(s) con error. No se cargó ningún registro.`, 'error');
    btn.disabled = false;
    return;
  }

  body.innerHTML = `<tr><td colspan="${CAMPOS_MASIVA_USUARIO.length}" style="color:var(--fg-muted);font-style:italic;text-align:center">Cargando registros...</td></tr>`;
  const filasPayload = archivoMasivaData.map(fila => {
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

  // Todo o nada: una sola transacción en el backend; si una fila falla, no se guarda ninguna.
  try {
    const d = await apiCall('POST', '/api/users/masivo', { filas: filasPayload });
    head.innerHTML = '<tr>' + CAMPOS_MASIVA_USUARIO.map(c => `<th>${c}</th>`).join('') + '</tr>';
    body.innerHTML = '';
    archivoMasivaData.forEach(fila => body.appendChild(filaMasiva(CAMPOS_MASIVA_USUARIO.map(c => esc(fila[c] ?? '')))));
    showToast(d.message ?? `${d.insertados} usuario(s) creado(s) correctamente`, 'ok');
    cargarUsuarios();
  } catch (err) {
    head.innerHTML = '<tr><th class="th-error">Error</th></tr>';
    body.innerHTML = '';
    body.appendChild(filaMasiva([esc(err.message)], 'fila-error'));
    showToast('No se guardó ningún registro: ' + err.message, 'error');
  }
  btn.disabled = false;
});

misAcciones = (await cargarMisAcciones())[OPCION_ID] ?? [];
actualizarToolbar();
await cargarFiltros();
cargarUsuarios();
