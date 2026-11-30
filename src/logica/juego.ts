// US-04 (#4), US-05 (#5) y US-09 (#9): reglas puras de la pantalla de Juego (textos, tiempos y
// a quién se ofrece en el panel de asistencia). El marcador en sí está en shared/marcador.ts.
import type { Equipo, Evento, Id } from '../../shared/tipos'

/** El panel de asistencia se cierra solo a los 5 s (gol sin asistencia). */
export const DURACION_PANEL_ASISTENCIA_MS = 5000
/** "Gol de Pedro anulado" dura 2 s. */
export const DURACION_AVISO_ANULADO_MS = 2000
/** El "+1" sobre el marcador. */
export const DURACION_MAS_UNO_MS = 1500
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
 * font-size CSS del nombre en un botón con `container-type: inline-size`: entra a lo ancho
 * sin cortar la palabra (≈0,62 em por letra en negrita), entre 1 rem y 3 rem.
 */
export function tamanoNombre(nombre: string): string {
  const letras = Math.max(4, [...nombre].length)
  return `clamp(1rem, ${Math.floor(140 / letras)}cqw, 3rem)`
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
