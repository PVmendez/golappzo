// US-08 (#8): textos puros de la pantalla Estadísticas (tabla, último partido e historial).
// Los números salen de calcularEstadisticas (shared/estadisticas.ts); acá solo se formatean.
import { diaCorto, textoResultado } from './resumen'

export const LEYENDA_TABLA =
  'PJ: partidos jugados · G: goles · A: asistencias · Prom.: goles por partido · ★: promedio de estrellas'

export const TEXTO_SIN_PARTIDOS = 'Todavía no hay partidos terminados.'

/** Un decimal con coma: 0.75 → "0,8", 1 → "1,0". */
export function unDecimal(n: number): string {
  const redondeado = Math.round(n * 10) / 10
  return redondeado.toFixed(1).replace('.', ',')
}

/** Columna ★: promedio con un decimal o "—" si nadie lo puntuó. */
export function textoEstrellas(promedio: number | null): string {
  return promedio === null ? '—' : unDecimal(promedio)
}

/** Línea del historial: "mar 1/12 · 7 – 5". */
export function textoHistorial(empezadoEn: number, a: number, b: number): string {
  return `${diaCorto(empezadoEn)} · ${textoResultado(a, b)}`
}

interface Goleador {
  nombre: string
  goles: number
}

/**
 * "Goles: Juan 3, Pedro 2" para la tarjeta "Último partido", en el orden recibido (la capa de
 * datos ya los da de más a menos goles). Ignora los que no hicieron; null si nadie hizo goles.
 */
export function textoGoleadores(goleadores: readonly Goleador[]): string | null {
  const lista = goleadores.filter((g) => g.goles > 0)
  if (lista.length === 0) return null
  return `Goles: ${lista.map((g) => `${g.nombre} ${g.goles}`).join(', ')}`
}

interface ConGoles {
  goles: number
  pj: number
}

/** Goleador del grupo para el bloque destacado: el primero de la tabla si hizo al menos un gol. */
export function liderGoleador<F extends ConGoles>(filas: readonly F[]): F | null {
  const primero = filas[0]
  return primero && primero.goles > 0 ? primero : null
}

/** "Goleador del grupo · 1 partido" / "· 4 partidos". */
export function textoLider(pj: number): string {
  return `Goleador del grupo · ${pj} ${pj === 1 ? 'partido' : 'partidos'}`
}

/** Largo (0–100 %) de la barra de goles de una fila, proporcional al máximo de la tabla. */
export function largoBarra(goles: number, maximo: number): number {
  if (!(maximo > 0) || goles <= 0) return 0
  return Math.min(100, (goles / maximo) * 100)
}

// ---- Ganados y perdidos (V / E / D y % de victorias) ----

export const LEYENDA_RESULTADOS = 'V: ganados · E: empatados · D: perdidos · %: partidos ganados sobre jugados'

interface ConResultados {
  jugadorId?: string
  nombre: string
  pj: number
  victorias: number
  empates: number
  derrotas: number
  porcentajeVictorias: number
}

/** % de victorias redondeado, sin el signo: 66,67 → "67". */
export function textoPorcentaje(porcentaje: number): string {
  return String(Math.round(porcentaje))
}

/**
 * Orden de "Ganados y perdidos": más victorias primero; empate → mejor % → menos derrotas →
 * nombre → id. Ganar más partidos pesa más que un 100 % en un solo partido.
 */
export function ordenarPorResultados<F extends ConResultados>(filas: readonly F[]): F[] {
  return [...filas].sort(
    (a, b) =>
      b.victorias - a.victorias ||
      b.porcentajeVictorias - a.porcentajeVictorias ||
      a.derrotas - b.derrotas ||
      a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) ||
      ((a.jugadorId ?? '') < (b.jugadorId ?? '') ? -1 : (a.jugadorId ?? '') > (b.jugadorId ?? '') ? 1 : 0),
  )
}

/** "Más ganador" del bloque destacado: el primero de la tabla si ganó al menos un partido. */
export function masGanador<F extends ConResultados>(ordenadas: readonly F[]): F | null {
  const primero = ordenadas[0]
  return primero && primero.victorias > 0 ? primero : null
}

/** "5 ganados de 7" / "1 ganado de 1". */
export function textoGanadosDe(victorias: number, pj: number): string {
  return `${victorias} ${victorias === 1 ? 'ganado' : 'ganados'} de ${pj}`
}

/** Anchos (0–100 %) de los tramos verde / gris / rojo de la barra de una fila. */
export function tramosResultados({
  victorias,
  empates,
  derrotas,
}: Pick<ConResultados, 'victorias' | 'empates' | 'derrotas'>): { v: number; e: number; d: number } {
  const total = victorias + empates + derrotas
  if (total <= 0) return { v: 0, e: 0, d: 0 }
  return { v: (victorias / total) * 100, e: (empates / total) * 100, d: (derrotas / total) * 100 }
}
