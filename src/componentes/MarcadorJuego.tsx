import type { Marcador } from '../../shared/marcador'
import type { Equipo } from '../../shared/tipos'
import { tamanoDigitosMarcador } from '../logica/marcadorJuego'

interface Props {
  marcador: Marcador
  /** "+1" grande sobre el número del equipo que acaba de meter un gol (`vez` reinicia la animación). */
  masUno: { equipo: Equipo; vez: number } | null
}

const colorEquipo: Record<Equipo, string> = { A: 'text-equipo-a', B: 'text-equipo-b' }

/**
 * Marcador del Juego (US-04/US-06): "3 – 1" sobre negro, el número de A en verde y el de B en
 * ámbar. Los dígitos ocupan todo el alto de la caja salvo que no entren a lo ancho (container
 * query, ver `tamanoDigitosMarcador`): en un celular, ≥ 20% del alto de pantalla con un dígito
 * por equipo. "Equipo A" / "Equipo B" van chicos en las esquinas de abajo, sin robar alto.
 */
export function MarcadorJuego({ marcador, masUno }: Props) {
  return (
    <div className="relative min-h-0 flex-1 [container-type:size]">
      <div
        role="status"
        aria-label="Marcador"
        className="relative flex h-full items-center justify-center gap-[3cqw] overflow-hidden rounded-2xl bg-black leading-none font-black tabular-nums"
        style={{ fontSize: tamanoDigitosMarcador(marcador.A, marcador.B) }}
      >
        <span className={colorEquipo.A}>{marcador.A}</span>
        <span className="text-[0.45em] text-tiza">–</span>
        <span className={colorEquipo.B}>{marcador.B}</span>
        <span
          className={`${colorEquipo.A} absolute bottom-[2cqh] left-[3cqw] text-[clamp(0.75rem,min(9cqh,4cqw),1.5rem)] font-bold`}
        >
          {' '}
          Equipo A
        </span>
        <span
          className={`${colorEquipo.B} absolute right-[3cqw] bottom-[2cqh] text-[clamp(0.75rem,min(9cqh,4cqw),1.5rem)] font-bold`}
        >
          {' '}
          Equipo B
        </span>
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
