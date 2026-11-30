import { Link } from 'react-router'
import type { FilaEstadisticas } from '../../shared/estadisticas'
import { useEstadisticas, useHistorialPartidos, type ResumenPartidoTerminado } from '../datos/hooks'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal } from '../componentes/estilos'
import {
  LEYENDA_TABLA,
  TEXTO_SIN_PARTIDOS,
  textoEstrellas,
  textoGoleadores,
  textoHistorial,
  unDecimal,
} from '../logica/estadisticas'
import { fechaCorta, nombreConInvitado } from '../logica/resumen'
import { useGrupoCargado } from './CargaGrupo'

/**
 * Estadísticas del grupo `/g/:grupoId/estadisticas` (US-08): tarjeta del último partido,
 * tabla de goleadores y el historial de partidos terminados.
 */
export function Estadisticas() {
  const grupo = useGrupoCargado()
  const partidos = useHistorialPartidos(grupo.id)
  const filas = useEstadisticas(grupo.id)

  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-3 py-6 sm:px-5">
        <h1 className="px-2 text-4xl font-black">Estadísticas</h1>
        {partidos === undefined || filas === undefined ? (
          <p role="status" className="px-2 text-xl opacity-70">
            Cargando…
          </p>
        ) : partidos.length === 0 ? (
          <div className="flex flex-col items-center gap-8 px-2 py-10 text-center">
            <p className="text-2xl font-bold">{TEXTO_SIN_PARTIDOS}</p>
            <Link to={`/g/${grupo.id}/armar`} className={botonPrincipal}>
              Armar partido
            </Link>
          </div>
        ) : (
          <>
            <Seccion id="estadisticas-ultimo" titulo="Último partido">
              <TarjetaUltimo grupoId={grupo.id} resumen={partidos[0]} />
            </Seccion>
            <Seccion id="estadisticas-tabla" titulo="Tabla">
              <TablaGoleadores filas={filas} />
            </Seccion>
            <Seccion id="estadisticas-historial" titulo="Historial">
              <ul className="flex flex-col divide-y divide-tiza/15 rounded-2xl border-2 border-tiza/20">
                {partidos.map((p) => (
                  <ItemHistorial key={p.partido.id} grupoId={grupo.id} resumen={p} />
                ))}
              </ul>
            </Seccion>
          </>
        )}
      </main>
    </div>
  )
}

function Seccion({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="px-2 text-2xl font-black">
        {titulo}
      </h2>
      {children}
    </section>
  )
}

function TarjetaUltimo({ grupoId, resumen }: { grupoId: string; resumen: ResumenPartidoTerminado }) {
  const { partido, marcador } = resumen
  const goleadores = textoGoleadores(resumen.goles.map((g) => ({ nombre: nombreConInvitado(g.nombre, g.invitado), goles: g.goles })))
  return (
    <Link
      to={`/g/${grupoId}/partido/${partido.id}/resumen`}
      className="flex flex-col gap-2 rounded-2xl border-2 border-tiza/30 bg-black px-4 py-4 active:bg-tiza/10"
    >
      <span className="text-lg font-semibold opacity-80">{fechaCorta(partido.empezadoEn)}</span>
      <span className="text-[clamp(3rem,16vw,6rem)] leading-none font-black tabular-nums">
        <span className="text-equipo-a">{marcador.A}</span>
        <span className="text-[0.6em]"> – </span>
        <span className="text-equipo-b">{marcador.B}</span>
      </span>
      {goleadores && <span className="text-xl">{goleadores}</span>}
    </Link>
  )
}

const celdaNum = 'px-1 py-3 text-right tabular-nums'

/** Tabla de goleadores: entra en 360 px (columnas numéricas angostas, el nombre se corta con "…"). */
function TablaGoleadores({ filas }: { filas: FilaEstadisticas[] }) {
  return (
    <div className="flex flex-col gap-3">
      <table className="w-full table-fixed border-collapse text-lg">
        <colgroup>
          <col />
          <col className="w-[2.25rem]" />
          <col className="w-[2.25rem]" />
          <col className="w-[2.25rem]" />
          <col className="w-[3.25rem]" />
          <col className="w-[3.25rem]" />
        </colgroup>
        <thead>
          <tr className="border-b-2 border-tiza/30 text-base opacity-80">
            <th scope="col" className="px-2 py-2 text-left">
              Jugador
            </th>
            <th scope="col" className="px-1 py-2 text-right">
              PJ
            </th>
            <th scope="col" className="px-1 py-2 text-right">
              G
            </th>
            <th scope="col" className="px-1 py-2 text-right">
              A
            </th>
            <th scope="col" className="px-1 py-2 text-right">
              Prom.
            </th>
            <th scope="col" className="px-2 py-2 text-right">
              ★
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-tiza/15">
          {filas.map((f) => {
            const nombre = nombreConInvitado(f.nombre, f.invitado)
            return (
              <tr key={f.jugadorId}>
                <th scope="row" title={nombre} className="truncate px-2 py-3 text-left font-bold">
                  {nombre}
                </th>
                <td className={celdaNum}>{f.pj}</td>
                <td className={`${celdaNum} text-xl font-black text-equipo-a`}>{f.goles}</td>
                <td className={celdaNum}>{f.asistencias}</td>
                <td className={celdaNum}>{unDecimal(f.promedio)}</td>
                <td className={`${celdaNum} pr-2`}>{textoEstrellas(f.estrellas)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="px-2 text-sm opacity-70">{LEYENDA_TABLA}</p>
    </div>
  )
}

function ItemHistorial({ grupoId, resumen }: { grupoId: string; resumen: ResumenPartidoTerminado }) {
  const { partido, marcador } = resumen
  return (
    <li>
      <Link
        to={`/g/${grupoId}/partido/${partido.id}/resumen`}
        className="flex min-h-14 items-center justify-between gap-3 px-4 py-3 text-xl font-semibold tabular-nums after:opacity-50 after:content-['›'] active:bg-tiza/10"
      >
        <span>{textoHistorial(partido.empezadoEn, marcador.A, marcador.B)}</span>
      </Link>
    </li>
  )
}
