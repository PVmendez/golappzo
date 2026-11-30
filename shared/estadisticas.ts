// Estadísticas del grupo (US-08) como función pura sobre lo local: partidos, armados, eventos,
// jugadores y estrellas recibidas. La usa la PWA (useEstadisticas) y, si hace falta, el Worker.
//
// Reglas (docs/especificacion.md, US-08 "Datos"):
// - Solo cuentan partidos con terminadoEn no nulo; armados y eventos de partidos en curso o
//   que no están en `partidos` se ignoran.
// - Una fila por jugador (por id) con al menos 1 partido terminado jugado.
// - G / A con las reglas de shared/marcador.ts (eventosVigentes).
// - Orden: goles desc → asistencias desc → promedio desc → nombre (es, sin mayúsculas ni
//   acentos) → id (para que el resultado no dependa del orden de entrada).
// - No modifica nada de lo que recibe.
import { eventosVigentes } from './marcador'
import type { Evento, Id, Jugador, Partido, PartidoJugador } from './tipos'

export interface EstrellasRecibidas {
  cantidad: number
  suma: number
}

export interface FilaEstadisticas {
  jugadorId: Id
  /** Tal cual; el "(inv.)" lo agrega la pantalla. */
  nombre: string
  invitado: boolean
  /** Partidos terminados donde está en PartidoJugador. */
  pj: number
  /** Goles vigentes en partidos terminados. */
  goles: number
  /** Asistencias vigentes en partidos terminados. */
  asistencias: number
  /** goles / pj, sin redondear. */
  promedio: number
  /** suma / cantidad de estrellas recibidas; null si no tiene. */
  estrellas: number | null
}

function compararNombres(a: string, b: string): number {
  return a.localeCompare(b, 'es', { sensitivity: 'base' })
}

export function compararFilas(a: FilaEstadisticas, b: FilaEstadisticas): number {
  return (
    b.goles - a.goles ||
    b.asistencias - a.asistencias ||
    b.promedio - a.promedio ||
    compararNombres(a.nombre, b.nombre) ||
    (a.jugadorId < b.jugadorId ? -1 : a.jugadorId > b.jugadorId ? 1 : 0)
  )
}

export function calcularEstadisticas(
  partidos: readonly Partido[],
  partidoJugadores: readonly PartidoJugador[],
  eventos: readonly Evento[],
  jugadores: readonly Jugador[],
  estrellas: Readonly<Record<Id, EstrellasRecibidas>> = {},
): FilaEstadisticas[] {
  const terminados = new Set(partidos.filter((p) => p.terminadoEn !== null).map((p) => p.id))

  const pj = new Map<Id, number>()
  const vistos = new Set<string>()
  for (const x of partidoJugadores) {
    if (!terminados.has(x.partidoId)) continue
    const clave = `${x.partidoId}|${x.jugadorId}`
    if (vistos.has(clave)) continue
    vistos.add(clave)
    pj.set(x.jugadorId, (pj.get(x.jugadorId) ?? 0) + 1)
  }

  const goles = new Map<Id, number>()
  const asistencias = new Map<Id, number>()
  const relevantes = eventos.filter((e) => terminados.has(e.partidoId))
  for (const e of eventosVigentes(relevantes)) {
    if (e.jugadorId === null) continue
    const cuenta = e.tipo === 'gol' ? goles : e.tipo === 'asistencia' ? asistencias : null
    if (cuenta) cuenta.set(e.jugadorId, (cuenta.get(e.jugadorId) ?? 0) + 1)
  }

  const filas: FilaEstadisticas[] = []
  const porId = new Map(jugadores.map((j) => [j.id, j]))
  for (const [jugadorId, partidosJugados] of pj) {
    const j = porId.get(jugadorId)
    if (!j) continue // todavía no llegó a este celular
    const g = goles.get(jugadorId) ?? 0
    const est = Object.prototype.hasOwnProperty.call(estrellas, jugadorId) ? estrellas[jugadorId] : undefined
    filas.push({
      jugadorId,
      nombre: j.nombre,
      invitado: j.invitado,
      pj: partidosJugados,
      goles: g,
      asistencias: asistencias.get(jugadorId) ?? 0,
      promedio: g / partidosJugados,
      estrellas: est && est.cantidad > 0 ? est.suma / est.cantidad : null,
    })
  }
  return filas.sort(compararFilas)
}
