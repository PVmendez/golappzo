// Celular que marca cada partido (spec 0.2 y 0.6). Estado local: no se sincroniza.
// localStorage `golappzo:marcador:<partidoId>` = "1".
import type { Id } from '../../shared/tipos'

export function claveMarcador(partidoId: Id): string {
  return `golappzo:marcador:${partidoId}`
}

/** Deja este celular como el que marca el partido. Sin localStorage (modo privado) no hace nada. */
export function marcarEsteCelular(partidoId: Id): void {
  try {
    localStorage.setItem(claveMarcador(partidoId), '1')
  } catch {
    // sin localStorage: el celular no queda marcado, pero no se rompe nada
  }
}

/** true si este celular es el que marca el partido. */
export function esteCelularMarca(partidoId: Id): boolean {
  try {
    return localStorage.getItem(claveMarcador(partidoId)) === '1'
  } catch {
    return false
  }
}
