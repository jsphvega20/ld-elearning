-- Esquema completo y datos semilla de la D1 (LD-DB-elearning) para la versión
-- 1 del sistema, consolidados en un único archivo (prefijo 0000): primero
-- crea todas las tablas desde cero, luego inserta los datos base. Reemplaza a
-- schema.sql, 0006_tabla_correo_enviado.sql, schema/migrations/
-- 001_check_longitud_campos.sql y 0001_seed_datos.sql (consolidados aquí);
-- esos archivos ya no existen, su contenido quedó integrado en este.
--
-- Todavía no hay un esquema de migraciones versionado (eso es trabajo de una
-- futura versión 2). Mientras se siga construyendo la versión 1, cualquier
-- cambio de estructura o de datos semilla se hace directamente aquí.

CREATE TABLE "proyecto" (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre          TEXT    NOT NULL CHECK (length(nombre) <= 50),
  descripcion     TEXT    NOT NULL DEFAULT '' CHECK (length(descripcion) <= 200),
  activo          INTEGER NOT NULL DEFAULT 1,
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);

CREATE UNIQUE INDEX idx_proyecto_nombre_nocase ON proyecto(nombre COLLATE NOCASE);

CREATE TABLE "seguridad_rol" (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre            TEXT    NOT NULL UNIQUE CHECK (length(nombre) <= 50),
  activo            INTEGER NOT NULL DEFAULT 1,
  requiere_proyecto INTEGER NOT NULL DEFAULT 1,
  padre_id          INTEGER REFERENCES seguridad_rol(id),
  creado_en         TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por        TEXT    NOT NULL DEFAULT 'system',
  actualizado_en    TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por   TEXT    NOT NULL DEFAULT 'system'
);

CREATE UNIQUE INDEX idx_rol_nombre_nocase ON seguridad_rol(nombre COLLATE NOCASE);
CREATE INDEX idx_seguridad_rol_padre_id ON seguridad_rol(padre_id);

CREATE TABLE "seguridad_usuario" (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre              TEXT    NOT NULL CHECK (length(nombre) <= 50),
  apellido1           TEXT    NOT NULL DEFAULT '' CHECK (length(apellido1) <= 50),
  apellido2           TEXT    NOT NULL DEFAULT '' CHECK (length(apellido2) <= 50),
  login               TEXT    UNIQUE CHECK (login IS NULL OR length(login) <= 20),
  correo              TEXT    UNIQUE CHECK (correo IS NULL OR length(correo) <= 150),
  password            TEXT    NOT NULL,
  rol_id              INTEGER REFERENCES seguridad_rol(id),
  es_coordinador      INTEGER NOT NULL DEFAULT 1,
  es_estudiante       INTEGER NOT NULL DEFAULT 0,
  activo              INTEGER NOT NULL DEFAULT 1,
  cambiar_contrasena  INTEGER NOT NULL DEFAULT 1,
  creado_en           TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por          TEXT    NOT NULL DEFAULT 'system',
  actualizado_en      TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por     TEXT    NOT NULL DEFAULT 'system'
);

CREATE INDEX idx_seguridad_usuario_rol_id ON seguridad_usuario(rol_id);
-- login/correo ya son UNIQUE (sensible a mayusculas); estos indices agregan
-- unicidad sin importar mayusculas/minusculas, igual que proyecto.nombre y
-- seguridad_rol.nombre.
CREATE UNIQUE INDEX idx_seguridad_usuario_login_nocase ON seguridad_usuario(login COLLATE NOCASE);
CREATE UNIQUE INDEX idx_seguridad_usuario_correo_nocase ON seguridad_usuario(correo COLLATE NOCASE);

-- Proyectos asignados directamente a un usuario (pestaña "Proyectos" en
-- Usuarios, habilitada solo si es_estudiante = 1; al pasar a 0 se borran
-- todas las filas de ese usuario). Independiente de seguridad_rol_x_proyecto
-- (que es el alcance de un rol de staff, no de un estudiante).
CREATE TABLE seguridad_usuario_x_proyecto (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    usuario_id  INTEGER NOT NULL REFERENCES seguridad_usuario(id),
    proyecto_id INTEGER NOT NULL REFERENCES proyecto(id),
    creado_en   TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por  TEXT    NOT NULL DEFAULT 'system',
    UNIQUE(usuario_id, proyecto_id)
);

-- Proyectos asignados a un rol (pestaña "Proyectos" en Roles). Solo aplica
-- cuando el rol tiene requiere_proyecto = 1; al pasar a 0 se borran todas las
-- filas de ese rol.
CREATE TABLE seguridad_rol_x_proyecto (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    rol_id      INTEGER NOT NULL REFERENCES seguridad_rol(id),
    proyecto_id INTEGER NOT NULL REFERENCES proyecto(id),
    creado_en   TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por  TEXT    NOT NULL DEFAULT 'system',
    UNIQUE(rol_id, proyecto_id)
);

-- Agrupaciones de bloques dentro de un proyecto (pestaña "Grupo" en Gestión
-- de Proyectos). Un bloque puede pertenecer a un grupo de su mismo proyecto;
-- no se puede eliminar un grupo que ya tenga bloques asignados.
CREATE TABLE grupo (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  proyecto_id     INTEGER NOT NULL REFERENCES proyecto(id),
  nombre          TEXT    NOT NULL CHECK (length(nombre) <= 100),
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);

CREATE UNIQUE INDEX idx_grupo_proyecto_nombre_nocase ON grupo(proyecto_id, nombre COLLATE NOCASE);

CREATE TABLE bloque (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo          TEXT    NOT NULL CHECK (length(titulo) <= 100),
  grupo_id        INTEGER REFERENCES grupo(id),
  orden           INTEGER NOT NULL DEFAULT 0,
  activo          INTEGER NOT NULL DEFAULT 1,
  -- Controla si el bloque ya es visible/accesible en Asignaciones (tanto la
  -- pantalla real del estudiante como la vista de solo lectura del
  -- coordinador): arranca en 0 para todos, y se habilita desde "Control de
  -- Bloques" cuando corresponda, sin importar el usuario o rol asignado.
  habilitado      INTEGER NOT NULL DEFAULT 0,
  proyecto_id     INTEGER,
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);

CREATE INDEX idx_bloque_proyecto_id ON bloque(proyecto_id);
CREATE INDEX idx_bloque_grupo_id ON bloque(grupo_id);

-- escala_max solo aplica al tipo 'estrella': cuantos niveles tiene la escala
-- de calificacion (3 a 10, 1 siempre es el minimo); se ignora en los demas tipos.
CREATE TABLE bloque_pregunta (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  bloque_id       INTEGER NOT NULL,
  tipo            TEXT    NOT NULL DEFAULT 'opcion_multiple',
  pregunta        TEXT    NOT NULL CHECK (length(pregunta) <= 250),
  opciones        TEXT    NOT NULL DEFAULT '[]',
  respuesta       INTEGER NOT NULL DEFAULT 0,
  detalle         TEXT    NOT NULL DEFAULT '' CHECK (length(detalle) <= 500),
  escala_max      INTEGER NOT NULL DEFAULT 5,
  orden           INTEGER NOT NULL DEFAULT 0,
  activo          INTEGER NOT NULL DEFAULT 1,
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);

CREATE INDEX idx_bloque_pregunta_bloque_id ON bloque_pregunta(bloque_id);

CREATE TABLE bloque_caso (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  bloque_id       INTEGER REFERENCES bloque(id),
  titulo          TEXT    NOT NULL CHECK (length(titulo) <= 150),
  subtitulo       TEXT    NOT NULL DEFAULT '' CHECK (length(subtitulo) <= 150),
  contexto        TEXT    NOT NULL DEFAULT '' CHECK (length(contexto) <= 400),
  detalle         TEXT    NOT NULL DEFAULT '',
  reflexion       TEXT    NOT NULL DEFAULT '' CHECK (length(reflexion) <= 250),
  orden           INTEGER NOT NULL DEFAULT 0,
  activo          INTEGER NOT NULL DEFAULT 1,
  tiempo          INTEGER NOT NULL DEFAULT 0,
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);

CREATE INDEX idx_bloque_caso_bloque_id ON bloque_caso(bloque_id);

-- `clave` es el identificador estable de cada opción de menú (ej. 'SEG_USR'):
-- el codigo (handlers/seguridad/seguridad.js, assets/views/*) la usa en vez del
-- `id` autoincremental, que cambia si la tabla se reordena o se reconstruye.
CREATE TABLE "seguridad_menu" (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    padre_id   INTEGER REFERENCES "seguridad_menu"(id),
    nombre     TEXT    NOT NULL,
    icono      TEXT,
    ruta       TEXT,
    orden      INTEGER NOT NULL DEFAULT 0,
    clave      TEXT    UNIQUE,
    activo     INTEGER NOT NULL DEFAULT 1,
    creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por TEXT    NOT NULL DEFAULT 'system'
);

CREATE TABLE seguridad_menu_x_rol (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    rol_id     INTEGER NOT NULL REFERENCES seguridad_rol(id),
    opcion_id  INTEGER NOT NULL REFERENCES seguridad_menu(id),
    creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por TEXT    NOT NULL DEFAULT 'system',
    UNIQUE(rol_id, opcion_id)
);

-- Catálogo de acciones (botones) dentro de una opción de menú: Crear/Editar/
-- Eliminar/Carga masiva/Opciones de menú, según la ventana. `clave` (ej.
-- 'SEG_USR_CREAR') es el identificador estable que usa el código
-- (ver ACCION_ID en handlers/seguridad/seguridad.js); el `id` autoincremental
-- puede cambiar si la tabla se reordena o se reconstruye.
CREATE TABLE seguridad_menu_accion (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    opcion_id  INTEGER NOT NULL REFERENCES seguridad_menu(id),
    nombre     TEXT    NOT NULL,
    clave      TEXT    UNIQUE,
    activo     INTEGER NOT NULL DEFAULT 1,
    creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por TEXT    NOT NULL DEFAULT 'system'
);

-- Qué roles tienen otorgada cada acción.
CREATE TABLE seguridad_menu_accion_x_rol (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    rol_id     INTEGER NOT NULL REFERENCES seguridad_rol(id),
    opcion_id  INTEGER NOT NULL REFERENCES seguridad_menu(id),
    accion_id  INTEGER NOT NULL REFERENCES seguridad_menu_accion(id),
    creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por TEXT    NOT NULL DEFAULT 'system',
    UNIQUE(rol_id, accion_id)
);

CREATE TABLE parametro (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  parametro_nombre TEXT    NOT NULL UNIQUE,
  parametro_valor  TEXT    NOT NULL DEFAULT '',
  actualizado_en   TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por  TEXT    NOT NULL DEFAULT 'system'
);

-- Sugerencias enviadas desde el botón global (sin seguridad), revisadas en el Monitor de Sugerencias.
CREATE TABLE sugerencia (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  login      TEXT    NOT NULL,
  comentario TEXT    NOT NULL CHECK (length(comentario) <= 2000),
  atendido   INTEGER NOT NULL DEFAULT 0,
  creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours'))
);

-- Respuesta de un usuario a un caso de un bloque: una sola oportunidad (no se
-- controlan intentos), por eso UNIQUE(usuario_id, caso_id) sin tabla de intento.
CREATE TABLE bloque_caso_respuesta (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  caso_id    INTEGER NOT NULL,
  respuesta  TEXT    NOT NULL,
  creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  UNIQUE(usuario_id, caso_id)
);

-- Respuesta de un usuario a una pregunta de un bloque: misma idea, una sola
-- oportunidad por pregunta, guardada directamente por usuario_id (ya no por
-- un intento_id intermedio).
CREATE TABLE bloque_pregunta_respuesta (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id  INTEGER NOT NULL,
  pregunta_id INTEGER NOT NULL,
  respuesta   TEXT    NOT NULL,
  correcto    INTEGER NOT NULL DEFAULT 0,
  creado_en   TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  UNIQUE(usuario_id, pregunta_id)
);

-- Bitácora de cada intento de envío de correo (handlers/correo/correo.js).
-- Todavía sin pantalla ni menú propio: el handler existe como cascarón, no
-- está conectado a ninguna ruta de _worker.js todavía.
CREATE TABLE correo_enviado (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  destinatario TEXT    NOT NULL,
  asunto       TEXT    NOT NULL DEFAULT '',
  cuerpo       TEXT    NOT NULL DEFAULT '',
  estado       TEXT    NOT NULL DEFAULT 'pendiente',
  error        TEXT,
  enviado_en   TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  enviado_por  TEXT    NOT NULL DEFAULT ''
);

-- ==========================================================================
-- Datos semilla: estado inicial de la base (roles, usuario admin, menu,
-- acciones y permisos). Antes vivia en schema/0001_seed_datos.sql.
-- ==========================================================================

-- parametro: configuracion global del sistema (sin dependencias de otras tablas)
INSERT INTO parametro (parametro_nombre, parametro_valor, actualizado_en, actualizado_por) VALUES
('tiempo_inactividad',  '99', '1900-01-01 00:00:00', 'system'),
('smtp_servidor',       '',   '1900-01-01 00:00:00', 'system'),
('smtp_usuario',        '',   '1900-01-01 00:00:00', 'system'),
('smtp_dominio',        '',   '1900-01-01 00:00:00', 'system'),
('smtp_puerto',         '',   '1900-01-01 00:00:00', 'system'),
('smtp_requiere_ssl',   '0',  '1900-01-01 00:00:00', 'system');

-- seguridad_rol: solo el rol real id = 1 (Administrador, sin padre).
INSERT INTO seguridad_rol (id, nombre, activo, requiere_proyecto, padre_id, creado_en, creado_por, actualizado_en, actualizado_por) VALUES
(1, 'Administrador', 1, 0, NULL, '1900-01-01 00:00:00', 'system', '1900-01-01 00:00:00', 'system');

-- seguridad_usuario: solo la cuenta real id = 1 (Administrador / admin).
-- Depende de seguridad_rol (bloque anterior). Password generico "admin" a
-- proposito: cambiar_contrasena = 1 obliga a cambiarlo en el primer ingreso,
-- asi ningun ambiente nuevo queda con una contrasena real conocida en el repo.
INSERT INTO seguridad_usuario (id, nombre, apellido1, apellido2, login, correo, password, rol_id, es_coordinador, es_estudiante, activo, cambiar_contrasena, creado_en, creado_por, actualizado_en, actualizado_por) VALUES
(1, 'Administrador', 'Logical', 'Data', 'admin', '', 'pbkdf2:1pCHE7miyNXJ7ywa+e7pDw==:TUDls7hIgzk6UY8Iw2jfiGnaP7njsG9H5yFBevGqtko=', 1, 1, 0, 1, 1, '1900-01-01 00:00:00', 'system', '1900-01-01 00:00:00', 'system');

-- seguridad_menu: catalogo completo (20 opciones), reordenado por grupo padre-hijos.
-- Orden de IDs por grupo: Seguridad, Catalogo, Generales, Evaluaciones, Monitores,
-- Reportes. La columna `orden` (orden de despliegue del menu) se mantiene como
-- estaba: Catalogo=1, Evaluaciones=2, Reportes=3, Seguridad=4, Generales=5, Monitores=6.
-- `clave` es el identificador estable (ver ACCION_ID en seguridad.js): nunca
-- cambia aunque el `id` se reordene o se reconstruya la tabla. Abreviada
-- (maximo ~9 caracteres aqui) a pedido: se lee bien sin ser un parrafo.
INSERT INTO seguridad_menu (id, padre_id, nombre, icono, ruta, orden, clave, activo, creado_en, creado_por) VALUES
(1,  NULL, 'Seguridad',              '/assets/icons/shield.svg',     '',                                               4, 'SEG',       1, '1900-01-01 00:00:00', 'system'),
(2,  1,    'Roles',                  '/assets/icons/shield.svg',     '/views/gestion-roles/gestion-roles.html',       1, 'SEG_ROL',   1, '1900-01-01 00:00:00', 'system'),
(3,  1,    'Usuarios',               '/assets/icons/users.svg',      '/views/gestion-usuarios/gestion-usuarios.html', 2, 'SEG_USR',   1, '1900-01-01 00:00:00', 'system'),
(4,  NULL, 'Catálogo',               '/assets/icons/book.svg',       '',                                               1, 'CAT',       1, '1900-01-01 00:00:00', 'system'),
(5,  4,    'Proyectos',              '/assets/icons/project.svg',    '/views/gestion-proyectos/gestion-proyectos.html', 1, 'CAT_PROY', 1, '1900-01-01 00:00:00', 'system'),
(6,  4,    'Bloques',                '/assets/icons/book.svg',       '/views/gestion-bloques/gestion-bloques.html',   2, 'CAT_BLQ',   1, '1900-01-01 00:00:00', 'system'),
(7,  4,    'Preguntas',              '/assets/icons/help.svg',       '/views/gestion-preguntas/gestion-preguntas.html', 3, 'CAT_PREG', 1, '1900-01-01 00:00:00', 'system'),
(8,  4,    'Casos',                  '/assets/icons/file.svg',       '/views/gestion-casos/gestion-casos.html',       4, 'CAT_CASO',  1, '1900-01-01 00:00:00', 'system'),
(9,  NULL, 'Generales',              '/assets/icons/settings.svg',   '',                                               5, 'GEN',       1, '1900-01-01 00:00:00', 'system'),
(10, 9,    'Parámetros',             '/assets/icons/settings.svg',   '/views/parametros/parametros.html',             1, 'GEN_PARAM', 1, '1900-01-01 00:00:00', 'system'),
(11, NULL, 'Evaluaciones',           '/assets/icons/clipboard.svg',  '',                                               2, 'EVAL',      1, '1900-01-01 00:00:00', 'system'),
(12, 11,   'Control de Asignaciones', '/assets/icons/clipboard.svg',  '/views/evaluaciones/asignaciones.html',        1, 'EVAL_ASIG', 1, '1900-01-01 00:00:00', 'system'),
(21, 11,   'Control de Bloques',     '/assets/icons/shield.svg',     '/views/control-bloques/control-bloques.html',   2, 'EVAL_CTRL', 1, '1900-01-01 00:00:00', 'system'),
(13, NULL, 'Monitores',              '/assets/icons/activity.svg',   '',                                               6, 'MON',       1, '1900-01-01 00:00:00', 'system'),
(14, 13,   'Monitor de Sugerencias', '/assets/icons/sugerencia.svg', '/views/sugerencias/monitor-sugerencias.html',   1, 'MON_SUG',   1, '1900-01-01 00:00:00', 'system'),
(15, 13,   'Monitor de Respuestas',  '/assets/icons/activity.svg',   '/views/respuestas/monitor-respuestas.html',     2, 'MON_RESP',  1, '1900-01-01 00:00:00', 'system'),
(16, NULL, 'Reportes',               '/assets/icons/chart.svg',      '',                                               3, 'REP',       1, '1900-01-01 00:00:00', 'system'),
(17, 16,   'Dashboard',              '/assets/icons/chart.svg',      '/views/reportes/dashboard.html',                 1, 'REP_DASH',  1, '1900-01-01 00:00:00', 'system'),
(19, 16,   'Progreso por Estudiante', '/assets/icons/activity.svg',  '/views/reportes/progreso-estudiantes.html',     2, 'REP_PROG',  1, '1900-01-01 00:00:00', 'system'),
(20, 16,   'Usuarios por Proyecto',  '/assets/icons/users.svg',      '/views/reportes/usuarios-por-proyecto.html',    3, 'REP_UXP',   1, '1900-01-01 00:00:00', 'system');

-- seguridad_menu_accion: catalogo completo de acciones (28), ordenado por
-- opcion_id (quedaba desordenado: 5,2,3,6,7,8,3,10,14,3,15 por el orden
-- historico de creacion). Depende de seguridad_menu (bloque anterior).
-- `clave` = <clave de la opcion>_<accion abreviada>, maximo 14 caracteres.
INSERT INTO seguridad_menu_accion (id, opcion_id, nombre, clave, activo, creado_en, creado_por) VALUES
(1,  2,  'Crear Rol',             'SEG_ROL_CREAR',   1, '1900-01-01 00:00:00', 'system'),
(2,  2,  'Editar Rol',            'SEG_ROL_EDIT',    1, '1900-01-01 00:00:00', 'system'),
(3,  2,  'Eliminar Rol',          'SEG_ROL_ELIM',    1, '1900-01-01 00:00:00', 'system'),
(4,  2,  'Opciones de menú',      'SEG_ROL_MENU',    1, '1900-01-01 00:00:00', 'system'),
(5,  3,  'Crear Usuario',         'SEG_USR_CREAR',   1, '1900-01-01 00:00:00', 'system'),
(6,  3,  'Editar Usuario',        'SEG_USR_EDIT',    1, '1900-01-01 00:00:00', 'system'),
(7,  3,  'Eliminar Usuario',      'SEG_USR_ELIM',    1, '1900-01-01 00:00:00', 'system'),
(8,  3,  'Carga masiva Usuarios', 'SEG_USR_CARGA',   1, '1900-01-01 00:00:00', 'system'),
(9,  3,  'Reiniciar contraseña',  'SEG_USR_RESET',   1, '1900-01-01 00:00:00', 'system'),
(11, 5,  'Crear Proyecto',        'CAT_PROY_CREAR',  1, '1900-01-01 00:00:00', 'system'),
(12, 5,  'Editar Proyecto',       'CAT_PROY_EDIT',   1, '1900-01-01 00:00:00', 'system'),
(13, 5,  'Eliminar Proyecto',     'CAT_PROY_ELIM',   1, '1900-01-01 00:00:00', 'system'),
(14, 6,  'Crear Bloque',          'CAT_BLQ_CREAR',   1, '1900-01-01 00:00:00', 'system'),
(15, 6,  'Editar Bloque',         'CAT_BLQ_EDIT',    1, '1900-01-01 00:00:00', 'system'),
(16, 6,  'Eliminar Bloque',       'CAT_BLQ_ELIM',    1, '1900-01-01 00:00:00', 'system'),
(17, 6,  'Carga masiva Bloques',  'CAT_BLQ_CARGA',   1, '1900-01-01 00:00:00', 'system'),
(18, 7,  'Crear Pregunta',        'CAT_PREG_CREAR',  1, '1900-01-01 00:00:00', 'system'),
(19, 7,  'Editar Pregunta',       'CAT_PREG_EDIT',   1, '1900-01-01 00:00:00', 'system'),
(20, 7,  'Eliminar Pregunta',     'CAT_PREG_ELIM',   1, '1900-01-01 00:00:00', 'system'),
(21, 7,  'Carga masiva Preguntas','CAT_PREG_CARGA',  1, '1900-01-01 00:00:00', 'system'),
(22, 8,  'Crear Caso',            'CAT_CASO_CREAR',  1, '1900-01-01 00:00:00', 'system'),
(23, 8,  'Editar Caso',           'CAT_CASO_EDIT',   1, '1900-01-01 00:00:00', 'system'),
(24, 8,  'Eliminar Caso',         'CAT_CASO_ELIM',   1, '1900-01-01 00:00:00', 'system'),
(25, 8,  'Carga masiva Casos',    'CAT_CASO_CARGA',  1, '1900-01-01 00:00:00', 'system'),
(26, 10, 'Editar Parámetros',     'GEN_PARAM_EDIT',  1, '1900-01-01 00:00:00', 'system'),
(27, 14, 'Atender',               'MON_SUG_ATEND',   1, '1900-01-01 00:00:00', 'system'),
(28, 15, 'Reiniciar',             'MON_RESP_REIN',   1, '1900-01-01 00:00:00', 'system');

-- seguridad_menu_x_rol: opciones de menu visibles por rol, solo rol_id = 1 (Administrador).
-- Depende de seguridad_rol y seguridad_menu (bloques anteriores).
INSERT INTO seguridad_menu_x_rol (rol_id, opcion_id, creado_en, creado_por) VALUES
(1, 2,  '1900-01-01 00:00:00', 'system'),
(1, 3,  '1900-01-01 00:00:00', 'system'),
(1, 5,  '1900-01-01 00:00:00', 'system'),
(1, 6,  '1900-01-01 00:00:00', 'system'),
(1, 7,  '1900-01-01 00:00:00', 'system'),
(1, 8,  '1900-01-01 00:00:00', 'system'),
(1, 10, '1900-01-01 00:00:00', 'system'),
(1, 12, '1900-01-01 00:00:00', 'system'),
(1, 14, '1900-01-01 00:00:00', 'system'),
(1, 15, '1900-01-01 00:00:00', 'system'),
(1, 17, '1900-01-01 00:00:00', 'system'),
(1, 19, '1900-01-01 00:00:00', 'system'),
(1, 20, '1900-01-01 00:00:00', 'system');

-- seguridad_menu_accion_x_rol: permisos de accion por rol, solo rol_id = 1 (Administrador).
-- Depende de seguridad_rol, seguridad_menu y seguridad_menu_accion (bloques anteriores).
INSERT INTO seguridad_menu_accion_x_rol (rol_id, opcion_id, accion_id, creado_en, creado_por) VALUES
(1, 2,  1,  '1900-01-01 00:00:00', 'system'),
(1, 2,  2,  '1900-01-01 00:00:00', 'system'),
(1, 2,  3,  '1900-01-01 00:00:00', 'system'),
(1, 2,  4,  '1900-01-01 00:00:00', 'system'),
(1, 3,  5,  '1900-01-01 00:00:00', 'system'),
(1, 3,  6,  '1900-01-01 00:00:00', 'system'),
(1, 3,  7,  '1900-01-01 00:00:00', 'system'),
(1, 3,  8,  '1900-01-01 00:00:00', 'system'),
(1, 3,  9,  '1900-01-01 00:00:00', 'system'),
(1, 5,  11, '1900-01-01 00:00:00', 'system'),
(1, 5,  12, '1900-01-01 00:00:00', 'system'),
(1, 5,  13, '1900-01-01 00:00:00', 'system'),
(1, 6,  14, '1900-01-01 00:00:00', 'system'),
(1, 6,  15, '1900-01-01 00:00:00', 'system'),
(1, 6,  16, '1900-01-01 00:00:00', 'system'),
(1, 6,  17, '1900-01-01 00:00:00', 'system'),
(1, 7,  18, '1900-01-01 00:00:00', 'system'),
(1, 7,  19, '1900-01-01 00:00:00', 'system'),
(1, 7,  20, '1900-01-01 00:00:00', 'system'),
(1, 7,  21, '1900-01-01 00:00:00', 'system'),
(1, 8,  22, '1900-01-01 00:00:00', 'system'),
(1, 8,  23, '1900-01-01 00:00:00', 'system'),
(1, 8,  24, '1900-01-01 00:00:00', 'system'),
(1, 8,  25, '1900-01-01 00:00:00', 'system'),
(1, 10, 26, '1900-01-01 00:00:00', 'system'),
(1, 14, 27, '1900-01-01 00:00:00', 'system'),
(1, 15, 28, '1900-01-01 00:00:00', 'system');
