import { checkAuth, apiCall, logout, showToast, showConfirm, setNombreUsuario } from '/assets/app.js';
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

let detalleActual = null;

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
  window.location.href = '/views/evaluaciones/asignaciones.html';
});

function renderCaso(c) {
  const respondido = !!c.respondido_en;
  const div = document.createElement('div');
  div.className = 'caso-card';
  div.innerHTML = `
    <div class="caso-header">
      <h4>${esc(c.titulo)}</h4>
      ${c.tiempo ? `<span class="caso-tiempo"><svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${c.tiempo} min</span>` : ''}
    </div>
    ${c.contexto ? `<p style="font-size:.85rem;color:var(--fg-muted);margin-bottom:12px">${esc(c.contexto)}</p>` : ''}
    <div class="caso-contenido">${sanitizarContenidoCaso(c.detalle)}</div>
    <div class="caso-pregunta">
      <p>${esc(c.reflexion)}</p>
      ${respondido
        ? `<div class="caso-respondido"><div><span style="font-size:.85rem;color:var(--fg-muted)">${esc(c.respuesta_usuario || '')}</span></div></div>`
        : `<textarea id="resp-caso-${c.id}" class="input" placeholder="Escribe tu respuesta..." rows="4" style="width:100%;resize:vertical"></textarea>`}
    </div>`;
  return div;
}

function renderPregunta(p, idx, resultado) {
  const div = document.createElement('div');
  div.className = 'pregunta-item';
  const r = resultado ? resultado[p.id] : null;
  const esCalificable = p.tipo !== 'estrella';
  const deshabilitado = !!resultado;

  let cuerpo = '';
  if (p.tipo === 'estrella') {
    const [min, max] = p.opciones ?? ['', ''];
    const seleccion = r ? Number(r.respuesta_dada) : null;
    cuerpo = `
      <div class="calificacion-row" data-pid="${p.id}">
        <span class="calificacion-etiqueta">${esc(min)}</span>
        <div class="calificacion-botones">
          ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="calificacion-btn${seleccion === n ? ' seleccionado' : ''}" data-valor="${n}" ${deshabilitado ? 'disabled' : ''}>${n}</button>`).join('')}
        </div>
        <span class="calificacion-etiqueta calificacion-etiqueta-max">${esc(max)}</span>
      </div>`;
  } else {
    cuerpo = `<ul class="opciones-lista opciones-grid" data-pid="${p.id}">
        ${p.opciones.map((op, i) => {
          const valor = String(i + 1);
          const marcado = r && String(r.respuesta_dada) === valor;
          const esCorrecta = esCalificable && resultado && String(p.respuesta) === valor;
          let cls = '';
          if (resultado) {
            if (marcado && r.correcto) cls = 'correcta';
            else if (marcado && !r.correcto) cls = 'incorrecta';
            else if (!marcado && esCorrecta) cls = 'correcta';
          }
          return `<li><label class="opcion-radio ${cls}">
              <input type="radio" name="preg-${p.id}" value="${valor}" ${marcado ? 'checked' : ''} ${deshabilitado ? 'disabled' : ''}>&nbsp;${esc(op)}
            </label></li>`;
        }).join('')}
      </ul>`;
  }

  let feedback = '';
  if (resultado && esCalificable) {
    const correcto = !!r?.correcto;
    feedback = `<div class="feedback ${correcto ? 'ok' : 'fail'}">
      ${correcto ? '&#10003; Correcto' : '&#10007; Incorrecto &mdash; la respuesta correcta es: <strong>' + esc(p.opciones[Number(p.respuesta) - 1] ?? '') + '</strong>'}
      ${p.detalle ? '<br><span style="margin-top:4px;display:block;opacity:.85">' + esc(p.detalle) + '</span>' : ''}
    </div>`;
  }

  div.innerHTML = `<p class="texto">${idx + 1}. ${esc(p.pregunta)}</p>`;
  div.innerHTML += cuerpo + feedback;
  return div;
}

function activarEstrellas(contenedor) {
  contenedor.querySelectorAll('.calificacion-row').forEach(row => {
    row.querySelectorAll('.calificacion-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        row.querySelectorAll('.calificacion-btn').forEach(b => b.classList.remove('seleccionado'));
        btn.classList.add('seleccionado');
      });
    });
  });
}

function render(d) {
  detalleActual = d;
  document.getElementById('topbar-titulo').textContent = d.bloque.titulo;
  const contenedor = document.getElementById('detalle-contenedor');
  contenedor.innerHTML = '';

  const yaEnviado = !!d.quiz_resultado;
  const resultadoPorPregunta = yaEnviado ? (d.quiz_resultado.respuestas || {}) : null;

  if (d.casos.length > 0) {
    const grupoCasos = document.createElement('div');
    grupoCasos.className = 'proyecto-seccion';
    grupoCasos.innerHTML = '<h2 class="proyecto-titulo">Caso</h2>';
    d.casos.forEach(c => grupoCasos.appendChild(renderCaso(c)));
    contenedor.appendChild(grupoCasos);
  }

  if (d.preguntas.length > 0) {
    const grupoPreguntas = document.createElement('div');
    grupoPreguntas.className = 'proyecto-seccion';
    grupoPreguntas.innerHTML = '<h2 class="proyecto-titulo">Pregunta</h2>';
    d.preguntas.forEach((p, i) => grupoPreguntas.appendChild(renderPregunta(p, i, resultadoPorPregunta)));
    contenedor.appendChild(grupoPreguntas);
    activarEstrellas(grupoPreguntas);
  }

  if (d.casos.length === 0 && d.preguntas.length === 0) {
    contenedor.innerHTML = '<div class="card" style="text-align:center;color:var(--fg-muted);padding:40px">Este bloque no tiene casos ni preguntas.</div>';
  }

  const btnAceptar = document.getElementById('btn-aceptar-evaluacion');
  const faltaResponder = d.casos.some(c => !c.respondido_en) || d.preguntas.length > 0;
  btnAceptar.classList.toggle('hidden', yaEnviado || !faltaResponder);
}

function recopilarRespuestas() {
  if (!detalleActual) return null;
  const casosPendientes = [];
  for (const c of detalleActual.casos) {
    if (c.respondido_en) continue;
    const ta = document.getElementById(`resp-caso-${c.id}`);
    const texto = ta?.value?.trim() ?? '';
    if (!texto) { showToast(`Falta responder el caso "${c.titulo}"`, 'warn'); return null; }
    casosPendientes.push({ caso_id: c.id, respuesta: texto });
  }

  const respuestasPreguntas = [];
  for (const p of detalleActual.preguntas) {
    let valor = null;
    if (p.tipo === 'estrella') {
      const row = document.querySelector(`.calificacion-row[data-pid="${p.id}"]`);
      const btn = row?.querySelector('.calificacion-btn.seleccionado');
      valor = btn?.dataset.valor ?? null;
    } else {
      const sel = document.querySelector(`input[name="preg-${p.id}"]:checked`);
      valor = sel?.value ?? null;
    }
    if (!valor) { showToast(`Falta responder la pregunta "${p.pregunta}"`, 'warn'); return null; }
    respuestasPreguntas.push({ pregunta_id: p.id, respuesta_dada: valor });
  }

  return { casosPendientes, respuestasPreguntas };
}

document.getElementById('btn-aceptar-evaluacion').addEventListener('click', () => {
  const datos = recopilarRespuestas();
  if (!datos) return;
  showConfirm(
    'Vas a enviar tus respuestas. Una vez enviadas, no podrás editarlas. ¿Deseas continuar?',
    async () => {
      try {
        await Promise.all(datos.casosPendientes.map(c => apiCall('POST', '/api/caso-respuesta', c).catch(e => {
          if (e.status !== 409) throw e;
        })));
        if (detalleActual.preguntas.length > 0) {
          await apiCall('POST', '/api/quiz-submit', { bloque_id: bloqueId, respuestas: datos.respuestasPreguntas }).catch(e => {
            if (e.status !== 409) throw e;
          });
        }
        showToast('Tus respuestas se guardaron correctamente', 'ok');
        const d = await apiCall('GET', `/api/asignaciones/${bloqueId}`);
        render(d);
      } catch (e) {
        showToast(e.message, 'error');
      }
    },
    'Enviar respuestas'
  );
});

async function cargar() {
  try {
    const d = await apiCall('GET', `/api/asignaciones/${bloqueId}`);
    render(d);
  } catch (e) {
    document.getElementById('detalle-contenedor').innerHTML =
      `<div class="card" style="text-align:center;color:var(--danger);padding:40px">${esc(e.message)}</div>`;
  }
}

cargar();
