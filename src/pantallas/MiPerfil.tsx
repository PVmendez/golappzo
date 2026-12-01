import { useMemo, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import type { GrupoDeUsuario } from '../../shared/tipos'
import { desvincular, salir } from '../datos/cuenta'
import { useEnLinea, useMisGrupos } from '../datos/hooks'
import { Avatar } from '../componentes/Avatar'
import { BarraVolver } from '../componentes/BarraVolver'
import { botonSecundario, linkTexto, tituloPantalla, tituloSeccion } from '../componentes/estilos'
import { usePerfil, useSesionConfirmada } from '../hooks/useCuenta'
import {
  nombreJugadorDe,
  ordenarPorUso,
  TEXTO_NECESITA_CONEXION,
  TEXTO_SIN_VINCULOS,
  textoPromedioEstrellas,
  totalPerfil,
  type NumerosJugador,
} from '../logica/cuenta'
import { textoPorcentaje, tramosResultados } from '../logica/estadisticas'
import type { EstadoNombreJugador } from './NombreJugador'

/**
 * Mi perfil `/yo` (US-12, US-14): "Tus números en todos los grupos" arriba, el nombre de jugador
 * con "Cambiar" y una fila por grupo vinculado. Sin sesión vuelve al Inicio.
 */
export function MiPerfil() {
  const navigate = useNavigate()
  const usuario = useSesionConfirmada()
  const yo = usePerfil(Boolean(usuario))
  const misGrupos = useMisGrupos()
  const enLinea = useEnLinea()
  const [saliendo, setSaliendo] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const grupos = useMemo(
    () => ordenarPorUso(yo?.grupos ?? [], new Map(misGrupos.map((g) => [g.id, g.ultimoUso]))),
    [yo, misGrupos],
  )

  if (usuario === null || yo === null) return <Navigate to="/" replace />
  if (usuario === undefined || yo === undefined)
    return (
      <div className="flex min-h-full flex-col">
        <BarraVolver a="/" />
        <p role="status" className="px-5 py-6 text-xl text-niebla">
          Cargando…
        </p>
      </div>
    )

  const perfil = yo.usuario ?? usuario
  const nombreJugador = nombreJugadorDe({ nombre: perfil.nombre, nombreJugador: perfil.nombreJugador ?? usuario.nombreJugador })
  const total = totalPerfil(grupos)

  async function cerrarSesion() {
    setSaliendo(true)
    setError(null)
    try {
      await salir()
      navigate('/', { replace: true })
    } catch {
      setError('No se pudo salir. Probá de nuevo.')
      setSaliendo(false)
    }
  }

  async function soltar(g: GrupoDeUsuario) {
    setError(null)
    try {
      await desvincular(g.grupoId)
    } catch {
      setError('No se pudo desvincular. Probá de nuevo.')
    }
  }

  return (
    <div className="flex min-h-full flex-col">
      <BarraVolver a="/" />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-7 px-5 py-6">
        <header className="flex items-center gap-4">
          <Avatar nombre={perfil.nombre} foto={perfil.foto} className="size-20 text-[2.5rem]" />
          <h1 className={`min-w-0 ${tituloPantalla}`}>{perfil.nombre}</h1>
        </header>

        <section aria-labelledby="perfil-total" className="flex flex-col gap-3">
          <h2 id="perfil-total" className={tituloSeccion}>
            Tus números en todos los grupos
          </h2>
          <Numeros numeros={total} grande />
        </section>

        <p className="flex items-center justify-between gap-2 text-xl">
          <span className="min-w-0 break-words font-semibold">{`Nombre de jugador: ${nombreJugador}`}</span>
          <span className="flex shrink-0 items-center">
            <span aria-hidden="true" className="text-niebla">
              ·
            </span>
            <Link to="/yo/nombre" state={{ volver: '/yo' } satisfies EstadoNombreJugador} className={`${linkTexto} px-2`}>
              Cambiar
            </Link>
          </span>
        </p>

        <section aria-labelledby="perfil-grupos" className="flex flex-col gap-3">
          <h2 id="perfil-grupos" className={tituloSeccion}>
            Tus grupos vinculados
          </h2>
          {grupos.length === 0 ? (
            <p className="text-xl text-niebla">{TEXTO_SIN_VINCULOS}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {grupos.map((g) => (
                <li key={g.grupoId} className="flex flex-col bg-panel/90 shadow-[inset_4px_0_0_var(--color-equipo-a)]">
                  <Link to={`/g/${g.grupoId}`} className="flex flex-col gap-2 px-4 pt-3 pb-2 active:bg-tiza/10">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="titular text-[1.6rem] break-words">{g.nombre}</span>
                      <span className="text-lg text-niebla">como {g.jugadorNombre}</span>
                    </span>
                    <Numeros numeros={g} />
                  </Link>
                  <button
                    type="button"
                    disabled={!enLinea}
                    onClick={() => soltar(g)}
                    className={`${linkTexto} self-end text-base`}
                  >
                    Desvincular
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div aria-live="polite">{error && <p className="text-xl font-bold text-equipo-b">{error}</p>}</div>

        <footer className="mt-auto flex flex-col items-center gap-2 pt-4">
          <button type="button" disabled={!enLinea || saliendo} onClick={cerrarSesion} className={`${botonSecundario} disabled:opacity-50`}>
            Salir
          </button>
          {!enLinea && <p className="text-lg font-bold text-equipo-b">{TEXTO_NECESITA_CONEXION}</p>}
        </footer>
      </main>
    </div>
  )
}

/** PJ, G, A y ★ en columnas; cada número en su propio elemento. */
function Numeros({ numeros, grande = false }: { numeros: NumerosJugador; grande?: boolean }) {
  const columnas: [string, string, string][] = [
    ['PJ', 'Partidos jugados', String(numeros.pj)],
    ['G', 'Goles', String(numeros.goles)],
    ['A', 'Asistencias', String(numeros.asistencias)],
    ['★', 'Promedio de estrellas', textoPromedioEstrellas(numeros.estrellas)],
  ]
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-4 gap-2">
        {columnas.map(([sigla, nombre, valor]) => (
          <div key={sigla} className="flex flex-col items-center">
            <dt className="text-sm font-bold tracking-wide text-niebla uppercase">
              <abbr title={nombre} className="no-underline">
                {sigla}
              </abbr>
            </dt>
            <dd className={`titular tabular-nums ${grande ? 'text-[clamp(2.5rem,12vw,3.5rem)]' : 'text-[1.75rem]'}`}>{valor}</dd>
          </div>
        ))}
      </dl>
      <Resultados numeros={numeros} grande={grande} />
    </div>
  )
}

/** Ganados, empatados y perdidos con su barra y el % de victorias. Sin partidos no se muestra. */
function Resultados({ numeros, grande }: { numeros: NumerosJugador; grande: boolean }) {
  const r = { victorias: numeros.victorias ?? 0, empates: numeros.empates ?? 0, derrotas: numeros.derrotas ?? 0 }
  const total = r.victorias + r.empates + r.derrotas
  if (total === 0) return null
  const t = tramosResultados(r)
  const porcentaje = textoPorcentaje((r.victorias / total) * 100)
  return (
    <div className="flex flex-col gap-1.5">
      <div aria-hidden="true" className={`flex gap-px overflow-hidden ${grande ? 'h-2.5' : 'h-1.5'}`}>
        {t.v > 0 && <span className="bg-equipo-a" style={{ width: `${t.v}%` }} />}
        {t.e > 0 && <span className="bg-niebla/60" style={{ width: `${t.e}%` }} />}
        {t.d > 0 && <span className="bg-vivo" style={{ width: `${t.d}%` }} />}
      </div>
      <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-lg font-semibold tabular-nums">
        <span className="sr-only">{`${r.victorias} ganados, ${r.empates} empatados, ${r.derrotas} perdidos.`}</span>
        <span aria-hidden="true">
          <span className="text-equipo-a">{r.victorias} V</span>
          <span className="text-niebla"> · </span>
          <span>{r.empates} E</span>
          <span className="text-niebla"> · </span>
          <span className="text-vivo">{r.derrotas} D</span>
        </span>
        <span className={grande ? 'titular text-[1.75rem]' : ''}>{porcentaje}% ganados</span>
      </p>
    </div>
  )
}
