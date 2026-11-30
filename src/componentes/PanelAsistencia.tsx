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
  const columnas = companeros.length > 4 ? 'grid-cols-2' : 'grid-cols-1'
  return (
    <section aria-labelledby={idTitulo} className="flex shrink-0 flex-col gap-2">
      <h2 id={idTitulo} className="text-center text-[clamp(1.25rem,6vw,2.25rem)] leading-tight font-black">
        {tituloAsistencia(goleador.nombre)}
      </h2>
      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-tiza/20">
        <div className="animar-vaciar h-full bg-tiza" />
      </div>
      <div className={`grid gap-1.5 ${columnas}`}>
        {companeros.map((j) => (
          <BotonJugador
            key={j.id}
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
        className="flex min-h-[calc(100dvh/10)] w-full items-center justify-center rounded-2xl border-4 border-tiza/70 px-4 text-[clamp(1.25rem,6vw,2.5rem)] font-black text-tiza active:bg-tiza/20"
      >
        Sin asistencia
      </button>
    </section>
  )
}
