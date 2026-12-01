import type { FilaEstadisticas } from '../../shared/estadisticas'
import { LEYENDA_TABLA, largoBarra, textoEstrellas, unDecimal } from '../logica/estadisticas'
import { nombreConInvitado } from '../logica/resumen'

/** Fila de la tabla de US-08. La vista pública (US-12) no trae `jugadorId`. */
export type FilaTabla = Omit<FilaEstadisticas, 'jugadorId'> & { jugadorId?: string }

const celdaNum = 'px-1 py-3 text-right tabular-nums'

/** Tabla de goleadores: entra en 360 px (columnas numéricas angostas, el nombre se corta con "…"). */
export function TablaGoleadores({ filas }: { filas: readonly FilaTabla[] }) {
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
          {filas.map((f, i) => {
            const nombre = nombreConInvitado(f.nombre, f.invitado)
            return (
              <tr key={f.jugadorId ?? `${i}-${f.nombre}`} className="[counter-increment:posicion]">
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

/** Marcador grande de la tarjeta "Último partido" (US-08, también en la vista pública de US-12). */
export function MarcadorTarjeta({ a, b }: { a: number; b: number }) {
  return (
    <span className="titular grid grid-cols-[1fr_auto_1fr] items-stretch text-[clamp(3rem,16vw,5.5rem)] leading-none tabular-nums">
      <span className="bloque-a relative flex items-center justify-end overflow-hidden py-1 pr-4 text-noche [clip-path:polygon(0_0,100%_0,100%_100%,6%_100%)]">
        {a}
      </span>
      <span className="flex items-center bg-noche px-3 text-[0.5em] text-niebla"> – </span>
      <span className="bloque-b relative flex items-center overflow-hidden py-1 pl-4 text-noche [clip-path:polygon(0_0,100%_0,94%_100%,0_100%)]">
        {b}
      </span>
    </span>
  )
}
