// Hooks reactivos para la UI. Leen de IndexedDB y se actualizan solos cuando cambian los datos.
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { Equipo, Grupo, Id, Jugador, Partido } from '../../shared/tipos'
import { iniciarSincronizacion, iniciarSincronizacionGlobal, type OpcionesSincronizacion } from './sincronizacion'
import { db } from './db'
import { ordenarJugadores } from './grupos'
import { partidoEnCurso, ultimoPartido } from './partidos'
import { listarMisGrupos, registrarGrupo, suscribirMisGrupos, type MiGrupo } from './misGrupos'
import { hayRed, suscribirRed } from './red'
import { descargarGrupo } from './sync'

/** undefined mientras lee IndexedDB; null si el grupo no está en este celular. */
export function useGrupo(grupoId: Id | undefined): Grupo | null | undefined {
  return useLiveQuery(
    async () => (grupoId ? ((await db.grupos.get(grupoId)) ?? null) : null),
    [grupoId],
  )
}

/** Jugadores del grupo (habituales e invitados) en orden alfabético; undefined mientras carga. */
export function useJugadores(grupoId: Id | undefined): Jugador[] | undefined {
  return useLiveQuery(
    async () => (grupoId ? ordenarJugadores(await db.jugadores.where('grupoId').equals(grupoId).toArray()) : []),
    [grupoId],
  )
}

/** Cantidad de cambios del grupo que todavía no se subieron (0 mientras carga). */
export function usePendientes(grupoId: Id | undefined): number {
  return (
    useLiveQuery(async () => (grupoId ? db.pendientes.where('grupoId').equals(grupoId).count() : 0), [grupoId]) ?? 0
  )
}

/** true si hay señal (navigator.onLine y el último pedido a la nube no falló por red). */
export function useEnLinea(): boolean {
  return useSyncExternalStore(suscribirRed, hayRed, () => true)
}

export interface EstadoConexion {
  enLinea: boolean
  pendientes: number
  /** Texto del indicador (spec 0.4) o null si no hay que mostrar nada. */
  texto: string | null
}

/** Datos del indicador de la barra superior: "Sin señal · N sin subir" / "Subiendo…" / nada. */
export function useEstadoConexion(grupoId: Id | undefined): EstadoConexion {
  const enLinea = useEnLinea()
  const pendientes = usePendientes(grupoId)
  const texto = pendientes === 0 ? null : enLinea ? 'Subiendo…' : `Sin señal · ${pendientes} sin subir`
  return { enLinea, pendientes, texto }
}

/** Grupos abiertos en este celular, del último usado al más viejo. */
export function useMisGrupos(): MiGrupo[] {
  return useSyncExternalStore(suscribirMisGrupos, listarMisGrupos, listarMisGrupos)
}

/** Mantiene sincronizado el grupo mientras el componente está montado. */
export function useSincronizacion(grupoId: Id | undefined, opciones: OpcionesSincronizacion = {}): void {
  const { intervaloMs, fetch } = opciones
  useEffect(() => {
    if (!grupoId) return
    return iniciarSincronizacion(grupoId, { intervaloMs, fetch })
  }, [grupoId, intervaloMs, fetch])
}

/**
 * Sube los pendientes de todos los grupos del celular mientras la app está abierta.
 * Montarlo una sola vez en la raíz (App).
 */
export function useSincronizacionGlobal(opciones: OpcionesSincronizacion = {}): void {
  const { intervaloMs, fetch } = opciones
  useEffect(() => iniciarSincronizacionGlobal({ intervaloMs, fetch }), [intervaloMs, fetch])
}

/** Cantidad de pendientes del grupo que la nube rechazó y quedaron apartados (0 mientras carga). */
export function useRechazados(grupoId: Id | undefined): number {
  return (
    useLiveQuery(async () => (grupoId ? db.rechazados.where('grupoId').equals(grupoId).count() : 0), [grupoId]) ?? 0
  )
}

export type EstadoCarga = 'cargando' | 'listo' | 'no-existe' | 'sin-red'

export interface CargaGrupo {
  estado: EstadoCarga
  /** El grupo local (undefined mientras se lee IndexedDB, null si no está). */
  grupo: Grupo | null | undefined
  /** Vuelve a intentar la descarga (botón "Reintentar"). */
  reintentar: () => void
}

/**
 * Carga de un grupo al entrar a /g/:grupoId/... (spec 0.3). Muestra lo local enseguida y,
 * en paralelo, baja el grupo de la nube y lo mezcla. Si el grupo queda disponible, lo
 * recuerda en "mis grupos" (un link inexistente no se guarda).
 * - 'listo': está en IndexedDB (aunque no haya señal).
 * - 'no-existe': no está local y la nube respondió 404 → "Este grupo no existe. Revisá el link."
 * - 'sin-red': no está local y no se pudo bajar → "No pudimos cargar el grupo. …" + Reintentar.
 */
export function useCargaGrupo(grupoId: Id | undefined): CargaGrupo {
  const grupo = useGrupo(grupoId)
  const [descarga, setDescarga] = useState<{ id: Id | undefined; intento: number; resultado: EstadoCarga | null }>({
    id: grupoId,
    intento: 0,
    resultado: null,
  })
  const intento = descarga.id === grupoId ? descarga.intento : 0
  const resultado = descarga.id === grupoId ? descarga.resultado : null

  useEffect(() => {
    if (!grupoId) return
    let vigente = true
    void descargarGrupo(grupoId).then((r) => {
      if (!vigente) return
      setDescarga({
        id: grupoId,
        intento,
        resultado: r === 'ok' ? 'listo' : r === 'no-existe' ? 'no-existe' : 'sin-red',
      })
    })
    return () => {
      vigente = false
    }
  }, [grupoId, intento])

  useEffect(() => {
    if (grupo) registrarGrupo(grupo)
  }, [grupo])

  const reintentar = useCallback(() => {
    setDescarga((d) => ({ id: grupoId, intento: (d.id === grupoId ? d.intento : 0) + 1, resultado: null }))
  }, [grupoId])

  let estado: EstadoCarga
  if (grupo) estado = 'listo'
  else if (grupo === undefined || resultado === null || resultado === 'listo') estado = 'cargando'
  else estado = resultado
  return { estado, grupo, reintentar }
}

/** Partido en curso del grupo: undefined mientras lee IndexedDB, null si no hay. Reactivo. */
export function usePartidoEnCurso(grupoId: Id | undefined): Partido | null | undefined {
  return useLiveQuery(async () => (grupoId ? ((await partidoEnCurso(grupoId)) ?? null) : null), [grupoId])
}

/** Último partido del grupo por empezadoEn (terminado o no): undefined mientras carga, null si no hay. */
export function useUltimoPartido(grupoId: Id | undefined): Partido | null | undefined {
  return useLiveQuery(async () => (grupoId ? ((await ultimoPartido(grupoId)) ?? null) : null), [grupoId])
}

/** Un partido por id: undefined mientras carga, null si no está en este celular. */
export function usePartido(partidoId: Id | undefined): Partido | null | undefined {
  return useLiveQuery(async () => (partidoId ? ((await db.partidos.get(partidoId)) ?? null) : null), [partidoId])
}

export interface JugadorDelPartido extends Jugador {
  equipo: Equipo
}

/**
 * Jugadores del partido con su equipo, en orden alfabético (filtrar por `equipo` para cada
 * columna). undefined mientras carga; [] si no hay partido. Si un PartidoJugador apunta a un
 * jugador que todavía no está en este celular, se omite hasta que llegue.
 */
export function useJugadoresDelPartido(partidoId: Id | undefined): JugadorDelPartido[] | undefined {
  return useLiveQuery(async () => {
    if (!partidoId) return []
    const pjs = await db.partidoJugadores.where('partidoId').equals(partidoId).toArray()
    const jugadores = await db.jugadores.bulkGet(pjs.map((pj) => pj.jugadorId))
    const resultado: JugadorDelPartido[] = []
    pjs.forEach((pj, i) => {
      const j = jugadores[i]
      if (j) resultado.push({ ...j, equipo: pj.equipo })
    })
    return ordenarJugadores(resultado)
  }, [partidoId])
}
