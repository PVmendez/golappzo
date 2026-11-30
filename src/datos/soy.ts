// "¿Quién sos?" en este celular (US-11, spec 0.2). Estado local: no se sincroniza.
// localStorage `golappzo:soy:<grupoId>` = jugadorId. Si localStorage falla al escribir, se
// recuerda en memoria mientras la app está abierta.
import { useSyncExternalStore } from 'react'
import type { Id } from '../../shared/tipos'

const PREFIJO = 'golappzo:soy:'

export function claveSoy(grupoId: Id): string {
  return `${PREFIJO}${grupoId}`
}

const enMemoria = new Map<Id, Id>()
const oyentes = new Set<() => void>()

function avisar(): void {
  for (const oyente of oyentes) oyente()
}

/** Quién es el dueño de este celular en el grupo, o null si todavía no eligió. */
export function soyEn(grupoId: Id): Id | null {
  const recordado = enMemoria.get(grupoId)
  if (recordado) return recordado
  try {
    return localStorage.getItem(claveSoy(grupoId)) || null
  } catch {
    return null
  }
}

/** Recuerda que este celular es de `jugadorId` en el grupo ("Cambiar" lo reemplaza). Nunca tira. */
export function elegirSoy(grupoId: Id, jugadorId: Id): void {
  try {
    localStorage.setItem(claveSoy(grupoId), jugadorId)
    enMemoria.delete(grupoId)
  } catch {
    enMemoria.set(grupoId, jugadorId)
  }
  avisar()
}

function suscribir(oyente: () => void): () => void {
  oyentes.add(oyente)
  const alCambiarStorage = (e: StorageEvent) => {
    if (e.key === null || e.key.startsWith(PREFIJO)) oyente()
  }
  window.addEventListener('storage', alCambiarStorage)
  return () => {
    oyentes.delete(oyente)
    window.removeEventListener('storage', alCambiarStorage)
  }
}

/** Reactivo: jugadorId de este celular en el grupo, o null (también sin grupo). */
export function useSoy(grupoId: Id | undefined): Id | null {
  const leer = () => (grupoId ? soyEn(grupoId) : null)
  return useSyncExternalStore(suscribir, leer, leer)
}
