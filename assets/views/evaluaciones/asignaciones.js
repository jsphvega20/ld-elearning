import { checkAuth, apiCall, logout, setNombreUsuario } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);
setNombreUsuario();

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

const CHEVRON_SVG = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>';
const CHECK_SVG = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>';

// Un bloque se envia todo de una vez (no se puede enviar parcial), asi que
// solo hay dos estados: nada (en blanco) o resuelto (check azul). No tiene
// sentido mostrar un porcentaje intermedio que nunca ocurre.
function estaBloqueCompleto(b) {
  const total = (b.total_casos || 0) + (b.total_preguntas || 0);
  if (total === 0) return false;
  const completados = (b.casos_completados || 0) + (b.preguntas_completadas || 0);
  return completados >= total;
}

function crearTarjetaBloque(b) {
  const completo = estaBloqueCompleto(b);
  const card = document.createElement('div');
  card.className = 'bloque-card';
  card.innerHTML = `
    <h3 class="bloque-titulo" title="${esc(b.titulo)}">${esc(b.titulo)}</h3>
    <div class="bloque-stats">
      <span>${b.total_casos || 0} casos</span>
      <span>${b.total_preguntas || 0} preguntas</span>
      <span style="margin-left:auto;color:var(--primary)">${completo ? CHECK_SVG : ''}</span>
    </div>`;
  card.addEventListener('click', () => {
    window.location.href = `/views/evaluaciones/detalle.html?bloque_id=${b.id}`;
  });
  return card;
}

// Agrupa respetando el orden en que ya vienen los bloques (por "orden" de
// bloque), sin reordenar alfabeticamente las etiquetas de agrupacion.
function agruparBloques(bloques) {
  const grupos = [];
  const indice = new Map();
  bloques.forEach(b => {
    const clave = (b.agrupacion || '').trim();
    if (!indice.has(clave)) {
      indice.set(clave, { etiqueta: clave, bloques: [] });
      grupos.push(indice.get(clave));
    }
    indice.get(clave).bloques.push(b);
  });
  return grupos;
}

async function cargar() {
  const contenedor = document.getElementById('proyectos-contenedor');
  try {
    const d = await apiCall('GET', '/api/asignaciones');
    const proyectos = d.proyectos ?? [];
    contenedor.innerHTML = '';

    if (!proyectos.length) {
      contenedor.innerHTML = '<div class="card" style="text-align:center;color:var(--fg-muted);padding:40px">No tienes bloques asignados.</div>';
      return;
    }

    proyectos.forEach(({ proyecto, bloques }) => {
      const sinBloques = !bloques.length;
      const cuadro = document.createElement('div');
      cuadro.className = 'card parametro-cuadro';
      cuadro.innerHTML = `
        <div class="parametro-cuadro-titulo${sinBloques ? ' colapsado' : ''}">
          <h3 class="wizard-paso-titulo proyecto-cuadro-titulo-texto" title="${esc(proyecto.nombre)}"><span class="text-primary">Proyecto:</span> ${esc(proyecto.nombre)}</h3>
          ${CHEVRON_SVG}
        </div>
        <div class="parametro-cuadro-body-libre${sinBloques ? ' hidden' : ''}"></div>`;

      const titulo = cuadro.querySelector('.parametro-cuadro-titulo');
      const body = cuadro.querySelector('.parametro-cuadro-body-libre');
      titulo.addEventListener('click', () => {
        titulo.classList.toggle('colapsado');
        body.classList.toggle('hidden');
      });

      if (sinBloques) {
        body.innerHTML = '<div style="text-align:center;color:var(--fg-muted);padding:40px">Por el momento no hay bloques disponibles.</div>';
      } else {
        const grupos = agruparBloques(bloques);
        grupos.forEach(g => {
          if (g.etiqueta || grupos.length > 1) {
            const etiquetaEl = document.createElement('div');
            etiquetaEl.className = 'bloque-grupo-titulo';
            etiquetaEl.textContent = g.etiqueta || 'Sin agrupación';
            body.appendChild(etiquetaEl);
          }
          const grid = document.createElement('div');
          grid.className = 'bloques-grid';
          g.bloques.forEach(b => grid.appendChild(crearTarjetaBloque(b)));
          body.appendChild(grid);
        });
      }

      contenedor.appendChild(cuadro);
    });
  } catch (e) {
    contenedor.innerHTML = `<div class="card" style="text-align:center;color:var(--danger);padding:40px">${esc(e.message)}</div>`;
  }
}

cargar();
