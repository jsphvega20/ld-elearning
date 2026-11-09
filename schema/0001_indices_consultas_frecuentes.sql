-- I6: índices para las columnas de filtro más frecuentes que no quedaban cubiertas
-- por ningún UNIQUE existente (bloque_progreso, bloque_caso_respuesta y
-- bloque_quiz_intento ya tienen índice vía su propio UNIQUE(usuario_id, ...)).

CREATE INDEX IF NOT EXISTS idx_seguridad_usuario_login ON seguridad_usuario(login);
CREATE INDEX IF NOT EXISTS idx_seguridad_usuario_correo ON seguridad_usuario(correo);
CREATE INDEX IF NOT EXISTS idx_seguridad_usuario_proyecto_id ON seguridad_usuario(proyecto_id);
CREATE INDEX IF NOT EXISTS idx_seguridad_usuario_rol_id ON seguridad_usuario(rol_id);
CREATE INDEX IF NOT EXISTS idx_bloque_proyecto_id ON bloque(proyecto_id);
CREATE INDEX IF NOT EXISTS idx_bloque_pregunta_bloque_id ON bloque_pregunta(bloque_id);
CREATE INDEX IF NOT EXISTS idx_bloque_caso_bloque_id ON bloque_caso(bloque_id);
CREATE INDEX IF NOT EXISTS idx_bloque_quiz_respuesta_intento_id ON bloque_quiz_respuesta(intento_id);
