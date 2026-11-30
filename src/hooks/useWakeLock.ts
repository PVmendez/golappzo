import { useEffect, useState } from 'react'

export type EstadoWakeLock = 'pidiendo' | 'activo' | 'no-disponible'

/**
 * Mantiene la pantalla encendida mientras `activo` (Wake Lock API, spec US-06). Lo vuelve a
 * pedir cada vez que la pestaña vuelve a estar visible (el navegador lo suelta al ocultarse)
 * y lo suelta al desmontar. Si el navegador no lo soporta o lo rechaza: 'no-disponible'.
 */
export function useWakeLock(activo = true): EstadoWakeLock {
  const [estado, setEstado] = useState<EstadoWakeLock>('pidiendo')

  useEffect(() => {
    if (!activo) return
    const wakeLock = typeof navigator !== 'undefined' ? navigator.wakeLock : undefined
    if (!wakeLock) {
      setEstado('no-disponible')
      return
    }
    let vigente = true
    let candado: WakeLockSentinel | null = null
    /** Bandera: hay un request en vuelo (visibilitychange puede saltar antes de que resuelva). */
    let pidiendo = false

    const alSoltarse = () => {
      // El navegador lo soltó (pestaña oculta, batería baja…): se vuelve a pedir al estar visible.
      candado = null
      if (vigente) setEstado('pidiendo')
    }

    const pedir = async () => {
      if (pidiendo || document.visibilityState !== 'visible' || (candado && !candado.released)) return
      pidiendo = true
      try {
        const nuevo = await wakeLock.request('screen')
        if (!vigente) {
          void nuevo.release().catch(() => undefined)
          return
        }
        candado = nuevo
        nuevo.addEventListener('release', alSoltarse, { once: true })
        setEstado('activo')
      } catch {
        if (vigente) setEstado('no-disponible')
      } finally {
        pidiendo = false
      }
    }

    const alCambiarVisibilidad = () => void pedir()
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    void pedir()

    return () => {
      vigente = false
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      candado?.removeEventListener('release', alSoltarse)
      void candado?.release().catch(() => undefined)
    }
  }, [activo])

  return estado
}
