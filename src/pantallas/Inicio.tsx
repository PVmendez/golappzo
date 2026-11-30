import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { descargarGruposVinculados, entrarConGoogle, obtenerYo, useSesion } from '../datos/cuenta'
import { crearGrupo } from '../datos/grupos'
import { useEnLinea, useMisGrupos } from '../datos/hooks'
import { listarMisGrupos } from '../datos/misGrupos'
import { Avatar } from '../componentes/Avatar'
import { BotonGoogle } from '../componentes/BotonGoogle'
import { FormularioGrupo } from '../componentes/FormularioGrupo'
import { Logo } from '../componentes/Logo'
import { useRetomarPartido } from '../hooks/useRetomarPartido'
import { botonSecundario, linkTexto, tituloSeccion } from '../componentes/estilos'
import { nombreDePila, TEXTO_ERROR_ENTRAR } from '../logica/cuenta'
import { mostrarVincularDeNuevo } from '../logica/ahoraNo'

/** Inicio `/` (US-01): crear grupo, o elegir entre "Tus grupos", o entrar directo si hay uno solo. */
export function Inicio() {
  const navigate = useNavigate()
  // Se lee una sola vez al montar: si acabo de crear un grupo no quiero que me redirija.
  const [misGrupos] = useState(() => listarMisGrupos())
  // La lista que se ve sí es reactiva: al entrar con Google se suman los grupos vinculados (US-12).
  const lista = useMisGrupos()
  // `/?nuevo` viene del hub ("Crear otro grupo" / "Cambiar de grupo"): nunca redirige.
  const [busqueda] = useSearchParams()
  const nuevo = busqueda.has('nuevo')
  const mostrarLista = lista.length > 1 || (lista.length > 0 && (nuevo || misGrupos.length === 0))
  // Spec 0.5: solo al abrir la app (primera entrada del historial), no al navegar a `/` desde
  // adentro ("Ir al inicio"). Con varios grupos, si alguno tiene un partido en curso que marca
  // este celular, se entra directo al Juego; con uno solo lo decide el hub.
  const alAbrir = useLocation().key === 'default'
  const retomar = useRetomarPartido(
    misGrupos.map((g) => g.id),
    alAbrir && !nuevo && misGrupos.length > 1,
  )

  if (misGrupos.length === 1 && !nuevo)
    return <Navigate to={`/g/${misGrupos[0].id}`} replace state={alAbrir ? { retomar: true } : null} />
  if (retomar) return <Navigate to={retomar} replace />
  if (retomar === undefined) return null

  async function crear(nombre: string) {
    const grupo = await crearGrupo(nombre)
    navigate(`/g/${grupo.id}/jugadores`)
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-xl flex-col gap-8 px-5 pt-3 pb-8">
      <CuentaInicio />
      <header className="flex flex-col gap-3 text-center">
        <h1 className="mx-auto w-full max-w-[22rem]">
          <Logo className="block h-auto w-full" />
        </h1>
        <p className="text-lg text-niebla">Marcador de fútbol 5 y 7. Cada uno toca su nombre cuando hace un gol.</p>
      </header>

      {mostrarLista && (
        <section aria-labelledby="tus-grupos" className="flex flex-col gap-3">
          <h2 id="tus-grupos" className={tituloSeccion}>
            Tus grupos
          </h2>
          <ul className="flex flex-col gap-3">
            {lista.map((g) => (
              <li key={g.id}>
                <Link to={`/g/${g.id}`} className={`${botonSecundario} justify-start text-left`}>
                  <span className="truncate">{g.nombre}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <FormularioGrupo titulo={mostrarLista ? 'Crear otro grupo' : undefined} onCrear={crear} />

      <footer className="mt-auto flex justify-center">
        <Link to="/explorar" className={linkTexto}>
          Grupos públicos
        </Link>
      </footer>
    </main>
  )
}

/**
 * Arriba a la derecha (US-12): "Entrar con Google" (con señal y client ID) o el avatar con el
 * nombre de pila, que lleva a Mi perfil. Sin señal y sin sesión no se ve nada.
 */
function CuentaInicio() {
  const { usuario, googleClientId } = useSesion()
  const enLinea = useEnLinea()
  const [error, setError] = useState(false)
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined)
  const usuarioId = usuario?.id

  useEffect(() => () => clearTimeout(temporizador.current), [])

  // Con sesión (al abrir o recién entrado) se refrescan perfil y vínculos: los grupos vinculados
  // se suman a "Tus grupos" y se bajan los que faltan en el celular.
  useEffect(() => {
    if (!usuarioId) return
    obtenerYo()
      .then((yo) => (yo ? descargarGruposVinculados(yo) : undefined))
      .catch(() => {})
  }, [usuarioId])

  async function entrar(credencial: string) {
    clearTimeout(temporizador.current)
    setError(false)
    try {
      await entrarConGoogle(credencial)
      mostrarVincularDeNuevo()
    } catch {
      setError(true)
      temporizador.current = setTimeout(() => setError(false), 5000)
    }
  }

  return (
    <div className="flex min-h-12 flex-col items-end gap-1">
      {usuario ? (
        <Link
          to="/yo"
          className="corte flex min-h-12 items-center gap-3 py-1 pr-4 pl-1 text-xl font-bold [--corte:0.4rem] active:bg-tiza/15"
        >
          <Avatar nombre={usuario.nombre} foto={usuario.foto} />
          <span className="max-w-[12rem] truncate">{nombreDePila(usuario.nombre)}</span>
        </Link>
      ) : (
        enLinea && googleClientId && <BotonGoogle clientId={googleClientId} onCredencial={entrar} />
      )}
      <div aria-live="polite">
        {error && <p className="text-lg font-bold text-equipo-b">{TEXTO_ERROR_ENTRAR}</p>}
      </div>
    </div>
  )
}
