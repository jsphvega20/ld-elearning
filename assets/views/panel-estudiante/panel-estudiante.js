import { checkAuth, apiCall, logout, showToast, setNombreUsuario } from '/assets/app.js';
const session = checkAuth();
if (!session) throw new Error('auth');
setNombreUsuario('#nombre-usuario');
document.getElementById('btn-logout').addEventListener('click', logout);

document.querySelectorAll('.nav-item').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-item').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    const sec = btn.dataset.section;
    document.querySelectorAll('.section').forEach(s => s.classList.remove('active'));
    document.getElementById(`section-${sec}`).classList.add('active');
    document.getElementById('topbar-titulo').textContent = btn.textContent.trim();
    if (sec === 'progreso') cargarProgreso();
  });
});

let progresoData = {};

async function cargarAprendizaje() {
  try {
    const [bloques, preguntas, progreso] = await Promise.all([
      apiCall('GET', '/api/blocks'),
      apiCall('GET', '/api/questions'),
      apiCall('GET', '/api/progress'),
    ]);

    // Construir mapa de progreso
    progreso.progreso.forEach(p => { progresoData[p.pregunta_id] = p; });

    const total = progreso.resumen.total;
    const correctas = progreso.resumen.correctas;
    const pct = progreso.resumen.porcentaje;
    document.getElementById('resumen-pct').textContent = `${correctas}/${total} (${pct}%)`;
    document.getElementById('fill-general').style.width = pct + '%';

    const container = document.getElementById('bloques-container');
    if (!bloques.bloques.filter(b => b.activo).length) {
      container.innerHTML = '<p style="color:var(--fg-muted);text-align:center;padding:40px">No hay contenido disponible por el momento.</p>';
      return;
    }

    container.innerHTML = bloques.bloques.filter(b => b.activo).map(b => {
      const preg = preguntas.preguntas.filter(p => p.bloque_id === b.id && p.activo);
      const bCorrect = preg.filter(p => progresoData[p.id]?.correcto).length;
      const bPct = preg.length > 0 ? Math.round((bCorrect / preg.length) * 100) : 0;
      return `
        <div class="card bloque-card">
          <div class="bloque-header">
            <h3>${esc(b.titulo)}</h3>
            <span style="font-size:.8rem;color:var(--fg-muted)">${bCorrect}/${preg.length} correctas</span>
          </div>
          <div class="progress-bar" style="margin-bottom:16px"><div class="progress-fill" style="width:${bPct}%"></div></div>
          ${b.descripcion ? `<p style="font-size:.875rem;color:var(--fg-muted);margin-bottom:14px">${esc(b.descripcion)}</p>` : ''}
          ${preg.map(p => renderPregunta(p)).join('')}
        </div>`;
    }).join('');

    // Agregar listeners
    document.querySelectorAll('.opcion[data-pregunta]').forEach(el => {
      el.addEventListener('click', () => responder(el));
    });

  } catch (e) { showToast(e.message, 'error'); }
}

function renderPregunta(p) {
  const prev = progresoData[p.id];
  const ya = prev?.correcto;
  const respPrev = prev?.respuesta;
  const opciones = Array.isArray(p.opciones) ? p.opciones : [];
  const items = opciones.map((op, i) => {
    let cls = 'opcion';
    const valor = String(i + 1);
    if (ya !== undefined) {
      cls += ' ya-respondida';
      if (valor === respPrev && !ya) cls += ' incorrecta';
      if (valor === respPrev && ya) cls += ' correcta';
    }
    return `<div class="${cls}" data-pregunta="${p.id}" data-respuesta="${valor}">${esc(op)}</div>`;
  }).join('');
  const feedback = ya !== undefined ? `<div class="feedback ${ya ? 'ok' : 'fail'}">${ya ? 'Correcto' : 'Incorrecto, sigue intentando'}</div>` : '';
  return `<div class="pregunta" id="p-${p.id}">
    <p>${esc(p.pregunta)}</p>
    <div class="opciones">${items}</div>
    ${feedback}
  </div>`;
}

async function responder(el) {
  if (el.classList.contains('ya-respondida')) return;
  const preguntaId = Number(el.dataset.pregunta);
  const respuesta = el.dataset.respuesta;
  try {
    const d = await apiCall('POST', '/api/progress', { pregunta_id: preguntaId, respuesta });
    progresoData[preguntaId] = { correcto: d.correcto, respuesta };
    // Actualizar UI de la pregunta
    const container = document.getElementById(`p-${preguntaId}`);
    container.querySelectorAll('.opcion').forEach(o => {
      o.classList.add('ya-respondida');
      if (o.dataset.respuesta === respuesta) {
        o.classList.add(d.correcto ? 'correcta' : 'incorrecta');
      }
    });
    const fb = container.querySelector('.feedback');
    if (fb) { fb.textContent = d.correcto ? 'Correcto' : 'Incorrecto, sigue intentando'; fb.className = `feedback ${d.correcto ? 'ok' : 'fail'}`; }
    else { const div = document.createElement('div'); div.className = `feedback ${d.correcto ? 'ok' : 'fail'}`; div.textContent = d.correcto ? 'Correcto' : 'Incorrecto, sigue intentando'; container.appendChild(div); }
    // Actualizar barra general
    const p = await apiCall('GET', '/api/progress');
    const pct = p.resumen.porcentaje;
    document.getElementById('resumen-pct').textContent = `${p.resumen.correctas}/${p.resumen.total} (${pct}%)`;
    document.getElementById('fill-general').style.width = pct + '%';
  } catch (e) { showToast(e.message, 'error'); }
}

async function cargarProgreso() {
  try {
    const d = await apiCall('GET', '/api/progress');
    document.getElementById('stat-correctas').textContent = d.resumen.correctas;
    document.getElementById('stat-total').textContent = d.resumen.total;
    document.getElementById('stat-pct').textContent = d.resumen.porcentaje + '%';

    // Agrupar por bloque
    const porBloque = {};
    d.progreso.forEach(p => {
      if (!porBloque[p.bloque_id]) porBloque[p.bloque_id] = { titulo: p.bloque_titulo, items: [] };
      porBloque[p.bloque_id].items.push(p);
    });

    const div = document.getElementById('detalle-bloques');
    div.innerHTML = Object.values(porBloque).map(b => {
      const ok = b.items.filter(i => i.correcto).length;
      const tot = b.items.length;
      const pct = tot > 0 ? Math.round((ok / tot) * 100) : 0;
      return `<div style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;margin-bottom:6px">
          <span style="font-weight:500">${esc(b.titulo)}</span>
          <span style="font-size:.8rem;color:var(--fg-muted)">${ok}/${tot}</span>
        </div>
        <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>`;
    }).join('') || '<p style="color:var(--fg-muted)">Aún no has respondido ninguna pregunta.</p>';
  } catch (e) { showToast(e.message, 'error'); }
}

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

cargarAprendizaje();
