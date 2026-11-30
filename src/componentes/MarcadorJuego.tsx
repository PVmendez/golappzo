import type { Marcador } from '../../shared/marcador'
import type { Equipo } from '../../shared/tipos'

interface Props {
  marcador: Marcador
  /** "+1" grande sobre el número del equipo que acaba de meter un gol (`vez` reinicia la animación). */
  masUno: { equipo: Equipo; vez: number } | null
}

const colorEquipo: Record<Equipo, string> = { A: 'text-equipo-a', B: 'text-equipo-b' }

/**
 * Marcador del Juego (US-04/US-06): "3 – 1" con el número de A en verde y el de B en ámbar,
 * debajo "Equipo A" / "Equipo B". Los dígitos se escalan al alto disponible (container query)
 * para leerse a 15 m. Ocupa todo el espacio que dejan los botones.
 */
export function MarcadorJuego({ marcador, masUno }: Props) {
  return (
    <div className="relative min-h-0 flex-1 [container-type:size]">
      <div
        role="status"
        aria-label="Marcador"
        className="grid h-full grid-cols-[1fr_auto_1fr] grid-rows-[1fr_auto] items-center rounded-2xl bg-black px-2 text-center font-black"
      >
        <span className={`${colorEquipo.A} text-[min(72cqh,34cqw)] leading-none tabular-nums`}>{marcador.A}</span>
        <span className="px-[2cqw] text-[min(40cqh,16cqw)] leading-none text-tiza"> – </span>
        <span className={`${colorEquipo.B} text-[min(72cqh,34cqw)] leading-none tabular-nums`}>{marcador.B}</span>
        <span className={`${colorEquipo.A} pb-1 text-[clamp(0.75rem,9cqh,1.5rem)] leading-tight`}>Equipo A</span>
        <span />
        <span className={`${colorEquipo.B} pb-1 text-[clamp(0.75rem,9cqh,1.5rem)] leading-tight`}>Equipo B</span>
      </div>
      {masUno && (
        <span
          key={masUno.vez}
          aria-hidden="true"
          className={`animar-mas-uno pointer-events-none absolute top-[4cqh] rounded-2xl px-[2cqw] text-[min(30cqh,13cqw)] leading-none font-black text-cancha shadow-[0_0_24px_rgba(255,255,255,0.6)] ${
            masUno.equipo === 'A' ? 'left-[2cqw] bg-equipo-a' : 'right-[2cqw] bg-equipo-b'
          }`}
        >
          +1
        </span>
      )}
    </div>
  )
}
