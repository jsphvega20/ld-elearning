import { checkAuth, apiCall, logout, setNombreUsuario } from '/assets/app.js';
import { initSidebar } from '/assets/sidebar.js';

const session = checkAuth();
if (!session) throw new Error('auth');

initSidebar(session, logout);
setNombreUsuario();

function esc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

function calcularPorcentaje(b) {
  const total = (b.total_casos || 0) + (b.total_preguntas || 0);
  if (total === 0) return 0;
  const completados = (b.casos_completados || 0) + (b.quiz_intentado ? (b.total_preguntas || 0) : 0);
  return Math.round((completados / total) * 100);
}

function crearTarjetaBloque(b) {
  const pct = calcularPorcentaje(b);
  const sinEvaluaciones = !(b.total_casos || 0) && !(b.total_preguntas || 0);
  const card = document.createElement('div');
  card.className = 'bloque-card';
  card.innerHTML = `
    <h3 class="bloque-titulo" title="${esc(b.titulo)}">${esc(b.titulo)}</h3>
    <p>${esc(b.descripcion || '')}</p>
    ${sinEvaluaciones ? `
    <p class="bloque-sin-evaluaciones">No existen evaluaciones asignadas</p>` : `
    <div class="progreso-bar"><div class="progreso-fill" style="width:${pct}%"></div></div>
    <div class="bloque-stats">
      <span>${(b.casos_completados || 0)}/${b.total_casos || 0} casos</span>
      <span>${(b.quiz_intentado ? (b.total_preguntas || 0) : 0)}/${b.total_preguntas || 0} preguntas</span>
      <span style="margin-left:auto;font-weight:600;color:var(--primary)">${pct}%</span>
    </div>`}`;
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
      const seccion = document.createElement('div');
      seccion.className = 'proyecto-seccion';
      seccion.innerHTML = `<h2 class="proyecto-titulo">${esc(proyecto.nombre)}</h2>`;

      if (!bloques.length) {
        seccion.innerHTML += '<div class="card" style="text-align:center;color:var(--fg-muted);padding:40px">Por el momento no hay bloques disponibles.</div>';
      } else {
        const grid = document.createElement('div');
        grid.className = 'bloques-grid';
        bloques.forEach(b => grid.appendChild(crearTarjetaBloque(b)));
        seccion.appendChild(grid);
      }

      contenedor.appendChild(seccion);
    });
  } catch (e) {
    contenedor.innerHTML = `<div class="card" style="text-align:center;color:var(--danger);padding:40px">${esc(e.message)}</div>`;
  }
}

cargar();
