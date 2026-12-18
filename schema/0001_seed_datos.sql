-- parametro: configuracion global del sistema (sin dependencias de otras tablas)
INSERT INTO parametro (parametro_nombre, parametro_valor, actualizado_en, actualizado_por) VALUES
('tiempo_inactividad',  '99', '1900-01-01 00:00:00', 'system'),
('smtp_servidor',       '',   '1900-01-01 00:00:00', 'system'),
('smtp_usuario',        '',   '1900-01-01 00:00:00', 'system'),
('smtp_dominio',        '',   '1900-01-01 00:00:00', 'system'),
('smtp_puerto',         '',   '1900-01-01 00:00:00', 'system'),
('smtp_requiere_ssl',   '0',  '1900-01-01 00:00:00', 'system');

-- seguridad_rol: solo el rol real id = 1 (Administrador, sin padre).
INSERT INTO seguridad_rol (id, nombre, activo, requiere_proyecto, padre_id, creado_en, creado_por, actualizado_en, actualizado_por) VALUES
(1, 'Administrador', 1, 0, NULL, '1900-01-01 00:00:00', 'system', '1900-01-01 00:00:00', 'system');

-- seguridad_usuario: solo la cuenta real id = 1 (Administrador / admin).
-- Depende de seguridad_rol (bloque anterior). Password preservado tal cual.
INSERT INTO seguridad_usuario (id, nombre, apellido1, apellido2, login, correo, password, rol_id, es_coordinador, es_estudiante, activo, cambiar_contrasena, creado_en, creado_por, actualizado_en, actualizado_por) VALUES
(1, 'Administrador', 'Logical', 'Data', 'admin', '', 'pbkdf2:FYOMmJqGGLrcBaZS+uFg4A==:FI+mWN0T/tbJLQdyMSAhw4msBgF3owojq34utLkvWAQ=', 1, 1, 0, 1, 0, '1900-01-01 00:00:00', 'system', '1900-01-01 00:00:00', 'system');

-- seguridad_menu: catalogo completo (20 opciones), reordenado por grupo padre-hijos.
-- Orden de IDs por grupo: Seguridad, Catalogo, Generales, Evaluaciones, Monitores,
-- Reportes. La columna `orden` (orden de despliegue del menu) se mantiene como
-- estaba: Catalogo=1, Evaluaciones=2, Reportes=3, Seguridad=4, Generales=5, Monitores=6.
-- `clave` es el identificador estable (ver ACCION_ID en seguridad.js): nunca
-- cambia aunque el `id` se reordene o se reconstruya la tabla. Abreviada
-- (maximo ~9 caracteres aqui) a pedido: se lee bien sin ser un parrafo.
INSERT INTO seguridad_menu (id, padre_id, nombre, icono, ruta, orden, clave, activo, creado_en, creado_por) VALUES
(1,  NULL, 'Seguridad',              '/assets/icons/shield.svg',     '',                                               4, 'SEG',       1, '1900-01-01 00:00:00', 'system'),
(2,  1,    'Roles',                  '/assets/icons/shield.svg',     '/views/gestion-roles/gestion-roles.html',       1, 'SEG_ROL',   1, '1900-01-01 00:00:00', 'system'),
(3,  1,    'Usuarios',               '/assets/icons/users.svg',      '/views/gestion-usuarios/gestion-usuarios.html', 2, 'SEG_USR',   1, '1900-01-01 00:00:00', 'system'),
(4,  NULL, 'Catálogo',               '/assets/icons/book.svg',       '',                                               1, 'CAT',       1, '1900-01-01 00:00:00', 'system'),
(5,  4,    'Proyectos',              '/assets/icons/project.svg',    '/views/gestion-proyectos/gestion-proyectos.html', 1, 'CAT_PROY', 1, '1900-01-01 00:00:00', 'system'),
(6,  4,    'Bloques',                '/assets/icons/book.svg',       '/views/gestion-bloques/gestion-bloques.html',   2, 'CAT_BLQ',   1, '1900-01-01 00:00:00', 'system'),
(7,  4,    'Preguntas',              '/assets/icons/help.svg',       '/views/gestion-preguntas/gestion-preguntas.html', 3, 'CAT_PREG', 1, '1900-01-01 00:00:00', 'system'),
(8,  4,    'Casos',                  '/assets/icons/file.svg',       '/views/gestion-casos/gestion-casos.html',       4, 'CAT_CASO',  1, '1900-01-01 00:00:00', 'system'),
(9,  NULL, 'Generales',              '/assets/icons/settings.svg',   '',                                               5, 'GEN',       1, '1900-01-01 00:00:00', 'system'),
(10, 9,    'Parámetros',             '/assets/icons/settings.svg',   '/views/parametros/parametros.html',             1, 'GEN_PARAM', 1, '1900-01-01 00:00:00', 'system'),
(11, NULL, 'Evaluaciones',           '/assets/icons/clipboard.svg',  '',                                               2, 'EVAL',      1, '1900-01-01 00:00:00', 'system'),
(12, 11,   'Control de Asignaciones', '/assets/icons/clipboard.svg',  '/views/evaluaciones/asignaciones.html',        1, 'EVAL_ASIG', 1, '1900-01-01 00:00:00', 'system'),
(21, 11,   'Control de Bloques',     '/assets/icons/shield.svg',     '/views/control-bloques/control-bloques.html',   2, 'EVAL_CTRL', 1, '1900-01-01 00:00:00', 'system'),
(13, NULL, 'Monitores',              '/assets/icons/activity.svg',   '',                                               6, 'MON',       1, '1900-01-01 00:00:00', 'system'),
(14, 13,   'Monitor de Sugerencias', '/assets/icons/sugerencia.svg', '/views/sugerencias/monitor-sugerencias.html',   1, 'MON_SUG',   1, '1900-01-01 00:00:00', 'system'),
(15, 13,   'Monitor de Respuestas',  '/assets/icons/activity.svg',   '/views/respuestas/monitor-respuestas.html',     2, 'MON_RESP',  1, '1900-01-01 00:00:00', 'system'),
(16, NULL, 'Reportes',               '/assets/icons/chart.svg',      '',                                               3, 'REP',       1, '1900-01-01 00:00:00', 'system'),
(17, 16,   'Dashboard',              '/assets/icons/chart.svg',      '/views/reportes/dashboard.html',                 1, 'REP_DASH',  1, '1900-01-01 00:00:00', 'system'),
(18, 16,   'Reportes',               '/assets/icons/list.svg',       '/views/reportes/reportes.html',                  2, 'REP_LIST',  1, '1900-01-01 00:00:00', 'system'),
(19, 16,   'Progreso por Estudiante', '/assets/icons/activity.svg',  '/views/reportes/progreso-estudiantes.html',     3, 'REP_PROG',  1, '1900-01-01 00:00:00', 'system'),
(20, 16,   'Usuarios por Proyecto',  '/assets/icons/users.svg',      '/views/reportes/usuarios-por-proyecto.html',    4, 'REP_UXP',   1, '1900-01-01 00:00:00', 'system');

-- seguridad_menu_accion: catalogo completo de acciones (28), ordenado por
-- opcion_id (quedaba desordenado: 5,2,3,6,7,8,3,10,14,3,15 por el orden
-- historico de creacion). Depende de seguridad_menu (bloque anterior).
-- `clave` = <clave de la opcion>_<accion abreviada>, maximo 14 caracteres.
INSERT INTO seguridad_menu_accion (id, opcion_id, nombre, clave, activo, creado_en, creado_por) VALUES
(1,  2,  'Crear Rol',             'SEG_ROL_CREAR',   1, '1900-01-01 00:00:00', 'system'),
(2,  2,  'Editar Rol',            'SEG_ROL_EDIT',    1, '1900-01-01 00:00:00', 'system'),
(3,  2,  'Eliminar Rol',          'SEG_ROL_ELIM',    1, '1900-01-01 00:00:00', 'system'),
(4,  2,  'Opciones de menú',      'SEG_ROL_MENU',    1, '1900-01-01 00:00:00', 'system'),
(5,  3,  'Crear Usuario',         'SEG_USR_CREAR',   1, '1900-01-01 00:00:00', 'system'),
(6,  3,  'Editar Usuario',        'SEG_USR_EDIT',    1, '1900-01-01 00:00:00', 'system'),
(7,  3,  'Eliminar Usuario',      'SEG_USR_ELIM',    1, '1900-01-01 00:00:00', 'system'),
(8,  3,  'Carga masiva Usuarios', 'SEG_USR_CARGA',   1, '1900-01-01 00:00:00', 'system'),
(9,  3,  'Reiniciar contraseña',  'SEG_USR_RESET',   1, '1900-01-01 00:00:00', 'system'),
(11, 5,  'Crear Proyecto',        'CAT_PROY_CREAR',  1, '1900-01-01 00:00:00', 'system'),
(12, 5,  'Editar Proyecto',       'CAT_PROY_EDIT',   1, '1900-01-01 00:00:00', 'system'),
(13, 5,  'Eliminar Proyecto',     'CAT_PROY_ELIM',   1, '1900-01-01 00:00:00', 'system'),
(14, 6,  'Crear Bloque',          'CAT_BLQ_CREAR',   1, '1900-01-01 00:00:00', 'system'),
(15, 6,  'Editar Bloque',         'CAT_BLQ_EDIT',    1, '1900-01-01 00:00:00', 'system'),
(16, 6,  'Eliminar Bloque',       'CAT_BLQ_ELIM',    1, '1900-01-01 00:00:00', 'system'),
(17, 6,  'Carga masiva Bloques',  'CAT_BLQ_CARGA',   1, '1900-01-01 00:00:00', 'system'),
(18, 7,  'Crear Pregunta',        'CAT_PREG_CREAR',  1, '1900-01-01 00:00:00', 'system'),
(19, 7,  'Editar Pregunta',       'CAT_PREG_EDIT',   1, '1900-01-01 00:00:00', 'system'),
(20, 7,  'Eliminar Pregunta',     'CAT_PREG_ELIM',   1, '1900-01-01 00:00:00', 'system'),
(21, 7,  'Carga masiva Preguntas','CAT_PREG_CARGA',  1, '1900-01-01 00:00:00', 'system'),
(22, 8,  'Crear Caso',            'CAT_CASO_CREAR',  1, '1900-01-01 00:00:00', 'system'),
(23, 8,  'Editar Caso',           'CAT_CASO_EDIT',   1, '1900-01-01 00:00:00', 'system'),
(24, 8,  'Eliminar Caso',         'CAT_CASO_ELIM',   1, '1900-01-01 00:00:00', 'system'),
(25, 8,  'Carga masiva Casos',    'CAT_CASO_CARGA',  1, '1900-01-01 00:00:00', 'system'),
(26, 10, 'Editar Parámetros',     'GEN_PARAM_EDIT',  1, '1900-01-01 00:00:00', 'system'),
(27, 14, 'Atender',               'MON_SUG_ATEND',   1, '1900-01-01 00:00:00', 'system'),
(28, 15, 'Reiniciar',             'MON_RESP_REIN',   1, '1900-01-01 00:00:00', 'system');

-- seguridad_menu_x_rol: opciones de menu visibles por rol, solo rol_id = 1 (Administrador).
-- Depende de seguridad_rol y seguridad_menu (bloques anteriores).
INSERT INTO seguridad_menu_x_rol (rol_id, opcion_id, creado_en, creado_por) VALUES
(1, 2,  '1900-01-01 00:00:00', 'system'),
(1, 3,  '1900-01-01 00:00:00', 'system'),
(1, 5,  '1900-01-01 00:00:00', 'system'),
(1, 6,  '1900-01-01 00:00:00', 'system'),
(1, 7,  '1900-01-01 00:00:00', 'system'),
(1, 8,  '1900-01-01 00:00:00', 'system'),
(1, 10, '1900-01-01 00:00:00', 'system'),
(1, 12, '1900-01-01 00:00:00', 'system'),
(1, 14, '1900-01-01 00:00:00', 'system'),
(1, 15, '1900-01-01 00:00:00', 'system'),
(1, 17, '1900-01-01 00:00:00', 'system'),
(1, 18, '1900-01-01 00:00:00', 'system'),
(1, 19, '1900-01-01 00:00:00', 'system'),
(1, 20, '1900-01-01 00:00:00', 'system');

-- seguridad_menu_accion_x_rol: permisos de accion por rol, solo rol_id = 1 (Administrador).
-- Depende de seguridad_rol, seguridad_menu y seguridad_menu_accion (bloques anteriores).
INSERT INTO seguridad_menu_accion_x_rol (rol_id, opcion_id, accion_id, creado_en, creado_por) VALUES
(1, 2,  1,  '1900-01-01 00:00:00', 'system'),
(1, 2,  2,  '1900-01-01 00:00:00', 'system'),
(1, 2,  3,  '1900-01-01 00:00:00', 'system'),
(1, 2,  4,  '1900-01-01 00:00:00', 'system'),
(1, 3,  5,  '1900-01-01 00:00:00', 'system'),
(1, 3,  6,  '1900-01-01 00:00:00', 'system'),
(1, 3,  7,  '1900-01-01 00:00:00', 'system'),
(1, 3,  8,  '1900-01-01 00:00:00', 'system'),
(1, 3,  9,  '1900-01-01 00:00:00', 'system'),
(1, 5,  11, '1900-01-01 00:00:00', 'system'),
(1, 5,  12, '1900-01-01 00:00:00', 'system'),
(1, 5,  13, '1900-01-01 00:00:00', 'system'),
(1, 6,  14, '1900-01-01 00:00:00', 'system'),
(1, 6,  15, '1900-01-01 00:00:00', 'system'),
(1, 6,  16, '1900-01-01 00:00:00', 'system'),
(1, 6,  17, '1900-01-01 00:00:00', 'system'),
(1, 7,  18, '1900-01-01 00:00:00', 'system'),
(1, 7,  19, '1900-01-01 00:00:00', 'system'),
(1, 7,  20, '1900-01-01 00:00:00', 'system'),
(1, 7,  21, '1900-01-01 00:00:00', 'system'),
(1, 8,  22, '1900-01-01 00:00:00', 'system'),
(1, 8,  23, '1900-01-01 00:00:00', 'system'),
(1, 8,  24, '1900-01-01 00:00:00', 'system'),
(1, 8,  25, '1900-01-01 00:00:00', 'system'),
(1, 10, 26, '1900-01-01 00:00:00', 'system'),
(1, 14, 27, '1900-01-01 00:00:00', 'system'),
(1, 15, 28, '1900-01-01 00:00:00', 'system');
