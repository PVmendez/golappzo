import { useEstadoConexion } from '../datos/hooks'

/** "Sin señal · N sin subir" / "Subiendo…" / nada (spec 0.4). */
export function IndicadorConexion({ grupoId }: { grupoId: string }) {
  const { enLinea, texto } = useEstadoConexion(grupoId)
  if (!texto) return null
  return (
    <p
      role="status"
      className={`shrink-0 rounded-full px-3 py-1 text-sm font-bold ${
        enLinea ? 'bg-tiza/15 text-tiza' : 'bg-equipo-b text-cancha'
      }`}
    >
      {texto}
    </p>
  )
}
