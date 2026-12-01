// Puntuación con estrellas en el celular (US-11). Toda escritura entra a la cola de subida.
// El celular solo guarda las puntuaciones que dio él; de los demás conoce los agregados
// anónimos (cantidad y suma por jugador) que baja GET /api/grupos/:id (tabla `estrellas`).
import { useLiveQuery } from 'dexie-react-hooks'
import type { EstrellasRecibidas } from '../../shared/estadisticas'
import { estrellasValidas, puntuacionAbierta } from '../../shared/puntuaciones'
import { nuevoId } from '../../shared/ids'
import type { Id, Puntuacion } from '../../shared/tipos'
import { claveCompuesta, db, encolar, type PuntuacionSubida } from './db'

export class PuntuacionInvalidaError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PuntuacionInvalidaError'
  }
}

export type { EstrellasRecibidas }

/**
 * Guarda (o cambia) la puntuación de `deJugadorId` a `aJugadorId` en el partido: upsert en
 * `puntuaciones` + pendiente 'puntuacion', en una sola transacción. `actualizadoEn` =
 * Date.now() (o 1 ms después de la versión anterior, para que la nueva siempre gane).
 * Si las estrellas no cambian, no escribe nada y devuelve la que estaba. US-12: `id` aleatorio,
 * uno por (partido, de, a), que se conserva al cambiar las estrellas.
 * Tira PuntuacionInvalidaError sin escribir si: estrellas no es entero de 1 a 5, de = a, de o a
 * no jugaron el partido, son de equipos distintos (nunca al rival), el partido no está en el celular, sigue en curso o pasaron más de
 * 24 h desde terminadoEn.
 */
export async function puntuar(partidoId: Id, deJugadorId: Id, aJugadorId: Id, estrellas: number): Promise<Puntuacion> {
  if (!estrellasValidas(estrellas)) throw new PuntuacionInvalidaError('La puntuación va de 1 a 5 estrellas.')
  if (deJugadorId === aJugadorId) throw new PuntuacionInvalidaError('No te podés puntuar a vos mismo.')
  return db.transaction('rw', [db.partidos, db.partidoJugadores, db.puntuaciones, db.pendientes], async () => {
    const partido = await db.partidos.get(partidoId)
    if (!partido) throw new PuntuacionInvalidaError('El partido no está en este celular.')
    if (partido.terminadoEn === null) throw new PuntuacionInvalidaError('El partido sigue en curso.')
    const [de, a] = await db.partidoJugadores.bulkGet([
      [partidoId, deJugadorId],
      [partidoId, aJugadorId],
    ])
    if (!de || !a) throw new PuntuacionInvalidaError('Solo se puntúa entre los que jugaron el partido.')
    if (de.equipo !== a.equipo) throw new PuntuacionInvalidaError('Solo se puntúa a compañeros de tu equipo.')
    const clave: [Id, Id, Id] = [partidoId, deJugadorId, aJugadorId]
    const previa = await db.puntuaciones.get(clave)
    const ahora = Date.now()
    if (!puntuacionAbierta(partido, ahora)) throw new PuntuacionInvalidaError('La puntuación de este partido ya cerró.')
    if (previa && previa.estrellas === estrellas) return previa
    const actualizadoEn = previa ? Math.max(ahora, previa.actualizadoEn + 1) : ahora
    if (!puntuacionAbierta(partido, actualizadoEn)) throw new PuntuacionInvalidaError('La puntuación de este partido ya cerró.')
    // US-12: el id se genera una vez por (partido, de, a) y se reutiliza al cambiar las estrellas.
    const id = previa?.id || nuevoId()
    const puntuacion: Puntuacion = { id, partidoId, deJugadorId, aJugadorId, estrellas, actualizadoEn }
    await db.puntuaciones.put(puntuacion)
    await encolar(partido.grupoId, 'puntuacion', claveCompuesta(...clave))
    return puntuacion
  })
}

async function leerMisPuntuaciones(partidoId: Id, deJugadorId: Id): Promise<Record<Id, number>> {
  const mias = await db.puntuaciones.where('[partidoId+deJugadorId]').equals([partidoId, deJugadorId]).toArray()
  return Object.fromEntries(mias.map((p) => [p.aJugadorId, p.estrellas]))
}

/** Puntuaciones que dio `deJugadorId` desde este celular en el partido: aJugadorId → estrellas. */
export function misPuntuaciones(partidoId: Id, deJugadorId: Id): Promise<Record<Id, number>> {
  return leerMisPuntuaciones(partidoId, deJugadorId)
}

/**
 * Reactivo: puntuaciones que dio `deJugadorId` en el partido (aJugadorId → estrellas), para
 * precargar las estrellas. undefined mientras carga; {} sin ids.
 */
export function useMisPuntuaciones(partidoId: Id | undefined, deJugadorId: Id | null | undefined): Record<Id, number> | undefined {
  return useLiveQuery(
    async () => (partidoId && deJugadorId ? leerMisPuntuaciones(partidoId, deJugadorId) : {}),
    [partidoId, deJugadorId],
  )
}

const claveDe = (p: PuntuacionSubida) => claveCompuesta(p.partidoId, p.deJugadorId, p.aJugadorId)

/**
 * Estrellas recibidas por jugador en el grupo: los agregados del último GET, corregidos con las
 * puntuaciones propias de este celular. Las propias que la nube ya tenía al bajar se reemplazan
 * por su valor actual (sin contarlas dos veces); las que todavía no se subieron se suman.
 */
export async function estrellasDelGrupo(grupoId: Id): Promise<Record<Id, EstrellasRecibidas>> {
  const [guardadas, partidos] = await Promise.all([
    db.estrellas.get(grupoId),
    db.partidos.where('grupoId').equals(grupoId).primaryKeys(),
  ])
  const propias = partidos.length > 0 ? await db.puntuaciones.where('partidoId').anyOf(partidos).toArray() : []
  const total: Record<Id, EstrellasRecibidas> = {}
  const sumar = (jugadorId: Id, cantidad: number, suma: number) => {
    const t = (total[jugadorId] ??= { cantidad: 0, suma: 0 })
    t.cantidad += cantidad
    t.suma += suma
  }
  for (const e of guardadas?.jugadores ?? []) sumar(e.jugadorId, e.cantidad, e.suma)
  const incluidas = new Map((guardadas?.propiasIncluidas ?? []).map((p) => [claveDe(p), p]))
  for (const p of propias) {
    const incluida = incluidas.get(claveDe(p))
    if (incluida) sumar(p.aJugadorId, 0, p.estrellas - incluida.estrellas)
    else sumar(p.aJugadorId, 1, p.estrellas)
  }
  // Si la nube descartó alguna propia que creíamos subida, no mostrar números negativos.
  for (const [jugadorId, t] of Object.entries(total)) if (t.cantidad <= 0 || t.suma <= 0) delete total[jugadorId]
  return total
}

/**
 * Reactivo: jugadorId → { cantidad, suma } de estrellas recibidas en todo el grupo (promedio =
 * suma / cantidad). Ver estrellasDelGrupo. undefined mientras carga; {} sin grupo.
 */
export function usePuntuacionesPromedio(grupoId: Id | undefined): Record<Id, EstrellasRecibidas> | undefined {
  return useLiveQuery(async () => (grupoId ? estrellasDelGrupo(grupoId) : {}), [grupoId])
}
