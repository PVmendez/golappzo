// Base local (IndexedDB vía Dexie). La UI lee y escribe solo acá; la nube se alimenta
// desde la cola `pendientes` (ver sync.ts).
import Dexie, { type EntityTable, type Table } from 'dexie'
import { nuevoId } from '../../shared/ids'
import type { EstrellasJugador, Evento, Grupo, Id, Jugador, Partido, PartidoJugador, Puntuacion } from '../../shared/tipos'

/** Tipo de entidad que puede quedar pendiente de subir. Sumar acá las nuevas. */
export type EntidadPendiente = 'grupo' | 'jugador' | 'partido' | 'partidoJugador' | 'evento' | 'puntuacion'

/**
 * Una entrada de la cola de subida: "la entidad X con clave Y del grupo Z cambió".
 * Se manda el estado actual de la entidad al sincronizar, así que si una entidad cambia
 * dos veces (p. ej. un partido que termina) se sube su última versión.
 */
export interface Pendiente {
  seq?: number
  grupoId: Id
  entidad: EntidadPendiente
  /** id de la entidad; para claves compuestas, las partes unidas con SEPARADOR_CLAVE. */
  clave: string
  creadoEn: number
}

/**
 * Pendiente que la nube rechazó (4xx) aun aislado de a uno. Se aparta de la cola para que no
 * trabe al resto; el dato sigue en su tabla de IndexedDB. Sirve para diagnosticar.
 */
export interface Rechazado extends Pendiente {
  status: number
  motivo: string
  rechazadoEn: number
}

/** Clave Dexie de una puntuación: [partidoId, deJugadorId, aJugadorId]. */
export type ClavePuntuacion = [Id, Id, Id]

/**
 * Última versión de una puntuación propia que la nube confirmó (POST /sync con 200). Sirve
 * para no contar dos veces la propia al sumarla a los agregados que baja el GET.
 */
export interface PuntuacionSubida {
  partidoId: Id
  deJugadorId: Id
  aJugadorId: Id
  estrellas: number
}

/**
 * Agregados anónimos de estrellas de un grupo, tal como los bajó el último GET, junto con las
 * puntuaciones propias que la nube ya tenía en ese momento (incluidas en esos agregados).
 */
export interface EstrellasGrupo {
  grupoId: Id
  jugadores: EstrellasJugador[]
  propiasIncluidas: PuntuacionSubida[]
  bajadoEn: number
}

/**
 * US-12: lo que el último GET del grupo dijo de cuentas y visibilidad. Una fila por grupo.
 * `vinculados` son jugadores con cuenta (sin decir de quién).
 */
export interface InfoGrupo {
  grupoId: Id
  publico: boolean
  idPublico: string | null
  /** US-13: último código conocido del grupo; ausente o null si nunca se bajó. */
  codigo?: string | null
  vinculados: Id[]
  actualizadoEn: number
}

export const SEPARADOR_CLAVE = '|'

export function claveCompuesta(...partes: string[]): string {
  return partes.join(SEPARADOR_CLAVE)
}

export class BaseGolappzo extends Dexie {
  grupos!: EntityTable<Grupo, 'id'>
  jugadores!: EntityTable<Jugador, 'id'>
  partidos!: EntityTable<Partido, 'id'>
  partidoJugadores!: Table<PartidoJugador, [Id, Id]>
  eventos!: EntityTable<Evento, 'id'>
  pendientes!: EntityTable<Pendiente, 'seq'>
  rechazados!: EntityTable<Rechazado, 'seq'>
  /** Solo las puntuaciones que dio este celular (la nube nunca devuelve las de otros). */
  puntuaciones!: Table<Puntuacion, ClavePuntuacion>
  puntuacionesSubidas!: Table<PuntuacionSubida, ClavePuntuacion>
  estrellas!: EntityTable<EstrellasGrupo, 'grupoId'>
  infoGrupos!: EntityTable<InfoGrupo, 'grupoId'>

  constructor() {
    super('golappzo')
    // Para cambiar índices: agregar this.version(2).stores({...}) y no tocar esta.
    this.version(1).stores({
      grupos: 'id',
      jugadores: 'id, grupoId',
      partidos: 'id, grupoId, [grupoId+empezadoEn]',
      partidoJugadores: '[partidoId+jugadorId], partidoId, jugadorId',
      eventos: 'id, partidoId, [partidoId+creadoEn]',
      pendientes: '++seq, grupoId',
    })
    this.version(2).stores({ rechazados: 'seq, grupoId' })
    // US-11: puntuaciones propias, las ya confirmadas por la nube y los agregados por grupo.
    this.version(3).stores({
      puntuaciones: '[partidoId+deJugadorId+aJugadorId], partidoId, [partidoId+deJugadorId]',
      puntuacionesSubidas: '[partidoId+deJugadorId+aJugadorId], partidoId',
      estrellas: 'grupoId',
    })
    // US-12: cada puntuación lleva un `id` aleatorio (se lo asigna acá a las que ya estaban) y
    // `infoGrupos` guarda `publico`, `idPublico` y `vinculados` del GET.
    this.version(4)
      .stores({ infoGrupos: 'grupoId' })
      .upgrade(async (tx) => {
        await tx
          .table<Partial<Puntuacion>>('puntuaciones')
          .toCollection()
          .modify((p) => {
            if (!p.id) p.id = nuevoId()
          })
      })
  }
}

export const db = new BaseGolappzo()

/**
 * Agrega a la cola de subida. Llamarla dentro de una transacción de Dexie que incluya
 * `db.pendientes` y la tabla de la entidad, para que dato y pendiente se escriban juntos.
 */
export async function encolar(grupoId: Id, entidad: EntidadPendiente, clave: string): Promise<void> {
  await db.pendientes.add({ grupoId, entidad, clave, creadoEn: Date.now() })
}
