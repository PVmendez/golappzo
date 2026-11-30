// US-03 (#3) y US-02 (#2): el Worker recibe partidos y sus jugadores (equipos) por sync,
// contra un D1 en memoria. Es integración del contrato existente: sync de partidos y
// partidoJugadores con la validación de pertenencia al grupo.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Grupo, Jugador, LoteSync, Partido, PartidoJugador } from '../shared/tipos'
import { crearNube, jugadoresEnLaNube, partidoJugadoresEnLaNube, partidosEnLaNube, type Nube } from '../tests/unit/nube'

const GRUPO_ID = 'AbCdEfGhIjKlMnOpQrStUv'
const OTRO_ID = 'ZZZZZZZZZZZZZZZZZZZZZZ'
const PARTIDO_ID = '11111111-1111-4111-8111-111111111111'

const grupo = (id = GRUPO_ID, nombre = 'Fútbol de los martes'): Grupo => ({ id, nombre, creadoEn: 1_700_000_000_000 })

function jugador(n: number, grupoId = GRUPO_ID, extra: Partial<Jugador> = {}): Jugador {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    grupoId,
    nombre: `Jugador ${n}`,
    invitado: false,
    creadoEn: 1_700_000_000_000 + n,
    ...extra,
  }
}

function partido(extra: Partial<Partido> = {}): Partido {
  return {
    id: PARTIDO_ID,
    grupoId: GRUPO_ID,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: 1_700_000_100_000,
    terminadoEn: null,
    ...extra,
  }
}

/** a jugadores en A y b en B, numerados desde 1. */
function equipos(a: number, b: number, partidoId = PARTIDO_ID): PartidoJugador[] {
  return Array.from({ length: a + b }, (_, i) => ({
    partidoId,
    jugadorId: jugador(i + 1).id,
    equipo: i < a ? 'A' : 'B',
  }))
}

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

describe('API: partidos y equipos (US-03, US-02)', () => {
  let nube: Nube
  const doce = Array.from({ length: 12 }, (_, i) => jugador(i + 1))

  beforeEach(async () => {
    nube = crearNube()
    expect((await sync(nube, GRUPO_ID, lote({ grupo: grupo(), jugadores: doce }))).status).toBe(200)
  })

  it('partido de 5 con 10 presentes: la nube guarda el partido y los 10 jugadores con su equipo', async () => {
    // Dado que tengo 12 jugadores en la nube y vinieron 10, 5 por equipo
    // Cuando el celular sube el partido
    const res = await sync(nube, GRUPO_ID, lote({ partidos: [partido()], partidoJugadores: equipos(5, 5) }))

    // Entonces queda guardado y el GET lo devuelve como en shared/tipos
    expect(res.status).toBe(200)
    expect(partidosEnLaNube(nube, GRUPO_ID)).toHaveLength(1)
    expect(partidoJugadoresEnLaNube(nube, PARTIDO_ID)).toHaveLength(10)
    const datos = (await (await nube.fetch(`https://x/api/grupos/${GRUPO_ID}`)).json()) as LoteSync
    expect(datos.partidos).toEqual([partido()])
    expect(datos.partidoJugadores).toHaveLength(10)
    expect(datos.partidoJugadores).toEqual(expect.arrayContaining(equipos(5, 5)))
  })

  it('intervalo de arquero configurado: guarda cambio de arquero cada 10 minutos', async () => {
    await sync(nube, GRUPO_ID, lote({ partidos: [partido({ cambioArqueroMin: 10, formato: 7 })], partidoJugadores: equipos(1, 1) }))
    expect(partidosEnLaNube(nube, GRUPO_ID)[0]).toMatchObject({ cambio_arquero_min: 10, formato: 7, duracion_min: 60 })
  })

  it('equipos desparejos: 6 contra 4 se acepta', async () => {
    const res = await sync(nube, GRUPO_ID, lote({ partidos: [partido()], partidoJugadores: equipos(6, 4) }))
    expect(res.status).toBe(200)
    expect(partidoJugadoresEnLaNube(nube, PARTIDO_ID).filter((f) => f.equipo === 'A')).toHaveLength(6)
  })

  it('invitado sin señal: invitado, partido y equipos llegan juntos en un lote y mandarlo dos veces no duplica', async () => {
    // Dado un invitado nuevo agregado sin señal y el partido que lo incluye
    const primo = jugador(50, GRUPO_ID, { nombre: 'Primo de Juan', invitado: true })
    const cuerpo = lote({
      jugadores: [primo],
      partidos: [partido()],
      partidoJugadores: [...equipos(1, 1), { partidoId: PARTIDO_ID, jugadorId: primo.id, equipo: 'B' }],
    })
    // Cuando vuelve la señal y se sube (y se reintenta)
    expect((await sync(nube, GRUPO_ID, cuerpo)).status).toBe(200)
    expect((await sync(nube, GRUPO_ID, cuerpo)).status).toBe(200)
    // Entonces está todo una sola vez
    expect(jugadoresEnLaNube(nube, GRUPO_ID)).toContainEqual({ nombre: 'Primo de Juan', invitado: 1 })
    expect(partidosEnLaNube(nube, GRUPO_ID)).toHaveLength(1)
    expect(partidoJugadoresEnLaNube(nube, PARTIDO_ID)).toHaveLength(3)
  })

  it('el partido y sus jugadores pueden llegar en lotes separados (cola partida en mitades)', async () => {
    expect((await sync(nube, GRUPO_ID, lote({ partidos: [partido()] }))).status).toBe(200)
    expect((await sync(nube, GRUPO_ID, lote({ partidoJugadores: equipos(2, 2) }))).status).toBe(200)
    expect(partidoJugadoresEnLaNube(nube, PARTIDO_ID)).toHaveLength(4)
  })

  it('rechaza con 400 un partido con un jugador de otro grupo y no guarda nada del lote', async () => {
    // Dado un jugador que es de otro grupo
    const ajeno = jugador(99, OTRO_ID)
    await sync(nube, OTRO_ID, lote({ grupo: grupo(OTRO_ID, 'Otro'), jugadores: [ajeno] }))
    // Cuando mando un partido que lo incluye
    const res = await sync(
      nube,
      GRUPO_ID,
      lote({
        partidos: [partido()],
        partidoJugadores: [...equipos(1, 0), { partidoId: PARTIDO_ID, jugadorId: ajeno.id, equipo: 'B' }],
      }),
    )
    // Entonces 400 y nada guardado
    expect(res.status).toBe(400)
    expect(partidosEnLaNube(nube, GRUPO_ID)).toHaveLength(0)
    expect(partidoJugadoresEnLaNube(nube, PARTIDO_ID)).toHaveLength(0)
  })

  it('rechaza con 400 un partido de otro grupo', async () => {
    const res = await sync(nube, GRUPO_ID, lote({ partidos: [partido({ grupoId: OTRO_ID })] }))
    expect(res.status).toBe(400)
    expect(partidosEnLaNube(nube, GRUPO_ID)).toHaveLength(0)
  })

  it('rechaza con 400 jugadores de un partido que no existe en el grupo', async () => {
    const res = await sync(nube, GRUPO_ID, lote({ partidoJugadores: equipos(1, 1) }))
    expect(res.status).toBe(400)
  })

  it('rechaza con 400 un cambio de arquero fuera de 1 a 30, un formato que no es 5 ni 7 o un equipo que no es A/B', async () => {
    for (const malo of [
      lote({ partidos: [partido({ cambioArqueroMin: 0 })] }),
      lote({ partidos: [partido({ cambioArqueroMin: 31 })] }),
      lote({ partidos: [{ ...partido(), formato: 6 } as unknown as Partido] }),
      lote({
        partidos: [partido()],
        partidoJugadores: [{ partidoId: PARTIDO_ID, jugadorId: jugador(1).id, equipo: 'C' } as unknown as PartidoJugador],
      }),
    ]) {
      expect((await sync(nube, GRUPO_ID, malo)).status).toBe(400)
    }
    expect(partidosEnLaNube(nube, GRUPO_ID)).toHaveLength(0)
  })
})
