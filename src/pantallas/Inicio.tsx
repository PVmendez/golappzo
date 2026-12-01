import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import type { Id } from '../../shared/tipos'
import { descargarGruposVinculados, entrarConGoogle, obtenerYo, useSesion } from '../datos/cuenta'
import { useEnLinea, useMarcador, useMisGrupos } from '../datos/hooks'
import { listarMisGrupos, type MiGrupo } from '../datos/misGrupos'
import { Avatar } from '../componentes/Avatar'
import { BotonGoogle } from '../componentes/BotonGoogle'
import { IconoLupa } from '../componentes/Iconos'
import { Logo } from '../componentes/Logo'
import { botonPrincipal, botonSecundario } from '../componentes/estilos'
import { useGruposEnVivo } from '../hooks/useGruposEnVivo'
import { useRetomarPartido } from '../hooks/useRetomarPartido'
import { buscarmeEnGrupos } from '../hooks/useYoEnGrupo'
import type { EstadoNombreJugador } from './NombreJugador'
import { nombreDePila, TEXTO_ERROR_ENTRAR, textoBienvenidaSinGrupos } from '../logica/cuenta'
import { ordenarConEnVivo, TEXTO_BAJADA, TEXTO_MIS_GRUPOS_VACIO, textoUltimoUso } from '../logica/grupos'
import { mostrarVincularDeNuevo } from '../logica/ahoraNo'

/**
 * Inicio `/` (US-13): apertura de transmisión con el logo Placa, "Mis grupos" (los partidos en
 * curso primero, "EN VIVO") y, fijos al pie, "Buscar grupos" y "Crear grupo".
 * Spec 0.5: al abrir la app, si este celular marca un partido en curso, entra directo al Juego.
 */
export function Inicio() {
  // Se lee una sola vez al montar: la regla de retomar mira los grupos que había al abrir.
  const [alAbrirGrupos] = useState(() => listarMisGrupos())
  const lista = useMisGrupos()
  const [busqueda] = useSearchParams()
  const nuevo = busqueda.has('nuevo')
  // Solo al abrir la app (primera entrada del historial), no al navegar a `/` desde adentro.
  const alAbrir = useLocation().key === 'default'
  const retomar = useRetomarPartido(
    alAbrirGrupos.map((g) => g.id),
    alAbrir && !nuevo,
  )

  // `/?nuevo` (links viejos del hub) ahora es el Inicio a secas.
  if (nuevo) return <Navigate to="/" replace />
  if (retomar) return <Navigate to={retomar} replace />
  if (retomar === undefined) return null

  return (
    <div className="relative flex min-h-full flex-col overflow-x-clip">
      <div className="relative z-10 mx-auto flex w-full max-w-2xl items-start justify-between gap-3 px-4 pt-3">
        <ChipSinSenal />
        <CuentaInicio />
      </div>
      <main className="relative mx-auto flex w-full max-w-2xl flex-1 flex-col gap-8 px-4 pt-2 pb-6">
        <Apertura />
        <MisGrupos grupos={lista} />
      </main>
      <AccionesPie />
    </div>
  )
}

/** Cabecera: cintas en diagonal, logo grande con barrido y la bajada como zócalo de TV. */
function Apertura() {
  return (
    <header className="relative flex flex-col items-center gap-4 pt-4">
      {/* Cintas decorativas que cruzan detrás del logo (el contenedor recorta lo que sobra). */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-x-[-30%] top-[8%] h-[70%]">
        <span className="cinta top-[18%] left-[-5%] h-[34%] w-[62%] bg-equipo-a/25" />
        <span className="cinta top-[46%] right-[-6%] h-[16%] w-[58%] bg-equipo-b/30 [animation-delay:60ms]" />
        <span className="cinta top-[66%] left-[12%] h-[5%] w-[80%] bg-tiza/20 [animation-delay:100ms]" />
      </div>
      <h1 className="animar-barrido relative w-full max-w-[34rem] drop-shadow-[0_10px_24px_rgba(0,0,0,0.65)]">
        <Logo className="block h-auto min-h-[16.7dvh] w-full" />
      </h1>
      <p className="corte titular relative flex max-w-full items-center gap-3 bg-panel/95 py-2 pr-5 pl-4 text-[1.3rem] text-niebla shadow-[inset_0.4rem_0_0_var(--color-equipo-a)] [--corte:0.5rem] sm:text-[1.6rem]">
        {TEXTO_BAJADA}
      </p>
    </header>
  )
}

/** "Mis grupos": una fila por grupo del celular; los que tienen partido en curso van primero. */
function MisGrupos({ grupos }: { grupos: MiGrupo[] }) {
  const enVivo = useGruposEnVivo(grupos.map((g) => g.id))
  const ordenados = ordenarConEnVivo(grupos, enVivo ?? {})
  return (
    <section aria-labelledby="mis-grupos" className="flex flex-col gap-3">
      <h2 id="mis-grupos" className="titular flex items-center gap-3 text-[2rem]">
        <span aria-hidden="true" className="franja-a corte h-8 w-4 shrink-0 [--corte:0.3rem]" />
        Mis grupos
      </h2>
      {grupos.length === 0 ? (
        <MisGruposVacio />
      ) : (
        <ul className="flex flex-col gap-2.5">
          {ordenados.map((g) => (
            <li key={g.id}>
              {enVivo?.[g.id] ? <FilaEnVivo grupo={g} partidoId={enVivo[g.id]} /> : <FilaGrupo grupo={g} />}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/**
 * Sin grupos en el celular. Con sesión de Google (p. ej. un celular nuevo) la tarjeta guía a
 * buscar el grupo (la app te encuentra sola, US-14); sin sesión, el texto de siempre.
 */
function MisGruposVacio() {
  const { usuario } = useSesion()
  if (!usuario)
    return <p className="border-l-4 border-tiza/30 bg-panel/80 px-4 py-4 text-xl font-semibold">{TEXTO_MIS_GRUPOS_VACIO}</p>
  return (
    <section
      aria-label="Buscá tu grupo"
      className="flex flex-col gap-4 border-l-4 border-equipo-a bg-panel/90 px-4 py-5 shadow-[0_10px_24px_rgba(0,0,0,0.45)]"
    >
      <p className="text-[1.45rem] leading-snug font-bold">{textoBienvenidaSinGrupos(usuario.nombre)}</p>
      <Link to="/grupos" className={`${botonPrincipal} gap-3`}>
        <IconoLupa className="size-7 shrink-0" />
        Buscar mi grupo
      </Link>
    </section>
  )
}

function FilaGrupo({ grupo }: { grupo: MiGrupo }) {
  return (
    <Link
      to={`/g/${grupo.id}`}
      data-equipo="ninguno"
      className="tercio corte flex min-h-16 flex-col justify-center gap-1 py-3 pr-7 pl-6 [--corte:0.6rem]"
    >
      <span className="titular text-[1.9rem] break-words">{grupo.nombre}</span>
      <span className="text-base font-semibold text-niebla">{textoUltimoUso(grupo.ultimoUso)}</span>
    </Link>
  )
}

/** Fila destacada: punto rojo latiendo, "EN VIVO" y el marcador en bloques de los equipos. */
function FilaEnVivo({ grupo, partidoId }: { grupo: MiGrupo; partidoId: Id }) {
  // Mientras se leen los goles (milisegundos) no se muestra un "0 – 0" falso.
  const marcador = useMarcador(partidoId)
  return (
    <Link
      to={`/g/${grupo.id}/partido/${partidoId}`}
      data-equipo="A"
      className="tercio corte flex min-h-20 items-center gap-3 py-3 pr-5 pl-6 [--corte:0.7rem]"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="titular flex min-h-[1.2rem] items-center gap-2 text-[1.2rem] tracking-wider">
          <span aria-hidden="true" className="animar-latido size-3 shrink-0 rounded-full bg-vivo" />
          {marcador && <span>EN VIVO</span>}
        </span>
        <span className="titular text-[1.9rem] break-words">{grupo.nombre}</span>
      </span>
      <span className="titular flex shrink-0 items-stretch text-[2.6rem] leading-none tabular-nums">
        <span className="bloque-a relative min-w-[2.6rem] px-2 py-1 text-center text-noche">{marcador?.A}</span>
        <span className="flex items-center bg-noche px-1.5 text-[1.6rem] text-tiza"> – </span>
        <span className="bloque-b relative min-w-[2.6rem] px-2 py-1 text-center text-noche">{marcador?.B}</span>
      </span>
    </Link>
  )
}

/** Acciones fijas al pie, al alcance del pulgar aunque la lista sea larga. */
function AccionesPie() {
  return (
    <nav
      aria-label="Acciones"
      className="sticky bottom-0 z-10 mt-auto bg-gradient-to-t from-noche via-noche/95 to-transparent px-4 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      <div className="mx-auto flex w-full max-w-2xl flex-col gap-3 sm:flex-row">
        <Link to="/grupos" className={`${botonPrincipal} gap-3`}>
          <IconoLupa className="size-7 shrink-0" />
          Buscar grupos
        </Link>
        <Link to="/crear" className={botonSecundario}>
          Crear grupo
        </Link>
      </div>
    </nav>
  )
}

/** Arriba a la izquierda (spec 0.4): fuera de un grupo solo importa si hay señal. */
function ChipSinSenal() {
  const enLinea = useEnLinea()
  if (enLinea) return <span />
  return (
    <p role="status" className="corte bg-equipo-b px-3 py-1 text-sm font-bold text-noche [--corte:0.4rem]">
      Sin señal
    </p>
  )
}

/**
 * Arriba a la derecha (US-12): "Entrar con Google" (con señal y client ID) o el avatar con el
 * nombre de pila, que lleva a Mi perfil. Sin señal y sin sesión no se ve nada.
 */
function CuentaInicio() {
  const { usuario, googleClientId } = useSesion()
  const enLinea = useEnLinea()
  const navigate = useNavigate()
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
      const nuevo = await entrarConGoogle(credencial)
      mostrarVincularDeNuevo()
      // US-14: la primera vez se elige el nombre de jugador; con él, la app te busca en los grupos.
      if (nuevo.nombreJugador == null) {
        const estado: EstadoNombreJugador = { primeraVez: true }
        navigate('/yo/nombre', { state: estado })
      } else buscarmeEnGrupos(listarMisGrupos().map((g) => g.id))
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
