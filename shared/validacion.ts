// Validación estricta de un LoteSync. La usa el Worker antes de escribir en D1 y sirve
// de referencia de límites para la UI (largo máximo de nombres, etc.).
import { PATRON_CODIGO, PATRON_ID_GRUPO } from './ids'
import type {
  Equipo,
  EstrellasJugador,
  Evento,
  Grupo,
  Jugador,
  LoteSync,
  Partido,
  PartidoJugador,
  Puntuacion,
  RespuestaGrupo,
  TipoEvento,
} from './tipos'

export const LIMITES = {
  nombreGrupo: 40,
  nombreJugador: 24,
  /** Máximo de elementos por arreglo del lote. El cliente manda lotes más chicos. */
  itemsPorArreglo: 2000,
  /** Tamaño máximo del cuerpo de POST /sync, en bytes. */
  bytesLote: 1_000_000,
  duracionMin: { min: 1, max: 180 },
  cambioArqueroMin: { min: 1, max: 30 },
} as const

/** Ids de entidades (no de grupo): UUID u otro id corto sin caracteres raros. */
const PATRON_ID = /^[0-9A-Za-z_-]{1,64}$/
const TIPOS_EVENTO: readonly TipoEvento[] = ['gol', 'asistencia', 'deshacer']
const EQUIPOS: readonly Equipo[] = ['A', 'B']

export function esIdGrupo(valor: unknown): valor is string {
  return typeof valor === 'string' && PATRON_ID_GRUPO.test(valor)
}

export function esId(valor: unknown): valor is string {
  return typeof valor === 'string' && PATRON_ID.test(valor)
}

export class LoteInvalidoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LoteInvalidoError'
  }
}

type Obj = Record<string, unknown>

function esObjeto(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function falla(donde: string, que: string): never {
  throw new LoteInvalidoError(`${donde}: ${que}`)
}

function soloClaves(o: Obj, claves: readonly string[], donde: string) {
  for (const k of Object.keys(o)) if (!claves.includes(k)) falla(donde, `campo desconocido "${k}"`)
}

function id(o: Obj, k: string, donde: string): string {
  if (!esId(o[k])) falla(donde, `${k} inválido`)
  return o[k] as string
}

function idONulo(o: Obj, k: string, donde: string): string | null {
  return o[k] === null ? null : id(o, k, donde)
}

function instante(o: Obj, k: string, donde: string): number {
  const v = o[k]
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) falla(donde, `${k} debe ser un entero >= 0`)
  return v
}

function entero(o: Obj, k: string, rango: { min: number; max: number }, donde: string): number {
  const v = o[k]
  if (typeof v !== 'number' || !Number.isInteger(v) || v < rango.min || v > rango.max) {
    falla(donde, `${k} debe ser un entero entre ${rango.min} y ${rango.max}`)
  }
  return v
}

function nombre(o: Obj, k: string, max: number, donde: string): string {
  const v = o[k]
  if (typeof v !== 'string') falla(donde, `${k} debe ser texto`)
  const limpio = v.trim()
  if (limpio.length === 0 || [...limpio].length > max) falla(donde, `${k} debe tener entre 1 y ${max} caracteres`)
  return limpio
}

function arreglo(o: Obj, k: string, maximo: number = LIMITES.itemsPorArreglo): unknown[] {
  const v = o[k]
  if (!Array.isArray(v)) falla('lote', `${k} debe ser un arreglo`)
  if (v.length > maximo) falla('lote', `${k} tiene más de ${maximo} elementos`)
  return v
}

function parsearGrupo(v: unknown, grupoId: string): Grupo {
  const donde = 'grupo'
  if (!esObjeto(v)) falla(donde, 'debe ser un objeto')
  soloClaves(v, ['id', 'nombre', 'creadoEn'], donde)
  if (v.id !== grupoId) falla(donde, 'el id no coincide con el grupo de la URL')
  return { id: grupoId, nombre: nombre(v, 'nombre', LIMITES.nombreGrupo, donde), creadoEn: instante(v, 'creadoEn', donde) }
}

function parsearJugador(v: unknown, i: number, grupoId: string): Jugador {
  const donde = `jugadores[${i}]`
  if (!esObjeto(v)) falla(donde, 'debe ser un objeto')
  soloClaves(v, ['id', 'grupoId', 'nombre', 'invitado', 'creadoEn'], donde)
  if (v.grupoId !== grupoId) falla(donde, 'pertenece a otro grupo')
  if (typeof v.invitado !== 'boolean') falla(donde, 'invitado debe ser booleano')
  return {
    id: id(v, 'id', donde),
    grupoId,
    nombre: nombre(v, 'nombre', LIMITES.nombreJugador, donde),
    invitado: v.invitado,
    creadoEn: instante(v, 'creadoEn', donde),
  }
}

function parsearPartido(v: unknown, i: number, grupoId: string): Partido {
  const donde = `partidos[${i}]`
  if (!esObjeto(v)) falla(donde, 'debe ser un objeto')
  soloClaves(v, ['id', 'grupoId', 'formato', 'duracionMin', 'cambioArqueroMin', 'empezadoEn', 'terminadoEn'], donde)
  if (v.grupoId !== grupoId) falla(donde, 'pertenece a otro grupo')
  if (v.formato !== 5 && v.formato !== 7) falla(donde, 'formato debe ser 5 o 7')
  const empezadoEn = instante(v, 'empezadoEn', donde)
  const terminadoEn = v.terminadoEn === null ? null : instante(v, 'terminadoEn', donde)
  if (terminadoEn !== null && terminadoEn < empezadoEn) falla(donde, 'terminadoEn es anterior a empezadoEn')
  return {
    id: id(v, 'id', donde),
    grupoId,
    formato: v.formato,
    duracionMin: entero(v, 'duracionMin', LIMITES.duracionMin, donde),
    cambioArqueroMin: entero(v, 'cambioArqueroMin', LIMITES.cambioArqueroMin, donde),
    empezadoEn,
    terminadoEn,
  }
}

function parsearPartidoJugador(v: unknown, i: number): PartidoJugador {
  const donde = `partidoJugadores[${i}]`
  if (!esObjeto(v)) falla(donde, 'debe ser un objeto')
  soloClaves(v, ['partidoId', 'jugadorId', 'equipo'], donde)
  if (!EQUIPOS.includes(v.equipo as Equipo)) falla(donde, 'equipo debe ser "A" o "B"')
  return { partidoId: id(v, 'partidoId', donde), jugadorId: id(v, 'jugadorId', donde), equipo: v.equipo as Equipo }
}

function parsearEvento(v: unknown, i: number): Evento {
  const donde = `eventos[${i}]`
  if (!esObjeto(v)) falla(donde, 'debe ser un objeto')
  soloClaves(v, ['id', 'partidoId', 'tipo', 'jugadorId', 'eventoRef', 'minutoMs', 'creadoEn'], donde)
  if (!TIPOS_EVENTO.includes(v.tipo as TipoEvento)) falla(donde, 'tipo inválido')
  const tipo = v.tipo as TipoEvento
  const jugadorId = idONulo(v, 'jugadorId', donde)
  const eventoRef = idONulo(v, 'eventoRef', donde)
  if (tipo === 'gol' && (jugadorId === null || eventoRef !== null)) falla(donde, 'un gol lleva jugadorId y no eventoRef')
  if (tipo === 'asistencia' && (jugadorId === null || eventoRef === null)) falla(donde, 'una asistencia lleva jugadorId y eventoRef')
  if (tipo === 'deshacer' && (jugadorId !== null || eventoRef === null)) falla(donde, 'un deshacer lleva eventoRef y no jugadorId')
  return {
    id: id(v, 'id', donde),
    partidoId: id(v, 'partidoId', donde),
    tipo,
    jugadorId,
    eventoRef,
    minutoMs: instante(v, 'minutoMs', donde),
    creadoEn: instante(v, 'creadoEn', donde),
  }
}

/**
 * Forma de una puntuación. Las estrellas solo tienen que ser un número: que sea un entero de
 * 1 a 5 es una regla de negocio que el Worker aplica descartando en silencio (US-11), para
 * que una puntuación mala no corte la subida del resto del lote. Sin `id` (cliente anterior a
 * US-12) devuelve null: se descarta en silencio; con un `id` mal formado, el lote es inválido.
 */
function parsearPuntuacion(v: unknown, i: number): Puntuacion | null {
  const donde = `puntuaciones[${i}]`
  if (!esObjeto(v)) falla(donde, 'debe ser un objeto')
  soloClaves(v, ['id', 'partidoId', 'deJugadorId', 'aJugadorId', 'estrellas', 'actualizadoEn'], donde)
  if (typeof v.estrellas !== 'number' || !Number.isFinite(v.estrellas)) falla(donde, 'estrellas debe ser un número')
  const partidoId = id(v, 'partidoId', donde)
  const deJugadorId = id(v, 'deJugadorId', donde)
  const aJugadorId = id(v, 'aJugadorId', donde)
  const actualizadoEn = instante(v, 'actualizadoEn', donde)
  if (v.id === undefined) return null
  return {
    id: id(v, 'id', donde),
    partidoId,
    deJugadorId,
    aJugadorId,
    estrellas: v.estrellas,
    actualizadoEn,
  }
}

function parsearEstrellasJugador(v: unknown, i: number): EstrellasJugador {
  const donde = `estrellas[${i}]`
  if (!esObjeto(v)) falla(donde, 'debe ser un objeto')
  return { jugadorId: id(v, 'jugadorId', donde), cantidad: instante(v, 'cantidad', donde), suma: instante(v, 'suma', donde) }
}

/**
 * Valida forma, tipos y tamaños de un lote y que grupo, jugadores y partidos sean del
 * `grupoId` de la URL. Devuelve una copia limpia o tira LoteInvalidoError.
 * Lo que depende de la base (que el partido de un evento sea del grupo, etc.) lo valida
 * el Worker aparte.
 */
export function parsearLote(valor: unknown, grupoId: string): LoteSync {
  if (!esIdGrupo(grupoId)) falla('url', 'id de grupo inválido')
  if (!esObjeto(valor)) falla('lote', 'debe ser un objeto')
  soloClaves(valor, ['grupo', 'jugadores', 'partidos', 'partidoJugadores', 'eventos', 'puntuaciones'], 'lote')
  const lote: LoteSync = parsearArreglos(valor, grupoId, LIMITES.itemsPorArreglo)
  if (valor.grupo !== undefined) lote.grupo = parsearGrupo(valor.grupo, grupoId)
  if (valor.puntuaciones !== undefined) {
    lote.puntuaciones = arreglo(valor, 'puntuaciones')
      .map(parsearPuntuacion)
      .filter((p): p is Puntuacion => p !== null)
  }
  return lote
}

function parsearArreglos(valor: Obj, grupoId: string, maximo: number): Omit<LoteSync, 'grupo' | 'puntuaciones'> {
  return {
    jugadores: arreglo(valor, 'jugadores', maximo).map((j, i) => parsearJugador(j, i, grupoId)),
    partidos: arreglo(valor, 'partidos', maximo).map((p, i) => parsearPartido(p, i, grupoId)),
    partidoJugadores: arreglo(valor, 'partidoJugadores', maximo).map(parsearPartidoJugador),
    eventos: arreglo(valor, 'eventos', maximo).map(parsearEvento),
  }
}

/**
 * Valida la respuesta de GET /api/grupos/:grupoId en el cliente: misma forma y tipos que un
 * lote, pero sin tope de elementos por arreglo (el historial de un grupo crece sin límite)
 * y tolerando claves de más en la raíz (p. ej. agregados que sume una versión nueva).
 */
export function parsearRespuestaGrupo(valor: unknown, grupoId: string): RespuestaGrupo {
  if (!esIdGrupo(grupoId)) falla('url', 'id de grupo inválido')
  if (!esObjeto(valor)) falla('respuesta', 'debe ser un objeto')
  const grupo = parsearGrupo(valor.grupo, grupoId)
  // `estrellas` es opcional para tolerar un Worker anterior a US-11.
  const estrellas =
    valor.estrellas === undefined
      ? []
      : arreglo(valor, 'estrellas', Number.POSITIVE_INFINITY).map(parsearEstrellasJugador)
  const respuesta: RespuestaGrupo = { grupo, ...parsearArreglos(valor, grupoId, Number.POSITIVE_INFINITY), estrellas }
  // US-12: opcionales para tolerar un Worker anterior.
  if (valor.publico !== undefined) {
    if (typeof valor.publico !== 'boolean') falla('respuesta', 'publico debe ser booleano')
    respuesta.publico = valor.publico
  }
  if (valor.idPublico !== undefined) {
    if (valor.idPublico !== null && !esIdGrupo(valor.idPublico)) falla('respuesta', 'idPublico inválido')
    respuesta.idPublico = valor.idPublico
  }
  // US-13: opcional para tolerar un Worker anterior.
  if (valor.codigo !== undefined) {
    if (typeof valor.codigo !== 'string' || !PATRON_CODIGO.test(valor.codigo)) falla('respuesta', 'codigo inválido')
    respuesta.codigo = valor.codigo
  }
  if (valor.vinculados !== undefined) {
    respuesta.vinculados = arreglo(valor, 'vinculados', Number.POSITIVE_INFINITY).map((v, i) => {
      if (!esId(v)) falla(`vinculados[${i}]`, 'id inválido')
      return v
    })
  }
  return respuesta
}
