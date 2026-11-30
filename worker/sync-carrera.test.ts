// US-01 (#1), arreglo de revisión: carrera entre la validación del lote y la escritura.
import { beforeEach, describe, expect, it } from 'vitest'
import type { LoteSync } from '../shared/tipos'
import { crearNube, grupoEnLaNube, jugadoresEnLaNube, type Nube } from '../tests/unit/nube'

const GRUPO_ID = 'AbCdEfGhIjKlMnOpQrStUv'
const OTRO_ID = 'ZZZZZZZZZZZZZZZZZZZZZZ'
const JUGADOR_ID = '00000000-0000-4000-8000-000000000001'

function lote(): LoteSync {
  return {
    grupo: { id: GRUPO_ID, nombre: 'Martes', creadoEn: 1 },
    jugadores: [{ id: JUGADOR_ID, grupoId: GRUPO_ID, nombre: 'Juan', invitado: false, creadoEn: 2 }],
    partidos: [],
    partidoJugadores: [],
    eventos: [],
  }
}

function sync(nube: Nube, grupoId: string, cuerpo: unknown) {
  return nube.fetch(`https://x/api/grupos/${grupoId}/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })
}

describe('sync con un id tomado por otro grupo en el medio (TOCTOU)', () => {
  let nube: Nube

  beforeEach(() => {
    nube = crearNube()
  })

  it('responde 409 y no escribe nada si otro pedido ocupó el id entre la validación y el batch', async () => {
    // Dado que otro grupo existe y, justo antes de escribir, otro pedido le agrega un jugador con el mismo id
    nube.d1.sqlite.prepare('INSERT INTO grupos (id, nombre, creado_en) VALUES (?, ?, ?)').run(OTRO_ID, 'Otro', 1)
    const batchOriginal = nube.d1.batch.bind(nube.d1)
    nube.d1.batch = (async (sentencias: Parameters<typeof batchOriginal>[0]) => {
      nube.d1.sqlite
        .prepare('INSERT INTO jugadores (id, grupo_id, nombre, invitado, creado_en) VALUES (?, ?, ?, 0, 1)')
        .run(JUGADOR_ID, OTRO_ID, 'Intruso')
      return batchOriginal(sentencias)
    }) as typeof nube.d1.batch

    // Cuando llega el lote
    const res = await sync(nube, GRUPO_ID, lote())

    // Entonces responde 409 y no queda nada del lote
    expect(res.status).toBe(409)
    expect(grupoEnLaNube(nube, GRUPO_ID)).toBeUndefined()
    expect(jugadoresEnLaNube(nube, GRUPO_ID)).toHaveLength(0)
  })

  it('sin carrera el mismo lote entra normal', async () => {
    expect((await sync(nube, GRUPO_ID, lote())).status).toBe(200)
    expect(jugadoresEnLaNube(nube, GRUPO_ID)).toHaveLength(1)
  })
})
