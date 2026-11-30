// Spec 0.5: al abrir la app con un partido en curso que marca este celular, se va directo al
// Juego. Los datos salen de src/datos/ (partido en curso del grupo y celular que marca).
import { useEffect, useState } from 'react'
import type { Id } from '../../shared/tipos'
import { esteCelularMarca } from '../datos/marcador'
import { partidoEnCurso } from '../datos/partidos'

/** Ruta del Juego a retomar o null. undefined mientras busca. */
export type Retomar = string | null | undefined

/** Busca, entre los grupos dados, un partido en curso que marque este celular. */
export function useRetomarPartido(grupoIds: readonly Id[], activo: boolean): Retomar {
  const clave = grupoIds.join(',')
  const [resultado, setResultado] = useState<{ clave: string; ruta: string | null } | null>(null)

  useEffect(() => {
    if (!activo) return
    let vigente = true
    void (async () => {
      let ruta: string | null = null
      for (const grupoId of clave ? clave.split(',') : []) {
        try {
          const p = await partidoEnCurso(grupoId)
          if (p && esteCelularMarca(p.id)) {
            ruta = `/g/${grupoId}/partido/${p.id}`
            break
          }
        } catch {
          // sin IndexedDB: no se retoma, se ve la pantalla normal
        }
      }
      if (vigente) setResultado({ clave, ruta })
    })()
    return () => {
      vigente = false
    }
  }, [clave, activo])

  if (!activo) return null
  return resultado?.clave === clave ? resultado.ruta : undefined
}
