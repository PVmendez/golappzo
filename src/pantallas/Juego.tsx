import { Link, useParams } from 'react-router'
import type { Equipo } from '../../shared/tipos'
import { useJugadoresDelPartido, usePartido, type JugadorDelPartido } from '../datos/hooks'
import { BotonJugador } from '../componentes/BotonJugador'
import { IndicadorConexion } from '../componentes/IndicadorConexion'
import { botonPrincipal } from '../componentes/estilos'
import { useWakeLock } from '../hooks/useWakeLock'
import { useGrupoCargado } from './CargaGrupo'

/**
 * Juego `/g/:grupoId/partido/:partidoId`. Versión mínima de US-03: los botones de los
 * jugadores agrupados por equipo. Marcador, gol, deshacer y cronómetro llegan en US-04..US-10.
 */
export function Juego() {
  const grupo = useGrupoCargado()
  const { partidoId } = useParams()
  const partido = usePartido(partidoId)
  const jugadores = useJugadoresDelPartido(partidoId)
  useWakeLock(partido ? partido.terminadoEn === null : false)

  if (partido === null || (partido && partido.grupoId !== grupo.id))
    return (
      <main className="mx-auto flex h-full w-full max-w-xl flex-col items-center justify-center gap-8 p-6 text-center">
        <p role="alert" className="text-2xl font-bold">
          No encontramos este partido en el celular.
        </p>
        <Link to={`/g/${grupo.id}`} className={botonPrincipal}>
          Ir al grupo
        </Link>
      </main>
    )

  return (
    <div className="relative flex h-dvh flex-col gap-2 overflow-hidden p-2">
      <div className="absolute top-2 right-2 z-10">
        <IndicadorConexion grupoId={grupo.id} />
      </div>
      <h1 className="sr-only">Partido de {grupo.nombre}</h1>
      <div className="grid min-h-0 flex-1 grid-cols-2 gap-2 pt-10">
        <ColumnaEquipo equipo="A" jugadores={jugadores} />
        <ColumnaEquipo equipo="B" jugadores={jugadores} />
      </div>
    </div>
  )
}

function ColumnaEquipo({ equipo, jugadores }: { equipo: Equipo; jugadores: JugadorDelPartido[] | undefined }) {
  const delEquipo = (jugadores ?? []).filter((j) => j.equipo === equipo)
  // Con más de 5 jugadores se reparten en dos subcolumnas para que entren sin scroll.
  const subcolumnas = delEquipo.length > 5 ? 'grid-cols-2' : 'grid-cols-1'
  return (
    <section aria-label={`Equipo ${equipo}`} className="flex min-h-0 flex-col gap-2">
      <h2 className={`text-center text-xl font-black ${equipo === 'A' ? 'text-equipo-a' : 'text-equipo-b'}`}>
        Equipo {equipo}
      </h2>
      <div className={`grid min-h-0 flex-1 auto-rows-fr gap-2 overflow-y-auto ${subcolumnas}`}>
        {delEquipo.map((j) => (
          <BotonJugador key={j.id} nombre={j.nombre} equipo={equipo} />
        ))}
      </div>
    </section>
  )
}
