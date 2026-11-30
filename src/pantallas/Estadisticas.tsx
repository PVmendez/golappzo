import { Link } from 'react-router'
import type { FilaEstadisticas } from '../../shared/estadisticas'
import { useEstadisticas, useHistorialPartidos, type ResumenPartidoTerminado } from '../datos/hooks'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, tituloPantalla, tituloSeccion } from '../componentes/estilos'
import {
  LEYENDA_TABLA,
  TEXTO_SIN_PARTIDOS,
  largoBarra,
  liderGoleador,
  textoLider,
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
        <h1 className={`px-2 ${tituloPantalla}`}>Estadísticas</h1>
        {partidos === undefined || filas === undefined ? (
          <p role="status" className="px-2 text-xl text-niebla">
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
            <Lider filas={filas} />
            <Seccion id="estadisticas-ultimo" titulo="Último partido">
              <TarjetaUltimo grupoId={grupo.id} resumen={partidos[0]} />
            </Seccion>
            <Seccion id="estadisticas-tabla" titulo="Tabla">
              <TablaGoleadores filas={filas} />
            </Seccion>
            <Seccion id="estadisticas-historial" titulo="Historial">
              <ul className="flex flex-col gap-1.5">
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
      <h2 id={id} className={`px-2 ${tituloSeccion}`}>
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
      className="flex flex-col gap-3 bg-panel/90 px-3 py-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)] active:bg-tiza/10"
    >
      <span className="text-base font-semibold text-niebla">{fechaCorta(partido.empezadoEn)}</span>
      <span className="titular grid grid-cols-[1fr_auto_1fr] items-stretch text-[clamp(3rem,16vw,5.5rem)] leading-none tabular-nums">
        <span className="bloque-a relative flex items-center justify-end overflow-hidden py-1 pr-4 text-noche [clip-path:polygon(0_0,100%_0,100%_100%,6%_100%)]">
          {marcador.A}
        </span>
        <span className="flex items-center bg-noche px-3 text-[0.5em] text-niebla"> – </span>
        <span className="bloque-b relative flex items-center overflow-hidden py-1 pl-4 text-noche [clip-path:polygon(0_0,100%_0,94%_100%,0_100%)]">
          {marcador.B}
        </span>
      </span>
      {goleadores && <span className="text-lg">{goleadores}</span>}
    </Link>
  )
}

const celdaNum = 'px-1 py-3 text-right tabular-nums'

/** Tabla de goleadores: entra en 360 px (columnas numéricas angostas, el nombre se corta con "…"). */
function TablaGoleadores({ filas }: { filas: FilaEstadisticas[] }) {
  const maximo = Math.max(0, ...filas.map((f) => f.goles))
  return (
    <div className="flex flex-col gap-3">
      <table className="w-full table-fixed border-collapse text-lg [counter-reset:posicion]">
        <colgroup>
          <col />
          <col className="w-[2.25rem]" />
          <col className="w-[2.25rem]" />
          <col className="w-[2.25rem]" />
          <col className="w-[3.25rem]" />
          <col className="w-[3.25rem]" />
        </colgroup>
        <thead>
          <tr className="border-b-2 border-tiza/30 text-sm font-bold tracking-wide text-niebla uppercase">
            <th scope="col" className="py-2 pr-2 pl-9 text-left">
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
        <tbody className="divide-y divide-tiza/10">
          {filas.map((f) => {
            const nombre = nombreConInvitado(f.nombre, f.invitado)
            return (
              <tr key={f.jugadorId} className="[counter-increment:posicion]">
                {/* La posición va con un contador CSS (::before): no cambia el texto de la celda. */}
                <th
                  scope="row"
                  title={nombre}
                  className="relative py-2.5 pr-2 pl-9 text-left before:absolute before:top-1/2 before:left-1 before:w-7 before:-translate-y-1/2 before:text-center before:font-titular before:text-[1.4rem] before:font-black before:text-niebla before:italic before:content-[counter(posicion)]"
                >
                  <span className="block truncate font-titular text-[1.35rem] leading-tight font-extrabold italic">{nombre}</span>
                  <span
                    aria-hidden="true"
                    className="mt-1 block h-1.5 bg-gradient-to-r from-equipo-a to-equipo-a/0"
                    style={{ width: `${largoBarra(f.goles, maximo)}%` }}
                  />
                </th>
                <td className={celdaNum}>{f.pj}</td>
                <td className={`${celdaNum} font-titular text-[1.75rem] font-black text-tiza italic`}>{f.goles}</td>
                <td className={celdaNum}>{f.asistencias}</td>
                <td className={celdaNum}>{unDecimal(f.promedio)}</td>
                <td className={`${celdaNum} pr-2`}>{textoEstrellas(f.estrellas)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="px-2 text-sm text-niebla">{LEYENDA_TABLA}</p>
    </div>
  )
}

function ItemHistorial({ grupoId, resumen }: { grupoId: string; resumen: ResumenPartidoTerminado }) {
  const { partido, marcador } = resumen
  return (
    <li>
      <Link
        to={`/g/${grupoId}/partido/${partido.id}/resumen`}
        className="corte flex min-h-14 items-center justify-between gap-3 bg-panel/90 py-3 pr-5 pl-5 text-xl font-semibold tabular-nums shadow-[inset_4px_0_0_rgb(255_255_255/0.35)] [--corte:0.5rem] after:text-niebla after:content-['›'] active:bg-tiza/10"
      >
        <span>{textoHistorial(partido.empezadoEn, marcador.A, marcador.B)}</span>
      </Link>
    </li>
  )
}

/**
 * Bloque destacado arriba (estilo transmisión): el goleador del grupo con sus goles en número
 * enorme. Repite la primera fila de la tabla, por eso es solo visual.
 */
function Lider({ filas }: { filas: FilaEstadisticas[] }) {
  const lider = liderGoleador(filas)
  if (!lider) return null
  return (
    <div
      aria-hidden="true"
      className="bloque-a relative grid grid-cols-[auto_1fr] items-end gap-4 overflow-hidden p-4 text-noche [clip-path:polygon(0_0,100%_0,100%_86%,94%_100%,0_100%)]"
    >
      <span className="titular text-[clamp(5.5rem,28vw,8rem)] leading-[0.8] tabular-nums">{lider.goles}</span>
      <span className="titular min-w-0 pb-1 text-[clamp(1.75rem,9vw,2.5rem)] break-words">
        {nombreConInvitado(lider.nombre, lider.invitado)}
        <span className="mt-1 block font-sans text-sm font-semibold tracking-normal normal-case not-italic">
          {textoLider(lider.pj)}
        </span>
      </span>
    </div>
  )
}
