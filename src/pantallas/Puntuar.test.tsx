// US-11 (#12) Puntuar a los compañeros (1 a 5 estrellas): aviso en el hub y pantalla
// Puntuar `/g/:grupoId/puntuar/:partidoId`. Se monta la app entera con
// `createMemoryRouter(rutas)`; la nube es el Worker real sobre un D1 en memoria.
//
// Interfaz que asumen estos tests (roles y textos exactos de la spec):
// - Hub: texto "Puntuá a tus compañeros del partido del mar 1/12" y acción (link o botón)
//   "Puntuar" → `/g/:grupoId/puntuar/:partidoId`, mientras el último partido terminado haya
//   terminado hace 24 h o menos.
// - Paso "¿Quién sos?": heading "¿Quién sos?", texto "Elegí tu nombre. Lo recordamos en este
//   celular." y un botón por jugador del partido (nombre accesible = nombre del jugador, con
//   " (inv.)" opcional si es invitado). Al tocar uno se guarda en `golappzo:soy:<grupoId>`.
// - Paso "Puntuar": un elemento con texto "Sos Juan · Cambiar" donde "Cambiar" es un botón
//   (vuelve al paso 1); texto "Puntuá a tus compañeros de equipo. Es anónimo: solo se ve el promedio.";
//   las filas están dentro de region/group "Equipo A" / "Equipo B"; cada fila es un
//   `radiogroup` con nombre = nombre del jugador y 5 `radio` con nombres "1 estrella",
//   "2 estrellas", …, "5 estrellas". La puntuación guardada es el radio marcado (checked).
//   Tocar una estrella guarda al instante y muestra "Guardado". Acción "Listo" → hub.
// - Cerrado (> 24 h): "La puntuación de este partido ya cerró." y acción "Volver al grupo".
// - Partido en curso → redirige al Juego.
// - Las puntuaciones propias se guardan en la tabla Dexie `puntuaciones` (ver
//   src/datos/puntuaciones.test.ts) y se suben por la cola.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Grupo, Id, Jugador, Partido, PartidoJugador, Puntuacion } from '../../shared/tipos'
import { crearNube, fetchSinSenal, puntuacionesEnLaNube, subirLote, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { claveMarcador } from '../datos/marcador'
import { rutas } from '../rutas'

const HORA = 60 * 60_000
// Martes 1/12/2026 20:05 hora local; terminó 21:05.
const EMPEZO = new Date(2026, 11, 1, 20, 5).getTime()
const TERMINO = EMPEZO + HORA
const GRUPO_ID = 'PuntuarPuntuarPunt1234'

let nube: Nube

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

const normalizar = (t: string | null) => (t ?? '').replace(/\s+/g, ' ').trim()

function porTextoExacto(texto: string): HTMLElement {
  const candidatos = screen.getAllByText((_, el) => normalizar(el?.textContent ?? null) === texto)
  return candidatos.find((el) => ![...el.children].some((h) => normalizar(h.textContent) === texto)) ?? candidatos[0]
}
function queryPorTextoExacto(texto: string): HTMLElement | null {
  return screen.queryAllByText((_, el) => normalizar(el?.textContent ?? null) === texto)[0] ?? null
}

function accion(nombre: string) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.getByRole('button', { name: nombre })
}
function queryAccion(nombre: string) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.queryByRole('button', { name: nombre })
}

function filaJugador(nombre: string) {
  return screen.getByRole('radiogroup', { name: new RegExp(`^${nombre}( \\(inv\\.\\))?$`) })
}
function queryFilaJugador(nombre: string) {
  return screen.queryByRole('radiogroup', { name: new RegExp(`^${nombre}( \\(inv\\.\\))?$`) })
}
const nombreEstrella = (n: number) => (n === 1 ? '1 estrella' : `${n} estrellas`)
function estrella(nombre: string, n: number) {
  return within(filaJugador(nombre)).getByRole('radio', { name: nombreEstrella(n) })
}
/** Estrellas marcadas de la fila (0 si ninguna). */
function marcadas(nombre: string): number {
  const radios = within(filaJugador(nombre)).getAllByRole('radio')
  const i = radios.findIndex((r) => r.getAttribute('aria-checked') === 'true' || (r as HTMLInputElement).checked)
  return i + 1
}

function seccionEquipo(equipo: Equipo) {
  const nombre = `Equipo ${equipo}`
  return screen.queryByRole('group', { name: nombre }) ?? screen.getByRole('region', { name: nombre })
}

async function esperarRuta(router: ReturnType<typeof abrir>, ruta: string, timeout = 3000) {
  await waitFor(() => expect(router.state.location.pathname).toBe(ruta), { timeout })
}

/** Reloj (solo Date) en `ahora`, avanzando con el tiempo real. */
function relojEn(ahora: number) {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
  vi.setSystemTime(ahora)
}

/**
 * Grupo con Juan, Tincho, Pedro y Nico (A), Rulo y Lucho (B), Fede (del grupo, no jugó) y un partido
 * terminado a las 21:05 (o lo que diga `extra`).
 */
function datosDelGrupo(extra: Partial<Partido> = {}) {
  const grupo: Grupo = { id: GRUPO_ID, nombre: 'Fútbol de los martes', creadoEn: EMPEZO - 7 * 24 * HORA }
  const nombres = ['Juan', 'Tincho', 'Pedro', 'Nico', 'Fede', 'Rulo', 'Lucho']
  const ids: Record<string, Id> = {}
  const jugadores: Jugador[] = nombres.map((nombre, i) => {
    ids[nombre] = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
    return { id: ids[nombre], grupoId: GRUPO_ID, nombre, invitado: false, creadoEn: grupo.creadoEn + i }
  })
  const partido: Partido = {
    id: '12121212-1212-4121-8121-121212121212',
    grupoId: GRUPO_ID,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: EMPEZO,
    terminadoEn: TERMINO,
    ...extra,
  }
  const equipos: Record<string, Equipo> = { Juan: 'A', Tincho: 'A', Pedro: 'A', Nico: 'A', Rulo: 'B', Lucho: 'B' }
  const partidoJugadores: PartidoJugador[] = Object.entries(equipos).map(([n, equipo]) => ({
    partidoId: partido.id,
    jugadorId: ids[n],
    equipo,
  }))
  return { grupo, ids, jugadores, partido, partidoJugadores }
}

/** "Otro celular" ya subió el grupo y el partido: este celular lo baja al abrir el link. */
async function enLaNube(extra: Partial<Partido> = {}) {
  const d = datosDelGrupo(extra)
  const res = await subirLote(nube, GRUPO_ID, {
    grupo: d.grupo,
    jugadores: d.jugadores,
    partidos: [d.partido],
    partidoJugadores: d.partidoJugadores,
    eventos: [],
  })
  expect(res.status).toBe(200)
  return d
}

/** El partido ya está en el IndexedDB de este celular (sin pendientes: vino de la nube). */
async function enElCelular(extra: Partial<Partido> = {}) {
  const d = datosDelGrupo(extra)
  await db.grupos.add(d.grupo)
  await db.jugadores.bulkAdd(d.jugadores)
  await db.partidos.add(d.partido)
  await db.partidoJugadores.bulkAdd(d.partidoJugadores)
  return d
}

const tablaPuntuaciones = () => db.table<Puntuacion>('puntuaciones')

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

describe('Puntuar compañeros (US-11)', () => {
  it('Juan puntúa desde su celular', async () => {
    const user = userEvent.setup()
    // Dado que el partido terminó hace 1 hora y abro el link del grupo en mi celular
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enLaNube()
    const router = abrir(`/g/${GRUPO_ID}`)
    expect(await screen.findByText('Puntuá a tus compañeros del partido del mar 1/12')).toBeVisible()

    // Cuando toco "Puntuar", elijo "Juan" y le pongo 4 estrellas a Pedro
    await user.click(accion('Puntuar'))
    await esperarRuta(router, `/g/${GRUPO_ID}/puntuar/${partido.id}`)
    expect(await screen.findByRole('heading', { name: '¿Quién sos?' })).toBeVisible()
    expect(screen.getByText('Elegí tu nombre. Lo recordamos en este celular.')).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Juan' }))
    await waitFor(() => expect(porTextoExacto('Sos Juan · Cambiar')).toBeVisible())
    expect(screen.getByText('Puntuá a tus compañeros de equipo. Es anónimo: solo se ve el promedio.')).toBeVisible()
    await user.click(estrella('Pedro', 4))

    // Entonces la puntuación queda guardada
    expect(await screen.findByText('Guardado')).toBeVisible()
    expect(marcadas('Pedro')).toBe(4)
    expect(localStorage.getItem(`golappzo:soy:${GRUPO_ID}`)).toBe(ids['Juan'])
    await waitFor(async () =>
      expect(await tablaPuntuaciones().toArray()).toEqual([
        expect.objectContaining({ partidoId: partido.id, deJugadorId: ids['Juan'], aJugadorId: ids['Pedro'], estrellas: 4 }),
      ]),
    )
    await waitFor(() =>
      expect(puntuacionesEnLaNube(nube, partido.id)).toEqual([
        // US-12: la nube no guarda quién puntuó (solo id, a quién y estrellas)
        expect.objectContaining({ a_jugador_id: ids['Pedro'], estrellas: 4 }),
      ]),
    )
    // Y Pedro no ve que fue Juan: lo que baja cualquier celular no dice quién puntuó
    const texto = await (await nube.fetch(`/api/grupos/${GRUPO_ID}`)).text()
    expect(texto).not.toMatch(/deJugadorId|de_jugador_id/)
  })

  it('se recuerda quién soy', async () => {
    // Dado que ya elegí "Juan" en este celular
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])

    // Cuando vuelvo a abrir "Puntuar"
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)

    // Entonces veo "Sos Juan · Cambiar" sin elegir de nuevo
    await waitFor(() => expect(porTextoExacto('Sos Juan · Cambiar')).toBeVisible())
    expect(screen.queryByRole('heading', { name: '¿Quién sos?' })).not.toBeInTheDocument()
    expect(filaJugador('Pedro')).toBeVisible()
  })

  it('"Cambiar" vuelve a "¿Quién sos?" y se puede elegir otro', async () => {
    const user = userEvent.setup()
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await waitFor(() => expect(porTextoExacto('Sos Juan · Cambiar')).toBeVisible())

    await user.click(screen.getByRole('button', { name: 'Cambiar' }))
    expect(await screen.findByRole('heading', { name: '¿Quién sos?' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Nico' }))
    await waitFor(() => expect(porTextoExacto('Sos Nico · Cambiar')).toBeVisible())
    expect(localStorage.getItem(`golappzo:soy:${GRUPO_ID}`)).toBe(ids['Nico'])
  })

  it('"¿Quién sos?" ofrece solo a los que jugaron ese partido', async () => {
    relojEn(TERMINO + HORA)
    const { partido } = await enElCelular()
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    expect(await screen.findByRole('heading', { name: '¿Quién sos?' })).toBeVisible()
    for (const n of ['Juan', 'Tincho', 'Pedro', 'Nico']) expect(screen.getByRole('button', { name: n })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Fede' })).not.toBeInTheDocument()
  })

  it('si el que recuerda el celular no jugó este partido, pregunta "¿Quién sos?"', async () => {
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Fede'])
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    expect(await screen.findByRole('heading', { name: '¿Quién sos?' })).toBeVisible()
    expect(queryPorTextoExacto('Sos Fede · Cambiar')).toBeNull()
  })

  it('no me puedo puntuar', async () => {
    // Cuando estoy puntuando como Juan
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await waitFor(() => expect(filaJugador('Pedro')).toBeVisible())

    // Entonces Juan no aparece en la lista
    expect(queryFilaJugador('Juan')).not.toBeInTheDocument()
    // Y aparecen solo sus compañeros del Equipo A, con 5 estrellas cada uno
    expect(within(seccionEquipo('A')).getByRole('radiogroup', { name: 'Tincho' })).toBeVisible()
    expect(within(seccionEquipo('A')).getByRole('radiogroup', { name: 'Pedro' })).toBeVisible()
    expect(within(seccionEquipo('A')).getByRole('radiogroup', { name: 'Nico' })).toBeVisible()
    expect(queryFilaJugador('Fede')).not.toBeInTheDocument()
    for (const n of ['Tincho', 'Pedro', 'Nico']) {
      expect(within(filaJugador(n)).getAllByRole('radio')).toHaveLength(5)
      expect(marcadas(n)).toBe(0)
    }
  })

  it('solo puntúo a mi equipo: los rivales no aparecen', async () => {
    // Dado que jugué en el Equipo A
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await waitFor(() => expect(filaJugador('Pedro')).toBeVisible())

    // Entonces no veo a Rulo ni a Lucho (Equipo B) ni ninguna sección del rival
    expect(queryFilaJugador('Rulo')).not.toBeInTheDocument()
    expect(queryFilaJugador('Lucho')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Equipo B' })).not.toBeInTheDocument()
    expect(screen.getByText('Puntuá a tus compañeros de equipo. Es anónimo: solo se ve el promedio.')).toBeVisible()
  })

  it('si soy del Equipo B, puntúo solo a los del B', async () => {
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Rulo'])
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await waitFor(() => expect(filaJugador('Lucho')).toBeVisible())
    expect(within(seccionEquipo('B')).getByRole('radiogroup', { name: 'Lucho' })).toBeVisible()
    for (const n of ['Juan', 'Tincho', 'Pedro', 'Nico']) expect(queryFilaJugador(n)).not.toBeInTheDocument()
  })

  it('cambiar una puntuación', async () => {
    const user = userEvent.setup()
    // Dado que le puse 4 estrellas a Pedro
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await user.click(await waitFor(() => estrella('Pedro', 4)))
    await waitFor(() => expect(marcadas('Pedro')).toBe(4))
    cleanup()
    // (al volver a abrir se precarga lo que ya di)
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await waitFor(() => expect(marcadas('Pedro')).toBe(4))

    // Cuando toco la tercera estrella
    await user.click(estrella('Pedro', 3))

    // Entonces queda en 3 y hay una sola puntuación de Juan a Pedro para ese partido
    await waitFor(() => expect(marcadas('Pedro')).toBe(3))
    await waitFor(async () =>
      expect(await tablaPuntuaciones().toArray()).toEqual([
        expect.objectContaining({ deJugadorId: ids['Juan'], aJugadorId: ids['Pedro'], estrellas: 3 }),
      ]),
    )
  })

  it('saltear', async () => {
    const user = userEvent.setup()
    relojEn(TERMINO + HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])
    const router = abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await waitFor(() => expect(filaJugador('Pedro')).toBeVisible())

    // Cuando toco "Listo" sin puntuar a nadie
    await user.click(accion('Listo'))

    // Entonces vuelvo al grupo y no se guarda nada
    await esperarRuta(router, `/g/${GRUPO_ID}`)
    expect(await tablaPuntuaciones().count()).toBe(0)
    expect((await db.pendientes.toArray()).filter((p) => p.entidad === ('puntuacion' as string))).toEqual([])
  })

  it('plazo vencido', async () => {
    const user = userEvent.setup()
    // Dado que el partido terminó hace 25 horas
    relojEn(TERMINO + 25 * HORA)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])

    // Cuando abro su pantalla de puntuar
    const router = abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)

    // Entonces veo "La puntuación de este partido ya cerró."
    expect(await screen.findByText('La puntuación de este partido ya cerró.')).toBeVisible()
    expect(screen.queryAllByRole('radio')).toHaveLength(0)
    expect(screen.queryByRole('heading', { name: '¿Quién sos?' })).not.toBeInTheDocument()
    await user.click(accion('Volver al grupo'))
    await esperarRuta(router, `/g/${GRUPO_ID}`)
  })

  it('puntuar sin señal', async () => {
    const user = userEvent.setup()
    // Dado que no tengo internet y el partido está en mi celular
    relojEn(TERMINO + HORA)
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    vi.stubGlobal('fetch', fetchSinSenal)
    await enLaNube() // (en la nube ya están el grupo y el partido)
    const { ids, partido } = await enElCelular()
    localStorage.setItem(`golappzo:soy:${GRUPO_ID}`, ids['Juan'])
    abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)

    // Cuando puntúo a 3 compañeros
    await user.click(await waitFor(() => estrella('Tincho', 5)))
    await user.click(estrella('Pedro', 4))
    await user.click(estrella('Nico', 2))
    await waitFor(async () => expect(await tablaPuntuaciones().count()).toBe(3))
    expect(puntuacionesEnLaNube(nube, partido.id)).toEqual([])

    // Entonces se suben cuando vuelve la señal
    onLine.mockReturnValue(true)
    vi.stubGlobal('fetch', nube.fetch)
    act(() => {
      window.dispatchEvent(new Event('online'))
    })
    await waitFor(() =>
      expect(puntuacionesEnLaNube(nube, partido.id).map((f) => [f.a_jugador_id, f.estrellas]).sort()).toEqual(
        [
          [ids['Tincho'], 5],
          [ids['Pedro'], 4],
          [ids['Nico'], 2],
        ].sort(),
      ),
    )
  })

  it('si el partido sigue en curso, puntuar redirige al Juego', async () => {
    const { partido } = await enElCelular({ empezadoEn: Date.now() - 10 * 60_000, terminadoEn: null })
    localStorage.setItem(claveMarcador(partido.id), '1')
    const router = abrir(`/g/${GRUPO_ID}/puntuar/${partido.id}`)
    await esperarRuta(router, `/g/${GRUPO_ID}/partido/${partido.id}`)
  })
})

describe('Aviso en el hub (US-11)', () => {
  it('pasadas 24 h ya no aparece el aviso para puntuar', async () => {
    relojEn(TERMINO + 25 * HORA)
    await enElCelular()
    abrir(`/g/${GRUPO_ID}`)
    await waitFor(() => expect(accion('Armar partido')).toBeVisible())
    expect(screen.queryByText(/^Puntuá a tus compañeros/)).not.toBeInTheDocument()
    expect(queryAccion('Puntuar')).not.toBeInTheDocument()
  })

  it('con un partido en curso y ninguno terminado no hay aviso', async () => {
    await enElCelular({ empezadoEn: Date.now() - 10 * 60_000, terminadoEn: null })
    abrir(`/g/${GRUPO_ID}`)
    await waitFor(() => expect(accion('Ver partido')).toBeVisible())
    expect(screen.queryByText(/^Puntuá a tus compañeros/)).not.toBeInTheDocument()
  })
})
