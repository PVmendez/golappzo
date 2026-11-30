import { Link, Navigate, useParams } from 'react-router'
import type { Equipo } from '../../shared/tipos'
import { puntuacionAbierta } from '../../shared/puntuaciones'
import { useEstadoJuego, useJugadoresDelPartido, usePartido, usePendientesDelPartido } from '../datos/hooks'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario } from '../componentes/estilos'
import { useAhora } from '../hooks/useAhora'
import {
  fechaCorta,
  filasEquipo,
  textoAsistencias,
  textoGoles,
  textoGuardado,
  type FilaResumen,
} from '../logica/resumen'
import { useGrupoCargado } from './CargaGrupo'

const colorTexto: Record<Equipo, string> = { A: 'text-equipo-a', B: 'text-equipo-b' }
const colorBorde: Record<Equipo, string> = { A: 'border-equipo-a', B: 'border-equipo-b' }

/**
 * Resumen de un partido terminado `/g/:grupoId/partido/:partidoId/resumen` (US-07): fecha,
 * resultado, goles y asistencias por equipo, estado de guardado y acciones. Si el partido
 * sigue en curso, va al Juego.
 */
export function Resumen() {
  const grupo = useGrupoCargado()
  const { partidoId } = useParams()
  const partido = usePartido(partidoId)
  const jugadores = useJugadoresDelPartido(partidoId)
  const estado = useEstadoJuego(partidoId)
  // Solo lo que afecta a este partido (grupo, partido, armado, eventos, puntuaciones).
  const pendientes = usePendientesDelPartido(partidoId)
  // Una vez por minuto alcanza para que "Puntuar compañeros" desaparezca al cerrar el plazo.
  const ahora = useAhora(60_000)

  if (partido === null || (partido && partido.grupoId !== grupo.id))
    return (
      <div className="flex min-h-full flex-col">
        <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-center justify-center gap-8 p-6 text-center">
          <p role="alert" className="text-2xl font-bold">
            No encontramos este partido en el celular.
          </p>
          <Link to={`/g/${grupo.id}`} className={botonPrincipal}>
            Volver al grupo
          </Link>
        </main>
      </div>
    )

  if (partido && partido.terminadoEn === null) return <Navigate to={`/g/${grupo.id}/partido/${partido.id}`} replace />

  const listo = partido && jugadores && estado
  const abierta = partido ? puntuacionAbierta(partido, ahora) : false

  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-5 py-6">
        <h1 className="sr-only">Resumen del partido</h1>
        {!listo ? (
          <p role="status" className="text-xl opacity-70">
            Cargando…
          </p>
        ) : (
          <>
            <p className="text-center text-xl font-semibold opacity-80">{fechaCorta(partido.empezadoEn)}</p>
            <section aria-label="Resultado" className="grid grid-cols-[1fr_auto_1fr] items-center rounded-2xl bg-black px-2 py-4 text-center font-black">
              <p className="col-span-3 grid grid-cols-subgrid items-center text-[clamp(4rem,22vw,9rem)] leading-none tabular-nums">
                <span className={colorTexto.A}>{estado.marcador.A}</span>
                <span className="px-3 text-[0.6em] text-tiza"> – </span>
                <span className={colorTexto.B}>{estado.marcador.B}</span>
              </p>
              <span className={`${colorTexto.A} pt-2 text-xl`}>Equipo A</span>
              <span />
              <span className={`${colorTexto.B} pt-2 text-xl`}>Equipo B</span>
            </section>

            <div className="grid gap-4 sm:grid-cols-2">
              {(['A', 'B'] as const).map((equipo) => (
                <ListaEquipo
                  key={equipo}
                  equipo={equipo}
                  filas={filasEquipo(jugadores, equipo, estado.goles, estado.asistencias)}
                />
              ))}
            </div>

            <p role="status" className="min-h-7 text-center text-lg font-semibold">
              {pendientes !== undefined && textoGuardado(pendientes)}
            </p>

            <nav aria-label="Acciones del partido" className="flex flex-col gap-4">
              {abierta && (
                <Link to={`/g/${grupo.id}/puntuar/${partido.id}`} className={botonPrincipal}>
                  Puntuar compañeros
                </Link>
              )}
              <Link to={`/g/${grupo.id}/estadisticas`} className={abierta ? botonSecundario : botonPrincipal}>
                Ver estadísticas
              </Link>
              <Link to={`/g/${grupo.id}`} className={botonSecundario}>
                Volver al grupo
              </Link>
            </nav>
          </>
        )}
      </main>
    </div>
  )
}

function ListaEquipo({ equipo, filas }: { equipo: Equipo; filas: FilaResumen[] }) {
  const titulo = `Equipo ${equipo}`
  return (
    <section className={`rounded-2xl border-2 ${colorBorde[equipo]} p-4`}>
      <h2 className={`mb-2 text-2xl font-black ${colorTexto[equipo]}`}>{titulo}</h2>
      <ul aria-label={titulo} className="flex flex-col divide-y divide-tiza/15">
        {filas.map((f) => {
          const goles = textoGoles(f.goles)
          const asist = textoAsistencias(f.asistencias)
          return (
            <li key={f.id} className="flex flex-wrap items-baseline gap-x-3 py-2 text-xl">
              <span className="font-bold">{f.nombre}</span>
              {goles && <span className="tabular-nums">{goles}</span>}
              {asist && <span className="tabular-nums opacity-80">{asist}</span>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
