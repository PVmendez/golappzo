import type { Equipo } from '../../shared/tipos'
import { etiquetaJugador, pelotitas, tamanoNombreTercio } from '../logica/juego'
import { Pelota } from './Pelota'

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
  /** Clases extra de ubicación en la grilla (p. ej. `col-span-2` para el último de una columna impar). */
  className?: string
}

/**
 * Botón grande de un jugador en el Juego (spec US-04), tipo "tercio inferior" de transmisión:
 * corte en diagonal, franja del color del equipo, nombre en mayúsculas a la izquierda y una
 * pelotita por gol debajo del nombre (más de 3: pelota ×N), así el nombre usa todo el ancho. Alto de al menos 1/7 de la pantalla.
 * Nombre accesible "Juan" o "Juan · 2".
 */
export function BotonJugador({
  nombre,
  equipo,
  goles = 0,
  onTocar,
  deshabilitado = false,
  destellando = false,
  className = '',
}: Props) {
  const { cantidad, multiplicador } = pelotitas(goles)
  return (
    <button
      type="button"
      onClick={onTocar}
      disabled={deshabilitado}
      aria-label={etiquetaJugador(nombre, goles)}
      data-equipo={equipo}
      data-destello={destellando ? 'true' : undefined}
      className={`tercio corte flex min-h-[calc(100dvh/7)] w-full min-w-0 touch-manipulation flex-col items-start justify-center gap-1 py-1 pr-2 pl-[1.05rem] [--corte:0.7rem] text-left [container-type:inline-size] select-none disabled:cursor-default ${className}`}
    >
      {/* Letra lo más grande posible sin cortar el nombre a mitad de palabra. */}
      <span
        aria-hidden="true"
        className="titular max-w-full"
        style={{ fontSize: tamanoNombreTercio(nombre) }}
      >
        {nombre}
      </span>
      {cantidad > 0 && (
        <span
          aria-hidden="true"
          className="titular flex shrink-0 items-center gap-[0.15em] tabular-nums"
          style={{ fontSize: 'min(1.75rem, 3.2dvh, 24cqw)' }}
        >
          {Array.from({ length: cantidad }, (_, i) => (
            <Pelota key={i} className="size-[0.9em]" />
          ))}
          {multiplicador !== null && <span>×{multiplicador}</span>}
        </span>
      )}
    </button>
  )
}
