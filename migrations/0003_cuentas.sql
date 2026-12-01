-- US-12 (#19): cuenta de Google opcional, vinculos cuenta-jugador y grupos publicos.
-- De Google se guarda solo el sub (id), el nombre y la foto. Nunca el email.

CREATE TABLE usuarios (
  id TEXT PRIMARY KEY,               -- sub del ID token de Google
  nombre TEXT NOT NULL,
  foto TEXT,                         -- URL de la foto de Google (puede faltar)
  creado_en INTEGER NOT NULL,
  actualizado_en INTEGER NOT NULL
);

-- La cookie lleva un token aleatorio de 32 bytes; la base guarda solo su SHA-256 (hex).
CREATE TABLE sesiones (
  token_hash TEXT PRIMARY KEY,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  creada_en INTEGER NOT NULL,
  vence_en INTEGER NOT NULL
);
CREATE INDEX sesiones_usuario ON sesiones(usuario_id);

-- Una cuenta tiene a lo sumo un jugador por grupo y un jugador tiene a lo sumo una cuenta.
CREATE TABLE vinculos (
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  grupo_id TEXT NOT NULL REFERENCES grupos(id),
  jugador_id TEXT NOT NULL UNIQUE REFERENCES jugadores(id),
  creado_en INTEGER NOT NULL,
  PRIMARY KEY (usuario_id, grupo_id)
);
CREATE INDEX vinculos_grupo ON vinculos(grupo_id);

-- Grupo publico: aparece en "Grupos publicos" con un id propio (22 base62, distinto del id
-- secreto). id_publico se genera la primera vez que se hace publico y se conserva.
-- nombre_busqueda: nombre sin acentos, en minusculas y con espacios simples (lo calcula el
-- Worker al cambiar la visibilidad; el nombre del grupo no cambia nunca).
ALTER TABLE grupos ADD COLUMN publico INTEGER NOT NULL DEFAULT 0;
ALTER TABLE grupos ADD COLUMN id_publico TEXT;
ALTER TABLE grupos ADD COLUMN nombre_busqueda TEXT;
CREATE UNIQUE INDEX grupos_id_publico ON grupos(id_publico);
CREATE INDEX grupos_publico ON grupos(publico);
