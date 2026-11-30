-- Modelo base de GolAPPzo. Ver docs/arquitectura.md.
-- Todos los IDs los genera el cliente (crypto.randomUUID o similar) para poder
-- crear datos sin señal y sincronizar despues de forma idempotente.

CREATE TABLE grupos (
  id TEXT PRIMARY KEY,            -- secreto del link: largo e imposible de adivinar
  nombre TEXT NOT NULL,
  creado_en INTEGER NOT NULL      -- epoch ms
);

CREATE TABLE jugadores (
  id TEXT PRIMARY KEY,
  grupo_id TEXT NOT NULL REFERENCES grupos(id),
  nombre TEXT NOT NULL,
  invitado INTEGER NOT NULL DEFAULT 0,
  creado_en INTEGER NOT NULL
);
CREATE INDEX jugadores_grupo ON jugadores(grupo_id);

CREATE TABLE partidos (
  id TEXT PRIMARY KEY,
  grupo_id TEXT NOT NULL REFERENCES grupos(id),
  formato INTEGER NOT NULL CHECK (formato IN (5, 7)),
  duracion_min INTEGER NOT NULL DEFAULT 60,
  cambio_arquero_min INTEGER NOT NULL DEFAULT 6,
  empezado_en INTEGER NOT NULL,
  terminado_en INTEGER            -- NULL mientras se juega
);
CREATE INDEX partidos_grupo ON partidos(grupo_id);

CREATE TABLE partido_jugadores (
  partido_id TEXT NOT NULL REFERENCES partidos(id),
  jugador_id TEXT NOT NULL REFERENCES jugadores(id),
  equipo TEXT NOT NULL CHECK (equipo IN ('A', 'B')),
  PRIMARY KEY (partido_id, jugador_id)
);

-- Registro de eventos del partido (solo se agregan, nunca se editan).
-- El marcador y las estadisticas se calculan a partir de estos eventos.
CREATE TABLE eventos (
  id TEXT PRIMARY KEY,
  partido_id TEXT NOT NULL REFERENCES partidos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('gol', 'asistencia', 'deshacer')),
  jugador_id TEXT REFERENCES jugadores(id),   -- goleador o asistidor
  evento_ref TEXT,                            -- asistencia/deshacer: id del gol al que refiere
  minuto_ms INTEGER NOT NULL,                 -- tiempo de juego transcurrido
  creado_en INTEGER NOT NULL
);
CREATE INDEX eventos_partido ON eventos(partido_id);
