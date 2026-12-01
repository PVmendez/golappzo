// Cuenta de Google opcional y grupos públicos (US-12) en el celular.
//
// A diferencia del resto de src/datos/, esto habla directo con la nube y no se encola: entrar,
// salir, vincular y "Grupo público" no tienen sentido sin señal (docs/decisiones.md). Para que
// el avatar y "Vinculado como" se vean sin señal se guarda una copia en localStorage:
// - `golappzo:sesion` = { usuario, googleClientId } (solo con sesión; sin sesión no existe).
// - `golappzo:yo` = última RespuestaYo (grupos vinculados).
// Un 401 de la nube borra las dos. Si localStorage falla, se recuerda en memoria.
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useSyncExternalStore } from 'react'
import { calcularEstadisticas } from '../../shared/estadisticas'
import type {
  GrupoDeUsuario,
  Id,
  RespuestaSesion,
  RespuestaVisibilidad,
  RespuestaYo,
  Usuario,
} from '../../shared/tipos'
import { db } from './db'
import { listarMisGrupos, registrarGrupo } from './misGrupos'
import { estrellasDelGrupo } from './puntuaciones'
import { marcarRed } from './red'
import { elegirSoy } from './soy'
import { descargarGrupo } from './sync'

export const CLAVE_SESION = 'golappzo:sesion'
export const CLAVE_YO = 'golappzo:yo'

// ---- Errores ----

/** El pedido no llegó a la nube (sin señal). */
export class SinConexionError extends Error {
  constructor(message = 'Necesita conexión.') {
    super(message)
    this.name = 'SinConexionError'
  }
}

/** PUT vínculo → 409: el jugador ya está vinculado a otra cuenta. */
export class JugadorVinculadoError extends Error {
  constructor(message = 'El jugador ya está vinculado a otra cuenta.') {
    super(message)
    this.name = 'JugadorVinculadoError'
  }
}

/** Cualquier otra respuesta no OK de la nube (401 sesión vencida, 503 login apagado, etc.). */
export class CuentaError extends Error {
  readonly status: number
  constructor(status: number, message = `HTTP ${status}`) {
    super(message)
    this.name = 'CuentaError'
    this.status = status
  }
}

// ---- Cache local (localStorage con respaldo en memoria) ----

const enMemoria = new Map<string, string | null>()
const oyentes = new Set<() => void>()
let clientIdConocido: string | null | undefined

function leerCrudo(clave: string): string | null {
  if (enMemoria.has(clave)) return enMemoria.get(clave) ?? null
  try {
    return localStorage.getItem(clave)
  } catch {
    return null
  }
}

function escribirCrudo(clave: string, valor: string | null): void {
  try {
    if (valor === null) localStorage.removeItem(clave)
    else localStorage.setItem(clave, valor)
    enMemoria.delete(clave)
  } catch {
    enMemoria.set(clave, valor)
  }
}

function avisar(): void {
  for (const o of oyentes) o()
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente)
  const alCambiarStorage = (e: StorageEvent) => {
    if (e.key === null || e.key === CLAVE_SESION || e.key === CLAVE_YO) oyente()
  }
  window.addEventListener('storage', alCambiarStorage)
  return () => {
    oyentes.delete(oyente)
    window.removeEventListener('storage', alCambiarStorage)
  }
}

/** Guarda (o borra, con null) el usuario de la sesión en el cache. Uso interno de src/datos/. */
export function guardarUsuario(usuario: Usuario | null): void {
  if (usuario === null) {
    escribirCrudo(CLAVE_SESION, null)
    escribirCrudo(CLAVE_YO, null)
  } else {
    escribirCrudo(CLAVE_SESION, JSON.stringify({ usuario, googleClientId: clientIdConocido ?? null }))
  }
  avisar()
}

function parsearJson(crudo: string | null): unknown {
  if (!crudo) return null
  try {
    return JSON.parse(crudo)
  } catch {
    return null
  }
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const esTexto = (v: unknown): v is string => typeof v === 'string'
const esNumero = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

function aUsuario(v: unknown): Usuario | null {
  if (!esObjeto(v) || !esTexto(v.id) || !esTexto(v.nombre)) return null
  return { id: v.id, nombre: v.nombre, foto: esTexto(v.foto) ? v.foto : null, nombreJugador: esTexto(v.nombreJugador) ? v.nombreJugador : null }
}

function aGrupoDeUsuario(v: unknown): GrupoDeUsuario | null {
  if (!esObjeto(v) || !esTexto(v.grupoId) || !esTexto(v.nombre) || !esTexto(v.jugadorId) || !esTexto(v.jugadorNombre)) return null
  const e = esObjeto(v.estrellas) ? v.estrellas : {}
  return {
    grupoId: v.grupoId,
    nombre: v.nombre,
    publico: v.publico === true,
    jugadorId: v.jugadorId,
    jugadorNombre: v.jugadorNombre,
    pj: esNumero(v.pj) ? v.pj : 0,
    goles: esNumero(v.goles) ? v.goles : 0,
    asistencias: esNumero(v.asistencias) ? v.asistencias : 0,
    estrellas: { cantidad: esNumero(e.cantidad) ? e.cantidad : 0, suma: esNumero(e.suma) ? e.suma : 0 },
  }
}

function aRespuestaYo(v: unknown): RespuestaYo | null {
  if (!esObjeto(v)) return null
  const usuario = aUsuario(v.usuario)
  if (!usuario || !Array.isArray(v.grupos)) return null
  return { usuario, grupos: v.grupos.map(aGrupoDeUsuario).filter((g): g is GrupoDeUsuario => g !== null) }
}

let cacheSesion: { clave: string; valor: RespuestaSesion } | null = null

/** Sesión conocida por este celular (cache), sin red. `usuario` null = sin sesión. */
export function sesionActual(): RespuestaSesion {
  const crudo = leerCrudo(CLAVE_SESION)
  const clave = `${crudo ?? ''}\u0000${String(clientIdConocido)}`
  if (cacheSesion?.clave === clave) return cacheSesion.valor
  const datos = parsearJson(crudo)
  const usuario = esObjeto(datos) ? aUsuario(datos.usuario) : null
  const guardado = esObjeto(datos) && esTexto(datos.googleClientId) ? datos.googleClientId : null
  const valor: RespuestaSesion = { usuario, googleClientId: clientIdConocido !== undefined ? clientIdConocido : guardado }
  cacheSesion = { clave, valor }
  return valor
}

let cacheYo: { clave: string; valor: RespuestaYo | null } | null = null

/** Último perfil bajado (cache), solo si es de la sesión actual. */
export function yoGuardado(): RespuestaYo | null {
  const usuarioId = sesionActual().usuario?.id ?? ''
  const crudo = leerCrudo(CLAVE_YO)
  const clave = `${crudo ?? ''}\u0000${usuarioId}`
  if (cacheYo?.clave === clave) return cacheYo.valor
  const yo = aRespuestaYo(parsearJson(crudo))
  const valor = yo && yo.usuario.id === usuarioId ? yo : null
  cacheYo = { clave, valor }
  return valor
}

function guardarYo(yo: RespuestaYo): void {
  escribirCrudo(CLAVE_YO, JSON.stringify(yo))
  avisar()
}

/** Con qué jugador está vinculada la cuenta en el grupo (según el cache), o null. */
export function vinculoEn(grupoId: Id): { jugadorId: Id; jugadorNombre: string } | null {
  const g = yoGuardado()?.grupos.find((x) => x.grupoId === grupoId)
  return g ? { jugadorId: g.jugadorId, jugadorNombre: g.jugadorNombre } : null
}

// ---- Red ----

/** fetch a la nube con la cookie; sin señal → SinConexionError. Uso interno de src/datos/. */
export async function pedir(ruta: string, init: RequestInit = {}): Promise<Response> {
  let res: Response
  try {
    res = await globalThis.fetch(ruta, { credentials: 'same-origin', ...init })
  } catch {
    marcarRed(false)
    throw new SinConexionError()
  }
  marcarRed(true)
  return res
}

export const conJson = (metodo: string, cuerpo: unknown): RequestInit => ({
  method: metodo,
  headers: { 'content-type': 'application/json', accept: 'application/json' },
  body: JSON.stringify(cuerpo),
})

export async function errorDe(res: Response): Promise<CuentaError> {
  const cuerpo = (await res.json().catch(() => null)) as { error?: unknown } | null
  return new CuentaError(res.status, typeof cuerpo?.error === 'string' ? cuerpo.error : `HTTP ${res.status}`)
}

/** 401 en una ruta con sesión: la sesión ya no vale, se borra el cache. */
export async function sesionVencida(res: Response): Promise<never> {
  guardarUsuario(null)
  throw await errorDe(res)
}

export const urlGrupo = (grupoId: Id) => `/api/grupos/${encodeURIComponent(grupoId)}`

// ---- Sesión ----

let sesionEnCurso: Promise<RespuestaSesion> | null = null

/**
 * GET /api/sesion. Actualiza el cache (lo borra si no hay sesión) y el client ID conocido.
 * Sin señal tira SinConexionError y deja el cache como estaba. Pedidos simultáneos se unen.
 */
export function obtenerSesion(): Promise<RespuestaSesion> {
  sesionEnCurso ??= (async () => {
    try {
      const res = await pedir('/api/sesion', { headers: { accept: 'application/json' } })
      if (!res.ok) throw await errorDe(res)
      const datos: unknown = await res.json()
      if (!esObjeto(datos)) throw new CuentaError(res.status, 'respuesta inválida')
      clientIdConocido = esTexto(datos.googleClientId) && datos.googleClientId ? datos.googleClientId : null
      const usuario = aUsuario(datos.usuario)
      guardarUsuario(usuario)
      return { usuario, googleClientId: clientIdConocido }
    } finally {
      sesionEnCurso = null
    }
  })()
  return sesionEnCurso
}

/**
 * POST /api/sesion con el ID token que dio Google. Devuelve el usuario y lo guarda en el cache.
 * 401 (token rechazado) / 503 (login apagado) → CuentaError sin guardar nada.
 */
export async function entrarConGoogle(credencial: string): Promise<Usuario> {
  const res = await pedir('/api/sesion', conJson('POST', { credencial }))
  if (!res.ok) throw await errorDe(res)
  const datos: unknown = await res.json()
  const usuario = esObjeto(datos) ? aUsuario(datos.usuario) : null
  if (!usuario) throw new CuentaError(res.status, 'respuesta inválida')
  guardarUsuario(usuario)
  return usuario
}

/** DELETE /api/sesion y borra el cache. Los grupos y datos locales quedan. */
export async function salir(): Promise<void> {
  const res = await pedir('/api/sesion', { method: 'DELETE' })
  if (!res.ok) throw await errorDe(res)
  guardarUsuario(null)
}

/**
 * GET /api/yo. Guarda el perfil en el cache y suma a "Tus grupos" los grupos vinculados que no
 * estaban (los que ya estaban conservan su orden de uso). 401 → null y borra el cache.
 */
export async function obtenerYo(): Promise<RespuestaYo | null> {
  const res = await pedir('/api/yo', { headers: { accept: 'application/json' } })
  if (res.status === 401) {
    guardarUsuario(null)
    return null
  }
  if (!res.ok) throw await errorDe(res)
  const yo = aRespuestaYo(await res.json())
  if (!yo) throw new CuentaError(res.status, 'respuesta inválida')
  const ya = new Set(listarMisGrupos().map((g) => g.id))
  for (const g of yo.grupos) if (!ya.has(g.grupoId)) registrarGrupo({ id: g.grupoId, nombre: g.nombre })
  escribirCrudo(CLAVE_SESION, JSON.stringify({ usuario: yo.usuario, googleClientId: sesionActual().googleClientId }))
  guardarYo(yo)
  return yo
}

/** Baja los grupos vinculados que todavía no están en este celular. Nunca tira. */
export async function descargarGruposVinculados(yo: RespuestaYo): Promise<void> {
  for (const g of yo.grupos) {
    if (!(await db.grupos.get(g.grupoId))) await descargarGrupo(g.grupoId)
  }
}

// ---- Vínculos ----

async function actualizarVinculadosLocal(grupoId: Id, sacar: Id | null, poner: Id | null): Promise<void> {
  await db.transaction('rw', db.infoGrupos, async () => {
    const info = await db.infoGrupos.get(grupoId)
    const vinculados = new Set(info?.vinculados ?? [])
    if (sacar) vinculados.delete(sacar)
    if (poner) vinculados.add(poner)
    await db.infoGrupos.put({
      grupoId,
      publico: info?.publico ?? false,
      idPublico: info?.idPublico ?? null,
      codigo: info?.codigo ?? null,
      vinculados: [...vinculados].sort(),
      actualizadoEn: info?.actualizadoEn ?? 0,
    })
  })
}

/**
 * PUT /api/grupos/:grupoId/vinculo. Con 200: este celular queda como "Soy <jugador>" en el
 * grupo (elegirSoy), se actualiza el cache del perfil y `vinculados` local.
 * 409 → JugadorVinculadoError; 401 → CuentaError y borra la sesión; sin señal → SinConexionError.
 * En ningún error toca "Soy".
 */
export async function vincularJugador(grupoId: Id, jugadorId: Id): Promise<void> {
  const res = await pedir(`${urlGrupo(grupoId)}/vinculo`, conJson('PUT', { jugadorId }))
  if (res.status === 409) throw new JugadorVinculadoError()
  if (res.status === 401) await sesionVencida(res)
  if (!res.ok) throw await errorDe(res)
  permitirAutoVinculo(grupoId)
  await registrarVinculoLocal(grupoId, jugadorId)
}

/**
 * La cuenta quedó vinculada a `jugadorId` en el grupo: "Soy" fijo en ese jugador, cache del
 * perfil (`vinculoEn`) y `vinculados` local. Uso interno de src/datos/ (vincular, US-14).
 */
export async function registrarVinculoLocal(grupoId: Id, jugadorId: Id): Promise<void> {
  elegirSoy(grupoId, jugadorId)
  const anterior = vinculoEn(grupoId)
  const usuario = sesionActual().usuario
  if (usuario) {
    const yo = yoGuardado() ?? { usuario, grupos: [] }
    const [jugador, grupo] = await Promise.all([db.jugadores.get(jugadorId), db.grupos.get(grupoId)])
    const previo = yo.grupos.find((g) => g.grupoId === grupoId)
    const nombreGrupo = grupo?.nombre ?? listarMisGrupos().find((g) => g.id === grupoId)?.nombre ?? previo?.nombre ?? ''
    const info = await db.infoGrupos.get(grupoId)
    const entrada: GrupoDeUsuario =
      previo && previo.jugadorId === jugadorId
        ? previo
        : {
            grupoId,
            nombre: nombreGrupo,
            publico: info?.publico ?? false,
            jugadorId,
            jugadorNombre: jugador?.nombre ?? '',
            pj: 0,
            goles: 0,
            asistencias: 0,
            estrellas: { cantidad: 0, suma: 0 },
          }
    guardarYo({ ...yo, grupos: [...yo.grupos.filter((g) => g.grupoId !== grupoId), entrada] })
  }
  await actualizarVinculadosLocal(grupoId, anterior?.jugadorId ?? null, jugadorId)
}

/**
 * DELETE /api/grupos/:grupoId/vinculo. "Soy" local queda como estaba. 401 → CuentaError y
 * borra la sesión; sin señal → SinConexionError.
 */
export async function desvincular(grupoId: Id): Promise<void> {
  const res = await pedir(`${urlGrupo(grupoId)}/vinculo`, { method: 'DELETE' })
  if (res.status === 401) await sesionVencida(res)
  if (!res.ok) throw await errorDe(res)
  noAutoVincular(grupoId)
  const anterior = vinculoEn(grupoId)
  const yo = yoGuardado()
  if (yo) guardarYo({ ...yo, grupos: yo.grupos.filter((g) => g.grupoId !== grupoId) })
  if (anterior) await actualizarVinculadosLocal(grupoId, anterior.jugadorId, null)
}

// ---- US-14: no volver a vincular solo donde se desvinculó ----

const PREFIJO_SIN_AUTO = 'golappzo:sinAutoVinculo:'

/** Marca que en este celular se tocó "Desvincular" en el grupo: entrarComoYo no vincula solo. */
function noAutoVincular(grupoId: Id): void {
  escribirCrudo(`${PREFIJO_SIN_AUTO}${grupoId}`, '1')
}

/** Se vinculó a mano (o se sumó): vuelve a valer el vínculo automático en el grupo. */
export function permitirAutoVinculo(grupoId: Id): void {
  escribirCrudo(`${PREFIJO_SIN_AUTO}${grupoId}`, null)
}

/** false si en este celular se desvinculó el grupo (y no se volvió a vincular a mano). */
export function autoVinculoPermitido(grupoId: Id): boolean {
  return leerCrudo(`${PREFIJO_SIN_AUTO}${grupoId}`) === null
}

// ---- Grupos públicos ----

/**
 * PUT /api/grupos/:grupoId/visibilidad (no pide sesión: el link es la llave). Con 200 guarda
 * `publico` e `idPublico` en `infoGrupos`. Sin señal → SinConexionError.
 */
export async function cambiarVisibilidad(grupoId: Id, publico: boolean): Promise<RespuestaVisibilidad> {
  const res = await pedir(`${urlGrupo(grupoId)}/visibilidad`, conJson('PUT', { publico }))
  if (!res.ok) throw await errorDe(res)
  const datos: unknown = await res.json()
  if (!esObjeto(datos) || typeof datos.publico !== 'boolean') throw new CuentaError(res.status, 'respuesta inválida')
  const respuesta: RespuestaVisibilidad = { publico: datos.publico, idPublico: esTexto(datos.idPublico) ? datos.idPublico : null }
  await db.transaction('rw', db.infoGrupos, async () => {
    const info = await db.infoGrupos.get(grupoId)
    await db.infoGrupos.put({
      grupoId,
      publico: respuesta.publico,
      idPublico: respuesta.idPublico,
      codigo: info?.codigo ?? null,
      vinculados: info?.vinculados ?? [],
      actualizadoEn: info?.actualizadoEn ?? 0,
    })
  })
  return respuesta
}

// ---- Hooks ----

/**
 * Reactivo: `{ usuario, googleClientId }`. Arranca del cache (el avatar se ve sin señal) y se
 * refresca con la red al montar y al volver la señal. `googleClientId` null = no mostrar el
 * botón de Google (login apagado o todavía no se sabe).
 */
export function useSesion(): RespuestaSesion {
  const sesion = useSyncExternalStore(suscribir, sesionActual, sesionActual)
  useEffect(() => {
    const refrescar = () => {
      obtenerSesion().catch(() => undefined)
    }
    refrescar()
    window.addEventListener('online', refrescar)
    return () => window.removeEventListener('online', refrescar)
  }, [])
  return sesion
}

/**
 * Reactivo: el perfil con los grupos vinculados, o null sin sesión (o mientras no hay nada
 * bajado). Con sesión, al montar pide GET /api/yo (suma los grupos a "Tus grupos" y baja los
 * que faltan en el celular). Los números (PJ, G, A, ★) de cada grupo que está en el celular se
 * calculan con los datos locales (US-08); si el grupo no está, quedan los de la nube.
 */
export function useYo(): RespuestaYo | null {
  const yo = useSyncExternalStore(suscribir, yoGuardado, yoGuardado)
  const usuarioId = useSyncExternalStore(suscribir, () => sesionActual().usuario?.id ?? null, () => null)
  useEffect(() => {
    if (!usuarioId) return
    let vivo = true
    obtenerYo()
      .then((r) => (vivo && r ? descargarGruposVinculados(r) : undefined))
      .catch(() => undefined)
    return () => {
      vivo = false
    }
  }, [usuarioId])
  const locales = useLiveQuery(async (): Promise<Record<Id, GrupoDeUsuario>> => (yo ? numerosLocales(yo.grupos) : {}), [yo])
  if (!yo) return null
  if (!locales || Object.keys(locales).length === 0) return yo
  return { ...yo, grupos: yo.grupos.map((g) => locales[g.grupoId] ?? g) }
}

async function numerosLocales(grupos: GrupoDeUsuario[]): Promise<Record<Id, GrupoDeUsuario>> {
  const res: Record<Id, GrupoDeUsuario> = {}
  for (const g of grupos) {
    const grupo = await db.grupos.get(g.grupoId)
    if (!grupo) continue
    const [partidos, jugador, info] = await Promise.all([
      db.partidos.where('grupoId').equals(g.grupoId).toArray(),
      db.jugadores.get(g.jugadorId),
      db.infoGrupos.get(g.grupoId),
    ])
    const ids = partidos.map((p) => p.id)
    const [pjs, eventos] =
      ids.length > 0
        ? await Promise.all([db.partidoJugadores.where('partidoId').anyOf(ids).toArray(), db.eventos.where('partidoId').anyOf(ids).toArray()])
        : [[], []]
    const estrellas = (await estrellasDelGrupo(g.grupoId))[g.jugadorId]
    const fila = jugador ? calcularEstadisticas(partidos, pjs, eventos, [jugador]).find((f) => f.jugadorId === g.jugadorId) : undefined
    res[g.grupoId] = {
      ...g,
      nombre: grupo.nombre,
      publico: info?.publico ?? g.publico,
      jugadorNombre: jugador?.nombre ?? g.jugadorNombre,
      pj: fila?.pj ?? 0,
      goles: fila?.goles ?? 0,
      asistencias: fila?.asistencias ?? 0,
      victorias: fila?.victorias ?? 0,
      empates: fila?.empates ?? 0,
      derrotas: fila?.derrotas ?? 0,
      estrellas: estrellas ?? { cantidad: 0, suma: 0 },
    }
  }
  return res
}

/** Reactivo: con qué jugador está vinculada la cuenta en el grupo, o null (sin sesión, sin vínculo). */
export function useVinculo(grupoId: Id | undefined): { jugadorId: Id; jugadorNombre: string } | null {
  const yo = useSyncExternalStore(suscribir, yoGuardado, yoGuardado)
  const g = grupoId ? yo?.grupos.find((x) => x.grupoId === grupoId) : undefined
  return g ? { jugadorId: g.jugadorId, jugadorNombre: g.jugadorNombre } : null
}

export interface InfoGrupoLocal {
  publico: boolean
  idPublico: string | null
  /** US-13: último código conocido (del GET o de "Cambiar código"); null si nunca se bajó. */
  codigo: string | null
  /** Jugadores del grupo vinculados a alguna cuenta (sin decir a cuál). */
  vinculados: Id[]
}

const INFO_VACIA: InfoGrupoLocal = { publico: false, idPublico: null, codigo: null, vinculados: [] }

/**
 * Reactivo: `publico`, `idPublico`, `codigo` y `vinculados` del grupo según el último GET (o el último
 * cambio hecho desde este celular). undefined mientras carga; valores por defecto si nunca se
 * bajó.
 */
export function useInfoGrupo(grupoId: Id | undefined): InfoGrupoLocal | undefined {
  return useLiveQuery(async () => {
    if (!grupoId) return INFO_VACIA
    const info = await db.infoGrupos.get(grupoId)
    return info
      ? { publico: info.publico, idPublico: info.idPublico, codigo: info.codigo ?? null, vinculados: info.vinculados }
      : INFO_VACIA
  }, [grupoId])
}
