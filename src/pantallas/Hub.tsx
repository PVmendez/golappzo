import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { Partido } from '../../shared/tipos'
import { puntuacionAbierta } from '../../shared/puntuaciones'
import { useMarcador, useMisGrupos, usePartidoEnCurso, useUltimoPartidoTerminado } from '../datos/hooks'
import { useEsteCelularMarca } from '../datos/marcador'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario } from '../componentes/estilos'
import { useAhora } from '../hooks/useAhora'
import { msRestantes, textoPartidoEnCurso } from '../logica/cronometro'
import { compartirLink, datosCompartirGrupo, type ResultadoCompartir } from '../logica/compartir'
import { textoAvisoPuntuar } from '../logica/resumen'
import { useGrupoCargado } from './CargaGrupo'

/** Hub del grupo `/g/:grupoId` (US-01). Es el link que se comparte. */
export function Hub() {
  const grupo = useGrupoCargado()
  const misGrupos = useMisGrupos()
  // undefined mientras carga: se muestra "Armar partido" (la pantalla de armado igual redirige si hay uno).
  const enCurso = usePartidoEnCurso(grupo.id)
  const marca = useEsteCelularMarca(enCurso?.id)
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
        {enCurso && <AvisoPartidoEnCurso partido={enCurso} />}
        <AvisoPuntuar grupoId={grupo.id} />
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

/** "Partido en curso · Faltan 23:10 · 3 – 1" (spec US-03) con el marcador de los goles vivos (US-04). */
function AvisoPartidoEnCurso({ partido }: { partido: Partido }) {
  const ahora = useAhora(1000)
  const marcador = useMarcador(partido.id) ?? { A: 0, B: 0 }
  return (
    <p className="rounded-2xl border-2 border-equipo-a bg-equipo-a/10 px-4 py-3 text-center text-xl font-black tabular-nums">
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
      className="flex flex-col gap-3 rounded-2xl border-2 border-equipo-b bg-equipo-b/10 px-4 py-4"
    >
      <p className="text-center text-xl font-bold">{textoAvisoPuntuar(ultimo.empezadoEn)}</p>
      <Link
        to={`puntuar/${ultimo.id}`}
        className="flex min-h-14 w-full items-center justify-center rounded-2xl bg-equipo-b px-5 text-2xl font-black text-cancha active:brightness-90"
      >
        Puntuar
      </Link>
    </section>
  )
}
