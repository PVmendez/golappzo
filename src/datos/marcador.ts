// Celular que marca cada partido (spec 0.2 y 0.6). Estado local: no se sincroniza.
// localStorage `golappzo:marcador:<partidoId>` = "1". Si localStorage falla al escribir
// (modo privado, cuota llena), se recuerda en memoria mientras la app está abierta, para que
// el celular que empezó el partido pueda marcar igual.
import { useSyncExternalStore } from 'react'
import type { Id } from '../../shared/tipos'

export function claveMarcador(partidoId: Id): string {
  return `golappzo:marcador:${partidoId}`
}

/** Respaldo: partidos marcados por este celular cuyo localStorage no se pudo escribir. */
const enMemoria = new Set<Id>()
const oyentes = new Set<() => void>()

function avisar(): void {
  for (const oyente of oyentes) oyente()
}

/** Deja este celular como el que marca el partido. Nunca tira. */
export function marcarEsteCelular(partidoId: Id): void {
  try {
    localStorage.setItem(claveMarcador(partidoId), '1')
  } catch {
    enMemoria.add(partidoId)
  }
  avisar()
}

/** Este celular deja de marcar el partido (al terminarlo, US-07). Nunca tira. */
export function dejarDeMarcar(partidoId: Id): void {
  enMemoria.delete(partidoId)
  try {
    localStorage.removeItem(claveMarcador(partidoId))
  } catch {
    // Sin localStorage no hay nada que borrar.
  }
  avisar()
}

/**
 * "Tomar el marcador" (spec 0.6): este celular pasa a marcar el partido. No se avisa al otro
 * celular (no hay tiempo real); si los dos siguen marcando, se suman los eventos de ambos
 * sin conflicto porque cada evento tiene id propio. La confirmación la pide la UI.
 */
export function tomarMarcador(partidoId: Id): void {
  marcarEsteCelular(partidoId)
}

/** true si este celular es el que marca el partido. */
export function esteCelularMarca(partidoId: Id): boolean {
  if (enMemoria.has(partidoId)) return true
  try {
    return localStorage.getItem(claveMarcador(partidoId)) === '1'
  } catch {
    return false
  }
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente)
  // Otra pestaña de la misma app que toma el marcador.
  const alCambiarStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith('golappzo:marcador:')) oyente()
  }
  window.addEventListener('storage', alCambiarStorage)
  return () => {
    oyentes.delete(oyente)
    window.removeEventListener('storage', alCambiarStorage)
  }
}

/** Reactivo: true si este celular marca `partidoId` (false sin id). Cambia al marcar o tomar. */
export function useEsteCelularMarca(partidoId: Id | undefined): boolean {
  const leer = () => (partidoId ? esteCelularMarca(partidoId) : false)
  return useSyncExternalStore(suscribir, leer, leer)
}
