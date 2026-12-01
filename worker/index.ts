import { error, json } from './http'
import { cambiarCodigo, obtenerGrupo, sincronizarGrupo } from './rutas/grupos'
import { entrarAGrupo, listarGrupos } from './rutas/lista'
import { entrar, obtenerSesion, obtenerYo, salir } from './rutas/sesion'
import { cambiarVisibilidad } from './rutas/visibilidad'
import { desvincular, vincular } from './rutas/vinculos'
import { cambiarNombreJugador, sumarme, yoEnGrupo } from './rutas/yo'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
  /** US-12: client ID de OAuth web de Google (público). Vacío o ausente = login apagado. */
  GOOGLE_CLIENT_ID?: string
}

const RUTA_GRUPO = /^\/api\/grupos\/([^/]+)$/
const RUTA_SYNC = /^\/api\/grupos\/([^/]+)\/sync$/
const RUTA_VINCULO = /^\/api\/grupos\/([^/]+)\/vinculo$/
const RUTA_VISIBILIDAD = /^\/api\/grupos\/([^/]+)\/visibilidad$/
const RUTA_CODIGO = /^\/api\/grupos\/([^/]+)\/codigo$/
const RUTA_YO = /^\/api\/grupos\/([^/]+)\/yo$/
const RUTA_SUMARME = /^\/api\/grupos\/([^/]+)\/yo\/sumarme$/
const RUTA_ENTRAR = /^\/api\/grupos-lista\/([^/]+)\/entrar$/

const noPermitido = () => error(405, 'método no permitido')

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/salud') return json({ ok: true })

  if (url.pathname === '/api/sesion') {
    if (request.method === 'GET') return obtenerSesion(env, request)
    if (request.method === 'POST') return entrar(env, request)
    if (request.method === 'DELETE') return salir(env, request)
    return noPermitido()
  }

  if (url.pathname === '/api/yo') {
    if (request.method !== 'GET') return noPermitido()
    return obtenerYo(env, request)
  }

  // US-14: nombre de jugador de la cuenta.
  if (url.pathname === '/api/yo/nombre') {
    if (request.method !== 'PUT') return noPermitido()
    return cambiarNombreJugador(env.DB, request)
  }

  // US-13: reemplaza a /api/publicos y /api/publicos/:idPublico (que ahora dan 404).
  if (url.pathname === '/api/grupos-lista') {
    if (request.method !== 'GET') return noPermitido()
    return listarGrupos(env.DB, url)
  }

  const entrarLista = url.pathname.match(RUTA_ENTRAR)
  if (entrarLista) {
    if (request.method !== 'POST') return noPermitido()
    return entrarAGrupo(env.DB, entrarLista[1], request)
  }

  const codigo = url.pathname.match(RUTA_CODIGO)
  if (codigo) {
    if (request.method !== 'POST') return noPermitido()
    return cambiarCodigo(env.DB, codigo[1], request)
  }

  // US-14: vínculo automático al entrar a un grupo y "Sumarme".
  const yo = url.pathname.match(RUTA_YO)
  if (yo) {
    if (request.method !== 'POST') return noPermitido()
    return yoEnGrupo(env.DB, yo[1], request)
  }
  const sumar = url.pathname.match(RUTA_SUMARME)
  if (sumar) {
    if (request.method !== 'POST') return noPermitido()
    return sumarme(env.DB, sumar[1], request)
  }

  const vinculo = url.pathname.match(RUTA_VINCULO)
  if (vinculo) {
    if (request.method === 'PUT') return vincular(env.DB, vinculo[1], request)
    if (request.method === 'DELETE') return desvincular(env.DB, vinculo[1], request)
    return noPermitido()
  }

  const visibilidad = url.pathname.match(RUTA_VISIBILIDAD)
  if (visibilidad) {
    if (request.method !== 'PUT') return noPermitido()
    return cambiarVisibilidad(env.DB, visibilidad[1], request)
  }

  const grupo = url.pathname.match(RUTA_GRUPO)
  if (grupo) {
    if (request.method !== 'GET') return error(405, 'método no permitido')
    return obtenerGrupo(env.DB, grupo[1])
  }

  const sync = url.pathname.match(RUTA_SYNC)
  if (sync) {
    if (request.method !== 'POST') return error(405, 'método no permitido')
    return sincronizarGrupo(env.DB, sync[1], request)
  }

  return error(404, 'no encontrado')
}

/**
 * Archivos con hash (`/assets/*`): si no existe (un index.html viejo pide un bundle de un deploy
 * anterior), el fallback de SPA devolvería el index.html con 200 y el navegador fallaría con
 * "MIME type text/html". Devolvemos 404 para que el script de recuperación de index.html recargue.
 */
async function asset(request: Request, env: Env): Promise<Response> {
  const res = await env.ASSETS.fetch(request)
  const tipo = res.headers.get('content-type') ?? ''
  if (res.ok && tipo.includes('text/html')) {
    return new Response('no encontrado', { status: 404, headers: { 'cache-control': 'no-store' } })
  }
  return res
}

async function fetch(request: Request, env: Env, _ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(request.url)
  if (url.pathname.startsWith('/assets/')) return asset(request, env)
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
  try {
    return await api(request, env, url)
  } catch (e) {
    console.error('error en la API', e)
    return error(500, 'error interno')
  }
}

export default { fetch }
