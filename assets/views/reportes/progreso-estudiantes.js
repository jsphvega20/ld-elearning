import { checkAuth, apiCall, logout, showToast, renderConteoResultados, proyectosPermitidos, activarTablaResponsiva } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

async function cargarProyectos() {
  try {
    const d = await apiCall('GET', '/api/projects');
    const sel = document.getElementById('sel-proyecto');
    proyectosPermitidos(session, (d.proyectos ?? []).filter(p => p.activo))
      .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
      .forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.nombre;
        sel.appendChild(opt);
      });
  } catch { /* el combo de proyectos queda solo con "Todos los proyectos" si falla */ }
}

let datosActuales = { estudiantes: [], respuestas_casos: [] };
let filaExpandida = null;

document.getElementById('sel-proyecto').addEventListener('change', buscar);
document.getElementById('sel-activo').addEventListener('change', buscar);

async function buscar() {
  const proyectoId = document.getElementById('sel-proyecto').value;
  const activo = document.getElementById('sel-activo').value;
  const wrap = document.getElementById('tabla-wrap');
  wrap.innerHTML = '<div style="display:flex;justify-content:center;padding:40px"><div class="spinner"></div></div>';

  try {
    let url = '/api/progreso-estudiantes';
    const params = [];
    if (proyectoId) params.push(`proyecto_id=${proyectoId}`);
    if (activo !== '') params.push(`activo=${activo}`);
    if (params.length) url += '?' + params.join('&');

    const d = await apiCall('GET', url);
    datosActuales = d;
    renderTabla(d);
  } catch (e) {
    wrap.innerHTML = `<div class="empty-state"><p>Error al cargar datos: ${esc(e.message)}</p></div>`;
  }
}

function clasePct(pct) {
  if (pct >= 75) return 'alta';
  if (pct >= 40) return 'media';
  return 'baja';
}

function renderTabla(d) {
  const estudiantes = d.estudiantes ?? [];
  const respCasos = d.respuestas_casos ?? [];
  const wrap = document.getElementById('tabla-wrap');
  filaExpandida = null;

  renderConteoResultados(document.getElementById('conteo-progreso'), estudiantes.length);

  const cards = document.getElementById('resumen-cards');
  if (estudiantes.length > 0) {
    const total = estudiantes.length;
    const promedio = Math.round(estudiantes.reduce((s, e) => s + (e.progreso ?? 0), 0) / total);
    const completos = estudiantes.filter(e => (e.progreso ?? 0) >= 100).length;
    cards.innerHTML = `
      <div class="stat-card"><div class="stat-value">${total}</div><div class="stat-label">Estudiantes</div></div>
      <div class="stat-card"><div class="stat-value">${promedio}%</div><div class="stat-label">Progreso promedio</div></div>
      <div class="stat-card"><div class="stat-value">${completos}</div><div class="stat-label">Completaron 100%</div></div>`;
  } else {
    cards.innerHTML = '';
  }

  if (!estudiantes.length) {
    wrap.innerHTML = '<div class="empty-state"><svg width="48" height="48" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg><p>No se encontraron estudiantes con los filtros actuales</p></div>';
    return;
  }

  const respByUser = {};
  (respCasos ?? []).forEach(r => {
    (respByUser[r.usuario_id] ??= []).push(r);
  });

  const tbody = document.createElement('tbody');
  estudiantes.forEach((est, idx) => {
    const pct = est.progreso ?? 0;
    const cls = clasePct(pct);

    const tr = document.createElement('tr');
    tr.dataset.idx = idx;
    tr.innerHTML = `
      <td><button class="expand-btn" data-idx="${idx}" title="Ver respuestas">
        <svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>
      </button></td>
      <td data-label="Estudiante">${esc(est.nombre)} ${esc(est.apellido ?? '')}</td>
      <td data-label="Login">${esc(est.login)}</td>
      <td data-label="Proyecto">${esc(est.proyecto_nombre ?? '-')}</td>
      <td data-label="Bloques" style="text-align:center">${est.bloques_completados ?? 0}/${est.total_bloques ?? 0}</td>
      <td data-label="Progreso" style="min-width:140px">
        <div style="display:flex;align-items:center;gap:8px">
          <div class="progress-bar-wrap" style="flex:1"><div class="progress-bar-fill ${cls}" style="width:${pct}%"></div></div>
          <span class="badge-pct ${cls}">${pct}%</span>
        </div>
      </td>
      <td data-label="Estado">${est.activo ? '<span style="color:#22c55e;font-size:.75rem">Activo</span>' : '<span style="color:#64748b;font-size:.75rem">Inactivo</span>'}</td>`;

    tbody.appendChild(tr);

    const trDet = document.createElement('tr');
    trDet.className = 'detalle-row';
    trDet.id = `det-${idx}`;
    trDet.style.display = 'none';
    trDet.innerHTML = `<td colspan="7"><div class="detalle-inner" id="det-inner-${idx}"></div></td>`;
    tbody.appendChild(trDet);

    tr.querySelector('.expand-btn').addEventListener('click', () => toggleDetalle(idx, est, respByUser[est.usuario_id] ?? []));
  });

  wrap.innerHTML = '';
  const tableWrap = document.createElement('div');
  tableWrap.className = 'table-wrap';
  const table = document.createElement('table');
  table.innerHTML = `<thead><tr>
    <th style="width:36px"></th>
    <th>Estudiante</th><th>Login</th><th>Proyecto</th><th>Bloques</th><th>Progreso</th><th>Estado</th>
  </tr></thead>`;
  table.appendChild(tbody);
  tableWrap.appendChild(table);
  wrap.appendChild(tableWrap);
  activarTablaResponsiva(tableWrap);
}

function toggleDetalle(idx, est, respuestas) {
  const trDet = document.getElementById(`det-${idx}`);
  const inner = document.getElementById(`det-inner-${idx}`);
  const btn = document.querySelector(`.expand-btn[data-idx="${idx}"] svg`);

  if (filaExpandida === idx) {
    trDet.style.display = 'none';
    btn.style.transform = '';
    filaExpandida = null;
    return;
  }

  if (filaExpandida !== null) {
    const prev = document.getElementById(`det-${filaExpandida}`);
    const prevBtn = document.querySelector(`.expand-btn[data-idx="${filaExpandida}"] svg`);
    if (prev) prev.style.display = 'none';
    if (prevBtn) prevBtn.style.transform = '';
  }

  btn.style.transform = 'rotate(180deg)';
  filaExpandida = idx;
  trDet.style.display = '';

  if (!respuestas.length) {
    inner.innerHTML = '<div class="detalle-titulo">Respuestas de casos</div><p style="font-size:.82rem;color:var(--fg-muted)">Este estudiante no ha respondido ningún caso todavía.</p>';
    return;
  }

  inner.innerHTML = `<div class="detalle-titulo">Respuestas de casos (${respuestas.length})</div>` +
    respuestas.map(r => `
      <div class="respuesta-item">
        <div class="respuesta-pregunta">${esc(r.caso_titulo)}</div>
        <div class="respuesta-texto">${esc(r.respuesta)}</div>
        <div style="font-size:.72rem;color:var(--fg-muted);margin-top:4px">${esc(r.creado_en ?? '')}</div>
      </div>`).join('');
}

document.getElementById('btn-exportar').addEventListener('click', () => {
  const est = datosActuales.estudiantes ?? [];
  const resp = datosActuales.respuestas_casos ?? [];

  if (!est.length) { showToast('No hay datos para exportar', 'error'); return; }

  // Antepone un apostrofe a cualquier valor que empiece con = + - @: evita que
  // Excel/Sheets lo interprete como una formula al abrir el CSV (CSV injection).
  const csvCelda = v => {
    let s = String(v ?? '');
    if (/^[=+\-@]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };

  let csv = 'nombre,apellido,login,proyecto,bloques_completados,total_bloques,progreso,activo\n';
  est.forEach(e => {
    csv += [e.nombre, e.apellido ?? '', e.login, e.proyecto_nombre ?? '', e.bloques_completados ?? 0, e.total_bloques ?? 0, e.progreso ?? 0, e.activo ? 'Si' : 'No']
      .map(csvCelda).join(',') + '\n';
  });

  if (resp.length) {
    csv += '\n\nnombre,login,caso_titulo,respuesta,fecha\n';
    resp.forEach(r => {
      const estudiante = est.find(e => e.usuario_id === r.usuario_id);
      csv += [estudiante?.nombre ?? '', estudiante?.login ?? '', r.caso_titulo ?? '', r.respuesta ?? '', r.creado_en ?? '']
        .map(csvCelda).join(',') + '\n';
    });
  }

  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'progreso_estudiantes.csv'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Archivo descargado', 'ok');
});

(async () => {
  await cargarProyectos();
  buscar();
})();
