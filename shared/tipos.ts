// Tipos compartidos entre la PWA (src/) y el Worker (worker/).
// Reflejan migrations/0001_inicial.sql y 0002_puntuaciones.sql. Si cambias uno, cambia el otro.

export type Id = string
export type Equipo = 'A' | 'B'
export type Formato = 5 | 7

export interface Grupo {
  id: Id
  nombre: string
  creadoEn: number
}

export interface Jugador {
  id: Id
  grupoId: Id
  nombre: string
  invitado: boolean
  creadoEn: number
}

export interface Partido {
  id: Id
  grupoId: Id
  formato: Formato
  duracionMin: number
  cambioArqueroMin: number
  empezadoEn: number
  terminadoEn: number | null
}

export interface PartidoJugador {
  partidoId: Id
  jugadorId: Id
  equipo: Equipo
}

export type TipoEvento = 'gol' | 'asistencia' | 'deshacer'

export interface Evento {
  id: Id
  partidoId: Id
  tipo: TipoEvento
  jugadorId: Id | null
  eventoRef: Id | null
  minutoMs: number
  creadoEn: number
}

/**
 * Puntuación de 1 a 5 estrellas que un jugador le da a otro del mismo partido (US-11).
 * Clave: (partidoId, deJugadorId, aJugadorId). Gana la de `actualizadoEn` mayor. Solo viaja
 * de subida: la API nunca devuelve quién puntuó a quién.
 */
export interface Puntuacion {
  partidoId: Id
  deJugadorId: Id
  aJugadorId: Id
  estrellas: number
  actualizadoEn: number
}

/** Agregado anónimo de las puntuaciones que recibió un jugador en todos los partidos del grupo. */
export interface EstrellasJugador {
  jugadorId: Id
  cantidad: number
  suma: number
}

/** Cuerpo de POST /api/grupos/:grupoId/sync. Todo es idempotente por id. */
export interface LoteSync {
  grupo?: Grupo
  jugadores: Jugador[]
  partidos: Partido[]
  partidoJugadores: PartidoJugador[]
  eventos: Evento[]
  /** Opcional: los lotes sin la clave siguen valiendo. */
  puntuaciones?: Puntuacion[]
}

/**
 * Respuesta de GET /api/grupos/:grupoId: el grupo completo tal como está en la nube, sin
 * puntuaciones individuales; en su lugar, `estrellas` con los agregados por jugador.
 */
export interface RespuestaGrupo extends Omit<LoteSync, 'grupo' | 'puntuaciones'> {
  grupo: Grupo
  estrellas: EstrellasJugador[]
}
