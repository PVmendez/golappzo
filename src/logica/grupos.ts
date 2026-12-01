// US-13 (#21): textos y reglas puras del Inicio, "Buscar grupos" y el código de los privados.
import { diaCorto } from './resumen'

export const LARGO_CODIGO = 6

export const TEXTO_BAJADA = 'Fútbol 5 y 7 · Cada uno toca su nombre cuando hace un gol'
export const TEXTO_MIS_GRUPOS_VACIO = 'Todavía no tenés grupos en este celular. Buscá el tuyo o creá uno.'
export const TEXTO_SIN_GRUPOS = 'Todavía no hay grupos.'
export const TEXTO_BUSQUEDA_VACIA = 'No hay grupos con ese nombre.'
export const TEXTO_LISTA_SIN_RED = 'Necesitás conexión para buscar grupos.'
export const TEXTO_PEDI_CODIGO = 'Pedíselo a alguien del grupo. Lo ve en Ajustes del grupo.'
export const TEXTO_CODIGO_INCORRECTO = 'Código incorrecto'
export const TEXTO_ERROR_ENTRAR_GRUPO = 'No se pudo entrar. Probá de nuevo.'
export const TEXTO_CODIGO_COPIADO = 'Código copiado'
export const TEXTO_ERROR_CAMBIAR_CODIGO = 'No se pudo cambiar. Probá de nuevo.'

/** Lo que se escribe en el campo del código: mayúsculas, sin espacios, hasta 6 caracteres. */
export function normalizarCodigo(texto: string): string {
  return texto.toUpperCase().replace(/\s+/g, '').slice(0, LARGO_CODIGO)
}

/** Minutos que faltan para poder reintentar, redondeado para arriba (mínimo 1). */
export function minutosParaReintentar(reintentarEn: number, ahora: number): number {
  return Math.max(1, Math.ceil((reintentarEn - ahora) / 60_000))
}

export function textoDemasiadosIntentos(minutos: number): string {
  return `Demasiados intentos. Probá de nuevo en ${minutos} min`
}

/** "Código de Los de la oficina en GolAPPzo: K7P2QX" */
export function textoCompartirCodigo(nombreGrupo: string, codigo: string): string {
  return `Código de ${nombreGrupo} en GolAPPzo: ${codigo}`
}

/** "Último uso mar 1/12" */
export function textoUltimoUso(ms: number): string {
  return `Último uso ${diaCorto(ms)}`
}

/** Fecha corta del último partido de la lista o "—" si nunca jugaron. */
export function textoUltimoPartido(ms: number | null | undefined): string {
  return ms ? diaCorto(ms) : '—'
}

/** Mis grupos: primero los que tienen partido en curso (manteniendo el orden por último uso). */
export function ordenarConEnVivo<G extends { id: string }>(grupos: readonly G[], enVivo: Readonly<Record<string, unknown>>): G[] {
  return [...grupos.filter((g) => g.id in enVivo), ...grupos.filter((g) => !(g.id in enVivo))]
}
