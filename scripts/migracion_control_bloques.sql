ALTER TABLE bloque ADD COLUMN habilitado INTEGER NOT NULL DEFAULT 0;
-- Los bloques que ya existen se dejan habilitados (otras personas los estan
-- usando/revisando); el control "apagado por defecto" aplica solo a los
-- bloques nuevos que se creen de aqui en adelante.
UPDATE bloque SET habilitado = 1;
INSERT INTO seguridad_menu (id, padre_id, nombre, icono, ruta, orden, clave, activo, creado_en, creado_por) VALUES
(21, 11, 'Control de Bloques', '/assets/icons/shield.svg', '/views/control-bloques/control-bloques.html', 2, 'EVAL_CTRL', 1, '1900-01-01 00:00:00', 'system');
INSERT INTO seguridad_menu_x_rol (rol_id, opcion_id) VALUES (1, 21);
