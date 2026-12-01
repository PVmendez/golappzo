import { useState, type FormEvent } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router'
import type { Usuario } from '../../shared/tipos'
import { confirmarNombreJugador } from '../datos/jugadorGlobal'
import { listarMisGrupos } from '../datos/misGrupos'
import { BarraVolver } from '../componentes/BarraVolver'
import { botonPrincipal, campoTexto, tituloPantalla } from '../componentes/estilos'
import { useSesionConfirmada } from '../hooks/useCuenta'
import { LARGO_NOMBRE_JUGADOR, nombreJugadorDe, TEXTO_ERROR_NOMBRE_JUGADOR } from '../logica/cuenta'
import { buscarmeEnGrupos } from '../hooks/useYoEnGrupo'

/** Estado de navegación de `/yo/nombre`: a dónde volver y si viene del primer ingreso con Google. */
export interface EstadoNombreJugador {
  volver?: string
  primeraVez?: boolean
}

/**
 * ¿Cómo te dicen en la cancha? `/yo/nombre` (US-14). Se abre sola tras entrar con Google si la
 * cuenta no tiene nombre de jugador, y desde Mi perfil ("Cambiar"). Sin sesión vuelve al Inicio.
 */
export function NombreJugador() {
  const usuario = useSesionConfirmada()
  if (usuario === null) return <Navigate to="/" replace />
  if (usuario === undefined)
    return (
      <p role="status" className="px-5 py-6 text-xl text-niebla">
        Cargando…
      </p>
    )
  return <Formulario usuario={usuario} />
}

function Formulario({ usuario }: { usuario: Usuario }) {
  const navigate = useNavigate()
  const estado = (useLocation().state ?? {}) as EstadoNombreJugador
  const [nombre, setNombre] = useState(() => nombreJugadorDe(usuario))
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(false)
  const limpio = nombre.trim()

  async function guardar(e: FormEvent) {
    e.preventDefault()
    if (!limpio || enviando) return
    setEnviando(true)
    setError(false)
    try {
      await confirmarNombreJugador(limpio)
    } catch {
      setError(true)
      setEnviando(false)
      return
    }
    // Primer ingreso: con el nombre elegido, la app te busca en los grupos del celular.
    if (estado.primeraVez) buscarmeEnGrupos(listarMisGrupos().map((g) => g.id))
    navigate(estado.volver ?? '/', { replace: true })
  }

  return (
    <div className="flex min-h-full flex-col">
      {estado.volver && <BarraVolver a={estado.volver} />}
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-5 py-8">
        <h1 className={tituloPantalla}>¿Cómo te dicen en la cancha?</h1>
        <p className="text-xl text-niebla">Así te encontramos en todos tus grupos.</p>
        <form onSubmit={guardar} className="flex flex-col gap-5">
          <label className="flex flex-col gap-2">
            <span className="sr-only">Nombre de jugador</span>
            <input
              type="text"
              value={nombre}
              maxLength={LARGO_NOMBRE_JUGADOR}
              autoComplete="nickname"
              onChange={(e) => setNombre(e.target.value)}
              className={`${campoTexto} titular text-[2rem]`}
            />
          </label>
          <div aria-live="polite">{error && <p className="text-xl font-bold text-equipo-b">{TEXTO_ERROR_NOMBRE_JUGADOR}</p>}</div>
          <button type="submit" disabled={!limpio || enviando} className={botonPrincipal}>
            Listo
          </button>
        </form>
      </main>
    </div>
  )
}
