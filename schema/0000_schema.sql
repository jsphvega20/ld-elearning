-- Esquema completo de la D1 (LD-DB-elearning) para la versión 1 del sistema.
-- Este archivo es siempre el primero en ejecutarse (prefijo 0000): crea todas
-- las tablas desde cero. Reemplaza a schema.sql, 0006_tabla_correo_enviado.sql
-- y schema/migrations/001_check_longitud_campos.sql (consolidados aquí); esos
-- tres archivos ya no existen, su contenido quedó integrado en este.
--
-- Todavía no hay un esquema de migraciones versionado (eso es trabajo de una
-- futura versión 2). Mientras se siga construyendo la versión 1, cualquier
-- cambio de estructura se hace directamente aquí.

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
