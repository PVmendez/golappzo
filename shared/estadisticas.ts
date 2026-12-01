// Estadísticas del grupo (US-08) como función pura sobre lo local: partidos, armados, eventos,
// jugadores y estrellas recibidas. La usa la PWA (useEstadisticas) y, si hace falta, el Worker.
//
// Reglas (docs/especificacion.md, US-08 "Datos"):
// - Solo cuentan partidos con terminadoEn no nulo; armados y eventos de partidos en curso o
//   que no están en `partidos` se ignoran.
// - Una fila por jugador (por id) con al menos 1 partido terminado jugado.
// - G / A con las reglas de shared/marcador.ts (eventosVigentes).
// - V / E / D: el resultado de cada partido terminado (calcularMarcador) visto desde el equipo
//   del jugador en ese partido (PartidoJugador.equipo). % de victorias = V / PJ.
// - Orden: goles desc → asistencias desc → promedio desc → nombre (es, sin mayúsculas ni
//   acentos) → id (para que el resultado no dependa del orden de entrada).
// - No modifica nada de lo que recibe.
import { calcularMarcador, eventosVigentes } from './marcador'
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
  /** Partidos terminados que ganó su equipo. victorias + empates + derrotas = pj. */
  victorias: number
  empates: number
  derrotas: number
  /** victorias / pj × 100, sin redondear (0 a 100). */
  porcentajeVictorias: number
}

export type ResultadoPartido = 'victoria' | 'empate' | 'derrota'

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
  const armados: PartidoJugador[] = [] // sin repetidos y solo de partidos terminados
  for (const x of partidoJugadores) {
    if (!terminados.has(x.partidoId)) continue
    const clave = `${x.partidoId}|${x.jugadorId}`
    if (vistos.has(clave)) continue
    vistos.add(clave)
    armados.push(x)
    pj.set(x.jugadorId, (pj.get(x.jugadorId) ?? 0) + 1)
  }

  const goles = new Map<Id, number>()
  const asistencias = new Map<Id, number>()
  const relevantes = eventos.filter((e) => terminados.has(e.partidoId))
  const resultados = resultadosPorJugador(armados, relevantes)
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
      ...(resultados.get(jugadorId) ?? SIN_RESULTADOS),
    })
  }
  return filas.sort(compararFilas)
}

type Resultados = Pick<FilaEstadisticas, 'victorias' | 'empates' | 'derrotas' | 'porcentajeVictorias'>

const SIN_RESULTADOS: Resultados = { victorias: 0, empates: 0, derrotas: 0, porcentajeVictorias: 0 }

/** Resultado de un partido para un equipo, según el marcador final. */
export function resultadoDe(equipo: PartidoJugador['equipo'], a: number, b: number): ResultadoPartido {
  const propios = equipo === 'A' ? a : b
  const rivales = equipo === 'A' ? b : a
  return propios > rivales ? 'victoria' : propios < rivales ? 'derrota' : 'empate'
}

/**
 * V / E / D de cada jugador sobre armados ya filtrados (sin repetidos, solo partidos
 * terminados) y los eventos de esos partidos.
 */
function resultadosPorJugador(armados: readonly PartidoJugador[], eventos: readonly Evento[]): Map<Id, Resultados> {
  const armadosDe = new Map<Id, PartidoJugador[]>()
  for (const x of armados) agregar(armadosDe, x.partidoId, x)
  const eventosDe = new Map<Id, Evento[]>()
  for (const e of eventos) agregar(eventosDe, e.partidoId, e)

  const res = new Map<Id, Resultados>()
  for (const [partidoId, delPartido] of armadosDe) {
    const marcador = calcularMarcador(eventosDe.get(partidoId) ?? [], delPartido)
    for (const x of delPartido) {
      const r = res.get(x.jugadorId) ?? { ...SIN_RESULTADOS }
      const resultado = resultadoDe(x.equipo, marcador.A, marcador.B)
      if (resultado === 'victoria') r.victorias += 1
      else if (resultado === 'empate') r.empates += 1
      else r.derrotas += 1
      res.set(x.jugadorId, r)
    }
  }
  for (const r of res.values()) r.porcentajeVictorias = (r.victorias / (r.victorias + r.empates + r.derrotas)) * 100
  return res
}

function agregar<T>(mapa: Map<Id, T[]>, clave: Id, valor: T): void {
  const lista = mapa.get(clave)
  if (lista) lista.push(valor)
  else mapa.set(clave, [valor])
}
