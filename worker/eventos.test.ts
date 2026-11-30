// US-04 (#4), US-05 (#5) y US-09 (#9): el Worker recibe goles, asistencias y deshacer por
// sync, contra un D1 en memoria. Integración del contrato existente (docs/arquitectura.md,
// "Eventos del partido" y POST /sync): el evento solo se agrega, eventoRef tiene que ser del
// mismo partido y mandar el mismo lote dos veces no duplica nada.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Evento, Grupo, Jugador, LoteSync, Partido, PartidoJugador, RespuestaGrupo } from '../shared/tipos'
import { crearNube, eventosEnLaNube, type Nube } from '../tests/unit/nube'

const GRUPO_ID = 'AbCdEfGhIjKlMnOpQrStUv'
const OTRO_GRUPO_ID = 'ZZZZZZZZZZZZZZZZZZZZZZ'
const PARTIDO_ID = '11111111-1111-4111-8111-111111111111'
const OTRO_PARTIDO_ID = '22222222-2222-4222-8222-222222222222'
const EMPEZO = 1_700_000_100_000

const grupo = (id = GRUPO_ID): Grupo => ({ id, nombre: 'Fútbol de los martes', creadoEn: 1_700_000_000_000 })

function jugador(n: number, grupoId = GRUPO_ID): Jugador {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    grupoId,
    nombre: `Jugador ${n}`,
    invitado: false,
    creadoEn: 1_700_000_000_000 + n,
  }
}

const JUAN = jugador(1)
const TINCHO = jugador(2)
const PEDRO = jugador(3)
const NICO = jugador(4)

function partido(id = PARTIDO_ID, grupoId = GRUPO_ID): Partido {
  return { id, grupoId, formato: 5, duracionMin: 60, cambioArqueroMin: 6, empezadoEn: EMPEZO, terminadoEn: null }
}

function equipos(partidoId = PARTIDO_ID): PartidoJugador[] {
  return [
    { partidoId, jugadorId: JUAN.id, equipo: 'A' },
    { partidoId, jugadorId: TINCHO.id, equipo: 'A' },
    { partidoId, jugadorId: PEDRO.id, equipo: 'B' },
    { partidoId, jugadorId: NICO.id, equipo: 'B' },
  ]
}

let n = 0
function evento(tipo: Evento['tipo'], jugadorId: string | null, eventoRef: string | null, partidoId = PARTIDO_ID): Evento {
  n += 1
  return {
    id: `eeeeeeee-0000-4000-8000-${String(n).padStart(12, '0')}`,
    partidoId,
    tipo,
    jugadorId,
    eventoRef,
    minutoMs: n * 60_000,
    creadoEn: EMPEZO + n * 60_000,
  }
}
const gol = (j: Jugador, partidoId = PARTIDO_ID) => evento('gol', j.id, null, partidoId)
const asistencia = (g: Evento, j: Jugador) => evento('asistencia', j.id, g.id, g.partidoId)
const deshacer = (g: Evento) => evento('deshacer', null, g.id, g.partidoId)

const lote = (parcial: Partial<LoteSync>): LoteSync => ({
  jugadores: [],
  partidos: [],
  partidoJugadores: [],
  eventos: [],
  ...parcial,
})

const sync = (nube: Nube, grupoId: string, cuerpo: unknown) =>
  nube.fetch(`https://x/api/grupos/${grupoId}/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })

const leer = async (nube: Nube, grupoId = GRUPO_ID) =>
  (await (await nube.fetch(`https://x/api/grupos/${grupoId}`)).json()) as RespuestaGrupo

describe('API: eventos del partido (US-04, US-05, US-09)', () => {
  let nube: Nube

  beforeEach(async () => {
    nube = crearNube()
    const res = await sync(
      nube,
      GRUPO_ID,
      lote({
        grupo: grupo(),
        jugadores: [JUAN, TINCHO, PEDRO, NICO],
        partidos: [partido()],
        partidoJugadores: equipos(),
      }),
    )
    expect(res.status).toBe(200)
  })

  it('Juan (Equipo A) mete un gol: la nube guarda el evento gol y el GET lo devuelve igual', async () => {
    // Cuando el celular sube el gol de Juan
    const g = gol(JUAN)
    const res = await sync(nube, GRUPO_ID, lote({ eventos: [g] }))

    // Entonces queda guardado tal cual (camelCase, shared/tipos)
    expect(res.status).toBe(200)
    expect((await leer(nube)).eventos).toEqual([g])
  })

  it('Pedro asiste a Juan: la asistencia con eventoRef al gol, en el mismo lote', async () => {
    const g = gol(JUAN)
    const a = asistencia(g, TINCHO)
    const res = await sync(nube, GRUPO_ID, lote({ eventos: [g, a] }))
    expect(res.status).toBe(200)
    expect(eventosEnLaNube(nube, PARTIDO_ID).map((e) => [e.tipo, e.evento_ref])).toEqual([
      ['gol', null],
      ['asistencia', g.id],
    ])
  })

  it('la asistencia puede llegar en un lote posterior al de su gol', async () => {
    const g = gol(JUAN)
    expect((await sync(nube, GRUPO_ID, lote({ eventos: [g] }))).status).toBe(200)
    const a = asistencia(g, TINCHO)
    expect((await sync(nube, GRUPO_ID, lote({ eventos: [a] }))).status).toBe(200)
    expect(eventosEnLaNube(nube, PARTIDO_ID).map((e) => e.id)).toEqual([g.id, a.id])
  })

  it('se tocó a Pedro en vez de a Juan: el deshacer se agrega sin borrar el gol', async () => {
    const errado = gol(PEDRO)
    expect((await sync(nube, GRUPO_ID, lote({ eventos: [errado] }))).status).toBe(200)
    const d = deshacer(errado)
    const res = await sync(nube, GRUPO_ID, lote({ eventos: [d] }))
    expect(res.status).toBe(200)
    expect((await leer(nube)).eventos).toEqual([errado, d])
  })

  it('deshacer anula también la asistencia: gol, asistencia y deshacer conviven en la nube', async () => {
    const g = gol(JUAN)
    const a = asistencia(g, TINCHO)
    const d = deshacer(g)
    expect((await sync(nube, GRUPO_ID, lote({ eventos: [g, a, d] }))).status).toBe(200)
    expect(eventosEnLaNube(nube, PARTIDO_ID).map((e) => e.tipo)).toEqual(['gol', 'asistencia', 'deshacer'])
  })

  it('mandar el mismo lote dos veces no duplica eventos (idempotente por id)', async () => {
    const g = gol(JUAN)
    const a = asistencia(g, TINCHO)
    const d = deshacer(g)
    const cuerpo = lote({ eventos: [g, a, d] })
    expect((await sync(nube, GRUPO_ID, cuerpo)).status).toBe(200)
    expect((await sync(nube, GRUPO_ID, cuerpo)).status).toBe(200)
    expect(eventosEnLaNube(nube, PARTIDO_ID)).toHaveLength(3)
  })

  it('gol sin señal: el reintento manda el gol junto con cosas nuevas y no lo duplica', async () => {
    const g1 = gol(JUAN)
    expect((await sync(nube, GRUPO_ID, lote({ eventos: [g1] }))).status).toBe(200)
    // La respuesta se perdió: el celular vuelve a mandar g1 con el gol siguiente
    const g2 = gol(PEDRO)
    expect((await sync(nube, GRUPO_ID, lote({ eventos: [g1, g2] }))).status).toBe(200)
    expect(eventosEnLaNube(nube, PARTIDO_ID).map((e) => e.id)).toEqual([g1.id, g2.id])
  })

  it('un eventoRef de otro partido → 400 y no escribe nada', async () => {
    // Dado otro partido del mismo grupo con un gol
    const otro = partido(OTRO_PARTIDO_ID)
    const golDelOtro = gol(JUAN, OTRO_PARTIDO_ID)
    expect(
      (
        await sync(
          nube,
          GRUPO_ID,
          lote({ partidos: [otro], partidoJugadores: equipos(OTRO_PARTIDO_ID), eventos: [golDelOtro] }),
        )
      ).status,
    ).toBe(200)

    // Cuando llega un deshacer de este partido que apunta al gol del otro
    const malo = { ...deshacer(golDelOtro), partidoId: PARTIDO_ID }
    const golBueno = gol(PEDRO)
    const res = await sync(nube, GRUPO_ID, lote({ eventos: [golBueno, malo] }))

    // Entonces se rechaza todo el lote
    expect(res.status).toBe(400)
    expect(eventosEnLaNube(nube, PARTIDO_ID)).toEqual([])
  })

  it('una asistencia de un gol del otro partido en el mismo lote → 400', async () => {
    const otro = partido(OTRO_PARTIDO_ID)
    const golDelOtro = gol(JUAN, OTRO_PARTIDO_ID)
    const malo = { ...asistencia(golDelOtro, TINCHO), partidoId: PARTIDO_ID }
    const res = await sync(
      nube,
      GRUPO_ID,
      lote({ partidos: [otro], partidoJugadores: equipos(OTRO_PARTIDO_ID), eventos: [golDelOtro, malo] }),
    )
    expect(res.status).toBe(400)
    expect(eventosEnLaNube(nube, OTRO_PARTIDO_ID)).toEqual([])
  })

  it('un eventoRef que no existe → 400', async () => {
    const malo = evento('deshacer', null, 'ffffffff-ffff-4fff-8fff-ffffffffffff')
    expect((await sync(nube, GRUPO_ID, lote({ eventos: [malo] }))).status).toBe(400)
  })

  it('un gol en un partido de otro grupo → 400', async () => {
    // Dado otro grupo con su partido
    const ajeno = jugador(9, OTRO_GRUPO_ID)
    expect(
      (
        await sync(
          nube,
          OTRO_GRUPO_ID,
          lote({
            grupo: grupo(OTRO_GRUPO_ID),
            jugadores: [ajeno],
            partidos: [partido(OTRO_PARTIDO_ID, OTRO_GRUPO_ID)],
            partidoJugadores: [{ partidoId: OTRO_PARTIDO_ID, jugadorId: ajeno.id, equipo: 'A' }],
          }),
        )
      ).status,
    ).toBe(200)
    // Cuando alguien sube por este grupo un gol en el partido del otro
    const res = await sync(nube, GRUPO_ID, lote({ eventos: [gol(ajeno, OTRO_PARTIDO_ID)] }))
    expect(res.status).toBe(400)
    expect(eventosEnLaNube(nube, OTRO_PARTIDO_ID)).toEqual([])
  })

  it('eventos mal formados → 400 (gol sin jugador, asistencia sin eventoRef, deshacer con jugador)', async () => {
    const g = gol(JUAN)
    for (const malo of [
      { ...g, jugadorId: null },
      { ...asistencia(g, TINCHO), eventoRef: null },
      { ...deshacer(g), jugadorId: JUAN.id },
    ]) {
      expect((await sync(nube, GRUPO_ID, lote({ eventos: [g, malo] }))).status).toBe(400)
    }
    expect(eventosEnLaNube(nube, PARTIDO_ID)).toEqual([])
  })
})
