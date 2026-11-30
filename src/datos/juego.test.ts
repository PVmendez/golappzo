// Soporte de datos del Juego (spec 0.4 y 0.6): intervalo de sync de 10 s sin duplicar loops,
// refresco "Solo mirar", "Tomar el marcador" y el estado derivado de los eventos.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { crearNube, type Nube } from '../../tests/unit/nube'
import { db } from './db'
import { registrarAsistencia, registrarGol } from './eventos'
import { agregarJugador, crearGrupo } from './grupos'
import { useEstadoJuego, useIntervaloSync, useRefrescoGrupo } from './hooks'
import { tomarMarcador, useEsteCelularMarca } from './marcador'
import { empezarPartido } from './partidos'
import { iniciarSincronizacion, intervaloPreferido, preferirIntervaloSync } from './sincronizacion'
import { sincronizar } from './sync'

let nube: Nube

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function partidoEnLaNube() {
  const grupo = await crearGrupo('Martes')
  const juan = await agregarJugador(grupo.id, 'Juan')
  const tincho = await agregarJugador(grupo.id, 'Tincho')
  const pedro = await agregarJugador(grupo.id, 'Pedro')
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin: 6,
    equipos: { [juan.id]: 'A', [tincho.id]: 'A', [pedro.id]: 'B' },
  })
  expect((await sincronizar(grupo.id, { fetch: nube.fetch })).ok).toBe(true)
  return { grupo, juan, tincho, pedro, partido }
}

const gets = () => nube.pedidos.filter((p) => p.metodo === 'GET').length

describe('intervalo preferido de sincronización', () => {
  it('registra el menor intervalo por grupo y lo suelta al desmontar', () => {
    expect(intervaloPreferido('g1')).toBeUndefined()
    const soltarA = preferirIntervaloSync('g1', 10_000)
    const soltarB = preferirIntervaloSync('g1', 20_000)
    expect(intervaloPreferido('g1')).toBe(10_000)
    expect(intervaloPreferido('g2')).toBeUndefined()
    soltarA()
    expect(intervaloPreferido('g1')).toBe(20_000)
    soltarB()
    expect(intervaloPreferido('g1')).toBeUndefined()
  })

  it('useIntervaloSync acelera el loop del grupo que ya corre, sin levantar otro', async () => {
    const grupo = await crearGrupo('Martes')
    let posts = 0
    const sinSenal = (async () => {
      posts += 1
      throw new TypeError('Failed to fetch')
    }) as typeof fetch
    // Loop de CargaGrupo con un intervalo largo: solo el intento inicial.
    const parar = iniciarSincronizacion(grupo.id, { fetch: sinSenal, intervaloMs: 60_000 })
    try {
      await waitFor(() => expect(posts).toBe(1))
      // El Juego pide un intervalo corto: el mismo loop reintenta seguido.
      const juego = renderHook(() => useIntervaloSync(grupo.id, 30))
      await waitFor(() => expect(posts).toBeGreaterThanOrEqual(4))
      juego.unmount()
      const despues = posts
      await new Promise((r) => setTimeout(r, 150))
      expect(posts - despues).toBeLessThanOrEqual(1)
    } finally {
      parar()
    }
  })
})

describe('useRefrescoGrupo (Solo mirar)', () => {
  it('baja el grupo periódicamente y trae los goles que marca otro celular', async () => {
    const { grupo, juan, partido } = await partidoEnLaNube()
    // Otro celular marcó un gol y lo subió; este celular todavía no lo tiene
    const gol = await registrarGol(partido.id, juan.id)
    expect((await sincronizar(grupo.id, { fetch: nube.fetch })).ok).toBe(true)
    await db.eventos.clear()
    localStorage.clear() // este celular no marca

    const { result } = renderHook(() =>
      useRefrescoGrupo(grupo.id, { intervaloMs: 30, partidoId: partido.id, fetch: nube.fetch }),
    )
    await waitFor(() => expect(result.current.actualizadoEn).not.toBeNull())
    expect(await db.eventos.get(gol.id)).toEqual(gol)
    await waitFor(() => expect(gets()).toBeGreaterThanOrEqual(3))
  })

  it('no refresca mientras este celular marca el partido y se detiene al tomar el marcador', async () => {
    const { grupo, partido } = await partidoEnLaNube()
    localStorage.clear()
    const { result } = renderHook(() =>
      useRefrescoGrupo(grupo.id, { intervaloMs: 30, partidoId: partido.id, fetch: nube.fetch }),
    )
    await waitFor(() => expect(result.current.actualizadoEn).not.toBeNull())
    act(() => tomarMarcador(partido.id))
    const antes = gets()
    await new Promise((r) => setTimeout(r, 150))
    expect(gets() - antes).toBeLessThanOrEqual(1)
  })

  it('activo: false no pide nada', async () => {
    const { grupo } = await partidoEnLaNube()
    renderHook(() => useRefrescoGrupo(grupo.id, { intervaloMs: 30, activo: false, fetch: nube.fetch }))
    await new Promise((r) => setTimeout(r, 100))
    expect(gets()).toBe(0)
  })
})

describe('tomarMarcador', () => {
  it('este celular pasa a marcar (reactivo)', () => {
    const { result } = renderHook(() => useEsteCelularMarca('partido-ajeno'))
    expect(result.current).toBe(false)
    act(() => tomarMarcador('partido-ajeno'))
    expect(result.current).toBe(true)
  })
})

describe('useEstadoJuego', () => {
  it('marcador, contadores y último gol para "Deshacer gol de <nombre>"', async () => {
    const { juan, tincho, pedro, partido } = await partidoEnLaNube()
    const { result } = renderHook(() => useEstadoJuego(partido.id))
    await waitFor(() =>
      expect(result.current).toEqual({ marcador: { A: 0, B: 0 }, goles: {}, asistencias: {}, ultimoGol: null }),
    )
    const g1 = await registrarGol(partido.id, juan.id)
    await registrarAsistencia(g1.id, tincho.id)
    const g2 = await registrarGol(partido.id, pedro.id)
    await waitFor(() =>
      expect(result.current).toEqual({
        marcador: { A: 1, B: 1 },
        goles: { [juan.id]: 1, [pedro.id]: 1 },
        asistencias: { [tincho.id]: 1 },
        ultimoGol: g2,
      }),
    )
  })
})
