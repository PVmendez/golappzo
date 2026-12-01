// US-06 (#6) Ver el marcador desde la cancha, US-10 (#10) Saber cuándo rotar al arquero y
// spec 0.5 (retomar un partido en curso al abrir la app). Se monta la app entera con
// `createMemoryRouter(rutas)`; la nube es el Worker real sobre un D1 en memoria
// (tests/unit/nube.ts). Timers y Date falsos de Vitest: nada de sleeps.
//
// Interfaz que asumen estos tests (roles, textos y módulos):
// - Cronómetro: elemento con role "timer" y nombre accesible "Cronómetro" cuyo texto es
//   exactamente "Faltan MM:SS" (p. ej. "Faltan 35:00") o "¡Tiempo!" desde los 60 min.
// - Contador de arquero: role "timer" con nombre "Próximo cambio de arquero" y texto
//   "Arquero M:SS" (p. ej. "Arquero 5:00").
// - Alerta de arquero: un elemento con el texto exacto "Cambio de arquero" (en un role
//   "alert" o un botón) que se cierra al tocarlo o solo a los 10 s. Los botones de jugadores
//   siguen en pantalla y responden mientras está.
// - Sonido: módulo `src/logica/sonido.ts` con `sonarAlerta()` y `desbloquearAudio()` (acá se
//   mockea). La alerta de arquero y la de "¡Tiempo!" llaman a `sonarAlerta()` una vez.
//   Vibración de arquero: navigator.vibrate([300, 150, 300]); "¡Tiempo!" también vibra.
//   `desbloquearAudio()` se llama al tocar "Iniciar partido" (paso 2 del armado) y con el
//   primer toque en el Juego.
// - Wake Lock: navigator.wakeLock.request('screen') al entrar al Juego (marcar o mirar), de
//   nuevo en cada visibilitychange a visible, release() al salir. Sin Wake Lock o si lo
//   rechazan: una sola vez el texto "Tu celular puede apagar la pantalla. Subí el tiempo de bloqueo."
// - Spec 0.5: al abrir la app en `/` o `/g/:grupoId` con un partido en curso que marca este
//   celular (`golappzo:marcador:<id>`), se va directo a `/g/:grupoId/partido/:partidoId`.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Id, Partido } from '../../shared/tipos'
import { crearNube, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { claveMarcador } from '../datos/marcador'
import { empezarPartido } from '../datos/partidos'
import { rutas } from '../rutas'

const sonido = vi.hoisted(() => ({ sonarAlerta: vi.fn(), desbloquearAudio: vi.fn() }))
vi.mock('../logica/sonido', () => sonido)

const MIN = 60_000
const SEG = 1000
const AVISO_WAKE_LOCK = 'Tu celular puede apagar la pantalla. Subí el tiempo de bloqueo.'
const PATRON_ARQUERO = [300, 150, 300]
const RUTA_JUEGO = /^\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})$/

let nube: Nube
let vibrar: ReturnType<typeof vi.fn>
let visibilidad: DocumentVisibilityState

// ---------- Wake Lock falso ----------

class CandadoFalso extends EventTarget {
  released = false
  type = 'screen' as const
  onrelease = null
  release = vi.fn(async () => {
    if (this.released) return
    this.released = true
    this.dispatchEvent(new Event('release'))
  })
}

let candados: CandadoFalso[]
let pedirWakeLock: ReturnType<typeof vi.fn>

function instalarWakeLock(modo: 'ok' | 'rechaza' | 'no-hay') {
  candados = []
  pedirWakeLock = vi.fn(async () => {
    if (modo === 'rechaza') throw new DOMException('Batería baja', 'NotAllowedError')
    const c = new CandadoFalso()
    candados.push(c)
    return c
  })
  if (modo === 'no-hay') {
    // @ts-expect-error: navegador sin Wake Lock
    delete navigator.wakeLock
    return
  }
  Object.defineProperty(navigator, 'wakeLock', { value: { request: pedirWakeLock }, configurable: true, writable: true })
}

/** Simula salir a otra app (hidden) o volver (visible). El navegador suelta el Wake Lock al ocultarse. */
async function cambiarVisibilidad(estado: DocumentVisibilityState) {
  visibilidad = estado
  if (estado === 'hidden') for (const c of candados) await c.release()
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

// ---------- Helpers de app y datos ----------

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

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

/** Partido en curso empezado desde este celular con empezarPartido (queda marcado acá). */
async function partidoEmpezadoAca(equipos: Record<string, Equipo>, cambioArqueroMin = 6) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of Object.keys(equipos)) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin,
    equipos: Object.fromEntries(Object.entries(equipos).map(([n, e]) => [ids[n], e])),
  })
  return { grupo, ids, partido }
}

/**
 * Partido en curso escrito directo en IndexedDB, empezado hace `haceMs`. Si `marcaEste`, este
 * celular es el que marca (localStorage `golappzo:marcador:<id>`); si no, lo marca otro.
 */
async function partidoEnCurso(
  equipos: Record<string, Equipo>,
  { haceMs, marcaEste = true, ...extra }: { haceMs: number; marcaEste?: boolean } & Partial<Partido>,
) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of Object.keys(equipos)) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  const partido: Partido = {
    id: crypto.randomUUID(),
    grupoId: grupo.id,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: Date.now() - haceMs,
    terminadoEn: null,
    ...extra,
  }
  await db.partidos.add(partido)
  await db.partidoJugadores.bulkAdd(
    Object.entries(equipos).map(([n, equipo]) => ({ partidoId: partido.id, jugadorId: ids[n], equipo })),
  )
  if (marcaEste) localStorage.setItem(claveMarcador(partido.id), '1')
  return { grupo, ids, partido }
}

const EQUIPOS = { Juan: 'A', Pedro: 'B' } as const

function columnaEquipo(equipo: Equipo) {
  const nombre = `Equipo ${equipo}`
  return screen.queryByRole('group', { name: nombre }) ?? screen.getByRole('region', { name: nombre })
}

function botonJugador(nombre: string, equipo: Equipo) {
  return within(columnaEquipo(equipo)).getByRole('button', { name: new RegExp(`^${escapar(nombre)}( · \\d+)?$`) })
}

async function esperarJuego(nombre = 'Juan', equipo: Equipo = 'A') {
  return waitFor(() => botonJugador(nombre, equipo), { timeout: 3000 })
}

function marcador() {
  return screen.getByRole('status', { name: 'Marcador' })
}

async function esperarMarcador(a: number, b: number, timeout = 1000) {
  await waitFor(() => expect(marcador()).toHaveTextContent(new RegExp(`(^|\\D)${a}\\s*–\\s*${b}(\\D|$)`)), {
    timeout,
  })
}

function cronometro() {
  return screen.getByRole('timer', { name: 'Cronómetro' })
}

function contadorArquero() {
  return screen.getByRole('timer', { name: 'Próximo cambio de arquero' })
}

function queryCartelArquero() {
  return screen.queryByText('Cambio de arquero')
}

const vibracionesDeArquero = () => vibrar.mock.calls.filter(([p]) => JSON.stringify(p) === JSON.stringify(PATRON_ARQUERO))

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  vi.stubGlobal('fetch', nube.fetch)
  vibrar = vi.fn(() => true)
  Object.defineProperty(navigator, 'vibrate', { value: vibrar, configurable: true, writable: true })
  visibilidad = 'visible'
  Object.defineProperty(document, 'visibilityState', { get: () => visibilidad, configurable: true })
  instalarWakeLock('ok')
  sonido.sonarAlerta.mockClear()
  sonido.desbloquearAudio.mockClear()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  // @ts-expect-error: se borran los stubs (jsdom no los trae)
  delete navigator.vibrate
  // @ts-expect-error: idem
  delete navigator.wakeLock
  // @ts-expect-error: vuelve el getter de jsdom
  delete document.visibilityState
})

// =====================================================================================
describe('Cronómetro (US-06)', () => {
  it('cronómetro tras cerrar la app', async () => {
    relojFalso()
    // Dado que empecé el partido a las 20:00
    vi.setSystemTime(new Date(2026, 11, 1, 20, 0, 0))
    const { grupo, partido } = await partidoEmpezadoAca({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    expect(cronometro()).toHaveTextContent(/^Faltan 60:00$/)
    // Y cerré la app
    cleanup()

    // Cuando la vuelvo a abrir a las 20:25
    vi.setSystemTime(new Date(2026, 11, 1, 20, 25, 0))
    const router = abrir('/')

    // Entonces entro directo al Juego
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`), {
      timeout: 3000,
    })
    await esperarJuego()
    // Y el cronómetro dice "Faltan 35:00"
    expect(cronometro()).toHaveTextContent(/^Faltan 35:00$/)
  })

  it('el cronómetro cuenta hacia atrás cada segundo y no se pausa', async () => {
    relojFalso()
    // Dado un partido que empezó hace 10 minutos
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 10 * MIN })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    expect(cronometro()).toHaveTextContent(/^Faltan 50:00$/)
    // Cuando pasa un segundo
    await avanzar(1000)
    // Entonces dice "Faltan 49:59"
    expect(cronometro()).toHaveTextContent(/^Faltan 49:59$/)
  })

  it('fin del tiempo', async () => {
    relojFalso()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    // Dado un partido al que le faltan 3 segundos
    const { grupo, partido } = await partidoEnCurso({ Juan: 'A', Pedro: 'B' }, { haceMs: 60 * MIN - 3 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    expect(cronometro()).toHaveTextContent(/^Faltan 00:03$/)
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()

    // Cuando se cumplen 60 minutos de juego
    await avanzar(4 * SEG)

    // Entonces el cronómetro muestra "¡Tiempo!"
    expect(cronometro()).toHaveTextContent(/^¡Tiempo!$/)
    // Y suena una alerta (y vibra)
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
    expect(vibrar).toHaveBeenCalled()
    // Y puedo seguir registrando goles
    await user.click(botonJugador('Juan', 'A'))
    await esperarMarcador(1, 0)
    // Y el partido sigue abierto
    expect((await db.partidos.get(partido.id))?.terminadoEn).toBeNull()
  })

  it('"¡Tiempo!" se queda fijo y la alerta suena una sola vez', async () => {
    relojFalso()
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 60 * MIN - 2 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(3 * SEG)
    expect(cronometro()).toHaveTextContent(/^¡Tiempo!$/)
    // Cuando pasan 30 s más
    await avanzar(30 * SEG)
    // Entonces sigue "¡Tiempo!" y no volvió a sonar
    expect(cronometro()).toHaveTextContent(/^¡Tiempo!$/)
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
  })

  it('al abrir la app después de los 60 min muestra "¡Tiempo!" sin volver a sonar', async () => {
    relojFalso()
    // Dado un partido sin cerrar que empezó hace 75 minutos
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 75 * MIN })
    // Cuando abro el Juego
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(2 * SEG)
    // Entonces dice "¡Tiempo!" pero la alerta ya pasó
    expect(cronometro()).toHaveTextContent(/^¡Tiempo!$/)
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()
  })

  it('en modo solo mirar se ve el cronómetro', async () => {
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 25 * MIN, marcaEste: false })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    expect(await screen.findByText('Solo mirar · Lo marca otro celular')).toBeVisible()
    await waitFor(() => expect(cronometro()).toHaveTextContent(/^Faltan 3[45]:\d\d$/))
  })
})

// =====================================================================================
describe('Retomar el partido al abrir la app (spec 0.5)', () => {
  it('desde el link del grupo entra directo al Juego si este celular marca el partido', async () => {
    // Dado un partido en curso que marca este celular
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 20 * MIN })
    // Cuando abro la app en el link del grupo
    const router = abrir(`/g/${grupo.id}`)
    // Entonces entro directo al Juego
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`), {
      timeout: 3000,
    })
    await esperarJuego()
    await waitFor(() => expect(cronometro()).toHaveTextContent(/^Faltan (40:00|39:59)$/))
  })

  it('con varios grupos en el celular, `/` entra directo al Juego del que está en curso', async () => {
    // Dado que el celular tiene otro grupo abierto además del que juega
    const otro = await crearGrupo('Fútbol de los jueves')
    abrir(`/g/${otro.id}`)
    await screen.findByRole('heading', { name: 'Fútbol de los jueves' })
    cleanup()
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 5 * MIN })
    abrir(`/g/${grupo.id}/jugadores`)
    await screen.findByText('Juan')
    cleanup()

    // Cuando abro la app en `/`
    const router = abrir('/')

    // Entonces entro directo al Juego
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`), {
      timeout: 3000,
    })
    await esperarJuego()
  })

  it('si el partido lo marca otro celular, el link del grupo muestra el hub', async () => {
    // Dado un partido en curso que marca otro celular
    const { grupo } = await partidoEnCurso(EQUIPOS, { haceMs: 20 * MIN, marcaEste: false })
    // Cuando abro el link del grupo
    const router = abrir(`/g/${grupo.id}`)
    // Entonces veo el hub con "Ver partido" y no se me lleva al Juego
    expect(await screen.findByRole('link', { name: 'Ver partido' })).toBeVisible()
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}`)
  })

  it('un partido terminado no lleva al Juego', async () => {
    const { grupo } = await partidoEnCurso(EQUIPOS, { haceMs: 80 * MIN, terminadoEn: Date.now() - 10 * MIN })
    const router = abrir(`/g/${grupo.id}`)
    expect(await screen.findByRole('link', { name: 'Armar partido' })).toBeVisible()
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}`)
  })

  it('`/crear` (crear otro grupo) no redirige al Juego (US-13)', async () => {
    const { grupo } = await partidoEnCurso(EQUIPOS, { haceMs: 20 * MIN })
    abrir(`/g/${grupo.id}/jugadores`)
    await screen.findByText('Juan')
    cleanup()
    const router = abrir('/crear')
    expect(await screen.findByRole('textbox', { name: 'Nombre del grupo' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/crear')
  })

  it('con un solo grupo en el celular, `/` entra directo al Juego (US-13: el Inicio decide, no el hub)', async () => {
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 5 * MIN })
    abrir(`/g/${grupo.id}/jugadores`)
    await screen.findByText('Juan')
    cleanup()
    const router = abrir('/')
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`), {
      timeout: 3000,
    })
    await esperarJuego()
  })
})

// =====================================================================================
describe('Pantalla encendida (US-06)', () => {
  it('consulta desde el medio de la cancha', async () => {
    // Dado que el dispositivo está al costado, a mitad de cancha, y el partido está en curso
    const { grupo, partido } = await partidoEnCurso({ Juan: 'A', Pedro: 'B' }, { haceMs: 30 * MIN })
    // Cuando miro la pantalla
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    // Entonces leo el resultado y el tiempo
    await esperarMarcador(0, 0)
    expect(marcador()).toBeVisible()
    expect(cronometro()).toBeVisible()
    // Y la pantalla no se apaga durante el partido (se pidió el Wake Lock de pantalla)
    await waitFor(() => expect(pedirWakeLock).toHaveBeenCalledWith('screen'))
    expect(screen.queryByText(AVISO_WAKE_LOCK)).not.toBeInTheDocument()
    // (tamaños y contraste: tests/e2e/us06-tiempo.spec.ts)
  })

  it('Wake Lock se recupera', async () => {
    // Dado que estoy en el Juego
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 10 * MIN })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await waitFor(() => expect(pedirWakeLock).toHaveBeenCalledTimes(1))

    // Y salgo a otra app y vuelvo
    await cambiarVisibilidad('hidden')
    await cambiarVisibilidad('visible')

    // Entonces se vuelve a pedir el Wake Lock
    await waitFor(() => expect(pedirWakeLock).toHaveBeenCalledTimes(2))
    expect(pedirWakeLock).toHaveBeenLastCalledWith('screen')
  })

  it('al salir del Juego se suelta el Wake Lock', async () => {
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 10 * MIN })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await waitFor(() => expect(candados).toHaveLength(1))
    cleanup()
    await waitFor(() => expect(candados[0].release).toHaveBeenCalled())
  })

  it('en modo solo mirar también se pide el Wake Lock', async () => {
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 10 * MIN, marcaEste: false })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    expect(await screen.findByText('Solo mirar · Lo marca otro celular')).toBeVisible()
    await waitFor(() => expect(pedirWakeLock).toHaveBeenCalledWith('screen'))
  })

  it('sin Wake Lock: aviso "Tu celular puede apagar la pantalla. Subí el tiempo de bloqueo." una sola vez', async () => {
    // Dado un navegador sin Wake Lock
    instalarWakeLock('no-hay')
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 10 * MIN })
    // Cuando entro al Juego
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    // Entonces aparece el aviso
    expect(await screen.findByText(AVISO_WAKE_LOCK)).toBeVisible()
    // Y salir y volver no lo duplica
    await cambiarVisibilidad('hidden')
    await cambiarVisibilidad('visible')
    expect(screen.queryAllByText(AVISO_WAKE_LOCK).length).toBeLessThanOrEqual(1)
    // Y el Juego sigue funcionando
    expect(botonJugador('Juan', 'A')).toBeEnabled()
  })

  it('si el navegador rechaza el Wake Lock, aparece el aviso', async () => {
    instalarWakeLock('rechaza')
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 10 * MIN })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    expect(await screen.findByText(AVISO_WAKE_LOCK)).toBeVisible()
  })
})

// =====================================================================================
describe('Cambio de arquero (US-10)', () => {
  it('alerta por defecto', async () => {
    relojFalso()
    // Dado que empezó un partido de 60 minutos sin cambiar el intervalo de arquero (6 min)
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN - 3 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    expect(contadorArquero()).toHaveTextContent(/^Arquero 0:03$/)
    expect(queryCartelArquero()).not.toBeInTheDocument()

    // Cuando se cumplen 6 minutos de juego
    await avanzar(4 * SEG)

    // Entonces suena una alerta y la pantalla muestra "Cambio de arquero"
    expect(queryCartelArquero()).toBeVisible()
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
    expect(vibracionesDeArquero()).toHaveLength(1)
    // Y el contador ya cuenta hacia el próximo cambio
    expect(contadorArquero()).toHaveTextContent(/^Arquero 5:5\d$/)

    // Y se repite cada 6 minutos (el siguiente, en el minuto 12)
    await avanzar(6 * MIN)
    expect(queryCartelArquero()).toBeVisible()
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(2)
    expect(vibracionesDeArquero()).toHaveLength(2)
  })

  it('se repite hasta el final: el del minuto 54 suena', async () => {
    relojFalso()
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 54 * MIN - 2 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(3 * SEG)
    expect(queryCartelArquero()).toBeVisible()
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
  })

  it('intervalo configurado', async () => {
    relojFalso()
    // Dado que al armar el partido configuré el cambio de arquero cada 10 minutos
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 10 * MIN - 3 * SEG, cambioArqueroMin: 10 })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    expect(contadorArquero()).toHaveTextContent(/^Arquero 0:03$/)
    // (en el minuto 6 no sonó nada)
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()

    // Cuando se cumplen 10 minutos de juego
    await avanzar(4 * SEG)

    // Entonces suena la alerta de cambio de arquero
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
    expect(queryCartelArquero()).toBeVisible()
  })

  it('con intervalo de 10, en el minuto 6 no hay alerta', async () => {
    relojFalso()
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN - 2 * SEG, cambioArqueroMin: 10 })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(3 * SEG)
    expect(queryCartelArquero()).not.toBeInTheDocument()
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()
    expect(contadorArquero()).toHaveTextContent(/^Arquero 3:5\d$/)
  })

  it('alerta justo al terminar', async () => {
    relojFalso()
    // Dado un intervalo de 6 minutos
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 60 * MIN - 3 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()

    // Cuando se cumplen 60 minutos
    await avanzar(4 * SEG)

    // Entonces no aparece "Cambio de arquero", solo "¡Tiempo!"
    expect(cronometro()).toHaveTextContent(/^¡Tiempo!$/)
    expect(queryCartelArquero()).not.toBeInTheDocument()
    expect(vibracionesDeArquero()).toHaveLength(0)
    // (una sola alerta sonora: la de "¡Tiempo!")
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
  })

  it('cronómetro calculado desde el inicio', async () => {
    relojFalso()
    // Dado que el partido empezó hace 13 minutos y reabro la app
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 13 * MIN })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()

    // Entonces "Arquero" muestra 5:00
    expect(contadorArquero()).toHaveTextContent(/^Arquero 5:00$/)
    // (el cambio del minuto 12 fue hace 60 s: no se muestra)
    expect(queryCartelArquero()).not.toBeInTheDocument()
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()

    // Y la próxima alerta suena al minuto 18 (no antes)
    await avanzar(5 * MIN - 2 * SEG)
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()
    await avanzar(3 * SEG)
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
    expect(queryCartelArquero()).toBeVisible()
  })

  it('cambio con la app cerrada hace menos de 60 s: se muestra al volver', async () => {
    relojFalso()
    // Dado que el cambio del minuto 6 tocó hace 30 s con la app cerrada
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN + 30 * SEG })
    // Cuando vuelvo a abrir el Juego
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(1 * SEG)
    // Entonces se muestra la alerta
    expect(queryCartelArquero()).toBeVisible()
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
  })

  it('cambio con la app cerrada hace más de 60 s: se omite', async () => {
    relojFalso()
    // Dado que el cambio del minuto 6 tocó hace 90 s con la app cerrada
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN + 90 * SEG })
    // Cuando vuelvo a abrir el Juego
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(2 * SEG)
    // Entonces no hay alerta y el contador sigue
    expect(queryCartelArquero()).not.toBeInTheDocument()
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()
    expect(contadorArquero()).toHaveTextContent(/^Arquero 4:2\d$/)
  })

  it('el cartel se va solo a los 10 s', async () => {
    relojFalso()
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN - 1 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(2 * SEG)
    expect(queryCartelArquero()).toBeVisible()
    // A los 9 s sigue
    await avanzar(8 * SEG)
    expect(queryCartelArquero()).toBeInTheDocument()
    // A los 10 s se fue (y no vuelve a sonar)
    await avanzar(2 * SEG)
    expect(queryCartelArquero()).not.toBeInTheDocument()
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
  })

  it('tocar el cartel lo cierra', async () => {
    relojFalso()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN - 1 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(2 * SEG)
    const cartel = queryCartelArquero()
    expect(cartel).toBeVisible()
    // Cuando lo toco, se va (sin esperar los 10 s)
    await user.click(cartel!)
    await waitFor(() => expect(queryCartelArquero()).not.toBeInTheDocument())
  })

  it('el cartel no tapa los botones: con el cartel se puede registrar un gol', async () => {
    relojFalso()
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { grupo, partido } = await partidoEnCurso({ Juan: 'A', Pedro: 'B' }, { haceMs: 6 * MIN - 1 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(2 * SEG)
    expect(queryCartelArquero()).toBeVisible()
    // Los botones siguen en pantalla y responden
    expect(botonJugador('Juan', 'A')).toBeVisible()
    await user.click(botonJugador('Juan', 'A'))
    await esperarMarcador(1, 0)
    // Y el cartel está dentro del área del marcador, no sobre las columnas
    expect(columnaEquipo('A').contains(queryCartelArquero())).toBe(false)
    expect(columnaEquipo('B').contains(queryCartelArquero())).toBe(false)
  })

  it('en modo solo mirar se ve el contador pero no suena ni vibra', async () => {
    relojFalso()
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN - 3 * SEG, marcaEste: false })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    expect(await screen.findByText('Solo mirar · Lo marca otro celular')).toBeVisible()
    await waitFor(() => expect(contadorArquero()).toHaveTextContent(/^Arquero 0:0[1-3]$/))
    await avanzar(4 * SEG)
    expect(sonido.sonarAlerta).not.toHaveBeenCalled()
    expect(vibrar).not.toHaveBeenCalled()
  })

  it('sin navigator.vibrate la alerta se muestra y suena igual', async () => {
    relojFalso()
    // @ts-expect-error: celular sin vibración
    delete navigator.vibrate
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 6 * MIN - 1 * SEG })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    await avanzar(2 * SEG)
    expect(queryCartelArquero()).toBeVisible()
    expect(sonido.sonarAlerta).toHaveBeenCalledTimes(1)
  })
})

// =====================================================================================
describe('Desbloqueo del audio (US-10)', () => {
  it('tocar "Iniciar partido" desbloquea el audio', async () => {
    const user = userEvent.setup()
    // Dado que armé el partido (paso 1: presentes) y los equipos (paso 2)
    const grupo = await crearGrupo('Fútbol de los martes')
    await agregarJugador(grupo.id, 'Juan')
    await agregarJugador(grupo.id, 'Pedro')
    const router = abrir(`/g/${grupo.id}/armar`)
    expect(await screen.findByRole('heading', { name: 'Armar partido' })).toBeVisible()
    for (const nombre of ['Juan', 'Pedro']) {
      const casilla = await screen.findByRole('checkbox', { name: new RegExp(`^${nombre}( Invitado)?$`) })
      if (!(casilla as HTMLInputElement).checked) await user.click(casilla)
    }
    await user.click(screen.getByRole('button', { name: 'Armar equipos' }))
    expect(await screen.findByRole('heading', { name: 'Equipos' })).toBeVisible()
    for (const [nombre, equipo] of [
      ['Juan', 'A'],
      ['Pedro', 'B'],
    ] as const) {
      const fila = screen.getAllByRole('listitem').find((li) => within(li).queryByText(nombre) !== null)!
      await user.click(within(fila).getByRole('button', { name: new RegExp(`^(Equipo )?${equipo}$`) }))
    }
    expect(sonido.desbloquearAudio).not.toHaveBeenCalled()

    // Cuando toco "Iniciar partido"
    await user.click(screen.getByRole('button', { name: 'Iniciar partido' }))

    // Entonces el audio queda desbloqueado y entro al Juego
    expect(sonido.desbloquearAudio).toHaveBeenCalled()
    await waitFor(() => expect(router.state.location.pathname).toMatch(RUTA_JUEGO))
  })

  it('al retomar, el primer toque en el Juego desbloquea el audio', async () => {
    const user = userEvent.setup()
    // Dado que reabrí la app en un partido en curso
    const { grupo, partido } = await partidoEnCurso(EQUIPOS, { haceMs: 20 * MIN })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego()
    expect(sonido.desbloquearAudio).not.toHaveBeenCalled()
    // Cuando toco cualquier cosa en el Juego (acá, un gol)
    await user.click(botonJugador('Juan', 'A'))
    // Entonces el audio queda desbloqueado
    expect(sonido.desbloquearAudio).toHaveBeenCalled()
  })
})
