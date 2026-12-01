// Tipos compartidos entre la PWA (src/) y el Worker (worker/).
// Reflejan migrations/ (0001 a 0005). Si cambias uno, cambia el otro.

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
 * En el celular la clave es (partidoId, deJugadorId, aJugadorId); `id` (US-12) es aleatorio,
 * se genera una vez por esa clave y se reutiliza al cambiar las estrellas. Gana la de
 * `actualizadoEn` mayor. Solo viaja de subida: la nube usa `deJugadorId` para validar y no lo
 * guarda (tabla `puntuaciones_anonimas`); la API nunca devuelve quién puntuó a quién.
 */
export interface Puntuacion {
  id: Id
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
  /** US-12. Opcionales para tolerar un Worker anterior (el actual siempre los manda). */
  publico?: boolean
  /**
   * Id público (22 base62, distinto del id secreto). US-13: todos los grupos lo tienen; null
   * solo con un Worker anterior a US-13 en un grupo que nunca fue público.
   */
  idPublico?: string | null
  /**
   * US-13: código de 6 caracteres para entrar a un privado desde la lista. Quien tiene el link
   * lo ve. Opcional para tolerar un Worker anterior (el actual siempre lo manda).
   */
  codigo?: string
  /** Jugadores del grupo vinculados a alguna cuenta, sin decir a cuál. */
  vinculados?: Id[]
}

// ---- US-12 (#19): cuentas de Google y grupos públicos ----

/** Cuenta de Google: `id` es el `sub`. Nunca el email. */
export interface Usuario {
  id: Id
  nombre: string
  foto: string | null
  /**
   * US-14: nombre de jugador de la cuenta (cómo te dicen en la cancha), el mismo en todos los
   * grupos. null hasta que la persona lo confirma con PUT /api/yo/nombre.
   */
  nombreJugador: string | null
}

/** GET /api/sesion. `googleClientId` null = login apagado (no mostrar el botón). */
export interface RespuestaSesion {
  usuario: Usuario | null
  googleClientId: string | null
}

/** Un grupo donde la cuenta vinculó su jugador, con sus números (como US-08). */
export interface GrupoDeUsuario {
  grupoId: Id
  nombre: string
  publico: boolean
  jugadorId: Id
  jugadorNombre: string
  pj: number
  goles: number
  asistencias: number
  estrellas: { cantidad: number; suma: number }
  /** Partidos ganados, empatados y perdidos. Opcionales para tolerar un Worker o un caché anterior. */
  victorias?: number
  empates?: number
  derrotas?: number
}

/** GET /api/yo. */
export interface RespuestaYo {
  usuario: Usuario
  grupos: GrupoDeUsuario[]
}

/** PUT /api/grupos/:grupoId/visibilidad. */
export interface RespuestaVisibilidad {
  publico: boolean
  /** US-13: siempre presente con el Worker actual; null solo con uno anterior. */
  idPublico: string | null
}

// ---- US-13 (#21): lista de todos los grupos y código para los privados ----

/** Elemento de GET /api/grupos-lista. Sin el id secreto ni el código. */
export interface GrupoLista {
  idPublico: string
  nombre: string
  /** true: se entra directo; false: se entra con el código (o con el link). */
  publico: boolean
  /** Jugadores del grupo (incluye invitados). */
  jugadores: number
  /** Partidos terminados. */
  partidos: number
  /** terminadoEn del último partido terminado; null si no hay. */
  ultimoPartidoEn: number | null
}

/** Cuerpo de POST /api/grupos-lista/:idPublico/entrar. */
export interface PedidoEntrar {
  codigo?: string
}

/** 200 de POST /api/grupos-lista/:idPublico/entrar. */
export interface RespuestaEntrar {
  grupoId: Id
}

/** 429 de POST /api/grupos-lista/:idPublico/entrar. */
export interface RespuestaDemasiadosIntentos {
  error: 'demasiados_intentos'
  /** epoch ms desde el que se puede volver a probar. */
  reintentarEn: number
}

/** 200 de POST /api/grupos/:grupoId/codigo. */
export interface RespuestaCodigo {
  codigo: string
}


// ---- US-14 (#25): tu jugador es uno solo para todos los grupos ----

/** Cuerpo y 200 de PUT /api/yo/nombre (recortado, 1 a 24 caracteres). */
export interface PedidoNombreJugador {
  nombreJugador: string
}
export type RespuestaNombreJugador = PedidoNombreJugador

/** Cuerpo de POST /api/grupos/:grupoId/yo: `{}` o `{ autoVincular: false }`. */
export interface PedidoYoEnGrupo {
  /** false: no vincular solo aunque haya un único candidato (se tocó "Desvincular" en este celular). */
  autoVincular?: boolean
}

/** Habitual sin vínculo cuyo nombre coincide con el nombre de jugador de la cuenta. */
export interface CandidatoYo {
  jugadorId: Id
  nombre: string
}

/**
 * 200 de POST /api/grupos/:grupoId/yo.
 * - vinculado: ya tenía vínculo en el grupo. auto: se vinculó recién con el único candidato.
 * - elegir: varios candidatos (o uno con autoVincular false); no se vinculó.
 * - nuevo: ningún candidato; no se vinculó ni se creó nada.
 */
export type ResultadoYo =
  | { estado: 'vinculado' | 'auto'; jugadorId: Id }
  | { estado: 'elegir'; candidatos: CandidatoYo[] }
  | { estado: 'nuevo' }

/** 200 de POST /api/grupos/:grupoId/yo/sumarme. */
export interface RespuestaSumarme {
  jugadorId: Id
}
