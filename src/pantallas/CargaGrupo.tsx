import type { ReactNode } from 'react'
import { Link, Outlet, useOutletContext, useParams } from 'react-router'
import type { Grupo } from '../../shared/tipos'
import { useCargaGrupo, useSincronizacion } from '../datos/hooks'
import { botonPrincipal } from '../componentes/estilos'

/**
 * Carga de un grupo (spec 0.3); envuelve a todas las rutas `/g/:grupoId/...`.
 * Lo local se muestra enseguida y en paralelo se baja lo de la nube. Si el grupo no está en
 * el celular, muestra "no existe" o "sin señal" según lo que responda la nube.
 */
export function CargaGrupo() {
  const { grupoId } = useParams()
  const { estado, grupo, reintentar } = useCargaGrupo(grupoId)
  useSincronizacion(estado === 'listo' ? grupoId : undefined)

  if (estado === 'listo' && grupo) return <Outlet context={{ grupo } satisfies ContextoGrupo} />

  if (estado === 'no-existe')
    return (
      <Aviso texto="Este grupo no existe. Revisá el link.">
        <Link to="/" className={botonPrincipal}>
          Ir al inicio
        </Link>
      </Aviso>
    )

  if (estado === 'sin-red')
    return (
      <Aviso texto="No pudimos cargar el grupo. Revisá la señal y probá de nuevo.">
        <button type="button" onClick={reintentar} className={botonPrincipal}>
          Reintentar
        </button>
      </Aviso>
    )

  return (
    <main className="flex h-full items-center justify-center p-6">
      <p role="status" className="text-xl text-niebla">
        Cargando…
      </p>
    </main>
  )
}

function Aviso({ texto, children }: { texto: string; children: ReactNode }) {
  return (
    <main className="mx-auto flex h-full w-full max-w-xl flex-col items-center justify-center gap-8 p-6 text-center">
      <p role="alert" className="text-2xl font-bold">
        {texto}
      </p>
      {children}
    </main>
  )
}

interface ContextoGrupo {
  grupo: Grupo
}

/** El grupo ya cargado, para las pantallas hijas de `/g/:grupoId`. */
export function useGrupoCargado(): Grupo {
  return useOutletContext<ContextoGrupo>().grupo
}
