import type { Equipo } from '../../shared/tipos'
import { textoArquero } from '../logica/arquero'
import { avanceArquero, textoLineaTiempo, type PuntoLineaTiempo } from '../logica/lineaTiempo'

interface Props {
  /** ms hasta el próximo cambio de arquero; null si no quedan cambios. */
  msArquero: number | null
  /** Cada cuántos minutos se cambia el arquero (para la barra de progreso). */
  intervaloArqueroMin: number
  /** Goles vigentes en la línea de tiempo. */
  puntos: readonly PuntoLineaTiempo[]
  /** Minuto actual en la línea, 0–100 (%). */
  posicionAhora: number
}

const colorPunto: Record<Equipo, string> = { A: 'bg-equipo-a', B: 'bg-equipo-b' }

/**
 * Debajo del marcador (US-10 y estilo transmisión): "ARQUERO" con una barra que se llena hasta
 * el próximo cambio y M:SS, y la línea de tiempo (0 a la duración del partido) con un punto por gol en su minuto y la
 * marca roja del minuto actual. Dos filas finitas para dejarle el alto al marcador.
 */
export function RelojesJuego({ msArquero, intervaloArqueroMin, puntos, posicionAhora }: Props) {
  return (
    <div className="flex shrink-0 flex-col gap-0.5 px-1">
      {msArquero !== null && <BarraArquero ms={msArquero} intervaloMin={intervaloArqueroMin} />}
      <LineaTiempo puntos={puntos} posicionAhora={posicionAhora} />
    </div>
  )
}

function BarraArquero({ ms, intervaloMin }: { ms: number; intervaloMin: number }) {
  const texto = textoArquero(ms)
  const i = texto.indexOf(' ')
  const [etiqueta, valor] = [texto.slice(0, i), texto.slice(i + 1)]
  return (
    <p
      role="timer"
      aria-label="Próximo cambio de arquero"
      className="titular flex items-center gap-2 text-[max(3.6dvh,1.25rem)] leading-none text-[#c9d4ea] tabular-nums"
    >
      <span>{etiqueta}</span>{' '}
      <span aria-hidden="true" className="h-[0.32em] flex-1 overflow-hidden rounded-full bg-tiza/15">
        <span
          className="block h-full rounded-full bg-gradient-to-r from-white to-[#9fc3ff] transition-[width] duration-1000 ease-linear"
          style={{ width: `${avanceArquero(ms, intervaloMin) * 100}%` }}
        />
      </span>
      <span className="text-tiza">{valor}</span>
    </p>
  )
}

function LineaTiempo({ puntos, posicionAhora }: { puntos: readonly PuntoLineaTiempo[]; posicionAhora: number }) {
  return (
    <div role="img" aria-label={textoLineaTiempo(puntos)} className="relative mx-2 h-[1.9rem]">
      <span aria-hidden="true" className="absolute inset-x-0 top-[1.3rem] h-0.5 bg-tiza/20" />
      {[0, 25, 50, 75, 100].map((m) => (
        <span
          key={m}
          aria-hidden="true"
          className="absolute top-[1.15rem] h-2 w-px -translate-x-1/2 bg-tiza/30"
          style={{ left: `${m}%` }}
        />
      ))}
      <span
        aria-hidden="true"
        className="absolute top-[0.85rem] h-4 w-0.5 -translate-x-1/2 bg-vivo"
        style={{ left: `${posicionAhora}%` }}
      />
      {puntos.map((p) => (
        <span
          key={p.id}
          aria-hidden="true"
          className="absolute top-0 flex -translate-x-1/2 flex-col items-center text-[0.75rem] leading-none font-extrabold text-tiza"
          style={{ left: `${p.posicion}%` }}
        >
          <span className={p.conEtiqueta ? '' : 'invisible'}>{p.minuto}&apos;</span>
          <span className={`mt-[0.2rem] size-3.5 rounded-full border-2 border-noche ${colorPunto[p.equipo]}`} />
        </span>
      ))}
    </div>
  )
}
