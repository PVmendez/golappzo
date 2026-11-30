// US-11 (#12) Puntuar a los compañeros (1 a 5 estrellas): el Worker recibe puntuaciones por
// sync contra un D1 en memoria (migración 0002_puntuaciones.sql).
//
// Interfaz que asumen estos tests:
// - shared/tipos.ts:
//     interface Puntuacion { partidoId: Id; deJugadorId: Id; aJugadorId: Id; estrellas: number; actualizadoEn: number }
//     LoteSync suma `puntuaciones?: Puntuacion[]` (opcional: los lotes sin la clave siguen valiendo).
//     interface EstrellasJugador { jugadorId: Id; cantidad: number; suma: number }
//     RespuestaGrupo suma `estrellas: EstrellasJugador[]` (agregados por jugador que recibió).
// - D1: tabla `puntuaciones` (partido_id, de_jugador_id, a_jugador_id, estrellas, actualizado_en),
//   PK (partido_id, de_jugador_id, a_jugador_id). Upsert: gana el actualizado_en mayor.
// - Una puntuación inválida (estrellas no entero de 1 a 5, de = a, de/a sin partido_jugadores en ese
//   partido, partido en curso o de otro grupo, actualizado_en > terminado_en + 24 h) se descarta
//   SIN cortar el resto del lote: el POST responde 200 y todo lo demás se escribe.
// - GET /api/grupos/:id nunca devuelve quién puntuó a quién: no hay `puntuaciones` ni ningún
//   `deJugadorId` en la respuesta, solo `estrellas`.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Evento, Grupo, Jugador, LoteSync, Partido, PartidoJugador, Puntuacion } from '../shared/tipos'
import { crearNube, eventosEnLaNube, puntuacionesEnLaNube, subirLote, type Nube } from '../tests/unit/nube'

const GRUPO_ID = 'EstrellasEstrellas1234'
const OTRO_GRUPO_ID = 'OtroGrupoOtroGrupo1234'
const PARTIDO_ID = '44444444-4444-4444-8444-444444444444'
const EN_CURSO_ID = '55555555-5555-4555-8555-555555555555'
const OTRO_PARTIDO_ID = '66666666-6666-4666-8666-666666666666'
const EMPEZO = new Date('2026-12-01T20:05:00-03:00').getTime()
const TERMINO = EMPEZO + 60 * 60_000
const HORA = 60 * 60_000

const grupo: Grupo = { id: GRUPO_ID, nombre: 'Fútbol de los martes', creadoEn: EMPEZO - 86_400_000 }
// Juan y Tincho en el A, Pedro y Nico en el B. Fede es del grupo pero no jugó.
const nombres = ['Juan', 'Tincho', 'Pedro', 'Nico', 'Fede']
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
  terminadoEn: TERMINO,
  ...extra,
})

const equipos = (partidoId = PARTIDO_ID): PartidoJugador[] => [
  { partidoId, jugadorId: id('Juan'), equipo: 'A' },
  { partidoId, jugadorId: id('Tincho'), equipo: 'A' },
  { partidoId, jugadorId: id('Pedro'), equipo: 'B' },
  { partidoId, jugadorId: id('Nico'), equipo: 'B' },
]

const puntuacion = (de: string, a: string, estrellas: number, extra: Partial<Puntuacion> = {}): Puntuacion => ({
  partidoId: PARTIDO_ID,
  deJugadorId: id(de),
  aJugadorId: id(a),
  estrellas,
  actualizadoEn: TERMINO + HORA,
  ...extra,
})

const lote = (parcial: Partial<LoteSync>): LoteSync => ({
  jugadores: [],
  partidos: [],
  partidoJugadores: [],
  eventos: [],
  ...parcial,
})

let nube: Nube

async function leerGrupo(grupoId = GRUPO_ID) {
  const res = await nube.fetch(`https://x/api/grupos/${grupoId}`)
  expect(res.status).toBe(200)
  return { texto: await res.clone().text(), datos: (await res.json()) as Record<string, unknown> }
}

const filas = () => puntuacionesEnLaNube(nube, PARTIDO_ID).map((f) => [f.de_jugador_id, f.a_jugador_id, f.estrellas])

beforeEach(async () => {
  nube = crearNube()
  // Dado un partido terminado a las 21:05 con Juan, Tincho, Pedro y Nico, y otro en curso
  const res = await subirLote(
    nube,
    GRUPO_ID,
    lote({
      grupo,
      jugadores,
      partidos: [partido(), partido({ id: EN_CURSO_ID, empezadoEn: TERMINO + HORA, terminadoEn: null })],
      partidoJugadores: [...equipos(), ...equipos(EN_CURSO_ID)],
    }),
  )
  expect(res.status).toBe(200)
})

describe('migración 0002_puntuaciones', () => {
  it('crea la tabla puntuaciones con una sola fila por (partido, de, a)', () => {
    const columnas = nube.d1.sqlite
      .prepare("SELECT name FROM pragma_table_info('puntuaciones') ORDER BY name")
      .all()
      .map((f) => (f as { name: string }).name)
    expect(columnas).toEqual(expect.arrayContaining(['partido_id', 'de_jugador_id', 'a_jugador_id', 'estrellas', 'actualizado_en']))
    const insertar = nube.d1.sqlite.prepare(
      'INSERT INTO puntuaciones (partido_id, de_jugador_id, a_jugador_id, estrellas, actualizado_en) VALUES (?, ?, ?, ?, ?)',
    )
    insertar.run(PARTIDO_ID, id('Juan'), id('Pedro'), 4, TERMINO + HORA)
    expect(() => insertar.run(PARTIDO_ID, id('Juan'), id('Pedro'), 3, TERMINO + 2 * HORA)).toThrow()
  })
})

describe('API: POST /sync con puntuaciones (US-11)', () => {
  it('Juan puntúa desde su celular: la nube guarda 4 estrellas de Juan a Pedro', async () => {
    // Dado que el partido terminó hace 1 hora
    // Cuando llega la puntuación de Juan a Pedro
    const res = await subirLote(nube, GRUPO_ID, lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 4)] }))
    // Entonces queda guardada
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, PARTIDO_ID)).toEqual([
      { de_jugador_id: id('Juan'), a_jugador_id: id('Pedro'), estrellas: 4, actualizado_en: TERMINO + HORA },
    ])
  })

  it('cambiar una puntuación: queda una sola de Juan a Pedro y gana la más reciente', async () => {
    // Dado que le puse 4 estrellas a Pedro
    await subirLote(nube, GRUPO_ID, lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 4)] }))
    // Cuando la cambio a 3 más tarde
    const res = await subirLote(
      nube,
      GRUPO_ID,
      lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 3, { actualizadoEn: TERMINO + 2 * HORA })] }),
    )
    // Entonces queda en 3 y hay una sola puntuación de Juan a Pedro
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, PARTIDO_ID)).toEqual([
      { de_jugador_id: id('Juan'), a_jugador_id: id('Pedro'), estrellas: 3, actualizado_en: TERMINO + 2 * HORA },
    ])
  })

  it('una versión más vieja que llega tarde no pisa a la más reciente', async () => {
    await subirLote(nube, GRUPO_ID, lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 3, { actualizadoEn: TERMINO + 2 * HORA })] }))
    const res = await subirLote(nube, GRUPO_ID, lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 5)] }))
    expect(res.status).toBe(200)
    expect(filas()).toEqual([[id('Juan'), id('Pedro'), 3]])
  })

  it('mandar el mismo lote dos veces no duplica (idempotente)', async () => {
    const tres = lote({
      puntuaciones: [puntuacion('Juan', 'Pedro', 4), puntuacion('Juan', 'Nico', 2), puntuacion('Juan', 'Tincho', 5)],
    })
    expect((await subirLote(nube, GRUPO_ID, tres)).status).toBe(200)
    expect((await subirLote(nube, GRUPO_ID, tres)).status).toBe(200)
    expect(puntuacionesEnLaNube(nube, PARTIDO_ID)).toHaveLength(3)
  })

  it('puntuar sin señal: el cierre del partido y las puntuaciones pueden llegar en el mismo lote', async () => {
    // Dado un partido que en la nube sigue en curso (se terminó y se puntuó sin señal)
    const SIN_SENAL_ID = '77777777-7777-4777-8777-777777777777'
    await subirLote(
      nube,
      GRUPO_ID,
      lote({ partidos: [partido({ id: SIN_SENAL_ID, terminadoEn: null })], partidoJugadores: equipos(SIN_SENAL_ID) }),
    )
    // Cuando vuelve la señal y llegan juntos el partido terminado y 3 puntuaciones
    const res = await subirLote(
      nube,
      GRUPO_ID,
      lote({
        partidos: [partido({ id: SIN_SENAL_ID })],
        puntuaciones: ['Pedro', 'Nico', 'Tincho'].map((a, i) => puntuacion('Juan', a, i + 3, { partidoId: SIN_SENAL_ID })),
      }),
    )
    // Entonces se suben las 3
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, SIN_SENAL_ID).map((f) => f.estrellas).sort()).toEqual([3, 4, 5])
  })

  it('no me puedo puntuar: una puntuación de Juan a Juan se descarta', async () => {
    const res = await subirLote(nube, GRUPO_ID, lote({ puntuaciones: [puntuacion('Juan', 'Juan', 5)] }))
    expect(res.status).toBe(200)
    expect(filas()).toEqual([])
  })

  it.each([
    ['0 estrellas', 0],
    ['6 estrellas', 6],
    ['2,5 estrellas', 2.5],
    ['-1 estrellas', -1],
  ])('descarta %s sin cortar el resto del lote', async (_, estrellas) => {
    // Cuando llega una puntuación fuera de 1 a 5 junto con otra válida y un gol
    const golDelOtro: Evento = {
      id: '88888888-8888-4888-8888-888888888888',
      partidoId: EN_CURSO_ID,
      tipo: 'gol',
      jugadorId: id('Juan'),
      eventoRef: null,
      minutoMs: 60_000,
      creadoEn: TERMINO + HORA + 60_000,
    }
    const res = await subirLote(
      nube,
      GRUPO_ID,
      lote({ eventos: [golDelOtro], puntuaciones: [puntuacion('Juan', 'Pedro', estrellas), puntuacion('Nico', 'Tincho', 4)] }),
    )
    // Entonces la inválida no se guarda, pero el resto sí
    expect(res.status).toBe(200)
    expect(filas()).toEqual([[id('Nico'), id('Tincho'), 4]])
    expect(eventosEnLaNube(nube, EN_CURSO_ID)).toHaveLength(1)
  })

  it('descarta puntuaciones de o a alguien que no jugó ese partido (Fede es del grupo pero no jugó)', async () => {
    const res = await subirLote(
      nube,
      GRUPO_ID,
      lote({ puntuaciones: [puntuacion('Fede', 'Pedro', 4), puntuacion('Juan', 'Fede', 4), puntuacion('Juan', 'Pedro', 4)] }),
    )
    expect(res.status).toBe(200)
    expect(filas()).toEqual([[id('Juan'), id('Pedro'), 4]])
  })

  it('descarta puntuaciones de un partido que todavía está en curso', async () => {
    const res = await subirLote(
      nube,
      GRUPO_ID,
      lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 4, { partidoId: EN_CURSO_ID, actualizadoEn: TERMINO + 2 * HORA })] }),
    )
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, EN_CURSO_ID)).toEqual([])
  })

  it('plazo vencido: descarta una puntuación hecha más de 24 h después del fin del partido', async () => {
    // Dado que el partido terminó hace 25 horas
    const res = await subirLote(
      nube,
      GRUPO_ID,
      lote({
        puntuaciones: [
          puntuacion('Juan', 'Pedro', 4, { actualizadoEn: TERMINO + 25 * HORA }),
          puntuacion('Nico', 'Tincho', 2, { actualizadoEn: TERMINO + 24 * HORA }),
        ],
      }),
    )
    // Entonces la de 25 h no se guarda; la de 24 h justas sí
    expect(res.status).toBe(200)
    expect(filas()).toEqual([[id('Nico'), id('Tincho'), 2]])
  })

  it('un cambio después de las 24 h no pisa la puntuación que ya estaba', async () => {
    await subirLote(nube, GRUPO_ID, lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 4)] }))
    await subirLote(nube, GRUPO_ID, lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 1, { actualizadoEn: TERMINO + 30 * HORA })] }))
    expect(filas()).toEqual([[id('Juan'), id('Pedro'), 4]])
  })

  it('descarta puntuaciones de un partido de otro grupo', async () => {
    // Dado otro grupo con su propio partido terminado
    const otroGrupo: Grupo = { id: OTRO_GRUPO_ID, nombre: 'Jueves', creadoEn: EMPEZO }
    const otro = (n: number): Jugador => ({
      id: `99999999-0000-4000-8000-${String(n).padStart(12, '0')}`,
      grupoId: OTRO_GRUPO_ID,
      nombre: `Otro ${n}`,
      invitado: false,
      creadoEn: EMPEZO,
    })
    await subirLote(
      nube,
      OTRO_GRUPO_ID,
      lote({
        grupo: otroGrupo,
        jugadores: [otro(1), otro(2)],
        partidos: [partido({ id: OTRO_PARTIDO_ID, grupoId: OTRO_GRUPO_ID })],
        partidoJugadores: [
          { partidoId: OTRO_PARTIDO_ID, jugadorId: otro(1).id, equipo: 'A' },
          { partidoId: OTRO_PARTIDO_ID, jugadorId: otro(2).id, equipo: 'B' },
        ],
      }),
    )
    // Cuando alguien con el link de los martes manda una puntuación de ese partido
    const res = await subirLote(
      nube,
      GRUPO_ID,
      lote({
        puntuaciones: [{ partidoId: OTRO_PARTIDO_ID, deJugadorId: otro(1).id, aJugadorId: otro(2).id, estrellas: 5, actualizadoEn: TERMINO + HORA }],
      }),
    )
    // Entonces no se guarda
    expect(res.status).toBeLessThan(500)
    expect(puntuacionesEnLaNube(nube, OTRO_PARTIDO_ID)).toEqual([])
  })

  it('rechaza con 400 una puntuación con campos de más o de tipo equivocado (forma del lote)', async () => {
    const res = await subirLote(nube, GRUPO_ID, {
      ...lote({}),
      puntuaciones: [{ ...puntuacion('Juan', 'Pedro', 4), comentario: 'crack' }],
    })
    expect(res.status).toBe(400)
    const res2 = await subirLote(nube, GRUPO_ID, { ...lote({}), puntuaciones: [{ ...puntuacion('Juan', 'Pedro', 4), estrellas: '4' }] })
    expect(res2.status).toBe(400)
    expect(filas()).toEqual([])
  })
})

describe('API: GET /api/grupos/:id y anonimato (US-11)', () => {
  it('Juan puntúa desde su celular: Pedro no ve que fue Juan, solo la cantidad y la suma', async () => {
    // Dado que Juan le puso 4 a Pedro y Nico le puso 3 a Pedro y 5 a Juan
    await subirLote(
      nube,
      GRUPO_ID,
      lote({ puntuaciones: [puntuacion('Juan', 'Pedro', 4), puntuacion('Tincho', 'Pedro', 3), puntuacion('Nico', 'Juan', 5)] }),
    )
    // Cuando cualquier celular baja el grupo
    const { texto, datos } = await leerGrupo()
    // Entonces ve los agregados por jugador
    const estrellas = (datos.estrellas as { jugadorId: string; cantidad: number; suma: number }[])
      .slice()
      .sort((a, b) => a.jugadorId.localeCompare(b.jugadorId))
    expect(estrellas).toEqual(
      [
        { jugadorId: id('Juan'), cantidad: 1, suma: 5 },
        { jugadorId: id('Pedro'), cantidad: 2, suma: 7 },
      ].sort((a, b) => a.jugadorId.localeCompare(b.jugadorId)),
    )
    // Y en ningún lado de la respuesta dice quién puntuó a quién
    expect(datos).not.toHaveProperty('puntuaciones')
    expect(texto).not.toMatch(/deJugadorId|de_jugador_id|aJugadorId|a_jugador_id/)
    for (const e of estrellas) expect(Object.keys(e).sort()).toEqual(['cantidad', 'jugadorId', 'suma'])
  })

  it('sin puntuaciones, estrellas viene vacío', async () => {
    const { datos } = await leerGrupo()
    expect(datos.estrellas).toEqual([])
  })
})
