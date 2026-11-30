import { useEffect, useState } from 'react'

/** Hora actual (ms) que se refresca cada `intervaloMs`; para cronómetros y "Faltan MM:SS". */
export function useAhora(intervaloMs = 1000): number {
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), intervaloMs)
    return () => clearInterval(id)
  }, [intervaloMs])
  return ahora
}
