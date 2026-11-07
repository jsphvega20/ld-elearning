-- Snapshot del esquema real de la D1 (LD-DB-elearning), tomado por consulta directa
-- a sqlite_master. Es material de referencia para reconstruir una base nueva desde
-- cero; no se re-ejecuta contra la base real (ya existe). Cambios de esquema futuros
-- van como archivos nuevos en schema/migrations/.

CREATE TABLE "proyecto" (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre      TEXT    NOT NULL,
  descripcion TEXT    NOT NULL DEFAULT '',
  creado_en   TEXT    NOT NULL DEFAULT (datetime('now')),
  activo INTEGER NOT NULL DEFAULT 1,
  actualizado_en TEXT NOT NULL DEFAULT '',
  creado_por TEXT NOT NULL DEFAULT '',
  actualizado_por TEXT NOT NULL DEFAULT ''
);

CREATE TABLE "seguridad_rol" (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre         TEXT    NOT NULL UNIQUE,
  activo         INTEGER NOT NULL DEFAULT 1,
  creado_en      TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_en TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por TEXT NOT NULL DEFAULT '',
  actualizado_por TEXT NOT NULL DEFAULT '',
  requiere_proyecto INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE "seguridad_usuario" (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre         TEXT    NOT NULL,
  correo         TEXT,
  login          TEXT,
  password_hash  TEXT    NOT NULL,
  proyecto_id    INTEGER,
  activo         INTEGER NOT NULL DEFAULT 1,
  primer_ingreso INTEGER NOT NULL DEFAULT 1,
  creado_en      TEXT    NOT NULL DEFAULT (datetime('now')),
  actualizado_en TEXT    NOT NULL DEFAULT (datetime('now')),
  rol_id INTEGER REFERENCES "seguridad_rol"(id),
  creado_por TEXT NOT NULL DEFAULT '',
  actualizado_por TEXT NOT NULL DEFAULT '',
  apellido TEXT NOT NULL DEFAULT ''
);

CREATE TABLE "bloque" (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo      TEXT    NOT NULL,
  descripcion TEXT    NOT NULL DEFAULT '',
  orden       INTEGER NOT NULL DEFAULT 0,
  activo INTEGER NOT NULL DEFAULT 1,
  actualizado_en TEXT NOT NULL DEFAULT '',
  proyecto_id INTEGER,
  creado_en TEXT NOT NULL DEFAULT '',
  creado_por TEXT NOT NULL DEFAULT '',
  actualizado_por TEXT NOT NULL DEFAULT ''
);

CREATE TABLE "bloque_pregunta" (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  bloque_id          INTEGER NOT NULL,
  texto              TEXT    NOT NULL,
  tipo               TEXT    NOT NULL DEFAULT 'opcion_multiple',
  opciones           TEXT    NOT NULL DEFAULT '[]',
  respuesta_correcta INTEGER NOT NULL DEFAULT 0,
  explicacion        TEXT    NOT NULL DEFAULT '',
  orden              INTEGER NOT NULL DEFAULT 0,
  activo             INTEGER NOT NULL DEFAULT 1,
  creado_en          TEXT    NOT NULL DEFAULT '',
  creado_por         TEXT    NOT NULL DEFAULT '',
  actualizado_en     TEXT    NOT NULL DEFAULT '',
  actualizado_por    TEXT    NOT NULL DEFAULT ''
);

CREATE TABLE "bloque_caso" (
    id            INTEGER  PRIMARY KEY AUTOINCREMENT,
    bloque_id     INTEGER  REFERENCES bloque(id),
    titulo        TEXT     NOT NULL,
    contexto      TEXT     NOT NULL DEFAULT '',
    contenido     TEXT     NOT NULL DEFAULT '',
    orden         INTEGER  NOT NULL DEFAULT 0,
    activo        INTEGER  NOT NULL DEFAULT 1,
    actualizado_en TEXT,
    tiempo_min INTEGER NOT NULL DEFAULT 0,
    pregunta_final TEXT NOT NULL DEFAULT '',
    creado_en TEXT NOT NULL DEFAULT '',
    creado_por TEXT NOT NULL DEFAULT '',
    actualizado_por TEXT NOT NULL DEFAULT '',
    subtitulo TEXT NOT NULL DEFAULT ''
);

CREATE TABLE bloque_caso_respuesta (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  caso_id INTEGER NOT NULL,
  respuesta TEXT NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT (datetime('now', '-6 hours')),
  UNIQUE(usuario_id, caso_id)
);

CREATE TABLE "bloque_progreso" (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id    INTEGER NOT NULL,
  pregunta_id   INTEGER NOT NULL,
  respuesta     TEXT,
  correcto      INTEGER NOT NULL DEFAULT 0,
  intentos      INTEGER NOT NULL DEFAULT 0,
  completado_en TEXT,
  UNIQUE(usuario_id, pregunta_id)
);

CREATE TABLE bloque_quiz_intento (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL,
  bloque_id INTEGER NOT NULL,
  correctas INTEGER NOT NULL,
  total INTEGER NOT NULL,
  nota REAL NOT NULL,
  creado_en DATETIME NOT NULL DEFAULT (datetime('now', '-6 hours')),
  UNIQUE(usuario_id, bloque_id)
);

CREATE TABLE bloque_quiz_respuesta (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  intento_id INTEGER NOT NULL,
  pregunta_id INTEGER NOT NULL,
  respuesta_dada TEXT NOT NULL,
  correcto INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE "seguridad_menu" (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    padre_id  INTEGER REFERENCES "seguridad_menu"(id),
    nombre    TEXT    NOT NULL,
    icono     TEXT    NOT NULL DEFAULT '',
    ruta      TEXT    NOT NULL DEFAULT '',
    orden     INTEGER NOT NULL DEFAULT 0,
    activo    INTEGER NOT NULL DEFAULT 1,
    creado_en TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por TEXT   NOT NULL DEFAULT ''
);

CREATE TABLE "seguridad_menu_x_rol" (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    rol_id     INTEGER NOT NULL REFERENCES "seguridad_rol"(id),
    opcion_id  INTEGER NOT NULL REFERENCES "seguridad_menu"(id),
    creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
    creado_por TEXT    NOT NULL DEFAULT '',
    UNIQUE(rol_id, opcion_id)
);
