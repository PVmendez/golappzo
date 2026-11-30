// Grupos públicos (US-12): PUT /api/grupos/:grupoId/visibilidad, GET /api/publicos?q= y
// GET /api/publicos/:idPublico. Las respuestas públicas nunca llevan el id secreto del grupo
// ni ids de jugadores, partidos o eventos: solo nombres y números.
import { normalizarBusqueda } from '../../shared/busqueda'
import { calcularEstadisticas, type EstrellasRecibidas } from '../../shared/estadisticas'
import { nuevoIdGrupo, PATRON_ID_GRUPO } from '../../shared/ids'
import { calcularMarcador, golesPorJugador } from '../../shared/marcador'
import type { GrupoPublico, RespuestaGrupoPublico, RespuestaVisibilidad, UltimoPartidoPublico } from '../../shared/tipos'
import { esIdGrupo } from '../../shared/validacion'
import { error, esJson, esObjeto, json, leerJson } from '../http'
import { leerGrupo } from './grupos'

export const MAX_PUBLICOS = 50
const MAX_LARGO_BUSQUEDA = 100

/** No pide sesión: quien tiene el link del grupo puede cambiarlo (el link es la llave). */
export async function cambiarVisibilidad(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  if (!esJson(request)) return error(415, 'el cuerpo debe ser application/json')
  if (!esIdGrupo(grupoId)) return error(404, 'grupo no encontrado')
  const cuerpo = await leerJson(request, 1024)
  if (!cuerpo.ok) return cuerpo.respuesta
  const valor = cuerpo.valor
  if (!esObjeto(valor) || Object.keys(valor).some((k) => k !== 'publico') || typeof valor.publico !== 'boolean') {
    return error(400, 'se espera { publico: boolean }')
  }
  const publico = valor.publico
  const grupo = await db.prepare('SELECT nombre, id_publico FROM grupos WHERE id = ?').bind(grupoId).first<{ nombre: string; id_publico: string | null }>()
  if (!grupo) return error(404, 'grupo no encontrado')

  // El id público se genera la primera vez y se conserva (COALESCE por si otro pedido lo
  // generó entre la lectura y la escritura).
  const [, leido] = await db.batch([
    db
      .prepare('UPDATE grupos SET publico = ?1, id_publico = COALESCE(id_publico, ?2), nombre_busqueda = ?3 WHERE id = ?4')
      .bind(publico ? 1 : 0, publico ? nuevoIdGrupo() : null, normalizarBusqueda(grupo.nombre), grupoId),
    db.prepare('SELECT publico, id_publico FROM grupos WHERE id = ?').bind(grupoId),
  ])
  const fila = (leido.results as { publico: number; id_publico: string | null }[])[0]
  const respuesta: RespuestaVisibilidad = { publico: fila.publico === 1, idPublico: fila.id_publico }
  return json(respuesta)
}

/** Escapa los comodines de LIKE (con ESCAPE '\'). */
const escaparLike = (texto: string) => texto.replace(/[\\%_]/g, (c) => `\\${c}`)

interface FilaPublico { id_publico: string; nombre: string; jugadores: number; partidos: number; ultimo: number | null }

export async function listarPublicos(db: D1Database, url: URL): Promise<Response> {
  const q = normalizarBusqueda((url.searchParams.get('q') ?? '').slice(0, MAX_LARGO_BUSQUEDA))
  const r = await db
    .prepare(
      `SELECT g.id_publico, g.nombre,
              (SELECT COUNT(*) FROM jugadores j WHERE j.grupo_id = g.id) AS jugadores,
              (SELECT COUNT(*) FROM partidos p WHERE p.grupo_id = g.id AND p.terminado_en IS NOT NULL) AS partidos,
              (SELECT MAX(p.terminado_en) FROM partidos p WHERE p.grupo_id = g.id AND p.terminado_en IS NOT NULL) AS ultimo
       FROM grupos g
       WHERE g.publico = 1 AND g.id_publico IS NOT NULL AND g.nombre_busqueda LIKE ?1 ESCAPE '\\'
       ORDER BY ultimo IS NULL, ultimo DESC, g.nombre_busqueda, g.id_publico
       LIMIT ?2`,
    )
    .bind(`%${escaparLike(q)}%`, MAX_PUBLICOS)
    .all<FilaPublico>()
  const grupos: GrupoPublico[] = r.results.map((f) => ({
    idPublico: f.id_publico,
    nombre: f.nombre,
    jugadores: f.jugadores,
    partidos: f.partidos,
    ultimoPartidoEn: f.ultimo,
  }))
  return json(grupos)
}

export async function obtenerPublico(db: D1Database, idPublico: string): Promise<Response> {
  if (!PATRON_ID_GRUPO.test(idPublico)) return error(404, 'grupo no encontrado')
  const fila = await db
    .prepare('SELECT id, nombre FROM grupos WHERE id_publico = ? AND publico = 1')
    .bind(idPublico)
    .first<{ id: string; nombre: string }>()
  if (!fila) return error(404, 'grupo no encontrado')
  const datos = await leerGrupo(db, fila.id)
  if (!datos) return error(404, 'grupo no encontrado')

  const estrellas: Record<string, EstrellasRecibidas> = {}
  for (const e of datos.estrellas) estrellas[e.jugadorId] = { cantidad: e.cantidad, suma: e.suma }
  const estadisticas = calcularEstadisticas(datos.partidos, datos.partidoJugadores, datos.eventos, datos.jugadores, estrellas).map(
    ({ jugadorId: _, ...resto }) => resto,
  )

  let ultimoPartido: UltimoPartidoPublico | null = null
  const terminados = datos.partidos
    .filter((p) => p.terminadoEn !== null)
    .sort((a, b) => b.terminadoEn! - a.terminadoEn! || (a.id < b.id ? 1 : -1))
  const ultimo = terminados[0]
  if (ultimo) {
    const eventos = datos.eventos.filter((e) => e.partidoId === ultimo.id)
    const pjs = datos.partidoJugadores.filter((pj) => pj.partidoId === ultimo.id)
    const nombres = new Map(datos.jugadores.map((j) => [j.id, j.nombre]))
    const goles = Object.entries(golesPorJugador(eventos))
      .flatMap(([jugadorId, n]) => {
        const nombre = nombres.get(jugadorId)
        return nombre === undefined ? [] : [{ nombre, goles: n }]
      })
      .sort((a, b) => b.goles - a.goles || a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }))
    ultimoPartido = {
      empezadoEn: ultimo.empezadoEn,
      terminadoEn: ultimo.terminadoEn!,
      marcador: calcularMarcador(eventos, pjs),
      goles,
    }
  }

  const respuesta: RespuestaGrupoPublico = { idPublico, nombre: fila.nombre, estadisticas, ultimoPartido }
  return json(respuesta)
}
