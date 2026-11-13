# Auditoría responsive — ld-elearning

Documento vivo. Se actualiza a medida que se revisa y ajusta cada pantalla en la rama `Responsive`. No refleja el estado de `main` hasta que este trabajo se mezcle.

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

### Usuarios (pantalla de gestión)
Verificada a 360px, 820px (tablet) y 800×360 (celular landscape) tras los ajustes transversales: filtros se acomodan en 2 columnas dentro de su recuadro, tabla se desplaza horizontalmente sin afectar el resto de la página (ni siquiera en tablet, donde el sidebar fijo deja menos espacio), modal de crear/editar colapsa a 1 columna, y el modal de carga masiva (título, dropzone, toolbar, tabla de referencia) se queda dentro del ancho de pantalla con su propio scroll horizontal. Pendiente revisar landscape de tablet/plegable y el flujo completo de carga masiva con un archivo real.

### Barrido de "¿se desborda la página?" en las 13 pantallas (360×800)
Se cargó cada pantalla (con sesión y API simuladas) y se verificó `document.body.scrollWidth === window.innerWidth` — ninguna de las 13 desborda la página a 360px: Login, Actualizar contraseña, Main, Roles, Proyectos, Bloques, Preguntas, Casos, Parámetros, Usuarios por Proyecto (incluyendo el paso Resumen), Evaluaciones-asignaciones. (Evaluaciones-detalle no se pudo cargar de forma aislada porque exige llegar desde Asignaciones con datos de sesión propios; su HTML/CSS ya comparten los mismos componentes ya verificados en las demás pantallas.)

## Pendiente de revisar

- Landscape de tablet y de plegable en las 13 pantallas (solo se probó el landscape de celular pequeño).
- Escritorio en anchos grandes (1280/1440/1920) — revisado de forma puntual en Usuarios, falta el resto.
- Carga masiva de Bloques/Preguntas/Casos con un archivo real cargado (tabla de resultados, errores por fila).
- Evaluaciones-detalle con el flujo real (llegar desde Asignaciones).
- Revisión visual fina (no solo "no se desborda") pantalla por pantalla en cada ancho de la tabla de metodología.
