// US-04 (#4), US-05 (#5) y US-09 (#9): marcador y estadísticas del partido como funciones
// puras sobre la lista de eventos (shared/marcador.ts). Vive en tests/unit porque
// vitest.config.ts no incluye shared/**.
//
// Reglas (docs/arquitectura.md "Eventos del partido", spec US-04/05/09):
// - Un gol cuenta si ningún `deshacer` lo refiere.
// - Una asistencia cuenta si su gol cuenta; si un gol tiene más de una asistencia (dos
//   celulares), cuenta solo la primera por creadoEn.
// - Los `deshacer` nunca cuentan como gol ni asistencia; uno que refiere a algo que no es
//   un gol (o que no existe) se ignora.
// - El orden es por creadoEn, no por el orden en que llegan los eventos.
import { describe, expect, it } from 'vitest'
import {
  asistenciasPorJugador,
  calcularMarcador,
  eventosVigentes,
  golesPorJugador,
  ultimoGolVigente,
} from '../../shared/marcador'
import type { Equipo, Evento, Id, PartidoJugador } from '../../shared/tipos'

const PARTIDO = '11111111-1111-4111-8111-111111111111'
const JUAN = 'jugador-juan'
const PEDRO = 'jugador-pedro'
const TINCHO = 'jugador-tincho'
const NICO = 'jugador-nico'

const equipos: Record<Id, Equipo> = { [JUAN]: 'A', [TINCHO]: 'A', [PEDRO]: 'B', [NICO]: 'B' }
const partidoJugadores: PartidoJugador[] = Object.entries(equipos).map(([jugadorId, equipo]) => ({
  partidoId: PARTIDO,
  jugadorId,
  equipo,
}))

let reloj = 1_700_000_000_000
let n = 0

function base(tipo: Evento['tipo'], jugadorId: Id | null, eventoRef: Id | null, extra: Partial<Evento>): Evento {
  reloj += 1000
  n += 1
  return {
    id: `evento-${String(n).padStart(3, '0')}`,
    partidoId: PARTIDO,
    tipo,
    jugadorId,
    eventoRef,
    minutoMs: reloj - 1_700_000_000_000,
    creadoEn: reloj,
    ...extra,
  }
}
const gol = (jugadorId: Id, extra: Partial<Evento> = {}) => base('gol', jugadorId, null, extra)
const asistencia = (g: Evento, jugadorId: Id, extra: Partial<Evento> = {}) => base('asistencia', jugadorId, g.id, extra)
const deshacer = (g: Evento, extra: Partial<Evento> = {}) => base('deshacer', null, g.id, extra)

describe('calcularMarcador (US-04)', () => {
  it('partido sin goles: 0 – 0', () => {
    expect(calcularMarcador([], partidoJugadores)).toEqual({ A: 0, B: 0 })
  })

  it('Juan (Equipo A) mete un gol: con 2–1 a favor del A pasa a 3–1', () => {
    // Dado que el partido va 2–1 a favor del Equipo A
    const eventos = [gol(JUAN), gol(PEDRO), gol(TINCHO)]
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 2, B: 1 })
    // Cuando Juan mete un gol
    eventos.push(gol(JUAN))
    // Entonces el marcador pasa a 3–1
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 3, B: 1 })
  })

  it('dos goles seguidos: uno de cada equipo suma uno a cada lado', () => {
    // Dado 0–0, Cuando Juan (A) y después Pedro (B) hacen gol
    const eventos = [gol(JUAN), gol(PEDRO)]
    // Entonces 1–1
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 1, B: 1 })
  })

  it('las asistencias no suman al marcador', () => {
    const g = gol(JUAN)
    expect(calcularMarcador([g, asistencia(g, TINCHO)], partidoJugadores)).toEqual({ A: 1, B: 0 })
  })

  it('un gol de alguien que no está en el partido no suma a ningún equipo', () => {
    expect(calcularMarcador([gol('jugador-ajeno'), gol(PEDRO)], partidoJugadores)).toEqual({ A: 0, B: 1 })
  })

  it('cuenta solo los eventos del partido de los partidoJugadores (el equipo sale de partido_jugadores)', () => {
    // El mismo jugador puede haber jugado en el B otro día: manda el equipo de este partido.
    const otroDia: PartidoJugador[] = partidoJugadores.map((pj) =>
      pj.jugadorId === JUAN ? { ...pj, equipo: 'B' } : pj,
    )
    expect(calcularMarcador([gol(JUAN)], otroDia)).toEqual({ A: 0, B: 1 })
  })
})

describe('deshacer (US-05)', () => {
  it('se tocó a Pedro en vez de a Juan: deshacer resta el gol de Pedro y el marcador vuelve al anterior', () => {
    // Dado que el último gol se registró a nombre de Pedro por error
    const g1 = gol(JUAN)
    const errado = gol(PEDRO)
    const eventos = [g1, errado]
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 1, B: 1 })
    // Cuando deshago
    eventos.push(deshacer(errado))
    // Entonces se resta el gol de Pedro y el marcador vuelve al valor anterior
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 1, B: 0 })
    expect(golesPorJugador(eventos)).toEqual({ [JUAN]: 1 })
  })

  it('deshacer anula también la asistencia: el goleador pierde el gol y el asistidor la asistencia', () => {
    // Dado que el último gol fue de Juan con asistencia de Tincho (compañero)
    const g = gol(JUAN)
    const a = asistencia(g, TINCHO)
    const eventos = [g, a]
    expect(asistenciasPorJugador(eventos)).toEqual({ [TINCHO]: 1 })
    // Cuando deshago
    eventos.push(deshacer(g))
    // Entonces Juan pierde el gol y Tincho la asistencia
    expect(golesPorJugador(eventos)).toEqual({})
    expect(asistenciasPorJugador(eventos)).toEqual({})
    expect(eventosVigentes(eventos)).toEqual([])
  })

  it('deshacer dos veces: se anulan los dos últimos y el marcador vuelve al de antes de ambos', () => {
    // Dado que va 1–0 y después hay goles de Juan y de Pedro
    const previo = gol(TINCHO)
    const deJuan = gol(JUAN)
    const dePedro = gol(PEDRO)
    const eventos = [previo, deJuan, dePedro]
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 2, B: 1 })
    // Cuando deshago dos veces (cada deshacer anula el último gol vivo)
    eventos.push(deshacer(ultimoGolVigente(eventos)!))
    eventos.push(deshacer(ultimoGolVigente(eventos)!))
    // Entonces se anulan los dos y vuelve a 1–0
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 1, B: 0 })
    expect(ultimoGolVigente(eventos)).toEqual(previo)
  })

  it('deshacer varias veces seguidas hasta 0 – 0 deja sin gol vigente', () => {
    const eventos: Evento[] = [gol(JUAN), gol(PEDRO), gol(NICO)]
    for (let i = 0; i < 3; i++) eventos.push(deshacer(ultimoGolVigente(eventos)!))
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 0, B: 0 })
    expect(ultimoGolVigente(eventos)).toBeNull()
    expect(golesPorJugador(eventos)).toEqual({})
  })

  it('un deshacer repetido sobre el mismo gol no anula otro gol', () => {
    const g1 = gol(JUAN)
    const g2 = gol(JUAN)
    const eventos = [g1, g2, deshacer(g2), deshacer(g2)]
    expect(golesPorJugador(eventos)).toEqual({ [JUAN]: 1 })
  })

  it('un deshacer que refiere a algo que no es un gol se ignora', () => {
    const g = gol(JUAN)
    const a = asistencia(g, TINCHO)
    const eventos = [g, a, deshacer(a), base('deshacer', null, 'no-existe', {})]
    expect(golesPorJugador(eventos)).toEqual({ [JUAN]: 1 })
    expect(asistenciasPorJugador(eventos)).toEqual({ [TINCHO]: 1 })
  })

  it('después de deshacer, un gol nuevo vuelve a contar', () => {
    const g = gol(PEDRO)
    const eventos = [g, deshacer(g), gol(JUAN)]
    expect(calcularMarcador(eventos, partidoJugadores)).toEqual({ A: 1, B: 0 })
  })
})

describe('asistencias (US-09)', () => {
  it('Pedro asiste a Juan: el asistidor suma una asistencia y el goleador el gol', () => {
    // Dado un gol de Pedro (B), Cuando Nico (B) asiste
    const g = gol(PEDRO)
    const eventos = [g, asistencia(g, NICO)]
    // Entonces Nico suma una asistencia y Pedro el gol
    expect(asistenciasPorJugador(eventos)).toEqual({ [NICO]: 1 })
    expect(golesPorJugador(eventos)).toEqual({ [PEDRO]: 1 })
  })

  it('gol sin asistencia: no hay asistencias', () => {
    const eventos = [gol(JUAN)]
    expect(asistenciasPorJugador(eventos)).toEqual({})
    expect(golesPorJugador(eventos)).toEqual({ [JUAN]: 1 })
  })

  it('la asistencia de un gol deshecho no cuenta, aunque llegue después del deshacer', () => {
    const g = gol(JUAN)
    const d = deshacer(g)
    const a = asistencia(g, TINCHO)
    expect(asistenciasPorJugador([g, d, a])).toEqual({})
    expect(eventosVigentes([g, d, a])).toEqual([])
  })

  it('una asistencia de un gol que no existe no cuenta', () => {
    expect(asistenciasPorJugador([base('asistencia', TINCHO, 'no-existe', {})])).toEqual({})
  })

  it('si un gol tiene dos asistencias (dos celulares), cuenta solo la primera por creadoEn', () => {
    const g = gol(JUAN)
    const primera = asistencia(g, TINCHO)
    const segunda = asistencia(g, 'jugador-otro-a')
    expect(asistenciasPorJugador([g, segunda, primera])).toEqual({ [TINCHO]: 1 })
  })

  it('suma goles y asistencias por jugador en todo el partido', () => {
    const g1 = gol(JUAN)
    const g2 = gol(JUAN)
    const g3 = gol(TINCHO)
    const g4 = gol(PEDRO)
    const eventos = [g1, asistencia(g1, TINCHO), g2, g3, asistencia(g3, JUAN), g4, asistencia(g4, NICO)]
    expect(golesPorJugador(eventos)).toEqual({ [JUAN]: 2, [TINCHO]: 1, [PEDRO]: 1 })
    expect(asistenciasPorJugador(eventos)).toEqual({ [TINCHO]: 1, [JUAN]: 1, [NICO]: 1 })
  })
})

describe('eventosVigentes y ultimoGolVigente', () => {
  it('partido sin goles: no hay eventos vigentes ni último gol', () => {
    expect(eventosVigentes([])).toEqual([])
    expect(ultimoGolVigente([])).toBeNull()
  })

  it('devuelve goles y asistencias vivos ordenados por creadoEn, sin los deshacer', () => {
    const g1 = gol(JUAN)
    const a1 = asistencia(g1, TINCHO)
    const g2 = gol(PEDRO)
    const d2 = deshacer(g2)
    const g3 = gol(NICO)
    // Llegan desordenados (p. ej. mezclados con los de la nube)
    expect(eventosVigentes([g3, d2, a1, g2, g1])).toEqual([g1, a1, g3])
  })

  it('el último gol vigente se decide por creadoEn, no por el orden de la lista', () => {
    const viejo = gol(JUAN)
    const nuevo = gol(PEDRO)
    expect(ultimoGolVigente([nuevo, viejo])).toEqual(nuevo)
  })

  it('el último gol vigente salta los goles deshechos', () => {
    const g1 = gol(JUAN)
    const g2 = gol(PEDRO)
    expect(ultimoGolVigente([g1, g2, deshacer(g2)])).toEqual(g1)
  })

  it('no modifica la lista que recibe', () => {
    const g1 = gol(JUAN)
    const g2 = gol(PEDRO)
    const eventos = [g2, deshacer(g2), g1]
    const copia = structuredClone(eventos)
    eventosVigentes(eventos)
    calcularMarcador(eventos, partidoJugadores)
    ultimoGolVigente(eventos)
    expect(eventos).toEqual(copia)
  })
})
