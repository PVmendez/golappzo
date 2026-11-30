import type { ReactNode } from 'react'
import type { Marcador } from '../../shared/marcador'
import type { Equipo } from '../../shared/tipos'
import { textoCronometro } from '../logica/cronometro'
import { tamanoGolesBloque } from '../logica/marcadorJuego'

interface Props {
  marcador: Marcador
  /** "+1" grande sobre el número del equipo que acaba de meter un gol (`vez` reinicia la animación). */
  masUno: { equipo: Equipo; vez: number } | null
  /** ms que faltan para el final (0 = "¡Tiempo!"); null mientras carga el partido (no se muestra el reloj). */
  msRestantes: number | null
}

/**
 * Ancho de la caja del centro (cronómetro): lo que ocupa "35:00" con letra de 5,5% del alto,
 * o 28% del ancho, lo que sea más. La misma variable reserva el hueco en el marcador.
 */
const ANCHO_CENTRO = 'max(28cqw, calc(max(5.5dvh, 1.75rem) * 2.55))'

/**
 * Marcador del Juego tipo "scorebug" de transmisión (US-04/US-06): bloque A (degradé verde,
 * escudo, goles) | centro oscuro con "Faltan" y el cronómetro | bloque B (naranja). Los goles
 * van en azul noche sobre el color del equipo (contraste ≥ 7:1) y ocupan casi todo el alto del
 * bloque: en un celular, ≥ 20% del alto de pantalla.
 *
 * El `status` "Marcador" contiene solo "A – B" (la raya es invisible, va en el hueco del centro);
 * el cronómetro es un `timer` aparte, encima de ese hueco.
 */
export function MarcadorJuego({ marcador, masUno, msRestantes }: Props) {
  const tamano = tamanoGolesBloque(marcador.A, marcador.B)
  return (
    <div
      className="relative min-h-0 flex-1 drop-shadow-[0_8px_18px_rgba(0,0,0,0.5)] [container-type:size]"
      style={{ ['--centro' as string]: ANCHO_CENTRO }}
    >
      <div
        role="status"
        aria-label="Marcador"
        className="grid h-full grid-cols-[1fr_var(--centro)_1fr] leading-none tabular-nums"
      >
        <Bloque equipo="A" goles={marcador.A} tamano={tamano} />
        {/* Solo para el texto del status ("2 – 1"): visualmente el centro es el cronómetro. */}
        <span className="sr-only"> – </span>
        <Bloque equipo="B" goles={marcador.B} tamano={tamano} />
      </div>
      {msRestantes === null ? <CajaCentro /> : <Cronometro msRestantes={msRestantes} />}
      {masUno && (
        <span
          key={masUno.vez}
          aria-hidden="true"
          className={`animar-mas-uno titular pointer-events-none absolute top-[4cqh] z-10 px-[2cqw] py-[1cqh] text-[min(26cqh,11cqw)] leading-none text-noche shadow-[0_0_24px_rgba(255,255,255,0.6)] corte bg-tiza ${
            masUno.equipo === 'A' ? 'left-[2cqw]' : 'right-[2cqw]'
          }`}
        >
          +1
        </span>
      )}
    </div>
  )
}

function Bloque({ equipo, goles, tamano }: { equipo: Equipo; goles: number; tamano: string }) {
  const esA = equipo === 'A'
  const escudo = (
    <span
      aria-hidden="true"
      className={`escudo titular absolute top-[6cqh] grid aspect-square w-[min(24cqh,18cqw)] place-items-center bg-noche text-[min(14cqh,11cqw)] ${
        esA ? 'left-[7cqw] text-equipo-a' : 'right-[7cqw] text-equipo-b'
      }`}
    >
      {equipo}
    </span>
  )
  return (
    <div
      className={`relative flex h-full min-w-0 items-center overflow-hidden [container-type:size] ${
        esA
          ? 'bloque-a col-start-1 justify-end pr-[3cqw] [clip-path:polygon(0_0,100%_0,100%_100%,7%_100%)]'
          : 'bloque-b col-start-3 justify-start pl-[3cqw] [clip-path:polygon(0_0,100%_0,93%_100%,0_100%)]'
      }`}
    >
      {/* Escudo de A antes del número y el de B después: el texto del status queda "A2 – 1B". */}
      {esA && escudo}
      <span className="titular relative text-noche" style={{ fontSize: tamano, lineHeight: 1 }}>
        {goles}
      </span>
      {!esA && escudo}
    </div>
  )
}

/** "Faltan" chico arriba y MM:SS grande (≥ 5% del alto), o "¡Tiempo!" en naranja. */
function Cronometro({ msRestantes }: { msRestantes: number }) {
  const texto = textoCronometro(msRestantes)
  const i = texto.indexOf(' ')
  const [etiqueta, valor] = i < 0 ? ['', texto] : [texto.slice(0, i), texto.slice(i + 1)]
  return (
    <CajaCentro>
      <p
        role="timer"
        aria-label="Cronómetro"
        className={`text-center font-titular leading-none font-extrabold whitespace-nowrap tabular-nums ${
          msRestantes <= 0
            ? 'text-[calc(var(--centro)/3.5)] text-equipo-b uppercase italic'
            : 'text-[max(5.5dvh,1.75rem)] text-tiza'
        }`}
      >
        {etiqueta && (
          <>
            <span className="mb-[0.15em] block font-sans text-[max(0.3em,0.8rem)] font-bold tracking-wide text-niebla uppercase">
              {etiqueta}
            </span>{' '}
          </>
        )}
        {valor}
      </p>
    </CajaCentro>
  )
}

/** Caja oscura del centro del marcador, encima del hueco que deja la grilla. */
function CajaCentro({ children }: { children?: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-y-0 left-1/2 flex w-[var(--centro)] -translate-x-1/2 items-center justify-center bg-noche shadow-[inset_0_0_0_1px_rgba(255,255,255,0.14)]">
      {children}
    </div>
  )
}
