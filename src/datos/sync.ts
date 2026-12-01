// Cola de subida y descarga de un grupo. La UI no llama a la red: esto es lo único que lo hace.
import type {
  Evento,
  Grupo,
  Id,
  Jugador,
  LoteSync,
  Partido,
  PartidoJugador,
  Puntuacion,
  RespuestaGrupo,
} from '../../shared/tipos'
import { parsearRespuestaGrupo } from '../../shared/validacion'
import { claveCompuesta, db, SEPARADOR_CLAVE, type ClavePuntuacion, type EntidadPendiente, type Pendiente, type PuntuacionSubida } from './db'
import { marcarRed } from './red'

export interface OpcionesRed {
  /** fetch a usar (tests). Por defecto el global. */
  fetch?: typeof fetch
}

export type ResultadoSync =
  | { ok: true; enviados: number; rechazados: number }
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

const soloPuntuacion = (p: Puntuacion): Puntuacion => ({
  id: p.id,
  partidoId: p.partidoId,
  deJugadorId: p.deJugadorId,
  aJugadorId: p.aJugadorId,
  estrellas: p.estrellas,
  actualizadoEn: p.actualizadoEn,
})

const definida = <T>(x: T | undefined): x is T => x !== undefined

/** Arma el LoteSync con el estado actual de cada entidad pendiente. */
async function armarLote(grupoId: Id, pendientes: Pendiente[]): Promise<LoteSync> {
  const claves = (entidad: EntidadPendiente) => [
    ...new Set(pendientes.filter((p) => p.entidad === entidad).map((p) => p.clave)),
  ]
  const tablas = [db.grupos, db.jugadores, db.partidos, db.partidoJugadores, db.eventos, db.puntuaciones]
  return db.transaction('r', tablas, async () => {
    const grupo = await db.grupos.get(grupoId)
    const pjClaves = claves('partidoJugador').map((c) => c.split(SEPARADOR_CLAVE) as [Id, Id])
    const puClaves = claves('puntuacion').map((c) => c.split(SEPARADOR_CLAVE) as ClavePuntuacion)
    const lote: LoteSync = {
      jugadores: (await db.jugadores.bulkGet(claves('jugador'))).filter(definida).map(soloJugador),
      partidos: (await db.partidos.bulkGet(claves('partido'))).filter(definida).map(soloPartido),
      partidoJugadores: (await db.partidoJugadores.bulkGet(pjClaves)).filter(definida).map(soloPartidoJugador),
      eventos: (await db.eventos.bulkGet(claves('evento'))).filter(definida).map(soloEvento),
    }
    // La clave va solo si hay puntuaciones (los lotes sin ella siguen siendo los de antes).
    const puntuaciones = (await db.puntuaciones.bulkGet(puClaves))
      .filter(definida)
      .filter((p) => Boolean(p.id)) // sin id la nube la descarta; la versión 4 de Dexie se lo asigna
      .map(soloPuntuacion)
    if (puntuaciones.length > 0) lote.puntuaciones = puntuaciones
    // El grupo va siempre: es idempotente y garantiza que exista en la nube antes que sus hijos.
    if (grupo) lote.grupo = soloGrupo(grupo)
    return lote
  })
}

type ResultadoEnvio =
  | { tipo: 'ok'; lote: LoteSync }
  | { tipo: 'rechazado'; status: number; motivo: string }
  | { tipo: 'sin-red' }
  | { tipo: 'error'; status?: number }

const TIMEOUT_SUBIDA_MS = 20_000

async function enviar(grupoId: Id, pendientes: Pendiente[], hacerFetch: typeof fetch): Promise<ResultadoEnvio> {
  const lote = await armarLote(grupoId, pendientes)
  let respuesta: Response
  try {
    respuesta = await hacerFetch(`${urlGrupo(grupoId)}/sync`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(lote),
      // Con señal débil un POST colgado frenaría también las bajadas que lo esperan.
      signal: AbortSignal.timeout(TIMEOUT_SUBIDA_MS),
    })
  } catch {
    marcarRed(false)
    return { tipo: 'sin-red' }
  }
  marcarRed(true)
  if (respuesta.ok) return { tipo: 'ok', lote }
  // 408 y 429 son pasajeros (proxy, rate limit): se reintentan como un 5xx.
  const pasajero = respuesta.status === 408 || respuesta.status === 429
  if (respuesta.status >= 400 && respuesta.status < 500 && !pasajero) {
    const cuerpo = (await respuesta.json().catch(() => null)) as { error?: unknown } | null
    const motivo = typeof cuerpo?.error === 'string' ? cuerpo.error : `HTTP ${respuesta.status}`
    return { tipo: 'rechazado', status: respuesta.status, motivo }
  }
  return { tipo: 'error', status: respuesta.status }
}

interface Avance {
  enviados: number
  rechazados: number
}

/**
 * Manda los pendientes; si la nube rechaza el lote (4xx), lo parte en mitades hasta aislar
 * al culpable, que pasa a `rechazados`. Las mitades van en orden de `seq`, así los padres
 * (grupo, partido) llegan antes que los hijos. Corta ante falta de red o error 5xx.
 */
async function enviarAislando(
  grupoId: Id,
  pendientes: Pendiente[],
  hacerFetch: typeof fetch,
  avance: Avance,
): Promise<ResultadoSync | null> {
  const r = await enviar(grupoId, pendientes, hacerFetch)
  if (r.tipo === 'ok') {
    // Solo se borra lo que viajó: lo escrito mientras tanto queda para la próxima. Las
    // puntuaciones que viajaron quedan como "subidas" (ver usePuntuacionesPromedio).
    const subidas: PuntuacionSubida[] = (r.lote.puntuaciones ?? []).map((p) => ({
      partidoId: p.partidoId,
      deJugadorId: p.deJugadorId,
      aJugadorId: p.aJugadorId,
      estrellas: p.estrellas,
    }))
    await db.transaction('rw', db.pendientes, db.puntuacionesSubidas, async () => {
      await db.pendientes.bulkDelete(pendientes.map((p) => p.seq!))
      if (subidas.length > 0) await db.puntuacionesSubidas.bulkPut(subidas)
    })
    avance.enviados += pendientes.length
    return null
  }
  if (r.tipo === 'sin-red') return { ok: false, motivo: 'sin-red' }
  if (r.tipo === 'error') return { ok: false, motivo: 'error', status: r.status }
  if (pendientes.length === 1) {
    const [p] = pendientes
    await db.transaction('rw', db.pendientes, db.rechazados, async () => {
      await db.rechazados.put({ ...p, status: r.status, motivo: r.motivo, rechazadoEn: Date.now() })
      await db.pendientes.delete(p.seq!)
    })
    avance.rechazados += 1
    return null
  }
  const mitad = Math.ceil(pendientes.length / 2)
  return (
    (await enviarAislando(grupoId, pendientes.slice(0, mitad), hacerFetch, avance)) ??
    (await enviarAislando(grupoId, pendientes.slice(mitad), hacerFetch, avance))
  )
}

async function sincronizarAhora(grupoId: Id, opciones: OpcionesRed): Promise<ResultadoSync> {
  const pendientes = (
    await db.pendientes.where('grupoId').equals(grupoId).limit(MAX_PENDIENTES_POR_LOTE).toArray()
  ).sort((a, b) => a.seq! - b.seq!)
  if (pendientes.length === 0) return { ok: true, enviados: 0, rechazados: 0 }
  const avance: Avance = { enviados: 0, rechazados: 0 }
  const corte = await enviarAislando(grupoId, pendientes, opciones.fetch ?? globalThis.fetch, avance)
  return corte ?? { ok: true, ...avance }
}

/** Cantidad de pendientes del grupo que la nube rechazó y quedaron apartados. */
export async function contarRechazados(grupoId: Id): Promise<number> {
  return db.rechazados.where('grupoId').equals(grupoId).count()
}

const enCurso = new Map<Id, Promise<ResultadoSync>>()

/**
 * Sube a la nube hasta MAX_PENDIENTES_POR_LOTE pendientes del grupo (un POST si todo va bien).
 * Nunca tira: devuelve { ok: false, motivo } si no hay red o la nube responde 5xx, y la cola
 * queda igual. Si la nube rechaza (4xx), aísla al culpable, lo pasa a `rechazados` y sube
 * el resto: { ok: true, enviados, rechazados }. Llamadas simultáneas para el mismo grupo se encadenan (no viaja el lote dos veces).
 */
export function sincronizar(grupoId: Id, opciones: OpcionesRed = {}): Promise<ResultadoSync> {
  const anterior = enCurso.get(grupoId) ?? Promise.resolve<ResultadoSync>({ ok: true, enviados: 0, rechazados: 0 })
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

/** Espera (sin tirar) el `sincronizar` en curso del grupo, si hay uno. */
async function subidaEnCurso(grupoId: Id): Promise<void> {
  // Puede encadenarse otro mientras se espera: esperar hasta que no quede ninguno.
  for (let p = enCurso.get(grupoId); p; p = enCurso.get(grupoId)) await p.catch(() => undefined)
}

const firmaSubidas = (subidas: PuntuacionSubida[]) =>
  subidas
    .map((p) => `${claveCompuesta(p.partidoId, p.deJugadorId, p.aJugadorId)}=${p.estrellas}`)
    .sort()
    .join(',')

/**
 * true si los agregados recién bajados son coherentes con `propiasIncluidas` (leídas antes del
 * GET): no se confirmó ninguna puntuación propia más mientras tanto y no hay una subida en
 * curso que pueda estar llevando puntuaciones. Llamarla dentro de la transacción de mezcla.
 */
async function agregadosConfiables(grupoId: Id, propiasIncluidas: PuntuacionSubida[]): Promise<boolean> {
  if (firmaSubidas(await subidasDelGrupo(grupoId)) !== firmaSubidas(propiasIncluidas)) return false
  if (!enCurso.has(grupoId)) return true
  const enCola = await db.pendientes.where('grupoId').equals(grupoId).toArray()
  return !enCola.some((p) => p.entidad === 'puntuacion')
}

/** Puntuaciones propias del grupo que la nube ya confirmó (antes de pedir el GET). */
async function subidasDelGrupo(grupoId: Id): Promise<PuntuacionSubida[]> {
  const partidos = await db.partidos.where('grupoId').equals(grupoId).primaryKeys()
  return partidos.length > 0 ? db.puntuacionesSubidas.where('partidoId').anyOf(partidos).toArray() : []
}

/**
 * Baja GET /api/grupos/:grupoId y lo mezcla en IndexedDB sin tocar la cola de subida.
 * Idempotente por id; no borra lo local que todavía no se subió; un `terminadoEn` no nulo
 * gana sobre uno nulo. Los agregados de estrellas reemplazan a los anteriores del grupo en la
 * tabla `estrellas`, junto con las puntuaciones propias ya subidas antes del GET (que la nube
 * cuenta en esos agregados); las puntuaciones propias no se tocan. US-12: `publico`,
 * `idPublico` y `vinculados` (y desde US-13 `codigo`) van a la tabla `infoGrupos`. Nunca tira.
 *
 * Carrera con `sincronizar` (★ contada dos veces): antes de leer las propias ya subidas espera
 * el `sincronizar` en curso del grupo. Si durante el GET se confirmó alguna puntuación propia
 * más (o sigue una subida en curso con puntuaciones en la cola), no se sabe si la nube la contó
 * en los agregados: se mezcla todo lo demás pero se conservan los agregados anteriores (que
 * siguen siendo coherentes con sus `propiasIncluidas`); el próximo GET los actualiza.
 */
export async function descargarGrupo(grupoId: Id, opciones: OpcionesRed = {}): Promise<ResultadoDescarga> {
  const hacerFetch = opciones.fetch ?? globalThis.fetch
  await subidaEnCurso(grupoId)
  const propiasIncluidas = await subidasDelGrupo(grupoId)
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
    datos = parsearRespuestaGrupo(await respuesta.json(), grupoId)
  } catch {
    return 'error'
  }

  const tablas = [
    db.grupos,
    db.jugadores,
    db.partidos,
    db.partidoJugadores,
    db.eventos,
    db.estrellas,
    db.puntuacionesSubidas,
    db.pendientes,
    db.infoGrupos,
  ]
  await db.transaction('rw', tablas, async () => {
    // Se decide antes de escribir partidos: subidasDelGrupo filtra por los partidos locales.
    const estrellasConfiables = await agregadosConfiables(grupoId, propiasIncluidas)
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
    // US-12: visibilidad y jugadores con cuenta (si el Worker los manda).
    if (datos.publico !== undefined || datos.vinculados !== undefined || datos.codigo !== undefined) {
      const previa = await db.infoGrupos.get(grupoId)
      await db.infoGrupos.put({
        grupoId,
        publico: datos.publico ?? previa?.publico ?? false,
        idPublico: datos.idPublico !== undefined ? datos.idPublico : (previa?.idPublico ?? null),
        codigo: datos.codigo ?? previa?.codigo ?? null,
        vinculados: datos.vinculados ?? previa?.vinculados ?? [],
        actualizadoEn: Date.now(),
      })
    }
    if (estrellasConfiables) {
      await db.estrellas.put({ grupoId, jugadores: datos.estrellas, propiasIncluidas, bajadoEn: Date.now() })
    }
  })
  return 'ok'
}
