// US-06 (#6) y US-10 (#10): qué alertas disparar en cada tic del reloj del Juego. Función pura:
// recibe lo ya avisado y devuelve qué avisar ahora, así cada alerta suena una sola vez y las que
// pasaron con la app cerrada solo se avisan si fueron hace menos de 60 s.
import type { Partido } from '../../shared/tipos'
import { VENTANA_CAMBIO_PERDIDO_MS, cambioVigente } from './arquero'

export interface AlertasAvisadas {
  /** ms desde el inicio del último cambio de arquero ya avisado (null: ninguno). */
  cambio: number | null
  /** Ya se avisó (o se omitió) el "¡Tiempo!". */
  tiempo: boolean
}

export const SIN_ALERTAS: AlertasAvisadas = { cambio: null, tiempo: false }

export interface RevisionAlertas {
  /** Cambio de arquero nuevo para avisar ahora (ms desde el inicio) o null. */
  cambio: number | null
  /** Hay que avisar "¡Tiempo!" ahora. */
  tiempo: boolean
  avisadas: AlertasAvisadas
}

/** Vibración de la alerta de arquero (spec US-10). */
export const VIBRACION_ARQUERO = [300, 150, 300]
/** Vibración de "¡Tiempo!": más larga, distinta a la del arquero. */
export const VIBRACION_TIEMPO = [600, 200, 600, 200, 600]
/** El cartel "Cambio de arquero" se va solo a los 10 s. */
export const DURACION_CARTEL_ARQUERO_MS = 10_000

export function revisarAlertas(
  p: Pick<Partido, 'duracionMin' | 'cambioArqueroMin' | 'empezadoEn'>,
  ahora: number,
  avisadas: AlertasAvisadas,
): RevisionAlertas {
  const vigente = cambioVigente(p, ahora)
  const cambio = vigente !== null && vigente !== avisadas.cambio ? vigente : null

  // "¡Tiempo!": suena si se cumplió hace poco; si fue hace más (app cerrada al final), se da
  // por avisado sin sonar.
  const pasado = ahora - (p.empezadoEn + p.duracionMin * 60_000)
  const tiempo = !avisadas.tiempo && pasado >= 0 && pasado < VENTANA_CAMBIO_PERDIDO_MS
  const tiempoAvisado = avisadas.tiempo || pasado >= 0

  return {
    cambio,
    tiempo,
    avisadas: { cambio: cambio ?? avisadas.cambio, tiempo: tiempoAvisado },
  }
}

