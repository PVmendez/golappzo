// Marcador y estadísticas de un partido como funciones puras sobre su lista de eventos
// (docs/arquitectura.md, "Eventos del partido"). Las usan la PWA y, si hace falta, el Worker.
//
// Reglas:
// - Un gol cuenta si ningún `deshacer` lo refiere.
// - Una asistencia cuenta si su gol cuenta; si un gol tiene varias (dos celulares), cuenta
//   solo la primera por creadoEn.
// - Un `deshacer` que refiere a algo que no es un gol (o que no existe) se ignora.
// - El orden es por creadoEn (desempate: gol antes que asistencia, después id), nunca por el
//   orden de la lista. Ninguna función modifica la lista que recibe.
import type { Equipo, Evento, Id, PartidoJugador } from './tipos'

export type Marcador = Record<Equipo, number>

const PRIORIDAD: Record<Evento['tipo'], number> = { gol: 0, asistencia: 1, deshacer: 2 }

/** Comparador por creadoEn, con desempate estable (tipo y después id). */
export function compararEventos(a: Evento, b: Evento): number {
  return (
    a.creadoEn - b.creadoEn || PRIORIDAD[a.tipo] - PRIORIDAD[b.tipo] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  )
}

/**
 * Goles y asistencias que cuentan, ordenados por creadoEn, sin los `deshacer` ni lo que
 * anularon. Es la base del resto de las funciones.
 */
export function eventosVigentes(eventos: readonly Evento[]): Evento[] {
  const ordenados = [...eventos].sort(compararEventos)
  const goles = new Map<Id, Evento>()
  for (const e of ordenados) if (e.tipo === 'gol') goles.set(e.id, e)

  const anulados = new Set<Id>()
  for (const e of ordenados) {
    if (e.tipo === 'deshacer' && e.eventoRef !== null && goles.has(e.eventoRef)) anulados.add(e.eventoRef)
  }

  const conAsistencia = new Set<Id>()
  const vigentes: Evento[] = []
  for (const e of ordenados) {
    if (e.tipo === 'gol') {
      if (!anulados.has(e.id)) vigentes.push(e)
    } else if (e.tipo === 'asistencia') {
      const ref = e.eventoRef
      if (ref === null || !goles.has(ref) || anulados.has(ref) || conAsistencia.has(ref)) continue
      conAsistencia.add(ref)
      vigentes.push(e)
    }
  }
  return vigentes
}

/**
 * Goles vigentes de cada equipo. El equipo sale de `partidoJugadores` (el del partido del
 * evento); un gol de alguien que no está en el partido no suma.
 */
export function calcularMarcador(eventos: readonly Evento[], partidoJugadores: readonly PartidoJugador[]): Marcador {
  const equipoDe = new Map<string, Equipo>()
  for (const pj of partidoJugadores) equipoDe.set(`${pj.partidoId}|${pj.jugadorId}`, pj.equipo)
  const marcador: Marcador = { A: 0, B: 0 }
  for (const e of eventosVigentes(eventos)) {
    if (e.tipo !== 'gol' || e.jugadorId === null) continue
    const equipo = equipoDe.get(`${e.partidoId}|${e.jugadorId}`)
    if (equipo) marcador[equipo] += 1
  }
  return marcador
}

function contarPorJugador(eventos: readonly Evento[], tipo: 'gol' | 'asistencia'): Record<Id, number> {
  const cuenta: Record<Id, number> = {}
  for (const e of eventosVigentes(eventos)) {
    if (e.tipo === tipo && e.jugadorId !== null) cuenta[e.jugadorId] = (cuenta[e.jugadorId] ?? 0) + 1
  }
  return cuenta
}

/** jugadorId → goles vigentes (solo aparecen los que tienen al menos uno). */
export function golesPorJugador(eventos: readonly Evento[]): Record<Id, number> {
  return contarPorJugador(eventos, 'gol')
}

/** jugadorId → asistencias vigentes (solo aparecen los que tienen al menos una). */
export function asistenciasPorJugador(eventos: readonly Evento[]): Record<Id, number> {
  return contarPorJugador(eventos, 'asistencia')
}

/** El último gol vigente por creadoEn (el que anula "Deshacer"), o null si no hay. */
export function ultimoGolVigente(eventos: readonly Evento[]): Evento | null {
  const vigentes = eventosVigentes(eventos)
  for (let i = vigentes.length - 1; i >= 0; i--) if (vigentes[i].tipo === 'gol') return vigentes[i]
  return null
}
