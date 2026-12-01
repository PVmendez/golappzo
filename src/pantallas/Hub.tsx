import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import type { Partido } from '../../shared/tipos'
import { puntuacionAbierta } from '../../shared/puntuaciones'
import { useMarcador, useMisGrupos, usePartidoEnCurso, useUltimoPartidoTerminado } from '../datos/hooks'
import { useEsteCelularMarca } from '../datos/marcador'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario, tituloPantalla } from '../componentes/estilos'
import { useAhora } from '../hooks/useAhora'
import { msRestantes, textoPartidoEnCurso } from '../logica/cronometro'
import { compartirLink, datosCompartirGrupo, type ResultadoCompartir } from '../logica/compartir'
import { textoAvisoPuntuar } from '../logica/resumen'
import { useGrupoCargado } from './CargaGrupo'
import { Logo } from '../componentes/Logo'
import { AjustesGrupo } from '../componentes/AjustesGrupo'
import { VinculoHub } from '../componentes/VinculoHub'

/** Hub del grupo `/g/:grupoId` (US-01). Es el link que se comparte. */
export function Hub() {
  const grupo = useGrupoCargado()
  const misGrupos = useMisGrupos()
  // undefined mientras carga: se muestra "Armar partido" (la pantalla de armado igual redirige si hay uno).
  const enCurso = usePartidoEnCurso(grupo.id)
  const marca = useEsteCelularMarca(enCurso?.id)
  const [resultado, setResultado] = useState<ResultadoCompartir | null>(null)
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined)
  const alAbrir = useAlAbrirLaApp(enCurso === undefined ? undefined : Boolean(enCurso && marca))

  useEffect(() => () => clearTimeout(temporizador.current), [])

  // Spec 0.5: al abrir la app en el link del grupo, si este celular marca el partido en curso,
  // directo al Juego. Mientras se lee IndexedDB no se muestra el hub (evita un parpadeo).
  if (alAbrir.activo) {
    if (enCurso === undefined) return null
    if (enCurso && marca) return <Navigate to={`/g/${grupo.id}/partido/${enCurso.id}`} replace />
  }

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
        <div className="flex flex-col gap-2">
          <div aria-hidden="true">
            <Logo className="block h-7 w-auto" />
          </div>
          <h1 className={tituloPantalla}>{grupo.nombre}</h1>
        </div>
        {enCurso && <AvisoPartidoEnCurso partido={enCurso} />}
        <AvisoPuntuar grupoId={grupo.id} />
        <VinculoHub grupoId={grupo.id} />
        <nav aria-label="Acciones del grupo" className="flex flex-col gap-4">
          {enCurso ? (
            <Link to={`partido/${enCurso.id}`} className={botonPrincipal}>
              {marca ? 'Volver al partido' : 'Ver partido'}
            </Link>
          ) : (
            <Link to="armar" className={botonPrincipal}>
              Armar partido
            </Link>
          )}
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
        <AjustesGrupo grupoId={grupo.id} nombreGrupo={grupo.nombre} />
        <footer className="mt-auto flex justify-center pt-4">
          <Link
            to={misGrupos.length > 1 ? '/' : '/crear'}
            className="flex min-h-12 items-center px-4 text-lg underline underline-offset-4 opacity-80 active:opacity-100"
          >
            {misGrupos.length > 1 ? 'Cambiar de grupo' : 'Crear otro grupo'}
          </Link>
        </footer>
      </main>
    </div>
  )
}

/**
 * true si esta pantalla es la primera de la app (recién abierta en este link, o redirigida
 * desde `/` con `state.retomar`). Después de decidir una vez, la entrada del historial se
 * reemplaza para que volver atrás desde el Juego no vuelva a redirigir.
 */
function useAlAbrirLaApp(retomar: boolean | undefined) {
  const location = useLocation()
  const navigate = useNavigate()
  const [activo, setActivo] = useState(
    () => location.key === 'default' || (location.state as { retomar?: boolean } | null)?.retomar === true,
  )
  useEffect(() => {
    if (!activo || retomar !== false) return
    setActivo(false)
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
  }, [activo, retomar, navigate, location.pathname, location.search])
  return { activo }
}

/** "Partido en curso · Faltan 23:10 · 3 – 1" (spec US-03) con el marcador de los goles vivos (US-04). */
function AvisoPartidoEnCurso({ partido }: { partido: Partido }) {
  const ahora = useAhora(1000)
  const marcador = useMarcador(partido.id) ?? { A: 0, B: 0 }
  return (
    <p className="corte flex items-center justify-center gap-2 bg-panel/90 px-5 py-3 text-center text-xl font-black tabular-nums shadow-[inset_0.45rem_0_0_var(--color-equipo-a)] [--corte:0.6rem]">
      <span aria-hidden="true" className="animar-latido size-2.5 shrink-0 rounded-full bg-vivo" />
      {textoPartidoEnCurso(msRestantes(partido, ahora), marcador.A, marcador.B)}
    </p>
  )
}

/**
 * "Puntuá a tus compañeros del partido del mar 1/12" + "Puntuar" (US-11), mientras el último
 * partido terminado del grupo terminó hace 24 h o menos.
 */
function AvisoPuntuar({ grupoId }: { grupoId: string }) {
  const ultimo = useUltimoPartidoTerminado(grupoId)
  // Cada minuto alcanza para que el aviso se vaya solo al cerrar el plazo.
  const ahora = useAhora(60_000)
  if (!ultimo || !puntuacionAbierta(ultimo, ahora)) return null
  return (
    <section
      aria-label="Puntuar compañeros"
      className="flex flex-col gap-3 border-l-4 border-equipo-b bg-panel/90 px-4 py-4"
    >
      <p className="text-center text-xl font-bold">{textoAvisoPuntuar(ultimo.empezadoEn)}</p>
      <Link
        to={`puntuar/${ultimo.id}`}
        className="corte titular flex min-h-14 w-full items-center justify-center bg-equipo-b px-5 text-[1.75rem] text-noche active:brightness-90"
      >
        Puntuar
      </Link>
    </section>
  )
}
