import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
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
  motivoNoArmarEquipos,
  motivoNoEmpezar,
  textoConfiguracion,
  textoJugadoresFormato,
  textoPresentes,
  textoResumen,
  valoresIniciales,
  type Asignacion,
} from '../logica/armado'
import { avisoNombreRepetido, separarJugadores } from '../logica/jugadores'
import { desbloquearAudio } from '../logica/sonido'
import { useGrupoCargado } from './CargaGrupo'

/** Clases del botón principal fijo abajo: al menos 1/7 del alto de pantalla (se toca apurado). */
const botonPrincipalGrande = `${botonPrincipal} min-h-[max(4rem,calc(100dvh/7))]`

/**
 * Armado del partido `/g/:grupoId/armar` (US-03) con alta de invitados (US-02), en dos pasos
 * sobre la misma ruta: 1) "Armar partido" (formato, arquero, presentes) y 2) "Equipos" (A/B).
 */
export function Armado() {
  const grupo = useGrupoCargado()
  const navigate = useNavigate()
  const jugadores = useJugadores(grupo.id)
  const ultimo = useUltimoPartido(grupo.id)
  const enCurso = usePartidoEnCurso(grupo.id)

  // El paso va en la URL (`?paso=equipos`) para que el "atrás" del celular vuelva al paso 1.
  const [params] = useSearchParams()
  const pideEquipos = params.get('paso') === 'equipos'
  /** true si el paso 2 se abrió con un push propio: "‹ Volver" puede ser un navigate(-1). */
  const empujoPaso2 = useRef(false)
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
  /** true desde que se toca "Iniciar": el partido que crea esta pantalla no dispara la redirección. */
  const [empezando, setEmpezando] = useState(false)
  /** Guarda síncrona: dos toques seguidos antes del re-render no crean dos partidos. */
  const empezandoRef = useRef(false)
  const [error, setError] = useState<string | null>(null)
  /**
   * Juego al que se va tras iniciar cuando el paso 2 lo abrió esta pantalla: primero se vuelve
   * (navigate(-1)) a `/armar` y recién ahí se reemplaza esa entrada por el Juego, así el historial
   * queda hub → Juego y el "atrás" desde el Juego vuelve al hub.
   */
  const [saliendoA, setSaliendoA] = useState<string | null>(null)

  const puedeArmarEquipos = motivoNoArmarEquipos(asignacion) === null
  // Entrar directo con `?paso=equipos` (recarga, adelante) sin presentes suficientes muestra el paso 1.
  const paso = saliendoA || (pideEquipos && puedeArmarEquipos) ? 'equipos' : 'partido'

  // La URL no puede quedar diciendo `equipos` mientras se muestra el paso 1: si no, al marcar el
  // 2º presente la pantalla saltaría sola a "Equipos".
  useEffect(() => {
    if (pideEquipos && !puedeArmarEquipos && !saliendoA) navigate({ search: '' }, { replace: true })
  }, [pideEquipos, puedeArmarEquipos, saliendoA, navigate])

  // Al volver al paso 1 (atrás del celular o "‹ Volver") no queda el diálogo ni el error del paso 2.
  useEffect(() => {
    if (paso === 'partido') {
      setConfirmando(null)
      setError(null)
    }
  }, [paso])

  // Ya se volvió a `/armar` tras iniciar: se reemplaza esa entrada por el Juego.
  useEffect(() => {
    if (saliendoA && !pideEquipos) navigate(saliendoA, { replace: true })
  }, [saliendoA, pideEquipos, navigate])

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

  function irAEquipos() {
    if (motivoNoArmarEquipos(asignacion)) return
    setError(null)
    empujoPaso2.current = true
    navigate({ search: '?paso=equipos' })
    document.scrollingElement?.scrollTo?.({ top: 0 })
  }

  function volverAPartido() {
    setError(null)
    setConfirmando(null)
    if (empujoPaso2.current) navigate(-1)
    else navigate({ search: '' }, { replace: true })
    empujoPaso2.current = false
    document.scrollingElement?.scrollTo?.({ top: 0 })
  }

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
      const destino = `/g/${grupo.id}/partido/${partido.id}`
      if (empujoPaso2.current && pideEquipos) {
        setSaliendoA(destino)
        navigate(-1)
      } else navigate(destino, { replace: true })
    } catch (e) {
      empezandoRef.current = false
      setEmpezando(false)
      if (e instanceof PartidoEnCursoError) navigate(`/g/${grupo.id}`, { replace: true })
      else setError('No pudimos iniciar el partido. Probá de nuevo.')
    }
  }

  function tocarIniciar() {
    if (motivoNoEmpezar(asignacion) || empezando || empezandoRef.current) return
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

  if (paso === 'equipos') {
    const motivo = motivoNoEmpezar(asignacion)
    const presentes = [...nuevos, ...habituales, ...invitados].filter((j) => j.id in asignacion)
    return (
      <div className="flex min-h-full flex-col">
        <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} onVolver={volverAPartido} />
        <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-5 px-5 pt-6">
          <div className="flex flex-col gap-1">
            <h1 className="text-4xl font-black">Equipos</h1>
            <p className="text-xl font-semibold opacity-80">{textoConfiguracion(formato, cambioArqueroMin)}</p>
          </div>
          <Resumen texto={textoResumen(asignacion)} />
          <ul className="flex flex-col gap-2">
            {presentes.map((j) => (
              <FilaEquipo
                key={j.id}
                jugador={j}
                equipo={asignacion[j.id] ?? null}
                onEquipo={(eq) => setAsignacion((a) => elegirEquipo(a, j.id, eq))}
              />
            ))}
          </ul>
          <PieAccion
            texto="Iniciar partido"
            onClick={tocarIniciar}
            disabled={motivo !== null || empezando}
            motivo={motivo}
            error={error}
          />
        </main>

        {confirmando && (
          <DialogoDesparejos
            texto={confirmando}
            onEmpezar={() => {
              void desbloquearAudio()
              void empezar()
            }}
            onVolver={() => setConfirmando(null)}
          />
        )}
      </div>
    )
  }

  const motivo = motivoNoArmarEquipos(asignacion)
  const fila = (j: Jugador) => (
    <FilaPresente
      key={j.id}
      jugador={j}
      presente={j.id in asignacion}
      onPresente={() => setAsignacion((a) => alternarPresente(a, j.id))}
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

        <Resumen texto={textoPresentes(asignacion, formato)} />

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

        <PieAccion texto="Armar equipos" onClick={irAEquipos} disabled={motivo !== null} motivo={motivo} />
      </main>
    </div>
  )
}

/** Resumen fijo arriba mientras se scrollea la lista. */
function Resumen({ texto }: { texto: string }) {
  return (
    <p aria-live="polite" className="sticky top-0 z-10 -mx-5 bg-cancha px-5 py-3 text-center text-xl font-black">
      {texto}
    </p>
  )
}

/** Botón principal fijo abajo, con el motivo por el que está bloqueado (y el error, si hubo). */
function PieAccion({
  texto,
  onClick,
  disabled,
  motivo,
  error = null,
}: {
  texto: string
  onClick: () => void
  disabled: boolean
  motivo: string | null
  error?: string | null
}) {
  return (
    <div className="sticky bottom-0 z-10 mt-auto -mx-5 flex flex-col gap-2 bg-cancha px-5 pt-3 pb-4">
      <button type="button" onClick={onClick} disabled={disabled} className={botonPrincipalGrande}>
        {texto}
      </button>
      {motivo && <p className="text-center text-lg font-semibold text-equipo-b">{motivo}</p>}
      {error && (
        <p role="alert" className="text-center text-lg font-semibold text-equipo-b">
          {error}
        </p>
      )}
    </div>
  )
}

function CartelInvitado() {
  return <span className="shrink-0 rounded-full border border-tiza/50 px-2 py-0.5 text-sm font-bold">Invitado</span>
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

/** Paso 1: casilla de presente (toda la fila es tocable). */
function FilaPresente({ jugador, presente, onPresente }: { jugador: Jugador; presente: boolean; onPresente: () => void }) {
  return (
    <li className={`flex min-h-16 items-center rounded-2xl ${presente ? 'bg-tiza/15' : 'bg-tiza/5'}`}>
      <label className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-4 px-4">
        <input type="checkbox" checked={presente} onChange={onPresente} className="size-7 shrink-0 accent-equipo-a" />
        <span className="min-w-0 truncate text-xl font-semibold">{jugador.nombre}</span>{' '}
        {jugador.invitado && <CartelInvitado />}
      </label>
    </li>
  )
}

/** Paso 2: nombre y botones A/B; tocar el equipo elegido otra vez lo deja sin equipo. */
function FilaEquipo({
  jugador,
  equipo,
  onEquipo,
}: {
  jugador: Jugador
  equipo: Equipo | null
  onEquipo: (equipo: Equipo) => void
}) {
  return (
    <li className="flex min-h-16 items-center gap-2 rounded-2xl bg-tiza/10 py-1 pr-2 pl-4">
      <span className="min-w-0 truncate text-xl font-semibold">{jugador.nombre}</span>
      {jugador.invitado && <CartelInvitado />}
      <div className="ml-auto flex shrink-0 gap-2">
        {(['A', 'B'] as const).map((eq) => (
          <button
            key={eq}
            type="button"
            aria-pressed={equipo === eq}
            onClick={() => onEquipo(eq)}
            className={`h-14 w-16 rounded-xl border-2 text-2xl font-black sm:w-20 ${
              equipo === eq ? colorEquipo[eq].activo : colorEquipo[eq].inactivo
            }`}
          >
            {eq}
          </button>
        ))}
      </div>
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
