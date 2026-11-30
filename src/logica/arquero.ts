// US-10 (#10) Saber cuándo rotar al arquero: cuándo toca cada cambio, cuánto falta para el
// próximo y si hay uno "vigente" para avisar. Todo sale de `empezadoEn` y `cambioArqueroMin`
// (sin temporizadores acumulados), así sobrevive a cerrar la app (spec US-10 y 0.5).
import type { Partido } from '../../shared/tipos'

const MIN = 60_000

/** Un cambio que tocó con la app cerrada se avisa al volver solo si fue hace menos de esto. */
export const VENTANA_CAMBIO_PERDIDO_MS = 60_000

type ConIntervalo = Pick<Partido, 'duracionMin' | 'cambioArqueroMin'>
type ConInicio = ConIntervalo & Pick<Partido, 'empezadoEn'>

/** ms desde el inicio de cada cambio: N, 2N, 3N… estrictamente menores que la duración. */
export function cambiosDeArquero(p: ConIntervalo): number[] {
  const intervalo = p.cambioArqueroMin * MIN
  const fin = p.duracionMin * MIN
  const cambios: number[] = []
  if (!(intervalo > 0)) return cambios
  for (let t = intervalo; t < fin; t += intervalo) cambios.push(t)
  return cambios
}

/** ms que faltan para el próximo cambio; null si no quedan cambios antes del final. */
export function proximoCambioMs(p: ConInicio, ahora: number): number | null {
  const jugado = ahora - p.empezadoEn
  const proximo = cambiosDeArquero(p).find((c) => c > jugado)
  return proximo === undefined ? null : proximo - jugado
}

/** Último cambio (ms desde el inicio) que pasó hace menos de 60 s; null si no hay. */
export function cambioVigente(p: ConInicio, ahora: number): number | null {
  const jugado = ahora - p.empezadoEn
  let vigente: number | null = null
  for (const c of cambiosDeArquero(p)) {
    if (c > jugado) break
    if (jugado - c < VENTANA_CAMBIO_PERDIDO_MS) vigente = c
  }
  return vigente
}

/** "Arquero 5:00": M:SS sin cero a la izquierda, segundos redondeados hacia arriba. */
export function textoArquero(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000)
  return `Arquero ${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
