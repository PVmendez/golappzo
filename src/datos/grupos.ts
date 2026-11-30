// Grupo y jugadores en el celular (US-01, US-02). Toda escritura entra a la cola de subida.
import { nuevoId, nuevoIdGrupo } from '../../shared/ids'
import type { Grupo, Id, Jugador } from '../../shared/tipos'
import { LIMITES } from '../../shared/validacion'
import { db, encolar } from './db'
import { registrarGrupo } from './misGrupos'
import { compararNombres, limpiarNombre, normalizarNombre } from './nombres'

export class JugadorRepetidoError extends Error {
  constructor(readonly jugadorExistente: Jugador) {
    super(`Ya hay un jugador llamado ${jugadorExistente.nombre}. Agregalo con otro apodo.`)
    this.name = 'JugadorRepetidoError'
  }
}

export class NombreInvalidoError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NombreInvalidoError'
  }
}

function validarNombre(nombre: string, max: number, que: string): string {
  const limpio = limpiarNombre(nombre)
  if (limpio.length === 0) throw new NombreInvalidoError(`El nombre del ${que} no puede estar vacío.`)
  if ([...limpio].length > max) throw new NombreInvalidoError(`El nombre del ${que} puede tener hasta ${max} caracteres.`)
  return limpio
}

/** Crea el grupo en el celular, lo encola para subir y lo recuerda en "mis grupos". */
export async function crearGrupo(nombre: string): Promise<Grupo> {
  const grupo: Grupo = {
    id: nuevoIdGrupo(),
    nombre: validarNombre(nombre, LIMITES.nombreGrupo, 'grupo'),
    creadoEn: Date.now(),
  }
  await db.transaction('rw', db.grupos, db.pendientes, async () => {
    await db.grupos.add(grupo)
    await encolar(grupo.id, 'grupo', grupo.id)
  })
  registrarGrupo(grupo)
  return grupo
}

export async function obtenerGrupo(grupoId: Id): Promise<Grupo | undefined> {
  return db.grupos.get(grupoId)
}

/**
 * Agrega un jugador (o invitado) al grupo. Tira JugadorRepetidoError si ya hay uno con el
 * mismo nombre (sin mayúsculas, acentos ni espacios de más) y NombreInvalidoError si el
 * nombre está vacío o es muy largo.
 */
export async function agregarJugador(
  grupoId: Id,
  nombre: string,
  opciones: { invitado?: boolean } = {},
): Promise<Jugador> {
  const limpio = validarNombre(nombre, LIMITES.nombreJugador, 'jugador')
  const buscado = normalizarNombre(limpio)
  return db.transaction('rw', db.jugadores, db.pendientes, async () => {
    const existentes = await db.jugadores.where('grupoId').equals(grupoId).toArray()
    const repetido = existentes.find((j) => normalizarNombre(j.nombre) === buscado)
    if (repetido) throw new JugadorRepetidoError(repetido)
    const jugador: Jugador = {
      id: nuevoId(),
      grupoId,
      nombre: limpio,
      invitado: opciones.invitado ?? false,
      creadoEn: Date.now(),
    }
    await db.jugadores.add(jugador)
    await encolar(grupoId, 'jugador', jugador.id)
    return jugador
  })
}

export function ordenarJugadores<J extends Jugador>(jugadores: J[]): J[] {
  return [...jugadores].sort((a, b) => compararNombres(a.nombre, b.nombre))
}

/** Todos los jugadores del grupo (habituales e invitados) en orden alfabético. */
export async function listarJugadores(grupoId: Id): Promise<Jugador[]> {
  return ordenarJugadores(await db.jugadores.where('grupoId').equals(grupoId).toArray())
}
