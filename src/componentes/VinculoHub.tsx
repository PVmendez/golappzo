import { useState } from 'react'
import { Link } from 'react-router'
import { useSesion } from '../datos/cuenta'
import { usePerfil } from '../hooks/useCuenta'
import { ocultarVincular, vincularOculto } from '../logica/ahoraNo'
import { botonPrincipal, linkTexto } from './estilos'

/**
 * Hub con sesión de Google (US-12): tarjeta "¿Sos uno de este grupo?" o la línea
 * "Vinculado como Juan · Cambiar". Sin sesión no muestra nada.
 */
export function VinculoHub({ grupoId }: { grupoId: string }) {
  const { usuario } = useSesion()
  // Mientras el perfil se pide no se muestra nada (sin parpadeo). Si no se pudo bajar (celular
  // nuevo con la nube caída) usePerfil da la sesión sin vínculos y la tarjeta se ve igual.
  const yo = usePerfil(Boolean(usuario))
  const [oculto, setOculto] = useState(() => vincularOculto(grupoId))

  if (!usuario || !yo) return null
  const vinculo = yo.grupos.find((g) => g.grupoId === grupoId)

  if (vinculo)
    return (
      <p className="flex flex-wrap items-center justify-center gap-x-1 text-center text-lg text-niebla">
        <span className="font-semibold text-tiza">{`Vinculado como ${vinculo.jugadorNombre}`}</span>
        <span aria-hidden="true">·</span>
        <Link to="vincular" className={`${linkTexto} px-2 text-tiza`}>
          Cambiar
        </Link>
      </p>
    )

  if (oculto) return null

  function ahoraNo() {
    ocultarVincular(grupoId)
    setOculto(true)
  }

  return (
    <section aria-label="Vincular mi jugador" className="flex flex-col gap-3 border-l-4 border-equipo-a bg-panel/90 px-4 py-4">
      <p className="text-center text-xl font-bold">¿Sos uno de este grupo?</p>
      <Link to="vincular" className={botonPrincipal}>
        Vincular mi jugador
      </Link>
      <button type="button" onClick={ahoraNo} className={`${linkTexto} self-center`}>
        Ahora no
      </button>
    </section>
  )
}
