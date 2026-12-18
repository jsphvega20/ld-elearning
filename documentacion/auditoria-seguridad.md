# Auditoría de seguridad de aplicación — ld-elearning

Documento vivo, mismo formato que `documentacion/auditoria-responsive.md`. Cubre únicamente seguridad de **aplicación** (autenticación, autorización/IDOR, inyección, sesión, exposición de datos por el API, cabeceras HTTP, política de contraseñas). No cubre infraestructura/edge (WAF, DDoS, reglas de Cloudflare) — eso lo cubre Cloudflare y quedó fuera de alcance a propósito.

## Historial de versiones

| Versión | Fecha | Autor | Cambio |
|---|---|---|---|
| 1.0 | 2026-12-18 | jvega@ld.co.cr | Auditoría original: barrido sistemático de todos los handlers del API (apoyado en la colección de Postman), pruebas en vivo contra `wrangler dev --local` con un usuario estudiante de prueba y sesiones inyectadas en KV. 2 hallazgos críticos confirmados por explotación real, 4 hallazgos adicionales por revisión de código, 6 corregidos en este branch. |

## Metodología

- Todo el testing se hizo contra un servidor **local** (`wrangler dev --local`, puerto 8788 aislado del resto de sesiones de desarrollo), nunca contra producción. El schema (`schema/0000_schema.sql`) se aplicó a una base D1 local nueva.
- Para probar autorización/IDOR se creó un usuario estudiante de prueba (`audit_test_student`, sin rol, `es_estudiante=1`) asignado únicamente al "Proyecto A", y dos proyectos/bloques de prueba (A y B) vía SQL directo a D1 local, tal como autorizó el dueño del producto. Para omitir la dependencia del hash de contraseña semilla, la sesión del estudiante (y, para verificar que los roles sin restricción no se rompieran, una sesión de Administrador) se inyectó directamente en el KV de sesiones — método equivalente a loguearse, sin necesidad de credenciales reales.
- Para las rutas de coordinador/admin no se creó una cuenta de prueba con rol privilegiado (según lo pedido): esos hallazgos se confirman por revisión de código, buscando sistemáticamente en cada handler mutante y en cada GET por id la presencia de `proyectosDeSesion()`/`tieneAccion()`, comparando contra los handlers que sí lo hacen bien (patrón ya usado correctamente en `handleReiniciarRespuestas`, `handleBlockHabilitar`, y la mayoría de `usuarios.js`).
- Todos los datos de prueba (2 proyectos, 2 bloques, 1 caso, 2 preguntas, 1 usuario, 1 asignación de proyecto, 1 opción de menú) se eliminaron de la base local al terminar, y se verificó con una consulta de conteo que todo quedó en 0 (ver sección final de este documento, "Verificación de limpieza").

## Hallazgos

### 1. [CRÍTICA] IDOR: cualquier usuario autenticado podía crear, editar o desactivar opciones del menú del sistema

- **Dónde:** `handleOpciones` (POST) y `handleOpcion` (PUT/DELETE) en [handlers/seguridad/seguridad.js](handlers/seguridad/seguridad.js).
- **Causa:** ambos endpoints solo comprobaban `session.userId` (es decir, "¿hay una sesión válida?"), sin el `tieneAccion(env, session.rolId, ACCION_ID.ROLES_OPCIONES_MENU)` que sí tienen sus endpoints hermanos (`handleOpcionesXRol`, `handleAccionesXRol`). Al no estar estos endpoints enlazados desde ninguna pantalla actual del frontend, el hueco pasó inadvertido.
- **Cómo se reprodujo (explotado en vivo):** con la sesión del estudiante de prueba (sin rol, cero permisos):
  - `POST /api/opciones` con `{"nombre":"AUDIT_MENU_COLADO", ...}` → `201 Created`.
  - `PUT /api/opciones/1` con `{"activo": false}` sobre la opción real "Seguridad" → `200 OK`, la deja desactivada. Esto bloquea el acceso de **todos los usuarios** (incluido el administrador) a toda la sección de Seguridad vía el guard de página de `_worker.js` (`rolPuedeVerRuta`), que se basa en `seguridad_menu.activo`.
- **Impacto:** no es solo fuga de datos — es escalación de privilegios + denegación de servicio selectiva: un estudiante sin ningún permiso podía inhabilitar el acceso de todo el personal a cualquier módulo del sistema, o insertar entradas de menú arbitrarias.
- **Estado:** **Corregido en este branch.** Se agregó el mismo chequeo `tieneAccion(..., ACCION_ID.ROLES_OPCIONES_MENU)` al POST de `handleOpciones` y al PUT/DELETE de `handleOpcion`. Verificado: la misma sesión de prueba ahora recibe `403` en los tres casos.

### 2. [CRÍTICA] IDOR: un usuario podía ver y responder evaluaciones de proyectos a los que no está asignado

- **Dónde:** `handleAsignacionDetalle`, `handleAsignacionDetalleVista` y `handleBloqueRespuestas` en [handlers/evaluaciones/evaluaciones.js](handlers/evaluaciones/evaluaciones.js).
- **Causa:** los tres recibían un `bloque_id` (por URL o en el payload) y consultaban directamente la tabla `bloque`/`bloque_caso`/`bloque_pregunta`, sin validar que ese bloque perteneciera a uno de los proyectos asignados a la sesión — el mismo tipo exacto de hallazgo que ya se había corregido hoy en `handleBlockHabilitar` (commit `ac27096`), pero sin aplicarse de forma sistemática al resto de endpoints que reciben un `bloque_id`.
- **Cómo se reprodujo (explotado en vivo):** estudiante de prueba asignado solo al "Proyecto A" (bloque id 1), con el "Proyecto B" (bloque id 2) conteniendo un caso con `detalle: "Contenido confidencial del Proyecto B"` y una pregunta con su justificación:
  - `GET /api/asignaciones/2` → `200 OK`, devuelve el título, contexto, detalle y reflexión completos del caso, y el enunciado/opciones de la pregunta del Proyecto B ajeno.
  - `POST /api/bloque-respuestas` con `{"casos":[{"caso_id":1,"respuesta":"..."}]}` (caso del Proyecto B) → `201 Created`, la respuesta queda guardada en `bloque_caso_respuesta` contaminando reportes de un proyecto al que el usuario no pertenece.
  - Por revisión de código, `handleAsignacionDetalleVista` (vista de **coordinador**, que además expone la respuesta correcta y la justificación de cada pregunta) tenía exactamente el mismo hueco: un coordinador restringido a un proyecto podía ver las respuestas correctas de evaluaciones de otro proyecto solo cambiando el id en la URL.
- **Impacto:** fuga de contenido de evaluación (y de respuestas correctas, en la vista de coordinador) entre proyectos, más la posibilidad de contaminar reportes de progreso con respuestas de usuarios ajenos al proyecto.
- **Estado:** **Corregido en este branch.** Se agregó un helper `proyectosIdDeSesionEvaluacion()` (reutiliza la misma lógica de alcance que ya usa `handleAsignaciones`) y se validó el `bloque_id` contra ese alcance en los tres handlers antes de leer o guardar nada. Verificado: la misma petición ahora da `404 Bloque no encontrado` (detalle) y `403 Este bloque ya no está disponible` (respuestas); se confirmó además que el acceso al bloque propio (Proyecto A) sigue funcionando, y que una sesión de Administrador (sin restricción de proyecto) sigue viendo y editando todo con normalidad.

### 3. [ALTA] IDOR: un coordinador podía editar o eliminar bloques, preguntas y casos de un proyecto fuera de su alcance

- **Dónde:** `handleBlock` (PUT/DELETE), `handleQuestion` (PUT/DELETE) y `handleCaso` (PUT/DELETE) en [handlers/contenido/contenido.js](handlers/contenido/contenido.js).
- **Causa:** los tres validaban el permiso de **rol** (`tieneAccion(..., BLOQUES_EDITAR)`, etc.) pero no el **alcance de proyecto** de la sesión sobre el recurso puntual que se está mutando — otra vez el mismo patrón que `handleBlockHabilitar` ya corregía para su propio endpoint, sin aplicarse a los endpoints "hermanos" de edición/eliminación completa.
- **Cómo se confirmó:** por revisión de código (no se creó una cuenta de coordinador restringida a un proyecto, según lo acordado). Un coordinador cuyo rol exige proyecto y solo tiene asignado el Proyecto A podía, conociendo o adivinando el id, hacer `PUT /api/blocks/<id de un bloque del Proyecto B>` o `DELETE /api/casos/<id>` y la operación se ejecutaba sin más validación que el permiso general del rol.
- **Estado:** **Corregido en este branch.** Antes de cualquier `UPDATE`/`DELETE`, cada handler ahora carga el `proyecto_id` real del recurso (del bloque directamente, o a través de su bloque padre para pregunta/caso) y lo valida contra `proyectosDeSesion(env, session)`; si no coincide, responde `404` (mismo criterio que el resto del sistema: no revela que el recurso existe). También se bloqueó mover un bloque a un `proyecto_id` fuera del alcance de la sesión vía el campo `proyecto_id` del PUT.

### 4. [MEDIA] Un coordinador podía crear contenido directamente en un proyecto fuera de su alcance

- **Dónde:** `handleBlocks`/`handleBlocksMasivo` (POST), `handleQuestions`/`handleQuestionsMasivo` (POST) y `handleCasos`/`handleCasosMasivo` (POST) en [handlers/contenido/contenido.js](handlers/contenido/contenido.js).
- **Causa:** estos endpoints verifican que el `proyecto_id`/`bloque_id` indicado **exista**, pero no que esté dentro del alcance de proyecto de la sesión — complemento del hallazgo 3 (ahí era mutar un recurso existente de otro proyecto; aquí es crear uno nuevo directamente en él).
- **Estado:** **Corregido en este branch.** Se agregó la misma validación de alcance (`proyectosDeSesion`) antes de insertar, tanto en la creación individual como en las 3 cargas masivas. Verificado que una sesión de Administrador (sin restricción) sigue pudiendo crear en cualquier proyecto.

### 5. [MEDIA] Faltaban cabeceras de seguridad HTTP básicas

- **Dónde:** todas las respuestas del sitio (`_worker.js` / `wrangler.toml`).
- **Causa:** ni las respuestas del API ni las páginas estáticas incluían `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy` ni `Strict-Transport-Security`. Además, por defecto Cloudflare sirve los archivos estáticos (incluyendo `/`, el login) sin pasar por el Worker, así que una cabecera agregada solo en `_worker.js` no llegaba a esas respuestas.
- **Estado:** **Corregido en este branch.** Se agregaron las 5 cabeceras a toda respuesta en `_worker.js` (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Strict-Transport-Security`, y una `Content-Security-Policy` que restringe scripts/estilos/imágenes/fuentes a `'self'` más los 2 CDN que ya usa la app — jsDelivr para Trix, cdnjs para xlsx/jsPDF — y bloquea objetos, `frame-ancestors` e iframes de terceros). Se cambió `run_worker_first` en `wrangler.toml` de `["/views/*"]` a `["/*"]` para que **toda** ruta (incluyendo el login y los archivos estáticos) pase por el Worker y reciba estas cabeceras. Verificado con `curl -I` en `/`, `/views/main/main.html`, `/api/me`, `/assets/app.css` y `/assets/app.js`: las 5 cabeceras están presentes y la app sigue sirviendo normalmente (login, CSS y JS cargan con `200`).
- **Nota pendiente (no es un fix, es una limitación aceptada):** la CSP incluye `'unsafe-inline'` en `script-src` porque 6 pantallas de Gestión (`gestion-bloques`, `gestion-casos`, `gestion-preguntas`, `gestion-proyectos`, `gestion-roles`, `gestion-usuarios`) seleccionan la fila de una tabla con atributos `onclick="..."` generados en el HTML en vez de `addEventListener`. Se revisó que esos atributos solo interpolan ids numéricos o claves internas (nunca texto libre del usuario), así que no hay inyección posible hoy — pero para poder quitar `'unsafe-inline'` (CSP realmente estricta) habría que refactorizar esas 6 pantallas a `addEventListener`, lo cual es un cambio de código más amplio que no se hizo por ser fuera del criterio de "ajuste acotado y de bajo riesgo".

### 6. [BAJA] Los parámetros de configuración SMTP eran legibles por cualquier usuario autenticado

- **Dónde:** `handleParametros` (GET) en [handlers/parametros/parametros.js](handlers/parametros/parametros.js).
- **Causa:** el endpoint ya ocultaba `smtp_password`, pero no `smtp_servidor`, `smtp_usuario`, `smtp_dominio`, `smtp_puerto` ni `smtp_requiere_ssl` — cualquier sesión válida (incluido un estudiante) podía leerlos con `GET /api/parametros`, aunque la pantalla que los usa es exclusiva de Administrador.
- **Estado:** **Corregido en este branch.** Esos 5 campos ahora solo se devuelven si la sesión tiene la acción `PARAMETROS_EDITAR`; `tiempo_inactividad` (el único parámetro que toda sesión necesita, para su temporizador de inactividad) se sigue devolviendo siempre. Se confirmó que el único consumidor de este endpoint en el frontend es la propia pantalla de Parámetros (solo accesible con ese permiso), así que no hay regresión funcional.

### 7. [Recomendación, sin corregir] Contraseña semilla de la cuenta `admin`

- **Dónde:** `schema/0000_schema.sql`, fila de `seguridad_usuario` con `login='admin'`.
- **Detalle:** el hash PBKDF2 ahí incluido corresponde a una contraseña fija de desarrollo, igual en cada ambiente que se levante desde este schema. Esto es normal y esperable para un schema de desarrollo/seed, pero **hay que confirmar con el dueño del producto** que en el ambiente de producción esa cuenta tiene (o va a tener antes de la auditoría del cliente) una contraseña propia, distinta de la semilla, y que el flujo de cambio forzado (`cambiar_contrasena`) se usó para forzarlo. No se investigó cómo se gestiona el ambiente de producción por no estar documentado en el repo; queda fuera de lo que este análisis de código puede confirmar por sí solo.

## Lo que ya estaba bien (verificado, no requirió cambios)

- **Contraseñas:** hash PBKDF2-SHA256 con 100 000 iteraciones y salt aleatorio por usuario (`handlers/lib.js`); política de complejidad (8+ caracteres, mayúscula, número, símbolo) al cambiar contraseña; nunca se devuelve el hash en ninguna respuesta del API (se revisaron todos los `SELECT`/`columnas()` que tocan `seguridad_usuario`).
- **Fuerza bruta de login:** ya existe un backoff progresivo por usuario (`esperaLoginPendiente`/`registrarIntentoFallido` en KV, `2^(intentos-1)` segundos tope 30s). Probado en vivo: al segundo intento fallido seguido ya responde `429` con el tiempo de espera restante.
- **Sesión:** cookie con `HttpOnly; Secure; SameSite=Strict`; el logout borra la sesión del lado servidor (KV), no solo la cookie del cliente; las llamadas al API usan `Authorization: Bearer` (no la cookie), así que no hay superficie de CSRF en las mutaciones — la cookie solo protege el acceso directo por URL a las páginas `/views/*.html`.
- **Inyección SQL:** no se encontró ningún `env.DB.prepare(...)` fuera de la capa `handlers/db/sql.js`, ni ninguna concatenación de variables dentro de una cadena SQL — todo el código pasa por `ConsultaSQL`/`insertar`/`actualizar`/`ejecutar`, que usan parámetros (`?`) en todos los casos revisados.
- **XSS:** se revisaron los usos de `innerHTML` en las ~20 vistas (`assets/views/*/*.js`); todo dato dinámico que puede contener texto libre del usuario (nombre, sugerencia, respuesta de caso, etc.) pasa por un `esc()` consistente. El único campo que acepta HTML enriquecido (`bloque_caso.detalle`, editado con Trix) se procesa con un sanitizador de lista blanca (`sanitizarContenidoCaso`) que solo permite `DIV/STRONG/B/UL/OL/LI/BR/P/EM/I` y elimina **todos** los atributos — se revisó su implementación y es correcta.
- **Exposición por el API:** se probaron varios endpoints (`/api/users`, `/api/projects`, `/api/me`) sin sesión — todos devuelven `401` uniforme sin filtrar nada. Los reportes (`handleDashboard`, `handleUsuariosPorProyecto`, `handleProgresoPorEstudiante`) sí acotan correctamente por `proyectosDeSesion()`.
- **Errores:** el `catch` global de `_worker.js` nunca filtra el mensaje real ni el stack trace — siempre responde `"Error interno del servidor"` genérico (el detalle solo va a `console.error`, visible nada más en los logs del Worker).
- **CORS:** `Access-Control-Allow-Origin` fijo a un dominio (configurable por `env.ALLOWED_ORIGIN`), nunca `*`, y sin `Access-Control-Allow-Credentials` — no hay combinación wildcard+credenciales.

## Verificación de limpieza

Al terminar, se borraron todos los datos de prueba (2 proyectos, 2 bloques, 1 caso, 2 preguntas, el usuario `audit_test_student` y su asignación de proyecto, y la opción de menú de prueba) y se confirmó con una consulta de conteo sobre la base D1 local que las 6 tablas tocadas quedaron en 0 filas de prueba. Las 2 sesiones de KV usadas para las pruebas (`AUDITTESTTOKEN123`, `ADMINTESTTOKEN`) también se eliminaron. El servidor `wrangler dev` levantado para esta auditoría se detuvo al finalizar.

## Para mañana

Lo más importante que el dueño del producto debería poder responderle al cliente ya mismo:

1. **Dos vulnerabilidades críticas de control de acceso (IDOR) ya corregidas en este branch**, confirmadas explotando la app en vivo contra un servidor local: un estudiante sin ningún permiso podía desactivar el menú de Seguridad para todo el mundo, y ver/responder evaluaciones de proyectos ajenos. Ambas quedaron arregladas y verificadas; faltaba aplicarlas de forma sistemática en varios endpoints "hermanos" de otros ya corregidos antes (ver hallazgos 3 y 4).
2. **Las cabeceras de seguridad HTTP estándar (CSP, X-Frame-Options, HSTS, etc.) ya están presentes en todo el sitio**, algo que una auditoría externa básica revisa de inmediato (herramientas como securityheaders.com lo detectan en segundos).
3. **La política de contraseñas, el hashing (PBKDF2) y el backoff contra fuerza bruta en login ya eran adecuados** antes de esta revisión — no se encontró nada que corregir ahí.
4. **Falta confirmar la contraseña de la cuenta `admin` en producción** (hallazgo 7): hay que verificar que no sea la semilla de desarrollo antes de la revisión del cliente.
5. **Esta auditoría es de código de aplicación, no de infraestructura**: no cubre configuración de Cloudflare (WAF, rate limiting de borde, certificados) — eso debe confirmarse por separado si el cliente lo pregunta.
