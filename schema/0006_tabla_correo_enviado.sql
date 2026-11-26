-- Cascaron para el envio de correos: bitacora de cada intento de envio.
-- No tiene pantalla ni menu propio todavia (se agrega cuando se asigne a un HTML).

CREATE TABLE IF NOT EXISTS correo_enviado (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  destinatario   TEXT    NOT NULL,
  asunto         TEXT    NOT NULL DEFAULT '',
  cuerpo         TEXT    NOT NULL DEFAULT '',
  estado         TEXT    NOT NULL DEFAULT 'pendiente',
  error          TEXT,
  enviado_en     TEXT    NOT NULL DEFAULT (datetime('now', '-6 hours')),
  enviado_por    TEXT    NOT NULL DEFAULT ''
);
