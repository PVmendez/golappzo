// US-04 (#4), US-05 (#5) y US-09 (#9): reglas puras de la pantalla de Juego (textos, tiempos y
// a quién se ofrece en el panel de asistencia). El marcador en sí está en shared/marcador.ts.
import type { Equipo, Evento, Id } from '../../shared/tipos'

/** El panel de asistencia se cierra solo a los 5 s (gol sin asistencia). */
export const DURACION_PANEL_ASISTENCIA_MS = 5000
/** "Gol de Pedro anulado" dura 2 s. */
export const DURACION_AVISO_ANULADO_MS = 2000
/** El "+1" sobre el marcador. */
export const DURACION_MAS_UNO_MS = 1500
/** Cortina "GOL" a pantalla completa (estilo transmisión). */
export const DURACION_CORTINA_GOL_MS = 1200
/** Destello blanco del botón tocado. */
export const DURACION_DESTELLO_MS = 300
/** Dos toques al mismo jugador en menos de esto son un doble toque (un solo gol). */
export const DOBLE_TOQUE_MS = 400
/** Vibración al registrar un gol. */
export const VIBRACION_GOL_MS = 100

/** Con más de esta cantidad de jugadores, la columna de un equipo se parte en dos subcolumnas. */
export const MAX_JUGADORES_UNA_COLUMNA = 4

interface ConEquipo {
  id: Id
  equipo: Equipo
}

/** Compañeros de equipo del goleador (sin él), en el orden recibido. */
export function companerosDe<J extends ConEquipo>(jugadores: readonly J[], goleadorId: Id): J[] {
  const goleador = jugadores.find((j) => j.id === goleadorId)
  if (!goleador) return []
  return jugadores.filter((j) => j.equipo === goleador.equipo && j.id !== goleadorId)
}

/** Nombre accesible y visible del botón de un jugador: "Juan" o "Juan · 2". */
export function etiquetaJugador(nombre: string, goles: number): string {
  return goles > 0 ? `${nombre} · ${goles}` : nombre
}

/**
 * font-size del nombre en un botón "tercio inferior" (`container-type: inline-size`): el nombre
 * usa todo el ancho de contenido del botón (cqw ya descuenta la franja y los márgenes), las
 * pelotitas van debajo. ≈0,47 em por letra (Barlow Condensed 900 itálica en mayúsculas mide ~0,45, más la
 * inclinación) contando la palabra más larga (los nombres de dos palabras pueden ir en dos
 * líneas). El alto pone el tope: 6,5% de la pantalla y nunca más de 4,5 rem.
 */
export function tamanoNombreTercio(nombre: string): string {
  const palabra = Math.max(3, ...nombre.split(/\s+/).map((p) => [...p].length))
  const ancho = Math.floor(100 / (0.47 * palabra))
  return `clamp(1rem, min(${ancho}cqw, 6.5dvh), 4.5rem)`
}

/** Pelotitas que se dibujan por goles: hasta 3 una por gol; con más, una sola con "×N". */
export function pelotitas(goles: number): { cantidad: number; multiplicador: number | null } {
  if (goles <= 0) return { cantidad: 0, multiplicador: null }
  if (goles <= 3) return { cantidad: goles, multiplicador: null }
  return { cantidad: 1, multiplicador: goles }
}

/** "Deshacer gol de Pedro" o "Deshacer" (sin goles vivos o sin nombre). */
export function textoDeshacer(nombreUltimoGoleador: string | null): string {
  return nombreUltimoGoleador ? `Deshacer gol de ${nombreUltimoGoleador}` : 'Deshacer'
}

/** "Gol de Pedro anulado" (o "Gol anulado" si no se conoce el nombre). */
export function textoGolAnulado(nombre: string | null): string {
  return nombre ? `Gol de ${nombre} anulado` : 'Gol anulado'
}

/** "¿Quién asistió a Juan?" */
export function tituloAsistencia(nombreGoleador: string): string {
  return `¿Quién asistió a ${nombreGoleador}?`
}

/** Jugador del gol al que refiere un evento `deshacer` (o null). */
export function goleadorAnulado(eventos: readonly Evento[], deshacer: Evento | null): Id | null {
  if (!deshacer?.eventoRef) return null
  return eventos.find((e) => e.id === deshacer.eventoRef)?.jugadorId ?? null
}

/** Vibra (ms o patrón) si el celular lo soporta; nunca tira error. */
export function vibrar(ms: number | number[] = VIBRACION_GOL_MS): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(ms)
  } catch {
    // algunos navegadores lo bloquean sin interacción previa: no importa
  }
}
