import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router'
import type { GrupoPublico } from '../../shared/tipos'
import { buscarPublicos } from '../datos/cuenta'
import { BarraVolver } from '../componentes/BarraVolver'
import { botonPrincipal, campoTexto, tituloPantalla } from '../componentes/estilos'
import { TEXTO_BUSQUEDA_VACIA, TEXTO_PUBLICOS_SIN_RED, TEXTO_SIN_PUBLICOS, textoPartidos } from '../logica/cuenta'

const PAUSA_BUSQUEDA_MS = 300

type Estado = { tipo: 'cargando' } | { tipo: 'listo'; q: string; grupos: GrupoPublico[] } | { tipo: 'error' }

/** Grupos públicos `/explorar` (US-12): lista con búsqueda por nombre. */
export function Explorar() {
  const [texto, setTexto] = useState('')
  const [q, setQ] = useState('')
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [vuelta, setVuelta] = useState(0)
  const idBusqueda = useId()

  // Filtra mientras se escribe, con una pausa para no pedir una vez por letra.
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim()), PAUSA_BUSQUEDA_MS)
    return () => clearTimeout(t)
  }, [texto])

  useEffect(() => {
    let vivo = true
    buscarPublicos(q).then(
      (grupos) => vivo && setEstado({ tipo: 'listo', q, grupos }),
      () => vivo && setEstado({ tipo: 'error' }),
    )
    return () => {
      vivo = false
    }
  }, [q, vuelta])

  function reintentar() {
    setEstado({ tipo: 'cargando' })
    setVuelta((v) => v + 1)
  }

  return (
    <div className="flex min-h-full flex-col">
      <BarraVolver a="/" />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 py-6">
        <h1 className={tituloPantalla}>Grupos públicos</h1>
        <div className="flex flex-col gap-2">
          <label htmlFor={idBusqueda} className="text-lg font-semibold">
            Buscar por nombre
          </label>
          <input
            id={idBusqueda}
            type="text"
            autoComplete="off"
            enterKeyHint="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Ej: Fútbol de los martes"
            className={campoTexto}
          />
        </div>
        <Resultados estado={estado} onReintentar={reintentar} />
      </main>
    </div>
  )
}

function Resultados({ estado, onReintentar }: { estado: Estado; onReintentar: () => void }) {
  if (estado.tipo === 'cargando')
    return (
      <p role="status" className="text-xl text-niebla">
        Cargando…
      </p>
    )
  if (estado.tipo === 'error')
    return (
      <div className="flex flex-col items-center gap-5 py-6 text-center">
        <p className="text-2xl font-bold">{TEXTO_PUBLICOS_SIN_RED}</p>
        <button type="button" onClick={onReintentar} className={botonPrincipal}>
          Reintentar
        </button>
      </div>
    )
  if (estado.grupos.length === 0)
    return <p className="py-6 text-center text-2xl font-bold">{estado.q ? TEXTO_BUSQUEDA_VACIA : TEXTO_SIN_PUBLICOS}</p>
  return (
    <ul className="flex flex-col gap-2">
      {estado.grupos.map((g) => (
        <li key={g.idPublico}>
          <Link
            to={`/publico/${g.idPublico}`}
            className="corte flex min-h-16 items-center justify-between gap-3 bg-panel/90 px-5 py-3 shadow-[inset_4px_0_0_var(--color-equipo-a)] [--corte:0.5rem] active:bg-tiza/10"
          >
            <span className="titular min-w-0 text-[1.6rem] break-words">{g.nombre}</span>
            <span className="shrink-0 text-lg text-niebla tabular-nums">{textoPartidos(g.partidos)}</span>
          </Link>
        </li>
      ))}
    </ul>
  )
}
