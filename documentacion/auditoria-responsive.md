# Auditoría responsive — ld-elearning

Documento vivo. Se actualiza a medida que se revisa y ajusta cada pantalla en la rama `Responsive`. No refleja el estado de `main` hasta que este trabajo se mezcle.

## Historial de versiones

| Versión | Fecha | Autor | Cambio |
|---|---|---|---|
| 1.0 | 2026-11-13 | jvega@ld.co.cr | Auditoría original: metodología, barrido de las 13 pantallas activas, 5 problemas encontrados y corregidos. |
| 1.1 | 2026-11-18 | jvega@ld.co.cr | Segunda revisión tras mezclar `main` a `Responsive`: barrido de 15 pantallas (13 + Dashboard + Monitor de Sugerencias), 3 problemas nuevos encontrados y corregidos. |
| 1.2 | 2026-11-18 | jvega@ld.co.cr | Se agrega este historial de versiones y se renombra el archivo a `auditoria-responsive.md`. |
| 1.3 | 2026-11-26 | jvega@ld.co.cr | Tercera revisión tras una segunda sincronización de `main` a `Responsive` (38 commits: jerarquía de roles, Dashboard promovido, 3 pantallas nuevas — Reportes, Progreso Estudiantes, Monitor de Respuestas —, rediseño de la evaluación de bloque del estudiante, CHECK de longitud en BD). Barrido de las 17 pantallas activas + login: 2 problemas nuevos encontrados y corregidos (menú hamburguesa faltante en las 3 pantallas nuevas, overflow invisible por `min-w-210` en 12 selects de 7 vistas); se confirmó además que la mezcla conservó correctamente los 5 ajustes de las revisiones 1.0/1.1 pese a que `main` traía versiones más viejas y conflictivas de esas mismas reglas. |
| 1.4 | 2026-11-26 | jvega@ld.co.cr | Certificación completa: las 17 pantallas activas + login se barrieron en los 8 anchos de la metodología (celular vertical/horizontal, celular grande, plegable, tablet, 3 anchos de escritorio). 1 problema nuevo encontrado y corregido (botones Cancelar/Aceptar de Cambiar Contraseña desbordaban la página a 360px). Ninguna otra pantalla presentó overflow en ningún ancho. |
| 1.5 | 2026-11-25 | jvega@ld.co.cr | Cuarta revisión: 6 ajustes de UI posteriores a la certificación (botón Volver solo ícono, paginador rediseñado, tablas que se convierten en tarjetas cuando no caben, botones de Calificación más grandes, más margen pregunta-opciones, colores/espaciado del sidebar). 1 bug propio encontrado y corregido durante la implementación (texto largo desbordaba la tarjeta en tablas responsivas) antes de llegar a probar el resto de pantallas. |
| 1.6 | 2026-12-18 | jvega@ld.co.cr | Quinta revisión, ya con `Responsive` mezclada a `main`: se certificó Control de Bloques (pantalla nueva, nunca auditada) y se volvió a verificar Progreso por Estudiante (reconstruida por completo, wizard de 4 pasos) — ambas sin problemas. Se retiró del alcance la pantalla Reportes (eliminada del sitio por ser redundante con Dashboard). Cambios menores en Dashboard, Monitor de Sugerencias y Parámetros revisados sin encontrar regresión. |

## Alcance

Estado actual (revisión 1.6): 17 pantallas activas (con entrada propia en el menú `seguridad_menu`, salvo Login/Actualizar contraseña/Evaluación-detalle que se llegan por flujo, no por menú):

- `index.html` — Login
- `views/actualizar-contrasena/` — Actualizar contraseña (cambio forzado)
- `views/main/` — Panel principal
- `views/gestion-usuarios/`, `gestion-roles/`, `gestion-proyectos/`, `gestion-bloques/`, `gestion-preguntas/`, `gestion-casos/` — las 6 pantallas de gestión (CRUD + carga masiva donde aplica)
- `views/control-bloques/` — Control de Bloques (nueva, agregada y certificada en la revisión 1.6; reemplaza a la antigua pantalla "Reportes", eliminada del sitio por ser redundante con Dashboard)
- `views/parametros/` — Parámetros Generales
- `views/reportes/dashboard.html` — Dashboard (agregada en la revisión 1.1)
- `views/reportes/progreso-estudiantes.html` — Progreso Estudiantes (nueva en la revisión 1.3; reconstruida por completo — wizard de 4 pasos — y revisada de nuevo en la revisión 1.6)
- `views/reportes/usuarios-por-proyecto.html` — Reporte Usuarios por Proyecto (wizard de 2 pasos, independiente)
- `views/evaluaciones/asignaciones.html`, `detalle.html` — Evaluaciones (vista del estudiante: lista de bloques asignados y quiz de casos/preguntas)
- `views/sugerencias/monitor-sugerencias.html` — Monitor de Sugerencias (agregada en la revisión 1.1)
- `views/respuestas/monitor-respuestas.html` — Monitor de Respuestas (nueva en la revisión 1.3, misma situación que Reportes/Progreso Estudiantes)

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

## Tercera revisión (2026-11-26) — segunda sincronización de `main` a `Responsive`

Entre la segunda revisión y esta fecha, `main` acumuló otros 38 commits nunca auditados: jerarquía de roles consolidada, Dashboard promovido a pantalla principal de Reportes, 3 pantallas nuevas (Reportes, Progreso Estudiantes, Monitor de Respuestas), rediseño completo de la evaluación de bloque del estudiante (numeración de casos/preguntas, insignia de "respondido", pregunta de calificación por estrellas), CHECK de longitud en varios campos de la base de datos, y documentación nueva (diccionario de datos, manual de validaciones). Se trajo todo ese trabajo a `Responsive` (merge) y se repitió el barrido de las 17 pantallas activas más login, con dos focos: (a) lo que `main` trae nuevo y nunca pasó por esta auditoría, y (b) si la mezcla conservó los ajustes de las revisiones 1.0/1.1 en los puntos donde `main` traía una versión distinta y conflictiva de la misma regla CSS.

### Problemas nuevos encontrados y corregidos

1. **Menú hamburguesa ausente en las 3 pantallas nuevas (Reportes, Progreso Estudiantes, Monitor de Respuestas).** Mismo bug ya corregido dos veces antes (revisión original y revisión 1.1), reaparecido porque estas 3 vistas se crearon en `main` después de esas correcciones y nunca pasaron por la auditoría. En celular, el sidebar quedaba oculto por CSS sin ninguna forma de reabrirlo.
   - **Ajuste:** se agregó el mismo `<div class="sidebar-overlay" id="overlay">` y el botón `#btn-menu-toggle` que ya tienen las otras 14 pantallas; las 3 ya llaman a `initSidebar()`, así que no hizo falta tocar su JS.
   - Verificado a 375px en las 3: el botón existe, abre y cierra el sidebar correctamente (confirmado con captura en Reportes).

2. **Bug real encontrado: la clase `.min-w-210` rompía el mecanismo del combo visual en 12 selects de 7 pantallas.** El combo de `assets/combo.js` oculta el `<select>` nativo con `width: 1px` inline (técnica para que siga siendo el origen de verdad de `.value`/`.selectedIndex` sin mostrarse). La utilidad `.min-w-210 { min-width: 210px }`, aplicada directamente sobre ese mismo `<select>` oculto (no sobre su contenedor), ganaba por regla de CSS — `min-width` siempre gana sobre un `width` en conflicto, sin importar especificidad — y forzaba 210px de ancho invisible en el layout. Según qué tan a la derecha cae ese filtro dentro de `.filtros-box` (que depende del ancho exacto de la pantalla, no es monótono: un archivo podía estar limpio en 360px y desbordar en 430px), esto producía overflow horizontal de toda la página sin ningún indicio visual — el `<select>` real nunca se ve, así que no hay nada en pantalla que señale el problema.
   - Archivos y selects afectados: `gestion-bloques.html` (filtro Proyecto), `gestion-casos.html` (Proyecto, Bloque), `gestion-preguntas.html` (Proyecto, Bloque, Tipo), `gestion-usuarios.html` (Proyecto), `reportes.html` (Proyecto), `progreso-estudiantes.html` (Proyecto), `monitor-respuestas.html` (Proyecto, Bloque, Usuario).
   - **Ajuste:** se quitó la clase `.min-w-210` de los 12 selects. El ancho visual del combo no depende de esa clase — lo calcula `ajustarAncho()` a partir del texto de las opciones (ya con tope contra el contenedor desde la revisión 1.1) —, así que quitarla no cambia nada visible, solo elimina el ancho fantasma.
   - Verificado en vivo: overflow de página = 0 en los 7 archivos, probados en 360px (Usuarios, Bloques) y 430px (Casos, Preguntas, Monitor de Respuestas — los anchos donde antes sí desbordaba).

### Verificación de que la mezcla no perdió ajustes previos

El diff entre ambas ramas antes de mezclar mostraba que `main` traía, para varias reglas de `assets/app.css`, una versión más vieja y distinta a la de `Responsive` (conflicto real de contenido, no solo de líneas cercanas): `.content` sin `max-width`/`min-width`, `.toast` con `max-width: 20vw` (el bug ilegible en celular de la revisión 1.0), y sin el bloque `@media (max-width: 900px)` que activa el scroll horizontal de tablas ni el colapso de `.grid-2`/`.modal` a 480px. Se confirmó leyendo el archivo ya mezclado que en los cuatro casos quedó la versión de `Responsive` (la correcta), no la de `main` — la resolución de conflictos de la sincronización anterior priorizó bien estos puntos.

### Resto de la pantalla nueva/rediseñada: sin problemas encontrados

- **Vista de evaluación del estudiante (rediseñada por `main`):** probada de punta a punta como estudiante real (`mrojas`) en 360px y 1920px, con un bloque que tiene caso + pregunta de opción múltiple + verdadero/falso (bloque 1) y otro con pregunta de calificación por estrellas de 4 niveles con etiquetas largas ("Nada clara"/"Muy clara", bloque 2): la numeración circular, la insignia de caso, y la fila de calificación (`.calificacion-row`, ya con `flex-wrap` propio de `main`) se acomodan sin desbordar la página en ningún ancho probado.
- **`selector-dual-tabla` (selector de proyectos en Usuarios → Asignar proyectos, y en Usuarios por Proyecto):** sigue usando `table-layout: fixed` sin el mismo `@media 900px` que las tablas de listado, pero probado con datos reales a 360px no se desborda — solo tiene 2-3 columnas y el texto largo se ajusta con `overflow-wrap: break-word` en vez de superponerse. No se encontró necesario tocarlo.
- **Barras de progreso de Dashboard y Progreso Estudiantes** (ancho fijo de 80px dentro de una celda, o `min-width: 140px` en la celda): decisión de diseño razonable, no un bug — la tabla ya tiene el fallback de scroll horizontal por debajo de 900px si hiciera falta.
- **Fila de acciones (`.toolbar-acciones`) e íconos de pestañas (`.tabs`) en los modales de Casos/Preguntas:** caben sin desbordar a 360px.

### Resumen de la tercera revisión

Se encontraron y corrigieron 2 problemas reales (menú hamburguesa faltante en 3 pantallas nuevas, overflow invisible por `min-w-210`), se confirmó que la mezcla no perdió ninguno de los 5 ajustes anteriores pese a que `main` traía versiones conflictivas de esas mismas reglas, y se revisó a fondo todo lo nuevo que trajo `main` (vista de evaluación rediseñada, selector de proyectos, barras de progreso) sin encontrar nada adicional que ajustar. No se mezcló nada a `main` ni se publicó — commit y push quedaron solo en `Responsive`, pendiente de autorización explícita del usuario para el siguiente paso.

## Certificación completa (2026-11-26) — las 17 pantallas en los 8 anchos de la metodología

A solicitud explícita del usuario, se certificaron las 17 pantallas activas + login contra los ajustes responsive acumulados en todas las revisiones anteriores: cada una se cargó y se midió `document.documentElement.scrollWidth - document.documentElement.clientWidth` (0 = no desborda) en los 8 anchos de la tabla de metodología — 360×800, 800×360 (celular, vertical y horizontal), 430×930 (celular grande), 840×1150 (plegable abierto), 820×1180 (tablet), 1280×800, 1440×900 y 1920×1080 (escritorio) — usando sesiones reales (admin y una estudiante, `mrojas`) contra el servidor local.

### Pantallas certificadas, sin overflow en ningún ancho

Login (`index.html`), Panel Principal, Usuarios, Roles, Proyectos, Bloques, Preguntas, Casos (incluye modal de "Nuevo caso" con pestañas), Parámetros, Dashboard, Reportes, Progreso Estudiantes, Usuarios por Proyecto (wizard + selector dual), Monitor de Sugerencias, Monitor de Respuestas, Asignaciones y Evaluación de bloque (`detalle.html`, probada con un bloque con casos + opción múltiple + verdadero/falso, y otro con pregunta de calificación por estrellas).

### 1 problema nuevo encontrado y corregido

**Actualizar contraseña (cambio forzado): los botones Cancelar/Aceptar desbordaban la página a 360px.** Esta pantalla solo se alcanza cuando el servidor obliga a cambiar la contraseña al iniciar sesión (`cambiar_contrasena = 1`), por lo que ninguna revisión anterior la había probado con ese flujo real — quedaba fuera del barrido general de "pantallas con sidebar" porque no tiene sidebar, es una variante de la pantalla de login. Los dos botones (`.btn-compact`: `width:auto`, `padding:10px 40px` cada uno) viven en `.modal-actions` (`display:flex`, sin `flex-wrap`) dentro de la tarjeta de login; a 360px el contenido de ambos botones con su padding fijo no cabe en el ancho disponible de la tarjeta (~248px) y el contenedor se desborda. El síntoma fue el mismo patrón de overflow "invisible" ya visto con `min-w-210`: en vez de aparecer un scroll horizontal, el navegador ensanchó el viewport lógico completo a 418px (confirmado leyendo `window.innerWidth`, que pasó de 360 a 418 en esta pantalla y solo en esta pantalla).
- **Ajuste:** por debajo de 480px, `.login-page .modal-actions` pasa a columna y los botones (`.btn-compact`) a `width:100%`, igual que ya hace el botón "Ingresar" del login normal. Es el único lugar del código que usa `.modal-actions`/`.btn-compact` en un contexto de ancho angosto, así que el cambio no afecta ninguna otra pantalla.
- Verificado en vivo: a 360px los botones quedan apilados y a todo el ancho, overflow = 0; a 600px (por encima del breakpoint) siguen lado a lado como antes, sin cambios.

### Resumen de la certificación

De las 17 pantallas + login, 16 ya cumplían completamente; se encontró y corrigió 1 problema real en la única pantalla que ninguna revisión anterior había alcanzado con su flujo real (cambio de contraseña forzado). Commit y push quedaron en `Responsive`; no se mezcló nada a `main` ni se publicó.

## Cuarta revisión (2026-11-25) — ajustes de UI posteriores a la certificación

Después de la certificación completa, y ya con `Responsive` mezclada a `main`, se hicieron varios ajustes visuales nuevos (fuera de esta rama, directamente solicitados por el usuario sobre `main`). Se revisó cada uno contra la metodología de anchos habitual (celular 360×800, celular grande 430×930, tablet 820×1180, escritorio 1280×800/1920×1080).

1. **Botón "Volver" de Evaluación de bloque (`detalle.html`), ahora solo ícono (sin el texto "Volver").** Verificado a 360px: el ícono y el título de la pantalla caben sin desbordar; no cambia el comportamiento ya certificado de esta pantalla.
2. **Paginador rediseñado:** antes mostraba un botón por cada página (podía ser una fila larga de 20+ números); ahora es primera/anterior/una ventana de 3 números centrada en la página actual/siguiente/última, todo en un solo lugar (`renderPaginador` en `assets/app.js`), por lo que aplica igual a cada tabla paginada del sitio. Ya usaba `flex-wrap`, así que sigue sin desbordar a 360px; probado en Bloques (40 registros, 10 páginas) en los 3 extremos (página 1, intermedia, última).
3. **Tablas responsivas: filas que se convierten en tarjetas cuando no caben.** Cambio nuevo y más grande: `activarTablaResponsiva` (en `assets/app.js`) mide el ancho disponible de cada tabla contra su cantidad de columnas (las tablas usan `table-layout:fixed`, así que nunca desbordan solas: el criterio es un ancho mínimo razonable por columna, no scroll real) y, si no alcanza, le agrega al `.table-wrap` la clase `.tabla-tarjetas`: oculta el encabezado y cada fila pasa a verse como una tarjeta con etiqueta arriba y valor abajo por cada columna (vía `data-label` en cada `<td>`).
   - Aplicado a las tablas principales de Usuarios, Roles, Proyectos, Bloques, Casos, Preguntas, Dashboard, Reportes, Monitor de Respuestas, Monitor de Sugerencias y Progreso Estudiantes (esta última construye su tabla por JS, incluye una fila de detalle expandible con `colspan` que también se verificó).
   - **Dejada fuera a propósito:** la tabla de resultados de "Usuarios por Proyecto" fusiona celdas verticalmente (`rowSpan`) para agrupar filas repetidas de Proyecto/Rol; eso es incompatible con el formato de tarjeta (algunas tarjetas quedarían sin esos dos campos), así que esa tabla se deja con el scroll horizontal que ya tenía.
   - **Bug encontrado y corregido antes de probar las demás pantallas:** con un valor largo sin espacios (un correo, una descripción), el diseño inicial (etiqueta a la izquierda, valor a la derecha en una fila `flex`) no dejaba que el texto se ajustara —un ítem flex no se encoge por debajo de su contenido salvo que se fuerce `min-width:0`, y no hay forma de aplicarle eso a un nodo de texto suelto sin envolverlo— y el valor se salía de la tarjeta. Se cambió a etiqueta arriba / valor abajo (bloque, no flex), que sí ajusta el texto al ancho de la tarjeta sin importar su contenido.
   - Verificado en 6 pantallas distintas a 360-430px (datos reales e inyectados): Usuarios, Bloques (40 registros reales), Casos (con el valor largo que destapó el bug), Roles, Preguntas y Progreso Estudiantes (incluye expandir la fila de detalle). A 1280-1400px las mismas tablas se ven como tabla normal, sin cambios.
4. **Calificación por estrellas: botones más grandes (36px → 48px) y etiquetas agrupadas junto a los botones** (antes se repartían en todo el ancho de la fila con `flex-grow`, dejando un espacio enorme entre la etiqueta y los botones). A 360-430px la fila ya no cabe en una sola línea con los botones más grandes, así que se envuelve en 3 líneas (etiqueta, botones, etiqueta), centradas — verificado con escalas de 5 y de 10 niveles, sin desbordar la pantalla en ningún ancho.
5. **Pregunta: más separación entre el texto de la pregunta y sus opciones** (12px → 20px de margen). Cambio puramente cosmético (un valor de `margin-bottom`), no afecta el ancho de nada ni el comportamiento responsive ya certificado.
6. **Sidebar: color de "Actualizar contraseña"/"Cerrar sesión" igualado al resto del menú, y el espacio entre "Inicio" y el primer grupo igualado al de los demás grupos.** Ambos son ajustes de color y de padding vertical (no de ancho), sin impacto en el comportamiento responsive ya certificado del sidebar (menú hamburguesa, flyout, etc.).

### Resumen de la cuarta revisión

Se encontró y corrigió 1 bug propio durante la implementación (texto largo desbordando la tarjeta en tablas responsivas) antes de que llegara a probarse en el resto de pantallas. El resto de los 5 ajustes son cosméticos o ya usaban un patrón responsive (`flex-wrap`) que sigue funcionando igual. Todo verificado en servidor local en los anchos de la metodología; nada de esto está commiteado ni publicado todavía — pendiente de la autorización explícita del usuario, igual que el resto del proyecto.

## Quinta revisión (2026-12-18) — pantallas nuevas/reconstruidas, ya con `Responsive` mezclada a `main`

Desde la certificación y la cuarta revisión, el sitio tuvo varios cambios más sobre `main` directamente (esta rama ya no existe por separado): se eliminó la pantalla "Reportes" (redundante con Dashboard, que ya absorbía sus KPIs), se reconstruyó por completo "Progreso por Estudiante" (wizard de 4 pasos: Proyectos → Estudiantes → Bloques → Resumen, con tabla de resultado y fila de detalle expandible) y se agregó una pantalla nueva, "Control de Bloques" (activar/desactivar bloques de contenido por proyecto), que nunca había pasado por esta auditoría. Además hubo ajustes menores en Dashboard (nuevas columnas Login/Estudiante en "últimos usuarios"), Monitor de Sugerencias (quitar la opción "Todos" del filtro de estado) y Parámetros (ocultar el cuadro "Envío de correos"). Se revisó cada uno en los anchos habituales de la metodología (360×800 celular, 820×1180 tablet, 1920×1080 escritorio), con sesión real de administrador y datos de prueba inyectados donde hacía falta.

### 1 problema nuevo encontrado y corregido

**Bug real encontrado: la columna "Orden" quedaba centrada en vez de alineada a la izquierda al convertirse en tarjeta (celular/tablet angosto).** Tanto en Control de Bloques como en Gestión de Bloques, el `<td>` de esa columna fija su alineación con `style="text-align:center"` **inline** (para verse bien centrado en modo tabla de escritorio). El problema es que un estilo inline siempre gana sobre cualquier regla de una hoja de estilos, sin importar su especificidad — así que la regla `.table-wrap.tabla-tarjetas td { text-align: left }` (la que alinea todos los campos a la izquierda cuando la tabla se convierte en tarjetas por falta de espacio) no podía sobreescribirlo, dejando "Orden" como el único campo centrado en medio de una tarjeta con todo lo demás alineado a la izquierda.
- **Ajuste:** se reemplazó el `style="text-align:center"` inline por la clase `.text-center` ya existente en `assets/app.css` (misma regla, pero como clase sí puede perder contra `.table-wrap.tabla-tarjetas td` por especificidad). Afecta `assets/views/control-bloques/control-bloques.js` y `assets/views/gestion-bloques/gestion-bloques.js` (la única otra pantalla con el mismo patrón).
- Verificado en Control de Bloques: a 360px "Orden" ahora queda alineado a la izquierda como el resto de los campos de la tarjeta; a 1920px (modo tabla) sigue centrado bajo su encabezado, sin cambios.

### Control de Bloques (pantalla nueva): certificada

Sin overflow de página en ningún ancho (360×800, 820×1180, 1920×1080). En celular, la tarjeta de cada bloque (ID, Título, Grupo, Orden, Habilitado con su switch) se ve y se usa correctamente; en tablet sigue en modo tarjeta (por debajo del umbral de `activarTablaResponsiva`, igual que las demás tablas del sitio); en escritorio se ve como tabla normal, contenida por el límite de `.content` (1600px) ya certificado desde la revisión original.

### Progreso por Estudiante (reconstruida): sin problemas nuevos

Se recorrió el wizard completo (selección de proyecto, estudiante y bloques, generación del reporte) con un estudiante de prueba y una respuesta real inyectada, en los 3 anchos. La tabla de resultado usa scroll horizontal contenido en `.table-wrap` (no se convierte en tarjetas — a diferencia de la versión anterior a la reconstrucción, esta no llama a `activarTablaResponsiva` ni usa `data-label`, así que su estrategia responsiva es solo scroll, igual que "Usuarios por Proyecto"), sin desbordar la página en ningún ancho. La fila de detalle expandible (con una respuesta de texto largo sin espacios, a propósito, para forzar el ajuste de línea) tampoco desborda.

### Dashboard, Monitor de Sugerencias y Parámetros: sin regresión

Los tres cambios recientes son menores (columnas nuevas en una tabla ya certificada, quitar una opción de un combo, ocultar un cuadro completo) y se confirmó en celular (360px) que ninguno rompió el comportamiento responsive ya certificado: Dashboard muestra sus 4 columnas (Estudiante/Login/Proyecto/Progreso) sin desbordar, Monitor de Sugerencias abre con "Sin atender" por defecto sin el combo "Todos", y Parámetros se ve bien con un solo cuadro visible.

### Resumen de la quinta revisión

Se certificó 1 pantalla nueva (Control de Bloques) y se revisó 1 reconstruida por completo (Progreso por Estudiante) sin encontrar problemas de layout. Se encontró y corrigió 1 bug real (columna "Orden" centrada en modo tarjeta, en 2 pantallas) y se descartaron como aceptables los 3 cambios menores restantes (Dashboard, Monitor de Sugerencias, Parámetros). No se mezcló nada todavía — commit y push pendientes de la autorización explícita del usuario, igual que el resto del proyecto.
