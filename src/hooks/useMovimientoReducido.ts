import { useEffect, useState } from 'react'

const CONSULTA = '(prefers-reduced-motion: reduce)'

/**
 * true si el celular pide menos movimiento. Si no se puede saber (sin matchMedia), se asume
 * que sí: las animaciones grandes son decorativas y no hacen falta para entender nada.
 */
export function useMovimientoReducido(): boolean {
  const [reducido, setReducido] = useState(() =>
    typeof window === 'undefined' || typeof window.matchMedia !== 'function' ? true : window.matchMedia(CONSULTA).matches,
  )
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(CONSULTA)
    const cambio = () => setReducido(mq.matches)
    cambio()
    mq.addEventListener?.('change', cambio)
    return () => mq.removeEventListener?.('change', cambio)
  }, [])
  return reducido
}
