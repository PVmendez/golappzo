import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'
import type { Jugador } from '../../shared/tipos'
import { desvincular, JugadorVinculadoError, useInfoGrupo, useVinculo, vincularJugador } from '../datos/cuenta'
import { useEnLinea, useJugadores } from '../datos/hooks'
import { NombreTomadoError, sumarme } from '../datos/jugadorGlobal'
import { normalizarNombre } from '../datos/nombres'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario, linkTexto, tituloPantalla } from '../componentes/estilos'
import { useSesionConfirmada } from '../hooks/useCuenta'
import { nombreJugadorDe, TEXTO_NECESITA_CONEXION, textoJugadorTomado, textoNombreTomado } from '../logica/cuenta'
import type { EstadoNombreJugador } from './NombreJugador'
import { useGrupoCargado } from './CargaGrupo'

/**
 * Elegir mi jugador `/g/:grupoId/vincular` (US-12, US-14). Sin sesión vuelve al hub. No muestra
 * jugadores vinculados a otras cuentas y ofrece "Sumarme como Valentino".
 */
export function Vincular() {
  const grupo = useGrupoCargado()
  const navigate = useNavigate()
  const usuario = useSesionConfirmada()
  const actual = useVinculo(grupo.id)?.jugadorId
  const jugadores = useJugadores(grupo.id)
  const info = useInfoGrupo(grupo.id)
  const enLinea = useEnLinea()
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [nombreTomado, setNombreTomado] = useState(false)

  if (usuario === null) return <Navigate to={`/g/${grupo.id}`} replace />
  // Mientras la nube confirma la sesión no se muestra nada (evita tocar un botón que después redirige).
  if (usuario === undefined || jugadores === undefined) return null

  const ajenos = new Set((info?.vinculados ?? []).filter((id) => id !== actual))
  const habituales = jugadores.filter((j) => !j.invitado && !ajenos.has(j.id))
  const deshabilitado = !enLinea || enviando
  const miNombre = nombreJugadorDe(usuario)
  // Si hay un habitual libre con mi nombre, lo elijo de la lista en vez de sumarme otra vez.
  const hayLibreConMiNombre = habituales.some((j) => j.id !== actual && normalizarNombre(j.nombre) === normalizarNombre(miNombre))

  async function sumarmeAhora() {
    setEnviando(true)
    setError(null)
    setNombreTomado(false)
    try {
      await sumarme(grupo.id)
      navigate(`/g/${grupo.id}`)
    } catch (e) {
      if (e instanceof NombreTomadoError) setNombreTomado(true)
      else setError('No se pudo sumar. Probá de nuevo.')
      setEnviando(false)
    }
  }

  async function elegir(jugador: Jugador) {
    setEnviando(true)
    setError(null)
    setNombreTomado(false)
    try {
      await vincularJugador(grupo.id, jugador.id)
      navigate(`/g/${grupo.id}`)
    } catch (e) {
      setError(e instanceof JugadorVinculadoError ? textoJugadorTomado(jugador.nombre) : 'No se pudo vincular. Probá de nuevo.')
      setEnviando(false)
    }
  }

  async function soltar() {
    setEnviando(true)
    setError(null)
    try {
      await desvincular(grupo.id)
      navigate(`/g/${grupo.id}`)
    } catch {
      setError('No se pudo desvincular. Probá de nuevo.')
      setEnviando(false)
    }
  }

  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 py-6">
        <h1 className={tituloPantalla}>¿Cuál sos vos?</h1>
        <p className="text-xl text-niebla">Elegí tu jugador. Así ves tus estadísticas desde cualquier celular.</p>
        {!enLinea && <p className="text-xl font-bold text-equipo-b">{TEXTO_NECESITA_CONEXION}</p>}
        {!hayLibreConMiNombre && (
          <button type="button" disabled={deshabilitado} onClick={sumarmeAhora} className={botonPrincipal}>
            <span className="truncate">{`Sumarme como ${miNombre}`}</span>
          </button>
        )}
        <div aria-live="polite" className="flex flex-col items-start">
          {error && <p className="text-xl font-bold text-equipo-b">{error}</p>}
          {nombreTomado && (
            <>
              <p className="text-xl font-bold text-equipo-b">{textoNombreTomado(miNombre)}</p>
              <Link to="/yo/nombre" state={{ volver: `/g/${grupo.id}/vincular` } satisfies EstadoNombreJugador} className={linkTexto}>
                Cambiar mi nombre de jugador
              </Link>
            </>
          )}
        </div>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {habituales.map((j) => (
            <li key={j.id}>
              <button
                type="button"
                disabled={deshabilitado}
                onClick={() => elegir(j)}
                className={`${j.id === actual ? botonPrincipal : botonSecundario} disabled:opacity-50`}
              >
                <span className="truncate">
                  {j.nombre}
                  {j.id === actual && ' (vos)'}
                </span>
              </button>
            </li>
          ))}
        </ul>
        {actual && (
          <footer className="mt-auto flex justify-center pt-4">
            <button type="button" disabled={deshabilitado} onClick={soltar} className={linkTexto}>
              Desvincular
            </button>
          </footer>
        )}
      </main>
    </div>
  )
}
