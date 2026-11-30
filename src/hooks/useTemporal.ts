import { useCallback, useEffect, useRef, useState } from 'react'

/**
 * Un valor que se muestra un rato y se va solo (aviso, "+1", destello, panel con cuenta
 * regresiva). `mostrar(v)` reinicia el plazo; `ocultar()` lo saca antes. Cada `mostrar`
 * cambia `vez`, útil como `key` para reiniciar animaciones CSS.
 */
export function useTemporal<T>(duracionMs: number) {
  const [estado, setEstado] = useState<{ valor: T; vez: number } | null>(null)
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined)
  const vez = useRef(0)

  const ocultar = useCallback(() => {
    clearTimeout(temporizador.current)
    setEstado(null)
  }, [])

  const mostrar = useCallback(
    (valor: T) => {
      clearTimeout(temporizador.current)
      vez.current += 1
      setEstado({ valor, vez: vez.current })
      temporizador.current = setTimeout(() => setEstado(null), duracionMs)
    },
    [duracionMs],
  )

  useEffect(() => () => clearTimeout(temporizador.current), [])

  return { valor: estado?.valor ?? null, vez: estado?.vez ?? 0, mostrar, ocultar }
}
