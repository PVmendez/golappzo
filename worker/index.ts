import { error, json } from './http'
import { obtenerGrupo, sincronizarGrupo } from './rutas/grupos'

export interface Env {
  DB: D1Database
  ASSETS: Fetcher
}

const RUTA_GRUPO = /^\/api\/grupos\/([^/]+)$/
const RUTA_SYNC = /^\/api\/grupos\/([^/]+)\/sync$/

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  if (url.pathname === '/api/salud') return json({ ok: true })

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

async function fetch(request: Request, env: Env, _ctx?: ExecutionContext): Promise<Response> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request)
  try {
    return await api(request, env, url)
  } catch (e) {
    console.error('error en la API', e)
    return error(500, 'error interno')
  }
}

export default { fetch }
