// US-04 (#4), US-05 (#5) y US-09 (#9): goles, deshacer y asistencias en el celular
// (IndexedDB + cola de subida) y su subida a la nube (Worker real sobre D1 en memoria).
//
// Interfaz esperada (src/datos/eventos.ts):
//   class EventoInvalidoError extends Error
//   registrarGol(partidoId, jugadorId): Promise<Evento>
//   deshacerUltimoGol(partidoId): Promise<Evento | null>   // el evento 'deshacer' o null si no hay goles vivos
//   registrarAsistencia(golId, jugadorId): Promise<Evento>
// Hooks (src/datos/hooks.ts): useEventos(partidoId), useMarcador(partidoId).
import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Evento, Id, LoteSync, Partido } from '../../shared/tipos'
import { asistenciasPorJugador, golesPorJugador } from '../../shared/marcador'
import { crearNube, eventosEnLaNube, fetchSinSenal, type Nube } from '../../tests/unit/nube'
import { db } from './db'
import { EventoInvalidoError, deshacerUltimoGol, registrarAsistencia, registrarGol } from './eventos'
import { agregarJugador, crearGrupo } from './grupos'
import { useEventos, useMarcador } from './hooks'
import { empezarPartido } from './partidos'
import { contarPendientes, sincronizar } from './sync'

const EMPEZO = new Date('2026-12-01T20:00:00-03:00').getTime()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

let nube: Nube

async function borrarCelular() {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
}

/**
 * Partido en curso empezado a las 20:00 con Juan, Tincho y Lucho en el A y Pedro y Nico en
 * el B. El reloj (solo Date) queda falso para controlar minutoMs y creadoEn.
 */
async function partidoEnJuego(equipos: Record<string, Equipo> = { Juan: 'A', Tincho: 'A', Lucho: 'A', Pedro: 'B', Nico: 'B' }) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of [...Object.keys(equipos), 'Fede']) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(EMPEZO)
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin: 6,
    equipos: Object.fromEntries(Object.entries(equipos).map(([n, e]) => [ids[n], e])),
  })
  return { grupo, ids, partido }
}

/** Avanza el reloj falso `ms` (solo Date: no hay timers en juego en estos tests). */
function pasan(ms: number) {
  vi.setSystemTime(Date.now() + ms)
}

const minutos = (m: number, s = 0) => (m * 60 + s) * 1000

async function eventosLocales(partidoId: Id): Promise<Evento[]> {
  return db.eventos.where('[partidoId+creadoEn]').between([partidoId, -Infinity], [partidoId, Infinity]).toArray()
}

async function pendientesDeEventos(grupoId: Id) {
  return (await db.pendientes.where('grupoId').equals(grupoId).toArray()).filter((p) => p.entidad === 'evento')
}

async function terminar(partido: Partido) {
  await db.partidos.update(partido.id, { terminadoEn: Date.now() })
}

beforeEach(async () => {
  await borrarCelular()
  nube = crearNube()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('registrarGol (US-04)', () => {
  it('Juan (Equipo A) mete un gol: se guarda un evento gol con el minuto de juego y queda en la cola de subida', async () => {
    // Dado que el partido está en curso desde las 20:00
    const { grupo, ids, partido } = await partidoEnJuego()
    pasan(minutos(23, 41))

    // Cuando toco el botón de Juan
    const evento = await registrarGol(partido.id, ids['Juan'])

    // Entonces queda el gol con el tiempo de juego y la hora del toque
    expect(evento).toEqual({
      id: expect.stringMatching(UUID),
      partidoId: partido.id,
      tipo: 'gol',
      jugadorId: ids['Juan'],
      eventoRef: null,
      minutoMs: minutos(23, 41),
      creadoEn: EMPEZO + minutos(23, 41),
    })
    expect(await db.eventos.get(evento.id)).toEqual(evento)
    // Y queda pendiente de subir (una fila de la cola por evento)
    expect(await pendientesDeEventos(grupo.id)).toEqual([
      expect.objectContaining({ grupoId: grupo.id, entidad: 'evento', clave: evento.id }),
    ])
  })

  it('dos goles seguidos: cada toque es un evento nuevo con su propio id', async () => {
    const { grupo, ids, partido } = await partidoEnJuego()
    pasan(1000)
    const deJuan = await registrarGol(partido.id, ids['Juan'])
    pasan(1000)
    const dePedro = await registrarGol(partido.id, ids['Pedro'])
    expect(deJuan.id).not.toBe(dePedro.id)
    expect((await eventosLocales(partido.id)).map((e) => e.jugadorId)).toEqual([ids['Juan'], ids['Pedro']])
    expect(await pendientesDeEventos(grupo.id)).toHaveLength(2)
  })

  it('con el partido terminado no se registra el gol (y no se escribe nada)', async () => {
    const { grupo, ids, partido } = await partidoEnJuego()
    await terminar(partido)
    const pendientes = await contarPendientes(grupo.id)
    await expect(registrarGol(partido.id, ids['Juan'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await eventosLocales(partido.id)).toEqual([])
    expect(await contarPendientes(grupo.id)).toBe(pendientes)
  })

  it('un jugador que no juega este partido no puede hacer gol (y no se escribe nada)', async () => {
    const { grupo, ids, partido } = await partidoEnJuego()
    const pendientes = await contarPendientes(grupo.id)
    // Fede es del grupo pero no vino
    await expect(registrarGol(partido.id, ids['Fede'])).rejects.toBeInstanceOf(EventoInvalidoError)
    await expect(registrarGol(partido.id, 'jugador-que-no-existe')).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await eventosLocales(partido.id)).toEqual([])
    expect(await contarPendientes(grupo.id)).toBe(pendientes)
  })

  it('un partido que no está en el celular no acepta goles', async () => {
    const { ids } = await partidoEnJuego()
    await expect(registrarGol(crypto.randomUUID(), ids['Juan'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await db.eventos.count()).toBe(0)
  })

  it('gol sin señal: el gol queda en el celular y se sube cuando vuelve la señal', async () => {
    // Dado que el partido ya estaba en la nube y no hay internet
    const { grupo, ids, partido } = await partidoEnJuego()
    expect((await sincronizar(grupo.id, { fetch: nube.fetch })).ok).toBe(true)

    // Cuando toco el botón de Juan
    pasan(minutos(5))
    const evento = await registrarGol(partido.id, ids['Juan'])
    const sinSenal = await sincronizar(grupo.id, { fetch: fetchSinSenal })

    // Entonces el gol no se pierde mientras no hay señal
    expect(sinSenal.ok).toBe(false)
    expect(await db.eventos.get(evento.id)).toEqual(evento)
    expect(await contarPendientes(grupo.id)).toBe(1)
    expect(eventosEnLaNube(nube, partido.id)).toEqual([])

    // Y cuando vuelve la señal se sube tal cual
    expect((await sincronizar(grupo.id, { fetch: nube.fetch })).ok).toBe(true)
    expect(await contarPendientes(grupo.id)).toBe(0)
    expect(eventosEnLaNube(nube, partido.id)).toEqual([
      { id: evento.id, tipo: 'gol', jugador_id: ids['Juan'], evento_ref: null, minuto_ms: minutos(5) },
    ])
    const ultimoPost = nube.pedidos.filter((p) => p.metodo === 'POST').at(-1)!.cuerpo as LoteSync
    expect(ultimoPost.eventos).toEqual([evento])
  })
})

describe('deshacerUltimoGol (US-05)', () => {
  it('se tocó a Pedro en vez de a Juan: agrega un deshacer que apunta al gol de Pedro, sin borrar nada', async () => {
    // Dado que el último gol se registró a nombre de Pedro por error
    const { grupo, ids, partido } = await partidoEnJuego()
    pasan(1000)
    const deJuan = await registrarGol(partido.id, ids['Juan'])
    pasan(1000)
    const dePedro = await registrarGol(partido.id, ids['Pedro'])
    pasan(minutos(1))

    // Cuando toco "Deshacer gol de Pedro"
    const anulacion = await deshacerUltimoGol(partido.id)

    // Entonces queda un evento deshacer que refiere al gol de Pedro (sin pedir confirmación)
    expect(anulacion).toEqual({
      id: expect.stringMatching(UUID),
      partidoId: partido.id,
      tipo: 'deshacer',
      jugadorId: null,
      eventoRef: dePedro.id,
      minutoMs: 2000 + minutos(1),
      creadoEn: EMPEZO + 2000 + minutos(1),
    })
    // Y no se borra nada: los dos goles siguen en IndexedDB
    expect(await eventosLocales(partido.id)).toEqual([deJuan, dePedro, anulacion])
    expect((await pendientesDeEventos(grupo.id)).map((p) => p.clave)).toEqual([deJuan.id, dePedro.id, anulacion!.id])
  })

  it('deshacer dos veces: el segundo toque anula el gol vivo anterior', async () => {
    // Dado que van goles de Juan y después de Pedro
    const { ids, partido } = await partidoEnJuego()
    pasan(1000)
    const deJuan = await registrarGol(partido.id, ids['Juan'])
    pasan(1000)
    const dePedro = await registrarGol(partido.id, ids['Pedro'])

    // Cuando toco "Deshacer" dos veces
    pasan(1000)
    const primero = await deshacerUltimoGol(partido.id)
    pasan(1000)
    const segundo = await deshacerUltimoGol(partido.id)

    // Entonces se anulan los dos, del último hacia atrás
    expect(primero?.eventoRef).toBe(dePedro.id)
    expect(segundo?.eventoRef).toBe(deJuan.id)
  })

  it('nada para deshacer: con 0–0 no escribe nada y devuelve null', async () => {
    // Dado que el partido va 0–0
    const { grupo, partido } = await partidoEnJuego()
    const pendientes = await contarPendientes(grupo.id)
    // Entonces deshacer no hace nada
    expect(await deshacerUltimoGol(partido.id)).toBeNull()
    expect(await eventosLocales(partido.id)).toEqual([])
    expect(await contarPendientes(grupo.id)).toBe(pendientes)
  })

  it('después de anular todos los goles ya no hay nada para deshacer', async () => {
    const { ids, partido } = await partidoEnJuego()
    pasan(1000)
    await registrarGol(partido.id, ids['Juan'])
    pasan(1000)
    expect(await deshacerUltimoGol(partido.id)).not.toBeNull()
    pasan(1000)
    expect(await deshacerUltimoGol(partido.id)).toBeNull()
    expect(await db.eventos.count()).toBe(2)
  })

  it('deshacer anula también la asistencia: Juan pierde el gol y Tincho la asistencia', async () => {
    // Dado que el último gol fue de Juan con asistencia de Tincho
    const { ids, partido } = await partidoEnJuego()
    pasan(1000)
    const gol = await registrarGol(partido.id, ids['Juan'])
    await registrarAsistencia(gol.id, ids['Tincho'])
    expect(asistenciasPorJugador(await eventosLocales(partido.id))).toEqual({ [ids['Tincho']]: 1 })

    // Cuando toco "Deshacer"
    pasan(1000)
    const anulacion = await deshacerUltimoGol(partido.id)

    // Entonces el deshacer apunta al gol y la asistencia cae con él
    expect(anulacion?.eventoRef).toBe(gol.id)
    const eventos = await eventosLocales(partido.id)
    expect(eventos).toHaveLength(3)
    expect(golesPorJugador(eventos)).toEqual({})
    expect(asistenciasPorJugador(eventos)).toEqual({})
  })
})

describe('registrarAsistencia (US-09)', () => {
  it('Pedro asiste a Juan: se guarda la asistencia apuntando al gol y queda en la cola', async () => {
    // Dado que acabo de tocar el botón de Juan y el gol ya se registró (Pedro es su compañero acá)
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'A', Nico: 'B' })
    pasan(minutos(10))
    const gol = await registrarGol(partido.id, ids['Juan'])

    // Cuando toco a Pedro
    pasan(2000)
    const asistencia = await registrarAsistencia(gol.id, ids['Pedro'])

    // Entonces Pedro suma una asistencia (un evento que refiere al gol)
    expect(asistencia).toEqual({
      id: expect.stringMatching(UUID),
      partidoId: partido.id,
      tipo: 'asistencia',
      jugadorId: ids['Pedro'],
      eventoRef: gol.id,
      minutoMs: minutos(10) + 2000,
      creadoEn: EMPEZO + minutos(10) + 2000,
    })
    expect(await db.eventos.get(asistencia.id)).toEqual(asistencia)
    expect((await pendientesDeEventos(grupo.id)).map((p) => p.clave)).toEqual([gol.id, asistencia.id])
  })

  it('solo compañeros de equipo: un jugador del Equipo B no puede asistir a Juan', async () => {
    const { grupo, ids, partido } = await partidoEnJuego()
    const gol = await registrarGol(partido.id, ids['Juan'])
    const pendientes = await contarPendientes(grupo.id)
    await expect(registrarAsistencia(gol.id, ids['Pedro'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await contarPendientes(grupo.id)).toBe(pendientes)
    expect(await db.eventos.count()).toBe(1)
  })

  it('solo compañeros de equipo: Juan no se puede asistir a sí mismo', async () => {
    const { ids, partido } = await partidoEnJuego()
    const gol = await registrarGol(partido.id, ids['Juan'])
    await expect(registrarAsistencia(gol.id, ids['Juan'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await db.eventos.count()).toBe(1)
  })

  it('un jugador que no juega el partido no puede asistir', async () => {
    const { ids, partido } = await partidoEnJuego()
    const gol = await registrarGol(partido.id, ids['Juan'])
    await expect(registrarAsistencia(gol.id, ids['Fede'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await db.eventos.count()).toBe(1)
  })

  it('un gol tiene a lo sumo una asistencia', async () => {
    const { ids, partido } = await partidoEnJuego()
    const gol = await registrarGol(partido.id, ids['Juan'])
    await registrarAsistencia(gol.id, ids['Tincho'])
    await expect(registrarAsistencia(gol.id, ids['Lucho'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await db.eventos.count()).toBe(2)
  })

  it('no se puede asistir a un gol deshecho', async () => {
    const { ids, partido } = await partidoEnJuego()
    pasan(1000)
    const gol = await registrarGol(partido.id, ids['Juan'])
    pasan(1000)
    await deshacerUltimoGol(partido.id)
    await expect(registrarAsistencia(gol.id, ids['Tincho'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await db.eventos.count()).toBe(2)
  })

  it('solo se asiste a un gol que existe', async () => {
    const { ids, partido } = await partidoEnJuego()
    const gol = await registrarGol(partido.id, ids['Juan'])
    const asistencia = await registrarAsistencia(gol.id, ids['Tincho'])
    await expect(registrarAsistencia(crypto.randomUUID(), ids['Tincho'])).rejects.toBeInstanceOf(EventoInvalidoError)
    // Una asistencia no es un gol: no se le puede "asistir"
    await expect(registrarAsistencia(asistencia.id, ids['Lucho'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await db.eventos.count()).toBe(2)
  })
})

describe('subida de goles, asistencias y deshacer (sync)', () => {
  it('gol con asistencia y un deshacer viajan en el lote y la nube los acepta', async () => {
    const { grupo, ids, partido } = await partidoEnJuego()
    pasan(1000)
    const gol = await registrarGol(partido.id, ids['Juan'])
    const asistencia = await registrarAsistencia(gol.id, ids['Tincho'])
    pasan(1000)
    const otro = await registrarGol(partido.id, ids['Pedro'])
    pasan(1000)
    const anulacion = await deshacerUltimoGol(partido.id)

    const r = await sincronizar(grupo.id, { fetch: nube.fetch })
    expect(r.ok).toBe(true)
    expect(await contarPendientes(grupo.id)).toBe(0)
    expect(eventosEnLaNube(nube, partido.id).map((e) => [e.id, e.tipo, e.evento_ref])).toEqual([
      [gol.id, 'gol', null],
      [asistencia.id, 'asistencia', gol.id],
      [otro.id, 'gol', null],
      [anulacion!.id, 'deshacer', otro.id],
    ])
  })

  it('la asistencia sube aunque su gol ya se haya subido en otro lote', async () => {
    const { grupo, ids, partido } = await partidoEnJuego()
    const gol = await registrarGol(partido.id, ids['Juan'])
    expect((await sincronizar(grupo.id, { fetch: nube.fetch })).ok).toBe(true)
    const asistencia = await registrarAsistencia(gol.id, ids['Tincho'])
    expect((await sincronizar(grupo.id, { fetch: nube.fetch })).ok).toBe(true)
    expect(eventosEnLaNube(nube, partido.id).map((e) => e.id)).toEqual([gol.id, asistencia.id])
  })
})

describe('hooks de eventos', () => {
  it('useEventos: [] sin eventos y se actualiza solo con cada gol, en orden de creación', async () => {
    const { ids, partido } = await partidoEnJuego()
    const { result } = renderHook(() => useEventos(partido.id))
    await waitFor(() => expect(result.current).toEqual([]))

    pasan(1000)
    const g1 = await registrarGol(partido.id, ids['Pedro'])
    pasan(1000)
    const g2 = await registrarGol(partido.id, ids['Juan'])
    await waitFor(() => expect(result.current).toEqual([g1, g2]))
  })

  it('useEventos: solo los del partido pedido', async () => {
    const { ids, partido } = await partidoEnJuego()
    await registrarGol(partido.id, ids['Juan'])
    await db.eventos.add({
      id: crypto.randomUUID(),
      partidoId: crypto.randomUUID(),
      tipo: 'gol',
      jugadorId: ids['Juan'],
      eventoRef: null,
      minutoMs: 0,
      creadoEn: Date.now(),
    })
    const { result } = renderHook(() => useEventos(partido.id))
    await waitFor(() => expect(result.current).toHaveLength(1))
  })

  it('partido sin goles: useMarcador da 0 – 0', async () => {
    const { partido } = await partidoEnJuego()
    const { result } = renderHook(() => useMarcador(partido.id))
    await waitFor(() => expect(result.current).toEqual({ A: 0, B: 0 }))
  })

  it('useMarcador: suma goles al equipo de cada jugador y resta los deshechos, reactivo', async () => {
    // Dado que el partido va 2–1 a favor del Equipo A
    const { ids, partido } = await partidoEnJuego()
    pasan(1000)
    await registrarGol(partido.id, ids['Juan'])
    pasan(1000)
    await registrarGol(partido.id, ids['Pedro'])
    pasan(1000)
    await registrarGol(partido.id, ids['Tincho'])
    const { result } = renderHook(() => useMarcador(partido.id))
    await waitFor(() => expect(result.current).toEqual({ A: 2, B: 1 }))

    // Cuando Juan hace un gol el marcador pasa a 3–1
    pasan(1000)
    await act(() => registrarGol(partido.id, ids['Juan']))
    await waitFor(() => expect(result.current).toEqual({ A: 3, B: 1 }))

    // Y si se deshace vuelve a 2–1
    pasan(1000)
    await act(() => deshacerUltimoGol(partido.id))
    await waitFor(() => expect(result.current).toEqual({ A: 2, B: 1 }))
  })

  it('app cerrada a mitad del partido: el marcador se reconstruye desde IndexedDB', async () => {
    const { ids, partido } = await partidoEnJuego()
    pasan(1000)
    await registrarGol(partido.id, ids['Juan'])
    pasan(1000)
    await registrarGol(partido.id, ids['Nico'])
    // Se cierra la app (se desmonta todo) y se vuelve a abrir
    const primera = renderHook(() => useMarcador(partido.id))
    await waitFor(() => expect(primera.result.current).toEqual({ A: 1, B: 1 }))
    primera.unmount()
    const segunda = renderHook(() => useMarcador(partido.id))
    await waitFor(() => expect(segunda.result.current).toEqual({ A: 1, B: 1 }))
  })
})
