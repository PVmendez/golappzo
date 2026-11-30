// Hooks reactivos para la UI. Leen de IndexedDB y se actualizan solos cuando cambian los datos.
import { useLiveQuery } from 'dexie-react-hooks'
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import {
  asistenciasPorJugador,
  calcularMarcador,
  compararEventos,
  golesPorJugador,
  ultimoGolVigente,
  type Marcador,
} from '../../shared/marcador'
import { calcularEstadisticas, type FilaEstadisticas } from '../../shared/estadisticas'
import type { Equipo, Evento, Grupo, Id, Jugador, Partido, PartidoJugador } from '../../shared/tipos'
import {
  iniciarSincronizacion,
  iniciarSincronizacionGlobal,
  preferirIntervaloSync,
  type OpcionesSincronizacion,
} from './sincronizacion'
import { db, SEPARADOR_CLAVE } from './db'
import { ordenarJugadores } from './grupos'
import { partidoEnCurso, partidosTerminados, ultimoPartido, ultimoPartidoTerminado } from './partidos'
import { listarMisGrupos, registrarGrupo, suscribirMisGrupos, type MiGrupo } from './misGrupos'
import { hayRed, suscribirRed } from './red'
import { useEsteCelularMarca } from './marcador'
import { estrellasDelGrupo } from './puntuaciones'
import { descargarGrupo, type OpcionesRed } from './sync'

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

/** Partidos terminados del grupo, del más reciente al más viejo (historial). undefined mientras carga. */
export function usePartidosTerminados(grupoId: Id | undefined): Partido[] | undefined {
  return useLiveQuery(async () => (grupoId ? partidosTerminados(grupoId) : []), [grupoId])
}

/**
 * Último partido terminado del grupo (por terminadoEn): undefined mientras carga, null si no
 * hay. Para el aviso "Puntuá a tus compañeros…" del hub, combinarlo con puntuacionAbierta.
 */
export function useUltimoPartidoTerminado(grupoId: Id | undefined): Partido | null | undefined {
  return useLiveQuery(async () => (grupoId ? ((await ultimoPartidoTerminado(grupoId)) ?? null) : null), [grupoId])
}

/**
 * Cuántos cambios sin subir afectan a este partido: el grupo, el partido, sus jugadores, su
 * armado, sus eventos y sus puntuaciones. 0 → "Guardado en la nube"; > 0 → "Guardado en este
 * celular. Se sube cuando vuelva la señal." undefined mientras carga.
 */
export function usePendientesDelPartido(partidoId: Id | undefined): number | undefined {
  return useLiveQuery(async () => {
    if (!partidoId) return 0
    const partido = await db.partidos.get(partidoId)
    if (!partido) return 0
    const [pendientes, pjs, eventos] = await Promise.all([
      db.pendientes.where('grupoId').equals(partido.grupoId).toArray(),
      db.partidoJugadores.where('partidoId').equals(partidoId).toArray(),
      db.eventos.where('partidoId').equals(partidoId).primaryKeys(),
    ])
    const jugadores = new Set(pjs.map((pj) => pj.jugadorId))
    const idsEventos = new Set(eventos)
    const prefijo = `${partidoId}${SEPARADOR_CLAVE}`
    return pendientes.filter((p) => {
      switch (p.entidad) {
        case 'grupo':
          return true
        case 'partido':
          return p.clave === partidoId
        case 'jugador':
          return jugadores.has(p.clave)
        case 'evento':
          return idsEventos.has(p.clave)
        case 'partidoJugador':
        case 'puntuacion':
          return p.clave.startsWith(prefijo)
      }
    }).length
  }, [partidoId])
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

async function leerEventos(partidoId: Id): Promise<Evento[]> {
  const eventos = await db.eventos
    .where('[partidoId+creadoEn]')
    .between([partidoId, -Infinity], [partidoId, Infinity])
    .toArray()
  return eventos.sort(compararEventos)
}

/** Todos los eventos del partido (incluidos deshacer) por creadoEn. undefined mientras carga. */
export function useEventos(partidoId: Id | undefined): Evento[] | undefined {
  return useLiveQuery(async () => (partidoId ? leerEventos(partidoId) : []), [partidoId])
}

/** Marcador { A, B } del partido desde IndexedDB, reactivo. undefined mientras carga. */
export function useMarcador(partidoId: Id | undefined): Marcador | undefined {
  return useLiveQuery(async () => {
    if (!partidoId) return { A: 0, B: 0 }
    const [eventos, pjs] = await Promise.all([
      leerEventos(partidoId),
      db.partidoJugadores.where('partidoId').equals(partidoId).toArray(),
    ])
    return calcularMarcador(eventos, pjs)
  }, [partidoId])
}

export interface EstadoJuego {
  marcador: Marcador
  /** jugadorId → goles vigentes en este partido (contador "· 2" del botón). */
  goles: Record<Id, number>
  /** jugadorId → asistencias vigentes en este partido. */
  asistencias: Record<Id, number>
  /** El gol que anula "Deshacer" (para "Deshacer gol de <nombre>"), o null → botón deshabilitado. */
  ultimoGol: Evento | null
}

/** Todo lo que la pantalla de Juego deriva de los eventos, en una sola consulta reactiva. */
export function useEstadoJuego(partidoId: Id | undefined): EstadoJuego | undefined {
  return useLiveQuery(async () => {
    const [eventos, pjs] = partidoId
      ? await Promise.all([leerEventos(partidoId), db.partidoJugadores.where('partidoId').equals(partidoId).toArray()])
      : [[], []]
    return {
      marcador: calcularMarcador(eventos, pjs),
      goles: golesPorJugador(eventos),
      asistencias: asistenciasPorJugador(eventos),
      ultimoGol: ultimoGolVigente(eventos),
    }
  }, [partidoId])
}

/**
 * Mientras el componente está montado, la sincronización del grupo corre al menos cada
 * `intervaloMs`. El Juego lo usa con INTERVALO_SYNC_JUEGO_MS (10 s): acelera el loop que ya
 * monta CargaGrupo con useSincronizacion (30 s) en vez de levantar otro.
 */
export function useIntervaloSync(grupoId: Id | undefined, intervaloMs: number): void {
  useEffect(() => {
    if (!grupoId) return
    return preferirIntervaloSync(grupoId, intervaloMs)
  }, [grupoId, intervaloMs])
}

export const INTERVALO_REFRESCO_MS = 15_000

export interface OpcionesRefresco extends OpcionesRed {
  /** Cada cuánto bajar el grupo. Por defecto 15 s (spec 0.6). */
  intervaloMs?: number
  /** Si se pasa, no refresca mientras este celular marque ese partido (modo marcar). */
  partidoId?: Id
  /** false para pausar el refresco. Por defecto true. */
  activo?: boolean
}

export interface Refresco {
  /** Date.now() de la última descarga OK de este hook ("Actualizado hace N s"); null si todavía no hubo. */
  actualizadoEn: number | null
}

/**
 * Modo "Solo mirar" (spec 0.6): baja el grupo de la nube (descargarGrupo) al montar y cada
 * `intervaloMs`, para ver los goles que marca otro celular. Con `partidoId`, se pausa solo
 * mientras este celular marca ese partido (y arranca solo al dejar de marcar). Sin señal no
 * pide nada. Lo descargado se mezcla en IndexedDB y los hooks de lectura se actualizan solos.
 */
export function useRefrescoGrupo(grupoId: Id | undefined, opciones: OpcionesRefresco = {}): Refresco {
  const { intervaloMs = INTERVALO_REFRESCO_MS, partidoId, activo = true, fetch } = opciones
  const marca = useEsteCelularMarca(partidoId)
  const encendido = Boolean(grupoId) && activo && !(partidoId && marca)
  const [actualizado, setActualizado] = useState<{ grupoId: Id | undefined; en: number | null }>({
    grupoId,
    en: null,
  })

  useEffect(() => {
    if (!encendido || !grupoId) return
    let vigente = true
    let corriendo = false
    const refrescar = async () => {
      if (corriendo || (typeof navigator !== 'undefined' && !navigator.onLine)) return
      corriendo = true
      try {
        const r = await descargarGrupo(grupoId, { fetch })
        if (vigente && r === 'ok') setActualizado({ grupoId, en: Date.now() })
      } finally {
        corriendo = false
      }
    }
    void refrescar()
    const intervalo = setInterval(() => void refrescar(), intervaloMs)
    return () => {
      vigente = false
      clearInterval(intervalo)
    }
  }, [encendido, grupoId, intervaloMs, fetch])

  return { actualizadoEn: actualizado.grupoId === grupoId ? actualizado.en : null }
}

interface DatosEstadisticas {
  partidos: Partido[]
  partidoJugadores: PartidoJugador[]
  eventos: Evento[]
  jugadores: Jugador[]
}

/** Partidos, armados, eventos y jugadores del grupo (todo, incluidos partidos en curso). */
async function leerDatosDelGrupo(grupoId: Id): Promise<DatosEstadisticas> {
  const [partidos, jugadores] = await Promise.all([
    db.partidos.where('grupoId').equals(grupoId).toArray(),
    db.jugadores.where('grupoId').equals(grupoId).toArray(),
  ])
  const ids = partidos.map((p) => p.id)
  const [partidoJugadores, eventos] =
    ids.length > 0
      ? await Promise.all([
          db.partidoJugadores.where('partidoId').anyOf(ids).toArray(),
          db.eventos.where('partidoId').anyOf(ids).toArray(),
        ])
      : [[], []]
  return { partidos, partidoJugadores, eventos, jugadores }
}

/**
 * Tabla de estadísticas del grupo (US-08), ya ordenada: goles → asistencias → promedio →
 * nombre. Solo partidos terminados; ★ = estrellasDelGrupo (lo mismo que
 * usePuntuacionesPromedio, leído en la misma consulta). Reactivo; undefined mientras carga,
 * [] sin grupo o sin partidos terminados.
 */
export function useEstadisticas(grupoId: Id | undefined): FilaEstadisticas[] | undefined {
  return useLiveQuery(async () => {
    if (!grupoId) return []
    const [d, estrellas] = await Promise.all([leerDatosDelGrupo(grupoId), estrellasDelGrupo(grupoId)])
    return calcularEstadisticas(d.partidos, d.partidoJugadores, d.eventos, d.jugadores, estrellas)
  }, [grupoId])
}

export interface GolesDeJugador {
  jugadorId: Id
  nombre: string
  invitado: boolean
  equipo: Equipo | null
  goles: number
}

export interface ResumenPartidoTerminado {
  partido: Partido
  marcador: Marcador
  /** Goleadores del partido (goles > 0), de más a menos goles y después por nombre. */
  goles: GolesDeJugador[]
}

/**
 * Historial del grupo (US-08): partidos terminados del más reciente (terminadoEn) al más
 * viejo, cada uno con marcador y goleadores. El primero es la tarjeta "Último partido".
 * Reactivo; undefined mientras carga, [] sin grupo o sin partidos terminados. Un goleador que
 * todavía no llegó a este celular se omite de `goles` (el marcador sí lo cuenta si su
 * PartidoJugador está).
 */
export function useHistorialPartidos(grupoId: Id | undefined): ResumenPartidoTerminado[] | undefined {
  return useLiveQuery(async () => {
    if (!grupoId) return []
    const [terminados, d] = await Promise.all([partidosTerminados(grupoId), leerDatosDelGrupo(grupoId)])
    const jugadores = new Map(d.jugadores.map((j) => [j.id, j]))
    return terminados.map((partido) => {
      const eventos = d.eventos.filter((e) => e.partidoId === partido.id)
      const pjs = d.partidoJugadores.filter((pj) => pj.partidoId === partido.id)
      const equipoDe = new Map(pjs.map((pj) => [pj.jugadorId, pj.equipo]))
      const goles: GolesDeJugador[] = []
      for (const [jugadorId, n] of Object.entries(golesPorJugador(eventos))) {
        const j = jugadores.get(jugadorId)
        if (j) goles.push({ jugadorId, nombre: j.nombre, invitado: j.invitado, equipo: equipoDe.get(jugadorId) ?? null, goles: n })
      }
      goles.sort((a, b) => b.goles - a.goles || a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }) || (a.jugadorId < b.jugadorId ? -1 : 1))
      return { partido, marcador: calcularMarcador(eventos, pjs), goles }
    })
  }, [grupoId])
}
