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

interface EntradaQuien {
  /** "Soy" guardado en el celular. */
  guardado: Id | null
  /** Jugador vinculado a la cuenta con sesión en este grupo (null sin sesión o sin vínculo). */
  propio: Id | null
  /** Jugadores del grupo vinculados a alguna cuenta. */
  vinculados: readonly Id[]
  /** Ids de los que jugaron el partido (undefined mientras carga). */
  jugaron: readonly Id[] | undefined
}

/**
 * US-14: quién puntúa. Con vínculo propio que jugó el partido, ese jugador y fijo (sin
 * "Cambiar"). Si no, el "Soy" guardado, salvo que sea un jugador vinculado a otra cuenta.
 * `ajenos`: vinculados que no se pueden elegir en "¿Quién sos?".
 */
export function quienPuntua({ guardado, propio, vinculados, jugaron }: EntradaQuien): {
  soy: Id | null
  fijo: boolean
  ajenos: Set<Id>
} {
  const ajenos = new Set(vinculados.filter((id) => id !== propio))
  if (propio && jugaron?.includes(propio)) return { soy: propio, fijo: true, ajenos }
  return { soy: guardado && !ajenos.has(guardado) ? guardado : null, fijo: false, ajenos }
}
