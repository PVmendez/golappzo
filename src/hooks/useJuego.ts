// US-04 (#4), US-05 (#5) y US-09 (#9): interacción de la pantalla de Juego (gol al toque,
// panel de asistencia con cierre a los 5 s, deshacer sin confirmación y sus avisos). Los
// datos salen de src/datos/; acá solo se orquesta la UI.
import { useCallback, useEffect, useRef } from 'react'
import type { Equipo, Id } from '../../shared/tipos'
import { deshacerUltimoGolConGoleador, registrarAsistencia, registrarGol } from '../datos/eventos'
import { useEstadoJuego, type JugadorDelPartido } from '../datos/hooks'
import {
  DURACION_AVISO_ANULADO_MS,
  DURACION_CORTINA_GOL_MS,
  DURACION_DESTELLO_MS,
  DURACION_MAS_UNO_MS,
  DURACION_PANEL_ASISTENCIA_MS,
  DOBLE_TOQUE_MS,
  companerosDe,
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
  const { valor: panel, mostrar: abrirPanel, ocultar: cerrarPanel } =
    useTemporal<PanelAsistencia>(DURACION_PANEL_ASISTENCIA_MS)
  const { valor: aviso, mostrar: mostrarAviso } = useTemporal<string>(DURACION_AVISO_ANULADO_MS)
  const { valor: equipoMasUno, vez: vezMasUno, mostrar: mostrarMasUno, ocultar: ocultarMasUno } =
    useTemporal<Equipo>(DURACION_MAS_UNO_MS)
  const { valor: destelloId, mostrar: destellar } = useTemporal<Id>(DURACION_DESTELLO_MS)
  /** Cortina "GOL" (decorativa, no bloquea toques): quién hizo el gol. */
  const { valor: golCortina, vez: vezCortina, mostrar: mostrarCortina, ocultar: ocultarCortina } =
    useTemporal<{ equipo: Equipo; nombre: string }>(DURACION_CORTINA_GOL_MS)

  // Refs para que los callbacks async lean lo último sin rearmarse en cada render.
  const jugadoresRef = useRef(jugadores)
  const panelRef = useRef(panel)
  useEffect(() => {
    jugadoresRef.current = jugadores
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
  /**
   * Guarda síncrona contra el doble toque: desde que se toca un jugador hasta que se abre (o
   * no) el panel, los toques de jugador se ignoran. Si no, dos toques rápidos = dos goles.
   */
  const golEnVuelo = useRef(false)
  /** Último toque de jugador: el mismo jugador no puede meter dos goles en DOBLE_TOQUE_MS. */
  const ultimoToque = useRef<{ id: Id; en: number } | null>(null)
  // Con el panel ya en pantalla (las columnas no están) se libera la guarda.
  useEffect(() => {
    if (panel) golEnVuelo.current = false
  }, [panel])

  const tocarJugador = useCallback(
    (jugador: JugadorDelPartido) => {
      if (!marca || !partidoId || golEnVuelo.current) return
      const ahora = performance.now()
      const previo = ultimoToque.current
      if (previo && previo.id === jugador.id && ahora - previo.en < DOBLE_TOQUE_MS) return
      ultimoToque.current = { id: jugador.id, en: ahora }
      golEnVuelo.current = true
      let abrioPanel = false
      // Confirmación inmediata, sin esperar a IndexedDB.
      vibrar()
      mostrarMasUno(jugador.equipo)
      mostrarCortina({ equipo: jugador.equipo, nombre: jugador.nombre })
      destellar(jugador.id)
      const gen = generacion.current
      void encolar(() => registrarGol(partidoId, jugador.id))
        .then((gol) => {
          if (gen !== generacion.current) return
          const companeros = companerosDe(jugadoresRef.current ?? [], jugador.id)
          if (companeros.length > 0) {
            abrioPanel = true
            abrirPanel({ golId: gol.id, goleador: jugador, companeros })
          } else cerrarPanel()
        })
        .catch(() => {
          ocultarMasUno()
          ocultarCortina()
          mostrarAviso('No se pudo registrar el gol')
        })
        .finally(() => {
          // Si se abrió el panel, la guarda se suelta cuando ya está montado (efecto de arriba).
          if (!abrioPanel) golEnVuelo.current = false
        })
    },
    [
      marca,
      partidoId,
      encolar,
      mostrarMasUno,
      mostrarCortina,
      destellar,
      abrirPanel,
      cerrarPanel,
      ocultarMasUno,
      ocultarCortina,
      mostrarAviso,
    ],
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
    ocultarCortina()
    void encolar(() => deshacerUltimoGolConGoleador(partidoId))
      .then((resultado) => {
        if (resultado) mostrarAviso(textoGolAnulado(nombreEn(jugadoresRef.current, resultado.goleadorId)))
      })
      .catch(() => undefined)
  }, [marca, partidoId, encolar, cerrarPanel, ocultarMasUno, ocultarCortina, mostrarAviso])

  return {
    estado,
    panel,
    aviso,
    masUno: equipoMasUno ? { equipo: equipoMasUno, vez: vezMasUno } : null,
    cortina: golCortina ? { ...golCortina, vez: vezCortina } : null,
    destelloId,
    nombreUltimoGoleador: nombreEn(jugadores, estado?.ultimoGol?.jugadorId),
    tocarJugador,
    elegirAsistencia,
    deshacer,
  }
}
