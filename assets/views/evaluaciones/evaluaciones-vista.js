import { checkAuth, apiCall, logout, setNombreUsuario } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);
setNombreUsuario();

const params = new URLSearchParams(window.location.search);
const bloqueId = Number(params.get('bloque_id'));
if (!bloqueId) {
  window.location.href = '/views/evaluaciones/asignaciones-vista.html';
  throw new Error('bloque_id requerido');
}

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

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
  window.location.href = '/views/evaluaciones/asignaciones-vista.html';
});

// Vista de solo lectura para el coordinador: no hay nada que responder, por
// lo que cada caso/pregunta se muestra ya con la informacion de referencia
// (pregunta del caso sin cuadro de texto, calificacion bloqueada, y en
// verdadero/falso u opcion multiple la respuesta correcta ya marcada junto
// con su justificacion).
function renderCaso(c, idx) {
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
    </div>`;
  return div;
}

function renderPregunta(p, idx) {
  const div = document.createElement('div');
  div.className = 'pregunta-item';

  let cuerpo = '';
  if (p.tipo === 'estrella') {
    const [min, max] = p.opciones ?? ['', ''];
    cuerpo = `
      <div class="calificacion-row" data-pid="${p.id}">
        <span class="calificacion-etiqueta">${esc(min)}</span>
        <div class="calificacion-botones">
          ${Array.from({ length: p.escala_max || 5 }, (_, i) => i + 1).map(n => `<button type="button" class="calificacion-btn" data-valor="${n}" disabled>${n}</button>`).join('')}
        </div>
        <span class="calificacion-etiqueta calificacion-etiqueta-max">${esc(max)}</span>
      </div>`;
  } else {
    const correctaIdx = Number(p.respuesta);
    cuerpo = `<ul class="opciones-lista opciones-grid" data-pid="${p.id}">
        ${p.opciones.map((op, i) => {
          const valor = String(i + 1);
          const marcada = correctaIdx === i + 1;
          return `<li><label class="opcion-radio ${marcada ? 'seleccionada' : ''}">
              <input type="radio" name="preg-${p.id}" value="${valor}" ${marcada ? 'checked' : ''} disabled>&nbsp;${esc(op)}
            </label></li>`;
        }).join('')}
      </ul>
      ${p.detalle ? `<div class="feedback correcto"><span style="display:block;opacity:.85">${esc(p.detalle)}</span></div>` : ''}`;
  }

  div.innerHTML = `<div class="pregunta-header"><span class="numero-item">${idx + 1}</span><p class="texto">${esc(p.pregunta)}</p></div>`;
  div.innerHTML += cuerpo;
  return div;
}

function renderListas(casos, preguntas) {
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
}

async function cargar() {
  try {
    const d = await apiCall('GET', `/api/asignaciones-vista/${bloqueId}`);
    document.getElementById('topbar-titulo').textContent = d.bloque.titulo;
    renderListas(d.casos, d.preguntas);
  } catch (e) {
    document.getElementById('detalle-contenedor').innerHTML =
      `<div class="card" style="text-align:center;color:var(--danger);padding:40px">${esc(e.message)}</div>`;
  }
}

cargar();
