import { Link } from 'react-router'
import { IndicadorConexion } from './IndicadorConexion'

interface Props {
  grupoId: string
  /** Nombre del grupo; en el hub no se muestra porque ya es el título. */
  nombreGrupo?: string
  /** Muestra "‹ Volver" al hub (todas las pantallas menos el hub). */
  volver?: boolean
  /** Si viene, "‹ Volver" es un botón que llama a esto en lugar del link al hub (p. ej. un paso interno). */
  onVolver?: () => void
}

const claseVolver =
  'corte titular flex min-h-12 shrink-0 items-center px-4 text-[1.35rem] font-extrabold [--corte:0.4rem] active:bg-tiza/15'

/** Barra de arriba común (spec 0.1 y 0.4): "‹ Volver", nombre del grupo e indicador de conexión. */
export function BarraSuperior({ grupoId, nombreGrupo, volver = false, onVolver }: Props) {
  return (
    <header className="flex min-h-14 items-center gap-3 border-b border-tiza/10 bg-noche/40 px-3 py-2 backdrop-blur-sm">
      {onVolver ? (
        <button type="button" onClick={onVolver} className={claseVolver}>
          ‹ Volver
        </button>
      ) : volver && (
        <Link
          to={`/g/${grupoId}`}
          className={claseVolver}
        >
          ‹ Volver
        </Link>
      )}
      {nombreGrupo !== undefined && (
        <p className="min-w-0 flex-1 truncate text-base font-semibold text-niebla">{nombreGrupo}</p>
      )}
      <div className="ml-auto">
        <IndicadorConexion grupoId={grupoId} />
      </div>
    </header>
  )
}
