-- seguridad_rol.nombre ya tenía UNIQUE (case-sensitive) desde su creación.
-- Este índice lo refuerza para que tampoco distinga mayúsculas/minúsculas.
-- Se detectó y renombró un duplicado existente, "Coordinador" id 2 y
-- "coordinador" id 15 (sin usuarios asignados), antes de aplicar este índice.

CREATE UNIQUE INDEX IF NOT EXISTS idx_rol_nombre_nocase ON seguridad_rol(nombre COLLATE NOCASE);
