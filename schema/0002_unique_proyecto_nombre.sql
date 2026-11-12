-- Evita proyectos con el mismo nombre (sin distinguir mayúsculas/minúsculas).
-- Se detectó y renombró un duplicado existente, "Proyecto Testing" id 22 y 28,
-- antes de aplicar este índice.

CREATE UNIQUE INDEX IF NOT EXISTS idx_proyecto_nombre_nocase ON proyecto(nombre COLLATE NOCASE);
