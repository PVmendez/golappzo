import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link, Navigate, useParams } from 'react-router'
import type { Equipo, Id } from '../../shared/tipos'
import { puntuacionAbierta } from '../../shared/puntuaciones'
import { useInfoGrupo, useVinculo } from '../datos/cuenta'
import { useJugadoresDelPartido, usePartido, type JugadorDelPartido } from '../datos/hooks'
import { misPuntuaciones, puntuar } from '../datos/puntuaciones'
import { elegirSoy, useSoy } from '../datos/soy'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario, tituloPantalla } from '../componentes/estilos'
import { useAhora } from '../hooks/useAhora'
import { useYoEnGrupo } from '../hooks/useYoEnGrupo'
import { ESTRELLAS, nombreEstrella, pasoPuntuar, quienPuntua } from '../logica/puntuar'
import { nombreConInvitado } from '../logica/resumen'
import { useGrupoCargado } from './CargaGrupo'

const colorTexto: Record<Equipo, string> = { A: 'text-equipo-a', B: 'text-equipo-b' }
const colorBorde: Record<Equipo, string> = { A: 'border-equipo-a', B: 'border-equipo-b' }

/**
 * Puntuar compañeros `/g/:grupoId/puntuar/:partidoId` (US-11): "¿Quién sos?" (se recuerda en
 * el celular), después 1 a 5 estrellas por cada compañero de SU equipo (nunca al rival), que se guardan
 * al tocarlas. Pasadas 24 h desde el final, cerrado. Si el partido sigue en curso, al Juego.
 * US-14: los vinculados a una cuenta no se pueden elegir (salvo el propio); con sesión y vínculo,
 * "Sos Juan" queda fijo.
 */
export function Puntuar() {
  const grupo = useGrupoCargado()
  const { partidoId } = useParams()
  const partido = usePartido(partidoId)
  const jugadores = useJugadoresDelPartido(partidoId)
  const guardado = useSoy(grupo.id)
  const { usuario, resultado } = useYoEnGrupo(grupo.id)
  const vinculo = useVinculo(grupo.id)
  const vinculados = useInfoGrupo(grupo.id)?.vinculados
  const [cambiando, setCambiando] = useState(false)
  const ahora = useAhora(60_000)

  const propio =
    resultado && (resultado.estado === 'vinculado' || resultado.estado === 'auto')
      ? (resultado.jugadorId ?? null)
      : resultado
        ? null
        : (vinculo?.jugadorId ?? null)
  const { soy, fijo, ajenos } = quienPuntua({
    guardado,
    propio: usuario ? propio : null,
    vinculados: vinculados ?? [],
    jugaron: jugadores?.map((j) => j.id),
  })

  const noEsta = partido === null || (partido !== undefined && partido.grupoId !== grupo.id)
  const paso = pasoPuntuar({
    partido,
    abierta: partido ? puntuacionAbierta(partido, ahora) : false,
    jugaron: jugadores?.map((j) => j.id),
    soy,
    cambiando: cambiando && !fijo,
  })

  if (paso === 'en-curso' && partido) return <Navigate to={`/g/${grupo.id}/partido/${partido.id}`} replace />

  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-5 py-6">
        {noEsta ? (
          <Aviso grupoId={grupo.id} texto="No encontramos este partido en el celular." />
        ) : paso === 'cargando' || paso === 'en-curso' ? (
          <p role="status" className="text-xl opacity-70">
            Cargando…
          </p>
        ) : paso === 'cerrado' ? (
          <Aviso grupoId={grupo.id} texto="La puntuación de este partido ya cerró." />
        ) : paso === 'quien' ? (
          <QuienSos
            jugadores={(jugadores ?? []).filter((j) => !ajenos.has(j.id))}
            onElegir={(id) => {
              elegirSoy(grupo.id, id)
              setCambiando(false)
            }}
          />
        ) : (
          <Estrellas
            key={soy}
            grupoId={grupo.id}
            partidoId={partido!.id}
            soy={jugadores!.find((j) => j.id === soy)!}
            jugadores={jugadores!}
            onCambiar={fijo ? undefined : () => setCambiando(true)}
          />
        )}
      </main>
    </div>
  )
}

function Aviso({ grupoId, texto }: { grupoId: Id; texto: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 text-center">
      <p role="alert" className="text-2xl font-bold">
        {texto}
      </p>
      <Link to={`/g/${grupoId}`} className={botonPrincipal}>
        Volver al grupo
      </Link>
    </div>
  )
}

function QuienSos({ jugadores, onElegir }: { jugadores: JugadorDelPartido[]; onElegir: (id: Id) => void }) {
  return (
    <>
      <h1 className={tituloPantalla}>¿Quién sos?</h1>
      <p className="text-xl">Elegí tu nombre. Lo recordamos en este celular.</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {jugadores.map((j) => (
          <button
            key={j.id}
            type="button"
            onClick={() => onElegir(j.id)}
            data-equipo={j.equipo}
            className="tercio corte titular flex min-h-16 items-center justify-start py-2 pr-3 pl-5 text-[1.6rem] break-words [--corte:0.5rem]"
          >
            {nombreConInvitado(j.nombre, j.invitado)}
          </button>
        ))}
      </div>
    </>
  )
}

interface PropsEstrellas {
  grupoId: Id
  partidoId: Id
  soy: JugadorDelPartido
  jugadores: JugadorDelPartido[]
  /** Sin "Cambiar" (undefined) cuando el jugador queda fijo por el vínculo de la cuenta. */
  onCambiar?: () => void
}

type EstadoGuardado = 'nada' | 'guardado' | 'error'

function Estrellas({ grupoId, partidoId, soy, jugadores, onCambiar }: PropsEstrellas) {
  const [dadas, setDadas] = useState<Record<Id, number>>({})
  const [guardado, setGuardado] = useState<EstadoGuardado>('nada')
  /** Puntuaciones tocadas en esta pantalla: la precarga no las pisa si llega tarde. */
  const tocadas = useRef<Set<Id>>(new Set())

  useEffect(() => {
    let vigente = true
    void misPuntuaciones(partidoId, soy.id)
      .then((previas) => {
        if (!vigente) return
        setDadas((actual) => {
          const mezcla = { ...previas }
          for (const id of tocadas.current) if (actual[id] !== undefined) mezcla[id] = actual[id]
          return mezcla
        })
      })
      .catch(() => undefined)
    return () => {
      vigente = false
    }
  }, [partidoId, soy.id])

  function tocar(aJugadorId: Id, estrellas: number) {
    const anterior = dadas[aJugadorId]
    tocadas.current.add(aJugadorId)
    setDadas((d) => ({ ...d, [aJugadorId]: estrellas }))
    void puntuar(partidoId, soy.id, aJugadorId, estrellas)
      .then(() => setGuardado('guardado'))
      .catch(() => {
        setDadas((d) => {
          const resto = { ...d }
          if (anterior === undefined) delete resto[aJugadorId]
          else resto[aJugadorId] = anterior
          return resto
        })
        setGuardado('error')
      })
  }

  // Solo se puntúa a los compañeros del propio equipo en ese partido, nunca al rival.
  const companeros = jugadores.filter((j) => j.id !== soy.id && j.equipo === soy.equipo)

  return (
    <>
      <h1 className="sr-only">Puntuar compañeros</h1>
      <p className="text-2xl">
        Sos <strong className="font-black">{nombreConInvitado(soy.nombre, soy.invitado)}</strong>
        {onCambiar && (
          <>
            {' · '}
            <button
              type="button"
              onClick={onCambiar}
              className="inline-flex min-h-12 items-center rounded-xl px-2 font-bold underline underline-offset-4 active:bg-tiza/15"
            >
              Cambiar
            </button>
          </>
        )}
      </p>
      <p className="text-lg opacity-90">Puntuá a tus compañeros de equipo. Es anónimo: solo se ve el promedio.</p>

      {companeros.length === 0 ? (
        <p role="status" className="text-xl">
          No tuviste compañeros en este partido.
        </p>
      ) : (
        <section
          aria-label={`Equipo ${soy.equipo}`}
          className={`flex flex-col gap-3 border-t-4 bg-panel/80 p-4 ${colorBorde[soy.equipo]}`}
        >
          <h2 aria-hidden="true" className={`titular text-[1.75rem] ${colorTexto[soy.equipo]}`}>
            Tu equipo · {soy.equipo}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {companeros.map((j) => (
              <FilaEstrellas
                key={j.id}
                nombre={nombreConInvitado(j.nombre, j.invitado)}
                valor={dadas[j.id] ?? 0}
                onElegir={(n) => tocar(j.id, n)}
              />
            ))}
          </div>
        </section>
      )}

      <div className="sticky bottom-0 mt-auto flex flex-col gap-2 bg-gradient-to-t from-noche via-noche/95 to-noche/0 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <p aria-live="polite" className="min-h-7 text-center text-xl font-bold">
          {guardado === 'guardado' && <span className="text-equipo-a">Guardado</span>}
          {guardado === 'error' && <span>No se pudo guardar. Probá de nuevo.</span>}
        </p>
        <Link to={`/g/${grupoId}`} className={botonSecundario}>
          Listo
        </Link>
      </div>
    </>
  )
}

interface PropsFila {
  nombre: string
  /** 0 = sin puntuar. */
  valor: number
  onElegir: (estrellas: number) => void
}

/** Fila de un jugador: radiogroup con 5 estrellas de al menos 44 px (spec US-11). */
function FilaEstrellas({ nombre, valor, onElegir }: PropsFila) {
  const botones = useRef<(HTMLButtonElement | null)[]>([])

  function teclado(e: KeyboardEvent, n: number) {
    let siguiente: number | null = null
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') siguiente = Math.min(5, n + 1)
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') siguiente = Math.max(1, n - 1)
    if (siguiente === null) return
    e.preventDefault()
    botones.current[siguiente - 1]?.focus()
    onElegir(siguiente)
  }

  return (
    <div className="flex flex-col gap-1">
      <p aria-hidden="true" className="titular text-[1.5rem] font-extrabold break-words">
        {nombre}
      </p>
      <div role="radiogroup" aria-label={nombre} className="flex gap-1">
        {ESTRELLAS.map((n) => {
          const marcada = valor === n
          const llena = n <= valor
          return (
            <button
              key={n}
              ref={(el) => {
                botones.current[n - 1] = el
              }}
              type="button"
              role="radio"
              aria-checked={marcada}
              aria-label={nombreEstrella(n)}
              tabIndex={marcada || (valor === 0 && n === 1) ? 0 : -1}
              onClick={() => onElegir(n)}
              onKeyDown={(e) => teclado(e, n)}
              className={`flex aspect-square min-h-11 min-w-11 flex-1 touch-manipulation items-center justify-center rounded-xl text-[clamp(1.75rem,8vw,2.5rem)] leading-none select-none active:bg-tiza/20 sm:max-w-16 ${
                llena ? 'text-equipo-b' : 'text-tiza/30'
              }`}
            >
              <span aria-hidden="true">★</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
