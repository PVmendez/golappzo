// Línea de tiempo del Juego (estilo transmisión): un punto por gol vigente en su minuto, del
// color del equipo, y la marca del minuto actual. Todo sale de los eventos (minutoMs), así se
// rearma igual al volver a abrir la app.
import { eventosVigentes } from '../../shared/marcador'
import type { Equipo, Evento, Id } from '../../shared/tipos'

const MIN = 60_000

/** Dos etiquetas de minuto más cerca que esto se pisan: se muestra solo la primera. */
export const SEPARACION_ETIQUETAS_MIN = 5

export interface PuntoLineaTiempo {
  /** id del evento de gol. */
  id: Id
  equipo: Equipo
  /** Minuto "de transmisión": 0:00–0:59 es el 1'. */
  minuto: number
  /** Posición en la línea, 0–100 (%). Un gol después del final queda en 100. */
  posicion: number
  /** false si la etiqueta del minuto se pisaría con la anterior. */
  conEtiqueta: boolean
}

/** Posición (0–100) de `ms` jugados en una línea de `duracionMin` minutos. */
export function posicionEnLinea(ms: number, duracionMin: number): number {
  const total = duracionMin * MIN
  if (!(total > 0)) return 0
  return Math.min(100, Math.max(0, (ms / total) * 100))
}

/**
 * Goles vigentes (sin los deshechos) ordenados por minuto, con el equipo de quien lo hizo.
 * Un gol de alguien que no está en `equipoDe` no se dibuja.
 */
export function puntosLineaTiempo(
  eventos: readonly Evento[],
  equipoDe: Readonly<Record<Id, Equipo>>,
  duracionMin: number,
): PuntoLineaTiempo[] {
  const goles = eventosVigentes(eventos)
    .filter((e) => e.tipo === 'gol' && e.jugadorId !== null && equipoDe[e.jugadorId] !== undefined)
    .sort((a, b) => a.minutoMs - b.minutoMs)
  let ultimaEtiqueta = -Infinity
  return goles.map((e) => {
    const minuto = Math.floor(Math.max(0, e.minutoMs) / MIN) + 1
    const conEtiqueta = minuto - ultimaEtiqueta >= SEPARACION_ETIQUETAS_MIN
    if (conEtiqueta) ultimaEtiqueta = minuto
    return {
      id: e.id,
      equipo: equipoDe[e.jugadorId as Id],
      minuto,
      posicion: posicionEnLinea(e.minutoMs, duracionMin),
      conEtiqueta,
    }
  })
}

/** Nombre accesible de la línea: "Goles: 4' Equipo A, 11' Equipo B" o "Sin goles todavía". */
export function textoLineaTiempo(puntos: readonly PuntoLineaTiempo[]): string {
  if (puntos.length === 0) return 'Línea de tiempo: sin goles todavía'
  return `Línea de tiempo: ${puntos.map((p) => `${p.minuto}' Equipo ${p.equipo}`).join(', ')}`
}

/** Fracción (0–1) que ya pasó del intervalo de arquero actual, para la barra de progreso. */
export function avanceArquero(msHastaCambio: number, intervaloMin: number): number {
  const total = intervaloMin * MIN
  if (!(total > 0)) return 0
  return Math.min(1, Math.max(0, 1 - msHastaCambio / total))
}
