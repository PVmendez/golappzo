// US-12 (#19): textos y cuentas puras de las pantallas de cuenta y grupos públicos.
import { unDecimal } from './estadisticas'

export const TEXTO_ERROR_ENTRAR = 'No pudimos entrar. Probá de nuevo.'
export const TEXTO_NECESITA_CONEXION = 'Necesita conexión'
// US-13 (#21): nuevos significados de privado y público.
export const TEXTO_PRIVADO = 'Privado: aparece en la lista con candado. Se entra con el código o con el link.'
export const TEXTO_PUBLICO = 'Público: cualquiera lo encuentra en Buscar grupos y entra.'
export const TEXTO_ERROR_VISIBILIDAD = 'No se pudo cambiar. Probá de nuevo.'
export const TEXTO_SIN_VINCULOS =
  'Todavía no estás en ningún grupo. Entrá a tu grupo y la app te encuentra sola.'
// US-14 (#25): nombre de jugador global.
export const TEXTO_ERROR_NOMBRE_JUGADOR = 'No se pudo guardar. Probá de nuevo.'
export const LARGO_NOMBRE_JUGADOR = 24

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
  /** Ausentes con una respuesta guardada antes de que existieran: cuentan como 0. */
  victorias?: number
  empates?: number
  derrotas?: number
}

/** Suma de todos los grupos vinculados; las estrellas se ponderan por cantidad. */
export function totalPerfil(grupos: readonly NumerosJugador[]): NumerosJugador {
  return grupos.reduce<NumerosJugador>(
    (t, g) => ({
      pj: t.pj + g.pj,
      goles: t.goles + g.goles,
      asistencias: t.asistencias + g.asistencias,
      victorias: (t.victorias ?? 0) + (g.victorias ?? 0),
      empates: (t.empates ?? 0) + (g.empates ?? 0),
      derrotas: (t.derrotas ?? 0) + (g.derrotas ?? 0),
      estrellas: { cantidad: t.estrellas.cantidad + g.estrellas.cantidad, suma: t.estrellas.suma + g.estrellas.suma },
    }),
    { pj: 0, goles: 0, asistencias: 0, victorias: 0, empates: 0, derrotas: 0, estrellas: { cantidad: 0, suma: 0 } },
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

/** "Hola, Juan. Buscá tu grupo…": Inicio con sesión de Google y sin grupos en el celular (US-14). */
export function textoBienvenidaSinGrupos(nombre: string): string {
  return `Hola, ${nombreDePila(nombre)}. Buscá tu grupo y la app te encuentra sola.`
}

/** Nombre de jugador de la cuenta (US-14); si todavía no lo eligió, el nombre de pila de Google. */
export function nombreJugadorDe(usuario: { nombre: string; nombreJugador?: string | null }): string {
  return (usuario.nombreJugador ?? nombreDePila(usuario.nombre)).trim().slice(0, LARGO_NOMBRE_JUGADOR)
}

/** "Ya hay un Valentino en este grupo." (US-14, Sumarme con el nombre tomado). */
export function textoNombreTomado(nombre: string): string {
  return `Ya hay un ${nombre} en este grupo.`
}

