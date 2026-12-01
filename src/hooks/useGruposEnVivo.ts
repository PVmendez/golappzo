// US-13: qué grupos de "Mis grupos" tienen un partido en curso en IndexedDB (para ponerlos
// primeros con "EN VIVO"). Los datos salen de src/datos/partidos.
import { useEffect, useState } from 'react'
import type { Id } from '../../shared/tipos'
import { partidoEnCurso } from '../datos/partidos'

/** grupoId → partidoId en curso. undefined mientras busca. */
export function useGruposEnVivo(grupoIds: readonly Id[]): Record<Id, Id> | undefined {
  const clave = grupoIds.join(',')
  const [resultado, setResultado] = useState<{ clave: string; enVivo: Record<Id, Id> } | null>(null)

  useEffect(() => {
    let vigente = true
    void (async () => {
      const enVivo: Record<Id, Id> = {}
      for (const grupoId of clave ? clave.split(',') : []) {
        try {
          const p = await partidoEnCurso(grupoId)
          if (p) enVivo[grupoId] = p.id
        } catch {
          // sin IndexedDB: se ve la lista sin "EN VIVO"
        }
      }
      if (vigente) setResultado({ clave, enVivo })
    })()
    return () => {
      vigente = false
    }
  }, [clave])

  return resultado?.clave === clave ? resultado.enVivo : undefined
}
