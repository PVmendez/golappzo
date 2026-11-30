// US-11 (#12): reglas puras de la pantalla Puntuar.
import type { Id } from '../../shared/tipos'

export const ESTRELLAS = [1, 2, 3, 4, 5] as const

/** Nombre accesible de cada estrella: "1 estrella", "2 estrellas"… */
export function nombreEstrella(n: number): string {
  return n === 1 ? '1 estrella' : `${n} estrellas`
}

export type PasoPuntuar = 'cargando' | 'en-curso' | 'cerrado' | 'quien' | 'puntuar'

interface EntradaPaso {
  /** undefined mientras carga. */
  partido: { terminadoEn: number | null } | null | undefined
  /** Si se puede puntuar ahora (plazo de 24 h). */
  abierta: boolean
  /** Ids de los que jugaron el partido (undefined mientras carga). */
  jugaron: readonly Id[] | undefined
  /** Quién recuerda el celular que es. */
  soy: Id | null
  /** El usuario tocó "Cambiar". */
  cambiando: boolean
}

/** Qué paso de la pantalla Puntuar mostrar. */
export function pasoPuntuar({ partido, abierta, jugaron, soy, cambiando }: EntradaPaso): PasoPuntuar {
  if (partido === undefined || partido === null || jugaron === undefined) return 'cargando'
  if (partido.terminadoEn === null) return 'en-curso'
  if (!abierta) return 'cerrado'
  if (cambiando || !soy || !jugaron.includes(soy)) return 'quien'
  return 'puntuar'
}
