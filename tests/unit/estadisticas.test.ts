// US-08 (#8) Ver quién es el goleador del grupo: estadísticas del grupo como función pura
// (shared/estadisticas.ts). Vive en tests/unit porque vitest.config.ts no incluye shared/**.
//
// Interfaz que asumen estos tests:
//
//   import type { Evento, Id, Jugador, Partido, PartidoJugador } from './tipos'
//
//   export interface EstrellasRecibidas { cantidad: number; suma: number }
//
//   export interface FilaEstadisticas {
//     jugadorId: Id
//     nombre: string        // tal cual (sin "(inv.)": eso lo agrega la pantalla)
//     invitado: boolean
//     pj: number            // partidos terminados donde está en PartidoJugador
//     goles: number         // goles vigentes (no deshechos) en partidos terminados
//     asistencias: number   // asistencias vigentes (su gol no fue deshecho) en partidos terminados
//     promedio: number      // goles / pj, sin redondear
//     estrellas: number | null // suma / cantidad de estrellas recibidas, null si no tiene
//   }
//
//   export function calcularEstadisticas(
//     partidos: readonly Partido[],
//     partidoJugadores: readonly PartidoJugador[],
//     eventos: readonly Evento[],
//     jugadores: readonly Jugador[],
//     estrellas?: Readonly<Record<Id, EstrellasRecibidas>>, // por defecto {}
//   ): FilaEstadisticas[]
//
// Reglas (spec US-08 "Datos"):
// - Solo cuentan partidos con terminadoEn no nulo: los PartidoJugador y eventos de un partido
//   en curso (o de un partido que no está en `partidos`) se ignoran.
// - Una fila por jugador (por id, nunca por nombre) con al menos 1 partido terminado jugado.
// - G / A con las reglas de shared/marcador.ts (deshacer, una asistencia por gol).
// - Orden: goles desc → asistencias desc → promedio desc → nombre (alfabético en español,
//   sin distinguir mayúsculas ni acentos, como ordenarJugadores).
// - No modifica las listas que recibe.
import { describe, expect, it } from 'vitest'
import { calcularEstadisticas, type FilaEstadisticas } from '../../shared/estadisticas'
import type { Equipo, Evento, Id, Jugador, Partido, PartidoJugador } from '../../shared/tipos'

const GRUPO = 'GrupoGrupoGrupoGrupo12'
const DIA = 24 * 60 * 60_000
const HORA = 60 * 60_000
const BASE = new Date(2026, 10, 10, 20, 5).getTime()

let reloj = 0

function jugador(id: Id, nombre: string, invitado = false): Jugador {
  return { id, grupoId: GRUPO, nombre, invitado, creadoEn: 0 }
}

function partido(id: Id, fecha: number, terminado = true): Partido {
  return {
    id,
    grupoId: GRUPO,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: BASE + fecha * 7 * DIA,
    terminadoEn: terminado ? BASE + fecha * 7 * DIA + HORA : null,
  }
}

function armado(partidoId: Id, equipos: Record<Id, Equipo>): PartidoJugador[] {
  return Object.entries(equipos).map(([jugadorId, equipo]) => ({ partidoId, jugadorId, equipo }))
}

function evento(partidoId: Id, tipo: Evento['tipo'], jugadorId: Id | null, eventoRef: Id | null = null): Evento {
  reloj += 1000
  return { id: `ev-${reloj}`, partidoId, tipo, jugadorId, eventoRef, minutoMs: reloj, creadoEn: BASE + reloj }
}

/** Gol (con asistencia opcional): devuelve los eventos y el gol para poder deshacerlo. */
function gol(partidoId: Id, goleador: Id, asistidor?: Id): { eventos: Evento[]; gol: Evento } {
  const g = evento(partidoId, 'gol', goleador)
  const eventos = [g]
  if (asistidor) eventos.push(evento(partidoId, 'asistencia', asistidor, g.id))
  return { eventos, gol: g }
}

const fila = (filas: FilaEstadisticas[], jugadorId: Id) => filas.find((f) => f.jugadorId === jugadorId)
const orden = (filas: FilaEstadisticas[]) => filas.map((f) => f.jugadorId)

const juan = jugador('juan', 'Juan')
const pedro = jugador('pedro', 'Pedro')
const tincho = jugador('tincho', 'Tincho')
const nico = jugador('nico', 'Nico')
const lucho = jugador('lucho', 'Lucho')
const rulo = jugador('rulo', 'Rulo', true)
const fede = jugador('fede', 'Fede')
const jugadores = [juan, pedro, tincho, nico, lucho, rulo, fede]

/**
 * 4 fechas terminadas (las mismas que usa la pantalla en Estadisticas.test.tsx):
 * - P1 2–1: Juan (asist. Tincho), Pedro, Juan.
 * - P2 1–1: Pedro (asist. Juan), Rulo; un gol de Pedro deshecho.
 * - P3 0–0.
 * - P4 3–1: Juan, Juan (asist. Lucho), Tincho, Pedro (asist. Nico).
 */
function cuatroFechas() {
  reloj = 0
  const p1 = partido('p1', 0)
  const p2 = partido('p2', 1)
  const p3 = partido('p3', 2)
  const p4 = partido('p4', 3)
  const pjs = [
    ...armado('p1', { juan: 'A', tincho: 'A', pedro: 'B', nico: 'B' }),
    ...armado('p2', { juan: 'A', pedro: 'A', tincho: 'B', nico: 'B', rulo: 'B' }),
    ...armado('p3', { juan: 'A', nico: 'A', pedro: 'B', rulo: 'B' }),
    ...armado('p4', { juan: 'A', tincho: 'A', lucho: 'A', pedro: 'B', nico: 'B' }),
  ]
  const anulado = gol('p2', 'pedro')
  const eventos = [
    ...gol('p1', 'juan', 'tincho').eventos,
    ...gol('p1', 'pedro').eventos,
    ...gol('p1', 'juan').eventos,
    ...gol('p2', 'pedro', 'juan').eventos,
    ...gol('p2', 'rulo').eventos,
    ...anulado.eventos,
    evento('p2', 'deshacer', null, anulado.gol.id),
    ...gol('p4', 'juan').eventos,
    ...gol('p4', 'juan', 'lucho').eventos,
    ...gol('p4', 'tincho').eventos,
    ...gol('p4', 'pedro', 'nico').eventos,
  ]
  return { partidos: [p1, p2, p3, p4], pjs, eventos }
}

describe('calcularEstadisticas (US-08)', () => {
  it('tabla después de 4 fechas', () => {
    // Dado que el grupo tiene 4 partidos guardados
    const { partidos, pjs, eventos } = cuatroFechas()
    const estrellas = { juan: { cantidad: 2, suma: 9 }, pedro: { cantidad: 3, suma: 10 }, lucho: { cantidad: 1, suma: 4 } }

    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas(partidos, pjs, eventos, jugadores, estrellas)

    // Entonces cada jugador tiene PJ, G, A, promedio y estrellas, ordenados por goles
    expect(filas).toEqual([
      { jugadorId: 'juan', nombre: 'Juan', invitado: false, pj: 4, goles: 4, asistencias: 1, promedio: 1, estrellas: 4.5, victorias: 2, empates: 2, derrotas: 0, porcentajeVictorias: 50 },
      { jugadorId: 'pedro', nombre: 'Pedro', invitado: false, pj: 4, goles: 3, asistencias: 0, promedio: 0.75, estrellas: 10 / 3, victorias: 0, empates: 2, derrotas: 2, porcentajeVictorias: 0 },
      { jugadorId: 'tincho', nombre: 'Tincho', invitado: false, pj: 3, goles: 1, asistencias: 1, promedio: 1 / 3, estrellas: null, victorias: 2, empates: 1, derrotas: 0, porcentajeVictorias: (2 / 3) * 100 },
      { jugadorId: 'rulo', nombre: 'Rulo', invitado: true, pj: 2, goles: 1, asistencias: 0, promedio: 0.5, estrellas: null, victorias: 0, empates: 2, derrotas: 0, porcentajeVictorias: 0 },
      { jugadorId: 'lucho', nombre: 'Lucho', invitado: false, pj: 1, goles: 0, asistencias: 1, promedio: 0, estrellas: 4, victorias: 1, empates: 0, derrotas: 0, porcentajeVictorias: 100 },
      { jugadorId: 'nico', nombre: 'Nico', invitado: false, pj: 4, goles: 0, asistencias: 1, promedio: 0, estrellas: null, victorias: 0, empates: 2, derrotas: 2, porcentajeVictorias: 0 },
    ])
  })

  it('solo aparecen jugadores con al menos un partido terminado jugado', () => {
    // Dado que Fede está en el grupo pero nunca jugó un partido terminado
    const { partidos, pjs, eventos } = cuatroFechas()
    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas(partidos, pjs, eventos, jugadores)
    // Entonces Fede no tiene fila
    expect(fila(filas, 'fede')).toBeUndefined()
    expect(filas).toHaveLength(6)
  })

  it('sin partidos terminados no hay filas', () => {
    // Dado un grupo sin partidos
    // Cuando se calculan las estadísticas
    // Entonces la tabla queda vacía
    expect(calcularEstadisticas([], [], [], jugadores)).toEqual([])
  })

  it('goles deshechos no cuentan', () => {
    reloj = 0
    // Dado que a Pedro se le anuló un gol con "Deshacer" (con su asistencia de Juan)
    const p = partido('p1', 0)
    const pjs = armado('p1', { juan: 'A', pedro: 'A', nico: 'B' })
    const valido = gol('p1', 'pedro')
    const anulado = gol('p1', 'pedro', 'juan')
    const eventos = [...valido.eventos, ...anulado.eventos, evento('p1', 'deshacer', null, anulado.gol.id)]

    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas([p], pjs, eventos, jugadores)

    // Entonces ese gol no suma en su total ni la asistencia de ese gol
    expect(fila(filas, 'pedro')).toMatchObject({ pj: 1, goles: 1, promedio: 1 })
    expect(fila(filas, 'juan')).toMatchObject({ pj: 1, goles: 0, asistencias: 0 })
  })

  it('goles deshechos no cuentan: deshacer varias veces seguidas', () => {
    reloj = 0
    // Dado que Pedro hizo 3 goles y se deshicieron los dos últimos
    const p = partido('p1', 0)
    const pjs = armado('p1', { pedro: 'A', nico: 'B' })
    const g1 = gol('p1', 'pedro')
    const g2 = gol('p1', 'pedro')
    const g3 = gol('p1', 'pedro')
    const eventos = [
      ...g1.eventos,
      ...g2.eventos,
      ...g3.eventos,
      evento('p1', 'deshacer', null, g3.gol.id),
      evento('p1', 'deshacer', null, g2.gol.id),
    ]
    // Cuando se calculan las estadísticas
    // Entonces solo cuenta el primero
    expect(fila(calcularEstadisticas([p], pjs, eventos, jugadores), 'pedro')?.goles).toBe(1)
  })

  it('partido en curso no cuenta', () => {
    // Dado que hay un partido en curso donde Juan hizo 2 goles y Fede (que nunca terminó un
    // partido) hizo 3, con una asistencia de Pedro
    const { partidos, pjs, eventos } = cuatroFechas()
    const enCurso = partido('p5', 4, false)
    const pjsEnCurso = armado('p5', { juan: 'A', fede: 'A', pedro: 'B' })
    const eventosEnCurso = [
      ...gol('p5', 'juan').eventos,
      ...gol('p5', 'juan', 'fede').eventos,
      ...gol('p5', 'fede').eventos,
      ...gol('p5', 'fede').eventos,
      ...gol('p5', 'fede', 'pedro').eventos,
    ]

    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas(
      [...partidos, enCurso],
      [...pjs, ...pjsEnCurso],
      [...eventos, ...eventosEnCurso],
      jugadores,
    )

    // Entonces sus goles y presencias no aparecen en la tabla
    expect(fila(filas, 'fede')).toBeUndefined()
    expect(fila(filas, 'juan')).toMatchObject({ pj: 4, goles: 4, asistencias: 1 })
    expect(fila(filas, 'pedro')).toMatchObject({ pj: 4, goles: 3, asistencias: 0 })
  })

  it('partido en curso no cuenta: eventos y armados de partidos que no están en la lista se ignoran', () => {
    reloj = 0
    // Dado eventos y PartidoJugador de un partido que todavía no llegó a este celular
    const p = partido('p1', 0)
    const pjs = [...armado('p1', { juan: 'A', pedro: 'B' }), ...armado('fantasma', { juan: 'A', nico: 'B' })]
    const eventos = [...gol('p1', 'juan').eventos, ...gol('fantasma', 'juan', 'nico').eventos]
    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas([p], pjs, eventos, jugadores)
    // Entonces solo cuenta el partido terminado conocido
    expect(fila(filas, 'juan')).toMatchObject({ pj: 1, goles: 1 })
    expect(fila(filas, 'nico')).toBeUndefined()
  })

  it('jugador sin estrellas', () => {
    // Dado que nadie puntuó a Juan (ni hay agregado, ni uno con cantidad 0)
    const { partidos, pjs, eventos } = cuatroFechas()
    const conCero = calcularEstadisticas(partidos, pjs, eventos, jugadores, { juan: { cantidad: 0, suma: 0 } })
    const sinNada = calcularEstadisticas(partidos, pjs, eventos, jugadores)
    // Entonces su promedio de estrellas es null (la pantalla muestra "—")
    expect(fila(conCero, 'juan')?.estrellas).toBeNull()
    expect(fila(sinNada, 'juan')?.estrellas).toBeNull()
  })

  it('estrellas: promedio de todas las puntuaciones recibidas', () => {
    // Dado que Juan recibió 4, 5 y 3 estrellas en distintos partidos
    const { partidos, pjs, eventos } = cuatroFechas()
    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas(partidos, pjs, eventos, jugadores, { juan: { cantidad: 3, suma: 12 } })
    // Entonces su ★ es 4
    expect(fila(filas, 'juan')?.estrellas).toBe(4)
  })

  it('estrellas de alguien sin partidos terminados no crean una fila', () => {
    const { partidos, pjs, eventos } = cuatroFechas()
    const filas = calcularEstadisticas(partidos, pjs, eventos, jugadores, { fede: { cantidad: 1, suma: 5 } })
    expect(fila(filas, 'fede')).toBeUndefined()
  })

  it('nombres repetidos no se mezclan', () => {
    reloj = 0
    // Dado dos jugadores distintos llamados "Juan" y "Juan G." (y, por si llegan así de la
    // nube, dos con el mismo nombre exacto)
    const juanG = jugador('juan-g', 'Juan G.')
    const otroJuan = jugador('juan-2', 'Juan')
    const p = partido('p1', 0)
    const pjs = armado('p1', { juan: 'A', 'juan-g': 'A', 'juan-2': 'B', pedro: 'B' })
    const eventos = [
      ...gol('p1', 'juan').eventos,
      ...gol('p1', 'juan-g', 'juan').eventos,
      ...gol('p1', 'juan-g').eventos,
      ...gol('p1', 'juan-2', 'pedro').eventos,
      ...gol('p1', 'juan-2').eventos,
      ...gol('p1', 'juan-2').eventos,
    ]

    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas([p], pjs, eventos, [juan, juanG, otroJuan, pedro], {
      juan: { cantidad: 1, suma: 2 },
      'juan-g': { cantidad: 1, suma: 5 },
    })

    // Entonces cada uno tiene su propia fila
    expect(filas).toHaveLength(4)
    expect(fila(filas, 'juan')).toMatchObject({ nombre: 'Juan', goles: 1, asistencias: 1, estrellas: 2 })
    expect(fila(filas, 'juan-g')).toMatchObject({ nombre: 'Juan G.', goles: 2, asistencias: 0, estrellas: 5 })
    expect(fila(filas, 'juan-2')).toMatchObject({ nombre: 'Juan', goles: 3, asistencias: 0, estrellas: null })
    expect(orden(filas)).toEqual(['juan-2', 'juan-g', 'juan', 'pedro'])
  })

  it('partido sin goles cuenta como partido jugado para todos', () => {
    reloj = 0
    // Dado un único partido terminado 0–0
    const p = partido('p1', 0)
    const pjs = armado('p1', { juan: 'A', tincho: 'A', pedro: 'B', nico: 'B' })
    // Cuando se calculan las estadísticas
    const filas = calcularEstadisticas([p], pjs, [], jugadores)
    // Entonces los 4 tienen PJ 1, sin goles ni asistencias, promedio 0, ordenados por nombre
    expect(orden(filas)).toEqual(['juan', 'nico', 'pedro', 'tincho'])
    for (const f of filas) expect(f).toMatchObject({ pj: 1, goles: 0, asistencias: 0, promedio: 0, estrellas: null })
  })

  it('gol sin asistencia suma solo al goleador', () => {
    reloj = 0
    const p = partido('p1', 0)
    const pjs = armado('p1', { juan: 'A', tincho: 'A', pedro: 'B' })
    const filas = calcularEstadisticas([p], pjs, gol('p1', 'juan').eventos, jugadores)
    expect(fila(filas, 'juan')).toMatchObject({ goles: 1, asistencias: 0 })
    expect(fila(filas, 'tincho')).toMatchObject({ goles: 0, asistencias: 0 })
  })

  it('un gol con dos asistencias (dos celulares) cuenta solo la primera', () => {
    reloj = 0
    const p = partido('p1', 0)
    const pjs = armado('p1', { juan: 'A', tincho: 'A', lucho: 'A', pedro: 'B' })
    const g = evento('p1', 'gol', 'juan')
    const eventos = [g, evento('p1', 'asistencia', 'tincho', g.id), evento('p1', 'asistencia', 'lucho', g.id)]
    const filas = calcularEstadisticas([p], pjs, eventos, jugadores)
    expect(fila(filas, 'tincho')?.asistencias).toBe(1)
    expect(fila(filas, 'lucho')?.asistencias).toBe(0)
  })

  describe('orden', () => {
    // Un partido terminado por caso; cada jugador juega `pj` partidos y hace `g` goles y `a`
    // asistencias en el primero. Para que el promedio difiera hay que variar PJ.
    function escenario(datos: Record<Id, { nombre: string; pj: number; g: number; a: number }>) {
      reloj = 0
      const maxPj = Math.max(...Object.values(datos).map((d) => d.pj))
      const partidos = Array.from({ length: maxPj }, (_, i) => partido(`p${i}`, i))
      const pjs: PartidoJugador[] = []
      const eventos: Evento[] = []
      const js: Jugador[] = []
      // Un compañero que solo asiste/recibe, para poder colgar asistencias de sus goles.
      const comodin = jugador('comodin', 'Zzz comodín')
      js.push(comodin)
      for (let i = 0; i < maxPj; i++) pjs.push({ partidoId: `p${i}`, jugadorId: 'comodin', equipo: 'B' })
      for (const [id, d] of Object.entries(datos)) {
        js.push(jugador(id, d.nombre))
        for (let i = 0; i < d.pj; i++) pjs.push({ partidoId: `p${i}`, jugadorId: id, equipo: 'A' })
        for (let k = 0; k < d.g; k++) eventos.push(evento('p0', 'gol', id))
        for (let k = 0; k < d.a; k++) {
          const g = evento('p0', 'gol', 'comodin')
          eventos.push(g, evento('p0', 'asistencia', id, g.id))
        }
      }
      const filas = calcularEstadisticas(partidos, pjs, eventos, js).filter((f) => f.jugadorId !== 'comodin')
      return orden(filas)
    }

    it('por goles, de más a menos', () => {
      expect(
        escenario({
          a: { nombre: 'Ana', pj: 1, g: 1, a: 5 },
          b: { nombre: 'Beto', pj: 1, g: 3, a: 0 },
          c: { nombre: 'Caro', pj: 1, g: 2, a: 0 },
        }),
      ).toEqual(['b', 'c', 'a'])
    })

    it('empate en goles: más asistencias primero', () => {
      expect(
        escenario({
          a: { nombre: 'Ana', pj: 1, g: 2, a: 0 },
          b: { nombre: 'Beto', pj: 3, g: 2, a: 2 },
          c: { nombre: 'Caro', pj: 1, g: 2, a: 1 },
        }),
      ).toEqual(['b', 'c', 'a'])
    })

    it('empate en goles y asistencias: mejor promedio primero', () => {
      expect(
        escenario({
          a: { nombre: 'Ana', pj: 4, g: 2, a: 1 },
          b: { nombre: 'Beto', pj: 1, g: 2, a: 1 },
          c: { nombre: 'Caro', pj: 2, g: 2, a: 1 },
        }),
      ).toEqual(['b', 'c', 'a'])
    })

    it('empate en todo: por nombre, sin distinguir mayúsculas ni acentos', () => {
      expect(
        escenario({
          c: { nombre: 'Carlos', pj: 2, g: 1, a: 1 },
          b: { nombre: 'beto', pj: 2, g: 1, a: 1 },
          a: { nombre: 'Álvaro', pj: 2, g: 1, a: 1 },
        }),
      ).toEqual(['a', 'b', 'c'])
    })
  })

  it('el resultado no depende del orden de las listas de entrada', () => {
    const { partidos, pjs, eventos } = cuatroFechas()
    const normal = calcularEstadisticas(partidos, pjs, eventos, jugadores)
    const invertido = calcularEstadisticas([...partidos].reverse(), [...pjs].reverse(), [...eventos].reverse(), [...jugadores].reverse())
    expect(invertido).toEqual(normal)
  })

  it('no modifica las listas que recibe', () => {
    const { partidos, pjs, eventos } = cuatroFechas()
    const copias = structuredClone({ partidos, pjs, eventos, jugadores })
    const estrellas = { juan: { cantidad: 2, suma: 9 } }
    calcularEstadisticas(partidos, pjs, eventos, jugadores, estrellas)
    expect({ partidos, pjs, eventos, jugadores }).toEqual(copias)
    expect(estrellas).toEqual({ juan: { cantidad: 2, suma: 9 } })
  })
})

describe('calcularEstadisticas: ganados, empatados y perdidos', () => {
  it('cuenta el resultado desde el equipo del jugador en cada partido', () => {
    const { partidos, pjs, eventos } = cuatroFechas()
    const filas = calcularEstadisticas(partidos, pjs, eventos, jugadores)
    // P1 2–1 y P4 3–1 los gana A; P2 1–1 (con un gol deshecho) y P3 0–0 son empates
    expect(fila(filas, 'juan')).toMatchObject({ victorias: 2, empates: 2, derrotas: 0, porcentajeVictorias: 50 })
    expect(fila(filas, 'pedro')).toMatchObject({ victorias: 0, empates: 2, derrotas: 2, porcentajeVictorias: 0 })
    expect(fila(filas, 'lucho')).toMatchObject({ victorias: 1, empates: 0, derrotas: 0, porcentajeVictorias: 100 })
    for (const f of filas) expect(f.victorias + f.empates + f.derrotas).toBe(f.pj)
  })

  it('el partido en curso no cuenta y un gol de alguien fuera del partido no cambia el resultado', () => {
    reloj = 0
    const terminado = partido('t', 0)
    const enCurso = partido('c', 1, false)
    const pjs = [...armado('t', { juan: 'A', pedro: 'B' }), ...armado('c', { juan: 'A', pedro: 'B' })]
    const eventos = [...gol('t', 'pedro').eventos, ...gol('t', 'fede').eventos, ...gol('c', 'juan').eventos]
    const filas = calcularEstadisticas([terminado, enCurso], pjs, eventos, jugadores)
    expect(fila(filas, 'pedro')).toMatchObject({ pj: 1, victorias: 1, empates: 0, derrotas: 0 })
    expect(fila(filas, 'juan')).toMatchObject({ pj: 1, victorias: 0, empates: 0, derrotas: 1 })
  })

  it('un armado repetido cuenta una sola vez', () => {
    reloj = 0
    const p = partido('p', 0)
    const pjs = [...armado('p', { juan: 'A', pedro: 'B' }), ...armado('p', { juan: 'A' })]
    const filas = calcularEstadisticas([p], pjs, gol('p', 'juan').eventos, jugadores)
    expect(fila(filas, 'juan')).toMatchObject({ pj: 1, victorias: 1, empates: 0, derrotas: 0, porcentajeVictorias: 100 })
  })
})
