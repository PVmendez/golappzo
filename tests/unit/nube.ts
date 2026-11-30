// "Nube" falsa para tests: el Worker real (worker/index.ts) corriendo contra un D1 en
// memoria, expuesto como una función con la firma de fetch. Sirve para inyectarla en
// sincronizar/descargarGrupo o para reemplazar el fetch global en tests de pantallas.
import worker from '../../worker/index'
import { crearD1EnMemoria, type D1Memoria } from './d1-memoria'

export interface Nube {
  d1: D1Memoria
  env: { DB: unknown; ASSETS: { fetch: (r: Request) => Promise<Response> }; GOOGLE_CLIENT_ID?: string }
  fetch: typeof fetch
  /** Requests que llegaron a la nube (método + ruta), para verificar lo que mandó la app. */
  pedidos: { metodo: string; ruta: string; cuerpo: unknown }[]
}

export interface OpcionesNube {
  /** US-12: client ID de Google (var GOOGLE_CLIENT_ID). Sin él, el login queda apagado. */
  googleClientId?: string
}

/** JSON si se puede; si no (p. ej. un test que manda texto plano a propósito), el texto tal cual. */
function leerCuerpo(texto: string): unknown {
  try {
    return JSON.parse(texto)
  } catch {
    return texto
  }
}

export function crearNube(opciones: OpcionesNube = {}): Nube {
  const d1 = crearD1EnMemoria()
  const env: Nube['env'] = { DB: d1, ASSETS: { fetch: async () => new Response('app') } }
  if (opciones.googleClientId !== undefined) env.GOOGLE_CLIENT_ID = opciones.googleClientId
  const pedidos: Nube['pedidos'] = []

  const fetchNube = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const url =
      entrada instanceof Request ? entrada.url : new URL(String(entrada), 'http://localhost').toString()
    const request = entrada instanceof Request ? entrada : new Request(url, init)
    const copia = request.clone()
    const texto = request.method === 'GET' ? '' : await copia.text()
    pedidos.push({
      metodo: request.method,
      ruta: new URL(url).pathname,
      cuerpo: texto ? leerCuerpo(texto) : undefined,
    })
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return worker.fetch(request as any, env as any, {} as any)
  }) as typeof fetch

  return { d1, env, fetch: fetchNube, pedidos }
}

/** fetch que simula estar sin señal: rechaza como lo hace el navegador. */
export const fetchSinSenal = (async () => {
  throw new TypeError('Failed to fetch')
}) as typeof fetch

/** Jugadores guardados en la nube para un grupo, leídos directo de D1. */
export function jugadoresEnLaNube(nube: Nube, grupoId: string): { nombre: string; invitado: number }[] {
  return nube.d1.sqlite
    .prepare('SELECT nombre, invitado FROM jugadores WHERE grupo_id = ? ORDER BY nombre')
    .all(grupoId)
    .map((f) => ({ ...(f as { nombre: string; invitado: number }) }))
}

export function grupoEnLaNube(nube: Nube, grupoId: string): { id: string; nombre: string } | undefined {
  const fila = nube.d1.sqlite.prepare('SELECT id, nombre FROM grupos WHERE id = ?').get(grupoId)
  return fila ? { ...(fila as { id: string; nombre: string }) } : undefined
}

/** Partidos guardados en la nube para un grupo, leídos directo de D1 (US-03). */
export function partidosEnLaNube(
  nube: Nube,
  grupoId: string,
): { id: string; formato: number; duracion_min: number; cambio_arquero_min: number; terminado_en: number | null }[] {
  return nube.d1.sqlite
    .prepare(
      'SELECT id, formato, duracion_min, cambio_arquero_min, terminado_en FROM partidos WHERE grupo_id = ? ORDER BY empezado_en',
    )
    .all(grupoId)
    .map((f) => ({ ...(f as ReturnType<typeof partidosEnLaNube>[number]) }))
}

/** Jugadores de un partido con su equipo, leídos directo de D1 (US-03). */
export function partidoJugadoresEnLaNube(nube: Nube, partidoId: string): { jugador_id: string; equipo: string }[] {
  return nube.d1.sqlite
    .prepare('SELECT jugador_id, equipo FROM partido_jugadores WHERE partido_id = ? ORDER BY jugador_id')
    .all(partidoId)
    .map((f) => ({ ...(f as { jugador_id: string; equipo: string }) }))
}

/** Eventos de un partido guardados en la nube, leídos directo de D1 en orden de creación (US-04, 05, 09). */
export function eventosEnLaNube(
  nube: Nube,
  partidoId: string,
): { id: string; tipo: string; jugador_id: string | null; evento_ref: string | null; minuto_ms: number }[] {
  return nube.d1.sqlite
    .prepare(
      'SELECT id, tipo, jugador_id, evento_ref, minuto_ms FROM eventos WHERE partido_id = ? ORDER BY creado_en, id',
    )
    .all(partidoId)
    .map((f) => ({ ...(f as ReturnType<typeof eventosEnLaNube>[number]) }))
}

/**
 * Puntuaciones de un partido guardadas en la nube, leídas directo de D1. Desde US-12 (#19) la
 * tabla es `puntuaciones_anonimas` y no tiene quién puntuó. Ordenadas por a quién, estrellas e
 * id. Solo para tests: la API nunca devuelve esto.
 */
export function puntuacionesEnLaNube(
  nube: Nube,
  partidoId: string,
): { id: string; a_jugador_id: string; estrellas: number; actualizado_en: number }[] {
  return nube.d1.sqlite
    .prepare(
      `SELECT id, a_jugador_id, estrellas, actualizado_en FROM puntuaciones_anonimas
       WHERE partido_id = ? ORDER BY a_jugador_id, estrellas, id`,
    )
    .all(partidoId)
    .map((f) => ({ ...(f as ReturnType<typeof puntuacionesEnLaNube>[number]) }))
}

/** Manda un lote crudo a POST /api/grupos/:grupoId/sync (como si fuera otro celular). */
export function subirLote(nube: Nube, grupoId: string, lote: unknown): Promise<Response> {
  return nube.fetch(`https://x/api/grupos/${grupoId}/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(lote),
  })
}
