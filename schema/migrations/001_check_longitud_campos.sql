-- Agrega limites de longitud (CHECK) a nivel de base de datos para que
-- coincidan con los limites ya existentes en frontend (maxlength) y backend
-- (validarTexto/validarCorreo en handlers/lib.js). SQLite no soporta
-- ALTER TABLE ... ADD CONSTRAINT, asi que cada tabla se reconstruye:
-- se respalda en una tabla temporal, se borra la original, se recrea con
-- el mismo nombre (ya con el CHECK) y se restauran los datos.
--
-- No se usa el patron CREATE _new + ALTER TABLE RENAME TO: en el D1 local
-- (wrangler/miniflare) un RENAME combinado con PRAGMA defer_foreign_keys
-- hace crashear el motor ("internal error"), verificado con pruebas
-- aisladas. El patron de respaldo + recreate evita el RENAME por completo
-- y funciona igual en ambos lados.
--
-- IMPORTANTE para re-ejecutar esto (restaurar una base nueva, otro
-- ambiente, etc.): contra D1 remoto, correr los 7 bloques (uno por tabla)
-- en llamadas separadas de `wrangler d1 execute --file=...`, NO los 45
-- statements juntos en un solo archivo. Juntos fallan con
-- "FOREIGN KEY constraint failed" aunque cada bloque, por separado, pasa
-- limpio (se repitio el intento combinado 2 veces y fallo ambas; cada
-- bloque aislado funciono a la primera). Local (--local) si tolera el
-- archivo completo de una sola vez. Verificado tabla por tabla en
-- produccion: conteos de filas y PRAGMA foreign_key_check limpios
-- despues de cada bloque.
--
-- Se verifico antes (local y produccion) que ninguna fila viola estos
-- limites, asi que la copia de datos no falla.
--
-- Quedan fuera de esta migracion (a proposito):
--   - seguridad_usuario.correo: en ajuste en otra sesion en paralelo.
--   - bloque_pregunta.opciones: el conteo/tamano de opciones esta en
--     revision aparte (validarOpciones), no se fija su CHECK todavia.

PRAGMA defer_foreign_keys = on;

-- ============================================================
-- proyecto (FK entrante: seguridad_usuario_x_proyecto.proyecto_id)
-- ============================================================
CREATE TABLE "zz_bk_proyecto" AS SELECT * FROM "proyecto";
DROP TABLE "proyecto";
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
INSERT INTO "proyecto" (id, nombre, descripcion, activo, creado_en, creado_por, actualizado_en, actualizado_por)
  SELECT id, nombre, descripcion, activo, creado_en, creado_por, actualizado_en, actualizado_por FROM "zz_bk_proyecto";
DROP TABLE "zz_bk_proyecto";
CREATE UNIQUE INDEX idx_proyecto_nombre_nocase ON proyecto(nombre COLLATE NOCASE);

-- ============================================================
-- seguridad_rol (FK entrante: seguridad_usuario.rol_id, el propio
-- padre_id, seguridad_menu_x_rol.rol_id, seguridad_menu_accion_x_rol.rol_id)
-- ============================================================
CREATE TABLE "zz_bk_seguridad_rol" AS SELECT * FROM "seguridad_rol";
DROP TABLE "seguridad_rol";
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
INSERT INTO "seguridad_rol" (id, nombre, activo, requiere_proyecto, padre_id, creado_en, creado_por, actualizado_en, actualizado_por)
  SELECT id, nombre, activo, requiere_proyecto, padre_id, creado_en, creado_por, actualizado_en, actualizado_por FROM "zz_bk_seguridad_rol";
DROP TABLE "zz_bk_seguridad_rol";
CREATE UNIQUE INDEX idx_rol_nombre_nocase ON seguridad_rol(nombre COLLATE NOCASE);
CREATE INDEX idx_seguridad_rol_padre_id ON seguridad_rol(padre_id);

-- ============================================================
-- seguridad_usuario (correo queda fuera, en ajuste en otra sesion).
-- FK entrante: seguridad_usuario_x_proyecto.usuario_id
-- ============================================================
CREATE TABLE "zz_bk_seguridad_usuario" AS SELECT * FROM "seguridad_usuario";
DROP TABLE "seguridad_usuario";
CREATE TABLE "seguridad_usuario" (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  nombre              TEXT    NOT NULL CHECK (length(nombre) <= 50),
  apellido1           TEXT    NOT NULL DEFAULT '' CHECK (length(apellido1) <= 50),
  apellido2           TEXT    NOT NULL DEFAULT '' CHECK (length(apellido2) <= 50),
  login               TEXT    UNIQUE CHECK (login IS NULL OR length(login) <= 20),
  correo              TEXT    UNIQUE,
  password            TEXT    NOT NULL,
  rol_id              INTEGER REFERENCES seguridad_rol(id),
  activo              INTEGER NOT NULL DEFAULT 1,
  cambiar_contrasena  INTEGER NOT NULL DEFAULT 1,
  creado_en           TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por          TEXT    NOT NULL DEFAULT 'system',
  actualizado_en      TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por     TEXT    NOT NULL DEFAULT 'system'
);
INSERT INTO "seguridad_usuario" (id, nombre, apellido1, apellido2, login, correo, password, rol_id, activo, cambiar_contrasena, creado_en, creado_por, actualizado_en, actualizado_por)
  SELECT id, nombre, apellido1, apellido2, login, correo, password, rol_id, activo, cambiar_contrasena, creado_en, creado_por, actualizado_en, actualizado_por FROM "zz_bk_seguridad_usuario";
DROP TABLE "zz_bk_seguridad_usuario";
CREATE INDEX idx_seguridad_usuario_rol_id ON seguridad_usuario(rol_id);
CREATE UNIQUE INDEX idx_seguridad_usuario_login_nocase ON seguridad_usuario(login COLLATE NOCASE);
CREATE UNIQUE INDEX idx_seguridad_usuario_correo_nocase ON seguridad_usuario(correo COLLATE NOCASE);

-- ============================================================
-- bloque (FK entrante: bloque_caso.bloque_id)
-- ============================================================
CREATE TABLE "zz_bk_bloque" AS SELECT * FROM "bloque";
DROP TABLE "bloque";
CREATE TABLE "bloque" (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  titulo          TEXT    NOT NULL CHECK (length(titulo) <= 100),
  descripcion     TEXT    NOT NULL DEFAULT '' CHECK (length(descripcion) <= 200),
  orden           INTEGER NOT NULL DEFAULT 0,
  activo          INTEGER NOT NULL DEFAULT 1,
  proyecto_id     INTEGER,
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);
INSERT INTO "bloque" (id, titulo, descripcion, orden, activo, proyecto_id, creado_en, creado_por, actualizado_en, actualizado_por)
  SELECT id, titulo, descripcion, orden, activo, proyecto_id, creado_en, creado_por, actualizado_en, actualizado_por FROM "zz_bk_bloque";
DROP TABLE "zz_bk_bloque";
CREATE INDEX idx_bloque_proyecto_id ON bloque(proyecto_id);

-- ============================================================
-- bloque_pregunta (opciones queda fuera, en revision aparte).
-- Sin FK entrantes declaradas, pero se usa el mismo patron por consistencia.
-- ============================================================
CREATE TABLE "zz_bk_bloque_pregunta" AS SELECT * FROM "bloque_pregunta";
DROP TABLE "bloque_pregunta";
CREATE TABLE "bloque_pregunta" (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  bloque_id       INTEGER NOT NULL,
  tipo            TEXT    NOT NULL DEFAULT 'opcion_multiple',
  pregunta        TEXT    NOT NULL CHECK (length(pregunta) <= 200),
  opciones        TEXT    NOT NULL DEFAULT '[]',
  respuesta       INTEGER NOT NULL DEFAULT 0,
  detalle         TEXT    NOT NULL DEFAULT '' CHECK (length(detalle) <= 300),
  escala_max      INTEGER NOT NULL DEFAULT 5,
  orden           INTEGER NOT NULL DEFAULT 0,
  activo          INTEGER NOT NULL DEFAULT 1,
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);
INSERT INTO "bloque_pregunta" (id, bloque_id, tipo, pregunta, opciones, respuesta, detalle, escala_max, orden, activo, creado_en, creado_por, actualizado_en, actualizado_por)
  SELECT id, bloque_id, tipo, pregunta, opciones, respuesta, detalle, escala_max, orden, activo, creado_en, creado_por, actualizado_en, actualizado_por FROM "zz_bk_bloque_pregunta";
DROP TABLE "zz_bk_bloque_pregunta";
CREATE INDEX idx_bloque_pregunta_bloque_id ON bloque_pregunta(bloque_id);

-- ============================================================
-- bloque_caso (sin FK entrantes declaradas)
-- ============================================================
CREATE TABLE "zz_bk_bloque_caso" AS SELECT * FROM "bloque_caso";
DROP TABLE "bloque_caso";
CREATE TABLE "bloque_caso" (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  bloque_id       INTEGER REFERENCES bloque(id),
  titulo          TEXT    NOT NULL CHECK (length(titulo) <= 100),
  subtitulo       TEXT    NOT NULL DEFAULT '' CHECK (length(subtitulo) <= 100),
  contexto        TEXT    NOT NULL DEFAULT '' CHECK (length(contexto) <= 300),
  detalle         TEXT    NOT NULL DEFAULT '',
  reflexion       TEXT    NOT NULL DEFAULT '' CHECK (length(reflexion) <= 200),
  orden           INTEGER NOT NULL DEFAULT 0,
  activo          INTEGER NOT NULL DEFAULT 1,
  tiempo          INTEGER NOT NULL DEFAULT 0,
  creado_en       TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  creado_por      TEXT    NOT NULL DEFAULT 'system',
  actualizado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por TEXT    NOT NULL DEFAULT 'system'
);
INSERT INTO "bloque_caso" (id, bloque_id, titulo, subtitulo, contexto, detalle, reflexion, orden, activo, tiempo, creado_en, creado_por, actualizado_en, actualizado_por)
  SELECT id, bloque_id, titulo, subtitulo, contexto, detalle, reflexion, orden, activo, tiempo, creado_en, creado_por, actualizado_en, actualizado_por FROM "zz_bk_bloque_caso";
DROP TABLE "zz_bk_bloque_caso";
CREATE INDEX idx_bloque_caso_bloque_id ON bloque_caso(bloque_id);

-- ============================================================
-- sugerencia (sin FK entrantes declaradas)
-- ============================================================
CREATE TABLE "zz_bk_sugerencia" AS SELECT * FROM "sugerencia";
DROP TABLE "sugerencia";
CREATE TABLE "sugerencia" (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  login      TEXT    NOT NULL,
  comentario TEXT    NOT NULL CHECK (length(comentario) <= 2000),
  atendido   INTEGER NOT NULL DEFAULT 0,
  creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours'))
);
INSERT INTO "sugerencia" (id, login, comentario, atendido, creado_en)
  SELECT id, login, comentario, atendido, creado_en FROM "zz_bk_sugerencia";
DROP TABLE "zz_bk_sugerencia";
