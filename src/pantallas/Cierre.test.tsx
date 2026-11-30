// US-07 (#7) Cerrar y guardar el partido: "Terminar partido" en el Juego, diálogo de
// confirmación y pantalla Resumen `/g/:grupoId/partido/:partidoId/resumen`.
// Se monta la app entera con `createMemoryRouter(rutas)`; la nube es el Worker real sobre un
// D1 en memoria (tests/unit/nube.ts).
//
// Interfaz que asumen estos tests (roles y textos exactos de la spec):
// - Juego en modo marcar: botón "Terminar partido". En modo solo mirar no está.
// - Diálogo (role alertdialog o dialog) con nombre accesible "¿Terminar el partido?", texto
//   "Va 7 – 5." (raya U+2013) y botones "Terminar" / "Seguir jugando".
// - "Terminar" → terminarPartido(partidoId) y navega a `/g/:grupoId/partido/:partidoId/resumen`.
// - Resumen:
//   - Fecha del partido (empezadoEn) "mar 1/12 · 20:05" como texto propio.
//   - Marcador grande: un elemento cuyo texto es exactamente "7 – 5" (puede tener spans adentro).
//   - Una lista por equipo: region/group/list con nombre "Equipo A" / "Equipo B", con un
//     listitem por jugador que jugó. Texto del ítem: nombre (+ " (inv.)" si es invitado), y
//     si tiene, "2 goles"/"1 gol" y "1 asist.". Sin goles ni asistencias: solo el nombre (sin
//     números). Ordenados por goles (desc).
//   - Estado: "Guardado en este celular. Se sube cuando vuelva la señal." (hay pendientes del
//     grupo) o "Guardado en la nube".
//   - Acciones (link o botón): "Puntuar compañeros" (solo dentro de las 24 h, lleva a
//     `/g/:grupoId/puntuar/:partidoId`), "Ver estadísticas", "Volver al grupo".
//   - Partido en curso → redirige al Juego. Juego de un partido terminado → redirige al Resumen.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Evento, Id, Jugador, Partido, PartidoJugador } from '../../shared/tipos'
import { crearNube, fetchSinSenal, partidosEnLaNube, subirLote, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { claveMarcador } from '../datos/marcador'
import { empezarPartido } from '../datos/partidos'
import { rutas } from '../rutas'

const HORA = 60 * 60_000
// Martes 1/12/2026 20:05 en hora local (así la fecha no depende del huso del entorno).
const EMPEZO = new Date(2026, 11, 1, 20, 5).getTime()
const TERMINO = EMPEZO + HORA

let nube: Nube

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

const normalizar = (t: string | null) => (t ?? '').replace(/\s+/g, ' ').trim()

/** El elemento más profundo cuyo texto (normalizado) es exactamente `texto`. */
function porTextoExacto(texto: string): HTMLElement {
  const candidatos = screen.getAllByText((_, el) => normalizar(el?.textContent ?? null) === texto)
  return candidatos.find((el) => ![...el.children].some((h) => normalizar(h.textContent) === texto)) ?? candidatos[0]
}

function queryPorTextoExacto(texto: string): HTMLElement | null {
  return screen.queryAllByText((_, el) => normalizar(el?.textContent ?? null) === texto)[0] ?? null
}

/** Acciones que pueden ser link o botón: importa el nombre. */
function accion(nombre: string) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.getByRole('button', { name: nombre })
}
function queryAccion(nombre: string) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.queryByRole('button', { name: nombre })
}

function listaEquipo(equipo: Equipo) {
  const nombre = `Equipo ${equipo}`
  return (
    screen.queryByRole('list', { name: nombre }) ??
    screen.queryByRole('group', { name: nombre }) ??
    screen.getByRole('region', { name: nombre })
  )
}

/**
 * Textos de los ítems de la lista de un equipo, en orden. Para no depender de los espacios
 * entre spans, se comparan sin espacios: 'Juan 1 gol 1 asist.' ≡ 'Juan1gol1asist.'.
 */
function itemsEquipo(equipo: Equipo): string[] {
  return within(listaEquipo(equipo))
    .getAllByRole('listitem')
    .map((li) => sinEspacios(li.textContent))
}
const sinEspacios = (t: string | null) => (t ?? '').replace(/\s+/g, '')
/** Lo esperado, en el mismo formato que itemsEquipo. */
const items = (...textos: string[]) => textos.map(sinEspacios)

function dialogoTerminar() {
  const nombre = '¿Terminar el partido?'
  return screen.queryByRole('alertdialog', { name: nombre }) ?? screen.getByRole('dialog', { name: nombre })
}
function queryDialogo() {
  return screen.queryByRole('alertdialog') ?? screen.queryByRole('dialog')
}

function marcadorJuego() {
  return screen.getByRole('status', { name: 'Marcador' })
}

async function esperarMarcadorJuego(a: number, b: number) {
  await waitFor(() => expect(marcadorJuego()).toHaveTextContent(new RegExp(`(^|\\D)${a}\\s*–\\s*${b}(\\D|$)`)))
}

async function esperarRuta(router: ReturnType<typeof abrir>, ruta: string, timeout = 3000) {
  await waitFor(() => expect(router.state.location.pathname).toBe(ruta), { timeout })
}

/** Partido en curso empezado desde este celular (queda en la cola y este celular marca). */
async function partidoEnJuego(equipos: Record<string, Equipo>) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of Object.keys(equipos)) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin: 6,
    equipos: Object.fromEntries(Object.entries(equipos).map(([n, e]) => [ids[n], e])),
  })
  return { grupo, ids, partido }
}

let segundosAtras = 3000
/** Evento escrito directo en IndexedDB, con creadoEn en el pasado y en orden. */
async function eventoPrevio(partidoId: Id, tipo: Evento['tipo'], jugadorId: Id | null, eventoRef: Id | null = null) {
  segundosAtras -= 10
  const evento: Evento = {
    id: crypto.randomUUID(),
    partidoId,
    tipo,
    jugadorId,
    eventoRef,
    minutoMs: 60_000,
    creadoEn: Date.now() - segundosAtras * 1000,
  }
  await db.eventos.add(evento)
  return evento
}

/**
 * Grupo y partido escritos directo en IndexedDB (sin cola: es lo que bajó de la nube), que
 * este celular no marca. `jugadores`: nombre → [equipo, invitado?].
 */
async function partidoLocal(jugadores: Record<string, [Equipo, boolean?]>, extra: Partial<Partido> = {}) {
  const grupo = { id: 'ResumenResumenResu1234', nombre: 'Fútbol de los martes', creadoEn: EMPEZO - 7 * 24 * HORA }
  await db.grupos.add(grupo)
  const ids: Record<string, Id> = {}
  const filas: Jugador[] = Object.entries(jugadores).map(([nombre, [, invitado]], i) => {
    ids[nombre] = crypto.randomUUID()
    return { id: ids[nombre], grupoId: grupo.id, nombre, invitado: Boolean(invitado), creadoEn: grupo.creadoEn + i }
  })
  await db.jugadores.bulkAdd(filas)
  const partido: Partido = {
    id: crypto.randomUUID(),
    grupoId: grupo.id,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: EMPEZO,
    terminadoEn: TERMINO,
    ...extra,
  }
  await db.partidos.add(partido)
  const pjs: PartidoJugador[] = Object.entries(jugadores).map(([n, [equipo]]) => ({
    partidoId: partido.id,
    jugadorId: ids[n],
    equipo,
  }))
  await db.partidoJugadores.bulkAdd(pjs)
  return { grupo, ids, partido, jugadores: filas, pjs }
}

/** Reloj (solo Date) en `ahora`, avanzando con el tiempo real para no colgar a Dexie ni a userEvent. */
function relojEn(ahora: number) {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
  vi.setSystemTime(ahora)
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  vi.stubGlobal('fetch', nube.fetch)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Terminar el partido (US-07)', () => {
  it('fin del partido con un corte de señal', async () => {
    const user = userEvent.setup()
    // Dado que el partido terminó 7–5 y el dispositivo no tiene internet
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    vi.stubGlobal('fetch', fetchSinSenal)
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
    for (const n of ['Juan', 'Juan', 'Tincho', 'Juan', 'Tincho', 'Juan', 'Tincho']) await eventoPrevio(partido.id, 'gol', ids[n])
    for (const n of ['Pedro', 'Nico', 'Pedro', 'Pedro', 'Nico']) await eventoPrevio(partido.id, 'gol', ids[n])
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarMarcadorJuego(7, 5)

    // Cuando toco "Terminar partido" y confirmo
    await user.click(screen.getByRole('button', { name: 'Terminar partido' }))
    const dialogo = dialogoTerminar()
    expect(within(dialogo).getByText('Va 7 – 5.')).toBeVisible()
    await user.click(within(dialogo).getByRole('button', { name: 'Terminar' }))

    // Entonces el partido queda guardado con fecha, equipos, resultado y goles por jugador
    await esperarRuta(router, `/g/${grupo.id}/partido/${partido.id}/resumen`)
    await waitFor(() => expect(porTextoExacto('7 – 5')).toBeVisible())
    expect(itemsEquipo('A')).toEqual(items('Juan 4 goles', 'Tincho 3 goles'))
    expect(itemsEquipo('B')).toEqual(items('Pedro 3 goles', 'Nico 2 goles'))
    expect(screen.getByText('Guardado en este celular. Se sube cuando vuelva la señal.')).toBeVisible()
    const local = await db.partidos.get(partido.id)
    expect(local?.terminadoEn).toEqual(expect.any(Number))
    // Y este celular deja de marcar
    expect(localStorage.getItem(claveMarcador(partido.id))).toBeNull()
    expect(partidosEnLaNube(nube, grupo.id)).toEqual([])

    // Y se sube a la nube apenas vuelve la señal, así que cualquiera del grupo lo ve en el historial
    onLine.mockReturnValue(true)
    vi.stubGlobal('fetch', nube.fetch)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() =>
      expect(partidosEnLaNube(nube, grupo.id)).toEqual([
        expect.objectContaining({ id: partido.id, terminado_en: local!.terminadoEn }),
      ]),
    )
    expect(await screen.findByText('Guardado en la nube')).toBeVisible()
    expect(screen.queryByText('Guardado en este celular. Se sube cuando vuelva la señal.')).not.toBeInTheDocument()
  })

  it('me arrepiento', async () => {
    const user = userEvent.setup()
    // Dado un partido en curso que va 1–0
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    await eventoPrevio(partido.id, 'gol', ids['Juan'])
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarMarcadorJuego(1, 0)
    // La sincronización al abrir puede vaciar la cola en cualquier momento: esperar a que termine.
    await waitFor(async () => expect(await db.pendientes.count()).toBe(0))
    const pendientesAntes = await db.pendientes.count()

    // Cuando toco "Terminar partido" y después "Seguir jugando"
    await user.click(screen.getByRole('button', { name: 'Terminar partido' }))
    expect(within(dialogoTerminar()).getByText('Va 1 – 0.')).toBeVisible()
    await user.click(within(dialogoTerminar()).getByRole('button', { name: 'Seguir jugando' }))

    // Entonces el partido sigue en curso sin cambios
    await waitFor(() => expect(queryDialogo()).not.toBeInTheDocument())
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`)
    expect(await db.partidos.get(partido.id)).toEqual(partido)
    expect(await db.pendientes.count()).toBe(pendientesAntes)
    expect(localStorage.getItem(claveMarcador(partido.id))).toBe('1')
    await esperarMarcadorJuego(1, 0)
    expect(screen.getByRole('button', { name: /^Juan( · \d+)?$/ })).toBeEnabled()
  })

  it('partido sin goles', async () => {
    const user = userEvent.setup()
    // Dado que el partido va 0–0
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarMarcadorJuego(0, 0)

    // Cuando lo termino
    await user.click(screen.getByRole('button', { name: 'Terminar partido' }))
    expect(within(dialogoTerminar()).getByText('Va 0 – 0.')).toBeVisible()
    await user.click(within(dialogoTerminar()).getByRole('button', { name: 'Terminar' }))

    // Entonces el resumen muestra "0 – 0" y cuenta como partido jugado para todos
    await esperarRuta(router, `/g/${grupo.id}/partido/${partido.id}/resumen`)
    await waitFor(() => expect(porTextoExacto('0 – 0')).toBeVisible())
    expect(itemsEquipo('A').sort()).toEqual(items('Juan', 'Tincho').sort())
    expect(itemsEquipo('B').sort()).toEqual(items('Nico', 'Pedro').sort())
  })

  it('en modo solo mirar no hay "Terminar partido"', async () => {
    const { grupo, partido } = await partidoLocal({ Juan: ['A'], Pedro: ['B'] }, { empezadoEn: Date.now() - 10 * 60_000, terminadoEn: null })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    expect(await screen.findByText('Solo mirar · Lo marca otro celular')).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Terminar partido' })).not.toBeInTheDocument()
  })

  it('después de terminar, el hub vuelve a ofrecer "Armar partido"', async () => {
    const user = userEvent.setup()
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarMarcadorJuego(0, 0)
    await user.click(screen.getByRole('button', { name: 'Terminar partido' }))
    await user.click(within(dialogoTerminar()).getByRole('button', { name: 'Terminar' }))
    await esperarRuta(router, `/g/${grupo.id}/partido/${partido.id}/resumen`)

    await user.click(await waitFor(() => accion('Volver al grupo')))
    await esperarRuta(router, `/g/${grupo.id}`)
    await waitFor(() => expect(accion('Armar partido')).toBeVisible())
    expect(queryAccion('Volver al partido')).not.toBeInTheDocument()
  })
})

describe('Resumen del partido (US-07)', () => {
  it('muestra fecha, resultado, goles y asistencias por equipo ordenados por goles, invitados con "(inv.)"', async () => {
    relojEn(TERMINO + HORA)
    // Dado un partido terminado 3–1: Tincho 2 goles, Juan 1 gol y 1 asistencia, Lucho nada;
    // en el B Pedro 1 gol, Rulo (invitado) 1 asistencia; un gol de Nico deshecho no cuenta
    const { grupo, ids, partido } = await partidoLocal({
      Juan: ['A'],
      Tincho: ['A'],
      Lucho: ['A'],
      Pedro: ['B'],
      Nico: ['B'],
      Rulo: ['B', true],
    })
    const g1 = await eventoPrevio(partido.id, 'gol', ids['Tincho'])
    await eventoPrevio(partido.id, 'asistencia', ids['Juan'], g1.id)
    const g2 = await eventoPrevio(partido.id, 'gol', ids['Pedro'])
    await eventoPrevio(partido.id, 'asistencia', ids['Rulo'], g2.id)
    await eventoPrevio(partido.id, 'gol', ids['Juan'])
    await eventoPrevio(partido.id, 'gol', ids['Tincho'])
    const anulado = await eventoPrevio(partido.id, 'gol', ids['Nico'])
    await eventoPrevio(partido.id, 'deshacer', null, anulado.id)

    // Cuando abro su resumen
    abrir(`/g/${grupo.id}/partido/${partido.id}/resumen`)

    // Entonces veo la fecha, el resultado y las dos listas
    await waitFor(() => expect(porTextoExacto('3 – 1')).toBeVisible())
    expect(screen.getByText('mar 1/12 · 20:05')).toBeVisible()
    expect(screen.getAllByText('Equipo A').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Equipo B').length).toBeGreaterThan(0)
    expect(itemsEquipo('A')).toEqual(items('Tincho 2 goles', 'Juan 1 gol 1 asist.', 'Lucho'))
    const b = itemsEquipo('B')
    expect(b[0]).toBe(sinEspacios('Pedro 1 gol'))
    expect(b.slice(1).sort()).toEqual(items('Nico', 'Rulo (inv.) 1 asist.').sort())
    // Y está todo en la nube o en el celular, y las acciones
    expect(accion('Ver estadísticas')).toBeVisible()
    expect(accion('Volver al grupo')).toBeVisible()
    expect(accion('Puntuar compañeros')).toBeVisible()
  })

  it('"Guardado en la nube" cuando no queda nada por subir', async () => {
    relojEn(TERMINO + HORA)
    const { grupo, partido } = await partidoLocal({ Juan: ['A'], Pedro: ['B'] })
    abrir(`/g/${grupo.id}/partido/${partido.id}/resumen`)
    expect(await screen.findByText('Guardado en la nube')).toBeVisible()
  })

  it('"Puntuar compañeros" lleva a la pantalla de puntuar dentro de las 24 h', async () => {
    const user = userEvent.setup()
    relojEn(TERMINO + HORA)
    const { grupo, partido } = await partidoLocal({ Juan: ['A'], Pedro: ['B'] })
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}/resumen`)
    await user.click(await waitFor(() => accion('Puntuar compañeros')))
    await esperarRuta(router, `/g/${grupo.id}/puntuar/${partido.id}`)
  })

  it('pasadas 24 h no ofrece "Puntuar compañeros"', async () => {
    relojEn(TERMINO + 25 * HORA)
    const { grupo, partido } = await partidoLocal({ Juan: ['A'], Pedro: ['B'] })
    abrir(`/g/${grupo.id}/partido/${partido.id}/resumen`)
    await waitFor(() => expect(porTextoExacto('0 – 0')).toBeVisible())
    expect(accion('Ver estadísticas')).toBeVisible()
    expect(queryAccion('Puntuar compañeros')).not.toBeInTheDocument()
  })

  it('si el partido sigue en curso, el resumen redirige al Juego', async () => {
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}/resumen`)
    await esperarRuta(router, `/g/${grupo.id}/partido/${partido.id}`)
    expect(queryPorTextoExacto('Guardado en la nube')).toBeNull()
  })

  it('un partido terminado no es editable: abrir su Juego lleva al Resumen', async () => {
    relojEn(TERMINO + HORA)
    const { grupo, partido } = await partidoLocal({ Juan: ['A'], Pedro: ['B'] })
    // Aunque este celular haya sido el que marcaba
    localStorage.setItem(claveMarcador(partido.id), '1')
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarRuta(router, `/g/${grupo.id}/partido/${partido.id}/resumen`)
    expect(screen.queryByRole('button', { name: 'Terminar partido' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Deshacer/ })).not.toBeInTheDocument()
  })
})

describe('Otro celular ve el cierre (US-07, spec 0.6)', () => {
  it('otro celular ve el cierre', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
      shouldAdvanceTime: true,
    })
    // Dado que otro celular está mirando el partido (que va 1–0 y ya está en la nube)
    const { grupo, ids, partido, jugadores, pjs } = await partidoLocal(
      { Juan: ['A'], Pedro: ['B'] },
      { empezadoEn: Date.now() - 50 * 60_000, terminadoEn: null },
    )
    const gol = await eventoPrevio(partido.id, 'gol', ids['Juan'])
    const base = { jugadores, partidos: [partido], partidoJugadores: pjs, eventos: [gol] }
    expect((await subirLote(nube, grupo.id, { grupo, ...base })).status).toBe(200)
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}`)
    expect(await screen.findByText('Solo mirar · Lo marca otro celular')).toBeVisible()
    await esperarMarcadorJuego(1, 0)

    // Cuando el marcador lo termina y sincroniza
    const res = await subirLote(nube, grupo.id, {
      jugadores: [],
      partidos: [{ ...partido, terminadoEn: Date.now() }],
      partidoJugadores: [],
      eventos: [],
    })
    expect(res.status).toBe(200)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000)
    })

    // Entonces el otro celular pasa al resumen en su próximo refresco
    await esperarRuta(router, `/g/${grupo.id}/partido/${partido.id}/resumen`)
    await waitFor(() => expect(porTextoExacto('1 – 0')).toBeVisible())
  })
})
