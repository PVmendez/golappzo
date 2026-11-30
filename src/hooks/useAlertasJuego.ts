// US-06 (#6) y US-10 (#10): dispara las alertas del Juego ("Cambio de arquero" y "¡Tiempo!")
// en cada tic del reloj. La decisión es pura (logica/alertas.ts); acá solo los efectos: cartel,
// sonido y vibración. En modo solo mirar se ve el cartel pero no suena ni vibra.
import { useEffect, useRef } from 'react'
import type { Partido } from '../../shared/tipos'
import {
  DURACION_CARTEL_ARQUERO_MS,
  VIBRACION_ARQUERO,
  VIBRACION_TIEMPO,
  revisarAlertas,
  type AlertasAvisadas,
} from '../logica/alertas'
import { guardarAlertasAvisadas, leerAlertasAvisadas } from '../logica/alertasGuardadas'
import { vibrar } from '../logica/juego'
import { sonarAlerta } from '../logica/sonido'
import { useTemporal } from './useTemporal'

export function useAlertasJuego(partido: Partido | null | undefined, marca: boolean, ahora: number) {
  const { valor: cartel, mostrar, ocultar } = useTemporal<number>(DURACION_CARTEL_ARQUERO_MS)
  const avisadas = useRef<{ partidoId: string; alertas: AlertasAvisadas } | null>(null)

  useEffect(() => {
    if (!partido || partido.terminadoEn !== null) return
    // Lo avisado se lee del celular al montar: volver al Juego o recargar no repite la alerta.
    const previas =
      avisadas.current?.partidoId === partido.id ? avisadas.current.alertas : leerAlertasAvisadas(partido.id)
    const r = revisarAlertas(partido, ahora, previas)
    avisadas.current = { partidoId: partido.id, alertas: r.avisadas }
    if (r.avisadas.cambio !== previas.cambio || r.avisadas.tiempo !== previas.tiempo)
      guardarAlertasAvisadas(partido.id, r.avisadas)
    if (r.cambio !== null) {
      mostrar(r.cambio)
      if (marca) {
        sonarAlerta()
        vibrar(VIBRACION_ARQUERO)
      }
    } else if (r.tiempo && marca) {
      sonarAlerta()
      vibrar(VIBRACION_TIEMPO)
    }
  }, [partido, ahora, marca, mostrar])

  return { cartelArquero: cartel !== null, cerrarCartelArquero: ocultar }
}
