// US-04 (#4) Registrar un gol tocando a quien lo hizo, US-05 (#5) Corregir un toque
// equivocado (sin confirmación) y US-09 (#9) Sumar la asistencia sin frenar: pantalla de
// Juego `/g/:grupoId/partido/:partidoId` y el aviso del hub con el marcador real.
// Se monta la app entera con `createMemoryRouter(rutas)`; la nube es el Worker real sobre un
// D1 en memoria (tests/unit/nube.ts).
//
// Interfaz que asumen estos tests (roles y textos):
// - Marcador: elemento con role "status" y nombre accesible "Marcador"; su texto tiene los
//   goles en orden "A – B" (raya –, U+2013), p. ej. "3 – 1". Puede llevar "Equipo A/B" alrededor.
// - Columnas: region/group "Equipo A" y "Equipo B" (como en US-03) con un botón por jugador
//   cuyo nombre accesible es exactamente "Juan" o, con goles, "Juan · 2". El "+1" de la
//   confirmación no forma parte del nombre del botón (aria-hidden o fuera del botón) y es
//   un texto "+1" visible en pantalla. Vibración: navigator.vibrate(100) si existe.
// - Panel de asistencia: region/group/dialog con nombre "¿Quién asistió a Juan?" que
//   reemplaza las columnas; adentro un botón por compañero (nombre empieza con el nombre del
//   jugador) y "Sin asistencia". Se cierra solo a los 5 s.
// - Barra inferior: botón "Deshacer gol de Pedro" (último gol vivo) o "Deshacer"
//   deshabilitado sin goles. Sin diálogo de confirmación. Aviso "Gol de Pedro anulado" 2 s.
// - Solo mirar (spec 0.6): "Solo mirar · Lo marca otro celular", botones deshabilitados, sin
//   "Deshacer".
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Evento, Id, Partido } from '../../shared/tipos'
import { crearNube, eventosEnLaNube, fetchSinSenal, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { empezarPartido } from '../datos/partidos'
import { rutas } from '../rutas'

let nube: Nube
let vibrar: ReturnType<typeof vi.fn>

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Partido en curso empezado desde este celular (pasa por empezarPartido, así queda en la
 * cola de subida y este celular marca). `equipos`: nombre → equipo.
 */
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

/** Partido en curso escrito directo en IndexedDB que este celular NO marca (lo marca otro). */
async function partidoDeOtroCelular(equipos: Record<string, Equipo>, extra: Partial<Partido> = {}) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of Object.keys(equipos)) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  const partido: Partido = {
    id: crypto.randomUUID(),
    grupoId: grupo.id,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: Date.now() - 10 * 60_000,
    terminadoEn: null,
    ...extra,
  }
  await db.partidos.add(partido)
  await db.partidoJugadores.bulkAdd(
    Object.entries(equipos).map(([n, equipo]) => ({ partidoId: partido.id, jugadorId: ids[n], equipo })),
  )
  return { grupo, ids, partido }
}

let segundosAtras = 600
/** Gol anterior escrito directo en IndexedDB (para arrancar con el marcador en un valor dado). */
async function golPrevio(partidoId: Id, jugadorId: Id): Promise<Evento> {
  segundosAtras -= 10
  const creadoEn = Date.now() - segundosAtras * 1000
  const evento: Evento = {
    id: crypto.randomUUID(),
    partidoId,
    tipo: 'gol',
    jugadorId,
    eventoRef: null,
    minutoMs: 60_000,
    creadoEn,
  }
  await db.eventos.add(evento)
  return evento
}

async function eventosLocales(partidoId: Id): Promise<Evento[]> {
  return db.eventos.where('[partidoId+creadoEn]').between([partidoId, -Infinity], [partidoId, Infinity]).toArray()
}

/**
 * Goles / asistencias vivos por jugador, contados acá a mano para no depender de
 * shared/marcador (que tiene sus propios tests): un gol vive si ningún deshacer lo refiere y
 * una asistencia vive si su gol vive.
 */
function vivos(eventos: Evento[]) {
  const anulados = new Set(eventos.filter((e) => e.tipo === 'deshacer').map((e) => e.eventoRef))
  const goles = eventos.filter((e) => e.tipo === 'gol' && !anulados.has(e.id))
  const idsGoles = new Set(goles.map((g) => g.id))
  const asistencias = eventos.filter((e) => e.tipo === 'asistencia' && idsGoles.has(e.eventoRef!))
  const contar = (lista: Evento[]) =>
    lista.reduce<Record<Id, number>>((acc, e) => ({ ...acc, [e.jugadorId!]: (acc[e.jugadorId!] ?? 0) + 1 }), {})
  return { goles: contar(goles), asistencias: contar(asistencias) }
}
const golesPorJugador = (eventos: Evento[]) => vivos(eventos).goles
const asistenciasPorJugador = (eventos: Evento[]) => vivos(eventos).asistencias

function marcador() {
  return screen.getByRole('status', { name: 'Marcador' })
}

/** Espera (por defecto hasta 1 s, el requisito de la historia) a que el marcador diga "a – b". */
async function esperarMarcador(a: number, b: number, timeout = 1000) {
  await waitFor(() => expect(marcador()).toHaveTextContent(new RegExp(`(^|\\D)${a}\\s*–\\s*${b}(\\D|$)`)), {
    timeout,
  })
}

function columnaEquipo(equipo: Equipo) {
  const nombre = `Equipo ${equipo}`
  return screen.queryByRole('group', { name: nombre }) ?? screen.getByRole('region', { name: nombre })
}

function queryColumnaEquipo(equipo: Equipo) {
  const nombre = `Equipo ${equipo}`
  return screen.queryByRole('group', { name: nombre }) ?? screen.queryByRole('region', { name: nombre })
}

/** Botón de un jugador en su columna: "Juan" o "Juan · 2". */
function botonJugador(nombre: string, equipo: Equipo) {
  return within(columnaEquipo(equipo)).getByRole('button', { name: new RegExp(`^${escapar(nombre)}( · \\d+)?$`) })
}

/** Espera a que estén los botones del Juego (el partido y sus jugadores ya se leyeron). */
async function esperarJuego(nombre: string, equipo: Equipo) {
  return waitFor(() => botonJugador(nombre, equipo))
}

function queryPanelAsistencia(goleador: string) {
  const nombre = `¿Quién asistió a ${goleador}?`
  return (
    screen.queryByRole('region', { name: nombre }) ??
    screen.queryByRole('group', { name: nombre }) ??
    screen.queryByRole('dialog', { name: nombre })
  )
}

async function panelAsistencia(goleador: string) {
  return waitFor(() => {
    const panel = queryPanelAsistencia(goleador)
    expect(panel).not.toBeNull()
    return panel!
  })
}

function queryDialogoConfirmacion() {
  return screen.queryByRole('alertdialog') ?? screen.queryByRole('dialog')
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  vi.stubGlobal('fetch', nube.fetch)
  vibrar = vi.fn(() => true)
  Object.defineProperty(navigator, 'vibrate', { value: vibrar, configurable: true, writable: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  // @ts-expect-error: se borra el stub de vibrate (jsdom no lo trae)
  delete navigator.vibrate
})

describe('Registrar un gol (US-04)', () => {
  it('Juan (Equipo A) mete un gol', async () => {
    const user = userEvent.setup()
    // Dado que el partido está en curso y va 2–1 a favor del Equipo A
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Tincho: 'A', Lucho: 'A', Pedro: 'B', Nico: 'B' })
    await golPrevio(partido.id, ids['Juan'])
    await golPrevio(partido.id, ids['Pedro'])
    await golPrevio(partido.id, ids['Tincho'])
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarMarcador(2, 1, 3000)

    // Y el botón de Juan está en la columna del Equipo A
    const juan = await esperarJuego('Juan', 'A')
    expect(juan).toHaveAccessibleName('Juan · 1')

    // Cuando toco el botón de Juan
    const inicio = performance.now()
    await user.click(juan)

    // Entonces en menos de 1 segundo el marcador pasa a 3–1
    await esperarMarcador(3, 1)
    expect(performance.now() - inicio).toBeLessThan(1000)
    // Y hay una confirmación visual y vibración
    expect(screen.getByText('+1')).toBeInTheDocument()
    expect(vibrar).toHaveBeenCalledWith(100)
    // Y no se pidió ninguna confirmación
    expect(queryDialogoConfirmacion()).not.toBeInTheDocument()

    // Y el contador de Juan muestra un gol más (al volver a los botones)
    await user.click(within(await panelAsistencia('Juan')).getByRole('button', { name: 'Sin asistencia' }))
    await waitFor(() => expect(botonJugador('Juan', 'A')).toHaveAccessibleName('Juan · 2'))
    // Y el gol quedó guardado a nombre de Juan
    expect(golesPorJugador(await eventosLocales(partido.id))[ids['Juan']]).toBe(2)
  })

  it('registrar el gol en menos de 1 s sin esperar a la red (fetch colgado)', async () => {
    // Dado que la red no responde nunca (señal débil: los pedidos quedan colgados)
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})))
    const user = userEvent.setup()
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    const juan = await esperarJuego('Juan', 'A')
    await esperarMarcador(0, 0)

    // Cuando toco el botón de Juan
    const inicio = performance.now()
    await user.click(juan)

    // Entonces el marcador cambia en menos de 1 s igual
    await esperarMarcador(1, 0)
    expect(performance.now() - inicio).toBeLessThan(1000)
  })

  it('gol sin señal', async () => {
    const user = userEvent.setup()
    // Dado que no hay internet
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    vi.stubGlobal('fetch', fetchSinSenal)
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)

    // Cuando toco el botón de Juan
    await user.click(await esperarJuego('Juan', 'A'))

    // Entonces el marcador se actualiza igual
    await esperarMarcador(1, 0)
    expect(eventosEnLaNube(nube, partido.id)).toEqual([])

    // Y el gol se sube cuando vuelve la señal
    onLine.mockReturnValue(true)
    vi.stubGlobal('fetch', nube.fetch)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() =>
      expect(eventosEnLaNube(nube, partido.id)).toEqual([expect.objectContaining({ tipo: 'gol', jugador_id: ids['Juan'] })]),
    )
  })

  it('el Juego reintenta subir cada 10 s aunque no salte el evento online (spec 0.4)', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
      shouldAdvanceTime: true,
    })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    // Dado que la señal es débil: el navegador dice online pero los pedidos fallan
    vi.stubGlobal('fetch', fetchSinSenal)
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))
    await esperarMarcador(1, 0)

    // Cuando la red vuelve sin avisar y pasan 10 s
    vi.stubGlobal('fetch', nube.fetch)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })

    // Entonces el gol ya está en la nube
    await waitFor(() =>
      expect(eventosEnLaNube(nube, partido.id)).toEqual([expect.objectContaining({ tipo: 'gol', jugador_id: ids['Juan'] })]),
    )
  })

  it('dos goles seguidos', async () => {
    const user = userEvent.setup()
    // Dado que acabo de registrar un gol de Juan
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))
    await esperarMarcador(1, 0)

    // Cuando toco "Sin asistencia" y después el botón de Pedro (Equipo B)
    await user.click(within(await panelAsistencia('Juan')).getByRole('button', { name: 'Sin asistencia' }))
    await user.click(await esperarJuego('Pedro', 'B'))

    // Entonces el marcador suma uno a cada equipo
    await esperarMarcador(1, 1)
  })

  it('modo solo mirar', async () => {
    const user = userEvent.setup()
    // Dado que el partido lo marca otro celular (y va 1–0)
    const { grupo, ids, partido } = await partidoDeOtroCelular({ Juan: 'A', Pedro: 'B' })
    await golPrevio(partido.id, ids['Juan'])
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    expect(await screen.findByText('Solo mirar · Lo marca otro celular')).toBeVisible()
    await esperarMarcador(1, 0, 3000)

    // Cuando toco el botón de un jugador
    const pedro = await esperarJuego('Pedro', 'B')
    expect(pedro).toBeDisabled()
    await user.click(pedro)

    // Entonces no se registra ningún gol
    expect(await eventosLocales(partido.id)).toHaveLength(1)
    await esperarMarcador(1, 0)
    expect(queryPanelAsistencia('Pedro')).not.toBeInTheDocument()
    expect(vibrar).not.toHaveBeenCalled()
    // Y se ven los goles de cada uno pero no hay "Deshacer"
    expect(botonJugador('Juan', 'A')).toHaveAccessibleName('Juan · 1')
    expect(screen.queryByRole('button', { name: /^Deshacer/ })).not.toBeInTheDocument()
  })

  it('partido sin goles: marcador 0 – 0 y botones sin contador', async () => {
    // Dado un partido recién empezado
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    // Cuando abro el Juego
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    // Entonces dice 0 – 0 y los botones solo tienen el nombre
    expect(await esperarJuego('Juan', 'A')).toHaveAccessibleName('Juan')
    expect(botonJugador('Pedro', 'B')).toHaveAccessibleName('Pedro')
    await esperarMarcador(0, 0)
  })

  it('sin navigator.vibrate el gol se registra igual', async () => {
    // @ts-expect-error: celular sin vibración
    delete navigator.vibrate
    const user = userEvent.setup()
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Pedro', 'B'))
    await esperarMarcador(0, 1)
    expect(screen.getByText('+1')).toBeInTheDocument()
  })

  it('app cerrada a mitad del partido: al volver, el marcador y los contadores se rearman desde el celular', async () => {
    const user = userEvent.setup()
    // Dado que registré un gol de Juan y el panel de asistencia estaba abierto
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Tincho: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))
    await panelAsistencia('Juan')

    // Cuando se cierra la app y la vuelvo a abrir en el Juego
    cleanup()
    abrir(`/g/${grupo.id}/partido/${partido.id}`)

    // Entonces el gol sigue, el panel no vuelve (el gol queda sin asistencia)
    await esperarMarcador(1, 0, 3000)
    expect(await esperarJuego('Juan', 'A')).toHaveAccessibleName('Juan · 1')
    expect(queryPanelAsistencia('Juan')).not.toBeInTheDocument()
    expect(asistenciasPorJugador(await eventosLocales(partido.id))).toEqual({})
  })
})

describe('Deshacer (US-05)', () => {
  it('se tocó a Pedro en vez de a Juan', async () => {
    const user = userEvent.setup()
    // Dado que el último gol se registró a nombre de Pedro por error (iba 1–0)
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
    await golPrevio(partido.id, ids['Juan'])
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Pedro', 'B'))
    await esperarMarcador(1, 1)

    // Cuando toco "Deshacer gol de Pedro"
    await user.click(await screen.findByRole('button', { name: 'Deshacer gol de Pedro' }))

    // Entonces se resta el gol de Pedro y el marcador vuelve al valor anterior, sin pedir confirmación
    expect(queryDialogoConfirmacion()).not.toBeInTheDocument()
    await esperarMarcador(1, 0)
    expect(await screen.findByText('Gol de Pedro anulado')).toBeInTheDocument()
    // (deshacer con el panel abierto también lo cierra y vuelven los botones)
    expect(queryPanelAsistencia('Pedro')).not.toBeInTheDocument()
    expect(await esperarJuego('Pedro', 'B')).toHaveAccessibleName('Pedro')
    // Y ahora se ofrece deshacer el gol anterior
    expect(screen.getByRole('button', { name: 'Deshacer gol de Juan' })).toBeEnabled()
  })

  it('deshacer anula también la asistencia', async () => {
    const user = userEvent.setup()
    // Dado que el último gol fue de Juan con asistencia de Pedro (compañeros en el A)
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'A', Nico: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))
    await user.click(within(await panelAsistencia('Juan')).getByRole('button', { name: /^Pedro/ }))
    await waitFor(async () =>
      expect(asistenciasPorJugador(await eventosLocales(partido.id))).toEqual({ [ids['Pedro']]: 1 }),
    )

    // Cuando toco "Deshacer"
    await user.click(await screen.findByRole('button', { name: 'Deshacer gol de Juan' }))

    // Entonces Juan pierde el gol y Pedro la asistencia
    await esperarMarcador(0, 0)
    await waitFor(() => expect(botonJugador('Juan', 'A')).toHaveAccessibleName('Juan'))
    const eventos = await eventosLocales(partido.id)
    expect(golesPorJugador(eventos)).toEqual({})
    expect(asistenciasPorJugador(eventos)).toEqual({})
  })

  it('deshacer dos veces', async () => {
    const user = userEvent.setup()
    // Dado que van goles de Juan y después de Pedro (antes iba 1–0)
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
    await golPrevio(partido.id, ids['Tincho'])
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))
    await user.click(within(await panelAsistencia('Juan')).getByRole('button', { name: 'Sin asistencia' }))
    await user.click(await esperarJuego('Pedro', 'B'))
    await user.click(within(await panelAsistencia('Pedro')).getByRole('button', { name: 'Sin asistencia' }))
    await esperarMarcador(2, 1)

    // Cuando toco "Deshacer" dos veces
    await user.click(await screen.findByRole('button', { name: 'Deshacer gol de Pedro' }))
    await user.click(await screen.findByRole('button', { name: 'Deshacer gol de Juan' }))

    // Entonces se anulan los dos y el marcador vuelve al de antes de ambos
    await esperarMarcador(1, 0)
    expect(screen.getByRole('button', { name: 'Deshacer gol de Tincho' })).toBeEnabled()
    expect(queryDialogoConfirmacion()).not.toBeInTheDocument()
  })

  it('nada para deshacer', async () => {
    // Dado que el partido va 0–0
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await esperarJuego('Juan', 'A')
    await esperarMarcador(0, 0)
    // Entonces el botón "Deshacer" está deshabilitado
    expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled()
  })

  it('después de deshacer todos los goles "Deshacer" vuelve a quedar deshabilitado', async () => {
    const user = userEvent.setup()
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    // Juan es el único del A: no hay panel de asistencia
    await user.click(await esperarJuego('Juan', 'A'))
    await user.click(await screen.findByRole('button', { name: 'Deshacer gol de Juan' }))
    await esperarMarcador(0, 0)
    await waitFor(() => expect(screen.getByRole('button', { name: 'Deshacer' })).toBeDisabled())
  })

  it('el aviso "Gol de Pedro anulado" se va solo a los 2 s', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
      shouldAdvanceTime: true,
    })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Pedro', 'B'))
    await user.click(await screen.findByRole('button', { name: 'Deshacer gol de Pedro' }))
    expect(await screen.findByText('Gol de Pedro anulado')).toBeInTheDocument()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2100)
    })
    expect(screen.queryByText('Gol de Pedro anulado')).not.toBeInTheDocument()
  })
})

describe('Asistencia (US-09)', () => {
  it('Pedro asiste a Juan', async () => {
    const user = userEvent.setup()
    // Dado que acabo de tocar el botón de Juan y el gol ya se registró
    const { grupo, ids, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'A', Tincho: 'A', Nico: 'B', Lucho: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))
    await esperarMarcador(1, 0)

    // Y aparecen los compañeros de equipo de Juan y un botón "Sin asistencia"
    const panel = await panelAsistencia('Juan')
    expect(within(panel).getByRole('button', { name: 'Sin asistencia' })).toBeVisible()
    // (el panel reemplaza los botones de jugadores; marcador y Deshacer siguen)
    expect(queryColumnaEquipo('A')).not.toBeInTheDocument()
    expect(queryColumnaEquipo('B')).not.toBeInTheDocument()
    expect(marcador()).toBeVisible()
    expect(screen.getByRole('button', { name: 'Deshacer gol de Juan' })).toBeVisible()

    // Cuando toco a Pedro
    await user.click(within(panel).getByRole('button', { name: /^Pedro/ }))

    // Entonces Pedro suma una asistencia y la pantalla vuelve al marcador
    await waitFor(() => expect(queryPanelAsistencia('Juan')).not.toBeInTheDocument())
    expect(await esperarJuego('Juan', 'A')).toHaveAccessibleName('Juan · 1')
    await esperarMarcador(1, 0)
    const eventos = await eventosLocales(partido.id)
    const gol = eventos.find((e) => e.tipo === 'gol')!
    expect(eventos.filter((e) => e.tipo === 'asistencia')).toEqual([
      expect.objectContaining({ jugadorId: ids['Pedro'], eventoRef: gol.id }),
    ])
  })

  it('nadie elige asistidor', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
      shouldAdvanceTime: true,
    })
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime })
    // Dado que acabo de registrar un gol
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'A', Nico: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))
    await panelAsistencia('Juan')

    // Cuando pasan 5 segundos sin tocar nada (antes de los 5 s sigue abierto)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4000)
    })
    expect(queryPanelAsistencia('Juan')).toBeInTheDocument()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100)
    })

    // Entonces el gol queda sin asistencia y la pantalla vuelve al marcador
    await waitFor(() => expect(queryPanelAsistencia('Juan')).not.toBeInTheDocument())
    expect(await esperarJuego('Juan', 'A')).toHaveAccessibleName('Juan · 1')
    await esperarMarcador(1, 0)
    const eventos = await eventosLocales(partido.id)
    expect(eventos.map((e) => e.tipo)).toEqual(['gol'])
  })

  it('"Sin asistencia"', async () => {
    const user = userEvent.setup()
    // Dado que acabo de registrar un gol
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'A', Nico: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await user.click(await esperarJuego('Juan', 'A'))

    // Cuando toco "Sin asistencia"
    await user.click(within(await panelAsistencia('Juan')).getByRole('button', { name: 'Sin asistencia' }))

    // Entonces el gol queda sin asistencia y la pantalla vuelve al marcador
    expect(queryPanelAsistencia('Juan')).not.toBeInTheDocument()
    expect(await esperarJuego('Juan', 'A')).toHaveAccessibleName('Juan · 1')
    await esperarMarcador(1, 0)
    expect((await eventosLocales(partido.id)).map((e) => e.tipo)).toEqual(['gol'])
  })

  it('solo compañeros de equipo', async () => {
    const user = userEvent.setup()
    // Dado que Juan es del Equipo A
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'A', Tincho: 'A', Nico: 'B', Lucho: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)

    // Cuando se abre el panel de asistencia
    await user.click(await esperarJuego('Juan', 'A'))
    const panel = await panelAsistencia('Juan')

    // Entonces no aparece ningún jugador del Equipo B ni el propio Juan
    const nombres = within(panel)
      .getAllByRole('button')
      .map((b) => b.textContent?.trim() ?? '')
    expect(nombres).toHaveLength(3)
    expect(nombres).toEqual(
      expect.arrayContaining([expect.stringMatching(/^Pedro/), expect.stringMatching(/^Tincho/), 'Sin asistencia']),
    )
    for (const ajeno of ['Juan', 'Nico', 'Lucho']) {
      expect(within(panel).queryByRole('button', { name: new RegExp(`^${ajeno}`) })).not.toBeInTheDocument()
    }
  })

  it('si el goleador es el único de su equipo no se abre el panel', async () => {
    const user = userEvent.setup()
    // Dado que Juan es el único del Equipo A
    const { grupo, partido } = await partidoEnJuego({ Juan: 'A', Pedro: 'B', Nico: 'B' })
    abrir(`/g/${grupo.id}/partido/${partido.id}`)

    // Cuando toco a Juan
    await user.click(await esperarJuego('Juan', 'A'))

    // Entonces el gol se registra y siguen los botones, sin panel
    await esperarMarcador(1, 0)
    expect(queryPanelAsistencia('Juan')).not.toBeInTheDocument()
    await waitFor(() => expect(botonJugador('Juan', 'A')).toHaveAccessibleName('Juan · 1'))
    expect(botonJugador('Pedro', 'B')).toBeEnabled()
  })
})

describe('Hub con el marcador real (US-04)', () => {
  it('el aviso del partido en curso muestra el marcador de los goles vivos', async () => {
    // Dado un partido en curso empezado hace 36:50 que va 2–1 (con un gol de Nico deshecho)
    const { grupo, ids, partido } = await partidoDeOtroCelular(
      { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' },
      { empezadoEn: Date.now() - (36 * 60 + 50) * 1000 },
    )
    await golPrevio(partido.id, ids['Juan'])
    await golPrevio(partido.id, ids['Pedro'])
    await golPrevio(partido.id, ids['Tincho'])
    const deNico = await golPrevio(partido.id, ids['Nico'])
    await db.eventos.add({
      id: crypto.randomUUID(),
      partidoId: partido.id,
      tipo: 'deshacer',
      jugadorId: null,
      eventoRef: deNico.id,
      minutoMs: 70_000,
      creadoEn: deNico.creadoEn + 1000,
    })

    // Cuando abro el hub
    abrir(`/g/${grupo.id}`)

    // Entonces el aviso dice "Partido en curso · Faltan 23:10 · 2 – 1"
    expect(await screen.findByText(/^Partido en curso · Faltan 23:(10|09|08) · 2 – 1$/)).toBeVisible()
  })
})
