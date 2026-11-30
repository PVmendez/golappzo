// US-01 (#1): grupo y jugadores en IndexedDB (fake-indexeddb, configurado en tests/setup.ts).
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from './db'
import { agregarJugador, crearGrupo, JugadorRepetidoError, listarJugadores, obtenerGrupo } from './grupos'
import { contarPendientes } from './sync'

const DOCE = ['Pablo', 'Juan', 'Tincho', 'Nico', 'Lucho', 'Fede', 'Santi', 'Gonza', 'Mati', 'Rodri', 'Facu', 'Ezequiel']

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
})

describe('grupos y jugadores en el celular (US-01)', () => {
  it('el organizador carga su grupo por primera vez: crea el grupo y agrega 12 nombres', async () => {
    // Dado que abro la app por primera vez (IndexedDB vacía)
    expect(await db.grupos.count()).toBe(0)

    // Cuando creo el grupo "Fútbol de los martes" y agrego 12 nombres
    const grupo = await crearGrupo('Fútbol de los martes')
    for (const nombre of DOCE) await agregarJugador(grupo.id, nombre)

    // Entonces el grupo queda guardado en el celular con los 12 jugadores
    expect(grupo.id).toMatch(/^[0-9A-Za-z]{22}$/)
    expect(grupo.nombre).toBe('Fútbol de los martes')
    expect(typeof grupo.creadoEn).toBe('number')
    expect(await obtenerGrupo(grupo.id)).toEqual(grupo)
    const jugadores = await listarJugadores(grupo.id)
    expect(jugadores).toHaveLength(12)
    expect(jugadores.every((j) => j.grupoId === grupo.id && j.invitado === false)).toBe(true)
    // Y quedan en la cola para subir a la nube
    expect(await contarPendientes(grupo.id)).toBeGreaterThan(0)
  })

  it('listarJugadores devuelve la lista en orden alfabético (sin distinguir acentos ni mayúsculas)', async () => {
    // Dado un grupo con jugadores cargados en cualquier orden
    const grupo = await crearGrupo('Martes')
    for (const nombre of ['tincho', 'Ángel', 'Bruno', 'alan']) await agregarJugador(grupo.id, nombre)

    // Cuando listo los jugadores
    const nombres = (await listarJugadores(grupo.id)).map((j) => j.nombre)

    // Entonces vienen ordenados alfabéticamente en español
    expect(nombres).toEqual(['alan', 'Ángel', 'Bruno', 'tincho'])
  })

  it('agregarJugador devuelve el jugador con id propio y el nombre sin espacios de más', async () => {
    // Dado un grupo
    const grupo = await crearGrupo('  Martes  ')

    // Cuando agrego "  Pedro  "
    const pedro = await agregarJugador(grupo.id, '  Pedro  ')

    // Entonces se guarda recortado y con un id UUID
    expect(grupo.nombre).toBe('Martes')
    expect(pedro).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      grupoId: grupo.id,
      nombre: 'Pedro',
      invitado: false,
      creadoEn: expect.any(Number),
    })
  })

  it('nombre repetido: " juan " no se agrega si el grupo tiene a "Juan"', async () => {
    // Dado que el grupo tiene a "Juan"
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')

    // Cuando intento agregar " juan "
    const intento = agregarJugador(grupo.id, ' juan ')

    // Entonces no se agrega y el error trae el mensaje para mostrar
    await expect(intento).rejects.toBeInstanceOf(JugadorRepetidoError)
    await expect(intento).rejects.toThrow('Ya hay un jugador llamado Juan. Agregalo con otro apodo.')
    expect(await listarJugadores(grupo.id)).toHaveLength(1)
  })

  it('nombre repetido: compara sin acentos ni espacios internos de más', async () => {
    // Dado que el grupo tiene a "José María"
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'José María')

    // Cuando intento agregar "jose   maria"
    const intento = agregarJugador(grupo.id, 'jose   maria')

    // Entonces no se agrega y el error nombra al que ya está
    await expect(intento).rejects.toThrow('Ya hay un jugador llamado José María. Agregalo con otro apodo.')
    const error = await intento.catch((e: unknown) => e)
    expect((error as InstanceType<typeof JugadorRepetidoError>).jugadorExistente.nombre).toBe('José María')
    expect(await listarJugadores(grupo.id)).toHaveLength(1)
  })

  it('nombre repetido: también choca con un invitado del grupo', async () => {
    // Dado un invitado "Tincho" en el grupo
    const grupo = await crearGrupo('Martes')
    const tincho = await agregarJugador(grupo.id, 'Tincho', { invitado: true })
    expect(tincho.invitado).toBe(true)

    // Cuando intento agregar "tincho" como habitual
    // Entonces no se agrega
    await expect(agregarJugador(grupo.id, 'tincho')).rejects.toBeInstanceOf(JugadorRepetidoError)
  })

  it('el mismo nombre se puede usar en otro grupo', async () => {
    // Dado "Juan" en el grupo de los martes
    const martes = await crearGrupo('Martes')
    const jueves = await crearGrupo('Jueves')
    await agregarJugador(martes.id, 'Juan')

    // Cuando agrego "Juan" en el grupo de los jueves
    await agregarJugador(jueves.id, 'Juan')

    // Entonces cada grupo tiene su Juan
    expect(await listarJugadores(martes.id)).toHaveLength(1)
    expect(await listarJugadores(jueves.id)).toHaveLength(1)
  })

  it('no agrega un jugador con nombre vacío ni crea un grupo sin nombre', async () => {
    // Dado un grupo
    const grupo = await crearGrupo('Martes')

    // Cuando intento agregar solo espacios / crear un grupo sin nombre
    // Entonces se rechaza y no se guarda nada
    await expect(agregarJugador(grupo.id, '   ')).rejects.toThrow()
    await expect(crearGrupo('   ')).rejects.toThrow()
    expect(await listarJugadores(grupo.id)).toHaveLength(0)
    expect(await db.grupos.count()).toBe(1)
  })

  it('reabrir la app: el grupo y los jugadores siguen en el celular después de cerrar', async () => {
    // Dado que ya creé un grupo con jugadores en este celular
    const grupo = await crearGrupo('Fútbol de los martes')
    await agregarJugador(grupo.id, 'Juan')
    await agregarJugador(grupo.id, 'Pedro')

    // Cuando la app se cierra y se vuelve a abrir
    db.close()
    await db.open()

    // Entonces siguen ahí, sin señal y sin volver a cargarlos
    expect(await obtenerGrupo(grupo.id)).toEqual(grupo)
    expect((await listarJugadores(grupo.id)).map((j) => j.nombre)).toEqual(['Juan', 'Pedro'])
  })

  it('obtenerGrupo devuelve undefined para un grupo que no está en el celular', async () => {
    expect(await obtenerGrupo('noexiste')).toBeUndefined()
  })
})
