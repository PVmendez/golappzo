import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import type { Equipo, Formato, Jugador } from '../../shared/tipos'
import { LIMITES } from '../../shared/validacion'
import { agregarJugador, JugadorRepetidoError } from '../datos/grupos'
import { useJugadores, usePartidoEnCurso, useUltimoPartido } from '../datos/hooks'
import { empezarPartido, PartidoEnCursoError } from '../datos/partidos'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, botonSecundario, campoTexto, tituloPantalla, tituloSeccion } from '../componentes/estilos'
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
            <h1 className={tituloPantalla}>Equipos</h1>
            <p className="text-lg font-semibold text-niebla">{textoConfiguracion(formato, cambioArqueroMin)}</p>
          </div>
          <Resumen texto={textoResumen(asignacion)} />
          <Alineaciones jugadores={presentes} asignacion={asignacion} />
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
        <h1 className={tituloPantalla}>Armar partido</h1>

        <section aria-label="Formato" className="flex flex-col gap-2">
          <div className="grid grid-cols-2 gap-3">
            {([5, 7] as const).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={formato === f}
                onClick={() => setFormato(f)}
                className={`corte titular min-h-14 px-3 text-[1.6rem] ${
                  formato === f
                    ? 'boton-tv'
                    : 'bg-tiza/10 text-tiza shadow-[inset_0_0_0_2px_rgb(255_255_255/0.3)] active:bg-tiza/20'
                }`}
              >
                Fútbol {f}
              </button>
            ))}
          </div>
          <p className="text-center text-lg text-niebla">{textoJugadoresFormato(formato)}</p>
        </section>

        <div className="flex items-center justify-between gap-3">
          <span className="titular text-[1.4rem] leading-tight font-extrabold">Cambio de arquero cada</span>
          <div className="flex items-center gap-2">
            <BotonPaso
              etiqueta="Restar un minuto"
              simbolo="−"
              disabled={cambioArqueroMin <= CAMBIO_ARQUERO.min}
              onClick={() => setCambio(ajustarCambioArquero(cambioArqueroMin, -1))}
            />
            <span className="titular min-w-20 text-center text-[1.9rem] tabular-nums">{`${cambioArqueroMin} min`}</span>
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
            <h2 id="titulo-invitados-anteriores" className={tituloSeccion}>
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
    <p
      aria-live="polite"
      className="sticky top-0 z-10 -mx-5 border-y border-tiza/10 bg-cancha/95 px-5 py-3 text-center text-lg font-extrabold backdrop-blur-sm"
    >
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
    <div className="sticky bottom-0 z-10 mt-auto -mx-5 flex flex-col gap-2 bg-gradient-to-t from-noche via-noche/95 to-noche/0 px-5 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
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
  return (
    <span className="corte shrink-0 bg-tiza/15 px-2.5 py-0.5 text-sm font-bold text-tiza [--corte:0.3rem]">Invitado</span>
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
      className="corte flex size-14 items-center justify-center bg-tiza/10 text-3xl font-black shadow-[inset_0_0_0_2px_rgb(255_255_255/0.3)] [--corte:0.4rem] active:bg-tiza/20 disabled:opacity-30"
    >
      {simbolo}
    </button>
  )
}

const colorEquipo: Record<Equipo, { activo: string; inactivo: string }> = {
  A: { activo: 'bg-equipo-a text-noche', inactivo: 'bg-noche/60 text-equipo-a shadow-[inset_0_0_0_2px_var(--color-equipo-a)]' },
  B: { activo: 'bg-equipo-b text-noche', inactivo: 'bg-noche/60 text-equipo-b shadow-[inset_0_0_0_2px_var(--color-equipo-b)]' },
}

/** Paso 1: casilla de presente (toda la fila es tocable). */
function FilaPresente({ jugador, presente, onPresente }: { jugador: Jugador; presente: boolean; onPresente: () => void }) {
  return (
    <li
      data-equipo={presente ? 'A' : 'ninguno'}
      className={`tercio corte flex min-h-16 items-center [--corte:0.6rem] ${presente ? '' : 'opacity-80'}`}
    >
      <label className="flex min-h-16 min-w-0 flex-1 cursor-pointer items-center gap-4 pr-4 pl-5">
        <input type="checkbox" checked={presente} onChange={onPresente} className="size-7 shrink-0 accent-equipo-a" />
        <span className="titular min-w-0 truncate text-[1.6rem] font-extrabold normal-case">{jugador.nombre}</span>{' '}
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
    <li
      data-equipo={equipo ?? 'ninguno'}
      className="tercio corte flex min-h-16 items-center gap-2 py-1 pr-3 pl-5 [--corte:0.6rem]"
    >
      <span className="titular min-w-0 truncate text-[1.6rem] font-extrabold normal-case">{jugador.nombre}</span>
      {jugador.invitado && <CartelInvitado />}
      <div className="ml-auto flex shrink-0 gap-2">
        {(['A', 'B'] as const).map((eq) => (
          <button
            key={eq}
            type="button"
            aria-pressed={equipo === eq}
            onClick={() => onEquipo(eq)}
            className={`corte titular h-14 w-16 text-[1.75rem] [--corte:0.45rem] sm:w-20 ${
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
    <form onSubmit={enviar} className="flex flex-col gap-2 border-l-4 border-equipo-a bg-panel/80 p-3">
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
          className="corte titular min-h-14 bg-equipo-a px-4 text-[1.6rem] text-noche active:brightness-90"
        >
          Agregar
        </button>
        <button
          type="button"
          onClick={cerrar}
          className="corte titular min-h-14 bg-tiza/10 px-4 text-[1.6rem] shadow-[inset_0_0_0_2px_rgb(255_255_255/0.3)] active:bg-tiza/20"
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
        className="flex w-full max-w-md flex-col gap-5 border-t-4 border-equipo-b bg-cancha p-6 shadow-2xl"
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

/**
 * Alineaciones (estilo transmisión): dos columnas con la cabecera en franja del color del equipo
 * y los nombres asignados como "tercio inferior". Es solo una vista: los equipos se eligen con
 * los botones A/B de cada fila de abajo.
 */
function Alineaciones({ jugadores, asignacion }: { jugadores: Jugador[]; asignacion: Asignacion }) {
  return (
    <div aria-hidden="true" className="grid grid-cols-2 gap-2">
      {(['A', 'B'] as const).map((eq) => {
        const del = jugadores.filter((j) => asignacion[j.id] === eq)
        return (
          <div key={eq} className="flex min-w-0 flex-col gap-1.5">
            <p
              className={`corte titular flex items-baseline justify-between px-3 py-1 text-[1.35rem] [--corte:0.5rem] ${
                eq === 'A' ? 'franja-a' : 'franja-b'
              }`}
            >
              <span>Equipo {eq}</span>
              <span className="tabular-nums">{del.length}</span>
            </p>
            {del.map((j) => (
              <p
                key={j.id}
                data-equipo={eq}
                className="tercio corte titular truncate py-2 pr-3 pl-4 text-[1.3rem] font-extrabold [--corte:0.45rem]"
              >
                {j.nombre}
              </p>
            ))}
          </div>
        )
      })}
    </div>
  )
}
