// US-07 (#7) y US-11 (#12): textos y reglas puras del Resumen del partido, el diálogo de
// "Terminar partido" y el aviso para puntuar del hub.
import type { Equipo, Id } from '../../shared/tipos'

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'] as const

/** Fecha corta rioplatense en hora local (spec 0.7): "mar 1/12 · 20:05". */
export function fechaCorta(ms: number): string {
  const d = new Date(ms)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${diaCorto(ms)} · ${hh}:${mm}`
}

/** Solo el día: "mar 1/12". */
export function diaCorto(ms: number): string {
  const d = new Date(ms)
  return `${DIAS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`
}

/** "7 – 5" (raya U+2013). */
export function textoResultado(a: number, b: number): string {
  return `${a} – ${b}`
}

/** Texto del diálogo de "Terminar partido": "Va 7 – 5." */
export function textoVa(a: number, b: number): string {
  return `Va ${textoResultado(a, b)}.`
}

/** "1 gol" / "2 goles"; null si no hizo. */
export function textoGoles(n: number): string | null {
  if (n <= 0) return null
  return n === 1 ? '1 gol' : `${n} goles`
}

/** "1 asist." / "2 asist."; null si no hizo. */
export function textoAsistencias(n: number): string | null {
  return n > 0 ? `${n} asist.` : null
}

/** "Juan" o "Rulo (inv.)". */
export function nombreConInvitado(nombre: string, invitado: boolean): string {
  return invitado ? `${nombre} (inv.)` : nombre
}

export const TEXTO_GUARDADO_LOCAL = 'Guardado en este celular. Se sube cuando vuelva la señal.'
export const TEXTO_GUARDADO_NUBE = 'Guardado en la nube'

/** Estado de guardado del Resumen según los pendientes del grupo. */
export function textoGuardado(pendientes: number): string {
  return pendientes > 0 ? TEXTO_GUARDADO_LOCAL : TEXTO_GUARDADO_NUBE
}

/** "Puntuá a tus compañeros del partido del mar 1/12" (aviso del hub, US-11). */
export function textoAvisoPuntuar(empezadoEn: number): string {
  return `Puntuá a tus compañeros del partido del ${diaCorto(empezadoEn)}`
}

interface JugadorResumible {
  id: Id
  nombre: string
  invitado: boolean
  equipo: Equipo
}

export interface FilaResumen {
  id: Id
  nombre: string
  goles: number
  asistencias: number
}

/**
 * Filas de un equipo para el Resumen: todos los que jugaron, ordenados por goles (desc),
 * después asistencias (desc) y si no, en el orden recibido (alfabético).
 */
export function filasEquipo(
  jugadores: readonly JugadorResumible[],
  equipo: Equipo,
  goles: Readonly<Record<Id, number>>,
  asistencias: Readonly<Record<Id, number>>,
): FilaResumen[] {
  return jugadores
    .filter((j) => j.equipo === equipo)
    .map((j, i) => ({
      fila: {
        id: j.id,
        nombre: nombreConInvitado(j.nombre, j.invitado),
        goles: goles[j.id] ?? 0,
        asistencias: asistencias[j.id] ?? 0,
      },
      i,
    }))
    .sort((x, y) => y.fila.goles - x.fila.goles || y.fila.asistencias - x.fila.asistencias || x.i - y.i)
    .map(({ fila }) => fila)
}
