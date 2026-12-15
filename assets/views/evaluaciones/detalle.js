import { checkAuth, apiCall, logout, showToast, setNombreUsuario } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);
setNombreUsuario();

const params = new URLSearchParams(window.location.search);
const bloqueId = Number(params.get('bloque_id'));
if (!bloqueId) {
  window.location.href = '/views/evaluaciones/asignaciones.html';
  throw new Error('bloque_id requerido');
}

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

const ICONO_ENVIAR = '<svg width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';
const ICONO_CHECK = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';

let casos = [];
let preguntas = [];

function sanitizarContenidoCaso(html) {
  const permitidas = new Set(['DIV', 'STRONG', 'B', 'UL', 'OL', 'LI', 'BR', 'P', 'EM', 'I']);
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html ?? '');
  (function limpiar(nodo) {
    [...nodo.childNodes].forEach(hijo => {
      if (hijo.nodeType === 1) {
        if (!permitidas.has(hijo.tagName)) hijo.replaceWith(...hijo.childNodes);
        else { [...hijo.attributes].forEach(a => hijo.removeAttribute(a.name)); limpiar(hijo); }
      } else if (hijo.nodeType !== 3) hijo.remove();
    });
  })(tpl.content);
  return tpl.innerHTML;
}

document.getElementById('btn-volver').addEventListener('click', () => {
  window.location.href = '/views/evaluaciones/asignaciones.html';
});

// Valor actualmente seleccionado de una pregunta (null si ninguno). Se usa
// tanto para habilitar el boton de enviar como para armar el payload final.
function valorSeleccionado(p) {
  if (p.tipo === 'estrella') {
    const sel = document.querySelector(`.calificacion-row[data-pid="${p.id}"] .calificacion-btn.seleccionado`);
    return sel?.dataset.valor ?? null;
  }
  const sel = document.querySelector(`input[name="preg-${p.id}"]:checked`);
  return sel?.value ?? null;
}

// Barra de progreso (% de casos/preguntas con los que ya hubo interaccion,
// una vez contabilizado se mantiene aunque se borre el texto de un caso) y
// habilitacion del boton de enviar (en cambio, este SI exige que en este
// momento todo este completo: ningun caso vacio, ninguna pregunta sin
// seleccionar).
function actualizarBarra() {
  const wrap = document.getElementById('eval-progreso-wrap');
  const total = casos.length + preguntas.length;
  if (!total) { wrap.style.display = 'none'; return; }
  wrap.style.display = 'flex';

  const hechos = casos.filter(c => c.respondido_en || c._tocado).length
    + preguntas.filter(p => p.respondido_en != null || p._tocado).length;
  const pct = Math.round((hechos / total) * 100);
  document.getElementById('eval-progreso-texto').textContent = `${pct}%`;
  document.getElementById('eval-progreso-fill').style.width = `${pct}%`;

  const btn = document.getElementById('btn-enviar-bloque');
  const casosPendientes = casos.filter(c => !c.respondido_en);
  const preguntasPendientes = preguntas.filter(p => p.respondido_en == null);
  if (!casosPendientes.length && !preguntasPendientes.length) {
    btn.style.display = 'none';
    return;
  }
  btn.style.display = '';
  const todoCompleto =
    casosPendientes.every(c => (document.getElementById(`resp-caso-${c.id}`)?.value ?? '').trim().length > 0) &&
    preguntasPendientes.every(p => valorSeleccionado(p) != null);
  btn.disabled = !todoCompleto;
}

// ============================================================
// Casos: una sola oportunidad. Se guardan todos juntos al presionar el
// boton de enviar de arriba (no hay boton individual por caso).
// ============================================================
function renderCaso(c, idx) {
  const respondido = !!c.respondido_en;
  const div = document.createElement('div');
  div.className = 'caso-card';
  div.innerHTML = `
    <div class="caso-header">
      <div class="caso-titulo-wrap">
        <span class="numero-item">${idx + 1}</span>
        <h4>${esc(c.titulo)}</h4>
      </div>
      ${c.tiempo ? `<span class="caso-tiempo"><svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${c.tiempo} min</span>` : ''}
    </div>
    ${c.contexto ? `<span class="caso-subtitulo">Contexto</span><p class="caso-contexto">${esc(c.contexto)}</p>` : ''}
    <span class="caso-subtitulo">Detalle</span>
    <div class="caso-contenido">${sanitizarContenidoCaso(c.detalle)}</div>
    <div class="caso-pregunta">
      <span class="caso-subtitulo">Pregunta</span>
      <p>${esc(c.reflexion)}</p>
      ${respondido
        ? `<div class="caso-respondido"><div><span style="font-size:.85rem;color:var(--fg-muted)">${esc(c.respuesta_usuario || '')}</span></div></div>
           <div class="item-footer"><span class="item-respondido-badge">${ICONO_CHECK} Completo</span></div>`
        : `<textarea id="resp-caso-${c.id}" class="input" placeholder="Escribe tu respuesta..." rows="4" style="width:100%;resize:vertical"></textarea>`}
    </div>`;

  if (!respondido) {
    const ta = div.querySelector(`#resp-caso-${c.id}`);
    ta.addEventListener('input', () => {
      if (ta.value.length > 0) c._tocado = true;
      actualizarBarra();
    });
  }
  return div;
}

// ============================================================
// Preguntas: una sola oportunidad por pregunta. Se guardan todas juntas al
// presionar el boton de enviar de arriba (no hay boton individual por
// pregunta). Al enviar, las opciones se bloquean; se marca (en azul
// neutro) la opcion elegida, y para Verdadero/Falso y Opcion multiple se
// muestra debajo la respuesta correcta con su justificacion. Calificacion
// no tiene respuesta correcta.
// ============================================================
function renderPregunta(p, idx) {
  const div = document.createElement('div');
  div.className = 'pregunta-item';
  const respondido = p.respondido_en != null;
  const esCalificable = p.tipo !== 'estrella';

  let cuerpo = '';
  if (p.tipo === 'estrella') {
    const [min, max] = p.opciones ?? ['', ''];
    const seleccion = respondido ? Number(p.respuesta_usuario) : null;
    cuerpo = `
      <div class="calificacion-row" data-pid="${p.id}">
        <span class="calificacion-etiqueta">${esc(min)}</span>
        <div class="calificacion-botones">
          ${Array.from({ length: p.escala_max || 5 }, (_, i) => i + 1).map(n => `<button type="button" class="calificacion-btn${seleccion === n ? ' seleccionado' : ''}" data-valor="${n}" ${respondido ? 'disabled' : ''}>${n}</button>`).join('')}
        </div>
        <span class="calificacion-etiqueta calificacion-etiqueta-max">${esc(max)}</span>
      </div>`;
  } else {
    cuerpo = `<ul class="opciones-lista opciones-grid" data-pid="${p.id}">
        ${p.opciones.map((op, i) => {
          const valor = String(i + 1);
          const marcada = respondido && String(p.respuesta_usuario) === valor;
          return `<li><label class="opcion-radio ${marcada ? 'seleccionada' : ''}">
              <input type="radio" name="preg-${p.id}" value="${valor}" ${marcada ? 'checked' : ''} ${respondido ? 'disabled' : ''}>&nbsp;${esc(op)}
            </label></li>`;
        }).join('')}
      </ul>`;
  }

  let feedback = '';
  if (respondido && esCalificable) {
    const correcto = !!p.correcto;
    feedback = `<div class="feedback">
      ${correcto ? '&#10003; Correcto' : '&#10007; Incorrecto &mdash; la respuesta correcta es: <strong>' + esc(p.opciones[Number(p.respuesta_correcta) - 1] ?? '') + '</strong>'}
      ${p.detalle ? '<br><span style="margin-top:4px;display:block;opacity:.85">' + esc(p.detalle) + '</span>' : ''}
    </div>`;
  }

  const pie = respondido
    ? `<div class="item-footer"><span class="item-respondido-badge">${ICONO_CHECK} Completo</span></div>`
    : '';

  div.innerHTML = `<div class="pregunta-header"><span class="numero-item">${idx + 1}</span><p class="texto">${esc(p.pregunta)}</p></div>`;
  div.innerHTML += cuerpo + feedback + pie;

  if (!respondido) {
    if (p.tipo === 'estrella') {
      div.querySelectorAll('.calificacion-btn').forEach(b => {
        b.addEventListener('click', () => {
          div.querySelectorAll('.calificacion-btn').forEach(x => x.classList.remove('seleccionado'));
          b.classList.add('seleccionado');
          p._tocado = true;
          actualizarBarra();
        });
      });
    } else {
      div.querySelectorAll(`input[name="preg-${p.id}"]`).forEach(r => {
        r.addEventListener('change', () => {
          p._tocado = true;
          actualizarBarra();
        });
      });
    }
  }
  return div;
}

function renderListas() {
  const contenedor = document.getElementById('detalle-contenedor');
  contenedor.innerHTML = '';

  if (casos.length > 0) {
    const grupoCasos = document.createElement('div');
    grupoCasos.className = 'proyecto-seccion';
    grupoCasos.innerHTML = '<h2 class="proyecto-titulo">Casos</h2>';
    casos.forEach((c, i) => grupoCasos.appendChild(renderCaso(c, i)));
    contenedor.appendChild(grupoCasos);
  }

  if (preguntas.length > 0) {
    const grupoPreguntas = document.createElement('div');
    grupoPreguntas.className = 'proyecto-seccion';
    grupoPreguntas.innerHTML = '<h2 class="proyecto-titulo">Preguntas</h2>';
    preguntas.forEach((p, i) => grupoPreguntas.appendChild(renderPregunta(p, i)));
    contenedor.appendChild(grupoPreguntas);
  }

  if (casos.length === 0 && preguntas.length === 0) {
    contenedor.innerHTML = '<div class="card" style="text-align:center;color:var(--fg-muted);padding:40px">No existen evaluaciones asignadas.</div>';
  }

  actualizarBarra();
}

document.getElementById('btn-enviar-bloque').addEventListener('click', async e => {
  const btn = e.currentTarget;
  const casosPendientes = casos.filter(c => !c.respondido_en);
  const preguntasPendientes = preguntas.filter(p => p.respondido_en == null);
  if (!casosPendientes.length && !preguntasPendientes.length) return;

  const payloadCasos = casosPendientes.map(c => ({
    caso_id: c.id, respuesta: document.getElementById(`resp-caso-${c.id}`).value.trim(),
  }));
  const payloadPreguntas = preguntasPendientes.map(p => ({ pregunta_id: p.id, respuesta: valorSeleccionado(p) }));

  btn.disabled = true;
  try {
    const d = await apiCall('POST', '/api/bloque-respuestas', { casos: payloadCasos, preguntas: payloadPreguntas });
    const ahora = new Date().toISOString();
    casosPendientes.forEach((c, i) => {
      c.respuesta_usuario = payloadCasos[i].respuesta;
      c.respondido_en = ahora;
    });
    preguntasPendientes.forEach(p => {
      const info = d.preguntas?.[p.id] ?? {};
      p.respuesta_usuario = valorSeleccionado(p);
      p.respondido_en = ahora;
      p.correcto = info.correcto === true;
      p.respuesta_correcta = info.respuesta_correcta;
      p.detalle = info.detalle ?? '';
    });
    showToast('Las respuestas fueron guardadas', 'ok');
    renderListas();
  } catch (err) {
    showToast(err.message, 'error');
    btn.disabled = false;
  }
});

async function cargar() {
  try {
    const d = await apiCall('GET', `/api/asignaciones/${bloqueId}`);
    document.getElementById('topbar-titulo').textContent = d.bloque.titulo;
    casos = d.casos;
    preguntas = d.preguntas;
    renderListas();
  } catch (e) {
    document.getElementById('detalle-contenedor').innerHTML =
      `<div class="card" style="text-align:center;color:var(--danger);padding:40px">${esc(e.message)}</div>`;
  }
}

cargar();
