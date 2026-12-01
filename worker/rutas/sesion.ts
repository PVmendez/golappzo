// Cuenta de Google opcional (US-12): GET/POST/DELETE /api/sesion y GET /api/yo.
// La sesión vive en una cookie HttpOnly con un token aleatorio; D1 guarda solo su SHA-256.
import { calcularEstadisticas } from '../../shared/estadisticas'
import type { Evento, GrupoDeUsuario, Jugador, Partido, PartidoJugador, RespuestaSesion, RespuestaYo, Usuario } from '../../shared/tipos'
import { verificarIdToken } from '../google'
import { error, esJson, esObjeto, json, leerJson, mismoOrigen } from '../http'
import { aEvento, aPartido, aPartidoJugador, type FilaEvento, type FilaPartido, type FilaPartidoJugador } from './grupos'

export const COOKIE_SESION = 'golappzo_sesion'
export const DURACION_SESION_S = 30 * 24 * 60 * 60
const PATRON_TOKEN = /^[A-Za-z0-9_-]{20,128}$/
const MAX_BYTES_CUERPO = 16_384

export interface EnvSesion {
  DB: D1Database
  GOOGLE_CLIENT_ID?: string
}

const clientIdDe = (env: EnvSesion): string | null => (env.GOOGLE_CLIENT_ID ? env.GOOGLE_CLIENT_ID : null)

async function sha256Hex(texto: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function nuevoToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let binario = ''
  for (const b of bytes) binario += String.fromCharCode(b)
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function tokenDeCookie(request: Request): string | null {
  const cookies = request.headers.get('cookie') ?? ''
  for (const par of cookies.split(';')) {
    const i = par.indexOf('=')
    if (i < 0) continue
    if (par.slice(0, i).trim() === COOKIE_SESION) {
      const valor = par.slice(i + 1).trim()
      return PATRON_TOKEN.test(valor) ? valor : null
    }
  }
  return null
}

const cookieSesion = (token: string) =>
  `${COOKIE_SESION}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${DURACION_SESION_S}`
const cookieBorrada = () => `${COOKIE_SESION}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`

interface FilaUsuario { id: string; nombre: string; foto: string | null; nombre_jugador: string | null }
const aUsuario = (f: FilaUsuario): Usuario => ({ id: f.id, nombre: f.nombre, foto: f.foto, nombreJugador: f.nombre_jugador })

/** Usuario de la cookie de sesión, o null si no hay, no existe o venció. */
export async function usuarioDeSesion(db: D1Database, request: Request): Promise<Usuario | null> {
  const token = tokenDeCookie(request)
  if (!token) return null
  const fila = await db
    .prepare(
      `SELECT u.id, u.nombre, u.foto, u.nombre_jugador FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id
       WHERE s.token_hash = ?1 AND s.vence_en > ?2`,
    )
    .bind(await sha256Hex(token), Date.now())
    .first<FilaUsuario>()
  return fila ? aUsuario(fila) : null
}

export async function obtenerSesion(env: EnvSesion, request: Request): Promise<Response> {
  const respuesta: RespuestaSesion = { usuario: await usuarioDeSesion(env.DB, request), googleClientId: clientIdDe(env) }
  return json(respuesta)
}

export async function entrar(env: EnvSesion, request: Request): Promise<Response> {
  if (!mismoOrigen(request)) return error(403, 'origen no permitido')
  if (!esJson(request)) return error(415, 'el cuerpo debe ser application/json')
  const clientId = clientIdDe(env)
  if (!clientId) return error(503, 'el login con Google no está configurado')
  const cuerpo = await leerJson(request, MAX_BYTES_CUERPO)
  if (!cuerpo.ok) return cuerpo.respuesta
  const credencial = esObjeto(cuerpo.valor) ? cuerpo.valor.credencial : undefined
  if (typeof credencial !== 'string' || credencial.length === 0) return error(400, 'falta la credencial')

  const perfil = await verificarIdToken(credencial, clientId)
  if (!perfil) return error(401, 'credencial de Google inválida')

  const ahora = Date.now()
  const token = nuevoToken()
  // US-14: nombre_jugador no se toca al volver a entrar (lo elige la persona, no Google).
  const [upsert] = await env.DB.batch([
    env.DB
      .prepare(
        `INSERT INTO usuarios (id, nombre, foto, creado_en, actualizado_en) VALUES (?1, ?2, ?3, ?4, ?4)
         ON CONFLICT(id) DO UPDATE SET nombre = excluded.nombre, foto = excluded.foto, actualizado_en = excluded.actualizado_en
         RETURNING nombre_jugador`,
      )
      .bind(perfil.sub, perfil.nombre, perfil.foto, ahora),
    // De paso, limpiar las sesiones vencidas de esta cuenta.
    env.DB.prepare('DELETE FROM sesiones WHERE usuario_id = ?1 AND vence_en <= ?2').bind(perfil.sub, ahora),
    env.DB
      .prepare('INSERT INTO sesiones (token_hash, usuario_id, creada_en, vence_en) VALUES (?1, ?2, ?3, ?4)')
      .bind(await sha256Hex(token), perfil.sub, ahora, ahora + DURACION_SESION_S * 1000),
  ])
  const nombreJugador = (upsert?.results as { nombre_jugador: string | null }[] | undefined)?.[0]?.nombre_jugador ?? null
  const usuario: Usuario = { id: perfil.sub, nombre: perfil.nombre, foto: perfil.foto, nombreJugador }
  return json({ usuario }, 200, { 'set-cookie': cookieSesion(token) })
}

export async function salir(env: EnvSesion, request: Request): Promise<Response> {
  if (!mismoOrigen(request)) return error(403, 'origen no permitido')
  const token = tokenDeCookie(request)
  if (token) await env.DB.prepare('DELETE FROM sesiones WHERE token_hash = ?').bind(await sha256Hex(token)).run()
  return json({ ok: true }, 200, { 'set-cookie': cookieBorrada() })
}

interface FilaVinculo {
  grupo_id: string
  nombre: string
  publico: number
  jugador_id: string
  jugador_nombre: string
}

/** GET /api/yo: el usuario y, por cada grupo vinculado, sus PJ, G, A (US-08), V / E / D y estrellas. */
export async function obtenerYo(env: EnvSesion, request: Request): Promise<Response> {
  const db = env.DB
  const usuario = await usuarioDeSesion(db, request)
  if (!usuario) return error(401, 'sin sesión')
  const vinculos = (
    await db
      .prepare(
        `SELECT v.grupo_id, g.nombre, g.publico, v.jugador_id, j.nombre AS jugador_nombre
         FROM vinculos v JOIN grupos g ON g.id = v.grupo_id JOIN jugadores j ON j.id = v.jugador_id
         WHERE v.usuario_id = ? ORDER BY g.nombre, v.grupo_id`,
      )
      .bind(usuario.id)
      .all<FilaVinculo>()
  ).results
  if (vinculos.length === 0) return json({ usuario, grupos: [] } satisfies RespuestaYo)

  const grupos = JSON.stringify(vinculos.map((v) => v.grupo_id))
  const jugadores = JSON.stringify(vinculos.map((v) => v.jugador_id))
  const [partidos, partidoJugadores, eventos, estrellas] = await db.batch([
    db.prepare('SELECT * FROM partidos WHERE grupo_id IN (SELECT value FROM json_each(?1)) AND terminado_en IS NOT NULL').bind(grupos),
    // Todos los armados de los partidos terminados (no solo los del jugador): el resultado de
    // cada partido (V / E / D) sale del marcador, que necesita el equipo de cada goleador.
    db
      .prepare(
        `SELECT pj.partido_id, pj.jugador_id, pj.equipo FROM partido_jugadores pj JOIN partidos p ON p.id = pj.partido_id
         WHERE p.grupo_id IN (SELECT value FROM json_each(?1)) AND p.terminado_en IS NOT NULL`,
      )
      .bind(grupos),
    db
      .prepare(
        `SELECT e.* FROM eventos e JOIN partidos p ON p.id = e.partido_id
         WHERE p.grupo_id IN (SELECT value FROM json_each(?1)) AND p.terminado_en IS NOT NULL`,
      )
      .bind(grupos),
    db
      .prepare(
        `SELECT a_jugador_id AS jugador_id, COUNT(*) AS cantidad, SUM(estrellas) AS suma FROM puntuaciones_anonimas
         WHERE a_jugador_id IN (SELECT value FROM json_each(?1)) GROUP BY a_jugador_id`,
      )
      .bind(jugadores),
  ])
  const todosPartidos: Partido[] = (partidos.results as FilaPartido[]).map(aPartido)
  const todosPj: PartidoJugador[] = (partidoJugadores.results as FilaPartidoJugador[]).map(aPartidoJugador)
  const todosEventos: Evento[] = (eventos.results as FilaEvento[]).map(aEvento)
  const estrellasDe = new Map(
    (estrellas.results as { jugador_id: string; cantidad: number; suma: number }[]).map((f) => [f.jugador_id, f]),
  )

  const respuesta: RespuestaYo = {
    usuario,
    grupos: vinculos.map((v): GrupoDeUsuario => {
      const delGrupo = todosPartidos.filter((p) => p.grupoId === v.grupo_id)
      const ids = new Set(delGrupo.map((p) => p.id))
      const jugador: Jugador = { id: v.jugador_id, grupoId: v.grupo_id, nombre: v.jugador_nombre, invitado: false, creadoEn: 0 }
      const fila = calcularEstadisticas(
        delGrupo,
        todosPj.filter((pj) => ids.has(pj.partidoId)),
        todosEventos.filter((e) => ids.has(e.partidoId)),
        [jugador],
      ).find((f) => f.jugadorId === v.jugador_id)
      const e = estrellasDe.get(v.jugador_id)
      return {
        grupoId: v.grupo_id,
        nombre: v.nombre,
        publico: v.publico === 1,
        jugadorId: v.jugador_id,
        jugadorNombre: v.jugador_nombre,
        pj: fila?.pj ?? 0,
        goles: fila?.goles ?? 0,
        asistencias: fila?.asistencias ?? 0,
        victorias: fila?.victorias ?? 0,
        empates: fila?.empates ?? 0,
        derrotas: fila?.derrotas ?? 0,
        estrellas: { cantidad: e?.cantidad ?? 0, suma: e?.suma ?? 0 },
      }
    }),
  }
  return json(respuesta)
}
