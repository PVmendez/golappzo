// Tipos compartidos entre la PWA (src/) y el Worker (worker/).
// Reflejan migrations/0001_inicial.sql. Si cambias uno, cambia el otro.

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

/** Cuerpo de POST /api/grupos/:grupoId/sync. Todo es idempotente por id. */
export interface LoteSync {
  grupo?: Grupo
  jugadores: Jugador[]
  partidos: Partido[]
  partidoJugadores: PartidoJugador[]
  eventos: Evento[]
}

/** Respuesta de GET /api/grupos/:grupoId: el grupo completo tal como está en la nube. */
export interface RespuestaGrupo extends LoteSync {
  grupo: Grupo
}
