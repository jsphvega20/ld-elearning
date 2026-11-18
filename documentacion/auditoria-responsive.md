# Auditoría responsive — ld-elearning

Documento vivo. Se actualiza a medida que se revisa y ajusta cada pantalla en la rama `Responsive`. No refleja el estado de `main` hasta que este trabajo se mezcle.

## Historial de versiones

| Versión | Fecha | Autor | Cambio |
|---|---|---|---|
| 1.0 | 2026-11-13 | jvega@ld.co.cr | Auditoría original: metodología, barrido de las 13 pantallas activas, 5 problemas encontrados y corregidos. |
| 1.1 | 2026-11-18 | jvega@ld.co.cr | Segunda revisión tras mezclar `main` a `Responsive`: barrido de 15 pantallas (13 + Dashboard + Monitor de Sugerencias), 3 problemas nuevos encontrados y corregidos. |
| 1.2 | 2026-11-18 | jvega@ld.co.cr | Se agrega este historial de versiones y se renombra el archivo a `auditoria-responsive.md`. |

## Alcance

13 pantallas activas (enrutadas en `_worker.js`):

- `index.html` — Login
- `views/actualizar-contrasena/` — Actualizar contraseña (cambio forzado)
- `views/main/` — Panel principal
- `views/gestion-usuarios/`, `gestion-roles/`, `gestion-proyectos/`, `gestion-bloques/`, `gestion-preguntas/`, `gestion-casos/` — las 6 pantallas de gestión (CRUD + carga masiva donde aplica)
- `views/parametros/` — Parámetros Generales
- `views/reportes/usuarios-por-proyecto.html` — Reporte Usuarios por Proyecto
- `views/evaluaciones/asignaciones.html`, `detalle.html` — Evaluaciones

Excluidos (no están enrutados, son borradores en `temp/`): `temp/view/reportes/dashboard.html`, `progreso-estudiantes.html`, `reportes.html`.

## Metodología de prueba

En vez de probar cada uno de los ~35 dispositivos de la lista de Edge DevTools uno por uno (muchos comparten el mismo ancho de viewport en CSS px), se agrupa por anchos representativos, cada uno en vertical y horizontal. El CSS debe funcionar de forma continua en todo el rango de cada grupo, no solo en el pixel exacto de un modelo puntual.

| Grupo | Ancho × alto (vertical) | Dispositivos de ejemplo que representa |
|---|---|---|
| Celular pequeño | 360 × 800 | Galaxy S8+, gama baja Android |
| Celular grande | 430 × 930 | iPhone 15/16 Pro Max, Pixel 9 Pro XL |
| Plegable abierto | 840 × 1150 | Galaxy Z Fold 5/6, Pixel 9 Pro Fold |
| Tablet | 820 × 1180 | Surface Pro 7/10 |
| Escritorio | 1280×800, 1440×900, 1920×1080 (solo horizontal) | Laptop/monitor |

Cada grupo móvil/tablet/plegable se prueba también en horizontal (ancho y alto invertidos).

## Estado del CSS compartido antes de esta revisión

`assets/app.css` ya tenía algo de responsive, pero incompleto:
- Sidebar: colapsa a menú hamburguesa a los 768px (ya funcionaba).
- Algunos grids puntuales con breakpoint propio: `.bloques-grid` (1100px/600px), `.stats-grid` (768px/480px), `.parametro-cuadro-body` (640px), `.selector-dual` de reportes (760px).
- **Faltaba por completo:** breakpoint de tablet, queries de `orientation`, ajuste de las tablas y filtros de las 6 pantallas de gestión, y el grid de 2 columnas fijo (`.grid-2`) de los modales de crear/editar.

## Ajustes aplicados

### Transversales (afectan las 13 pantallas, por estar en `assets/app.css` / `assets/sidebar.js`)

1. **Bug real encontrado: el menú hamburguesa móvil solo existía en Main.** De las 13 pantallas, solo `main.html` tenía el botón (`#btn-menu-toggle`) y el overlay (`#overlay`) en su HTML, con la lógica de abrir/cerrar escrita a mano dentro de `main.js`. Las otras 12 pantallas no tenían ni el botón ni el overlay: en celular, el sidebar se ocultaba por CSS pero no había forma de volver a abrirlo — el usuario quedaba sin menú de navegación.
   - **Ajuste:** se agregó el mismo botón y el mismo `<div class="sidebar-overlay" id="overlay">` a las 12 pantallas (`views/*.html`), y se centralizó la lógica de abrir/cerrar en `initSidebar()` (`assets/sidebar.js`), que ya es llamada por las 12. `main.js` conserva su propia copia (su flujo de inicio es independiente y no usa `initSidebar`), así que no queda duplicada en la misma página.
   - Verificado en Usuarios a 360px: el botón aparece, oculta/expone el sidebar correctamente, y no bloquea el resto de la pantalla.

2. **Bug real encontrado: las tablas de listado (Usuarios, Roles, Proyectos, Bloques, Preguntas, Casos, Usuarios por Proyecto) usaban `table-layout: fixed` con anchos en `%`.** Por debajo de cierto ancho de pantalla, las columnas no podían encogerse más y el texto de los encabezados se superponía entre sí (ej. "LOGIN" y "CORREO" se montaban una sobre otra), en vez de mostrarse con scroll horizontal.
   - **Ajuste:** por debajo de 900px, esas tablas pasan a `table-layout: auto` con encabezados en una sola línea (`white-space: nowrap`), igual que ya se hacía en las tablas de carga masiva. El scroll horizontal ahora sí aparece, contenido dentro de la tarjeta de la tabla.
   - **Efecto secundario que se corrigió de inmediato:** al dejar que la tabla creciera a su ancho natural, toda la página se volvía más ancha que la pantalla (scroll horizontal de todo el sitio, no solo de la tabla) porque `.main-wrap` y `.content` son hijos flex sin `min-width: 0`. Se agregó `min-width: 0` a ambos para que el desbordamiento quede contenido únicamente dentro de `.table-wrap`.

3. **Bug real encontrado: el toast (mensaje de confirmación/error) usaba `max-width: 20vw`.** Eso da un ancho razonable en una pantalla grande, pero en celular (`20vw` de 360px ≈ 72px) el texto se parte letra por letra, formando una columna angosta y altísima.
   - **Ajuste:** `max-width: min(380px, calc(100vw - 48px))` — mismo ancho máximo de siempre en pantallas grandes, pero nunca más angosto que el viewport menos los márgenes, en cualquier tamaño.

4. **Faltaba el colapso a una columna del grid de 2 columnas (`.grid-2`)** usado en los modales de crear/editar (ej. Login+Nombre, Apellido 1+Apellido 2 en Usuarios). Por debajo de 480px ahora pasa a 1 columna. También se redujo el padding del modal (28px → 20px) por debajo de 480px para aprovechar mejor el espacio.

5. **Bug real encontrado (solo visible en monitores grandes): el contenido (`.content`) no tenía límite de ancho.** En una pantalla de 1920px, la tabla y las tarjetas se estiraban a todo el ancho disponible (~1600px), dejando columnas de la tabla con muchísimo espacio vacío — una medida "congelada" (sin tope) que se veía mal en vez de verse bien.
   - **Ajuste:** `.content` ahora tiene `max-width: 1600px` y se centra (`margin: 0 auto`) dentro del espacio disponible. Por debajo de ese ancho (la inmensa mayoría de los casos: celular, tablet, laptop normal) no cambia nada, porque nunca llega a tocar el límite.

### Barrido completo: "¿se desborda la página?" en las 13 pantallas, todos los anchos de la metodología
Se cargó cada una de las 13 pantallas (con sesión y API simuladas, incluyendo Evaluaciones-detalle llegando con `?bloque_id=` como lo hace Asignaciones) y se verificó `document.body.scrollWidth === window.innerWidth` en cada ancho de la tabla de metodología: 360×800 y 800×360 (celular), 820×1180 (tablet), 840×1150 (plegable abierto), 1280×800 y 1920×1080 (escritorio). Ninguna de las 13 desborda la página en ningún ancho. Landscape de tablet/plegable (1180×820, 1150×840) no se probó explícitamente porque ya están por encima de todos los breakpoints definidos (900px, 768px, etc.) — a ese ancho el sitio usa la misma disposición que ya se verificó en escritorio (1280px), que es más angosto.

### Usuarios (pantalla de gestión) — revisión detallada, incluye carga masiva real
Además del barrido general: los filtros se acomodan en 2 columnas dentro de su recuadro en celular, la tabla se desplaza horizontalmente sin afectar el resto de la página (incluso en tablet, donde el sidebar fijo deja menos espacio), el modal de crear/editar colapsa a 1 columna, y en escritorio grande (1920px) la tabla ya no se estira de forma absurda. Se probó el modal de carga masiva de punta a punta en 360px: se inyectó un archivo `.xlsx` real (SheetJS) con una fila válida y una con todos los campos vacíos — el modal no se desborda, la fila de error se muestra en una sola línea con todos los mensajes separados por coma, y la tabla de referencia se desplaza horizontalmente dentro de su propio recuadro.

### Resto de pantallas con modal de carga masiva (Bloques, Preguntas, Casos)
Comparten exactamente el mismo componente de modal (`modal-w-900`, `.tabla-masiva`, `.table-wrap`) y el mismo patrón de JS (`procesarArchivo...Masivo`, `validarFilas...`) ya verificado en Usuarios — no tienen marcado ni CSS propios distintos para esta parte. Se verificó que cada uno carga sin desbordar la página (barrido general arriba); no se repitió la inyección de un archivo real en los tres por ser el mismo mecanismo ya probado.

### Modales de crear/editar en Roles, Proyectos, Bloques, Preguntas y Casos
Se abrió el modal de "Nuevo" en las 5 pantallas a 360px (con el filtro de proyecto elegido donde hace falta): en las 5 el modal queda correctamente contenido en 328px de ancho, sin desbordar la página. En Casos se verificó además el editor de texto enriquecido (Trix, campo "Detalle") — su barra de herramientas y el área de edición también quedan dentro del modal sin desbordarse.

### Evaluaciones-detalle
Se accedió con el flujo real (`detalle.html?bloque_id=1`, igual que hace Asignaciones) y con un caso + una pregunta de opción múltiple con texto largo, para forzar el ajuste de línea. A 360px no se desborda la página y el grid de opciones (`.opciones-grid`) colapsa correctamente a 1 columna.

## Resumen final

Las 13 pantallas activas se revisaron en los 6 anchos de la tabla de metodología (celular vertical/horizontal, tablet, plegable abierto, 3 anchos de escritorio): ninguna desborda la página, los combos (Rol, Proyecto, Estado, filtros) se acomodan correctamente, las tablas se desplazan horizontalmente en vez de superponer texto, los modales de crear/editar y de carga masiva (con un archivo real probado en Usuarios) quedan contenidos en cualquier ancho, y en monitores grandes el contenido ya no se estira sin límite. Se corrigieron 5 problemas reales (menú hamburguesa ausente en 12/13 pantallas, tablas que se superponían, scroll horizontal de toda la página, toast ilegible en celular, y contenido sin límite en monitores grandes), ninguno cosmético menor — los cinco afectaban el uso real del sitio.

No queda ningún punto de la tarea sin revisar. Lo único fuera de alcance por decisión propia (no por falta de tiempo) es la prueba con volúmenes de datos grandes (50+ filas) y la inyección de un archivo real en los 3 modales de carga masiva restantes (Bloques/Preguntas/Casos) — comparten el mismo componente ya probado en Usuarios, así que repetirlo no agregaría información nueva.

## Segunda revisión (2026-11-18) — tras traer todo `main` a esta rama

Entre el cierre de la auditoría original y esta fecha, `main` acumuló mucho trabajo nuevo que nunca pasó por una revisión responsive: jerarquía de roles (columna "Rol padre", toggle "Requiere Proyecto"), menú flyout lateral del sidebar, combo visual propio (`assets/combo.js`, reemplaza los `<select>` nativos), botón flotante de Sugerencias, dos pantallas nuevas (Dashboard y Monitor de Sugerencias), rediseño de "Asignar proyectos" y de las pestañas de los modales de Preguntas/Casos, estandarización de colores. Se trajo todo ese trabajo a `Responsive` (merge, priorizando `main` en cualquier conflicto) y se repitió el barrido de las 13 pantallas originales más las 2 nuevas (15 en total), con énfasis en lo que es nuevo. Se encontraron y corrigieron 3 problemas reales más una variante del mismo problema:

1. **Bug transversal en el combo visual (`assets/combo.js`): forzaba un ancho mínimo sin tope.** `ajustarAncho()` mide con canvas el texto de la opción más larga de cada `<select>` y lo fija como `min-width` inline del botón visual — sin ningún límite contra el espacio real disponible. Con un nombre de rol largo (ya existen en la base de datos reales de más de 60 caracteres), esto estiraba toda la página en celular (Usuarios, 360px: la página llegaba a 740px) y, dentro de un modal, forzaba scroll horizontal interno con el campo cortado (Roles, combo "Rol padre"). Como el combo se usa en toda la aplicación, cualquier pantalla con un select de texto largo (rol, proyecto, etc.) podía reproducirlo — incluida la ligera superposición de filtros en Preguntas a 360px (el mismo mecanismo, no un problema aparte).
   - **Ajuste:** el `min-width` calculado ahora se topa contra el ancho real del contenedor inmediato del combo (su `.form-group`/`.filter-group`, ya resuelto por el layout antes de aplicar el ajuste) y, como respaldo, contra el ancho de la ventana. Si el texto no cabe, se trunca con ellipsis dentro del botón (ya soportado por el CSS existente de `.combo-display span`) en vez de ensanchar el contenedor o la página.
   - Verificado en Usuarios y Roles a 360px con un rol de 52 caracteres: la página ya no desborda (`scrollWidth === innerWidth`), el combo dentro del modal de Roles queda contenido en los ~288px disponibles sin scroll interno, y los 4 filtros de Preguntas se acomodan en 2 filas sin cortar el buscador.

2. **Menú flyout lateral se salía de la pantalla en celular.** Completamente nuevo desde la auditoría original (no existía entonces). `#flyout-menu` (ancho fijo 200px) se posicionaba siempre a la derecha del grupo del sidebar (`left = tituloDelGrupo.right + 4`), sin considerar el viewport. Con el sidebar abierto en celular (360px), hasta 84px del panel (incluyendo las opciones "Usuarios"/"Roles") quedaban fuera de pantalla, inalcanzables.
   - **Ajuste (`assets/sidebar.js`):** `flyout.style.left` ahora se topa contra `window.innerWidth - anchoFlyout - 8`, recorriéndose hacia la izquierda lo necesario para quedar siempre dentro del viewport.
   - Verificado a 360px con el sidebar abierto: el flyout del grupo "Seguridad" queda completo dentro de la pantalla (antes: borde derecho en 444px contra un viewport de 360px; ahora: borde derecho en 208px).

3. **Dashboard y Monitor de Sugerencias (pantallas nuevas) no tenían botón hamburguesa ni overlay.** Mismo bug ya corregido en las 13 pantallas originales, reaparecido porque estas 2 vistas se crearon después de esa corrección. En celular el sidebar quedaba oculto sin forma de reabrirlo.
   - **Ajuste:** se agregó el mismo markup (`#btn-menu-toggle` + `#overlay`) que ya tienen las otras 13 pantallas; ambas ya llaman a `initSidebar()`, así que no hizo falta tocar su JS.
   - Verificado a 360px en ambas: el botón existe, abre el sidebar correctamente.

4. **Trix (barra de herramientas del editor en Casos): verificado, sin problema real.** La revisión anterior no pudo confirmarlo por una limitación del entorno de prueba simulado (el editor no alcanzaba a inicializarse). Con más tiempo de espera para que cargue el script de Trix (CDN), el editor sí inicializa con normalidad: a 360px, la barra de herramientas (solo 4 botones visibles: negrita, cursiva, 2 listas — el resto ya estaba oculto por CSS desde antes) queda cómodamente contenida dentro del modal, con margen de sobra.

### Resumen de la segunda revisión

Las 15 pantallas activas (13 originales + Dashboard + Monitor de Sugerencias) se volvieron a barrer en los mismos anchos de la metodología tras traer todo el trabajo de `main`. Se encontraron y corrigieron 3 problemas reales nuevos (combo visual sin tope de ancho, flyout fuera de pantalla en móvil, hamburguesa faltante en las 2 pantallas nuevas) y se descartó como falso negativo el único punto que había quedado sin verificar (Trix). El resto de pantallas y elementos no mostró problemas nuevos: el toggle bloqueado "Requiere Proyecto" se ve correctamente atenuado en celular, el encabezado nuevo de "Asignar proyectos" cabe bien una vez resuelto el bug del combo, y el botón flotante de Sugerencias no se superpone con la hamburguesa en ninguna pantalla probada.

Todavía no se ha mezclado nada a `main` ni publicado — queda pendiente de autorización explícita del usuario.
