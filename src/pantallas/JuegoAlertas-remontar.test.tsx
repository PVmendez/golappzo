// US-06 (#6) y US-10 (#10): las alertas ya avisadas no se repiten al volver a montar el Juego
// (volver del hub, recargar, reabrir la app dentro de los 60 s), y el audio se reintenta
// desbloquear en cada toque hasta que queda habilitado.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Partido } from '../../shared/tipos'
import { crearNube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { claveMarcador } from '../datos/marcador'
import { claveAlertas, guardarAlertasAvisadas, leerAlertasAvisadas } from '../logica/alertasGuardadas'
import { rutas } from '../rutas'

const sonido = vi.hoisted(() => ({ sonarAlerta: vi.fn(), desbloquearAudio: vi.fn(async () => true) }))
vi.mock('../logica/sonido', () => sonido)

const MIN = 60_000
const SEG = 1000

function relojFalso() {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    shouldAdvanceTime: true,
  })
}

async function avanzar(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

async function partidoEnCurso(haceMs: number) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const juan = await agregarJugador(grupo.id, 'Juan')
  const pedro = await agregarJugador(grupo.id, 'Pedro')
  const partido: Partido = {
    id: crypto.randomUUID(),
    grupoId: grupo.id,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: Date.now() - haceMs,
    terminadoEn: null,
  }
  await db.partidos.add(partido)
  await db.partidoJugadores.bulkAdd([
    { partidoId: partido.id, jugadorId: juan.id, equipo: 'A' },
    { partidoId: partido.id, jugadorId: pedro.id, equipo: 'B' },
  ])
  localStorage.setItem(claveMarcador(partido.id), '1')
  return `/g/${grupo.id}/partido/${partido.id}`
}

function abrir(ruta: string) {
  render(<RouterProvider router={createMemoryRouter(rutas, { initialEntries: [ruta] })} />)
}

const botonJuan = () =>
  within(screen.getByRole('region', { name: 'Equipo A' })).getByRole('button', { name: /^Juan( · \d+)?$/ })

async function esperarJuego() {
  await waitFor(() => botonJuan(), { timeout: 3000 })
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  vi.stubGlobal('fetch', crearNube().fetch)
  sonido.sonarAlerta.mockClear()
  sonido.desbloquearAudio.mockReset()
  sonido.desbloquearAudio.mockResolvedValue(true)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('alertas al volver a montar el Juego', () => {
  it('el cambio de arquero avisado no vuelve a sonar al salir y volver dentro de 60 s', async () => {
    relojFalso()
    const ruta = await partidoEnCurso(6 * MIN - 1 * SEG)
    abrir(ruta)
    await esperarJuego()
    await avanzar(2 * SEG)
    expect(screen.getByText('Cambio de arquero')).toBeVisible()
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)

    // Salgo del Juego (hub, recarga, cierro la app) y vuelvo a los 20 s
    cleanup()
    await avanzar(20 * SEG)
    abrir(ruta)
    await esperarJuego()
    await avanzar(2 * SEG)

    // No vuelve a sonar ni a mostrarse
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Cambio de arquero')).not.toBeInTheDocument()
  })

  it('"¡Tiempo!" avisado no vuelve a sonar al reabrir dentro de 60 s', async () => {
    relojFalso()
    const ruta = await partidoEnCurso(60 * MIN - 1 * SEG)
    abrir(ruta)
    await esperarJuego()
    await avanzar(2 * SEG)
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)

    cleanup()
    await avanzar(10 * SEG)
    abrir(ruta)
    await esperarJuego()
    await avanzar(2 * SEG)
    expect(screen.getByRole('timer', { name: 'Cronómetro' })).toHaveTextContent(/^¡Tiempo!$/)
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
  })

  it('el siguiente cambio sí suena después de volver', async () => {
    relojFalso()
    const ruta = await partidoEnCurso(6 * MIN - 1 * SEG)
    abrir(ruta)
    await esperarJuego()
    await avanzar(2 * SEG)
    cleanup()
    abrir(ruta)
    await esperarJuego()
    await avanzar(6 * MIN)
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(2)
    expect(screen.getByText('Cambio de arquero')).toBeVisible()
  })
})

describe('lo avisado se guarda en el celular', () => {
  it('en localStorage por partido', () => {
    guardarAlertasAvisadas('p1', { cambio: 6 * MIN, tiempo: false })
    expect(JSON.parse(localStorage.getItem(claveAlertas('p1'))!)).toEqual({ cambio: 6 * MIN, tiempo: false })
    expect(leerAlertasAvisadas('p1')).toEqual({ cambio: 6 * MIN, tiempo: false })
    expect(leerAlertasAvisadas('otro')).toEqual({ cambio: null, tiempo: false })
  })

  it('si localStorage falla, se recuerda en memoria', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Cuota llena', 'QuotaExceededError')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('Bloqueado', 'SecurityError')
    })
    expect(() => guardarAlertasAvisadas('p2', { cambio: 12 * MIN, tiempo: true })).not.toThrow()
    expect(leerAlertasAvisadas('p2')).toEqual({ cambio: 12 * MIN, tiempo: true })
  })
})

describe('desbloqueo del audio al retomar', () => {
  it('si el primer toque no lo habilita, se reintenta en el siguiente; habilitado, no se insiste', async () => {
    const user = userEvent.setup()
    sonido.desbloquearAudio.mockResolvedValueOnce(false)
    const ruta = await partidoEnCurso(20 * MIN)
    abrir(ruta)
    await esperarJuego()
    expect(sonido.desbloquearAudio).not.toHaveBeenCalled()

    await user.click(botonJuan())
    expect(sonido.desbloquearAudio).toHaveBeenCalledTimes(1)
    await act(async () => undefined)
    await user.click(botonJuan())
    expect(sonido.desbloquearAudio).toHaveBeenCalledTimes(2)
    await act(async () => undefined)
    await user.click(botonJuan())
    expect(sonido.desbloquearAudio).toHaveBeenCalledTimes(2)
  })
})
