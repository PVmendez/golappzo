import { useEstadoConexion } from '../datos/hooks'

interface Props {
  grupoId: string
  /** En el Juego comparte fila con "Terminar partido": se achica y corta con "…" en vez de empujar. */
  compacto?: boolean
}

/** "Sin señal · N sin subir" / "Subiendo…" / nada (spec 0.4). */
export function IndicadorConexion({ grupoId, compacto = false }: Props) {
  const { enLinea, texto } = useEstadoConexion(grupoId)
  if (!texto) return null
  return (
    <p
      role="status"
      title={compacto ? texto : undefined}
      className={`${compacto ? 'min-w-0 truncate' : 'shrink-0'} corte px-3 py-1 text-sm font-bold [--corte:0.4rem] ${
        enLinea ? 'bg-tiza/15 text-tiza' : 'bg-equipo-b text-noche'
      }`}
    >
      {texto}
    </p>
  )
}
