// Tu jugador es uno solo para todos los grupos (US-14):
// - PUT /api/yo/nombre: el nombre de jugador de la cuenta.
// - POST /api/grupos/:grupoId/yo: al entrar a un grupo con sesión, vincula solo si hay un único
//   habitual libre con el mismo nombre normalizado. Nunca crea jugadores.
// - POST /api/grupos/:grupoId/yo/sumarme: crea un habitual con tu nombre y lo vincula.
// Todas piden cookie de sesión, mismo origen y cuerpo JSON (CSRF, como US-12).
import { limpiarNombre, normalizarNombre } from '../../shared/nombres'
import type { CandidatoYo, RespuestaNombreJugador, RespuestaSumarme, ResultadoYo, Usuario } from '../../shared/tipos'
import { esIdGrupo, LIMITES } from '../../shared/validacion'
import { error, esJson, esObjeto, json, leerJson, mismoOrigen } from '../http'
import { usuarioDeSesion } from './sesion'

const MAX_BYTES_CUERPO = 1024

type Previo = { ok: true; usuario: Usuario; cuerpo: unknown } | { ok: false; respuesta: Response }

/** Chequeos comunes: origen, JSON, sesión y cuerpo legible. */
async function previo(db: D1Database, request: Request): Promise<Previo> {
  if (!mismoOrigen(request)) return { ok: false, respuesta: error(403, 'origen no permitido') }
  if (!esJson(request)) return { ok: false, respuesta: error(415, 'el cuerpo debe ser application/json') }
  const usuario = await usuarioDeSesion(db, request)
  if (!usuario) return { ok: false, respuesta: error(401, 'sin sesión') }
  const cuerpo = await leerJson(request, MAX_BYTES_CUERPO)
  if (!cuerpo.ok) return cuerpo
  return { ok: true, usuario, cuerpo: cuerpo.valor }
}

async function existeGrupo(db: D1Database, grupoId: string): Promise<boolean> {
  if (!esIdGrupo(grupoId)) return false
  return (await db.prepare('SELECT 1 AS uno FROM grupos WHERE id = ?').bind(grupoId).first()) !== null
}

/** Nombre de jugador de la cuenta; si todavía no lo confirmó, el nombre de pila de Google. */
function nombreDeJugador(usuario: Usuario): string {
  if (usuario.nombreJugador) return usuario.nombreJugador
  return limpiarNombre(usuario.nombre).split(' ')[0]?.slice(0, LIMITES.nombreJugador) ?? ''
}

interface FilaJugadorLibre { id: string; nombre: string; invitado: number; usuario_id: string | null }

/** Jugadores del grupo cuyo nombre normalizado es `nombre`, con su vínculo (si tienen). */
async function homonimos(db: D1Database, grupoId: string, nombre: string): Promise<FilaJugadorLibre[]> {
  const clave = normalizarNombre(nombre)
  if (!clave) return []
  // La normalización (acentos, ñ) se hace en JS: SQLite no la sabe hacer.
  const r = await db
    .prepare(
      `SELECT j.id, j.nombre, j.invitado, v.usuario_id FROM jugadores j
       LEFT JOIN vinculos v ON v.jugador_id = j.id
       WHERE j.grupo_id = ?1 ORDER BY j.creado_en, j.id`,
    )
    .bind(grupoId)
    .all<FilaJugadorLibre>()
  return r.results.filter((f) => normalizarNombre(f.nombre) === clave)
}

async function vinculoEnGrupo(db: D1Database, usuarioId: string, grupoId: string): Promise<string | null> {
  const f = await db
    .prepare('SELECT jugador_id FROM vinculos WHERE usuario_id = ?1 AND grupo_id = ?2')
    .bind(usuarioId, grupoId)
    .first<{ jugador_id: string }>()
  return f?.jugador_id ?? null
}

/** INSERT del vínculo; false si chocó (otra cuenta tomó el jugador o esta ya tiene uno en el grupo). */
async function crearVinculo(db: D1Database, usuarioId: string, grupoId: string, jugadorId: string): Promise<boolean> {
  const r = await db
    .prepare(
      `INSERT INTO vinculos (usuario_id, grupo_id, jugador_id, creado_en) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT DO NOTHING`,
    )
    .bind(usuarioId, grupoId, jugadorId, Date.now())
    .run()
  return (r.meta.changes ?? 0) > 0
}

/** PUT /api/yo/nombre { nombreJugador } → { nombreJugador } (recortado, 1 a 24 caracteres). */
export async function cambiarNombreJugador(db: D1Database, request: Request): Promise<Response> {
  const p = await previo(db, request)
  if (!p.ok) return p.respuesta
  const v = p.cuerpo
  if (!esObjeto(v) || Object.keys(v).some((k) => k !== 'nombreJugador') || typeof v.nombreJugador !== 'string') {
    return error(400, 'se espera { nombreJugador }')
  }
  const nombreJugador = limpiarNombre(v.nombreJugador)
  if (nombreJugador.length === 0 || nombreJugador.length > LIMITES.nombreJugador) {
    return error(400, `el nombre tiene que tener de 1 a ${LIMITES.nombreJugador} caracteres`)
  }
  await db
    .prepare('UPDATE usuarios SET nombre_jugador = ?1, actualizado_en = ?2 WHERE id = ?3')
    .bind(nombreJugador, Date.now(), p.usuario.id)
    .run()
  const respuesta: RespuestaNombreJugador = { nombreJugador }
  return json(respuesta)
}

/** POST /api/grupos/:grupoId/yo, cuerpo `{}` o `{ autoVincular: false }` → ResultadoYo. */
export async function yoEnGrupo(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  const p = await previo(db, request)
  if (!p.ok) return p.respuesta
  const v = p.cuerpo
  if (!esObjeto(v) || Object.keys(v).some((k) => k !== 'autoVincular') || ('autoVincular' in v && typeof v.autoVincular !== 'boolean')) {
    return error(400, 'se espera {} o { autoVincular: false }')
  }
  const autoVincular = v.autoVincular !== false
  if (!(await existeGrupo(db, grupoId))) return error(404, 'grupo no encontrado')

  const ya = await vinculoEnGrupo(db, p.usuario.id, grupoId)
  if (ya) return json({ estado: 'vinculado', jugadorId: ya } satisfies ResultadoYo)

  const candidatos: CandidatoYo[] = (await homonimos(db, grupoId, nombreDeJugador(p.usuario)))
    .filter((f) => f.invitado !== 1 && f.usuario_id === null)
    .map((f) => ({ jugadorId: f.id, nombre: f.nombre }))
  if (candidatos.length === 0) return json({ estado: 'nuevo' } satisfies ResultadoYo)
  if (candidatos.length === 1 && autoVincular) {
    const jugadorId = candidatos[0].jugadorId
    if (await crearVinculo(db, p.usuario.id, grupoId, jugadorId)) {
      return json({ estado: 'auto', jugadorId } satisfies ResultadoYo)
    }
    // Carrera: otro pedido vinculó algo entre la lectura y la escritura.
    const ahora = await vinculoEnGrupo(db, p.usuario.id, grupoId)
    if (ahora) return json({ estado: 'vinculado', jugadorId: ahora } satisfies ResultadoYo)
    return json({ estado: 'nuevo' } satisfies ResultadoYo)
  }
  return json({ estado: 'elegir', candidatos } satisfies ResultadoYo)
}

/**
 * POST /api/grupos/:grupoId/yo/sumarme {} → { jugadorId }. Crea un habitual con tu nombre de
 * jugador y lo vincula, en una sola transacción. Si ya hay un habitual libre con ese nombre, lo
 * vincula a él en vez de crear un duplicado (los nombres son únicos por grupo). 409 si ya tenés
 * vínculo en el grupo; 409 nombre_tomado si el nombre es de un jugador con otra cuenta o de un
 * invitado.
 */
export async function sumarme(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  const p = await previo(db, request)
  if (!p.ok) return p.respuesta
  if (!esObjeto(p.cuerpo) || Object.keys(p.cuerpo).length > 0) return error(400, 'se espera {}')
  if (!(await existeGrupo(db, grupoId))) return error(404, 'grupo no encontrado')
  if (await vinculoEnGrupo(db, p.usuario.id, grupoId)) return error(409, 'ya_vinculado')

  const nombre = limpiarNombre(nombreDeJugador(p.usuario))
  if (!nombre) return error(400, 'falta el nombre de jugador')
  const mismos = await homonimos(db, grupoId, nombre)
  const libre = mismos.find((f) => f.invitado !== 1 && f.usuario_id === null)
  if (libre) {
    if (await crearVinculo(db, p.usuario.id, grupoId, libre.id)) return json({ jugadorId: libre.id } satisfies RespuestaSumarme)
    return error(409, 'ya_vinculado')
  }
  if (mismos.length > 0) return error(409, 'nombre_tomado')

  const jugadorId = crypto.randomUUID()
  const ahora = Date.now()
  try {
    // db.batch es una transacción: si el vínculo choca (PK usuario+grupo), el jugador no queda.
    await db.batch([
      db
        .prepare('INSERT INTO jugadores (id, grupo_id, nombre, invitado, creado_en) VALUES (?1, ?2, ?3, 0, ?4)')
        .bind(jugadorId, grupoId, nombre, ahora),
      db
        .prepare('INSERT INTO vinculos (usuario_id, grupo_id, jugador_id, creado_en) VALUES (?1, ?2, ?3, ?4)')
        .bind(p.usuario.id, grupoId, jugadorId, ahora),
    ])
  } catch (e) {
    if (/UNIQUE|constraint/i.test(e instanceof Error ? e.message : String(e))) return error(409, 'ya_vinculado')
    throw e
  }
  return json({ jugadorId } satisfies RespuestaSumarme)
}
