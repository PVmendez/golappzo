// US-08 (#8) Ver quién es el goleador del grupo: pantalla Estadísticas
// `/g/:grupoId/estadisticas`. Se monta la app entera con `createMemoryRouter(rutas)`; la nube
// es el Worker real sobre un D1 en memoria (tests/unit/nube.ts).
//
// Interfaz que asumen estos tests (roles y textos exactos de la spec):
// - La ruta `estadisticas` deja de ser <Proximamente>: no aparece "Todavía no está disponible.".
// - Barra superior con "‹ Volver" y el nombre del grupo (como el resto de las pantallas).
// - Tres secciones con nombre accesible (p. ej. <section aria-labelledby> con su <h2>):
//   - region "Último partido": un link al Resumen del último partido terminado
//     (`/g/:grupoId/partido/:partidoId/resumen`) con la fecha ("mar 1/12 · 20:05"), el
//     marcador "3 – 1" (raya U+2013) y "Goles: Juan 2, Pedro 1, Tincho 1" (por goles desc).
//   - region "Tabla": un <table> con columnheaders exactos "Jugador", "PJ", "G", "A",
//     "Prom.", "★" y una fila por jugador (rowheader o cell para el nombre, cell para el
//     resto, en ese orden). Nombre + " (inv.)" para invitados. Prom. y ★ con un decimal y
//     coma ("0,8"); ★ "—" sin puntuaciones. Debajo, la leyenda exacta
//     "PJ: partidos jugados · G: goles · A: asistencias · Prom.: goles por partido · ★: promedio de estrellas".
//   - region "Historial": una lista con un link por partido terminado, el más reciente
//     primero, con texto "mar 1/12 · 3 – 1", que abre su Resumen.
// - Sin partidos terminados: "Todavía no hay partidos terminados." y acción (link o botón)
//   "Armar partido" que lleva a `/g/:grupoId/armar`. Sin tabla ni historial.
// - ★ sale de usePuntuacionesPromedio (agregado del GET en la tabla `estrellas` de IndexedDB
//   + las propias sin subir). La lógica de la tabla es calcularEstadisticas (shared/estadisticas.ts).
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Evento, Id, Jugador, Partido, PartidoJugador, Puntuacion } from '../../shared/tipos'
import { crearNube, fetchSinSenal, subirLote, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { empezarPartido } from '../datos/partidos'
import { rutas } from '../rutas'

const HORA = 60 * 60_000
const SEMANA = 7 * 24 * HORA
// Martes 1/12/2026 20:05 en hora local (así la fecha no depende del huso del entorno).
const ULTIMO = new Date(2026, 11, 1, 20, 5).getTime()
const GRUPO_ID = 'EstadisticasEstadist12'

const LEYENDA = 'PJ: partidos jugados · G: goles · A: asistencias · Prom.: goles por partido · ★: promedio de estrellas'

let nube: Nube

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

const normalizar = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()

function accion(nombre: string) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.getByRole('button', { name: nombre })
}

async function esperarRuta(router: ReturnType<typeof abrir>, ruta: string) {
  await waitFor(() => expect(router.state.location.pathname).toBe(ruta))
}

const seccion = (nombre: string) => screen.getByRole('region', { name: nombre })

function tabla() {
  return within(seccion('Tabla')).getByRole('table')
}

/** Encabezados de la tabla. */
function encabezados(): string[] {
  return within(tabla())
    .getAllByRole('columnheader')
    .map((c) => normalizar(c.textContent))
}

/** Filas de datos de la tabla como arrays de textos: ['Juan', '4', '4', '1', '1,0', '4,5']. */
function filasTabla(): string[][] {
  return within(tabla())
    .getAllByRole('row')
    .filter((r) => within(r).queryAllByRole('columnheader').length === 0)
    .map((r) => [...within(r).queryAllByRole('rowheader'), ...within(r).queryAllByRole('cell')].map((c) => normalizar(c.textContent)))
}

/** Textos de los links del historial, en orden. */
function historial(): string[] {
  return within(seccion('Historial'))
    .getAllByRole('link')
    .map((l) => normalizar(l.textContent))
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

// ---------------------------------------------------------------------------------------
// Datos: grupo con 4 fechas (las mismas que tests/unit/estadisticas.test.ts), escritas
// directo en IndexedDB (sin cola: es lo que bajó de la nube).
// - P1 mar 10/11 2–1: Juan (asist. Tincho), Pedro, Juan.
// - P2 mar 17/11 1–1: Pedro (asist. Juan), Rulo (inv.); un gol de Pedro deshecho.
// - P3 mar 24/11 0–0.
// - P4 mar 1/12  3–1: Juan, Juan (asist. Lucho), Tincho, Pedro (asist. Nico).
// Fede está en el grupo y nunca jugó.
// ---------------------------------------------------------------------------------------

interface Datos {
  grupo: { id: Id; nombre: string; creadoEn: number }
  ids: Record<string, Id>
  jugadores: Jugador[]
  partidos: Partido[]
  pjs: PartidoJugador[]
  eventos: Evento[]
}

let reloj = 0

function nuevoDatos(nombres: Record<string, boolean>): Datos {
  reloj = 0
  const grupo = { id: GRUPO_ID, nombre: 'Fútbol de los martes', creadoEn: ULTIMO - 10 * SEMANA }
  const ids: Record<string, Id> = {}
  const jugadores = Object.entries(nombres).map(([nombre, invitado], i) => {
    ids[nombre] = crypto.randomUUID()
    return { id: ids[nombre], grupoId: grupo.id, nombre, invitado, creadoEn: grupo.creadoEn + i }
  })
  return { grupo, ids, jugadores, partidos: [], pjs: [], eventos: [] }
}

function agregarPartido(d: Datos, empezadoEn: number, equipos: Record<string, Equipo>, terminado = true): Partido {
  const partido: Partido = {
    id: crypto.randomUUID(),
    grupoId: d.grupo.id,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn,
    terminadoEn: terminado ? empezadoEn + HORA : null,
  }
  d.partidos.push(partido)
  for (const [nombre, equipo] of Object.entries(equipos)) d.pjs.push({ partidoId: partido.id, jugadorId: d.ids[nombre], equipo })
  return partido
}

function agregarEvento(d: Datos, p: Partido, tipo: Evento['tipo'], jugadorId: Id | null, eventoRef: Id | null = null): Evento {
  reloj += 1
  const e: Evento = {
    id: crypto.randomUUID(),
    partidoId: p.id,
    tipo,
    jugadorId,
    eventoRef,
    minutoMs: reloj * 60_000,
    creadoEn: p.empezadoEn + reloj * 60_000,
  }
  d.eventos.push(e)
  return e
}

function agregarGol(d: Datos, p: Partido, goleador: string, asistidor?: string): Evento {
  const g = agregarEvento(d, p, 'gol', d.ids[goleador])
  if (asistidor) agregarEvento(d, p, 'asistencia', d.ids[asistidor], g.id)
  return g
}

async function guardarLocal(d: Datos) {
  await db.grupos.put(d.grupo)
  await db.jugadores.bulkPut(d.jugadores)
  await db.partidos.bulkPut(d.partidos)
  await db.partidoJugadores.bulkPut(d.pjs)
  await db.eventos.bulkPut(d.eventos)
}

/** Agregados de estrellas como si los hubiera bajado el último GET. */
async function estrellasLocales(d: Datos, porNombre: Record<string, [cantidad: number, suma: number]>) {
  await db.estrellas.put({
    grupoId: d.grupo.id,
    jugadores: Object.entries(porNombre).map(([n, [cantidad, suma]]) => ({ jugadorId: d.ids[n], cantidad, suma })),
    propiasIncluidas: [],
    bajadoEn: Date.now(),
  })
}

function cuatroFechas() {
  const d = nuevoDatos({ Juan: false, Pedro: false, Tincho: false, Nico: false, Lucho: false, Rulo: true, Fede: false })
  const p1 = agregarPartido(d, ULTIMO - 3 * SEMANA, { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
  agregarGol(d, p1, 'Juan', 'Tincho')
  agregarGol(d, p1, 'Pedro')
  agregarGol(d, p1, 'Juan')
  const p2 = agregarPartido(d, ULTIMO - 2 * SEMANA, { Juan: 'A', Pedro: 'A', Tincho: 'B', Nico: 'B', Rulo: 'B' })
  agregarGol(d, p2, 'Pedro', 'Juan')
  agregarGol(d, p2, 'Rulo')
  const anulado = agregarGol(d, p2, 'Pedro')
  agregarEvento(d, p2, 'deshacer', null, anulado.id)
  const p3 = agregarPartido(d, ULTIMO - SEMANA, { Juan: 'A', Nico: 'A', Pedro: 'B', Rulo: 'B' })
  const p4 = agregarPartido(d, ULTIMO, { Juan: 'A', Tincho: 'A', Lucho: 'A', Pedro: 'B', Nico: 'B' })
  agregarGol(d, p4, 'Juan')
  agregarGol(d, p4, 'Juan', 'Lucho')
  agregarGol(d, p4, 'Tincho')
  agregarGol(d, p4, 'Pedro', 'Nico')
  return { d, p1, p2, p3, p4 }
}

const TABLA_CUATRO_FECHAS = [
  ['Juan', '4', '4', '1', '1,0', '4,5'],
  ['Pedro', '4', '3', '0', '0,8', '3,3'],
  ['Tincho', '3', '1', '1', '0,3', '—'],
  ['Rulo (inv.)', '2', '1', '0', '0,5', '—'],
  ['Lucho', '1', '0', '1', '0,0', '4,0'],
  ['Nico', '4', '0', '1', '0,0', '—'],
]

const HISTORIAL_CUATRO_FECHAS = ['mar 1/12 · 3 – 1', 'mar 24/11 · 0 – 0', 'mar 17/11 · 1 – 1', 'mar 10/11 · 2 – 1']

describe('Estadísticas del grupo (US-08)', () => {
  it('tabla después de 4 fechas', async () => {
    // Dado que el grupo tiene 4 partidos guardados (y estrellas de Juan, Pedro y Lucho)
    const { d } = cuatroFechas()
    await guardarLocal(d)
    await estrellasLocales(d, { Juan: [2, 9], Pedro: [3, 10], Lucho: [1, 4] })

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces veo a cada jugador con partidos jugados, goles, asistencias, promedio de goles
    // por partido y promedio de estrellas, ordenados por goles
    await waitFor(() => expect(filasTabla()).toEqual(TABLA_CUATRO_FECHAS))
    expect(encabezados()).toEqual(['Jugador', 'PJ', 'G', 'A', 'Prom.', '★'])
    expect(screen.getByText(LEYENDA)).toBeVisible()
    expect(screen.queryByText('Todavía no está disponible.')).not.toBeInTheDocument()
    // Y Fede, que nunca jugó un partido terminado, no aparece
    expect(within(tabla()).queryByText(/Fede/)).not.toBeInTheDocument()
  })

  it('tabla después de 4 fechas: se llega desde el hub con "Estadísticas"', async () => {
    const user = userEvent.setup()
    // Dado que el grupo tiene 4 partidos guardados
    const { d } = cuatroFechas()
    await guardarLocal(d)
    const router = abrir(`/g/${d.grupo.id}`)
    // Cuando abro "Estadísticas"
    await user.click(await waitFor(() => accion('Estadísticas')))
    // Entonces veo la tabla
    await esperarRuta(router, `/g/${d.grupo.id}/estadisticas`)
    await waitFor(() => expect(filasTabla()[0]).toEqual(['Juan', '4', '4', '1', '1,0', '—']))
  })

  it('goles deshechos no cuentan', async () => {
    // Dado que a Pedro se le anuló un gol con "Deshacer" (asistido por Juan)
    const d = nuevoDatos({ Juan: false, Pedro: false, Nico: false })
    const p = agregarPartido(d, ULTIMO, { Juan: 'A', Pedro: 'A', Nico: 'B' })
    agregarGol(d, p, 'Pedro')
    const anulado = agregarGol(d, p, 'Pedro', 'Juan')
    agregarEvento(d, p, 'deshacer', null, anulado.id)
    await guardarLocal(d)

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces ese gol no suma en su total (ni la asistencia de Juan)
    await waitFor(() =>
      expect(filasTabla()).toEqual([
        ['Pedro', '1', '1', '0', '1,0', '—'],
        ['Juan', '1', '0', '0', '0,0', '—'],
        ['Nico', '1', '0', '0', '0,0', '—'],
      ]),
    )
    // Y el marcador del partido tampoco lo cuenta
    expect(historial()).toEqual(['mar 1/12 · 1 – 0'])
  })

  it('partido en curso no cuenta', async () => {
    // Dado que hay un partido en curso (Juan 2 goles, Fede 1, Fede nunca terminó un partido)
    const { d } = cuatroFechas()
    const enCurso = agregarPartido(d, Date.now() - 20 * 60_000, { Juan: 'A', Fede: 'A', Pedro: 'B' }, false)
    agregarGol(d, enCurso, 'Juan')
    agregarGol(d, enCurso, 'Juan', 'Fede')
    agregarGol(d, enCurso, 'Fede', 'Pedro')
    await guardarLocal(d)
    await estrellasLocales(d, { Juan: [2, 9], Pedro: [3, 10], Lucho: [1, 4] })

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces sus goles y presencias no aparecen en la tabla ni en el historial
    await waitFor(() => expect(filasTabla()).toEqual(TABLA_CUATRO_FECHAS))
    expect(historial()).toEqual(HISTORIAL_CUATRO_FECHAS)
    // Y el último partido es el último terminado, no el que está en curso
    expect(normalizar(within(seccion('Último partido')).getByRole('link').textContent)).toMatch(/3 – 1/)
  })

  it('partido en curso no cuenta: si es el único partido, se ve el vacío', async () => {
    // Dado que el único partido del grupo está en curso (empezado desde este celular)
    const grupo = await crearGrupo('Fútbol de los martes')
    const juan = await agregarJugador(grupo.id, 'Juan')
    const pedro = await agregarJugador(grupo.id, 'Pedro')
    await empezarPartido({ grupoId: grupo.id, formato: 5, cambioArqueroMin: 6, equipos: { [juan.id]: 'A', [pedro.id]: 'B' } })

    // Cuando abro "Estadísticas" (por el link, para que no redirija al Juego)
    abrir(`/g/${grupo.id}/estadisticas`)

    // Entonces no hay tabla ni historial
    expect(await screen.findByText('Todavía no hay partidos terminados.')).toBeVisible()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Historial' })).not.toBeInTheDocument()
  })

  it('jugador sin estrellas', async () => {
    // Dado que nadie puntuó a Juan (a Pedro sí)
    const d = nuevoDatos({ Juan: false, Pedro: false })
    const p = agregarPartido(d, ULTIMO, { Juan: 'A', Pedro: 'B' })
    agregarGol(d, p, 'Juan')
    await guardarLocal(d)
    await estrellasLocales(d, { Pedro: [1, 3] })

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces su columna ★ muestra "—"
    await waitFor(() =>
      expect(filasTabla()).toEqual([
        ['Juan', '1', '1', '0', '1,0', '—'],
        ['Pedro', '1', '0', '0', '0,0', '3,0'],
      ]),
    )
  })

  it('jugador sin estrellas: la puntuación propia sin subir ya cuenta en ★', async () => {
    // Dado que nadie puntuó a Juan en la nube, pero desde este celular Pedro le puso 4 estrellas
    // y todavía no se subió (sin señal)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    vi.stubGlobal('fetch', fetchSinSenal)
    const d = nuevoDatos({ Juan: false, Pedro: false })
    const p = agregarPartido(d, ULTIMO, { Juan: 'A', Pedro: 'B' })
    await guardarLocal(d)
    const propia: Puntuacion = { id: crypto.randomUUID(), partidoId: p.id, deJugadorId: d.ids['Pedro'], aJugadorId: d.ids['Juan'], estrellas: 4, actualizadoEn: ULTIMO + 2 * HORA }
    await db.puntuaciones.put(propia)

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces Juan muestra 4,0 y Pedro "—"
    await waitFor(() =>
      expect(filasTabla()).toEqual([
        ['Juan', '1', '0', '0', '0,0', '4,0'],
        ['Pedro', '1', '0', '0', '0,0', '—'],
      ]),
    )
  })

  it('nombres repetidos no se mezclan', async () => {
    // Dado dos jugadores distintos llamados "Juan" y "Juan G."
    const d = nuevoDatos({ Juan: false, 'Juan G.': false, Pedro: false })
    const p = agregarPartido(d, ULTIMO, { Juan: 'A', 'Juan G.': 'B', Pedro: 'B' })
    agregarGol(d, p, 'Juan G.', 'Pedro')
    agregarGol(d, p, 'Juan G.')
    agregarGol(d, p, 'Juan')
    await guardarLocal(d)
    await estrellasLocales(d, { Juan: [1, 2], 'Juan G.': [1, 5] })

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces cada uno tiene su propia fila
    await waitFor(() =>
      expect(filasTabla()).toEqual([
        ['Juan G.', '1', '2', '0', '2,0', '5,0'],
        ['Juan', '1', '1', '0', '1,0', '2,0'],
        ['Pedro', '1', '0', '1', '0,0', '—'],
      ]),
    )
  })

  it('resumen del último partido e historial', async () => {
    // Dado que hay partidos terminados
    const { d } = cuatroFechas()
    await guardarLocal(d)

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces veo la tarjeta "Último partido" con fecha, marcador y goleadores
    const ultimo = await waitFor(() => seccion('Último partido'))
    const tarjeta = normalizar(within(ultimo).getByRole('link').textContent)
    expect(tarjeta).toContain('mar 1/12 · 20:05')
    expect(tarjeta).toContain('3 – 1')
    expect(tarjeta).toMatch(/Goles: Juan 2, (Pedro 1, Tincho 1|Tincho 1, Pedro 1)/)
    // Y el "Historial" del más reciente al más viejo
    expect(historial()).toEqual(HISTORIAL_CUATRO_FECHAS)
  })

  it('resumen del último partido e historial: la tarjeta abre el Resumen', async () => {
    const user = userEvent.setup()
    const { d, p4 } = cuatroFechas()
    await guardarLocal(d)
    const router = abrir(`/g/${d.grupo.id}/estadisticas`)
    // Cuando toco la tarjeta "Último partido"
    await user.click(await waitFor(() => within(seccion('Último partido')).getByRole('link')))
    // Entonces se abre su Resumen
    await esperarRuta(router, `/g/${d.grupo.id}/partido/${p4.id}/resumen`)
  })

  it('resumen del último partido e historial: cada partido del historial abre su Resumen', async () => {
    const user = userEvent.setup()
    const { d, p2 } = cuatroFechas()
    await guardarLocal(d)
    const router = abrir(`/g/${d.grupo.id}/estadisticas`)
    // Cuando toco "mar 17/11 · 1 – 1" en el historial
    const link = await waitFor(() =>
      within(seccion('Historial'))
        .getAllByRole('link')
        .find((l) => normalizar(l.textContent) === 'mar 17/11 · 1 – 1')!,
    )
    await user.click(link)
    // Entonces se abre el Resumen de ese partido
    await esperarRuta(router, `/g/${d.grupo.id}/partido/${p2.id}/resumen`)
  })

  it('partido sin goles: cuenta como jugado y se ve "0 – 0"', async () => {
    // Dado que el único partido terminó 0–0
    const d = nuevoDatos({ Juan: false, Pedro: false, Rulo: true })
    agregarPartido(d, ULTIMO, { Juan: 'A', Pedro: 'B', Rulo: 'B' })
    await guardarLocal(d)

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces todos tienen 1 partido jugado sin goles, y el último partido e historial dicen "0 – 0"
    await waitFor(() =>
      expect(filasTabla()).toEqual([
        ['Juan', '1', '0', '0', '0,0', '—'],
        ['Pedro', '1', '0', '0', '0,0', '—'],
        ['Rulo (inv.)', '1', '0', '0', '0,0', '—'],
      ]),
    )
    expect(normalizar(within(seccion('Último partido')).getByRole('link').textContent)).toContain('0 – 0')
    expect(historial()).toEqual(['mar 1/12 · 0 – 0'])
  })

  it('sin partidos terminados: "Todavía no hay partidos terminados." con "Armar partido"', async () => {
    const user = userEvent.setup()
    // Dado un grupo con jugadores pero sin partidos
    const d = nuevoDatos({ Juan: false, Pedro: false })
    await guardarLocal(d)

    // Cuando abro "Estadísticas"
    const router = abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces veo el vacío, sin tabla, y puedo ir a armar
    expect(await screen.findByText('Todavía no hay partidos terminados.')).toBeVisible()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Último partido' })).not.toBeInTheDocument()
    await user.click(accion('Armar partido'))
    await esperarRuta(router, `/g/${d.grupo.id}/armar`)
  })

  it('"‹ Volver" lleva al hub del grupo', async () => {
    const user = userEvent.setup()
    const { d } = cuatroFechas()
    await guardarLocal(d)
    const router = abrir(`/g/${d.grupo.id}/estadisticas`)
    await waitFor(() => expect(filasTabla()).toHaveLength(6))
    expect(screen.getAllByText('Fútbol de los martes').length).toBeGreaterThan(0)
    await user.click(screen.getByRole('link', { name: /Volver/ }))
    await esperarRuta(router, `/g/${d.grupo.id}`)
  })

  it('la tabla se actualiza sola cuando termina un partido', async () => {
    // Dado que estoy mirando las estadísticas y hay un partido en curso con un gol de Fede
    const { d } = cuatroFechas()
    const enCurso = agregarPartido(d, Date.now() - 50 * 60_000, { Fede: 'A', Pedro: 'B' }, false)
    agregarGol(d, enCurso, 'Fede')
    await guardarLocal(d)
    abrir(`/g/${d.grupo.id}/estadisticas`)
    await waitFor(() => expect(filasTabla()).toHaveLength(6))

    // Cuando el partido termina (llega a IndexedDB)
    await db.partidos.put({ ...enCurso, terminadoEn: Date.now() })

    // Entonces Fede aparece y Pedro suma un partido
    await waitFor(() => expect(filasTabla()).toContainEqual(['Fede', '1', '1', '0', '1,0', '—']))
    expect(filasTabla()).toContainEqual(['Pedro', '5', '3', '0', '0,6', '—'])
  })
})

describe('Estadísticas con datos de otro celular (US-08, spec 0.3)', () => {
  it('tabla después de 4 fechas: los partidos y las estrellas llegan de la nube', async () => {
    // Dado que otro celular subió las 4 fechas y puntuaciones (este celular no tiene nada)
    const { d, p2, p3, p4 } = cuatroFechas()
    const { grupo, jugadores, partidos, pjs, eventos } = d
    expect((await subirLote(nube, grupo.id, { grupo, jugadores, partidos, partidoJugadores: pjs, eventos })).status).toBe(200)
    // Solo entre compañeros del mismo equipo en cada partido
    const puntuacion = (de: string, a: string, estrellas: number, p: Partido = p4): Puntuacion => ({
      id: crypto.randomUUID(), // US-12: la nube descarta las puntuaciones sin id
      partidoId: p.id,
      deJugadorId: d.ids[de],
      aJugadorId: d.ids[a],
      estrellas,
      actualizadoEn: p.terminadoEn! + HORA,
    })
    const puntuaciones = [
      puntuacion('Tincho', 'Juan', 4),
      puntuacion('Lucho', 'Juan', 5),
      puntuacion('Nico', 'Pedro', 3),
      puntuacion('Juan', 'Pedro', 3, p2),
      puntuacion('Rulo', 'Pedro', 4, p3),
      puntuacion('Juan', 'Lucho', 4),
      // Al rival no: la nube la descarta
      puntuacion('Pedro', 'Juan', 1),
    ]
    const res = await subirLote(nube, grupo.id, { jugadores: [], partidos: [], partidoJugadores: [], eventos: [], puntuaciones })
    expect(res.status).toBe(200)
    expect(await db.grupos.get(grupo.id)).toBeUndefined()

    // Cuando abro el link de "Estadísticas" en este celular
    abrir(`/g/${grupo.id}/estadisticas`)

    // Entonces veo la misma tabla, el último partido y el historial
    await waitFor(() => expect(filasTabla()).toEqual(TABLA_CUATRO_FECHAS), { timeout: 3000 })
    expect(historial()).toEqual(HISTORIAL_CUATRO_FECHAS)
    expect(normalizar(within(seccion('Último partido')).getByRole('link').textContent)).toContain('3 – 1')
  })
})

// ---------------------------------------------------------------------------------------
// Ganados y perdidos: V / E / D y % de victorias por jugador.
// - region "Ganados y perdidos" con un <table> de columnheaders "Jugador", "V", "E", "D", "%".
// - Resultado de cada partido terminado visto desde el equipo del jugador en ese partido.
// - Orden: V desc → % desc → D asc → nombre. % redondeado y sin decimales ("67%").
// - Leyenda "V: ganados · E: empatados · D: perdidos · %: partidos ganados sobre jugados".
// ---------------------------------------------------------------------------------------

function tablaResultados() {
  return within(seccion('Ganados y perdidos')).getByRole('table')
}

function filasResultados(): string[][] {
  return within(tablaResultados())
    .getAllByRole('row')
    .filter((r) => within(r).queryAllByRole('columnheader').length === 0)
    .map((r) => [...within(r).queryAllByRole('rowheader'), ...within(r).queryAllByRole('cell')].map((c) => normalizar(c.textContent)))
}

describe('Ganados y perdidos por jugador', () => {
  it('después de 4 fechas: V, E, D y % de victorias de cada jugador', async () => {
    // Dado que el grupo tiene 4 partidos guardados (2–1, 1–1, 0–0 y 3–1)
    const { d } = cuatroFechas()
    await guardarLocal(d)

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces veo para cada jugador sus partidos ganados, empatados y perdidos y su % de victorias
    await waitFor(() =>
      expect(filasResultados()).toEqual([
        ['Tincho', '2', '1', '0', '67%'],
        ['Juan', '2', '2', '0', '50%'],
        ['Lucho', '1', '0', '0', '100%'],
        ['Rulo (inv.)', '0', '2', '0', '0%'],
        ['Nico', '0', '2', '2', '0%'],
        ['Pedro', '0', '2', '2', '0%'],
      ]),
    )
    expect(
      within(tablaResultados())
        .getAllByRole('columnheader')
        .map((c) => normalizar(c.textContent)),
    ).toEqual(['Jugador', 'V', 'E', 'D', '%'])
    expect(screen.getByText('V: ganados · E: empatados · D: perdidos · %: partidos ganados sobre jugados')).toBeVisible()
    // Y la tabla de goleadores sigue igual (sin estrellas en este caso)
    expect(filasTabla().map((f) => f.slice(0, 5))).toEqual(TABLA_CUATRO_FECHAS.map((f) => f.slice(0, 5)))
  })

  it('un gol deshecho cambia el resultado y el partido en curso no cuenta', async () => {
    // Dado un partido terminado 1–1 porque el segundo gol de Juan se deshizo
    const d = nuevoDatos({ Juan: false, Pedro: false })
    const p = agregarPartido(d, ULTIMO - SEMANA, { Juan: 'A', Pedro: 'B' })
    agregarGol(d, p, 'Juan')
    agregarGol(d, p, 'Pedro')
    const anulado = agregarGol(d, p, 'Juan')
    agregarEvento(d, p, 'deshacer', null, anulado.id)
    // Y un partido en curso que Pedro va ganando
    const enCurso = agregarPartido(d, ULTIMO, { Juan: 'A', Pedro: 'B' }, false)
    agregarGol(d, enCurso, 'Pedro')
    await guardarLocal(d)

    // Cuando abro "Estadísticas"
    abrir(`/g/${d.grupo.id}/estadisticas`)

    // Entonces los dos tienen un empate y nada más
    await waitFor(() =>
      expect(filasResultados()).toEqual([
        ['Juan', '0', '1', '0', '0%'],
        ['Pedro', '0', '1', '0', '0%'],
      ]),
    )
  })
})
