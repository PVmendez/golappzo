// Goles, deshacer y asistencias en el celular (US-04, US-05, US-09). Cada evento se escribe
// con su pendiente en una sola transacción de Dexie; los eventos solo se agregan.
import { nuevoId } from '../../shared/ids'
import { eventosVigentes, ultimoGolVigente } from '../../shared/marcador'
import type { Evento, Id, Partido, TipoEvento } from '../../shared/tipos'
import { db, encolar } from './db'

/** El evento no se puede registrar (partido terminado o ajeno, jugador que no juega, etc.). */
export class EventoInvalidoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'EventoInvalidoError'
  }
}

const tablas = () => [db.partidos, db.partidoJugadores, db.eventos, db.pendientes]

async function partidoEnCursoPorId(partidoId: Id): Promise<Partido> {
  const partido = await db.partidos.get(partidoId)
  if (!partido) throw new EventoInvalidoError('El partido no está en este celular.')
  if (partido.terminadoEn !== null) throw new EventoInvalidoError('El partido ya terminó.')
  return partido
}

async function eventosDelPartido(partidoId: Id): Promise<Evento[]> {
  return db.eventos.where('[partidoId+creadoEn]').between([partidoId, -Infinity], [partidoId, Infinity]).toArray()
}

/**
 * Agrega un evento y su pendiente. `creadoEn` es la hora del toque, pero nunca menor o igual
 * al último evento del partido: así dos toques en el mismo milisegundo quedan ordenados y
 * "Deshacer" siempre anula el último de verdad.
 */
async function agregar(
  partido: Partido,
  previos: Evento[],
  tipo: TipoEvento,
  jugadorId: Id | null,
  eventoRef: Id | null,
): Promise<Evento> {
  const ahora = Date.now()
  const ultimo = previos.reduce((max, e) => Math.max(max, e.creadoEn), -Infinity)
  const evento: Evento = {
    id: nuevoId(),
    partidoId: partido.id,
    tipo,
    jugadorId,
    eventoRef,
    minutoMs: Math.max(0, ahora - partido.empezadoEn),
    creadoEn: Math.max(ahora, ultimo + 1),
  }
  await db.eventos.add(evento)
  await encolar(partido.grupoId, 'evento', evento.id)
  return evento
}

/**
 * Registra un gol de `jugadorId` en el partido en curso. Tira EventoInvalidoError (sin
 * escribir nada) si el partido no está o terminó, o si el jugador no juega este partido.
 */
export async function registrarGol(partidoId: Id, jugadorId: Id): Promise<Evento> {
  return db.transaction('rw', tablas(), async () => {
    const partido = await partidoEnCursoPorId(partidoId)
    const pj = await db.partidoJugadores.get([partidoId, jugadorId])
    if (!pj) throw new EventoInvalidoError('Ese jugador no juega este partido.')
    return agregar(partido, await eventosDelPartido(partidoId), 'gol', jugadorId, null)
  })
}

/**
 * Anula el último gol vigente del partido en curso (sin confirmación) agregando un evento
 * `deshacer`; su asistencia cae con él. Devuelve el `deshacer` o null si no hay goles vivos
 * (no escribe nada). Tira EventoInvalidoError si el partido no está o terminó.
 */
export async function deshacerUltimoGol(partidoId: Id): Promise<Evento | null> {
  return (await deshacerUltimoGolConGoleador(partidoId))?.deshacer ?? null
}

/**
 * Igual que deshacerUltimoGol, pero devuelve también el jugador del gol anulado (para el aviso
 * "Gol de Pedro anulado" sin depender de que la lectura reactiva haya llegado). null si no
 * había goles vivos.
 */
export async function deshacerUltimoGolConGoleador(
  partidoId: Id,
): Promise<{ deshacer: Evento; goleadorId: Id | null } | null> {
  return db.transaction('rw', tablas(), async () => {
    const partido = await partidoEnCursoPorId(partidoId)
    const previos = await eventosDelPartido(partidoId)
    const gol = ultimoGolVigente(previos)
    if (!gol) return null
    const deshacer = await agregar(partido, previos, 'deshacer', null, gol.id)
    return { deshacer, goleadorId: gol.jugadorId }
  })
}

/**
 * Registra que `jugadorId` asistió el gol `golId`. Tira EventoInvalidoError (sin escribir
 * nada) si el gol no existe, no es un gol, está deshecho o ya tiene asistencia; si el
 * partido terminó; o si el asistidor no es compañero de equipo del goleador en ese partido.
 */
export async function registrarAsistencia(golId: Id, jugadorId: Id): Promise<Evento> {
  return db.transaction('rw', tablas(), async () => {
    const gol = await db.eventos.get(golId)
    if (!gol || gol.tipo !== 'gol' || gol.jugadorId === null) throw new EventoInvalidoError('Ese gol no existe.')
    const partido = await partidoEnCursoPorId(gol.partidoId)
    const previos = await eventosDelPartido(partido.id)
    const vigentes = eventosVigentes(previos)
    if (!vigentes.some((e) => e.id === golId)) throw new EventoInvalidoError('Ese gol fue anulado.')
    if (previos.some((e) => e.tipo === 'asistencia' && e.eventoRef === golId)) {
      throw new EventoInvalidoError('Ese gol ya tiene asistencia.')
    }
    if (jugadorId === gol.jugadorId) throw new EventoInvalidoError('Un jugador no se puede asistir a sí mismo.')
    const [goleador, asistidor] = await db.partidoJugadores.bulkGet([
      [partido.id, gol.jugadorId],
      [partido.id, jugadorId],
    ])
    if (!asistidor || !goleador || asistidor.equipo !== goleador.equipo) {
      throw new EventoInvalidoError('Solo asiste un compañero de equipo.')
    }
    return agregar(partido, previos, 'asistencia', jugadorId, golId)
  })
}
