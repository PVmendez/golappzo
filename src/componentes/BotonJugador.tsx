import type { Equipo } from '../../shared/tipos'

interface Props {
  nombre: string
  equipo: Equipo
  /** Goles del jugador en el partido (US-04); con 0 no se muestra el contador. */
  goles?: number
  /** Toque del jugador (US-04 registra el gol acá). Sin handler, el botón no hace nada. */
  onTocar?: () => void
  /** Modo solo mirar: se ve pero no responde. */
  deshabilitado?: boolean
}

const fondo: Record<Equipo, string> = {
  A: 'bg-equipo-a',
  B: 'bg-equipo-b',
}

/**
 * Botón grande de un jugador en el Juego (spec US-04): fondo del color del equipo, texto
 * oscuro, alto de al menos 1/7 de la pantalla. El nombre accesible empieza con el nombre.
 */
export function BotonJugador({ nombre, equipo, goles = 0, onTocar, deshabilitado = false }: Props) {
  return (
    <button
      type="button"
      onClick={onTocar}
      disabled={deshabilitado}
      className={`flex min-h-[calc(100dvh/7)] w-full touch-manipulation items-center justify-center rounded-2xl px-2 text-cancha select-none active:brightness-75 disabled:cursor-default ${fondo[equipo]}`}
    >
      <span className="min-w-0 text-[clamp(1.5rem,7vw,3rem)] leading-tight font-black break-words">
        {nombre}
        {goles > 0 && <span className="tabular-nums">{` · ${goles}`}</span>}
      </span>
    </button>
  )
}
