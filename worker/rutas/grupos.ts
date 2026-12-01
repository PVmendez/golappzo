// API del grupo: GET /api/grupos/:grupoId, POST /api/grupos/:grupoId/sync y (US-13)
// POST /api/grupos/:grupoId/codigo.
// El id del grupo es el secreto: quien lo tiene lee y escribe ese grupo, y nada más.
import { normalizarBusqueda } from '../../shared/busqueda'
import { nuevoCodigoGrupo, nuevoIdGrupo } from '../../shared/ids'
import { estrellasValidas, PLAZO_PUNTUAR_MS } from '../../shared/puntuaciones'
import { esIdGrupo, LIMITES, LoteInvalidoError, parsearLote } from '../../shared/validacion'
import type {
  EstrellasJugador,
  Evento,
  Grupo,
  Jugador,
  LoteSync,
  Partido,
  PartidoJugador,
  Puntuacion,
  RespuestaCodigo,
  RespuestaGrupo,
} from '../../shared/tipos'
import { error, esJson, esObjeto, json, leerJson, mismoOrigen } from '../http'
import { usuarioDeSesion } from './sesion'

interface FilaEstrellas { jugador_id: string; cantidad: number; suma: number }
interface FilaGrupo {
  id: string
  nombre: string
  creado_en: number
  publico: number
  id_publico: string | null
  codigo: string | null
}
export interface FilaJugador { id: string; grupo_id: string; nombre: string; invitado: number; creado_en: number }
export interface FilaPartido {
  id: string
  grupo_id: string
  formato: number
  duracion_min: number
  cambio_arquero_min: number
  empezado_en: number
  terminado_en: number | null
}
export interface FilaPartidoJugador { partido_id: string; jugador_id: string; equipo: string }
export interface FilaEvento {
  id: string
  partido_id: string
  tipo: string
  jugador_id: string | null
  evento_ref: string | null
  minuto_ms: number
  creado_en: number
}

const aGrupo = (f: Pick<FilaGrupo, 'id' | 'nombre' | 'creado_en'>): Grupo => ({ id: f.id, nombre: f.nombre, creadoEn: f.creado_en })
export const aJugador = (f: FilaJugador): Jugador => ({
  id: f.id,
  grupoId: f.grupo_id,
  nombre: f.nombre,
  invitado: f.invitado === 1,
  creadoEn: f.creado_en,
})
export const aPartido = (f: FilaPartido): Partido => ({
  id: f.id,
  grupoId: f.grupo_id,
  formato: f.formato as Partido['formato'],
  duracionMin: f.duracion_min,
  cambioArqueroMin: f.cambio_arquero_min,
  empezadoEn: f.empezado_en,
  terminadoEn: f.terminado_en,
})
export const aPartidoJugador = (f: FilaPartidoJugador): PartidoJugador => ({
  partidoId: f.partido_id,
  jugadorId: f.jugador_id,
  equipo: f.equipo as PartidoJugador['equipo'],
})
export const aEvento = (f: FilaEvento): Evento => ({
  id: f.id,
  partidoId: f.partido_id,
  tipo: f.tipo as Evento['tipo'],
  jugadorId: f.jugador_id,
  eventoRef: f.evento_ref,
  minutoMs: f.minuto_ms,
  creadoEn: f.creado_en,
})

/**
 * Todo lo que la nube tiene de un grupo (sin puntuaciones individuales), o null si no existe.
 * US-13: si el grupo todavía no tiene código o id público (grupos anteriores a la migración
 * 0005), se los da acá y quedan guardados; de paso recalcula `nombre_busqueda`.
 */
export async function leerGrupo(db: D1Database, grupoId: string): Promise<Required<RespuestaGrupo> | null> {
  const [grupos, jugadores, partidos, partidoJugadores, eventos, estrellas, vinculados] = await db.batch([
    db.prepare('SELECT id, nombre, creado_en, publico, id_publico, codigo FROM grupos WHERE id = ?').bind(grupoId),
    db.prepare('SELECT * FROM jugadores WHERE grupo_id = ? ORDER BY creado_en, id').bind(grupoId),
    db.prepare('SELECT * FROM partidos WHERE grupo_id = ? ORDER BY empezado_en, id').bind(grupoId),
    db
      .prepare(
        `SELECT pj.partido_id, pj.jugador_id, pj.equipo FROM partido_jugadores pj
         JOIN partidos p ON p.id = pj.partido_id WHERE p.grupo_id = ?`,
      )
      .bind(grupoId),
    db
      .prepare(
        `SELECT e.* FROM eventos e JOIN partidos p ON p.id = e.partido_id
         WHERE p.grupo_id = ? ORDER BY e.creado_en, e.id`,
      )
      .bind(grupoId),
    // Anonimato (US-11/US-12): solo agregados por jugador que recibió; la tabla ni siquiera
    // guarda quién puntuó.
    db
      .prepare(
        `SELECT pu.a_jugador_id AS jugador_id, COUNT(*) AS cantidad, SUM(pu.estrellas) AS suma
         FROM puntuaciones_anonimas pu JOIN partidos p ON p.id = pu.partido_id
         WHERE p.grupo_id = ? GROUP BY pu.a_jugador_id ORDER BY pu.a_jugador_id`,
      )
      .bind(grupoId),
    // US-12: jugadores con cuenta, sin decir de quién.
    db.prepare('SELECT jugador_id FROM vinculos WHERE grupo_id = ? ORDER BY jugador_id').bind(grupoId),
  ])
  const fila = (grupos.results as FilaGrupo[])[0]
  if (!fila) return null
  let { codigo, id_publico: idPublico } = fila
  if (codigo === null || idPublico === null) {
    // COALESCE: si otro pedido lo generó entre la lectura y la escritura, gana el suyo.
    const fijado = await db
      .prepare(
        `UPDATE grupos SET codigo = COALESCE(codigo, ?1), id_publico = COALESCE(id_publico, ?2), nombre_busqueda = ?3
         WHERE id = ?4 RETURNING codigo, id_publico`,
      )
      .bind(nuevoCodigoGrupo(), nuevoIdGrupo(), normalizarBusqueda(fila.nombre), grupoId)
      .first<{ codigo: string; id_publico: string }>()
    if (!fijado) return null
    codigo = fijado.codigo
    idPublico = fijado.id_publico
  }
  return {
    grupo: aGrupo(fila),
    jugadores: (jugadores.results as FilaJugador[]).map(aJugador),
    partidos: (partidos.results as FilaPartido[]).map(aPartido),
    partidoJugadores: (partidoJugadores.results as FilaPartidoJugador[]).map(aPartidoJugador),
    eventos: (eventos.results as FilaEvento[]).map(aEvento),
    estrellas: (estrellas.results as FilaEstrellas[]).map(
      (f): EstrellasJugador => ({ jugadorId: f.jugador_id, cantidad: f.cantidad, suma: f.suma }),
    ),
    publico: fila.publico === 1,
    idPublico,
    codigo,
    vinculados: (vinculados.results as { jugador_id: string }[]).map((f) => f.jugador_id),
  }
}

export async function obtenerGrupo(db: D1Database, grupoId: string): Promise<Response> {
  if (!esIdGrupo(grupoId)) return error(404, 'grupo no encontrado')
  const respuesta = await leerGrupo(db, grupoId)
  if (!respuesta) return error(404, 'grupo no encontrado')
  return json(respuesta)
}

/** Filas existentes en D1 cuyo id está en `ids` (un solo parámetro JSON, sin SQL armado a mano). */
async function existentes<T>(db: D1Database, sql: string, ids: Iterable<string>): Promise<T[]> {
  const lista = [...new Set(ids)]
  if (lista.length === 0) return []
  const r = await db.prepare(sql).bind(JSON.stringify(lista)).all<T>()
  return r.results
}

/** Valida contra la base que todo lo que referencia el lote sea del grupo. Devuelve el motivo si no. */
async function validarReferencias(db: D1Database, grupoId: string, lote: LoteSync): Promise<string | null> {
  const vacio =
    lote.jugadores.length + lote.partidos.length + lote.partidoJugadores.length + lote.eventos.length === 0
  if (!lote.grupo) {
    const existe = await db.prepare('SELECT 1 AS uno FROM grupos WHERE id = ?').bind(grupoId).first()
    if (!existe && !vacio) return 'el grupo no existe: mandá el grupo en el lote'
  }

  // Ids de jugadores o partidos que ya existen en otro grupo.
  const jugadoresOtro = await existentes<{ id: string; grupo_id: string }>(
    db,
    'SELECT id, grupo_id FROM jugadores WHERE id IN (SELECT value FROM json_each(?))',
    lote.jugadores.map((j) => j.id),
  )
  if (jugadoresOtro.some((f) => f.grupo_id !== grupoId)) return 'un jugador pertenece a otro grupo'
  const partidosOtro = await existentes<{ id: string; grupo_id: string }>(
    db,
    'SELECT id, grupo_id FROM partidos WHERE id IN (SELECT value FROM json_each(?))',
    lote.partidos.map((p) => p.id),
  )
  if (partidosOtro.some((f) => f.grupo_id !== grupoId)) return 'un partido pertenece a otro grupo'

  // Partidos referenciados por partidoJugadores y eventos: en el lote o en D1 de este grupo.
  const partidosDelGrupo = new Set(lote.partidos.map((p) => p.id))
  const partidosPedidos = [...lote.partidoJugadores.map((pj) => pj.partidoId), ...lote.eventos.map((e) => e.partidoId)]
  const faltanPartidos = [...new Set(partidosPedidos)].filter((id) => !partidosDelGrupo.has(id))
  if (faltanPartidos.length > 0) {
    const r = await db
      .prepare('SELECT id FROM partidos WHERE grupo_id = ?1 AND id IN (SELECT value FROM json_each(?2))')
      .bind(grupoId, JSON.stringify(faltanPartidos))
      .all<{ id: string }>()
    for (const f of r.results) partidosDelGrupo.add(f.id)
    if (faltanPartidos.some((id) => !partidosDelGrupo.has(id))) return 'un partido no existe o es de otro grupo'
  }

  // Jugadores referenciados por partidoJugadores y eventos: en el lote o en D1 de este grupo.
  const jugadoresDelGrupo = new Set(lote.jugadores.map((j) => j.id))
  const jugadoresPedidos = [
    ...lote.partidoJugadores.map((pj) => pj.jugadorId),
    ...lote.eventos.flatMap((e) => (e.jugadorId ? [e.jugadorId] : [])),
  ]
  const faltanJugadores = [...new Set(jugadoresPedidos)].filter((id) => !jugadoresDelGrupo.has(id))
  if (faltanJugadores.length > 0) {
    const r = await db
      .prepare('SELECT id FROM jugadores WHERE grupo_id = ?1 AND id IN (SELECT value FROM json_each(?2))')
      .bind(grupoId, JSON.stringify(faltanJugadores))
      .all<{ id: string }>()
    for (const f of r.results) jugadoresDelGrupo.add(f.id)
    if (faltanJugadores.some((id) => !jugadoresDelGrupo.has(id))) return 'un jugador no existe o es de otro grupo'
  }

  // Eventos: un id ya usado en otro partido es un choque; eventoRef debe ser del mismo partido.
  const partidoDeEvento = new Map(lote.eventos.map((e) => [e.id, e.partidoId]))
  const idsEnLote = new Set(lote.eventos.map((e) => e.id))
  const refs = lote.eventos.flatMap((e) => (e.eventoRef && !idsEnLote.has(e.eventoRef) ? [e.eventoRef] : []))
  const enBase = await existentes<{ id: string; partido_id: string }>(
    db,
    'SELECT id, partido_id FROM eventos WHERE id IN (SELECT value FROM json_each(?))',
    [...idsEnLote, ...refs],
  )
  for (const f of enBase) {
    if (idsEnLote.has(f.id) && partidoDeEvento.get(f.id) !== f.partido_id) return 'un evento ya existe en otro partido'
  }
  const partidoEnBase = new Map(enBase.map((f) => [f.id, f.partido_id]))
  for (const e of lote.eventos) {
    if (!e.eventoRef) continue
    const partidoRef = partidoDeEvento.get(e.eventoRef) ?? partidoEnBase.get(e.eventoRef)
    if (partidoRef !== e.partidoId) return 'un evento refiere a otro que no existe en ese partido'
  }
  return null
}

/**
 * Puntuaciones del lote que cumplen las reglas de US-11; las demás se descartan en silencio
 * (no cortan el lote). Reglas: estrellas entero de 1 a 5, de ≠ a, partido del grupo y terminado
 * (en D1 o en este mismo lote), los dos jugaron ese partido EN EL MISMO EQUIPO (partido_jugadores
 * en D1 o en el lote; nunca al rival) y actualizadoEn ≤ terminadoEn + 24 h. US-12: si el `id` ya existe en D1 con otro partido
 * u otro jugador puntuado, se descarta; y las nuevas que harían que un jugador reciba más de
 * (jugadores de su equipo − 1) puntuaciones en ese partido, también. Si llegan dos con el mismo
 * id, queda la de actualizadoEn mayor. Llamar después de validarReferencias.
 */
async function puntuacionesValidas(db: D1Database, grupoId: string, lote: LoteSync): Promise<Puntuacion[]> {
  const unicas = new Map<string, Puntuacion>()
  for (const p of lote.puntuaciones ?? []) {
    if (!estrellasValidas(p.estrellas) || p.deJugadorId === p.aJugadorId) continue
    const previa = unicas.get(p.id)
    if (!previa || p.actualizadoEn > previa.actualizadoEn) unicas.set(p.id, p)
  }
  if (unicas.size === 0) return []
  const ocupados = await existentes<{ id: string; partido_id: string; a_jugador_id: string }>(
    db,
    'SELECT id, partido_id, a_jugador_id FROM puntuaciones_anonimas WHERE id IN (SELECT value FROM json_each(?))',
    unicas.keys(),
  )
  for (const f of ocupados) {
    const p = unicas.get(f.id)!
    if (p.partidoId !== f.partido_id || p.aJugadorId !== f.a_jugador_id) unicas.delete(f.id)
  }
  if (unicas.size === 0) return []
  const candidatas = [...unicas.values()]
  const idsPartidos = [...new Set(candidatas.map((p) => p.partidoId))]

  // terminado_en efectivo: el de D1 gana (no se pisa); si es nulo, el que trae el lote.
  const terminado = new Map<string, number | null>()
  for (const p of lote.partidos) if (idsPartidos.includes(p.id)) terminado.set(p.id, p.terminadoEn)
  const enBase = await db
    .prepare('SELECT id, terminado_en FROM partidos WHERE grupo_id = ?1 AND id IN (SELECT value FROM json_each(?2))')
    .bind(grupoId, JSON.stringify(idsPartidos))
    .all<{ id: string; terminado_en: number | null }>()
  for (const f of enBase.results) terminado.set(f.id, f.terminado_en ?? terminado.get(f.id) ?? null)

  const delGrupo = idsPartidos.filter((id) => terminado.has(id))
  // partido|jugador → equipo. El de D1 gana sobre el del lote (no se pisa al subir).
  const equipoDe = new Map<string, string>()
  for (const pj of lote.partidoJugadores) equipoDe.set(`${pj.partidoId}|${pj.jugadorId}`, pj.equipo)
  if (delGrupo.length > 0) {
    const r = await db
      .prepare('SELECT partido_id, jugador_id, equipo FROM partido_jugadores WHERE partido_id IN (SELECT value FROM json_each(?1))')
      .bind(JSON.stringify(delGrupo))
      .all<{ partido_id: string; jugador_id: string; equipo: string }>()
    for (const f of r.results) equipoDe.set(`${f.partido_id}|${f.jugador_id}`, f.equipo)
  }

  const validas = candidatas.filter((p) => {
    const fin = terminado.get(p.partidoId)
    if (fin === undefined || fin === null) return false
    if (p.actualizadoEn > fin + PLAZO_PUNTUAR_MS) return false
    // Solo a compañeros del propio equipo en ese partido, nunca al rival.
    const equipoDeQuien = equipoDe.get(`${p.partidoId}|${p.deJugadorId}`)
    return equipoDeQuien !== undefined && equipoDeQuien === equipoDe.get(`${p.partidoId}|${p.aJugadorId}`)
  })

  // Tope (US-12): sin quién puntuó, nada impide mandar ids nuevos sin fin para el mismo `a`. Un
  // jugador puede recibir como mucho (compañeros de su equipo en ese partido − 1) puntuaciones:
  // las NUEVAS que pasen ese tope se descartan en silencio; las de un id existente siempre pasan.
  const existentesIds = new Set(ocupados.map((f) => f.id))
  const nuevas = validas.filter((p) => !existentesIds.has(p.id))
  if (nuevas.length === 0) return validas
  const porEquipo = new Map<string, number>()
  for (const [clave, equipo] of equipoDe) {
    const partidoEquipo = `${clave.slice(0, clave.indexOf('|'))}|${equipo}`
    porEquipo.set(partidoEquipo, (porEquipo.get(partidoEquipo) ?? 0) + 1)
  }
  const recibidas = new Map<string, number>()
  const partidosNuevas = [...new Set(nuevas.map((p) => p.partidoId))]
  const r = await db
    .prepare(
      `SELECT partido_id, a_jugador_id, COUNT(*) AS cantidad FROM puntuaciones_anonimas
       WHERE partido_id IN (SELECT value FROM json_each(?1)) GROUP BY partido_id, a_jugador_id`,
    )
    .bind(JSON.stringify(partidosNuevas))
    .all<{ partido_id: string; a_jugador_id: string; cantidad: number }>()
  for (const f of r.results) recibidas.set(`${f.partido_id}|${f.a_jugador_id}`, f.cantidad)
  return validas.filter((p) => {
    if (existentesIds.has(p.id)) return true
    const clave = `${p.partidoId}|${p.aJugadorId}`
    const equipo = equipoDe.get(clave)
    const tope = (porEquipo.get(`${p.partidoId}|${equipo}`) ?? 0) - 1
    const ya = recibidas.get(clave) ?? 0
    if (ya >= tope) return false
    recibidas.set(clave, ya + 1)
    return true
  })
}

/**
 * US-14: una puntuación cuyo `deJugadorId` está vinculado a una cuenta solo vale si el pedido
 * trae la cookie de esa cuenta; si no, se descarta en silencio. Jugadores sin cuenta, igual que
 * siempre. El `de` solo sirve para validar: no se guarda.
 */
async function sinSuplantar(db: D1Database, request: Request, puntuaciones: Puntuacion[]): Promise<Puntuacion[]> {
  if (puntuaciones.length === 0) return puntuaciones
  const duenos = await existentes<{ jugador_id: string; usuario_id: string }>(
    db,
    'SELECT jugador_id, usuario_id FROM vinculos WHERE jugador_id IN (SELECT value FROM json_each(?))',
    puntuaciones.map((p) => p.deJugadorId),
  )
  if (duenos.length === 0) return puntuaciones
  const duenoDe = new Map(duenos.map((f) => [f.jugador_id, f.usuario_id]))
  const usuarioId = (await usuarioDeSesion(db, request))?.id ?? null
  return puntuaciones.filter((p) => {
    const dueno = duenoDe.get(p.deJugadorId)
    return dueno === undefined || dueno === usuarioId
  })
}

// Un INSERT por tabla con todas las filas del lote como un único parámetro JSON:
// pocas consultas por invocación (límite de D1) y nada de SQL concatenado.
// US-13: el grupo nace con código, id público y nombre de búsqueda (privado por defecto).
const SQL_GRUPO = `
  INSERT INTO grupos (id, nombre, creado_en, codigo, id_publico, nombre_busqueda)
  VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(id) DO NOTHING`
const SQL_JUGADORES = `
  INSERT INTO jugadores (id, grupo_id, nombre, invitado, creado_en)
  SELECT json_extract(value, '$.id'), json_extract(value, '$.grupoId'), json_extract(value, '$.nombre'),
         json_extract(value, '$.invitado'), json_extract(value, '$.creadoEn')
  FROM json_each(?1) WHERE true
  ON CONFLICT(id) DO NOTHING`
const SQL_PARTIDOS = `
  INSERT INTO partidos (id, grupo_id, formato, duracion_min, cambio_arquero_min, empezado_en, terminado_en)
  SELECT json_extract(value, '$.id'), json_extract(value, '$.grupoId'), json_extract(value, '$.formato'),
         json_extract(value, '$.duracionMin'), json_extract(value, '$.cambioArqueroMin'),
         json_extract(value, '$.empezadoEn'), json_extract(value, '$.terminadoEn')
  FROM json_each(?1) WHERE true
  ON CONFLICT(id) DO UPDATE SET terminado_en = excluded.terminado_en
  WHERE partidos.terminado_en IS NULL AND excluded.terminado_en IS NOT NULL
    AND partidos.grupo_id = excluded.grupo_id`
const SQL_PARTIDO_JUGADORES = `
  INSERT INTO partido_jugadores (partido_id, jugador_id, equipo)
  SELECT json_extract(value, '$.partidoId'), json_extract(value, '$.jugadorId'), json_extract(value, '$.equipo')
  FROM json_each(?1) WHERE true
  ON CONFLICT(partido_id, jugador_id) DO NOTHING`
const SQL_EVENTOS = `
  INSERT INTO eventos (id, partido_id, tipo, jugador_id, evento_ref, minuto_ms, creado_en)
  SELECT json_extract(value, '$.id'), json_extract(value, '$.partidoId'), json_extract(value, '$.tipo'),
         json_extract(value, '$.jugadorId'), json_extract(value, '$.eventoRef'),
         json_extract(value, '$.minutoMs'), json_extract(value, '$.creadoEn')
  FROM json_each(?1) WHERE true
  ON CONFLICT(id) DO NOTHING`

// Upsert por id: gana el actualizado_en mayor (una versión vieja que llega tarde no pisa) y un
// id nunca cambia de partido ni de jugador puntuado. Sin quién puntuó (US-12).
const SQL_PUNTUACIONES = `
  INSERT INTO puntuaciones_anonimas (id, partido_id, a_jugador_id, estrellas, actualizado_en)
  SELECT json_extract(value, '$.id'), json_extract(value, '$.partidoId'),
         json_extract(value, '$.aJugadorId'), json_extract(value, '$.estrellas'),
         json_extract(value, '$.actualizadoEn')
  FROM json_each(?1) WHERE true
  ON CONFLICT(id) DO UPDATE
  SET estrellas = excluded.estrellas, actualizado_en = excluded.actualizado_en
  WHERE excluded.actualizado_en > puntuaciones_anonimas.actualizado_en
    AND puntuaciones_anonimas.partido_id = excluded.partido_id
    AND puntuaciones_anonimas.a_jugador_id = excluded.a_jugador_id`

// Guarda dentro de la misma transacción del batch: si entre la validación y la escritura
// otro pedido ocupó un id del lote en otro grupo/partido, json() de un texto inválido tira
// error y el batch entero se revierte (SQLite no tiene RAISE fuera de triggers).
const SQL_GUARDA_IDS = `
  SELECT json(CASE WHEN
    EXISTS (SELECT 1 FROM jugadores t JOIN json_each(?1) l ON t.id = json_extract(l.value, '$.id')
            WHERE t.grupo_id <> ?4)
    OR EXISTS (SELECT 1 FROM partidos t JOIN json_each(?2) l ON t.id = json_extract(l.value, '$.id')
            WHERE t.grupo_id <> ?4)
    OR EXISTS (SELECT 1 FROM eventos t JOIN json_each(?3) l ON t.id = json_extract(l.value, '$.id')
            WHERE t.partido_id <> json_extract(l.value, '$.partidoId'))
  THEN 'GOLAPPZO_CONFLICTO_DE_IDS' ELSE '1' END) AS ok`

function esConflictoDeIds(e: unknown): boolean {
  return /malformed JSON/i.test(e instanceof Error ? e.message : String(e))
}

export async function sincronizarGrupo(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  if (!esIdGrupo(grupoId)) return error(400, 'id de grupo inválido')
  if (!(request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return error(415, 'el lote debe ser application/json')
  }
  const largo = Number(request.headers.get('content-length') ?? '0')
  if (largo > LIMITES.bytesLote) return error(413, 'lote demasiado grande')
  const texto = await request.text()
  if (new TextEncoder().encode(texto).length > LIMITES.bytesLote) return error(413, 'lote demasiado grande')

  let lote: LoteSync
  try {
    lote = parsearLote(JSON.parse(texto), grupoId)
  } catch (e) {
    if (e instanceof SyntaxError) return error(400, 'el cuerpo no es JSON')
    if (e instanceof LoteInvalidoError) return error(400, e.message)
    throw e
  }

  const motivo = await validarReferencias(db, grupoId, lote)
  if (motivo) return error(400, motivo)
  const puntuaciones = await sinSuplantar(db, request, await puntuacionesValidas(db, grupoId, lote))

  const sentencias: D1PreparedStatement[] = [
    db
      .prepare(SQL_GUARDA_IDS)
      .bind(
        JSON.stringify(lote.jugadores.map((j) => ({ id: j.id }))),
        JSON.stringify(lote.partidos.map((p) => ({ id: p.id }))),
        JSON.stringify(lote.eventos.map((e) => ({ id: e.id, partidoId: e.partidoId }))),
        grupoId,
      ),
  ]
  if (lote.grupo) {
    const g = lote.grupo
    sentencias.push(
      db.prepare(SQL_GRUPO).bind(g.id, g.nombre, g.creadoEn, nuevoCodigoGrupo(), nuevoIdGrupo(), normalizarBusqueda(g.nombre)),
    )
  }
  if (lote.jugadores.length > 0) {
    const filas = lote.jugadores.map((j) => ({ ...j, invitado: j.invitado ? 1 : 0 }))
    sentencias.push(db.prepare(SQL_JUGADORES).bind(JSON.stringify(filas)))
  }
  if (lote.partidos.length > 0) sentencias.push(db.prepare(SQL_PARTIDOS).bind(JSON.stringify(lote.partidos)))
  if (lote.partidoJugadores.length > 0) {
    sentencias.push(db.prepare(SQL_PARTIDO_JUGADORES).bind(JSON.stringify(lote.partidoJugadores)))
  }
  if (lote.eventos.length > 0) sentencias.push(db.prepare(SQL_EVENTOS).bind(JSON.stringify(lote.eventos)))
  // Después de partidos y partido_jugadores: el cierre y las puntuaciones pueden venir juntos.
  if (puntuaciones.length > 0) {
    // deJugadorId no viaja a D1: solo sirvió para validar.
    const filas = puntuaciones.map((p) => ({
      id: p.id,
      partidoId: p.partidoId,
      aJugadorId: p.aJugadorId,
      estrellas: p.estrellas,
      actualizadoEn: p.actualizadoEn,
    }))
    sentencias.push(db.prepare(SQL_PUNTUACIONES).bind(JSON.stringify(filas)))
  }

  // db.batch es una transacción: o se escribe todo el lote o nada.
  if (sentencias.length > 1) {
    try {
      await db.batch(sentencias)
    } catch (e) {
      if (esConflictoDeIds(e)) return error(409, 'un id del lote ya existe en otro grupo o partido')
      throw e
    }
  }
  return json({ ok: true })
}

/**
 * POST /api/grupos/:grupoId/codigo (US-13): genera un código nuevo y lo devuelve; el anterior
 * deja de servir. Sin sesión (el link es la llave) y con las reglas CSRF de las escrituras: JSON
 * y mismo origen. El cuerpo es `{}`.
 */
export async function cambiarCodigo(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  if (!mismoOrigen(request)) return error(403, 'origen no permitido')
  if (!esJson(request)) return error(415, 'el cuerpo debe ser application/json')
  if (!esIdGrupo(grupoId)) return error(404, 'grupo no encontrado')
  const cuerpo = await leerJson(request, 256)
  if (!cuerpo.ok) return cuerpo.respuesta
  if (!esObjeto(cuerpo.valor) || Object.keys(cuerpo.valor).length > 0) return error(400, 'se espera {}')
  const fila = await db.prepare('SELECT codigo FROM grupos WHERE id = ?').bind(grupoId).first<{ codigo: string | null }>()
  if (!fila) return error(404, 'grupo no encontrado')
  let codigo = nuevoCodigoGrupo()
  while (codigo === fila.codigo) codigo = nuevoCodigoGrupo()
  await db.prepare('UPDATE grupos SET codigo = ?1 WHERE id = ?2').bind(codigo, grupoId).run()
  const respuesta: RespuestaCodigo = { codigo }
  return json(respuesta)
}
