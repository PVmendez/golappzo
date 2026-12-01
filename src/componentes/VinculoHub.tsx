import { useState } from 'react'
import { Link } from 'react-router'
import type { Id } from '../../shared/tipos'
import { useVinculo, vincularJugador } from '../datos/cuenta'
import { useJugadores } from '../datos/hooks'
import { NombreTomadoError, sumarme } from '../datos/jugadorGlobal'
import { useYoEnGrupo } from '../hooks/useYoEnGrupo'
import { ocultarVincular, vincularOculto } from '../logica/ahoraNo'
import { nombreJugadorDe, textoNombreTomado } from '../logica/cuenta'
import type { EstadoNombreJugador } from '../pantallas/NombreJugador'
import { botonPrincipal, botonSecundario, linkTexto } from './estilos'

const tarjeta = 'flex flex-col gap-3 border-l-4 border-equipo-a bg-panel/90 px-4 py-4'

/**
 * Hub con sesión de Google (US-14): "Jugás como Valentino · No soy yo", la tarjeta "No estás en
 * este grupo" (Sumarme / Soy otro de la lista / Ahora no) o "¿Cuál sos vos?" con los candidatos.
 * Sin sesión no muestra nada. Sin señal, solo el último vínculo conocido.
 */
export function VinculoHub({ grupoId }: { grupoId: Id }) {
  const { usuario, enLinea, resultado, setResultado } = useYoEnGrupo(grupoId)
  const vinculo = useVinculo(grupoId)
  const jugadores = useJugadores(grupoId)
  const [oculto, setOculto] = useState(() => vincularOculto(grupoId))
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<'tomado' | 'otro' | null>(null)

  if (!usuario) return null
  const miNombre = nombreJugadorDe(usuario)

  // Vinculado según la nube (recién preguntado) o, mientras tanto / sin señal, según el cache.
  const vinculadoA =
    resultado && (resultado.estado === 'vinculado' || resultado.estado === 'auto')
      ? (resultado.jugadorId ?? vinculo?.jugadorId)
      : resultado
        ? undefined
        : vinculo?.jugadorId
  if (vinculadoA) {
    const nombre = jugadores?.find((j) => j.id === vinculadoA)?.nombre ?? (vinculo?.jugadorId === vinculadoA ? vinculo.jugadorNombre : miNombre)
    return (
      <p className="flex flex-wrap items-center justify-center gap-x-1 text-center text-lg text-niebla">
        <span className="font-semibold text-tiza">{`Jugás como ${nombre}`}</span>
        <span aria-hidden="true">·</span>
        <Link to="vincular" className={`${linkTexto} px-2 text-tiza`}>
          No soy yo
        </Link>
      </p>
    )
  }

  // "No estás" y "¿Cuál sos vos?" solo con respuesta de la nube (sin señal no aparecen).
  if (!resultado || !enLinea) return null

  const mensajeError =
    error === 'tomado' ? (
      <>
        <p className="text-center text-xl font-bold text-equipo-b">{textoNombreTomado(miNombre)}</p>
        <Link to="/yo/nombre" state={{ volver: `/g/${grupoId}` } satisfies EstadoNombreJugador} className={`${linkTexto} self-center`}>
          Cambiar mi nombre de jugador
        </Link>
      </>
    ) : error === 'otro' ? (
      <p className="text-center text-xl font-bold text-equipo-b">No se pudo. Probá de nuevo.</p>
    ) : null

  async function elegir(jugadorId: Id) {
    setEnviando(true)
    setError(null)
    try {
      await vincularJugador(grupoId, jugadorId)
      setResultado({ estado: 'vinculado', jugadorId })
    } catch {
      setError('otro')
    }
    setEnviando(false)
  }

  async function sumarmeAhora() {
    setEnviando(true)
    setError(null)
    try {
      const jugadorId = await sumarme(grupoId)
      setResultado({ estado: 'vinculado', jugadorId })
    } catch (e) {
      setError(e instanceof NombreTomadoError ? 'tomado' : 'otro')
    }
    setEnviando(false)
  }

  if (resultado.estado === 'elegir') {
    return (
      <section aria-label="¿Cuál sos vos?" className={tarjeta}>
        <p className="text-center text-xl font-bold">¿Cuál sos vos?</p>
        <ul className="flex flex-col gap-3">
          {(resultado.candidatos ?? []).map((c) => (
            <li key={c.jugadorId}>
              <button type="button" disabled={enviando} onClick={() => elegir(c.jugadorId)} className={`${botonSecundario} py-3 disabled:opacity-50`}>
                <span className="min-w-0 break-words text-center leading-tight">{c.nombre}</span>
              </button>
            </li>
          ))}
        </ul>
        <div aria-live="polite" className="flex flex-col">
          {mensajeError}
        </div>
        <Link to="vincular" className={`${linkTexto} self-center`}>
          Soy otro de la lista
        </Link>
      </section>
    )
  }

  if (oculto) return null

  function ahoraNo() {
    ocultarVincular(grupoId)
    setOculto(true)
  }

  return (
    <section aria-label="No estás en este grupo" className={tarjeta}>
      <p className="text-center text-xl font-bold">No estás en este grupo</p>
      <button type="button" disabled={enviando} onClick={sumarmeAhora} className={`${botonPrincipal} py-3`}>
        <span className="min-w-0 text-balance break-words text-center leading-tight">{`Sumarme como ${miNombre}`}</span>
      </button>
      <div aria-live="polite" className="flex flex-col">
        {mensajeError}
      </div>
      <div className="flex flex-wrap items-center justify-center gap-x-2">
        <Link to="vincular" className={linkTexto}>
          Soy otro de la lista
        </Link>
        <button type="button" onClick={ahoraNo} className={linkTexto}>
          Ahora no
        </button>
      </div>
    </section>
  )
}
