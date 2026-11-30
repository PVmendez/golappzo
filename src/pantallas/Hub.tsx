import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { useMisGrupos } from '../datos/hooks'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario } from '../componentes/estilos'
import { compartirLink, datosCompartirGrupo, type ResultadoCompartir } from '../logica/compartir'
import { useGrupoCargado } from './CargaGrupo'

/** Hub del grupo `/g/:grupoId` (US-01). Es el link que se comparte. */
export function Hub() {
  const grupo = useGrupoCargado()
  const misGrupos = useMisGrupos()
  const [resultado, setResultado] = useState<ResultadoCompartir | null>(null)
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined)

  useEffect(() => () => clearTimeout(temporizador.current), [])

  async function compartir() {
    const r = await compartirLink(datosCompartirGrupo(grupo.nombre, grupo.id, window.location.origin))
    setResultado(r)
    clearTimeout(temporizador.current)
    if (r === 'copiado') temporizador.current = setTimeout(() => setResultado(null), 3000)
  }

  const url = `${window.location.origin}/g/${grupo.id}`

  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-5 py-6">
        <h1 className="text-4xl font-black break-words">{grupo.nombre}</h1>
        <nav aria-label="Acciones del grupo" className="flex flex-col gap-4">
          <Link to="armar" className={botonPrincipal}>
            Armar partido
          </Link>
          <Link to="estadisticas" className={botonSecundario}>
            Estadísticas
          </Link>
          <Link to="jugadores" className={botonSecundario}>
            Jugadores
          </Link>
          <button type="button" onClick={compartir} className={botonSecundario}>
            Compartir link
          </button>
        </nav>
        <div aria-live="polite" className="min-h-8 text-center text-xl font-bold">
          {resultado === 'copiado' && <p className="text-equipo-a">Link copiado</p>}
          {resultado === 'error' && (
            <p className="font-normal break-all">
              Copiá este link y mandalo al grupo: <span className="font-bold">{url}</span>
            </p>
          )}
        </div>
        <footer className="mt-auto flex justify-center pt-4">
          <Link
            to="/?nuevo"
            className="flex min-h-12 items-center px-4 text-lg underline underline-offset-4 opacity-80 active:opacity-100"
          >
            {misGrupos.length > 1 ? 'Cambiar de grupo' : 'Crear otro grupo'}
          </Link>
        </footer>
      </main>
    </div>
  )
}
