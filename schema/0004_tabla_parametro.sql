-- Catálogo clave/valor para la nueva pantalla "Parámetros" (menú Generales).
-- Sin creado_en/creado_por: cada guardado es un upsert, por lo que solo
-- interesa quién/cuándo hizo la última modificación.

CREATE TABLE IF NOT EXISTS parametro (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  parametro_nombre TEXT    NOT NULL UNIQUE,
  parametro_valor  TEXT    NOT NULL DEFAULT '',
  actualizado_en   TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  actualizado_por  TEXT    NOT NULL DEFAULT 'system'
);

-- Menú: grupo padre "Generales" y la opción hija "Parámetros".
INSERT INTO seguridad_menu (padre_id, nombre, icono, ruta, orden, creado_por)
VALUES (NULL, 'Generales', '', '', 5, 'system');

INSERT INTO seguridad_menu (padre_id, nombre, icono, ruta, orden, creado_por)
VALUES ((SELECT id FROM seguridad_menu WHERE nombre = 'Generales' AND padre_id IS NULL),
        'Parámetros', '/assets/icons/settings.svg', '/views/parametros/parametros.html', 1, 'system');

-- Acción única "Editar" (gatilla el botón Guardar), id fijo 25 en producción.
INSERT INTO seguridad_menu_accion (opcion_id, nombre, creado_por)
VALUES ((SELECT id FROM seguridad_menu WHERE nombre = 'Parámetros'), 'Editar', 'system');
