-- Usuarios: el apellido se separa en Apellido 1 y Apellido 2 (ambos con la
-- misma validación: requerido, máximo 50 caracteres).

ALTER TABLE seguridad_usuario RENAME COLUMN apellido TO apellido1;
ALTER TABLE seguridad_usuario ADD COLUMN apellido2 TEXT NOT NULL DEFAULT '';
