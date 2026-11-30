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

    const pedir = async () => {
      if (document.visibilityState !== 'visible' || (candado && !candado.released)) return
      try {
        const nuevo = await wakeLock.request('screen')
        if (!vigente) {
          void nuevo.release()
          return
        }
        candado = nuevo
        setEstado('activo')
      } catch {
        if (vigente) setEstado('no-disponible')
      }
    }

    const alCambiarVisibilidad = () => void pedir()
    document.addEventListener('visibilitychange', alCambiarVisibilidad)
    void pedir()

    return () => {
      vigente = false
      document.removeEventListener('visibilitychange', alCambiarVisibilidad)
      void candado?.release().catch(() => undefined)
    }
  }, [activo])

  return estado
}
