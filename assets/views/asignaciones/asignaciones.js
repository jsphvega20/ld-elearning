import { checkAuth, apiCall, logout, showToast } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);

let bloqueActual = null;
let detalleActual = null;
let respuestasCasoPendiente = {};
let respuestaQuizPendiente = null;

function esc(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

function sanitizarContenidoCaso(html) {
  const permitidas = new Set(['DIV', 'STRONG', 'B', 'UL', 'OL', 'LI', 'BR']);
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

async function cargarBloques() {
  const grid = document.getElementById('bloques-grid');
  try {
    const d = await apiCall('GET', '/api/asignaciones');
    const bloques = d.bloques ?? [];
    if (!bloques.length) {
      grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;color:var(--fg-muted);padding:40px">No tienes bloques asignados.</div>';
      return;
    }
    grid.innerHTML = '';
    bloques.forEach(b => {
      const totalEvals = (b.total_casos || 0) + (b.quiz_intentado ? 1 : 0);
      const completados = (b.casos_completados || 0) + (b.quiz_intentado ? 1 : 0);
      const totalPosible = (b.total_casos || 0) + (b.total_preguntas > 0 ? 1 : 0);
      const pct = totalPosible > 0 ? Math.round(completados / totalPosible * 100) : 0;

      const card = document.createElement('div');
      card.className = 'bloque-card';
      card.innerHTML = `
        <h3>${esc(b.titulo)}</h3>
        <p>${esc(b.descripcion || '')}</p>
        <div class="progreso-bar"><div class="progreso-fill" style="width:${pct}%"></div></div>
        <div class="bloque-stats">
          <span>
            <svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>
            ${b.casos_completados}/${b.total_casos} casos
          </span>
          <span>
            <svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
            Quiz ${b.quiz_intentado ? (Math.round((b.quiz_nota ?? 0) * 100) + '%') : 'pendiente'}
          </span>
          <span style="margin-left:auto;font-weight:600;color:var(--primary)">${pct}%</span>
        </div>`;
      card.addEventListener('click', () => abrirBloque(b));
      grid.appendChild(card);
    });
  } catch (e) {
    grid.innerHTML = `<div style="grid-column:1/-1;text-align:center;color:var(--danger);padding:40px">${esc(e.message)}</div>`;
  }
}

async function abrirBloque(bloque) {
  bloqueActual = bloque;
  document.getElementById('vista-lista').classList.add('oculta');
  document.getElementById('vista-detalle').classList.add('activa');
  document.getElementById('btn-volver').style.display = 'flex';
  document.getElementById('topbar-titulo').textContent = bloque.titulo;

  document.getElementById('lista-casos').innerHTML = '<div style="text-align:center;padding:30px"><div style="width:20px;height:20px;border:2px solid var(--border);border-top-color:var(--primary);border-radius:50%;animation:spin .7s linear infinite;display:inline-block"></div></div>';
  document.getElementById('seccion-quiz').innerHTML = '';

  try {
    const d = await apiCall('GET', `/api/asignaciones/${bloque.id}`);
    detalleActual = d;
    renderCasos(d.casos);
    renderQuiz(d.preguntas, d.quiz_resultado);
  } catch (e) {
    showToast(e.message, 'error');
  }
}

function renderCasos(casos) {
  const contenedor = document.getElementById('lista-casos');
  if (!casos.length) {
    contenedor.innerHTML = '<p style="color:var(--fg-muted)">Este bloque no tiene casos.</p>';
    return;
  }
  contenedor.innerHTML = '';
  casos.forEach(c => {
    const div = document.createElement('div');
    div.className = 'caso-card';
    div.id = `caso-${c.id}`;
    const respondido = !!c.respondido_en;
    div.innerHTML = `
      <h4>${esc(c.titulo)}</h4>
      <div class="caso-meta">
        ${c.tiempo ? `<span><svg width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg> ${c.tiempo} min</span>` : ''}
        ${respondido ? '<span style="color:#22c55e">&#10003; Respondido</span>' : ''}
      </div>
      ${c.descripcion ? `<p style="font-size:.85rem;color:var(--fg-muted);margin-bottom:12px">${esc(c.descripcion)}</p>` : ''}
      <div class="caso-contenido">${sanitizarContenidoCaso(c.detalle)}</div>
      ${c.reflexion ? renderPreguntaCaso(c, respondido) : ''}`;
    contenedor.appendChild(div);

    if (c.reflexion && !respondido) {
      const btn = div.querySelector('.btn-responder-caso');
      if (btn) {
        btn.addEventListener('click', () => {
          const ta = div.querySelector(`#resp-${c.id}`);
          const texto = ta?.value?.trim();
          if (!texto) { showToast('Escribe tu respuesta antes de continuar', 'error'); return; }
          respuestasCasoPendiente = { caso_id: c.id, respuesta: texto };
          document.getElementById('modal-confirmar-caso').classList.remove('hidden');
        });
      }
    }
  });
}

function renderPreguntaCaso(c, respondido) {
  if (respondido) {
    return `<div class="caso-respondido">
      <svg width="16" height="16" fill="none" stroke="#22c55e" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>
      <div><strong>Tu respuesta:</strong><br><span style="font-size:.85rem;color:var(--fg-muted)">${esc(c.respuesta_usuario || '')}</span></div>
    </div>`;
  }
  return `<div class="caso-pregunta">
    <p>${esc(c.reflexion)}</p>
    <textarea id="resp-${c.id}" class="input" placeholder="Escribe tu respuesta..." rows="4" style="width:100%;resize:vertical"></textarea>
    <button class="btn btn-primary btn-responder-caso" style="margin-top:10px" data-caso="${c.id}">Guardar respuesta</button>
  </div>`;
}

function renderQuiz(preguntas, resultado) {
  const contenedor = document.getElementById('seccion-quiz');
  if (!preguntas.length) {
    contenedor.innerHTML = '<p style="color:var(--fg-muted)">Este bloque no tiene preguntas de quiz.</p>';
    return;
  }

  if (resultado) {
    renderResultadoQuiz(preguntas, resultado, contenedor);
    return;
  }

  contenedor.innerHTML = `
    <div class="quiz-container" id="preguntas-quiz"></div>
    <button class="btn btn-primary btn-quiz" id="btn-enviar-quiz">Enviar quiz</button>`;

  const preguntasDiv = document.getElementById('preguntas-quiz');
  preguntas.forEach((p, idx) => {
    const div = document.createElement('div');
    div.className = 'pregunta-item';
    div.innerHTML = `<p class="texto">${idx+1}. ${esc(p.pregunta)}</p>
      <ul class="opciones-lista" data-pid="${p.id}">
        ${p.opciones.map((op, i) => `
          <li>
            <label class="opcion-radio">
              <input type="radio" name="preg-${p.id}" value="${i + 1}">&nbsp;${esc(op)}
            </label>
          </li>`).join('')}
      </ul>`;
    preguntasDiv.appendChild(div);
  });

  document.getElementById('btn-enviar-quiz').addEventListener('click', () => {
    const respuestas = preguntas.map(p => {
      const sel = document.querySelector(`input[name="preg-${p.id}"]:checked`);
      return { pregunta_id: p.id, respuesta_dada: sel ? sel.value : null };
    });
    const sinResponder = respuestas.filter(r => r.respuesta_dada === null).length;
    if (sinResponder > 0) {
      showToast(`Faltan ${sinResponder} pregunta(s) por responder`, 'error');
      return;
    }
    respuestaQuizPendiente = { bloque_id: bloqueActual.id, respuestas };
    document.getElementById('modal-confirmar-quiz').classList.remove('hidden');
  });
}

function renderResultadoQuiz(preguntas, resultado, contenedor) {
  const porPregunta = resultado.respuestas || {};
  const nota = Math.round((resultado.nota ?? 0) * 100);
  contenedor.innerHTML = `
    <div class="quiz-resultado">
      <div class="quiz-nota">${nota}%</div>
      <div class="quiz-nota-label">${resultado.correctas} de ${resultado.total} correctas</div>
    </div>`;

  preguntas.forEach((p, idx) => {
    const r = porPregunta[p.id];
    const correcto = r?.correcto;
    const div = document.createElement('div');
    div.className = 'pregunta-item';
    div.innerHTML = `<p class="texto">${idx+1}. ${esc(p.pregunta)}</p>
      <ul class="opciones-lista">
        ${p.opciones.map((op, i) => {
          const valor = String(i + 1);
          const esRespuesta = String(r?.respuesta_dada) === valor;
          const esCorrecta = String(p.respuesta) === valor;
          let cls = '';
          if (esRespuesta && correcto) cls = 'correcta';
          else if (esRespuesta && !correcto) cls = 'incorrecta';
          else if (!esRespuesta && esCorrecta) cls = 'correcta';
          return `<li><label class="opcion-radio ${cls}"><input type="radio" disabled ${esRespuesta ? 'checked' : ''}>&nbsp;${esc(op)}</label></li>`;
        }).join('')}
      </ul>
      ${r ? `<div class="feedback ${correcto ? 'ok' : 'fail'}">
        ${correcto ? '&#10003; Correcto' : '&#10007; Incorrecto &mdash; la respuesta correcta es: <strong>' + esc(p.opciones[Number(p.respuesta) - 1] ?? '') + '</strong>'}
        ${p.detalle ? '<br><span style="margin-top:4px;display:block;opacity:.85">' + esc(p.detalle) + '</span>' : ''}
      </div>` : ''}`;
    contenedor.appendChild(div);
  });
}

document.getElementById('btn-volver').addEventListener('click', () => {
  document.getElementById('vista-detalle').classList.remove('activa');
  document.getElementById('vista-lista').classList.remove('oculta');
  document.getElementById('btn-volver').style.display = 'none';
  document.getElementById('topbar-titulo').textContent = 'Mis asignaciones';
  bloqueActual = null;
  detalleActual = null;
  respuestaQuizPendiente = null;
  respuestasCasoPendiente = {};
  cargarBloques();
});

document.querySelectorAll('.tab-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('activo'));
    document.querySelectorAll('.tab-content').forEach(t => t.classList.remove('activo'));
    btn.classList.add('activo');
    document.getElementById('tab-' + btn.dataset.tab).classList.add('activo');
  });
});

document.getElementById('btn-cancelar-resp').addEventListener('click', () => {
  document.getElementById('modal-confirmar-caso').classList.add('hidden');
});
document.getElementById('btn-confirmar-resp').addEventListener('click', async () => {
  document.getElementById('modal-confirmar-caso').classList.add('hidden');
  const { caso_id, respuesta } = respuestasCasoPendiente;
  try {
    await apiCall('POST', '/api/caso-respuesta', { caso_id, respuesta });
    showToast('Respuesta guardada', 'ok');
    const d = await apiCall('GET', `/api/asignaciones/${bloqueActual.id}`);
    detalleActual = d;
    renderCasos(d.casos);
  } catch (e) { showToast(e.message, 'error'); }
});

document.getElementById('btn-cancelar-quiz-confirm').addEventListener('click', () => {
  document.getElementById('modal-confirmar-quiz').classList.add('hidden');
});
document.getElementById('btn-confirmar-quiz').addEventListener('click', async () => {
  document.getElementById('modal-confirmar-quiz').classList.add('hidden');
  try {
    const r = await apiCall('POST', '/api/quiz-submit', respuestaQuizPendiente);
    showToast(`Quiz completado: ${r.nota}%`, 'ok');
    const d = await apiCall('GET', `/api/asignaciones/${bloqueActual.id}`);
    detalleActual = d;
    renderQuiz(d.preguntas, d.quiz_resultado);
  } catch (e) { showToast(e.message, 'error'); }
});

cargarBloques();
