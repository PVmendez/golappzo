// US-03 (#3) y US-02 (#2): reglas puras del armado del partido (spec US-03, pantalla Armado).
import type { Equipo, Formato, Id, Partido } from '../../shared/tipos'
import { LIMITES } from '../../shared/validacion'

/** Presentes del armado: está la clave = presente; el valor es su equipo o null (sin equipo). */
export type Asignacion = Readonly<Record<Id, Equipo | null>>

/** Rango (el mismo que valida la nube) y valor por defecto del intervalo de cambio de arquero, en minutos. */
export const CAMBIO_ARQUERO = { ...LIMITES.cambioArqueroMin, porDefecto: 6 } as const

export const FORMATO_POR_DEFECTO: Formato = 5

export interface ResumenArmado {
  presentes: number
  equipoA: number
  equipoB: number
  sinEquipo: number
}

export function resumenArmado(asignacion: Asignacion): ResumenArmado {
  const r: ResumenArmado = { presentes: 0, equipoA: 0, equipoB: 0, sinEquipo: 0 }
  for (const equipo of Object.values(asignacion)) {
    r.presentes++
    if (equipo === 'A') r.equipoA++
    else if (equipo === 'B') r.equipoB++
    else r.sinEquipo++
  }
  return r
}

/** "Presentes: 10 · Equipo A: 5 · Equipo B: 5" */
export function textoResumen(asignacion: Asignacion): string {
  const { presentes, equipoA, equipoB } = resumenArmado(asignacion)
  return `Presentes: ${presentes} · Equipo A: ${equipoA} · Equipo B: ${equipoB}`
}

/** Resumen del paso 1: "Presentes: 8 de 10" (contra los jugadores del formato, solo informativo). */
export function textoPresentes(asignacion: Asignacion, formato: Formato): string {
  return `Presentes: ${resumenArmado(asignacion).presentes} de ${formato * 2}`
}

/** Motivo por el que "Armar equipos" (paso 1 → paso 2) está deshabilitado, o null si se puede pasar. */
export function motivoNoArmarEquipos(asignacion: Asignacion): string | null {
  return resumenArmado(asignacion).presentes < 2 ? 'Elegí al menos 2 jugadores' : null
}

/** Línea informativa del paso 2: "Fútbol 5 · Arquero cada 6 min". */
export function textoConfiguracion(formato: Formato, cambioArqueroMin: number): string {
  return `Fútbol ${formato} · Arquero cada ${cambioArqueroMin} min`
}

/** Texto informativo debajo del selector de formato. */
export function textoJugadoresFormato(formato: Formato): string {
  return `${formato * 2} jugadores`
}

/**
 * Motivo por el que "Iniciar partido" está deshabilitado, o null si se puede empezar.
 * Si faltan las dos cosas, manda "un jugador en cada equipo" (primero en la spec).
 */
export function motivoNoEmpezar(asignacion: Asignacion): string | null {
  const { equipoA, equipoB, sinEquipo } = resumenArmado(asignacion)
  if (equipoA === 0 || equipoB === 0) return 'Asigná al menos un jugador a cada equipo'
  if (sinEquipo > 0) return `Falta asignar equipo a ${sinEquipo} ${sinEquipo === 1 ? 'presente' : 'presentes'}`
  return null
}

/** Texto del diálogo si los equipos tienen distinta cantidad, o null si están parejos. */
export function avisoDesparejos(asignacion: Asignacion): string | null {
  const { equipoA, equipoB } = resumenArmado(asignacion)
  if (equipoA === equipoB) return null
  return `Los equipos tienen distinta cantidad (${equipoA} contra ${equipoB}). ¿Empezar igual?`
}

/** Solo los presentes con equipo: lo que recibe `empezarPartido`. */
export function equiposParaEmpezar(asignacion: Asignacion): Record<Id, Equipo> {
  const equipos: Record<Id, Equipo> = {}
  for (const [jugadorId, equipo] of Object.entries(asignacion)) if (equipo) equipos[jugadorId] = equipo
  return equipos
}

/** Formato e intervalo con que arranca el armado: los del último partido o los por defecto. */
export function valoresIniciales(ultimo: Partido | null | undefined): { formato: Formato; cambioArqueroMin: number } {
  if (!ultimo) return { formato: FORMATO_POR_DEFECTO, cambioArqueroMin: CAMBIO_ARQUERO.porDefecto }
  return { formato: ultimo.formato, cambioArqueroMin: limitarCambioArquero(ultimo.cambioArqueroMin) }
}

/** [−] / [+] del intervalo de arquero: de a 1 minuto, dentro de 1 a 30. */
export function ajustarCambioArquero(actual: number, delta: number): number {
  return limitarCambioArquero(actual + delta)
}

function limitarCambioArquero(min: number): number {
  return Math.min(CAMBIO_ARQUERO.max, Math.max(CAMBIO_ARQUERO.min, Math.round(min)))
}

// --- Cambios de la asignación (inmutables) ---

/** Marca o desmarca presente. Al desmarcar se pierde el equipo; al marcar queda sin equipo. */
export function alternarPresente(asignacion: Asignacion, jugadorId: Id): Asignacion {
  if (jugadorId in asignacion) {
    const { [jugadorId]: _quitado, ...resto } = asignacion
    return resto
  }
  return { ...asignacion, [jugadorId]: null }
}

/** Asigna un equipo a un presente; tocar el equipo que ya tenía lo deja sin equipo. */
export function elegirEquipo(asignacion: Asignacion, jugadorId: Id, equipo: Equipo): Asignacion {
  if (!(jugadorId in asignacion)) return asignacion
  return { ...asignacion, [jugadorId]: asignacion[jugadorId] === equipo ? null : equipo }
}
