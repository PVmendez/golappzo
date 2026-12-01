// US-08 (#8) hooks de estadísticas sobre IndexedDB, y la carrera descargarGrupo/sincronizar
// que contaba dos veces una ★ propia (review de US-11).
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id } from '../../shared/tipos'
import { crearNube, type Nube } from '../../tests/unit/nube'
import { db } from './db'
import { registrarAsistencia, registrarGol } from './eventos'
import { agregarJugador, crearGrupo } from './grupos'
import { useEstadisticas, useHistorialPartidos } from './hooks'
import { empezarPartido, terminarPartido } from './partidos'
import { estrellasDelGrupo, puntuar } from './puntuaciones'
import { descargarGrupo, sincronizar } from './sync'

const EMPEZO = new Date('2026-12-01T20:05:00-03:00').getTime()
const TERMINO = EMPEZO + 60 * 60_000
const HORA = 60 * 60_000

let nube: Nube

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
})

afterEach(() => {
  vi.useRealTimers()
})

async function grupoConJugadores() {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of ['Juan', 'Tincho', 'Pedro', 'Nico', 'Fede']) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  return { grupo, ids }
}

async function partidoTerminado() {
  const { grupo, ids } = await grupoConJugadores()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(EMPEZO)
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin: 6,
    equipos: { [ids['Juan']]: 'A', [ids['Tincho']]: 'B', [ids['Pedro']]: 'A', [ids['Nico']]: 'B' },
  })
  vi.setSystemTime(TERMINO)
  await terminarPartido(partido.id)
  vi.setSystemTime(TERMINO + HORA)
  return { grupo, ids, partido }
}

describe('carrera descargarGrupo / sincronizar con puntuaciones', () => {
  it('una puntuación que se sube durante el GET no se cuenta dos veces', async () => {
    const { grupo, ids, partido } = await partidoTerminado()
    await sincronizar(grupo.id, { fetch: nube.fetch })
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)

    // El GET sale antes de que la puntuación esté subida, pero la nube responde después de
    // que el sincronizar la confirmó (así la nube ya la cuenta en los agregados).
    const fetchLento = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET' && !(entrada instanceof Request)) {
        await sincronizar(grupo.id, { fetch: nube.fetch })
      }
      return nube.fetch(entrada, init)
    }) as typeof fetch

    expect(await descargarGrupo(grupo.id, { fetch: fetchLento })).toBe('ok')
    expect((await estrellasDelGrupo(grupo.id))[ids['Pedro']]).toEqual({ cantidad: 1, suma: 4 })

    // Y el próximo GET deja los agregados al día
    expect(await descargarGrupo(grupo.id, { fetch: nube.fetch })).toBe('ok')
    expect((await db.estrellas.get(grupo.id))?.jugadores).toEqual([{ jugadorId: ids['Pedro'], cantidad: 1, suma: 4 }])
    expect((await estrellasDelGrupo(grupo.id))[ids['Pedro']]).toEqual({ cantidad: 1, suma: 4 })
  })

  it('descargarGrupo espera el sincronizar en curso antes de leer las propias subidas', async () => {
    const { grupo, ids, partido } = await partidoTerminado()
    await sincronizar(grupo.id, { fetch: nube.fetch })
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 5)

    let soltar!: () => void
    const freno = new Promise<void>((r) => (soltar = r))
    const postLento = (async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const r = await nube.fetch(entrada, init) // la nube ya la guardó...
      await freno // ...pero el celular todavía no se enteró
      return r
    }) as typeof fetch

    const subida = sincronizar(grupo.id, { fetch: postLento })
    const descarga = descargarGrupo(grupo.id, { fetch: nube.fetch })
    await new Promise((r) => setTimeout(r, 10))
    soltar()
    expect((await subida).ok).toBe(true)
    expect(await descarga).toBe('ok')

    // La descarga esperó: los agregados nuevos quedaron guardados con la propia como incluida
    const guardadas = await db.estrellas.get(grupo.id)
    expect(guardadas?.jugadores).toEqual([{ jugadorId: ids['Pedro'], cantidad: 1, suma: 5 }])
    expect(guardadas?.propiasIncluidas).toHaveLength(1)
    expect((await estrellasDelGrupo(grupo.id))[ids['Pedro']]).toEqual({ cantidad: 1, suma: 5 })
  })
})

describe('useEstadisticas / useHistorialPartidos (US-08)', () => {
  it('tabla e historial desde IndexedDB, sin el partido en curso, reactivos', async () => {
    const { grupo, ids } = await grupoConJugadores()
    const equipos = { [ids['Juan']]: 'A', [ids['Tincho']]: 'A', [ids['Pedro']]: 'B', [ids['Nico']]: 'B' } as const

    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(EMPEZO)
    const p1 = await empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos })
    vi.setSystemTime(EMPEZO + 60_000)
    const g = await registrarGol(p1.id, ids['Juan'])
    vi.setSystemTime(EMPEZO + 70_000)
    await registrarAsistencia(g.id, ids['Tincho'])
    vi.setSystemTime(EMPEZO + 120_000)
    await registrarGol(p1.id, ids['Pedro'])
    vi.setSystemTime(EMPEZO + 180_000)
    await registrarGol(p1.id, ids['Juan'])
    vi.setSystemTime(TERMINO)
    await terminarPartido(p1.id)

    vi.setSystemTime(TERMINO + 7 * 24 * HORA)
    const p2 = await empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos })
    vi.setSystemTime(TERMINO + 7 * 24 * HORA + 60_000)
    await registrarGol(p2.id, ids['Nico'])
    vi.useRealTimers()

    const est = renderHook(() => useEstadisticas(grupo.id))
    const hist = renderHook(() => useHistorialPartidos(grupo.id))
    await waitFor(() => expect(est.result.current).toHaveLength(4))
    expect(est.result.current?.map((f) => [f.nombre, f.pj, f.goles, f.asistencias])).toEqual([
      ['Juan', 1, 2, 0],
      ['Pedro', 1, 1, 0],
      ['Tincho', 1, 0, 1],
      ['Nico', 1, 0, 0],
    ])
    await waitFor(() => expect(hist.result.current).toHaveLength(1))
    expect(hist.result.current?.[0]).toMatchObject({
      partido: { id: p1.id },
      marcador: { A: 2, B: 1 },
      goles: [
        { nombre: 'Juan', goles: 2, equipo: 'A' },
        { nombre: 'Pedro', goles: 1, equipo: 'B' },
      ],
    })

    // Al terminar el segundo, aparece primero en el historial y suma a Nico
    await terminarPartido(p2.id)
    await waitFor(() => expect(hist.result.current).toHaveLength(2))
    expect(hist.result.current?.map((r) => r.partido.id)).toEqual([p2.id, p1.id])
    await waitFor(() => expect(est.result.current?.find((f) => f.jugadorId === ids['Nico'])).toMatchObject({ pj: 2, goles: 1 }))
  })

  it('sin grupo o sin partidos terminados devuelve []', async () => {
    const { grupo } = await grupoConJugadores()
    const est = renderHook(() => useEstadisticas(grupo.id))
    const hist = renderHook(() => useHistorialPartidos(undefined))
    await waitFor(() => expect(est.result.current).toEqual([]))
    await waitFor(() => expect(hist.result.current).toEqual([]))
  })
})
