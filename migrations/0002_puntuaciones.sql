-- US-11 (#12): puntuaciones de 1 a 5 estrellas entre los que jugaron un partido.
-- Una fila por (partido, quien puntua, a quien). Upsert: gana el actualizado_en mayor.
-- La API nunca devuelve estas filas: solo agregados por jugador (cantidad y suma).
CREATE TABLE puntuaciones (
  partido_id TEXT NOT NULL REFERENCES partidos(id),
  de_jugador_id TEXT NOT NULL REFERENCES jugadores(id),
  a_jugador_id TEXT NOT NULL REFERENCES jugadores(id),
  estrellas INTEGER NOT NULL CHECK (estrellas BETWEEN 1 AND 5),
  actualizado_en INTEGER NOT NULL,   -- epoch ms del ultimo cambio (reloj del celular)
  PRIMARY KEY (partido_id, de_jugador_id, a_jugador_id),
  CHECK (de_jugador_id <> a_jugador_id)
);
CREATE INDEX puntuaciones_a_jugador ON puntuaciones(a_jugador_id);
