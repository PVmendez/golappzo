// US-03 (#3) y US-02 (#2): empezar un partido en el celular (IndexedDB + cola de subida),
// partido en curso / último partido, el celular que marca (spec 0.2) y la subida a la nube.
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Id, LoteSync, Partido } from '../../shared/tipos'
import {
  crearNube,
  fetchSinSenal,
  jugadoresEnLaNube,
  partidoJugadoresEnLaNube,
  partidosEnLaNube,
  type Nube,
} from '../../tests/unit/nube'
import { claveCompuesta, db } from './db'
import { agregarJugador, crearGrupo, JugadorRepetidoError, listarJugadores } from './grupos'
import { usePartidoEnCurso, useUltimoPartido } from './hooks'
import { claveMarcador, esteCelularMarca, marcarEsteCelular } from './marcador'
import { empezarPartido, PartidoEnCursoError, partidoEnCurso, ultimoPartido } from './partidos'
import { contarPendientes, sincronizar } from './sync'

const DOCE = ['Pablo', 'Juan', 'Tincho', 'Nico', 'Lucho', 'Fede', 'Santi', 'Gonza', 'Mati', 'Rodri', 'Facu', 'Ezequiel']

async function borrarCelular() {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
}

/** Grupo con jugadores cargados; devuelve el grupo y los ids por nombre. */
async function grupoCon(nombres: string[]) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of nombres) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  return { grupo, ids }
}

/** Reparte los nombres: los primeros `enA` al Equipo A y el resto al B. */
function repartir(ids: Record<string, Id>, nombres: string[], enA: number): Record<Id, Equipo> {
  const equipos: Record<Id, Equipo> = {}
  nombres.forEach((n, i) => (equipos[ids[n]] = i < enA ? 'A' : 'B'))
  return equipos
}

/** Cierra un partido a mano (US-07 todavía no existe). */
async function terminar(partido: Partido, terminadoEn = partido.empezadoEn + 60 * 60_000) {
  await db.partidos.update(partido.id, { terminadoEn })
}

let nube: Nube

beforeEach(async () => {
  await borrarCelular()
  nube = crearNube()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('empezarPartido (US-03)', () => {
  it('partido de 5 con 10 presentes: guarda el partido y los 10 jugadores con su equipo', async () => {
    // Dado que tengo 12 jugadores en el grupo y vinieron 10
    const { grupo, ids } = await grupoCon(DOCE)
    const vinieron = DOCE.slice(0, 10)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-01T20:05:00-03:00'))

    // Cuando marco los 10 presentes, elijo "Fútbol 5" y asigno 5 a cada equipo, y empiezo
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: repartir(ids, vinieron, 5),
    })

    // Entonces queda guardado el partido en curso con duración fija de 60 min
    expect(partido).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      grupoId: grupo.id,
      formato: 5,
      duracionMin: 60,
      cambioArqueroMin: 6,
      empezadoEn: new Date('2026-12-01T20:05:00-03:00').getTime(),
      terminadoEn: null,
    })
    expect(await db.partidos.get(partido.id)).toEqual(partido)

    // Y un PartidoJugador por presente, 5 en cada equipo; los 2 que no vinieron no están
    const pjs = await db.partidoJugadores.where('partidoId').equals(partido.id).toArray()
    expect(pjs).toHaveLength(10)
    expect(pjs.filter((pj) => pj.equipo === 'A')).toHaveLength(5)
    expect(pjs.filter((pj) => pj.equipo === 'B')).toHaveLength(5)
    expect(pjs.map((pj) => pj.jugadorId)).not.toContain(ids['Facu'])
    expect(pjs.map((pj) => pj.jugadorId)).not.toContain(ids['Ezequiel'])
    expect(pjs.find((pj) => pj.jugadorId === ids['Pablo'])).toEqual({
      partidoId: partido.id,
      jugadorId: ids['Pablo'],
      equipo: 'A',
    })
  })

  it('encola el partido y cada PartidoJugador (clave partidoId|jugadorId) para subir', async () => {
    // Dado un grupo ya subido (sin pendientes)
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    await db.pendientes.clear()

    // Cuando empiezo un partido 1 contra 1
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
    })

    // Entonces la cola tiene el partido y los dos jugadores del partido
    const pendientes = await db.pendientes.where('grupoId').equals(grupo.id).toArray()
    expect(pendientes.map((p) => [p.entidad, p.clave]).sort()).toEqual(
      [
        ['partido', partido.id],
        ['partidoJugador', claveCompuesta(partido.id, ids['Juan'])],
        ['partidoJugador', claveCompuesta(partido.id, ids['Pedro'])],
      ].sort(),
    )
  })

  it('intervalo de arquero configurado: con 10 min el partido queda con cambio de arquero cada 10 minutos', async () => {
    // Dado que estoy armando el partido
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    // Cuando pongo el cambio de arquero en 10 min y empiezo el partido
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 7,
      cambioArqueroMin: 10,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
    })
    // Entonces el partido queda guardado con cambio de arquero cada 10 minutos
    expect((await db.partidos.get(partido.id))?.cambioArqueroMin).toBe(10)
    expect((await db.partidos.get(partido.id))?.formato).toBe(7)
  })

  it('este celular queda como marcador: golappzo:marcador:<partidoId> = 1', async () => {
    // Dado un grupo
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    // Cuando empiezo el partido
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
    })
    // Entonces este celular es el que marca ese partido
    expect(localStorage.getItem(`golappzo:marcador:${partido.id}`)).toBe('1')
    expect(esteCelularMarca(partido.id)).toBe(true)
  })

  it('no se arman dos partidos a la vez: con uno en curso rechaza con PartidoEnCursoError y no escribe nada', async () => {
    // Dado que hay un partido en curso en el grupo
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const equipos: Record<Id, Equipo> = { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' }
    const primero = await empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos })
    const pendientesAntes = await contarPendientes(grupo.id)

    // Cuando intento empezar otro
    const intento = empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos })

    // Entonces se rechaza, avisando cuál está en curso, y no se guarda nada nuevo
    await expect(intento).rejects.toBeInstanceOf(PartidoEnCursoError)
    const error = (await intento.catch((e: unknown) => e)) as InstanceType<typeof PartidoEnCursoError>
    expect(error.partido.id).toBe(primero.id)
    expect(await db.partidos.count()).toBe(1)
    expect(await db.partidoJugadores.count()).toBe(2)
    expect(await contarPendientes(grupo.id)).toBe(pendientesAntes)
  })

  it('con el partido anterior terminado se puede empezar otro', async () => {
    // Dado un partido terminado
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const equipos: Record<Id, Equipo> = { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' }
    await terminar(await empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos }))
    // Cuando empiezo otro
    const segundo = await empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos })
    // Entonces queda en curso
    expect((await partidoEnCurso(grupo.id))?.id).toBe(segundo.id)
  })

  it('un partido en curso en otro grupo no bloquea', async () => {
    const martes = await grupoCon(['Juan', 'Pedro'])
    const jueves = await crearGrupo('Jueves')
    const a = await agregarJugador(jueves.id, 'Ana')
    const b = await agregarJugador(jueves.id, 'Beto')
    await empezarPartido({
      grupoId: martes.grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [martes.ids['Juan']]: 'A', [martes.ids['Pedro']]: 'B' },
    })
    await expect(
      empezarPartido({ grupoId: jueves.id, formato: 5, cambioArqueroMin: 6, equipos: { [a.id]: 'A', [b.id]: 'B' } }),
    ).resolves.toMatchObject({ grupoId: jueves.id })
  })

  it('rechaza si algún equipo queda vacío o si un jugador no es del grupo, sin escribir nada', async () => {
    // Dado un grupo y un jugador de otro grupo
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const otro = await crearGrupo('Otro')
    const ajeno = await agregarJugador(otro.id, 'Ajeno')

    // Cuando intento empezar con todos en el A, o con un ajeno
    await expect(
      empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'A' } }),
    ).rejects.toThrow()
    await expect(
      empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos: { [ids['Juan']]: 'A', [ajeno.id]: 'B' } }),
    ).rejects.toThrow()

    // Entonces no se guardó ningún partido
    expect(await db.partidos.count()).toBe(0)
    expect(await db.partidoJugadores.count()).toBe(0)
  })

  it('rechaza un cambio de arquero fuera de 1 a 30 min', async () => {
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const equipos: Record<Id, Equipo> = { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' }
    await expect(empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 0, equipos })).rejects.toThrow()
    await expect(empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 31, equipos })).rejects.toThrow()
    expect(await db.partidos.count()).toBe(0)
  })

  it('equipos desparejos: 6 contra 4 se puede empezar igual (el aviso es de la pantalla)', async () => {
    // Dado que asigné 6 jugadores al Equipo A y 4 al B
    const { grupo, ids } = await grupoCon(DOCE)
    // Cuando empiezo
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: repartir(ids, DOCE.slice(0, 10), 6),
    })
    // Entonces empieza el partido con 6 y 4
    const pjs = await db.partidoJugadores.where('partidoId').equals(partido.id).toArray()
    expect(pjs.filter((pj) => pj.equipo === 'A')).toHaveLength(6)
    expect(pjs.filter((pj) => pj.equipo === 'B')).toHaveLength(4)
  })
})

describe('partidoEnCurso y ultimoPartido (US-03)', () => {
  it('intervalo por defecto: sin partidos anteriores no hay último partido ni partido en curso', async () => {
    // Dado que el grupo no tiene partidos anteriores
    const { grupo } = await grupoCon(['Juan'])
    // Entonces no hay de dónde tomar formato e intervalo
    expect(await ultimoPartido(grupo.id)).toBeUndefined()
    expect(await partidoEnCurso(grupo.id)).toBeUndefined()
  })

  it('ultimoPartido es el más reciente por empezadoEn, terminado o no', async () => {
    // Dado dos partidos: uno F5/6 min viejo y uno F7/8 min más nuevo
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const equipos: Record<Id, Equipo> = { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' }
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1_800_000_000_000)
    await terminar(await empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos }))
    vi.setSystemTime(1_800_700_000_000)
    const nuevo = await empezarPartido({ grupoId: grupo.id, formato: 7, cambioArqueroMin: 8, equipos })
    await terminar(nuevo)

    // Entonces el último es el nuevo y no hay ninguno en curso
    expect(await ultimoPartido(grupo.id)).toMatchObject({ id: nuevo.id, formato: 7, cambioArqueroMin: 8 })
    expect(await partidoEnCurso(grupo.id)).toBeUndefined()
  })

  it('app cerrada a mitad del partido: al reabrir, el partido sigue en curso y este celular sigue marcando', async () => {
    // Dado un partido empezado en este celular
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
    })

    // Cuando se cierra la app y se vuelve a abrir (se cierra y reabre IndexedDB)
    db.close()
    await db.open()

    // Entonces el partido sigue en curso, con sus jugadores, y este celular lo marca
    expect(await partidoEnCurso(grupo.id)).toEqual(partido)
    expect(await db.partidoJugadores.where('partidoId').equals(partido.id).count()).toBe(2)
    expect(esteCelularMarca(partido.id)).toBe(true)
  })
})

describe('celular que marca (spec 0.2)', () => {
  it('marcarEsteCelular guarda golappzo:marcador:<partidoId> = 1 y esteCelularMarca lo lee', () => {
    expect(claveMarcador('abc')).toBe('golappzo:marcador:abc')
    expect(esteCelularMarca('abc')).toBe(false)
    marcarEsteCelular('abc')
    expect(localStorage.getItem('golappzo:marcador:abc')).toBe('1')
    expect(esteCelularMarca('abc')).toBe(true)
    expect(esteCelularMarca('otro')).toBe(false)
  })

  // Cambió con US-04: antes "no marca"; ahora hay respaldo en memoria para que el celular que
  // empezó el partido pueda registrar goles aunque localStorage falle (src/datos/marcador.test.ts).
  it('sin localStorage (modo privado) no rompe: no tira error y recuerda en memoria mientras la app está abierta', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    try {
      expect(() => marcarEsteCelular('sin-storage')).not.toThrow()
      expect(esteCelularMarca('sin-storage')).toBe(true)
      expect(esteCelularMarca('otro-sin-storage')).toBe(false)
    } finally {
      getItem.mockRestore()
      setItem.mockRestore()
    }
  })
})

describe('hooks de partido (US-03)', () => {
  it('usePartidoEnCurso: null sin partido y se actualiza solo al empezar uno', async () => {
    // Dado un grupo sin partidos
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const { result } = renderHook(() => usePartidoEnCurso(grupo.id))
    await waitFor(() => expect(result.current).toBeNull())

    // Cuando empiezo un partido
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
    })

    // Entonces el hook lo devuelve; y al terminarlo vuelve a null
    await waitFor(() => expect(result.current).toEqual(partido))
    await terminar(partido)
    await waitFor(() => expect(result.current).toBeNull())
  })

  it('useUltimoPartido: null sin partidos, si no el último', async () => {
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const { result } = renderHook(() => useUltimoPartido(grupo.id))
    await waitFor(() => expect(result.current).toBeNull())
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 7,
      cambioArqueroMin: 9,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
    })
    await waitFor(() => expect(result.current).toEqual(partido))
  })
})

describe('invitados (US-02)', () => {
  it('viene "el primo de Juan": se guarda como invitado del grupo y queda en la cola', async () => {
    // Dado que estoy armando el partido
    const { grupo } = await grupoCon(['Juan'])
    await db.pendientes.clear()
    // Cuando agrego "Primo de Juan" como invitado
    const primo = await agregarJugador(grupo.id, 'Primo de Juan', { invitado: true })
    // Entonces queda en el grupo, marcado como invitado, y pendiente de subir
    expect(primo.invitado).toBe(true)
    expect((await listarJugadores(grupo.id)).map((j) => j.nombre)).toContain('Primo de Juan')
    expect(await db.pendientes.where('grupoId').equals(grupo.id).toArray()).toEqual([
      expect.objectContaining({ entidad: 'jugador', clave: primo.id }),
    ])
  })

  it('dos jugadores con el mismo nombre: un invitado "juan" choca con el habitual "Juan"', async () => {
    const { grupo } = await grupoCon(['Juan'])
    await expect(agregarJugador(grupo.id, ' juan ', { invitado: true })).rejects.toBeInstanceOf(JugadorRepetidoError)
  })

  it('invitado sin señal: el invitado y el partido se suben cuando vuelve la señal', async () => {
    // Dado que no tengo internet (el grupo ya estaba en la nube)
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro', 'Tincho'])
    expect((await sincronizar(grupo.id, { fetch: nube.fetch })).ok).toBe(true)

    // Cuando agrego un invitado y empiezo el partido
    const primo = await agregarJugador(grupo.id, 'Primo de Juan', { invitado: true })
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B', [ids['Tincho']]: 'A', [primo.id]: 'B' },
    })
    const sinSenal = await sincronizar(grupo.id, { fetch: fetchSinSenal })

    // Entonces no se pierde nada mientras no hay señal
    expect(sinSenal.ok).toBe(false)
    expect(await contarPendientes(grupo.id)).toBe(1 + 1 + 4) // invitado + partido + 4 partidoJugadores
    expect(partidosEnLaNube(nube, grupo.id)).toHaveLength(0)

    // Y cuando vuelve la señal se suben el invitado, el partido y los equipos
    const conSenal = await sincronizar(grupo.id, { fetch: nube.fetch })
    expect(conSenal.ok).toBe(true)
    expect(await contarPendientes(grupo.id)).toBe(0)
    expect(jugadoresEnLaNube(nube, grupo.id)).toContainEqual({ nombre: 'Primo de Juan', invitado: 1 })
    expect(partidosEnLaNube(nube, grupo.id)).toEqual([
      { id: partido.id, formato: 5, duracion_min: 60, cambio_arquero_min: 6, terminado_en: null },
    ])
    expect(partidoJugadoresEnLaNube(nube, partido.id)).toContainEqual({ jugador_id: primo.id, equipo: 'B' })
    expect(partidoJugadoresEnLaNube(nube, partido.id)).toHaveLength(4)

    // Y el lote que viajó respeta el contrato (solo campos de shared/tipos)
    const ultimoPost = nube.pedidos.filter((p) => p.metodo === 'POST').at(-1)!.cuerpo as LoteSync
    expect(ultimoPost.partidos).toEqual([partido])
    expect(ultimoPost.partidoJugadores).toHaveLength(4)
  })
})
