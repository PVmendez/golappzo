// Partidos en el celular (US-03, US-02). Toda escritura entra a la cola de subida.
import { nuevoId } from '../../shared/ids'
import type { Equipo, Formato, Id, Partido, PartidoJugador } from '../../shared/tipos'
import { LIMITES } from '../../shared/validacion'
import { claveCompuesta, db, encolar } from './db'
import { dejarDeMarcar, marcarEsteCelular } from './marcador'

/** Duración fija del partido en el MVP. */
export const DURACION_MIN = 60

/** Ya hay un partido en curso en el grupo (a lo sumo uno por grupo, spec 0.5). */
export class PartidoEnCursoError extends Error {
  constructor(readonly partido: Partido) {
    super('Ya hay un partido en curso en el grupo.')
    this.name = 'PartidoEnCursoError'
  }
}

/** El partido no está en este celular. */
export class PartidoNoEncontradoError extends Error {
  constructor(readonly partidoId: Id) {
    super('El partido no está en este celular.')
    this.name = 'PartidoNoEncontradoError'
  }
}

/** El armado no es válido (equipo vacío, jugador ajeno, formato o intervalo fuera de rango). */
export class ArmadoInvalidoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ArmadoInvalidoError'
  }
}

export interface ArmadoPartido {
  grupoId: Id
  formato: Formato
  cambioArqueroMin: number
  /** jugadorId → equipo, solo los presentes. */
  equipos: Record<Id, Equipo>
}

/**
 * Empieza un partido: guarda el Partido y un PartidoJugador por presente y los encola, todo
 * en una sola transacción. Después deja este celular como marcador.
 * Tira PartidoEnCursoError si el grupo ya tiene un partido en curso y ArmadoInvalidoError si
 * un equipo queda vacío, hay un jugador que no es del grupo o el formato/intervalo no valen.
 * Si tira, no escribe nada.
 */
export async function empezarPartido(armado: ArmadoPartido): Promise<Partido> {
  const { grupoId, formato, cambioArqueroMin, equipos } = armado
  if (formato !== 5 && formato !== 7) throw new ArmadoInvalidoError('El formato tiene que ser Fútbol 5 o Fútbol 7.')
  const { min, max } = LIMITES.cambioArqueroMin
  if (!Number.isInteger(cambioArqueroMin) || cambioArqueroMin < min || cambioArqueroMin > max) {
    throw new ArmadoInvalidoError(`El cambio de arquero tiene que ser de ${min} a ${max} min.`)
  }
  const presentes = Object.entries(equipos)
  if (presentes.some(([, e]) => e !== 'A' && e !== 'B')) throw new ArmadoInvalidoError('El equipo tiene que ser A o B.')
  if (!presentes.some(([, e]) => e === 'A') || !presentes.some(([, e]) => e === 'B')) {
    throw new ArmadoInvalidoError('Asigná al menos un jugador a cada equipo')
  }

  const partido = await db.transaction('rw', [db.partidos, db.partidoJugadores, db.jugadores, db.pendientes], async () => {
    const enCurso = await buscarEnCurso(grupoId)
    if (enCurso) throw new PartidoEnCursoError(enCurso)
    const jugadores = await db.jugadores.bulkGet(presentes.map(([id]) => id))
    if (jugadores.some((j) => !j || j.grupoId !== grupoId)) {
      throw new ArmadoInvalidoError('Hay un jugador que no es del grupo.')
    }
    const partido: Partido = {
      id: nuevoId(),
      grupoId,
      formato,
      duracionMin: DURACION_MIN,
      cambioArqueroMin,
      empezadoEn: Date.now(),
      terminadoEn: null,
    }
    const pjs: PartidoJugador[] = presentes.map(([jugadorId, equipo]) => ({ partidoId: partido.id, jugadorId, equipo }))
    await db.partidos.add(partido)
    await db.partidoJugadores.bulkAdd(pjs)
    await encolar(grupoId, 'partido', partido.id)
    for (const pj of pjs) await encolar(grupoId, 'partidoJugador', claveCompuesta(pj.partidoId, pj.jugadorId))
    return partido
  })
  marcarEsteCelular(partido.id)
  return partido
}

async function buscarEnCurso(grupoId: Id): Promise<Partido | undefined> {
  // terminadoEn null no se puede indexar en IndexedDB: se filtra en memoria (pocos partidos por grupo).
  const enCurso = await db.partidos
    .where('[grupoId+empezadoEn]')
    .between([grupoId, -Infinity], [grupoId, Infinity])
    .reverse()
    .filter((p) => p.terminadoEn === null)
    .first()
  return enCurso
}

/** El partido en curso del grupo (terminadoEn nulo), o undefined si no hay. */
export async function partidoEnCurso(grupoId: Id): Promise<Partido | undefined> {
  return buscarEnCurso(grupoId)
}

/** El partido más reciente del grupo por empezadoEn, terminado o no; undefined si no hay. */
export async function ultimoPartido(grupoId: Id): Promise<Partido | undefined> {
  return db.partidos.where('[grupoId+empezadoEn]').between([grupoId, -Infinity], [grupoId, Infinity]).last()
}

/**
 * Termina el partido (US-07): fija `terminadoEn = Date.now()` y lo encola en una sola
 * transacción; después este celular deja de marcarlo (borra `golappzo:marcador:<id>`).
 * Si ya estaba terminado no cambia nada y lo devuelve tal cual. Tira PartidoNoEncontradoError
 * (sin escribir nada) si el partido no está en el celular.
 */
export async function terminarPartido(partidoId: Id): Promise<Partido> {
  const partido = await db.transaction('rw', db.partidos, db.pendientes, async () => {
    const actual = await db.partidos.get(partidoId)
    if (!actual) throw new PartidoNoEncontradoError(partidoId)
    if (actual.terminadoEn !== null) return actual
    const terminado: Partido = { ...actual, terminadoEn: Math.max(Date.now(), actual.empezadoEn) }
    await db.partidos.put(terminado)
    await encolar(terminado.grupoId, 'partido', terminado.id)
    return terminado
  })
  dejarDeMarcar(partidoId)
  return partido
}

/** Partidos terminados del grupo, del más reciente (por terminadoEn) al más viejo. */
export async function partidosTerminados(grupoId: Id): Promise<Partido[]> {
  const todos = await db.partidos.where('grupoId').equals(grupoId).toArray()
  return todos
    .filter((p) => p.terminadoEn !== null)
    .sort((a, b) => b.terminadoEn! - a.terminadoEn! || b.empezadoEn - a.empezadoEn || (a.id < b.id ? -1 : 1))
}

/** El último partido terminado del grupo, o undefined si no hay. */
export async function ultimoPartidoTerminado(grupoId: Id): Promise<Partido | undefined> {
  return (await partidosTerminados(grupoId))[0]
}
