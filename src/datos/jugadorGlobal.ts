// Tu jugador es uno solo para todos los grupos (US-14) en el celular.
//
// Como el resto de la cuenta (cuenta.ts), habla directo con la nube y no se encola: sin señal
// tira SinConexionError y el hub muestra el último vínculo conocido (vinculoEn).
import type { CandidatoYo, Id, ResultadoYo } from '../../shared/tipos'
import {
  autoVinculoPermitido,
  conJson,
  CuentaError,
  errorDe,
  guardarUsuario,
  pedir,
  permitirAutoVinculo,
  registrarVinculoLocal,
  sesionActual,
  sesionVencida,
  urlGrupo,
} from './cuenta'
import { descargarGrupo } from './sync'

export { SinConexionError } from './cuenta'
export type { CandidatoYo, ResultadoYo }

/** POST sumarme → 409 nombre_tomado: hay un jugador con tu nombre vinculado a otra cuenta. */
export class NombreTomadoError extends Error {
  constructor(message = 'Ya hay un jugador con ese nombre en este grupo.') {
    super(message)
    this.name = 'NombreTomadoError'
  }
}

const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const esTexto = (v: unknown): v is string => typeof v === 'string' && v.length > 0

/**
 * PUT /api/yo/nombre. Devuelve el nombre guardado (recortado por la nube) y lo pone en
 * `sesionActual().usuario.nombreJugador`. Sin señal → SinConexionError; 401 → CuentaError y
 * borra la sesión; otro error → CuentaError. En ningún error cambia la sesión guardada.
 */
export async function confirmarNombreJugador(nombre: string): Promise<string> {
  const res = await pedir('/api/yo/nombre', conJson('PUT', { nombreJugador: nombre }))
  if (res.status === 401) await sesionVencida(res)
  if (!res.ok) throw await errorDe(res)
  const datos: unknown = await res.json()
  if (!esObjeto(datos) || !esTexto(datos.nombreJugador)) throw new CuentaError(res.status, 'respuesta inválida')
  const usuario = sesionActual().usuario
  if (usuario) guardarUsuario({ ...usuario, nombreJugador: datos.nombreJugador })
  return datos.nombreJugador
}

function aResultadoYo(v: unknown): ResultadoYo | null {
  if (!esObjeto(v)) return null
  if ((v.estado === 'vinculado' || v.estado === 'auto') && esTexto(v.jugadorId)) return { estado: v.estado, jugadorId: v.jugadorId }
  if (v.estado === 'nuevo') return { estado: 'nuevo' }
  if (v.estado === 'elegir' && Array.isArray(v.candidatos)) {
    const candidatos = v.candidatos.flatMap((c): CandidatoYo[] =>
      esObjeto(c) && esTexto(c.jugadorId) && typeof c.nombre === 'string' ? [{ jugadorId: c.jugadorId, nombre: c.nombre }] : [],
    )
    return { estado: 'elegir', candidatos }
  }
  return null
}

/**
 * POST /api/grupos/:grupoId/yo, al abrir un grupo con sesión. Manda `{}` o, si en este celular
 * se tocó "Desvincular" en el grupo, `{ autoVincular: false }`. Con vinculado/auto: "Soy" queda
 * en ese jugador y `vinculoEn(grupoId)` lo devuelve. Con elegir/nuevo no toca nada.
 * Sin señal → SinConexionError; 401 → CuentaError y borra la sesión.
 */
export async function entrarComoYo(grupoId: Id): Promise<ResultadoYo> {
  const cuerpo = autoVinculoPermitido(grupoId) ? {} : { autoVincular: false }
  const res = await pedir(`${urlGrupo(grupoId)}/yo`, conJson('POST', cuerpo))
  if (res.status === 401) await sesionVencida(res)
  if (!res.ok) throw await errorDe(res)
  const resultado = aResultadoYo(await res.json())
  if (!resultado) throw new CuentaError(res.status, 'respuesta inválida')
  if (resultado.estado === 'vinculado' || resultado.estado === 'auto') await registrarVinculoLocal(grupoId, resultado.jugadorId)
  return resultado
}

/**
 * POST /api/grupos/:grupoId/yo/sumarme: la nube crea un habitual con tu nombre de jugador y lo
 * vincula. Con 200 baja el grupo (el jugador nuevo queda en IndexedDB), fija "Soy" y el vínculo
 * local. 409 nombre_tomado → NombreTomadoError; otro 409 (ya tenías vínculo) → CuentaError(409);
 * sin señal → SinConexionError (no se encola).
 */
export async function sumarme(grupoId: Id): Promise<Id> {
  const res = await pedir(`${urlGrupo(grupoId)}/yo/sumarme`, conJson('POST', {}))
  if (res.status === 401) await sesionVencida(res)
  if (!res.ok) {
    const error = await errorDe(res)
    if (res.status === 409 && error.message === 'nombre_tomado') throw new NombreTomadoError()
    throw error
  }
  const datos: unknown = await res.json()
  if (!esObjeto(datos) || !esTexto(datos.jugadorId)) throw new CuentaError(res.status, 'respuesta inválida')
  const jugadorId = datos.jugadorId
  await descargarGrupo(grupoId)
  permitirAutoVinculo(grupoId)
  await registrarVinculoLocal(grupoId, jugadorId)
  return jugadorId
}
