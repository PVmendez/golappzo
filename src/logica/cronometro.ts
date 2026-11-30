// Cronómetro del partido (spec US-06): cuenta regresiva desde la duración, nunca se pausa.
import type { Partido } from '../../shared/tipos'

/** Milisegundos que faltan: duracionMin·60000 − (ahora − empezadoEn), nunca negativo. */
export function msRestantes(partido: Pick<Partido, 'duracionMin' | 'empezadoEn'>, ahora: number): number {
  return Math.max(0, partido.duracionMin * 60_000 - (ahora - partido.empezadoEn))
}

/** "MM:SS" redondeando los segundos hacia arriba (con 0,4 s restantes todavía dice 00:01). */
export function formatoMinutosSegundos(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000)
  const min = Math.floor(total / 60)
  const seg = total % 60
  return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`
}

/** "Partido en curso · Faltan 23:10 · 3 – 1" (aviso del hub, spec US-03). */
export function textoPartidoEnCurso(msFaltan: number, golesA: number, golesB: number): string {
  return `Partido en curso · Faltan ${formatoMinutosSegundos(msFaltan)} · ${golesA} – ${golesB}`
}

/** Texto del cronómetro del Juego: "Faltan 35:00" o, al llegar a cero, "¡Tiempo!". */
export function textoCronometro(ms: number): string {
  return ms <= 0 ? '¡Tiempo!' : `Faltan ${formatoMinutosSegundos(ms)}`
}

/** true desde que se cumple la duración del partido (el partido sigue abierto igual). */
export function tiempoCumplido(partido: Pick<Partido, 'duracionMin' | 'empezadoEn'>, ahora: number): boolean {
  return msRestantes(partido, ahora) === 0
}
