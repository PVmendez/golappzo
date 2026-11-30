import type { Jugador } from '../../shared/tipos'

/** Separa habituales de invitados conservando el orden recibido (la capa de datos ya los ordena). */
export function separarJugadores(jugadores: readonly Jugador[]): { habituales: Jugador[]; invitados: Jugador[] } {
  return {
    habituales: jugadores.filter((j) => !j.invitado),
    invitados: jugadores.filter((j) => j.invitado),
  }
}

export function textoContadorJugadores(cantidad: number): string {
  return cantidad === 1 ? '1 jugador' : `${cantidad} jugadores`
}

export function avisoNombreRepetido(nombreExistente: string): string {
  return `Ya hay un jugador llamado ${nombreExistente}. Agregalo con otro apodo.`
}
