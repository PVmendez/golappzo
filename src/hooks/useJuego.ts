// US-04 (#4), US-05 (#5) y US-09 (#9): interacción de la pantalla de Juego (gol al toque,
// panel de asistencia con cierre a los 5 s, deshacer sin confirmación y sus avisos). Los
// datos salen de src/datos/; acá solo se orquesta la UI.
import { useCallback, useEffect, useRef } from 'react'
import type { Equipo, Id } from '../../shared/tipos'
import { deshacerUltimoGol, registrarAsistencia, registrarGol } from '../datos/eventos'
import { useEstadoJuego, useEventos, type JugadorDelPartido } from '../datos/hooks'
import {
  DURACION_AVISO_ANULADO_MS,
  DURACION_DESTELLO_MS,
  DURACION_MAS_UNO_MS,
  DURACION_PANEL_ASISTENCIA_MS,
  companerosDe,
  goleadorAnulado,
  textoGolAnulado,
  vibrar,
} from '../logica/juego'
import { useTemporal } from './useTemporal'

export interface PanelAsistencia {
  golId: Id
  goleador: JugadorDelPartido
  companeros: JugadorDelPartido[]
}

function nombreEn(jugadores: readonly JugadorDelPartido[] | undefined, id: Id | null | undefined): string | null {
  if (!id) return null
  return jugadores?.find((j) => j.id === id)?.nombre ?? null
}

/**
 * Estado y acciones del Juego. `marca` = este celular marca el partido (si no, las acciones
 * no hacen nada: modo solo mirar).
 */
export function useJuego(partidoId: Id | undefined, jugadores: JugadorDelPartido[] | undefined, marca: boolean) {
  const estado = useEstadoJuego(partidoId)
  const eventos = useEventos(partidoId)
  const { valor: panel, mostrar: abrirPanel, ocultar: cerrarPanel } =
    useTemporal<PanelAsistencia>(DURACION_PANEL_ASISTENCIA_MS)
  const { valor: aviso, mostrar: mostrarAviso } = useTemporal<string>(DURACION_AVISO_ANULADO_MS)
  const { valor: equipoMasUno, vez: vezMasUno, mostrar: mostrarMasUno, ocultar: ocultarMasUno } =
    useTemporal<Equipo>(DURACION_MAS_UNO_MS)
  const { valor: destelloId, mostrar: destellar } = useTemporal<Id>(DURACION_DESTELLO_MS)

  // Refs para que los callbacks async lean lo último sin rearmarse en cada render.
  const jugadoresRef = useRef(jugadores)
  const eventosRef = useRef(eventos)
  const panelRef = useRef(panel)
  useEffect(() => {
    jugadoresRef.current = jugadores
    eventosRef.current = eventos
    panelRef.current = panel
  })

  /** Encadena las escrituras: un deshacer nunca corre antes que el gol que lo precede. */
  const cola = useRef<Promise<unknown>>(Promise.resolve())
  const encolar = useCallback(<T,>(tarea: () => Promise<T>): Promise<T> => {
    const siguiente = cola.current.then(tarea, tarea)
    cola.current = siguiente.catch(() => undefined)
    return siguiente
  }, [])
  /** Sube con cada deshacer: un gol cuyo guardado termina después no abre el panel. */
  const generacion = useRef(0)
  /** golId → goleador de los goles hechos en esta pantalla (por si la lectura reactiva no llegó). */
  const golesPropios = useRef(new Map<Id, Id>())

  const tocarJugador = useCallback(
    (jugador: JugadorDelPartido) => {
      if (!marca || !partidoId) return
      // Confirmación inmediata, sin esperar a IndexedDB.
      vibrar()
      mostrarMasUno(jugador.equipo)
      destellar(jugador.id)
      const gen = generacion.current
      void encolar(() => registrarGol(partidoId, jugador.id))
        .then((gol) => {
          golesPropios.current.set(gol.id, jugador.id)
          if (gen !== generacion.current) return
          const companeros = companerosDe(jugadoresRef.current ?? [], jugador.id)
          if (companeros.length > 0) abrirPanel({ golId: gol.id, goleador: jugador, companeros })
          else cerrarPanel()
        })
        .catch(() => {
          ocultarMasUno()
          mostrarAviso('No se pudo registrar el gol')
        })
    },
    [marca, partidoId, encolar, mostrarMasUno, destellar, abrirPanel, cerrarPanel, ocultarMasUno, mostrarAviso],
  )

  /** Toque en el panel: un compañero registra la asistencia; null = "Sin asistencia". */
  const elegirAsistencia = useCallback(
    (asistidorId: Id | null) => {
      const abierto = panelRef.current
      cerrarPanel()
      if (!abierto || !asistidorId) return
      void encolar(() => registrarAsistencia(abierto.golId, asistidorId)).catch(() => undefined)
    },
    [encolar, cerrarPanel],
  )

  /** Anula el último gol vivo, sin confirmación; con el panel abierto, también lo cierra. */
  const deshacer = useCallback(() => {
    if (!marca || !partidoId) return
    generacion.current += 1
    cerrarPanel()
    ocultarMasUno()
    void encolar(() => deshacerUltimoGol(partidoId))
      .then((evento) => {
        if (!evento) return
        const goleador =
          goleadorAnulado(eventosRef.current ?? [], evento) ??
          (evento.eventoRef ? golesPropios.current.get(evento.eventoRef) : null)
        mostrarAviso(textoGolAnulado(nombreEn(jugadoresRef.current, goleador)))
      })
      .catch(() => undefined)
  }, [marca, partidoId, encolar, cerrarPanel, ocultarMasUno, mostrarAviso])

  return {
    estado,
    panel,
    aviso,
    masUno: equipoMasUno ? { equipo: equipoMasUno, vez: vezMasUno } : null,
    destelloId,
    nombreUltimoGoleador: nombreEn(jugadores, estado?.ultimoGol?.jugadorId),
    tocarJugador,
    elegirAsistencia,
    deshacer,
  }
}
