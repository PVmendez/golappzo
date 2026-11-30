// Reglas puras de la puntuación con estrellas (US-11). Las usan la PWA y el Worker.
import type { Partido } from './tipos'

/** Plazo para puntuar un partido, contado desde `terminadoEn`. */
export const PLAZO_PUNTUAR_MS = 24 * 60 * 60 * 1000

export const ESTRELLAS_MIN = 1
export const ESTRELLAS_MAX = 5

/** true si el partido terminó y `ahora` no pasó de terminadoEn + 24 h (el borde cuenta). */
export function puntuacionAbierta(partido: Pick<Partido, 'terminadoEn'>, ahora: number): boolean {
  return partido.terminadoEn !== null && ahora <= partido.terminadoEn + PLAZO_PUNTUAR_MS
}

/** true si `estrellas` es un entero de 1 a 5. */
export function estrellasValidas(estrellas: unknown): estrellas is number {
  return (
    typeof estrellas === 'number' && Number.isInteger(estrellas) && estrellas >= ESTRELLAS_MIN && estrellas <= ESTRELLAS_MAX
  )
}
