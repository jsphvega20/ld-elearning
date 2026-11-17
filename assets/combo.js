// Reemplaza visualmente cada <select> por un combo propio (botón + lista
// flotante), manteniendo el <select> real oculto en el DOM como única fuente
// de verdad: todo el código existente que lee/asigna `.value` o escucha
// 'change' en el select sigue funcionando sin cambios.
let menuEl = null;
let abiertoPara = null;

function getMenu() {
  if (menuEl) return menuEl;
  menuEl = document.createElement('div');
  menuEl.className = 'combo-menu';
  document.body.appendChild(menuEl);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.combo-menu') && !e.target.closest('.combo-display')) cerrarCombo();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') cerrarCombo(); });
  return menuEl;
}

function cerrarCombo() {
  menuEl?.classList.remove('visible');
  abiertoPara?.classList.remove('combo-abierto');
  abiertoPara = null;
}

function textoActual(select) {
  const op = select.options[select.selectedIndex];
  return op ? op.textContent : '';
}

function actualizarDisplay(wrap) {
  const select = wrap.querySelector('select');
  const display = wrap.querySelector('.combo-display');
  display.querySelector('span').textContent = textoActual(select) || select.getAttribute('data-placeholder') || '';
  display.classList.toggle('combo-disabled', select.disabled);
}

function abrirMenu(wrap) {
  const select = wrap.querySelector('select');
  const display = wrap.querySelector('.combo-display');
  if (select.disabled) return;
  const menu = getMenu();
  const yaAbierto = abiertoPara === display;
  cerrarCombo();
  if (yaAbierto) return;

  menu.innerHTML = '';
  [...select.options].forEach((op, i) => {
    const item = document.createElement('div');
    item.className = 'combo-option' + (i === select.selectedIndex ? ' activo' : '');
    item.textContent = op.textContent;
    item.addEventListener('click', () => {
      if (select.selectedIndex !== i) {
        select.selectedIndex = i;
        select.dispatchEvent(new Event('input', { bubbles: true }));
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
      actualizarDisplay(wrap);
      cerrarCombo();
    });
    menu.appendChild(item);
  });

  const r = display.getBoundingClientRect();
  menu.style.minWidth = r.width + 'px';
  const espacioAbajo = window.innerHeight - r.bottom;
  const altoMenu = Math.min(menu.scrollHeight || 240, 240);
  if (espacioAbajo < altoMenu && r.top > espacioAbajo) {
    menu.style.top = (r.top - altoMenu - 4) + 'px';
  } else {
    menu.style.top = (r.bottom + 4) + 'px';
  }
  menu.style.left = r.left + 'px';
  menu.classList.add('visible');
  display.classList.add('combo-abierto');
  abiertoPara = display;
}

export function enhanceSelects(root = document) {
  root.querySelectorAll('select:not(.combo-native)').forEach(select => {
    const wrap = document.createElement('span');
    wrap.className = 'combo-wrap';
    select.parentNode.insertBefore(wrap, select);
    select.classList.add('combo-native');
    wrap.appendChild(select);

    const display = document.createElement('button');
    display.type = 'button';
    display.className = 'combo-display' + (select.className.includes('filter') ? ' filter' : '');
    display.innerHTML = '<span></span><svg width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><polyline points="6 9 12 15 18 9"/></svg>';
    display.addEventListener('click', () => abrirMenu(wrap));
    wrap.appendChild(display);

    // Intercepta asignaciones directas (select.value = x) hechas por el
    // código de cada vista, para que el texto mostrado nunca quede obsoleto.
    const nativeValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    const nativeSelectedIndex = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
    Object.defineProperty(select, 'value', {
      get() { return nativeValue.get.call(select); },
      set(v) { nativeValue.set.call(select, v); actualizarDisplay(wrap); },
      configurable: true,
    });
    Object.defineProperty(select, 'selectedIndex', {
      get() { return nativeSelectedIndex.get.call(select); },
      set(v) { nativeSelectedIndex.set.call(select, v); actualizarDisplay(wrap); },
      configurable: true,
    });

    select.addEventListener('change', () => actualizarDisplay(wrap));
    actualizarDisplay(wrap);
  });
}
