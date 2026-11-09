import { checkAuth, apiCall, logout, showToast, showConfirm, renderPaginador } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function displayRol(n) { return n === 'admin' ? 'Administrador' : (n ?? '-'); }

const POR_PAGINA = 10;
let usuarios = [];
let rolesDisponibles = [];
let proyectosDisponibles = [];
let usuarioSeleccionadoId = null;
let paginaActual = 1;

function actualizarToolbar() {
  const hay = usuarioSeleccionadoId != null;
  document.getElementById('btn-editar-usuario').classList.toggle('inactivo', !hay);
  document.getElementById('btn-eliminar-usuario').classList.toggle('inactivo', !hay);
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
  if (usuarioSeleccionadoId == null) { showToast('Selecciona un usuario en la tabla primero', 'warn'); return null; }
  return usuarios.find(u => u.id === usuarioSeleccionadoId) ?? null;
}

async function cargarFiltros() {
  try {
    const dr = await apiCall('GET', '/api/roles');
    rolesDisponibles = dr.roles ?? [];
    const selRol = document.getElementById('filtro-rol-usuario');
    rolesDisponibles.forEach(r => {
      const o = document.createElement('option');
      o.value = r.nombre;
      o.textContent = displayRol(r.nombre);
      selRol.appendChild(o);
    });
  } catch {}
  try {
    const dp = await apiCall('GET', '/api/projects');
    proyectosDisponibles = dp.proyectos ?? [];
    const selProy = document.getElementById('filtro-proyecto-usuario');
    proyectosDisponibles.forEach(p => {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.nombre;
      selProy.appendChild(o);
    });
  } catch {}
  poblarSelectRol();
  poblarSelectProyecto();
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

function poblarSelectProyecto() {
  const sel = document.getElementById('u-proyecto');
  sel.innerHTML = '<option value="">Sin proyecto</option>';
  proyectosDisponibles.filter(p => p.activo).forEach(p => {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = p.nombre;
    sel.appendChild(o);
  });
}

function actualizarEstadoProyecto(limpiar = true) {
  const rolNombre = document.getElementById('u-rol').value;
  const rol = rolesDisponibles.find(r => r.nombre === rolNombre);
  const selProy = document.getElementById('u-proyecto');
  const deshabilitar = !!rol && !rol.requiere_proyecto;
  selProy.disabled = deshabilitar;
  if (limpiar && deshabilitar) selProy.value = '';
}

function filtrarYRender() {
  const q = document.getElementById('busqueda-usuario').value.toLowerCase();
  const rolF = document.getElementById('filtro-rol-usuario').value;
  const proyF = document.getElementById('filtro-proyecto-usuario').value;
  const activoF = document.getElementById('filtro-activo-usuario').value;

  const lista = usuarios.filter(u => {
    const nombreCompleto = ((u.nombre ?? '') + ' ' + (u.apellido ?? '')).toLowerCase();
    if (q && !nombreCompleto.includes(q)) return false;
    if (rolF && u.rol !== rolF) return false;
    if (proyF && String(u.proyecto_id) !== proyF) return false;
    if (activoF !== '' && String(u.activo ? 1 : 0) !== activoF) return false;
    return true;
  });

  if (usuarioSeleccionadoId != null && !lista.some(u => u.id === usuarioSeleccionadoId)) usuarioSeleccionadoId = null;

  const totalPaginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
  if (paginaActual > totalPaginas) paginaActual = totalPaginas;
  const paginaLista = lista.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  document.getElementById('tabla-usuarios').innerHTML = paginaLista.map(u => `
    <tr class="fila-seleccionable${u.id === usuarioSeleccionadoId ? ' fila-seleccionada' : ''}" data-id="${u.id}" onclick="seleccionarFilaUsuario(${u.id})">
      <td style="color:var(--fg-muted);font-size:.85rem">${u.id}</td>
      <td><strong>${esc((u.nombre ?? '') + (u.apellido ? ' ' + u.apellido : ''))}</strong></td>
      <td><span style="font-size:.8rem;color:var(--fg-muted)">${esc(u.login ?? '-')}</span></td>
      <td>${esc(u.correo ?? '-')}</td>
      <td>${esc(displayRol(u.rol))}</td>
      <td>${esc(u.proyecto_nombre || '-')}</td>
      <td>${u.activo ? 'Activo' : 'Inactivo'}</td>
    </tr>`).join('');

  renderPaginador(document.getElementById('paginador-usuarios'), lista.length, paginaActual, POR_PAGINA, p => { paginaActual = p; filtrarYRender(); });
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
document.getElementById('u-rol').addEventListener('change', () => actualizarEstadoProyecto(true));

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
  document.getElementById('usu-id').value = '';
  document.getElementById('form-usuario').reset();
  document.getElementById('u-activo').checked = true;
  document.getElementById('u-activo-texto').textContent = 'Activo';
  poblarSelectRol();
  poblarSelectProyecto();
  actualizarEstadoProyecto(false);
  abrirModal(false);
});

document.getElementById('btn-cerrar-usuario').addEventListener('click', () => {
  document.getElementById('modal-usuario').classList.add('hidden');
});

document.getElementById('btn-editar-usuario').addEventListener('click', () => {
  const u = exigirSeleccion();
  if (u) editarUsuario(u.id);
});

document.getElementById('btn-eliminar-usuario').addEventListener('click', () => {
  const u = exigirSeleccion();
  if (u) eliminarUsuario(u.id, (u.nombre ?? '') + (u.apellido ? ' ' + u.apellido : ''));
});

async function validarDuplicados(correo, login, idActual) {
  let ok = true;
  const correoEl = document.getElementById('u-correo-error');
  const loginEl = document.getElementById('u-login-error');
  correoEl.classList.add('hidden');
  loginEl.classList.add('hidden');
  usuarios.forEach(u => {
    if (idActual && u.id === Number(idActual)) return;
    if (u.correo && correo && u.correo.toLowerCase() === correo.toLowerCase()) {
      correoEl.textContent = 'Ya existe un usuario con este correo.';
      correoEl.classList.remove('hidden');
      ok = false;
    }
    if (u.login && login && u.login.toLowerCase() === login.toLowerCase()) {
      loginEl.textContent = 'Ya existe un usuario con este login.';
      loginEl.classList.remove('hidden');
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
    apellido: document.getElementById('u-apellido').value.trim(),
    correo,
    login,
    rol: document.getElementById('u-rol').value || null,
    proyecto_id: document.getElementById('u-proyecto').value ? Number(document.getElementById('u-proyecto').value) : null,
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
  poblarSelectProyecto();
  document.getElementById('usu-id').value = u.id;
  document.getElementById('u-nombre').value = u.nombre ?? '';
  document.getElementById('u-apellido').value = u.apellido ?? '';
  document.getElementById('u-correo').value = u.correo ?? '';
  document.getElementById('u-login').value = u.login ?? '';
  document.getElementById('u-rol').value = u.rol ?? '';
  actualizarEstadoProyecto(false);
  document.getElementById('u-proyecto').value = u.proyecto_id ?? '';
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

let archivoMasivaData = null;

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

document.getElementById('btn-carga-masiva-usuario').addEventListener('click', async () => {
  archivoMasivaData = null;
  document.getElementById('nombre-archivo-masiva').textContent = 'Ninguno seleccionado';
  document.getElementById('btn-validar-cargar-usuarios').disabled = true;
  document.getElementById('panel-resultado-masiva').innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Sube un archivo para ver el resultado de la validación.</p>';
  document.getElementById('modal-carga-masiva-usuario').classList.remove('hidden');
  if (!rolesDisponibles.length || !proyectosDisponibles.length) await cargarFiltros();
});

document.getElementById('btn-cerrar-carga-masiva').addEventListener('click', () => {
  document.getElementById('modal-carga-masiva-usuario').classList.add('hidden');
});

document.getElementById('btn-descargar-plantilla-usuario').addEventListener('click', async () => {
  try {
    await cargarXLSX();
    const wb = XLSX.utils.book_new();
    const encabezados = ['nombre', 'apellido', 'correo', 'login', 'rol_id', 'proyecto_id', 'activo'];
    const ws = XLSX.utils.aoa_to_sheet([encabezados]);
    ws['!cols'] = [16, 16, 28, 18, 10, 12, 8].map(w => ({ wch: w }));
    XLSX.utils.book_append_sheet(wb, ws, 'Usuarios');
    XLSX.writeFile(wb, 'plantilla_usuarios.xlsx');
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

async function procesarArchivoMasivo(archivo) {
  if (!archivo) return;
  try {
    await cargarXLSX();
    const buffer = await archivo.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const filas = XLSX.utils.sheet_to_json(ws, { defval: '' });
    archivoMasivaData = filas;
    document.getElementById('nombre-archivo-masiva').textContent = `${archivo.name} - ${filas.length} fila(s)`;
    document.getElementById('btn-validar-cargar-usuarios').disabled = filas.length === 0;
    document.getElementById('panel-resultado-masiva').innerHTML = `<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">${filas.length} fila(s) listas para validar.</p>`;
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
    if (!String(fila.nombre ?? '').trim()) errs.push('nombre requerido');
    if (!String(fila.apellido ?? '').trim()) errs.push('apellido requerido');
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
    } else if (loginsVistos.has(login)) {
      errs.push('login duplicado en el archivo');
    } else if (usuarios.some(u => (u.login ?? '').toLowerCase() === login)) {
      errs.push('login ya registrado en el sistema');
    }
    if (login) loginsVistos.add(login);
    const rolIdStr = String(fila.rol_id ?? '').trim();
    let rolObj = null;
    if (rolIdStr !== '') {
      const rolId = Number(rolIdStr);
      if (!Number.isInteger(rolId) || rolId <= 0) {
        errs.push(`rol_id "${rolIdStr}" debe ser un número entero positivo`);
      } else {
        rolObj = rolesDisponibles.find(r => Number(r.id) === rolId);
        if (!rolObj) errs.push(`rol_id ${rolId} no existe`);
        else if (!rolObj.activo) errs.push(`rol_id ${rolId} no está activo`);
      }
    }
    const proyIdStr = String(fila.proyecto_id ?? '').trim();
    if (rolObj && rolObj.requiere_proyecto) {
      if (proyIdStr === '') {
        errs.push(`el rol "${rolObj.nombre}" requiere un proyecto_id`);
      } else {
        const proyId = Number(proyIdStr);
        const proy = proyectosDisponibles.find(p => Number(p.id) === proyId);
        if (!proy) errs.push(`proyecto_id ${proyId} no existe`);
        else if (!proy.activo) errs.push(`proyecto_id ${proyId} no está activo`);
      }
    } else if (proyIdStr !== '') {
      const proyId = Number(proyIdStr);
      const proy = proyectosDisponibles.find(p => Number(p.id) === proyId);
      if (!proy) errs.push(`proyecto_id ${proyId} no existe`);
      else if (!proy.activo) errs.push(`proyecto_id ${proyId} no está activo`);
    }
    const activoStr = String(fila.activo ?? '').trim().toLowerCase();
    if (activoStr && !['0', '1'].includes(activoStr)) errs.push('activo debe ser 0 o 1');
    if (errs.length) errores.push({ fila: n, errores: errs });
  });
  return errores;
}

document.getElementById('btn-validar-cargar-usuarios').addEventListener('click', async () => {
  if (!archivoMasivaData?.length) return;
  const panel = document.getElementById('panel-resultado-masiva');
  const btn = document.getElementById('btn-validar-cargar-usuarios');
  btn.disabled = true;
  panel.innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Validando...</p>';
  const errores = validarFilasMasiva(archivoMasivaData);
  if (errores.length) {
    panel.innerHTML = `
      <div style="margin-bottom:10px;display:flex;align-items:center;gap:8px">
        <svg width="16" height="16" fill="none" stroke="var(--danger)" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
        <strong style="font-size:.875rem;color:var(--danger)">${errores.length} fila(s) con error. No se cargó ningún registro.</strong>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px">
        ${errores.map(e => `
          <div style="border-left:3px solid var(--danger);padding:6px 10px;border-radius:0 6px 6px 0;background:rgba(var(--danger-rgb,220,53,69),.07)">
            <div style="font-size:.78rem;font-weight:600;color:var(--danger);margin-bottom:2px">Fila ${e.fila}</div>
            <div style="font-size:.8rem;color:var(--fg)">- ${e.errores.join('<br>- ')}</div>
          </div>`).join('')}
      </div>`;
    btn.disabled = false;
    return;
  }
  panel.innerHTML = '<p style="color:var(--fg-muted);font-size:.875rem;text-align:center;margin:auto">Cargando registros...</p>';
  let insertados = 0;
  const erroresInsert = [];
  for (const [idx, fila] of archivoMasivaData.entries()) {
    try {
      const rolIdStr = String(fila.rol_id ?? '').trim();
      const proyIdStr = String(fila.proyecto_id ?? '').trim();
      const activoStr = String(fila.activo ?? '1').trim();
      await apiCall('POST', '/api/users', {
        nombre: String(fila.nombre ?? '').trim(),
        apellido: String(fila.apellido ?? '').trim(),
        correo: String(fila.correo ?? '').trim(),
        login: String(fila.login ?? '').trim(),
        rol_id: rolIdStr !== '' ? Number(rolIdStr) : null,
        proyecto_id: proyIdStr !== '' ? Number(proyIdStr) : null,
        activo: activoStr === '0' ? false : true,
      });
      insertados++;
    } catch (err) {
      erroresInsert.push({ fila: idx + 2, msg: err.message });
    }
  }
  if (erroresInsert.length) {
    panel.innerHTML = `
      <div style="color:var(--danger);font-size:.875rem;margin-bottom:10px"><strong>${erroresInsert.length} error(es) al guardar.</strong> ${insertados} usuario(s) creados antes del primer fallo.</div>
      ${erroresInsert.map(e => `<div style="font-size:.8rem;color:var(--danger)">Fila ${e.fila}: ${esc(e.msg)}</div>`).join('')}`;
    btn.disabled = false;
  } else {
    panel.innerHTML = `
      <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:10px">
        <svg width="40" height="40" fill="none" stroke="var(--success,#28a745)" stroke-width="1.5" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="9 12 11 14 15 10"/></svg>
        <p style="font-size:.95rem;font-weight:600;color:var(--success,#28a745);margin:0">${insertados} usuario(s) creados correctamente</p>
      </div>`;
    showToast(`${insertados} usuario(s) creado(s) correctamente`, 'ok');
    cargarUsuarios();
    btn.disabled = false;
  }
});

await cargarFiltros();
cargarUsuarios();
