// Lista de todos los grupos y entrada con código (US-13 #21):
// - GET /api/grupos-lista?q=  → hasta 50 GrupoLista (públicos y privados).
// - POST /api/grupos-lista/:idPublico/entrar { codigo? } → { grupoId }.
// Las respuestas de la lista nunca llevan el id secreto ni el código: solo id público, nombre y
// números. El id secreto sale solo al entrar (público, o privado con el código correcto).
import { normalizarBusqueda } from '../../shared/busqueda'
import { LARGO_CODIGO, normalizarCodigo, PATRON_ID_GRUPO } from '../../shared/ids'
import type { GrupoLista, RespuestaDemasiadosIntentos, RespuestaEntrar } from '../../shared/tipos'
import { error, esJson, esObjeto, json, leerJson, mismoOrigen } from '../http'

export const MAX_LISTA = 50
const MAX_LARGO_BUSQUEDA = 100
/** Fallos permitidos por IP y grupo dentro de la ventana; el siguiente intento da 429. */
export const MAX_FALLOS = 5
export const VENTANA_FALLOS_MS = 15 * 60_000

/** Escapa los comodines de LIKE (con ESCAPE '\'). */
const escaparLike = (texto: string) => texto.replace(/[\\%_]/g, (c) => `\\${c}`)

interface FilaLista {
  id_publico: string
  nombre: string
  publico: number
  jugadores: number
  partidos: number
  ultimo: number | null
}

export async function listarGrupos(db: D1Database, url: URL): Promise<Response> {
  const q = normalizarBusqueda((url.searchParams.get('q') ?? '').slice(0, MAX_LARGO_BUSQUEDA))
  const r = await db
    .prepare(
      `SELECT g.id_publico, g.nombre, g.publico,
              (SELECT COUNT(*) FROM jugadores j WHERE j.grupo_id = g.id) AS jugadores,
              (SELECT COUNT(*) FROM partidos p WHERE p.grupo_id = g.id AND p.terminado_en IS NOT NULL) AS partidos,
              (SELECT MAX(p.terminado_en) FROM partidos p WHERE p.grupo_id = g.id AND p.terminado_en IS NOT NULL) AS ultimo
       FROM grupos g
       WHERE g.id_publico IS NOT NULL AND (?1 = '' OR g.nombre_busqueda LIKE ?2 ESCAPE '\\')
       ORDER BY ultimo IS NULL, ultimo DESC, g.creado_en DESC, g.id_publico
       LIMIT ?3`,
    )
    .bind(q, `%${escaparLike(q)}%`, MAX_LISTA)
    .all<FilaLista>()
  const grupos: GrupoLista[] = r.results.map((f) => ({
    idPublico: f.id_publico,
    nombre: f.nombre,
    publico: f.publico === 1,
    jugadores: f.jugadores,
    partidos: f.partidos,
    ultimoPartidoEn: f.ultimo,
  }))
  return json(grupos)
}

/** Compara sin cortar en el primer carácter distinto (no filtra cuánto del código acertó). */
function mismoCodigo(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let dif = 0
  for (let i = 0; i < a.length; i++) dif |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return dif === 0
}

/**
 * POST /api/grupos-lista/:idPublico/entrar. Público: 200 { grupoId } sin código. Privado: 200
 * con el código correcto, 403 { error: 'codigo_incorrecto' } si no, 429 { error:
 * 'demasiados_intentos', reintentarEn } con más de MAX_FALLOS intentos en la ventana (aunque el
 * código sea correcto). El intento se cuenta ANTES de comparar, en una sola sentencia, así
 * pedidos en paralelo no pueden pasar el tope. Un acierto borra los fallos.
 */
export async function entrarAGrupo(db: D1Database, idPublico: string, request: Request): Promise<Response> {
  if (!mismoOrigen(request)) return error(403, 'origen no permitido')
  if (!esJson(request)) return error(415, 'el cuerpo debe ser application/json')
  if (!PATRON_ID_GRUPO.test(idPublico)) return error(404, 'grupo no encontrado')
  const cuerpo = await leerJson(request, 256)
  if (!cuerpo.ok) return cuerpo.respuesta
  const valor = cuerpo.valor
  if (
    !esObjeto(valor) ||
    Object.keys(valor).some((k) => k !== 'codigo') ||
    (valor.codigo !== undefined && (typeof valor.codigo !== 'string' || valor.codigo.length > 32))
  ) {
    return error(400, 'se espera { codigo?: string }')
  }

  const grupo = await db
    .prepare('SELECT id, publico, codigo FROM grupos WHERE id_publico = ?')
    .bind(idPublico)
    .first<{ id: string; publico: number; codigo: string | null }>()
  if (!grupo) return error(404, 'grupo no encontrado')
  const entrar: RespuestaEntrar = { grupoId: grupo.id }
  if (grupo.publico === 1) return json(entrar)

  const codigo = typeof valor.codigo === 'string' ? normalizarCodigo(valor.codigo) : ''
  // Sin código no hay nada que adivinar: no cuenta como intento.
  if (codigo.length === 0) return json({ error: 'codigo_incorrecto' }, 403)

  // Sin CF-Connecting-IP (dev local, tests) todos comparten la clave '' (nunca bindear undefined).
  const ip = request.headers.get('CF-Connecting-IP') ?? ''
  const clave = `${ip}|${idPublico}`
  const ahora = Date.now()
  const vencido = ahora - VENTANA_FALLOS_MS
  const [, contado] = await db.batch([
    db.prepare('DELETE FROM intentos_codigo WHERE desde <= ?').bind(vencido),
    db
      .prepare(
        `INSERT INTO intentos_codigo (clave, fallos, desde) VALUES (?1, 1, ?2)
         ON CONFLICT(clave) DO UPDATE SET fallos = intentos_codigo.fallos + 1
         RETURNING fallos, desde`,
      )
      .bind(clave, ahora),
  ])
  const intento = (contado.results as { fallos: number; desde: number }[])[0]
  if (intento.fallos > MAX_FALLOS) {
    // Bloqueado hasta que venza la ventana que empezó con el primer fallo (los intentos de más
    // suman pero no la estiran).
    const bloqueo: RespuestaDemasiadosIntentos = { error: 'demasiados_intentos', reintentarEn: intento.desde + VENTANA_FALLOS_MS }
    return json(bloqueo, 429)
  }

  if (grupo.codigo !== null && codigo.length === LARGO_CODIGO && mismoCodigo(codigo, grupo.codigo)) {
    await db.prepare('DELETE FROM intentos_codigo WHERE clave = ?').bind(clave).run()
    return json(entrar)
  }
  return json({ error: 'codigo_incorrecto' }, 403)
}
