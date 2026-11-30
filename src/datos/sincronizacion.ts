// Sincronización automática (spec 0.4): al abrir, al volver `online`, después de cada
// escritura (cuando cambia la cola) y cada `intervaloMs`.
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
 * Engancha `tarea` a los disparadores (online, intervalo y cambios de `observar`) sin
 * correrla dos veces a la vez: si se pide mientras corre, se repite una vez al terminar.
 */
function automatizar(
  tarea: () => Promise<unknown>,
  observar: () => Promise<number>,
  intervaloMs: number,
): () => void {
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
        await tarea()
      } while (otraVez && activa)
    } finally {
      corriendo = false
    }
  }

  const alVolverLaRed = () => void pedir()
  window.addEventListener('online', alVolverLaRed)
  const intervalo = setInterval(() => void pedir(), intervaloMs)
  // Emite al suscribirse (= "al abrir") y cada vez que cambia lo observado.
  const suscripcion = liveQuery(observar).subscribe({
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

/**
 * Sincronización automática de un grupo; devuelve la función para pararla. Se puede llamar
 * varias veces (StrictMode, dos pantallas, junto con la global): `sincronizar` encadena los
 * pedidos del mismo grupo y nunca viajan dos POST a la vez.
 */
export function iniciarSincronizacion(grupoId: Id, opciones: OpcionesSincronizacion = {}): () => void {
  return automatizar(
    () => sincronizar(grupoId, { fetch: opciones.fetch }),
    () => db.pendientes.where('grupoId').equals(grupoId).count(),
    opciones.intervaloMs ?? INTERVALO_SYNC_MS,
  )
}

/** Ids de los grupos que tienen algo sin subir en este celular. */
export async function gruposConPendientes(): Promise<Id[]> {
  return (await db.pendientes.orderBy('grupoId').uniqueKeys()) as Id[]
}

/** Sube los pendientes de todos los grupos del celular, uno por uno. */
export async function sincronizarTodo(opciones: OpcionesRed = {}): Promise<void> {
  for (const grupoId of await gruposConPendientes()) {
    const r = await sincronizar(grupoId, opciones)
    if (!r.ok && r.motivo === 'sin-red') return
  }
}

/**
 * Sincronización automática de todos los grupos con pendientes (no solo el abierto): al
 * arrancar, al volver `online`, cuando cambia la cola y cada `intervaloMs`. Montarla una
 * sola vez en la raíz de la app (ver useSincronizacionGlobal). Devuelve la función para pararla.
 */
export function iniciarSincronizacionGlobal(opciones: OpcionesSincronizacion = {}): () => void {
  return automatizar(
    () => sincronizarTodo({ fetch: opciones.fetch }),
    () => db.pendientes.count(),
    opciones.intervaloMs ?? INTERVALO_SYNC_MS,
  )
}
