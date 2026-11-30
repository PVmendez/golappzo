// US-07 (#7) Cerrar y guardar el partido: el Worker recibe el `terminadoEn` del partido por
// sync contra un D1 en memoria. `terminado_en` solo pasa de NULL a un valor (spec US-07 Datos,
// arquitectura "DO UPDATE para terminado_en"); nunca vuelve a NULL ni se pisa con otro valor.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Evento, Grupo, Jugador, LoteSync, Partido, PartidoJugador, RespuestaGrupo } from '../shared/tipos'
import { crearNube, partidosEnLaNube, subirLote, type Nube } from '../tests/unit/nube'

const GRUPO_ID = 'CierreCierreCierre1234'
const PARTIDO_ID = '22222222-2222-4222-8222-222222222222'
const EMPEZO = new Date('2026-12-01T20:05:00-03:00').getTime()
const TERMINO = EMPEZO + 60 * 60_000

const grupo: Grupo = { id: GRUPO_ID, nombre: 'Fútbol de los martes', creadoEn: EMPEZO - 86_400_000 }
const nombres = ['Juan', 'Tincho', 'Pedro', 'Nico']
const jugadores: Jugador[] = nombres.map((nombre, i) => ({
  id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  grupoId: GRUPO_ID,
  nombre,
  invitado: false,
  creadoEn: grupo.creadoEn + i,
}))
const id = (nombre: string) => jugadores[nombres.indexOf(nombre)].id

const partido = (extra: Partial<Partido> = {}): Partido => ({
  id: PARTIDO_ID,
  grupoId: GRUPO_ID,
  formato: 5,
  duracionMin: 60,
  cambioArqueroMin: 6,
  empezadoEn: EMPEZO,
  terminadoEn: null,
  ...extra,
})

const equipos: PartidoJugador[] = [
  { partidoId: PARTIDO_ID, jugadorId: id('Juan'), equipo: 'A' },
  { partidoId: PARTIDO_ID, jugadorId: id('Tincho'), equipo: 'A' },
  { partidoId: PARTIDO_ID, jugadorId: id('Pedro'), equipo: 'B' },
  { partidoId: PARTIDO_ID, jugadorId: id('Nico'), equipo: 'B' },
]

const gol = (n: number, jugador: string): Evento => ({
  id: `33333333-3333-4333-8333-${String(n).padStart(12, '0')}`,
  partidoId: PARTIDO_ID,
  tipo: 'gol',
  jugadorId: id(jugador),
  eventoRef: null,
  minutoMs: n * 60_000,
  creadoEn: EMPEZO + n * 60_000,
})

const lote = (parcial: Partial<LoteSync>): LoteSync => ({
  jugadores: [],
  partidos: [],
  partidoJugadores: [],
  eventos: [],
  ...parcial,
})

let nube: Nube

async function leerGrupo(): Promise<RespuestaGrupo> {
  const res = await nube.fetch(`https://x/api/grupos/${GRUPO_ID}`)
  expect(res.status).toBe(200)
  return (await res.json()) as RespuestaGrupo
}

beforeEach(async () => {
  nube = crearNube()
  // Dado un partido en curso ya subido a la nube, con sus equipos
  const res = await subirLote(nube, GRUPO_ID, lote({ grupo, jugadores, partidos: [partido()], partidoJugadores: equipos }))
  expect(res.status).toBe(200)
})

describe('API: cerrar el partido (US-07)', () => {
  it('fin del partido con un corte de señal: cuando llega el partido terminado, la nube guarda terminado_en y cualquiera lo ve en el historial', async () => {
    // Dado que el partido terminó 2–1 y los goles y el cierre se suben juntos al volver la señal
    const goles = [gol(1, 'Juan'), gol(2, 'Pedro'), gol(3, 'Tincho')]

    // Cuando llega el lote con el partido terminado
    const res = await subirLote(nube, GRUPO_ID, lote({ grupo, partidos: [partido({ terminadoEn: TERMINO })], eventos: goles }))

    // Entonces la nube guarda la fecha de fin
    expect(res.status).toBe(200)
    expect(partidosEnLaNube(nube, GRUPO_ID)).toEqual([expect.objectContaining({ id: PARTIDO_ID, terminado_en: TERMINO })])
    // Y otro celular del grupo lo ve terminado, con equipos y goles
    const datos = await leerGrupo()
    expect(datos.partidos).toEqual([partido({ terminadoEn: TERMINO })])
    expect(datos.partidoJugadores).toHaveLength(4)
    expect(datos.eventos.map((e) => e.jugadorId)).toEqual([id('Juan'), id('Pedro'), id('Tincho')])
  })

  it('partido sin goles: un partido 0–0 se cierra igual', async () => {
    // Dado que el partido va 0–0
    // Cuando lo termino
    const res = await subirLote(nube, GRUPO_ID, lote({ partidos: [partido({ terminadoEn: TERMINO })] }))
    // Entonces queda terminado en la nube, sin eventos
    expect(res.status).toBe(200)
    const datos = await leerGrupo()
    expect(datos.partidos[0].terminadoEn).toBe(TERMINO)
    expect(datos.eventos).toEqual([])
  })

  it('un partido terminado no vuelve a quedar en curso si llega una versión vieja con terminadoEn nulo', async () => {
    // Dado que el partido ya está terminado en la nube
    await subirLote(nube, GRUPO_ID, lote({ partidos: [partido({ terminadoEn: TERMINO })] }))
    // Cuando un celular atrasado manda el partido sin terminar
    const res = await subirLote(nube, GRUPO_ID, lote({ partidos: [partido()] }))
    // Entonces sigue terminado
    expect(res.status).toBe(200)
    expect(partidosEnLaNube(nube, GRUPO_ID)[0].terminado_en).toBe(TERMINO)
  })

  it('el primer cierre gana: un segundo terminadoEn distinto no pisa la fecha de fin', async () => {
    // Dado que el partido ya está terminado en la nube
    await subirLote(nube, GRUPO_ID, lote({ partidos: [partido({ terminadoEn: TERMINO })] }))
    // Cuando llega otro cierre (otro celular que tomó el marcador) con otra hora
    const res = await subirLote(nube, GRUPO_ID, lote({ partidos: [partido({ terminadoEn: TERMINO + 5 * 60_000 })] }))
    // Entonces la fecha de fin no cambia
    expect(res.status).toBe(200)
    expect(partidosEnLaNube(nube, GRUPO_ID)[0].terminado_en).toBe(TERMINO)
  })

  it('mandar el mismo cierre dos veces no duplica nada (idempotente)', async () => {
    const cierre = lote({ grupo, partidos: [partido({ terminadoEn: TERMINO })], eventos: [gol(1, 'Juan')] })
    expect((await subirLote(nube, GRUPO_ID, cierre)).status).toBe(200)
    expect((await subirLote(nube, GRUPO_ID, cierre)).status).toBe(200)
    const datos = await leerGrupo()
    expect(datos.partidos).toHaveLength(1)
    expect(datos.eventos).toHaveLength(1)
  })
})
