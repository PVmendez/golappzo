// Sincronización automática de un grupo (spec 0.4): al abrir, al volver `online`, después
// de cada escritura (cuando cambia la cola) y cada `intervaloMs`.
import { liveQuery } from 'dexie'
import type { Id } from '../../shared/tipos'
import { db } from './db'
import { sincronizar, type OpcionesRed } from './sync'

export interface OpcionesSincronizacion extends OpcionesRed {
  /** Cada cuánto reintentar. Por defecto 30 s; la pantalla de Juego usa 10 s. */
  intervaloMs?: number
}

export const INTERVALO_SYNC_MS = 30_000
export const INTERVALO_SYNC_JUEGO_MS = 10_000

/**
 * Arranca la sincronización automática del grupo y devuelve la función para pararla.
 * Se puede llamar varias veces para el mismo grupo (p. ej. StrictMode o dos pantallas):
 * los pedidos se encadenan y nunca viajan dos POST a la vez.
 */
export function iniciarSincronizacion(grupoId: Id, opciones: OpcionesSincronizacion = {}): () => void {
  let activa = true
  let corriendo = false
  let otraVez = false

  const pedir = async () => {
    if (!activa) return
    if (corriendo) {
      otraVez = true
      return
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    corriendo = true
    try {
      do {
        otraVez = false
        await sincronizar(grupoId, { fetch: opciones.fetch })
      } while (otraVez && activa)
    } finally {
      corriendo = false
    }
  }

  const alVolverLaRed = () => void pedir()
  window.addEventListener('online', alVolverLaRed)
  const intervalo = setInterval(() => void pedir(), opciones.intervaloMs ?? INTERVALO_SYNC_MS)
  // Emite al suscribirse (= "al abrir") y cada vez que cambia la cola del grupo.
  const suscripcion = liveQuery(() => db.pendientes.where('grupoId').equals(grupoId).count()).subscribe({
    next: (n) => {
      if (n > 0) void pedir()
    },
    error: () => undefined,
  })

  return () => {
    activa = false
    window.removeEventListener('online', alVolverLaRed)
    clearInterval(intervalo)
    suscripcion.unsubscribe()
  }
}
