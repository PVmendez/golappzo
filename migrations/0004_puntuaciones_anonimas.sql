-- US-12 (#19): las estrellas pasan a guardarse sin quien puntuo.
-- Cada puntuacion tiene un id aleatorio que genera el celular una vez por (partido, de, a) y
-- reutiliza al cambiar las estrellas. El celular manda de_jugador_id solo para validar; la
-- nube no lo guarda. Upsert por id: gana el actualizado_en mayor.
CREATE TABLE puntuaciones_anonimas (
  id TEXT PRIMARY KEY,
  partido_id TEXT NOT NULL REFERENCES partidos(id),
  a_jugador_id TEXT NOT NULL REFERENCES jugadores(id),
  estrellas INTEGER NOT NULL CHECK (estrellas BETWEEN 1 AND 5),
  actualizado_en INTEGER NOT NULL
);
CREATE INDEX puntuaciones_anonimas_a_jugador ON puntuaciones_anonimas(a_jugador_id);
CREATE INDEX puntuaciones_anonimas_partido ON puntuaciones_anonimas(partido_id);

-- Las existentes reciben un id aleatorio y pierden de_jugador_id.
INSERT INTO puntuaciones_anonimas (id, partido_id, a_jugador_id, estrellas, actualizado_en)
SELECT lower(hex(randomblob(16))), partido_id, a_jugador_id, estrellas, actualizado_en FROM puntuaciones;

DROP TABLE puntuaciones;
