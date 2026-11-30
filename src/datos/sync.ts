// Cola de subida y descarga de un grupo. La UI no llama a la red: esto es lo único que lo hace.
import type {
  Evento,
  Grupo,
  Id,
  Jugador,
  LoteSync,
  Partido,
  PartidoJugador,
  RespuestaGrupo,
} from '../../shared/tipos'
import { parsearLote } from '../../shared/validacion'
import { db, SEPARADOR_CLAVE, type EntidadPendiente, type Pendiente } from './db'
import { marcarRed } from './red'

export interface OpcionesRed {
  /** fetch a usar (tests). Por defecto el global. */
  fetch?: typeof fetch
}

export type ResultadoSync =
  | { ok: true; enviados: number }
  | { ok: false; motivo: 'sin-red' | 'rechazado' | 'error'; status?: number }

export type ResultadoDescarga = 'ok' | 'no-existe' | 'sin-red' | 'error'

/** Pendientes que viajan como máximo en un POST (el Worker acepta lotes más grandes). */
export const MAX_PENDIENTES_POR_LOTE = 500

const urlGrupo = (grupoId: Id) => `/api/grupos/${encodeURIComponent(grupoId)}`

export async function contarPendientes(grupoId: Id): Promise<number> {
  return db.pendientes.where('grupoId').equals(grupoId).count()
}

// Copias con solo los campos del contrato (el Worker rechaza campos desconocidos).
const soloGrupo = (g: Grupo): Grupo => ({ id: g.id, nombre: g.nombre, creadoEn: g.creadoEn })
const soloJugador = (j: Jugador): Jugador => ({
  id: j.id,
  grupoId: j.grupoId,
  nombre: j.nombre,
  invitado: j.invitado,
  creadoEn: j.creadoEn,
})
const soloPartido = (p: Partido): Partido => ({
  id: p.id,
  grupoId: p.grupoId,
  formato: p.formato,
  duracionMin: p.duracionMin,
  cambioArqueroMin: p.cambioArqueroMin,
  empezadoEn: p.empezadoEn,
  terminadoEn: p.terminadoEn,
})
const soloPartidoJugador = (pj: PartidoJugador): PartidoJugador => ({
  partidoId: pj.partidoId,
  jugadorId: pj.jugadorId,
  equipo: pj.equipo,
})
const soloEvento = (e: Evento): Evento => ({
  id: e.id,
  partidoId: e.partidoId,
  tipo: e.tipo,
  jugadorId: e.jugadorId,
  eventoRef: e.eventoRef,
  minutoMs: e.minutoMs,
  creadoEn: e.creadoEn,
})

const definida = <T>(x: T | undefined): x is T => x !== undefined

/** Arma el LoteSync con el estado actual de cada entidad pendiente. */
async function armarLote(grupoId: Id, pendientes: Pendiente[]): Promise<LoteSync> {
  const claves = (entidad: EntidadPendiente) => [
    ...new Set(pendientes.filter((p) => p.entidad === entidad).map((p) => p.clave)),
  ]
  return db.transaction('r', [db.grupos, db.jugadores, db.partidos, db.partidoJugadores, db.eventos], async () => {
    const grupo = await db.grupos.get(grupoId)
    const pjClaves = claves('partidoJugador').map((c) => c.split(SEPARADOR_CLAVE) as [Id, Id])
    const lote: LoteSync = {
      jugadores: (await db.jugadores.bulkGet(claves('jugador'))).filter(definida).map(soloJugador),
      partidos: (await db.partidos.bulkGet(claves('partido'))).filter(definida).map(soloPartido),
      partidoJugadores: (await db.partidoJugadores.bulkGet(pjClaves)).filter(definida).map(soloPartidoJugador),
      eventos: (await db.eventos.bulkGet(claves('evento'))).filter(definida).map(soloEvento),
    }
    // El grupo va siempre: es idempotente y garantiza que exista en la nube antes que sus hijos.
    if (grupo) lote.grupo = soloGrupo(grupo)
    return lote
  })
}

async function sincronizarAhora(grupoId: Id, opciones: OpcionesRed): Promise<ResultadoSync> {
  const pendientes = await db.pendientes.where('grupoId').equals(grupoId).limit(MAX_PENDIENTES_POR_LOTE).toArray()
  if (pendientes.length === 0) return { ok: true, enviados: 0 }
  const lote = await armarLote(grupoId, pendientes)
  const hacerFetch = opciones.fetch ?? globalThis.fetch

  let respuesta: Response
  try {
    respuesta = await hacerFetch(`${urlGrupo(grupoId)}/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(lote),
    })
  } catch {
    marcarRed(false)
    return { ok: false, motivo: 'sin-red' }
  }
  marcarRed(true)
  if (!respuesta.ok) {
    return { ok: false, motivo: respuesta.status >= 500 ? 'error' : 'rechazado', status: respuesta.status }
  }
  // Solo se borra lo que viajó: lo escrito mientras tanto queda para la próxima.
  await db.pendientes.bulkDelete(pendientes.map((p) => p.seq!))
  return { ok: true, enviados: pendientes.length }
}

const enCurso = new Map<Id, Promise<ResultadoSync>>()

/**
 * Sube a la nube hasta MAX_PENDIENTES_POR_LOTE pendientes del grupo en un POST. Nunca tira:
 * devuelve { ok: false, motivo } si no hay red o la nube responde error, y la cola queda
 * igual. Llamadas simultáneas para el mismo grupo se encadenan (no viaja el lote dos veces).
 */
export function sincronizar(grupoId: Id, opciones: OpcionesRed = {}): Promise<ResultadoSync> {
  const anterior = enCurso.get(grupoId) ?? Promise.resolve<ResultadoSync>({ ok: true, enviados: 0 })
  const esta = anterior
    .catch(() => undefined)
    .then(() => sincronizarAhora(grupoId, opciones))
    .catch((): ResultadoSync => ({ ok: false, motivo: 'error' }))
  enCurso.set(grupoId, esta)
  void esta.finally(() => {
    if (enCurso.get(grupoId) === esta) enCurso.delete(grupoId)
  })
  return esta
}

/**
 * Baja GET /api/grupos/:grupoId y lo mezcla en IndexedDB sin tocar la cola de subida.
 * Idempotente por id; no borra lo local que todavía no se subió; un `terminadoEn` no nulo
 * gana sobre uno nulo. Nunca tira.
 */
export async function descargarGrupo(grupoId: Id, opciones: OpcionesRed = {}): Promise<ResultadoDescarga> {
  const hacerFetch = opciones.fetch ?? globalThis.fetch
  let respuesta: Response
  try {
    respuesta = await hacerFetch(urlGrupo(grupoId), { headers: { accept: 'application/json' } })
  } catch {
    marcarRed(false)
    return 'sin-red'
  }
  marcarRed(true)
  if (respuesta.status === 404) return 'no-existe'
  if (!respuesta.ok) return 'error'

  let datos: RespuestaGrupo
  try {
    const crudo = (await respuesta.json()) as Record<string, unknown>
    const { grupo, jugadores, partidos, partidoJugadores, eventos } = crudo
    const lote = parsearLote({ grupo, jugadores, partidos, partidoJugadores, eventos }, grupoId)
    if (!lote.grupo) return 'error'
    datos = { ...lote, grupo: lote.grupo }
  } catch {
    return 'error'
  }

  await db.transaction('rw', [db.grupos, db.jugadores, db.partidos, db.partidoJugadores, db.eventos], async () => {
    await db.grupos.put(datos.grupo)
    await db.jugadores.bulkPut(datos.jugadores)
    const locales = await db.partidos.bulkGet(datos.partidos.map((p) => p.id))
    await db.partidos.bulkPut(
      datos.partidos.map((p, i) => {
        const local = locales[i]
        return local && local.terminadoEn !== null && p.terminadoEn === null ? { ...p, terminadoEn: local.terminadoEn } : p
      }),
    )
    await db.partidoJugadores.bulkPut(datos.partidoJugadores)
    await db.eventos.bulkPut(datos.eventos)
  })
  return 'ok'
}
