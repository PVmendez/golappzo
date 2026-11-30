// US-01 (#1): cola de pendientes, subida a la nube y descarga de un grupo por link.
// La "nube" es el Worker real contra un D1 en memoria (tests/unit/nube.ts).
import { beforeEach, describe, expect, it } from 'vitest'
import type { LoteSync } from '../../shared/tipos'
import { crearNube, fetchSinSenal, grupoEnLaNube, jugadoresEnLaNube, type Nube } from '../../tests/unit/nube'
import { db } from './db'
import { agregarJugador, crearGrupo, listarJugadores, obtenerGrupo } from './grupos'
import { contarPendientes, descargarGrupo, sincronizar } from './sync'

const DOCE = ['Pablo', 'Juan', 'Tincho', 'Nico', 'Lucho', 'Fede', 'Santi', 'Gonza', 'Mati', 'Rodri', 'Facu', 'Ezequiel']

async function borrarCelular() {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
}

let nube: Nube

beforeEach(async () => {
  await borrarCelular()
  nube = crearNube()
})

describe('sincronizar (US-01)', () => {
  it('el organizador carga su grupo por primera vez: queda en la nube y otro celular lo ve sin volver a cargarlo', async () => {
    // Dado que abro la app por primera vez
    // Cuando creo el grupo "Fútbol de los martes" y agrego 12 nombres
    const grupo = await crearGrupo('Fútbol de los martes')
    for (const nombre of DOCE) await agregarJugador(grupo.id, nombre)
    const resultado = await sincronizar(grupo.id, { fetch: nube.fetch })

    // Entonces el grupo queda guardado en la nube con los 12 jugadores
    expect(resultado.ok).toBe(true)
    expect(grupoEnLaNube(nube, grupo.id)?.nombre).toBe('Fútbol de los martes')
    expect(jugadoresEnLaNube(nube, grupo.id)).toHaveLength(12)
    expect(await contarPendientes(grupo.id)).toBe(0)

    // Y cualquiera que abra el link desde otro celular los ve sin volver a cargarlos
    await borrarCelular() // "otro celular": IndexedDB vacía
    expect(await descargarGrupo(grupo.id, { fetch: nube.fetch })).toBe('ok')
    expect(await obtenerGrupo(grupo.id)).toEqual(grupo)
    expect((await listarJugadores(grupo.id)).map((j) => j.nombre).sort()).toEqual([...DOCE].sort())
    // Lo descargado no vuelve a la cola de subida
    expect(await contarPendientes(grupo.id)).toBe(0)
  })

  it('manda los pendientes como un LoteSync a POST /api/grupos/:id/sync', async () => {
    // Dado un grupo con 2 jugadores sin subir
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    await agregarJugador(grupo.id, 'Pedro')

    // Cuando sincronizo
    await sincronizar(grupo.id, { fetch: nube.fetch })

    // Entonces llegó un solo POST con el lote completo
    const posts = nube.pedidos.filter((p) => p.metodo === 'POST')
    expect(posts).toHaveLength(1)
    expect(posts[0].ruta).toBe(`/api/grupos/${grupo.id}/sync`)
    const cuerpo = posts[0].cuerpo as LoteSync
    expect(cuerpo.grupo).toEqual(grupo)
    expect(cuerpo.jugadores.map((j) => j.nombre).sort()).toEqual(['Juan', 'Pedro'])
    expect(cuerpo.partidos).toEqual([])
    expect(cuerpo.partidoJugadores).toEqual([])
    expect(cuerpo.eventos).toEqual([])
  })

  it('crear el grupo sin señal: los veo en la lista y se suben a la nube cuando vuelve la señal', async () => {
    // Dado que no tengo internet
    // Cuando creo el grupo y agrego 3 jugadores
    const grupo = await crearGrupo('Fútbol de los martes')
    for (const nombre of ['Juan', 'Pedro', 'Tincho']) await agregarJugador(grupo.id, nombre)
    const sinSenal = await sincronizar(grupo.id, { fetch: fetchSinSenal })

    // Entonces los veo en la lista (no se perdió nada y no tiró error)
    expect(sinSenal.ok).toBe(false)
    expect((await listarJugadores(grupo.id)).map((j) => j.nombre)).toEqual(['Juan', 'Pedro', 'Tincho'])
    const pendientesSinSenal = await contarPendientes(grupo.id)
    expect(pendientesSinSenal).toBeGreaterThan(0)

    // Y se suben a la nube cuando vuelve la señal
    const conSenal = await sincronizar(grupo.id, { fetch: nube.fetch })
    expect(conSenal.ok).toBe(true)
    expect(grupoEnLaNube(nube, grupo.id)?.nombre).toBe('Fútbol de los martes')
    expect(jugadoresEnLaNube(nube, grupo.id).map((j) => j.nombre)).toEqual(['Juan', 'Pedro', 'Tincho'])
    expect(await contarPendientes(grupo.id)).toBe(0)
  })

  it('si la nube responde error, los pendientes quedan en la cola', async () => {
    // Dado un grupo sin subir
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    const antes = await contarPendientes(grupo.id)
    const fetch500 = (async () => new Response('error', { status: 500 })) as typeof fetch

    // Cuando la nube responde 500
    const resultado = await sincronizar(grupo.id, { fetch: fetch500 })

    // Entonces no se borra nada de la cola
    expect(resultado.ok).toBe(false)
    expect(await contarPendientes(grupo.id)).toBe(antes)
  })

  it('lo que se escribe mientras se está subiendo no se pierde de la cola', async () => {
    // Dado un grupo con un jugador sin subir
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')

    // Cuando, mientras viaja el lote, se agrega otro jugador
    const fetchLento = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
      await agregarJugador(grupo.id, 'Pedro')
      return nube.fetch(entrada, init)
    }) as typeof fetch
    await sincronizar(grupo.id, { fetch: fetchLento })

    // Entonces Pedro sigue pendiente y se sube en la próxima sincronización
    expect(jugadoresEnLaNube(nube, grupo.id).map((j) => j.nombre)).toEqual(['Juan'])
    expect(await contarPendientes(grupo.id)).toBeGreaterThan(0)
    await sincronizar(grupo.id, { fetch: nube.fetch })
    expect(jugadoresEnLaNube(nube, grupo.id).map((j) => j.nombre)).toEqual(['Juan', 'Pedro'])
    expect(await contarPendientes(grupo.id)).toBe(0)
  })

  it('sincronizar un grupo no manda ni borra los pendientes de otro grupo', async () => {
    // Dado dos grupos sin subir
    const martes = await crearGrupo('Martes')
    const jueves = await crearGrupo('Jueves')
    await agregarJugador(martes.id, 'Juan')
    await agregarJugador(jueves.id, 'Pedro')

    // Cuando sincronizo solo el de los martes
    const resultado = await sincronizar(martes.id, { fetch: nube.fetch })

    // Entonces el de los jueves sigue pendiente y no llegó a la nube
    expect(resultado.ok).toBe(true)
    expect(await contarPendientes(martes.id)).toBe(0)
    expect(await contarPendientes(jueves.id)).toBeGreaterThan(0)
    expect(grupoEnLaNube(nube, jueves.id)).toBeUndefined()
  })

  it('sin pendientes no hace falta llamar a la nube', async () => {
    // Dado un grupo ya subido
    const grupo = await crearGrupo('Martes')
    await sincronizar(grupo.id, { fetch: nube.fetch })
    const pedidosAntes = nube.pedidos.length

    // Cuando vuelvo a sincronizar
    const resultado = await sincronizar(grupo.id, { fetch: nube.fetch })

    // Entonces no se manda nada
    expect(resultado.ok).toBe(true)
    expect(nube.pedidos.length).toBe(pedidosAntes)
  })

  it('usa el fetch global si no se le pasa uno', async () => {
    // Dado un grupo sin subir y el fetch global apuntando a la nube
    const grupo = await crearGrupo('Martes')
    const original = globalThis.fetch
    globalThis.fetch = nube.fetch
    try {
      // Cuando sincronizo sin opciones
      await sincronizar(grupo.id)
    } finally {
      globalThis.fetch = original
    }

    // Entonces llegó a la nube
    expect(grupoEnLaNube(nube, grupo.id)).toBeDefined()
  })
})

describe('descargarGrupo (US-01)', () => {
  it('link de un grupo inexistente: responde "no-existe" y no guarda nada', async () => {
    // Cuando abro "/g/noexiste" con señal
    const resultado = await descargarGrupo('noexiste', { fetch: nube.fetch })

    // Entonces se informa que no existe
    expect(resultado).toBe('no-existe')
    expect(await obtenerGrupo('noexiste')).toBeUndefined()
  })

  it('sin señal responde "sin-red" sin tirar error', async () => {
    expect(await descargarGrupo('AbCdEfGhIjKlMnOpQrStUv', { fetch: fetchSinSenal })).toBe('sin-red')
  })

  it('descargar dos veces no duplica jugadores y respeta lo que ya había local', async () => {
    // Dado un grupo en la nube con 3 jugadores y un celular que ya lo tiene
    const grupo = await crearGrupo('Martes')
    for (const nombre of ['Juan', 'Pedro', 'Tincho']) await agregarJugador(grupo.id, nombre)
    await sincronizar(grupo.id, { fetch: nube.fetch })

    // Cuando lo descargo dos veces
    expect(await descargarGrupo(grupo.id, { fetch: nube.fetch })).toBe('ok')
    expect(await descargarGrupo(grupo.id, { fetch: nube.fetch })).toBe('ok')

    // Entonces sigue habiendo 3
    expect(await listarJugadores(grupo.id)).toHaveLength(3)
  })

  it('mezcla lo de la nube con lo local sin borrar lo que todavía no se subió', async () => {
    // Dado un grupo subido con Juan y, en este celular, Pedro agregado sin señal
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    await sincronizar(grupo.id, { fetch: nube.fetch })
    await agregarJugador(grupo.id, 'Pedro')

    // Cuando descargo el grupo
    await descargarGrupo(grupo.id, { fetch: nube.fetch })

    // Entonces están los dos y Pedro sigue pendiente de subir
    expect((await listarJugadores(grupo.id)).map((j) => j.nombre)).toEqual(['Juan', 'Pedro'])
    expect(await contarPendientes(grupo.id)).toBeGreaterThan(0)
  })
})
