import { useId } from 'react'
import type { Id } from '../../shared/tipos'
import type { JugadorDelPartido } from '../datos/hooks'
import { tituloAsistencia } from '../logica/juego'
import { BotonJugador } from './BotonJugador'

interface Props {
  goleador: JugadorDelPartido
  companeros: JugadorDelPartido[]
  /** Asistencias de cada uno en el partido (contador "· 1"). */
  asistencias: Record<Id, number>
  /** id del compañero, o null para "Sin asistencia". */
  onElegir: (asistidorId: Id | null) => void
}

/**
 * Panel "¿Quién asistió a Juan?" (US-09). Reemplaza las columnas de jugadores; se cierra
 * solo a los 5 s (lo maneja useJuego; la barra de abajo solo lo muestra).
 */
export function PanelAsistencia({ goleador, companeros, asistencias, onElegir }: Props) {
  const idTitulo = useId()
  // Con más de 2 compañeros van en dos columnas: así el marcador sigue a la vista.
  const columnas = companeros.length > 2 ? 'grid-cols-2' : 'grid-cols-1'
  return (
    <section aria-labelledby={idTitulo} className="flex shrink-0 flex-col gap-2">
      <h2 id={idTitulo} className="titular text-center text-[clamp(1.5rem,7vw,2.5rem)]">
        {tituloAsistencia(goleador.nombre)}
      </h2>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-tiza/20">
        <div className="animar-vaciar h-full bg-gradient-to-r from-white to-[#9fc3ff]" />
      </div>
      <div className={`grid gap-1.5 ${columnas}`}>
        {companeros.map((j, i) => (
          <BotonJugador
            key={j.id}
            className={
              columnas === 'grid-cols-2' && companeros.length % 2 === 1 && i === companeros.length - 1 ? 'col-span-2' : ''
            }
            nombre={j.nombre}
            equipo={j.equipo}
            goles={asistencias[j.id] ?? 0}
            onTocar={() => onElegir(j.id)}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={() => onElegir(null)}
        className="corte titular flex min-h-[calc(100dvh/10)] w-full touch-manipulation items-center justify-center bg-tiza/10 px-4 text-[clamp(1.5rem,7vw,2.5rem)] text-tiza shadow-[inset_0_0_0_3px_rgb(255_255_255/0.5)] select-none active:bg-tiza/25"
      >
        Sin asistencia
      </button>
    </section>
  )
}
