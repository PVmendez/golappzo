import type { FilaTabla } from './TablaGoleadores'
import {
  LEYENDA_RESULTADOS,
  masGanador,
  ordenarPorResultados,
  textoGanadosDe,
  textoPorcentaje,
  tramosResultados,
} from '../logica/estadisticas'
import { nombreConInvitado } from '../logica/resumen'

const celdaNum = 'px-1 py-3 text-right tabular-nums'

/**
 * "Ganados y perdidos": bloque destacado con el más ganador y una tabla de posiciones con V, E,
 * D y % de victorias. Cada fila lleva una barra verde / gris / roja con la proporción de
 * resultados. Entra en 360 px como la tabla de goleadores.
 */
export function TablaResultados({ filas }: { filas: readonly FilaTabla[] }) {
  const ordenadas = ordenarPorResultados(filas)
  return (
    <div className="flex flex-col gap-4">
      <MasGanador fila={masGanador(ordenadas)} />
      <table className="w-full table-fixed border-collapse text-lg [counter-reset:posicion]">
        <colgroup>
          <col />
          <col className="w-[2.25rem]" />
          <col className="w-[2.25rem]" />
          <col className="w-[2.25rem]" />
          <col className="w-[4rem]" />
        </colgroup>
        <thead>
          <tr className="border-b-2 border-tiza/30 text-sm font-bold tracking-wide text-niebla uppercase">
            <th scope="col" className="py-2 pr-2 pl-9 text-left">
              Jugador
            </th>
            <th scope="col" className="px-1 py-2 text-right text-equipo-a">
              <abbr title="Ganados" className="no-underline">V</abbr>
            </th>
            <th scope="col" className="px-1 py-2 text-right">
              <abbr title="Empatados" className="no-underline">E</abbr>
            </th>
            <th scope="col" className="px-1 py-2 text-right text-vivo">
              <abbr title="Perdidos" className="no-underline">D</abbr>
            </th>
            <th scope="col" className="px-2 py-2 text-right">
              %
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-tiza/10">
          {ordenadas.map((f, i) => {
            const nombre = nombreConInvitado(f.nombre, f.invitado)
            const t = tramosResultados(f)
            return (
              <tr key={f.jugadorId ?? `${i}-${f.nombre}`} className="[counter-increment:posicion]">
                <th
                  scope="row"
                  title={nombre}
                  className="relative py-2.5 pr-2 pl-9 text-left before:absolute before:top-1/2 before:left-1 before:w-7 before:-translate-y-1/2 before:text-center before:font-titular before:text-[1.4rem] before:font-black before:text-niebla before:italic before:content-[counter(posicion)]"
                >
                  <span className="block truncate font-titular text-[1.35rem] leading-tight font-extrabold italic">{nombre}</span>
                  {/* Barra de resultados: solo visual, los números están en las celdas. */}
                  <span aria-hidden="true" className="mt-1 flex h-1.5 gap-px overflow-hidden [clip-path:polygon(0_0,100%_0,calc(100%-4px)_100%,0_100%)]">
                    {t.v > 0 && <span className="bg-equipo-a" style={{ width: `${t.v}%` }} />}
                    {t.e > 0 && <span className="bg-niebla/60" style={{ width: `${t.e}%` }} />}
                    {t.d > 0 && <span className="bg-vivo" style={{ width: `${t.d}%` }} />}
                  </span>
                </th>
                <td className={`${celdaNum} font-semibold text-equipo-a`}>{f.victorias}</td>
                <td className={celdaNum}>{f.empates}</td>
                <td className={`${celdaNum} text-vivo`}>{f.derrotas}</td>
                <td className={`${celdaNum} pr-2 font-titular text-[1.75rem] font-black text-tiza italic`}>
                  {textoPorcentaje(f.porcentajeVictorias)}
                  <span className="ml-0.5 text-[0.55em] text-niebla">%</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="px-2 text-sm text-niebla">{LEYENDA_RESULTADOS}</p>
    </div>
  )
}

/**
 * Zócalo "Más ganador": el % en un bloque claro cortado en diagonal y, al lado, el nombre con
 * "5 ganados de 7". Repite la primera fila de la tabla, por eso es solo visual.
 */
function MasGanador({ fila }: { fila: FilaTabla | null }) {
  if (!fila) return null
  return (
    <div aria-hidden="true" className="grid grid-cols-[auto_1fr] items-stretch bg-panel/90 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)]">
      <span className="boton-tv titular flex items-end gap-0.5 py-2 pr-6 pl-4 text-[clamp(3.75rem,19vw,5.5rem)] leading-[0.8] tabular-nums [clip-path:polygon(0_0,100%_0,calc(100%-1.1rem)_100%,0_100%)]">
        {textoPorcentaje(fila.porcentajeVictorias)}
        <span className="pb-1 text-[0.4em]">%</span>
      </span>
      <span className="flex min-w-0 flex-col justify-center gap-1 py-2 pr-3 pl-2">
        <span className="text-xs font-bold tracking-[0.2em] text-equipo-a uppercase">Más ganador</span>
        <span className="titular text-[clamp(1.5rem,7.5vw,2.1rem)] break-words">{nombreConInvitado(fila.nombre, fila.invitado)}</span>
        <span className="text-sm font-semibold text-niebla">{textoGanadosDe(fila.victorias, fila.pj)}</span>
      </span>
    </div>
  )
}
