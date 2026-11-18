-- Jerarquía de roles (padre/hijo): evita que un rol con acceso a Usuarios
-- pueda asignar o crear un rol más poderoso que el suyo (escalación de
-- privilegios). Cada rol solo ve/asigna su propio rol y sus descendientes;
-- Administrador (id 1, sin padre_id) es la raíz y por lo tanto ve a todos.
-- Todo rol que no sea Administrador debe tener padre_id obligatoriamente.

ALTER TABLE seguridad_rol ADD COLUMN padre_id INTEGER REFERENCES seguridad_rol(id);

-- Backfill: los roles existentes quedan como hijos directos de Administrador
-- (id 1); se reorganizan manualmente después desde "Editar rol".
UPDATE seguridad_rol SET padre_id = 1 WHERE id != 1;

CREATE INDEX idx_seguridad_rol_padre_id ON seguridad_rol(padre_id);
