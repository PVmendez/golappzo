// US-01 (#1): API del grupo en el Worker, contra un D1 en memoria (tests/unit/d1-memoria.ts).
import { beforeEach, describe, expect, it } from 'vitest'
import type { Grupo, Jugador, LoteSync } from '../shared/tipos'
import { crearNube, grupoEnLaNube, jugadoresEnLaNube, type Nube } from '../tests/unit/nube'

const GRUPO_ID = 'AbCdEfGhIjKlMnOpQrStUv' // 22 base62

function grupo(id = GRUPO_ID, nombre = 'Fútbol de los martes'): Grupo {
  return { id, nombre, creadoEn: 1_700_000_000_000 }
}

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

function lote(parcial: Partial<LoteSync>): LoteSync {
  return { jugadores: [], partidos: [], partidoJugadores: [], eventos: [], ...parcial }
}

async function sync(nube: Nube, grupoId: string, cuerpo: unknown) {
  return nube.fetch(`https://x/api/grupos/${grupoId}/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(cuerpo),
  })
}

async function obtener(nube: Nube, grupoId: string) {
  return nube.fetch(`https://x/api/grupos/${grupoId}`)
}

describe('API de grupos (US-01)', () => {
  let nube: Nube

  beforeEach(() => {
    nube = crearNube()
  })

  it('el organizador carga su grupo por primera vez: el grupo queda guardado en la nube con los 12 jugadores', async () => {
    // Dado un grupo nuevo creado en el celular con 12 jugadores
    const jugadores = Array.from({ length: 12 }, (_, i) => jugador(i + 1))

    // Cuando el celular sincroniza el lote
    const res = await sync(nube, GRUPO_ID, lote({ grupo: grupo(), jugadores }))

    // Entonces la nube responde OK y guarda el grupo con los 12 jugadores
    expect(res.status).toBe(200)
    expect(grupoEnLaNube(nube, GRUPO_ID)?.nombre).toBe('Fútbol de los martes')
    expect(jugadoresEnLaNube(nube, GRUPO_ID)).toHaveLength(12)

    // Y cualquiera que abra el link desde otro celular los recibe con GET
    const get = await obtener(nube, GRUPO_ID)
    expect(get.status).toBe(200)
    const datos = (await get.json()) as LoteSync & { grupo: Grupo }
    expect(datos.grupo).toEqual(grupo())
    expect(datos.jugadores).toHaveLength(12)
    expect(datos.jugadores).toEqual(expect.arrayContaining(jugadores))
    expect(datos.partidos).toEqual([])
    expect(datos.partidoJugadores).toEqual([])
    expect(datos.eventos).toEqual([])
  })

  it('GET devuelve los jugadores con el formato de shared/tipos (camelCase, invitado booleano)', async () => {
    // Dado un grupo con un habitual y un invitado
    await sync(nube, GRUPO_ID, lote({ grupo: grupo(), jugadores: [jugador(1), jugador(2, GRUPO_ID, { invitado: true })] }))

    // Cuando lo pido
    const datos = (await (await obtener(nube, GRUPO_ID)).json()) as LoteSync

    // Entonces cada jugador viene tal cual el tipo Jugador
    const porId = Object.fromEntries(datos.jugadores.map((j) => [j.id, j]))
    expect(porId[jugador(1).id]).toEqual(jugador(1))
    expect(porId[jugador(2).id]).toEqual(jugador(2, GRUPO_ID, { invitado: true }))
  })

  it('link de un grupo inexistente: GET /api/grupos/noexiste responde 404', async () => {
    // Cuando pido un grupo que no existe
    const res = await obtener(nube, 'noexiste')

    // Entonces responde 404
    expect(res.status).toBe(404)
  })

  it('crear el grupo sin señal: mandar el mismo lote dos veces no duplica nada (idempotente)', async () => {
    // Dado un lote que se mandó pero el celular no llegó a ver la respuesta
    const cuerpo = lote({ grupo: grupo(), jugadores: [jugador(1), jugador(2), jugador(3)] })
    expect((await sync(nube, GRUPO_ID, cuerpo)).status).toBe(200)

    // Cuando se reintenta el mismo lote al volver la señal
    const res = await sync(nube, GRUPO_ID, cuerpo)

    // Entonces responde OK y sigue habiendo un grupo con 3 jugadores
    expect(res.status).toBe(200)
    expect(jugadoresEnLaNube(nube, GRUPO_ID)).toHaveLength(3)
    expect(nube.d1.sqlite.prepare('SELECT COUNT(*) AS n FROM grupos').get()).toEqual(
      expect.objectContaining({ n: 1 }),
    )
  })

  it('acepta lotes posteriores solo con jugadores nuevos de un grupo ya subido', async () => {
    // Dado un grupo ya subido
    await sync(nube, GRUPO_ID, lote({ grupo: grupo(), jugadores: [jugador(1)] }))

    // Cuando llega otro lote sin el grupo, con un jugador nuevo
    const res = await sync(nube, GRUPO_ID, lote({ jugadores: [jugador(2)] }))

    // Entonces se suma
    expect(res.status).toBe(200)
    expect(jugadoresEnLaNube(nube, GRUPO_ID)).toHaveLength(2)
  })

  it('rechaza con 400 un jugador de otro grupo y no guarda nada del lote', async () => {
    // Dado un lote para GRUPO_ID que trae un jugador de otro grupo
    const otroId = 'ZZZZZZZZZZZZZZZZZZZZZZ'
    await sync(nube, otroId, lote({ grupo: grupo(otroId, 'Otro') }))
    const cuerpo = lote({ grupo: grupo(), jugadores: [jugador(1), jugador(2, otroId)] })

    // Cuando lo mando
    const res = await sync(nube, GRUPO_ID, cuerpo)

    // Entonces responde 400 y no guarda nada (ni el grupo ni el jugador válido)
    expect(res.status).toBe(400)
    expect(grupoEnLaNube(nube, GRUPO_ID)).toBeUndefined()
    expect(jugadoresEnLaNube(nube, GRUPO_ID)).toHaveLength(0)
    expect(jugadoresEnLaNube(nube, otroId)).toHaveLength(0)
  })

  it('rechaza con 400 un lote cuyo grupo tiene otro id que el de la ruta', async () => {
    // Cuando mando a /api/grupos/GRUPO_ID/sync un grupo con otro id
    const res = await sync(nube, GRUPO_ID, lote({ grupo: grupo('ZZZZZZZZZZZZZZZZZZZZZZ') }))

    // Entonces responde 400 y no crea nada
    expect(res.status).toBe(400)
    expect(grupoEnLaNube(nube, 'ZZZZZZZZZZZZZZZZZZZZZZ')).toBeUndefined()
  })

  it('rechaza con 400 un cuerpo que no es un LoteSync', async () => {
    // Cuando mando un JSON que no tiene la forma de un lote
    const res = await sync(nube, GRUPO_ID, { hola: 'mundo' })

    // Entonces responde 400
    expect(res.status).toBe(400)
  })

  it('dos jugadores con el mismo nombre en grupos distintos conviven en la nube', async () => {
    // Dado "Juan" en dos grupos distintos
    const otroId = 'ZZZZZZZZZZZZZZZZZZZZZZ'
    await sync(nube, GRUPO_ID, lote({ grupo: grupo(), jugadores: [jugador(1, GRUPO_ID, { nombre: 'Juan' })] }))
    await sync(nube, otroId, lote({ grupo: grupo(otroId, 'Otro'), jugadores: [jugador(2, otroId, { nombre: 'Juan' })] }))

    // Cuando pido cada grupo
    const a = (await (await obtener(nube, GRUPO_ID)).json()) as LoteSync
    const b = (await (await obtener(nube, otroId)).json()) as LoteSync

    // Entonces cada uno ve solo a su Juan
    expect(a.jugadores.map((j) => j.id)).toEqual([jugador(1).id])
    expect(b.jugadores.map((j) => j.id)).toEqual([jugador(2).id])
  })
})
