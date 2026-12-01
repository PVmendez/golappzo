// Lista de todos los grupos y entrada con código (US-13 #21):
// - GET /api/grupos-lista?q=  → hasta 50 GrupoLista (públicos y privados).
// - POST /api/grupos-lista/:idPublico/entrar { codigo? } → { grupoId }.
// Las respuestas de la lista nunca llevan el id secreto ni el código: solo id público, nombre y
// números. El id secreto sale solo al entrar (público, o privado con el código correcto).
import { normalizarBusqueda } from '../../shared/busqueda'
import { LARGO_CODIGO, normalizarCodigo, nuevoCodigoGrupo, PATRON_ID_GRUPO } from '../../shared/ids'
import type { GrupoLista, RespuestaDemasiadosIntentos, RespuestaEntrar } from '../../shared/tipos'
import { error, esJson, esObjeto, json, leerJson, mismoOrigen } from '../http'

export const MAX_LISTA = 50
const MAX_LARGO_BUSQUEDA = 100
/** Fallos permitidos por IP (o /64 en IPv6) y grupo dentro de la ventana; el siguiente da 429. */
export const MAX_FALLOS = 5
/**
 * Intentos permitidos por grupo, sumando todas las IPs, dentro de la ventana. Frena a quien rota
 * IPs (una /64 se cuenta como una, pero se pueden alquilar muchas). Un acierto no lo reinicia.
 */
export const MAX_FALLOS_GRUPO = 50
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

/**
 * Clave de la IP para el límite de intentos. IPv4: la IP completa. IPv6: el prefijo /64 (cada
 * cliente suele tener una /64 entera, 2^64 IPs), con `::` expandido y sin ceros a la izquierda,
 * así distintas escrituras de la misma red dan la misma clave. IPv4 mapeada (::ffff:a.b.c.d) se
 * trata como IPv4.
 */
export function claveIp(ip: string): string {
  if (!ip.includes(':')) return ip
  const s = ip.trim().toLowerCase().split('%')[0]
  const mapeada = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(s)
  if (mapeada) return mapeada[1]
  const mitades = s.split('::')
  if (mitades.length > 2) return s
  const izq = mitades[0] ? mitades[0].split(':') : []
  const der = mitades.length === 2 && mitades[1] ? mitades[1].split(':') : []
  // Un IPv4 al final ocupa dos grupos de 16 bits.
  const largo = (partes: string[]) => partes.reduce((n, p) => n + (p.includes('.') ? 2 : 1), 0)
  const partes =
    mitades.length === 2 ? [...izq, ...Array<string>(Math.max(0, 8 - largo(izq) - largo(der))).fill('0'), ...der] : izq
  const prefijo = partes.slice(0, 4)
  while (prefijo.length < 4) prefijo.push('0')
  return `${prefijo.map((p) => p.replace(/^0+(?=.)/, '')).join(':')}::/64`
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
 * 'demasiados_intentos', reintentarEn } con más de MAX_FALLOS intentos de la misma IP (/64 en
 * IPv6) o más de MAX_FALLOS_GRUPO de todas las IPs en la ventana (aunque el código sea correcto). El intento se cuenta ANTES de comparar, en una sola sentencia, así
 * pedidos en paralelo no pueden pasar el tope. Un acierto borra los fallos de esa IP (no los del
 * grupo).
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
  const clave = `${claveIp(request.headers.get('CF-Connecting-IP') ?? '')}|${idPublico}`
  const claveGrupo = `*|${idPublico}`
  const ahora = Date.now()
  const vencido = ahora - VENTANA_FALLOS_MS
  const sumar = (k: string) =>
    db
      .prepare(
        `INSERT INTO intentos_codigo (clave, fallos, desde) VALUES (?1, 1, ?2)
         ON CONFLICT(clave) DO UPDATE SET fallos = intentos_codigo.fallos + 1
         RETURNING fallos, desde`,
      )
      .bind(k, ahora)
  // Un privado viejo sin código (nadie abrió el link desde la migración 0005) lo recibe acá,
  // igual que en el GET, así se compara contra un código real.
  const sentencias = [db.prepare('DELETE FROM intentos_codigo WHERE desde <= ?').bind(vencido), sumar(clave), sumar(claveGrupo)]
  if (grupo.codigo === null) {
    sentencias.push(
      db.prepare('UPDATE grupos SET codigo = COALESCE(codigo, ?1) WHERE id = ?2 RETURNING codigo').bind(nuevoCodigoGrupo(), grupo.id),
    )
  }
  const [, porIp, porGrupo, fijado] = await db.batch(sentencias)
  const intento = (porIp.results as { fallos: number; desde: number }[])[0]
  const intentoGrupo = (porGrupo.results as { fallos: number; desde: number }[])[0]
  const codigoGrupo = fijado ? (fijado.results as { codigo: string }[])[0].codigo : grupo.codigo
  const bloqueos: number[] = []
  // Bloqueado hasta que venza la ventana que empezó con el primer fallo (los intentos de más
  // suman pero no la estiran). Si están los dos límites pasados, vale el que vence más tarde.
  if (intento.fallos > MAX_FALLOS) bloqueos.push(intento.desde + VENTANA_FALLOS_MS)
  if (intentoGrupo.fallos > MAX_FALLOS_GRUPO) bloqueos.push(intentoGrupo.desde + VENTANA_FALLOS_MS)
  if (bloqueos.length > 0) {
    const bloqueo: RespuestaDemasiadosIntentos = { error: 'demasiados_intentos', reintentarEn: Math.max(...bloqueos) }
    return json(bloqueo, 429)
  }

  if (codigoGrupo !== null && codigo.length === LARGO_CODIGO && mismoCodigo(codigo, codigoGrupo)) {
    await db.prepare('DELETE FROM intentos_codigo WHERE clave = ?').bind(clave).run()
    return json(entrar)
  }
  return json({ error: 'codigo_incorrecto' }, 403)
}
