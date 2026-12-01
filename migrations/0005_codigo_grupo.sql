-- US-13 (#21): todos los grupos se listan y los privados se entran con un codigo.
--
-- codigo: 6 caracteres de 23456789ABCDEFGHJKMNPQRSTUVWXYZ (sin 0/O/1/I/L). Lo genera el Worker
-- con crypto.getRandomValues: al crear el grupo por sync y, para los grupos que ya existian,
-- en el primer GET /api/grupos/:grupoId (lazy). Aca queda NULL a proposito: random() de SQLite
-- no es la fuente que queremos para algo que funciona como clave.
ALTER TABLE grupos ADD COLUMN codigo TEXT;

-- id_publico: los publicos conservan el suyo; el resto recibe uno nuevo de 22 base62 (el mismo
-- formato que genera el Worker). No es secreto (aparece en la lista), asi que alcanza con
-- random() de SQLite.
UPDATE grupos SET id_publico =
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1) ||
  substr('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', (random() & 1048575) % 62 + 1, 1)
WHERE id_publico IS NULL;

-- nombre_busqueda: aproximacion en SQL (sin acentos comunes, minusculas). El Worker la recalcula
-- con normalizarBusqueda() cuando le da el codigo al grupo en el primer GET.
UPDATE grupos SET nombre_busqueda = lower(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(replace(trim(nombre), 'á', 'a'), 'é', 'e'), 'í', 'i'), 'ó', 'o'), 'ú', 'u'), 'ü', 'u'), 'ñ', 'n'), 'Á', 'a'), 'É', 'e'), 'Í', 'i'), 'Ó', 'o'), 'Ú', 'u'), 'Ü', 'u'), 'Ñ', 'n'))
WHERE nombre_busqueda IS NULL;

-- Intentos fallidos de codigo por IP y grupo: clave = '<ip>|<idPublico>'. Con 5 fallos dentro
-- de 15 min desde `desde` (epoch ms) se bloquea hasta desde + 15 min. Un acierto borra la fila.
CREATE TABLE intentos_codigo (
  clave TEXT PRIMARY KEY,
  fallos INTEGER NOT NULL,
  desde INTEGER NOT NULL
);
CREATE INDEX intentos_codigo_desde ON intentos_codigo(desde);
CREATE INDEX grupos_creado_en ON grupos(creado_en);
