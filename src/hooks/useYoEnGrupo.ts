// US-14 (#25): quién sos en un grupo según la nube (POST /api/grupos/:id/yo, vía src/datos/).
// Se pregunta al abrir el grupo con sesión y señal, y otra vez al volver la señal. Sin señal o
// si falla queda null: las pantallas usan el último vínculo conocido (useVinculo).
import { useEffect, useState } from 'react'
import type { Id } from '../../shared/tipos'
import { useSesion } from '../datos/cuenta'
import { useEnLinea } from '../datos/hooks'
import { entrarComoYo } from '../datos/jugadorGlobal'

export type ResultadoYoEnGrupo = Awaited<ReturnType<typeof entrarComoYo>>

export function useYoEnGrupo(grupoId: Id) {
  const { usuario } = useSesion()
  const usuarioId = usuario?.id ?? null
  const enLinea = useEnLinea()
  const [resultado, setResultado] = useState<ResultadoYoEnGrupo | null>(null)

  useEffect(() => {
    setResultado(null)
    if (!usuarioId || !enLinea) return
    let vivo = true
    entrarComoYo(grupoId).then(
      (r) => vivo && setResultado(r),
      () => undefined,
    )
    return () => {
      vivo = false
    }
  }, [grupoId, usuarioId, enLinea])

  return { usuario, enLinea, resultado, setResultado }
}

/**
 * Al entrar con Google: pregunta quién sos en cada grupo del celular, uno por uno y sin esperar.
 * Si falla uno (o no hay señal) sigue con el resto.
 */
export function buscarmeEnGrupos(grupoIds: readonly Id[]): void {
  void (async () => {
    for (const id of grupoIds) await entrarComoYo(id).catch(() => undefined)
  })()
}
