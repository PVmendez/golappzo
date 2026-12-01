// Lista de todos los grupos y código para los privados (US-13 #21) en el celular.
//
// Como cuenta.ts, habla directo con la nube y no se encola: buscar, entrar y cambiar el código
// no tienen sentido sin señal (docs/decisiones.md [US-13]). El último código conocido queda en
// `infoGrupos` para que Ajustes lo muestre y se pueda compartir sin señal (useInfoGrupo).
import type { GrupoLista, Id } from '../../shared/tipos'
import { CuentaError, SinConexionError } from './cuenta'
import { db } from './db'
import { registrarGrupo } from './misGrupos'
import { marcarRed } from './red'
import { descargarGrupo } from './sync'

export { CuentaError, SinConexionError }

/** POST .../entrar → 403: el código no es el del grupo (o falta en un privado). */
export class CodigoIncorrectoError extends Error {
  constructor(message = 'Código incorrecto.') {
    super(message)
    this.name = 'CodigoIncorrectoError'
  }
}

/** POST .../entrar → 429: demasiados intentos fallidos; `reintentarEn` en epoch ms. */
export class DemasiadosIntentosError extends Error {
  readonly reintentarEn: number
  constructor(reintentarEn: number, message = 'Demasiados intentos.') {
    super(message)
    this.name = 'DemasiadosIntentosError'
    this.reintentarEn = reintentarEn
  }
}

async function pedir(ruta: string, init: RequestInit = {}): Promise<Response> {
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

const postJson = (cuerpo: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'content-type': 'application/json', accept: 'application/json' },
  body: JSON.stringify(cuerpo),
})

async function errorDe(res: Response): Promise<CuentaError> {
  const cuerpo = (await res.json().catch(() => null)) as { error?: unknown } | null
  return new CuentaError(res.status, typeof cuerpo?.error === 'string' ? cuerpo.error : `HTTP ${res.status}`)
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * GET /api/grupos-lista?q=: hasta 50 grupos (públicos y privados), el de último partido más
 * reciente primero y después el creado más reciente. Sin señal → SinConexionError.
 */
export async function listarGrupos(q: string): Promise<GrupoLista[]> {
  const res = await pedir(`/api/grupos-lista?q=${encodeURIComponent(q)}`, { headers: { accept: 'application/json' } })
  if (!res.ok) throw await errorDe(res)
  const datos: unknown = await res.json()
  if (!Array.isArray(datos)) throw new CuentaError(res.status, 'respuesta inválida')
  return datos as GrupoLista[]
}

/**
 * POST /api/grupos-lista/:idPublico/entrar { codigo? } y, con 200, baja el grupo al celular y lo
 * registra en "Mis grupos" (primero). Devuelve el id del grupo para navegar a /g/:grupoId.
 * 403 → CodigoIncorrectoError; 429 → DemasiadosIntentosError; sin señal → SinConexionError;
 * otro error (incluido no poder bajar el grupo) → CuentaError. Si falla no registra nada.
 */
export async function entrarAGrupo(idPublico: string, codigo?: string): Promise<Id> {
  const res = await pedir(
    `/api/grupos-lista/${encodeURIComponent(idPublico)}/entrar`,
    postJson(codigo === undefined ? {} : { codigo }),
  )
  if (res.status === 403) throw new CodigoIncorrectoError()
  if (res.status === 429) {
    const cuerpo: unknown = await res.json().catch(() => null)
    const reintentarEn = esObjeto(cuerpo) && typeof cuerpo.reintentarEn === 'number' ? cuerpo.reintentarEn : Date.now() + 15 * 60_000
    throw new DemasiadosIntentosError(reintentarEn)
  }
  if (!res.ok) throw await errorDe(res)
  const datos: unknown = await res.json()
  if (!esObjeto(datos) || typeof datos.grupoId !== 'string') throw new CuentaError(res.status, 'respuesta inválida')
  const grupoId = datos.grupoId

  const resultado = await descargarGrupo(grupoId)
  if (resultado === 'sin-red') throw new SinConexionError()
  if (resultado !== 'ok') throw new CuentaError(resultado === 'no-existe' ? 404 : 500, 'no se pudo bajar el grupo')
  const grupo = await db.grupos.get(grupoId)
  if (!grupo) throw new CuentaError(500, 'no se pudo bajar el grupo')
  registrarGrupo(grupo)
  return grupoId
}

/**
 * POST /api/grupos/:grupoId/codigo: la nube genera un código nuevo (el anterior deja de servir).
 * Lo guarda en `infoGrupos` (useInfoGrupo lo ve) y lo devuelve. Sin señal → SinConexionError.
 */
export async function cambiarCodigo(grupoId: Id): Promise<string> {
  const res = await pedir(`/api/grupos/${encodeURIComponent(grupoId)}/codigo`, postJson({}))
  if (!res.ok) throw await errorDe(res)
  const datos: unknown = await res.json()
  if (!esObjeto(datos) || typeof datos.codigo !== 'string') throw new CuentaError(res.status, 'respuesta inválida')
  const codigo = datos.codigo
  await db.transaction('rw', db.infoGrupos, async () => {
    const info = await db.infoGrupos.get(grupoId)
    await db.infoGrupos.put({
      grupoId,
      publico: info?.publico ?? false,
      idPublico: info?.idPublico ?? null,
      codigo,
      vinculados: info?.vinculados ?? [],
      actualizadoEn: info?.actualizadoEn ?? 0,
    })
  })
  return codigo
}
