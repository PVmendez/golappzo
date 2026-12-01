// Visibilidad del grupo (US-12, cambia de sentido en US-13): PUT /api/grupos/:grupoId/visibilidad.
// Público = cualquiera lo encuentra en la lista y entra directo; privado = aparece con candado y
// se entra con el código o con el link.
import { normalizarBusqueda } from '../../shared/busqueda'
import { nuevoIdGrupo } from '../../shared/ids'
import type { RespuestaVisibilidad } from '../../shared/tipos'
import { esIdGrupo } from '../../shared/validacion'
import { error, esJson, esObjeto, json, leerJson, mismoOrigen } from '../http'

/** No pide sesión: quien tiene el link del grupo puede cambiarlo (el link es la llave). */
export async function cambiarVisibilidad(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  if (!mismoOrigen(request)) return error(403, 'origen no permitido')
  if (!esJson(request)) return error(415, 'el cuerpo debe ser application/json')
  if (!esIdGrupo(grupoId)) return error(404, 'grupo no encontrado')
  const cuerpo = await leerJson(request, 1024)
  if (!cuerpo.ok) return cuerpo.respuesta
  const valor = cuerpo.valor
  if (!esObjeto(valor) || Object.keys(valor).some((k) => k !== 'publico') || typeof valor.publico !== 'boolean') {
    return error(400, 'se espera { publico: boolean }')
  }
  const publico = valor.publico
  const grupo = await db.prepare('SELECT nombre FROM grupos WHERE id = ?').bind(grupoId).first<{ nombre: string }>()
  if (!grupo) return error(404, 'grupo no encontrado')

  // Desde US-13 todos los grupos tienen id público; el COALESCE queda por si alguno no lo tiene.
  const [, leido] = await db.batch([
    db
      .prepare('UPDATE grupos SET publico = ?1, id_publico = COALESCE(id_publico, ?2), nombre_busqueda = ?3 WHERE id = ?4')
      .bind(publico ? 1 : 0, nuevoIdGrupo(), normalizarBusqueda(grupo.nombre), grupoId),
    db.prepare('SELECT publico, id_publico FROM grupos WHERE id = ?').bind(grupoId),
  ])
  const fila = (leido.results as { publico: number; id_publico: string | null }[])[0]
  const respuesta: RespuestaVisibilidad = { publico: fila.publico === 1, idPublico: fila.id_publico }
  return json(respuesta)
}
