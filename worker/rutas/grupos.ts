// API del grupo: GET /api/grupos/:grupoId y POST /api/grupos/:grupoId/sync.
// El id del grupo es el secreto: quien lo tiene lee y escribe ese grupo, y nada más.
import { esIdGrupo, LIMITES, LoteInvalidoError, parsearLote } from '../../shared/validacion'
import type { Evento, Grupo, Jugador, LoteSync, Partido, PartidoJugador, RespuestaGrupo } from '../../shared/tipos'
import { error, json } from '../http'

interface FilaGrupo { id: string; nombre: string; creado_en: number }
interface FilaJugador { id: string; grupo_id: string; nombre: string; invitado: number; creado_en: number }
interface FilaPartido {
  id: string
  grupo_id: string
  formato: number
  duracion_min: number
  cambio_arquero_min: number
  empezado_en: number
  terminado_en: number | null
}
interface FilaPartidoJugador { partido_id: string; jugador_id: string; equipo: string }
interface FilaEvento {
  id: string
  partido_id: string
  tipo: string
  jugador_id: string | null
  evento_ref: string | null
  minuto_ms: number
  creado_en: number
}

const aGrupo = (f: FilaGrupo): Grupo => ({ id: f.id, nombre: f.nombre, creadoEn: f.creado_en })
const aJugador = (f: FilaJugador): Jugador => ({
  id: f.id,
  grupoId: f.grupo_id,
  nombre: f.nombre,
  invitado: f.invitado === 1,
  creadoEn: f.creado_en,
})
const aPartido = (f: FilaPartido): Partido => ({
  id: f.id,
  grupoId: f.grupo_id,
  formato: f.formato as Partido['formato'],
  duracionMin: f.duracion_min,
  cambioArqueroMin: f.cambio_arquero_min,
  empezadoEn: f.empezado_en,
  terminadoEn: f.terminado_en,
})
const aPartidoJugador = (f: FilaPartidoJugador): PartidoJugador => ({
  partidoId: f.partido_id,
  jugadorId: f.jugador_id,
  equipo: f.equipo as PartidoJugador['equipo'],
})
const aEvento = (f: FilaEvento): Evento => ({
  id: f.id,
  partidoId: f.partido_id,
  tipo: f.tipo as Evento['tipo'],
  jugadorId: f.jugador_id,
  eventoRef: f.evento_ref,
  minutoMs: f.minuto_ms,
  creadoEn: f.creado_en,
})

export async function obtenerGrupo(db: D1Database, grupoId: string): Promise<Response> {
  if (!esIdGrupo(grupoId)) return error(404, 'grupo no encontrado')
  const [grupos, jugadores, partidos, partidoJugadores, eventos] = await db.batch([
    db.prepare('SELECT id, nombre, creado_en FROM grupos WHERE id = ?').bind(grupoId),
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
  ])
  const fila = (grupos.results as FilaGrupo[])[0]
  if (!fila) return error(404, 'grupo no encontrado')
  const respuesta: RespuestaGrupo = {
    grupo: aGrupo(fila),
    jugadores: (jugadores.results as FilaJugador[]).map(aJugador),
    partidos: (partidos.results as FilaPartido[]).map(aPartido),
    partidoJugadores: (partidoJugadores.results as FilaPartidoJugador[]).map(aPartidoJugador),
    eventos: (eventos.results as FilaEvento[]).map(aEvento),
  }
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

// Un INSERT por tabla con todas las filas del lote como un único parámetro JSON:
// pocas consultas por invocación (límite de D1) y nada de SQL concatenado.
const SQL_GRUPO = 'INSERT INTO grupos (id, nombre, creado_en) VALUES (?1, ?2, ?3) ON CONFLICT(id) DO NOTHING'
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
  if (lote.grupo) sentencias.push(db.prepare(SQL_GRUPO).bind(lote.grupo.id, lote.grupo.nombre, lote.grupo.creadoEn))
  if (lote.jugadores.length > 0) {
    const filas = lote.jugadores.map((j) => ({ ...j, invitado: j.invitado ? 1 : 0 }))
    sentencias.push(db.prepare(SQL_JUGADORES).bind(JSON.stringify(filas)))
  }
  if (lote.partidos.length > 0) sentencias.push(db.prepare(SQL_PARTIDOS).bind(JSON.stringify(lote.partidos)))
  if (lote.partidoJugadores.length > 0) {
    sentencias.push(db.prepare(SQL_PARTIDO_JUGADORES).bind(JSON.stringify(lote.partidoJugadores)))
  }
  if (lote.eventos.length > 0) sentencias.push(db.prepare(SQL_EVENTOS).bind(JSON.stringify(lote.eventos)))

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
