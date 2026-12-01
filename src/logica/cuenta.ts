// US-12 (#19): textos y cuentas puras de las pantallas de cuenta y grupos públicos.
import { unDecimal } from './estadisticas'

export const TEXTO_ERROR_ENTRAR = 'No pudimos entrar. Probá de nuevo.'
export const TEXTO_NECESITA_CONEXION = 'Necesita conexión'
export const TEXTO_PRIVADO = 'Solo entra quien tiene el link.'
export const TEXTO_PUBLICO = 'Aparece en Grupos públicos. Cualquiera ve la tabla, pero no el link.'
export const TEXTO_ERROR_VISIBILIDAD = 'No se pudo cambiar. Probá de nuevo.'
export const TEXTO_SIN_VINCULOS =
  'Todavía no vinculaste tu jugador en ningún grupo. Entrá a un grupo y tocá Vincular mi jugador.'
export const TEXTO_SIN_PUBLICOS = 'Todavía no hay grupos públicos.'
export const TEXTO_BUSQUEDA_VACIA = 'No hay grupos públicos con ese nombre.'
export const TEXTO_PUBLICOS_SIN_RED = 'Necesitás conexión para ver los grupos públicos.'
export const TEXTO_NO_PUBLICO = 'Este grupo no es público.'
export const TEXTO_SUMARTE = 'Para sumarte, pedile el link a alguien del grupo.'

/** "Juan Pérez" → "Juan" (lo que se ve al lado del avatar). */
export function nombreDePila(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] ?? ''
}

/** Inicial en mayúscula para el avatar sin foto. */
export function inicial(nombre: string): string {
  return (nombre.trim()[0] ?? '?').toLocaleUpperCase('es')
}

/** "1 partido" / "23 partidos". */
export function textoPartidos(n: number): string {
  return `${n} ${n === 1 ? 'partido' : 'partidos'}`
}

/** "Juan ya está vinculado a otra cuenta". */
export function textoJugadorTomado(nombre: string): string {
  return `${nombre} ya está vinculado a otra cuenta`
}

export interface EstrellasRecibidas {
  cantidad: number
  suma: number
}

export interface NumerosJugador {
  pj: number
  goles: number
  asistencias: number
  estrellas: EstrellasRecibidas
}

/** Suma de todos los grupos vinculados; las estrellas se ponderan por cantidad. */
export function totalPerfil(grupos: readonly NumerosJugador[]): NumerosJugador {
  return grupos.reduce<NumerosJugador>(
    (t, g) => ({
      pj: t.pj + g.pj,
      goles: t.goles + g.goles,
      asistencias: t.asistencias + g.asistencias,
      estrellas: { cantidad: t.estrellas.cantidad + g.estrellas.cantidad, suma: t.estrellas.suma + g.estrellas.suma },
    }),
    { pj: 0, goles: 0, asistencias: 0, estrellas: { cantidad: 0, suma: 0 } },
  )
}

/** Columna ★ del perfil: "4,0" o "—" si nadie lo puntuó. */
export function textoPromedioEstrellas({ cantidad, suma }: EstrellasRecibidas): string {
  return cantidad > 0 ? unDecimal(suma / cantidad) : '—'
}

/** Grupos del perfil: primero los usados en este celular (más reciente primero), después alfabético. */
export function ordenarPorUso<G extends { grupoId: string; nombre: string }>(
  grupos: readonly G[],
  ultimoUso: ReadonlyMap<string, number>,
): G[] {
  return [...grupos].sort((a, b) => {
    const ua = ultimoUso.get(a.grupoId)
    const ub = ultimoUso.get(b.grupoId)
    if (ua !== undefined || ub !== undefined) {
      if (ua === undefined) return 1
      if (ub === undefined) return -1
      if (ua !== ub) return ub - ua
    }
    return a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })
  })
}
