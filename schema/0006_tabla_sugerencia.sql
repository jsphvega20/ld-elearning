-- Sugerencias: botón global (sin seguridad, igual que Actualizar contraseña /
-- Cerrar sesión) que cualquier usuario logueado usa para dejar un comentario,
-- y el "Monitor de Sugerencias" (con seguridad de menú) donde se revisan.

CREATE TABLE IF NOT EXISTS sugerencia (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  login      TEXT    NOT NULL,
  titulo     TEXT    NOT NULL,
  comentario TEXT    NOT NULL,
  atendido   INTEGER NOT NULL DEFAULT 0,
  creado_en  TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours'))
);

-- Menú: nuevo grupo padre "Monitores" y la opción hija "Monitor de Sugerencias".
INSERT INTO seguridad_menu (padre_id, nombre, icono, ruta, orden, creado_por)
VALUES (NULL, 'Monitores', '', '', 6, 'system');

INSERT INTO seguridad_menu (padre_id, nombre, icono, ruta, orden, creado_por)
VALUES ((SELECT id FROM seguridad_menu WHERE nombre = 'Monitores' AND padre_id IS NULL),
        'Monitor de Sugerencias', '/assets/icons/sugerencia.svg', '/views/sugerencias/monitor-sugerencias.html', 1, 'system');

-- Acción única "Atender" (activa/inactiva el booleano de revisado), id fijo 26 en producción.
INSERT INTO seguridad_menu_accion (opcion_id, nombre, creado_por)
VALUES ((SELECT id FROM seguridad_menu WHERE nombre = 'Monitor de Sugerencias'), 'Atender', 'system');
