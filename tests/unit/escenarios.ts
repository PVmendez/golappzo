// Datos de prueba para los tests del Worker de US-12 (#19): un grupo con jugadores (uno
// invitado), partidos terminados con goles, asistencias, un gol deshecho y un partido en curso.
// Se sube por POST /sync como lo haría un celular. Infraestructura de tests.
import type { Evento, Grupo, Jugador, LoteSync, Partido, PartidoJugador, Puntuacion } from '../../shared/tipos'
import { subirLote, type Nube } from './nube'

export const HORA = 60 * 60_000

export interface GrupoSembrado {
  grupo: Grupo
  jugadores: Jugador[]
  partidos: Partido[]
  partidoJugadores: PartidoJugador[]
  eventos: Evento[]
  puntuaciones: Puntuacion[]
  /** id del jugador por nombre */
  id: (nombre: string) => string
}

let contador = 0
const uuid = () => crypto.randomUUID()

/**
 * Grupo con Juan, Pedro, Tincho, Nico (habituales) y "Primo" (invitado).
 * - P1 (terminado): Juan y Tincho (A) vs Pedro y Nico (B). Goles: Juan (asist. Tincho), Juan, Pedro. 2–1.
 * - P2 (terminado, `ultimoPartidoEn`): mismos equipos. Gol de Juan deshecho; gol de Tincho (asist. Juan). 1–0.
 * - P3 (en curso): gol de Juan (no cuenta).
 * - Estrellas en P1: Pedro→Juan 4, Nico→Juan 5, Juan→Pedro 3.
 */
export function datosGrupo(grupoId: string, nombre: string, base = new Date(2026, 11, 1, 20, 5).getTime()): GrupoSembrado {
  contador++
  const grupo: Grupo = { id: grupoId, nombre, creadoEn: base - 30 * 24 * HORA }
  const nombres = ['Juan', 'Pedro', 'Tincho', 'Nico', 'Primo']
  const jugadores: Jugador[] = nombres.map((n, i) => ({
    id: uuid(),
    grupoId,
    nombre: n,
    invitado: n === 'Primo',
    creadoEn: grupo.creadoEn + i + 1,
  }))
  const id = (n: string) => jugadores[nombres.indexOf(n)].id
  const partido = (offset: number, terminado: boolean): Partido => ({
    id: uuid(),
    grupoId,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: base + offset,
    terminadoEn: terminado ? base + offset + HORA : null,
  })
  const p1 = partido(-7 * 24 * HORA, true)
  const p2 = partido(0, true)
  const p3 = partido(2 * HORA, false)
  const partidos = [p1, p2, p3]
  const partidoJugadores: PartidoJugador[] = partidos.flatMap((p) => [
    { partidoId: p.id, jugadorId: id('Juan'), equipo: 'A' as const },
    { partidoId: p.id, jugadorId: id('Tincho'), equipo: 'A' as const },
    { partidoId: p.id, jugadorId: id('Pedro'), equipo: 'B' as const },
    { partidoId: p.id, jugadorId: id('Nico'), equipo: 'B' as const },
  ])
  const ev = (p: Partido, min: number, tipo: Evento['tipo'], jugador: string | null, ref: string | null = null): Evento => ({
    id: uuid(),
    partidoId: p.id,
    tipo,
    jugadorId: jugador === null ? null : id(jugador),
    eventoRef: ref,
    minutoMs: min * 60_000,
    creadoEn: p.empezadoEn + min * 60_000,
  })
  const g1 = ev(p1, 5, 'gol', 'Juan')
  const g2 = ev(p1, 20, 'gol', 'Juan')
  const g3 = ev(p1, 30, 'gol', 'Pedro')
  const g4 = ev(p2, 10, 'gol', 'Juan')
  const g5 = ev(p2, 25, 'gol', 'Tincho')
  const g6 = ev(p3, 3, 'gol', 'Juan')
  const eventos: Evento[] = [
    g1,
    ev(p1, 5, 'asistencia', 'Tincho', g1.id),
    g2,
    g3,
    g4,
    ev(p2, 11, 'deshacer', null, g4.id),
    g5,
    ev(p2, 25, 'asistencia', 'Juan', g5.id),
    g6,
  ]
  const pu = (de: string, a: string, estrellas: number): Puntuacion => ({
    id: `pu${contador}x${de}x${a}`,
    partidoId: p1.id,
    deJugadorId: id(de),
    aJugadorId: id(a),
    estrellas,
    actualizadoEn: p1.terminadoEn! + HORA,
  })
  // Solo entre compañeros de equipo: Juan y Tincho en el A, Pedro y Nico en el B.
  const puntuaciones = [pu('Tincho', 'Juan', 4), pu('Pedro', 'Nico', 5), pu('Nico', 'Pedro', 3)]
  return { grupo, jugadores, partidos, partidoJugadores, eventos, puntuaciones, id }
}

/** Sube el grupo entero (sin puntuaciones o con ellas) a la nube. Tira si la nube no responde 200. */
export async function sembrarGrupo(nube: Nube, datos: GrupoSembrado, { conPuntuaciones = true } = {}): Promise<void> {
  const { grupo, jugadores, partidos, partidoJugadores, eventos, puntuaciones } = datos
  const lote: LoteSync = { grupo, jugadores, partidos, partidoJugadores, eventos }
  if (conPuntuaciones) lote.puntuaciones = puntuaciones
  const res = await subirLote(nube, grupo.id, lote)
  if (res.status !== 200) throw new Error(`no se pudo sembrar el grupo: ${res.status} ${await res.text()}`)
}

/** Grupo mínimo (solo nombre, sin jugadores ni partidos). */
export async function sembrarGrupoVacio(nube: Nube, grupoId: string, nombre: string, creadoEn = Date.now()): Promise<void> {
  const res = await subirLote(nube, grupoId, { grupo: { id: grupoId, nombre, creadoEn }, jugadores: [], partidos: [], partidoJugadores: [], eventos: [] })
  if (res.status !== 200) throw new Error(`no se pudo sembrar el grupo: ${res.status} ${await res.text()}`)
}
