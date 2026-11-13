import { checkAuth, apiCall, logout, setNombreUsuario } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);
setNombreUsuario();

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

const CHEVRON_SVG = '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>';

function calcularPorcentaje(b) {
  const total = (b.total_casos || 0) + (b.total_preguntas || 0);
  if (total === 0) return 0;
  const completados = (b.casos_completados || 0) + (b.quiz_intentado ? (b.total_preguntas || 0) : 0);
  return Math.round((completados / total) * 100);
}

function crearTarjetaBloque(b) {
  const pct = calcularPorcentaje(b);
  const card = document.createElement('div');
  card.className = 'bloque-card';
  card.innerHTML = `
    <h3 class="bloque-titulo" title="${esc(b.titulo)}">${esc(b.titulo)}</h3>
    <p>${esc(b.descripcion || '')}</p>
    <div class="progreso-bar"><div class="progreso-fill" style="width:${pct}%"></div></div>
    <div class="bloque-stats">
      <span>${(b.casos_completados || 0)}/${b.total_casos || 0} casos</span>
      <span>${(b.quiz_intentado ? (b.total_preguntas || 0) : 0)}/${b.total_preguntas || 0} preguntas</span>
      <span style="margin-left:auto;font-weight:600;color:var(--primary)">${pct}%</span>
    </div>`;
  card.querySelector('.bloque-titulo').addEventListener('click', (e) => {
    e.stopPropagation();
    e.currentTarget.classList.toggle('expandido');
  });
  card.addEventListener('click', () => {
    window.location.href = `/views/evaluaciones/detalle.html?bloque_id=${b.id}`;
  });
  return card;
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
          <h3 class="wizard-paso-titulo proyecto-cuadro-titulo-texto" title="${esc(proyecto.nombre)}">${esc(proyecto.nombre)}</h3>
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
        const grid = document.createElement('div');
        grid.className = 'bloques-grid';
        bloques.forEach(b => grid.appendChild(crearTarjetaBloque(b)));
        body.appendChild(grid);
      }

      contenedor.appendChild(cuadro);
    });
  } catch (e) {
    contenedor.innerHTML = `<div class="card" style="text-align:center;color:var(--danger);padding:40px">${esc(e.message)}</div>`;
  }
}

cargar();
