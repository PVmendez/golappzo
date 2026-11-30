import type { Equipo } from '../../shared/tipos'
import { etiquetaJugador, tamanoNombre } from '../logica/juego'

interface Props {
  nombre: string
  equipo: Equipo
  /** Goles (US-04) o asistencias del jugador en el partido; con 0 no se muestra el contador. */
  goles?: number
  /** Toque del jugador (US-04 registra el gol acá). Sin handler, el botón no hace nada. */
  onTocar?: () => void
  /** Modo solo mirar: se ve pero no responde. */
  deshabilitado?: boolean
  /** Destello blanco de ~300 ms al registrar el gol. */
  destellando?: boolean
}

const fondo: Record<Equipo, string> = {
  A: 'bg-equipo-a',
  B: 'bg-equipo-b',
}

/**
 * Botón grande de un jugador en el Juego (spec US-04): fondo del color del equipo, texto
 * oscuro, alto de al menos 1/7 de la pantalla. Nombre accesible "Juan" o "Juan · 2".
 */
export function BotonJugador({ nombre, equipo, goles = 0, onTocar, deshabilitado = false, destellando = false }: Props) {
  return (
    <button
      type="button"
      onClick={onTocar}
      disabled={deshabilitado}
      aria-label={etiquetaJugador(nombre, goles)}
      className={`flex min-h-[calc(100dvh/7)] w-full min-w-0 touch-manipulation flex-col items-center justify-center rounded-2xl px-1 leading-none font-black text-cancha transition-colors duration-150 [container-type:inline-size] select-none active:brightness-75 disabled:cursor-default ${
        destellando ? 'bg-white' : fondo[equipo]
      }`}
    >
      {/* Letra lo más grande posible sin cortar el nombre a mitad de palabra. */}
      <span aria-hidden="true" className="max-w-full" style={{ fontSize: tamanoNombre(nombre) }}>
        {nombre}
      </span>
      {goles > 0 && (
        <span aria-hidden="true" className="tabular-nums" style={{ fontSize: 'min(2.5rem, 24cqw)' }}>
          · {goles}
        </span>
      )}
    </button>
  )
}
