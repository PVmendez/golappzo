import { error, json } from './http'
import { obtenerGrupo, sincronizarGrupo } from './rutas/grupos'
import { cambiarVisibilidad, listarPublicos, obtenerPublico } from './rutas/publicos'
import { entrar, obtenerSesion, obtenerYo, salir } from './rutas/sesion'
import { desvincular, vincular } from './rutas/vinculos'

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
const RUTA_PUBLICO = /^\/api\/publicos\/([^/]+)$/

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

  if (url.pathname === '/api/publicos') {
    if (request.method !== 'GET') return noPermitido()
    return listarPublicos(env.DB, url)
  }

  const publico = url.pathname.match(RUTA_PUBLICO)
  if (publico) {
    if (request.method !== 'GET') return noPermitido()
    return obtenerPublico(env.DB, publico[1])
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
