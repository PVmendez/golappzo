// US-06 (#6) y US-10 (#10): alertas ya avisadas por partido, guardadas en el celular para que
// salir del Juego y volver, recargar o reabrir la app no repita los pitidos. Estado local (no
// se sincroniza): localStorage `golappzo:alertas:<partidoId>` = {"cambio": ms|null, "tiempo": bool}.
// Si localStorage falla (modo privado, cuota llena) se recuerda en memoria mientras la app vive.
import type { Id } from '../../shared/tipos'
import { SIN_ALERTAS, type AlertasAvisadas } from './alertas'

export function claveAlertas(partidoId: Id): string {
  return `golappzo:alertas:${partidoId}`
}

const enMemoria = new Map<Id, AlertasAvisadas>()

function valida(dato: unknown): dato is AlertasAvisadas {
  if (typeof dato !== 'object' || dato === null) return false
  const { cambio, tiempo } = dato as Record<string, unknown>
  return (cambio === null || typeof cambio === 'number') && typeof tiempo === 'boolean'
}

/** Lo ya avisado de un partido (nada si es la primera vez). Nunca tira. */
export function leerAlertasAvisadas(partidoId: Id): AlertasAvisadas {
  try {
    const crudo = localStorage.getItem(claveAlertas(partidoId))
    if (crudo) {
      const dato: unknown = JSON.parse(crudo)
      if (valida(dato)) return { cambio: dato.cambio, tiempo: dato.tiempo }
    }
  } catch {
    // sin localStorage o dato roto: se usa lo de memoria
  }
  return enMemoria.get(partidoId) ?? SIN_ALERTAS
}

/** Guarda lo avisado (en memoria siempre y en localStorage si se puede). Nunca tira. */
export function guardarAlertasAvisadas(partidoId: Id, alertas: AlertasAvisadas): void {
  enMemoria.set(partidoId, alertas)
  try {
    localStorage.setItem(claveAlertas(partidoId), JSON.stringify(alertas))
  } catch {
    // queda en memoria
  }
}
