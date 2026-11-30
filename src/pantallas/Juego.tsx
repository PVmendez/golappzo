import { useEffect, useId, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router'
import type { Equipo, Id } from '../../shared/tipos'
import { useIntervaloSync, useJugadoresDelPartido, usePartido, useRefrescoGrupo, type JugadorDelPartido } from '../datos/hooks'
import { tomarMarcador, useEsteCelularMarca } from '../datos/marcador'
import { terminarPartido } from '../datos/partidos'
import { INTERVALO_SYNC_JUEGO_MS } from '../datos/sincronizacion'
import { BotonJugador } from '../componentes/BotonJugador'
import { DialogoConfirmar } from '../componentes/DialogoConfirmar'
import { IndicadorConexion } from '../componentes/IndicadorConexion'
import { MarcadorJuego } from '../componentes/MarcadorJuego'
import { PanelAsistencia } from '../componentes/PanelAsistencia'
import { RelojesJuego } from '../componentes/RelojesJuego'
import { botonPrincipal, botonSecundario } from '../componentes/estilos'
import { useAhora } from '../hooks/useAhora'
import { useAlertasJuego } from '../hooks/useAlertasJuego'
import { useJuego } from '../hooks/useJuego'
import { useWakeLock, type EstadoWakeLock } from '../hooks/useWakeLock'
import { proximoCambioMs } from '../logica/arquero'
import { msRestantes } from '../logica/cronometro'
import { MAX_JUGADORES_UNA_COLUMNA, textoDeshacer } from '../logica/juego'
import { textoVa } from '../logica/resumen'
import { desbloquearAudio } from '../logica/sonido'
import { useGrupoCargado } from './CargaGrupo'

/**
 * Juego `/g/:grupoId/partido/:partidoId`: marcador, botones de jugadores (un toque = gol,
 * US-04), panel de asistencia (US-09), "Deshacer" sin confirmación (US-05), cronómetro y
 * pantalla encendida (US-06) y alerta de cambio de arquero (US-10). Si otro celular marca el
 * partido, modo "Solo mirar" (spec 0.6) con "Tomar el marcador".
 */
export function Juego() {
  const grupo = useGrupoCargado()
  const { partidoId } = useParams()
  const partido = usePartido(partidoId)
  const jugadores = useJugadoresDelPartido(partidoId)
  const marca = useEsteCelularMarca(partidoId)
  const juego = useJuego(partidoId, jugadores, marca)
  const enCurso = partido ? partido.terminadoEn === null : false

  const ahora = useAhora(1000)
  const wakeLock = useWakeLock(enCurso)
  const avisoWakeLock = useAvisoWakeLock(wakeLock)
  const { cartelArquero, cerrarCartelArquero } = useAlertasJuego(partido, marca, ahora)
  // iOS/Android: el audio se habilita con una activación de usuario (click, no pointerdown).
  // Al retomar el partido, cada toque del Juego lo reintenta hasta que el contexto suena.
  const audioDesbloqueado = useRef(false)
  const alTocar = () => {
    if (audioDesbloqueado.current) return
    void Promise.resolve(desbloquearAudio())
      .then((listo) => {
        if (listo === true) audioDesbloqueado.current = true
      })
      .catch(() => undefined)
  }
  // Marcando: sube cada 10 s (spec 0.4). Mirando: baja el grupo cada 15 s (spec 0.6).
  useIntervaloSync(marca ? grupo.id : undefined, INTERVALO_SYNC_JUEGO_MS)
  const { actualizadoEn } = useRefrescoGrupo(grupo.id, { partidoId, activo: enCurso })

  if (partido === null || (partido && partido.grupoId !== grupo.id))
    return (
      <main className="mx-auto flex h-full w-full max-w-xl flex-col items-center justify-center gap-8 p-6 text-center">
        <p role="alert" className="text-2xl font-bold">
          No encontramos este partido en el celular.
        </p>
        <Link to={`/g/${grupo.id}`} className={botonPrincipal}>
          Ir al grupo
        </Link>
      </main>
    )

  // Un partido terminado no se edita: el Juego lleva al Resumen (también al llegar el cierre por el refresco).
  if (partido && partido.terminadoEn !== null)
    return <Navigate to={`/g/${grupo.id}/partido/${partido.id}/resumen`} replace />

  const goles = juego.estado?.goles ?? {}
  const panel = marca ? juego.panel : null
  const marcador = juego.estado?.marcador ?? { A: 0, B: 0 }

  return (
    <div
      onClickCapture={alTocar}
      className="mx-auto flex h-dvh w-full max-w-3xl flex-col gap-1 overflow-hidden p-1"
    >
      <h1 className="sr-only">Partido de {grupo.nombre}</h1>
      {!marca && <BarraSoloMirar actualizadoEn={actualizadoEn} />}
      {partido && (
        <RelojesJuego msRestantes={msRestantes(partido, ahora)} msArquero={proximoCambioMs(partido, ahora)} />
      )}
      {/* Área del marcador: el cartel de arquero y el aviso de Wake Lock van acá, nunca sobre los botones. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* "Terminar partido" e indicador de conexión comparten fila: nunca se pisan aunque diga "Sin señal · 100 sin subir". */}
        <div className="pointer-events-none absolute inset-x-1 top-1 z-10 flex items-start justify-between gap-2">
          {marca && partidoId && (
            <div className="pointer-events-auto shrink-0">
              <TerminarPartido grupoId={grupo.id} partidoId={partidoId} golesA={marcador.A} golesB={marcador.B} />
            </div>
          )}
          <div className="pointer-events-auto ml-auto flex min-w-0 justify-end">
            <IndicadorConexion grupoId={grupo.id} compacto />
          </div>
        </div>
        <MarcadorJuego marcador={marcador} masUno={juego.masUno} />
        {cartelArquero && (
          <button
            type="button"
            onClick={cerrarCartelArquero}
            className="animar-parpadeo absolute inset-0 z-20 flex items-center justify-center rounded-2xl border-4 border-tiza bg-white px-3 text-center text-[clamp(2.25rem,12vw,6rem)] leading-none font-black text-black"
          >
            Cambio de arquero
          </button>
        )}
        {avisoWakeLock.visible && (
          <button
            type="button"
            onClick={avisoWakeLock.cerrar}
            className="absolute inset-x-2 bottom-2 z-10 rounded-xl bg-equipo-b px-3 py-2 text-center text-base leading-tight font-bold text-cancha shadow-xl"
          >
            Tu celular puede apagar la pantalla. Subí el tiempo de bloqueo.
          </button>
        )}
      </div>

      {panel ? (
        <PanelAsistencia
          goleador={panel.goleador}
          companeros={panel.companeros}
          asistencias={juego.estado?.asistencias ?? {}}
          onElegir={juego.elegirAsistencia}
        />
      ) : (
        <div className="grid shrink-0 grid-cols-2 gap-2">
          {(['A', 'B'] as const).map((equipo) => (
            <ColumnaEquipo
              key={equipo}
              equipo={equipo}
              jugadores={partido ? jugadores : undefined}
              goles={goles}
              marca={marca}
              destelloId={juego.destelloId}
              onTocar={juego.tocarJugador}
            />
          ))}
        </div>
      )}

      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-1/3 z-20 flex justify-center px-4">
        {juego.aviso && (
          <p className="rounded-2xl bg-tiza px-6 py-4 text-center text-[clamp(1.25rem,6vw,2.25rem)] font-black text-cancha shadow-2xl">
            {juego.aviso}
          </p>
        )}
      </div>

      {marca ? (
        <button
          type="button"
          onClick={juego.deshacer}
          disabled={!juego.estado?.ultimoGol}
          className="flex min-h-[max(3.5rem,calc(100dvh/10))] w-full shrink-0 items-center justify-center rounded-2xl border-4 border-tiza/70 px-4 text-[clamp(1.25rem,5.5vw,2.25rem)] font-black text-tiza active:bg-tiza/20 disabled:border-tiza/20 disabled:text-tiza/40"
        >
          {juego.estado?.ultimoGol ? textoDeshacer(juego.nombreUltimoGoleador ?? '…') : textoDeshacer(null)}
        </button>
      ) : (
        <TomarMarcador partidoId={partido?.id} />
      )}
    </div>
  )
}

const DURACION_AVISO_WAKE_LOCK_MS = 15_000

/**
 * Aviso "Tu celular puede apagar la pantalla…" (spec US-06): una sola vez por visita al Juego
 * si no hay Wake Lock o lo rechazan. Se va al tocarlo o a los 15 s y no vuelve.
 */
function useAvisoWakeLock(estado: EstadoWakeLock) {
  const [fase, setFase] = useState<'nunca' | 'visible' | 'cerrado'>('nunca')
  useEffect(() => {
    if (estado === 'no-disponible' && fase === 'nunca') setFase('visible')
  }, [estado, fase])
  useEffect(() => {
    if (fase !== 'visible') return
    const id = setTimeout(() => setFase('cerrado'), DURACION_AVISO_WAKE_LOCK_MS)
    return () => clearTimeout(id)
  }, [fase])
  return { visible: fase === 'visible', cerrar: () => setFase('cerrado') }
}

interface PropsColumna {
  equipo: Equipo
  jugadores: JugadorDelPartido[] | undefined
  goles: Record<Id, number>
  marca: boolean
  destelloId: Id | null
  onTocar: (jugador: JugadorDelPartido) => void
}

function ColumnaEquipo({ equipo, jugadores, goles, marca, destelloId, onTocar }: PropsColumna) {
  const delEquipo = (jugadores ?? []).filter((j) => j.equipo === equipo)
  // Con muchos jugadores se reparten en dos subcolumnas para que entren sin scroll (F7 en 640 px).
  const subcolumnas = delEquipo.length > MAX_JUGADORES_UNA_COLUMNA ? 'grid-cols-2' : 'grid-cols-1'
  return (
    <section aria-label={`Equipo ${equipo}`} className={`grid content-start gap-1.5 ${subcolumnas}`}>
      {delEquipo.map((j) => (
        <BotonJugador
          key={j.id}
          nombre={j.nombre}
          equipo={equipo}
          goles={goles[j.id] ?? 0}
          deshabilitado={!marca}
          destellando={destelloId === j.id}
          onTocar={marca ? () => onTocar(j) : undefined}
        />
      ))}
    </section>
  )
}

function BarraSoloMirar({ actualizadoEn }: { actualizadoEn: number | null }) {
  const ahora = useAhora(1000)
  const hace = actualizadoEn === null ? null : Math.max(0, Math.round((ahora - actualizadoEn) / 1000))
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-3 rounded-xl bg-tiza/10 px-3 py-1.5 text-lg font-bold">
      <p>Solo mirar · Lo marca otro celular</p>
      {hace !== null && <p className="text-base font-normal opacity-80">Actualizado hace {hace} s</p>}
    </div>
  )
}

interface PropsTerminar {
  grupoId: Id
  partidoId: Id
  golesA: number
  golesB: number
}

/**
 * "Terminar partido" chico arriba a la izquierda (no le quita lugar a los botones) + diálogo
 * "¿Terminar el partido?" con el resultado (US-07). Es la única confirmación del Juego: cerrar
 * no se puede deshacer.
 */
function TerminarPartido({ grupoId, partidoId, golesA, golesB }: PropsTerminar) {
  const navigate = useNavigate()
  const [confirmando, setConfirmando] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState(false)

  async function terminar() {
    if (guardando) return
    setGuardando(true)
    setError(false)
    try {
      await terminarPartido(partidoId)
      navigate(`/g/${grupoId}/partido/${partidoId}/resumen`, { replace: true })
    } catch {
      setGuardando(false)
      setError(true)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className="flex min-h-12 items-center rounded-xl border-2 border-tiza/40 bg-black/60 px-3 text-base font-bold text-tiza active:bg-tiza/20"
      >
        Terminar partido
      </button>
      {confirmando && (
        <DialogoConfirmar
          titulo="¿Terminar el partido?"
          texto={textoVa(golesA, golesB)}
          confirmar="Terminar"
          cancelar="Seguir jugando"
          ocupado={guardando}
          onConfirmar={() => void terminar()}
          onCancelar={() => {
            setConfirmando(false)
            setError(false)
          }}
        />
      )}
      {error && (
        <p role="alert" className="fixed inset-x-4 top-4 z-[60] rounded-2xl bg-tiza p-4 text-center text-xl font-black text-cancha">
          No se pudo terminar el partido. Probá de nuevo.
        </p>
      )}
    </>
  )
}

/** "Tomar el marcador" chico abajo + diálogo de confirmación (spec 0.6). */
function TomarMarcador({ partidoId }: { partidoId: Id | undefined }) {
  const [confirmando, setConfirmando] = useState(false)
  const idTexto = useId()
  if (!partidoId) return null
  return (
    <>
      <button
        type="button"
        onClick={() => setConfirmando(true)}
        className="mx-auto flex min-h-12 shrink-0 items-center px-4 text-lg underline underline-offset-4 opacity-80 active:opacity-100"
      >
        Tomar el marcador
      </button>
      {confirmando && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={idTexto}
            className="flex w-full max-w-md flex-col gap-5 rounded-3xl border-2 border-tiza/30 bg-cancha p-6"
          >
            <p id={idTexto} className="text-2xl font-bold">
              Usalo solo si el otro celular ya no puede marcar (se quedó sin batería, se fue). ¿Marcar desde este
              celular?
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => {
                tomarMarcador(partidoId)
                setConfirmando(false)
              }}
              className={botonPrincipal}
            >
              Tomar el marcador
            </button>
            <button type="button" onClick={() => setConfirmando(false)} className={botonSecundario}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </>
  )
}
