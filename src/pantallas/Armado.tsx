import { useId, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate } from 'react-router'
import type { Equipo, Formato, Jugador } from '../../shared/tipos'
import { LIMITES } from '../../shared/validacion'
import { agregarJugador, JugadorRepetidoError } from '../datos/grupos'
import { useJugadores, usePartidoEnCurso, useUltimoPartido } from '../datos/hooks'
import { empezarPartido, PartidoEnCursoError } from '../datos/partidos'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario, campoTexto } from '../componentes/estilos'
import {
  CAMBIO_ARQUERO,
  ajustarCambioArquero,
  alternarPresente,
  avisoDesparejos,
  elegirEquipo,
  equiposParaEmpezar,
  motivoNoEmpezar,
  textoJugadoresFormato,
  textoResumen,
  valoresIniciales,
  type Asignacion,
} from '../logica/armado'
import { avisoNombreRepetido, separarJugadores } from '../logica/jugadores'
import { desbloquearAudio } from '../logica/sonido'
import { useGrupoCargado } from './CargaGrupo'

/** Armado del partido `/g/:grupoId/armar` (US-03) con alta de invitados (US-02). */
export function Armado() {
  const grupo = useGrupoCargado()
  const navigate = useNavigate()
  const jugadores = useJugadores(grupo.id)
  const ultimo = useUltimoPartido(grupo.id)
  const enCurso = usePartidoEnCurso(grupo.id)

  // null = todavía no se tocó: vale lo del último partido (que puede llegar un poco después).
  const [formatoElegido, setFormato] = useState<Formato | null>(null)
  const [cambioElegido, setCambio] = useState<number | null>(null)
  const iniciales = valoresIniciales(ultimo)
  const formato = formatoElegido ?? iniciales.formato
  const cambioArqueroMin = cambioElegido ?? iniciales.cambioArqueroMin

  const [asignacion, setAsignacion] = useState<Asignacion>({})
  /** Invitados agregados en esta pantalla, el último primero. */
  const [nuevos, setNuevos] = useState<Jugador[]>([])
  const [confirmando, setConfirmando] = useState<string | null>(null)
  /** true desde que se toca "Empezar": el partido que crea esta pantalla no dispara la redirección. */
  const [empezando, setEmpezando] = useState(false)
  /** Guarda síncrona: dos toques seguidos antes del re-render no crean dos partidos. */
  const empezandoRef = useRef(false)
  const [error, setError] = useState<string | null>(null)

  // Ya hay un partido en curso (de antes de entrar o de otro celular): al hub.
  if (enCurso && !empezando) return <Navigate to={`/g/${grupo.id}`} replace />
  if (enCurso === undefined && !empezando)
    return (
      <div className="flex min-h-full flex-col">
        <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      </div>
    )

  const idsNuevos = new Set(nuevos.map((j) => j.id))
  const { habituales, invitados } = separarJugadores((jugadores ?? []).filter((j) => !idsNuevos.has(j.id)))
  const motivo = motivoNoEmpezar(asignacion)

  async function empezar() {
    if (empezandoRef.current) return
    empezandoRef.current = true
    setConfirmando(null)
    setEmpezando(true)
    setError(null)
    try {
      // empezarPartido también deja a este celular como marcador (golappzo:marcador:<id>).
      const partido = await empezarPartido({
        grupoId: grupo.id,
        formato,
        cambioArqueroMin,
        equipos: equiposParaEmpezar(asignacion),
      })
      navigate(`/g/${grupo.id}/partido/${partido.id}`, { replace: true })
    } catch (e) {
      empezandoRef.current = false
      setEmpezando(false)
      if (e instanceof PartidoEnCursoError) navigate(`/g/${grupo.id}`, { replace: true })
      else setError('No pudimos empezar el partido. Probá de nuevo.')
    }
  }

  function tocarEmpezar() {
    if (motivo || empezando || empezandoRef.current) return
    // iOS solo habilita el audio tras un toque: así suenan las alertas de arquero y de tiempo (US-10).
    void desbloquearAudio()
    const aviso = avisoDesparejos(asignacion)
    if (aviso) setConfirmando(aviso)
    else void empezar()
  }

  function invitadoAgregado(jugador: Jugador) {
    setNuevos((n) => [jugador, ...n])
    setAsignacion((a) => ({ ...a, [jugador.id]: null }))
  }

  const fila = (j: Jugador) => (
    <FilaJugador
      key={j.id}
      jugador={j}
      presente={j.id in asignacion}
      equipo={asignacion[j.id] ?? null}
      onPresente={() => setAsignacion((a) => alternarPresente(a, j.id))}
      onEquipo={(eq) => setAsignacion((a) => elegirEquipo(a, j.id, eq))}
    />
  )

  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-6">
        <h1 className="text-4xl font-black">Armar partido</h1>

        <section aria-label="Formato" className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-3">
            {([5, 7] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={formato === f}
                onClick={() => setFormato(f)}
                className={`min-h-14 rounded-2xl border-2 px-3 text-xl font-black ${
                  formato === f ? 'border-tiza bg-tiza text-cancha' : 'border-tiza/40 text-tiza active:bg-tiza/20'
                }`}
              >
                Fútbol {f}
              </button>
            ))}
          </div>
          <p className="text-center text-lg opacity-70">{textoJugadoresFormato(formato)}</p>
        </section>

        <div className="flex items-center justify-between gap-3">
          <span className="text-xl font-semibold">Cambio de arquero cada</span>
          <div className="flex items-center gap-2">
            <BotonPaso
              etiqueta="Restar un minuto"
              simbolo="−"
              disabled={cambioArqueroMin <= CAMBIO_ARQUERO.min}
              onClick={() => setCambio(ajustarCambioArquero(cambioArqueroMin, -1))}
            />
            <span className="min-w-20 text-center text-2xl font-black tabular-nums">{`${cambioArqueroMin} min`}</span>
            <BotonPaso
              etiqueta="Sumar un minuto"
              simbolo="+"
              disabled={cambioArqueroMin >= CAMBIO_ARQUERO.max}
              onClick={() => setCambio(ajustarCambioArquero(cambioArqueroMin, +1))}
            />
          </div>
        </div>

        <p
          aria-live="polite"
          className="sticky top-0 z-10 -mx-5 bg-cancha px-5 py-3 text-center text-xl font-black"
        >
          {textoResumen(asignacion)}
        </p>

        <FilaInvitado grupoId={grupo.id} onAgregado={invitadoAgregado} />

        <ul className="flex flex-col gap-2">
          {nuevos.map(fila)}
          {habituales.map(fila)}
        </ul>

        {invitados.length > 0 && (
          <section aria-labelledby="titulo-invitados-anteriores" className="flex flex-col gap-2">
            <h2 id="titulo-invitados-anteriores" className="text-2xl font-black">
              Invitados anteriores
            </h2>
            <ul className="flex flex-col gap-2">{invitados.map(fila)}</ul>
          </section>
        )}

        <div className="sticky bottom-0 z-10 mt-auto -mx-5 flex flex-col gap-2 bg-cancha px-5 pt-3 pb-4">
          <button type="button" onClick={tocarEmpezar} disabled={motivo !== null || empezando} className={botonPrincipal}>
            Empezar partido
          </button>
          {motivo && <p className="text-center text-lg font-semibold text-equipo-b">{motivo}</p>}
          {error && (
            <p role="alert" className="text-center text-lg font-semibold text-equipo-b">
              {error}
            </p>
          )}
        </div>
      </main>

      {confirmando && <DialogoDesparejos texto={confirmando} onEmpezar={() => {
            void desbloquearAudio()
            void empezar()
          }} onVolver={() => setConfirmando(null)} />}
    </div>
  )
}

function BotonPaso({
  etiqueta,
  simbolo,
  disabled,
  onClick,
}: {
  etiqueta: string
  simbolo: string
  disabled: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      disabled={disabled}
      onClick={onClick}
      className="flex size-14 items-center justify-center rounded-2xl border-2 border-tiza/40 text-3xl font-black active:bg-tiza/20 disabled:opacity-30"
    >
      {simbolo}
    </button>
  )
}

const colorEquipo: Record<Equipo, { activo: string; inactivo: string }> = {
  A: { activo: 'bg-equipo-a text-cancha border-equipo-a', inactivo: 'border-equipo-a text-equipo-a' },
  B: { activo: 'bg-equipo-b text-cancha border-equipo-b', inactivo: 'border-equipo-b text-equipo-b' },
}

function FilaJugador({
  jugador,
  presente,
  equipo,
  onPresente,
  onEquipo,
}: {
  jugador: Jugador
  presente: boolean
  equipo: Equipo | null
  onPresente: () => void
  onEquipo: (equipo: Equipo) => void
}) {
  return (
    <li className={`flex min-h-16 items-center gap-2 rounded-2xl pr-2 ${presente ? 'bg-tiza/15' : 'bg-tiza/5'}`}>
      <label className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-4 pl-4">
        <input type="checkbox" checked={presente} onChange={onPresente} className="size-7 shrink-0 accent-equipo-a" />
        <span className="min-w-0 truncate text-xl font-semibold">{jugador.nombre}</span>{' '}
        {jugador.invitado && (
          <span className="shrink-0 rounded-full border border-tiza/50 px-2 py-0.5 text-sm font-bold">Invitado</span>
        )}
      </label>
      {presente &&
        (['A', 'B'] as const).map((eq) => (
          <button
            key={eq}
            type="button"
            aria-pressed={equipo === eq}
            onClick={() => onEquipo(eq)}
            className={`size-14 shrink-0 rounded-xl border-2 text-2xl font-black ${
              equipo === eq ? colorEquipo[eq].activo : colorEquipo[eq].inactivo
            }`}
          >
            {eq}
          </button>
        ))}
    </li>
  )
}

/** "+ Invitado": se abre una fila con el nombre, sin salir del armado (US-02). */
function FilaInvitado({ grupoId, onAgregado }: { grupoId: string; onAgregado: (jugador: Jugador) => void }) {
  const idCampo = useId()
  const [abierta, setAbierta] = useState(false)
  const [nombre, setNombre] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  function cerrar() {
    setAbierta(false)
    setNombre('')
    setAviso(null)
  }

  async function enviar(e: FormEvent) {
    e.preventDefault()
    const limpio = nombre.trim()
    if (!limpio || guardando) return
    setGuardando(true)
    try {
      const jugador = await agregarJugador(grupoId, limpio, { invitado: true })
      onAgregado(jugador)
      cerrar()
    } catch (error) {
      setAviso(
        error instanceof JugadorRepetidoError
          ? avisoNombreRepetido(error.jugadorExistente.nombre)
          : 'No pudimos agregar el invitado. Probá de nuevo.',
      )
    } finally {
      setGuardando(false)
    }
  }

  if (!abierta)
    return (
      <button type="button" onClick={() => setAbierta(true)} className={botonSecundario}>
        + Invitado
      </button>
    )

  return (
    <form onSubmit={enviar} className="flex flex-col gap-2 rounded-2xl bg-tiza/10 p-3">
      <label htmlFor={idCampo} className="text-lg font-semibold">
        Nombre del invitado
      </label>
      <input
        id={idCampo}
        type="text"
        autoFocus
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        maxLength={LIMITES.nombreJugador}
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="done"
        aria-describedby={aviso ? `${idCampo}-aviso` : undefined}
        className={campoTexto}
      />
      <div className="grid grid-cols-2 gap-2">
        <button
          type="submit"
          disabled={guardando}
          className="min-h-14 rounded-2xl bg-equipo-a px-4 text-xl font-black text-cancha active:brightness-90"
        >
          Agregar
        </button>
        <button
          type="button"
          onClick={cerrar}
          className="min-h-14 rounded-2xl border-2 border-tiza/40 px-4 text-xl font-bold active:bg-tiza/20"
        >
          Cancelar
        </button>
      </div>
      {aviso && (
        <p id={`${idCampo}-aviso`} role="alert" className="text-lg font-semibold text-equipo-b">
          {aviso}
        </p>
      )}
    </form>
  )
}

function DialogoDesparejos({ texto, onEmpezar, onVolver }: { texto: string; onEmpezar: () => void; onVolver: () => void }) {
  const idTexto = useId()
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTexto}
        className="flex w-full max-w-md flex-col gap-5 rounded-3xl border-2 border-tiza/30 bg-cancha p-6"
      >
        <p id={idTexto} className="text-2xl font-bold">
          {texto}
        </p>
        <button type="button" autoFocus onClick={onEmpezar} className={botonPrincipal}>
          Empezar igual
        </button>
        <button type="button" onClick={onVolver} className={botonSecundario}>
          Volver
        </button>
      </div>
    </div>
  )
}
