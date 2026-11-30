// US-03 (#3) y US-02 (#2): pantalla Armado `/g/:grupoId/armar`, hub con partido en curso y
// la versión mínima del Juego (botones agrupados por equipo). Se monta la app entera con
// `createMemoryRouter(rutas)`, como en src/rutas.test.tsx; la nube es el Worker real sobre
// un D1 en memoria (tests/unit/nube.ts).
//
// Armado en dos pasos (pedido de Pablo: "primero se arme el partido y antes de ponerle
// iniciar ahí se armen los equipos"). Misma ruta, el paso es estado interno:
// - Paso 1, h1 "Armar partido": formato, cambio de arquero, "+ Invitado", resumen
//   "Presentes: N de M" (M = jugadores del formato) y la lista con casilla de presente por
//   jugador, SIN botones de equipo. Botón principal "Armar equipos", deshabilitado con menos
//   de 2 presentes y con el motivo "Elegí al menos 2 jugadores" debajo. "‹ Volver" (link de
//   la barra) lleva al hub.
// - Paso 2, h1 "Equipos": solo los presentes, cada uno en un listitem con su nombre y los
//   botones "A"/"B" (aria-pressed); resumen "Presentes: N · Equipo A: x · Equipo B: y";
//   un único "‹ Volver" que es un botón y vuelve al paso 1 conservando presentes,
//   asignaciones, formato e intervalo; botón principal "Iniciar partido" (deshabilitado con
//   los mismos motivos que antes) y el diálogo de desparejos con "Empezar igual" / "Volver".
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent, { type UserEvent } from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Id, Partido } from '../../shared/tipos'
import {
  crearNube,
  fetchSinSenal,
  jugadoresEnLaNube,
  partidoJugadoresEnLaNube,
  partidosEnLaNube,
  type Nube,
} from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { rutas } from '../rutas'

const DOCE = ['Pablo', 'Juan', 'Tincho', 'Nico', 'Lucho', 'Fede', 'Santi', 'Gonza', 'Mati', 'Rodri', 'Facu', 'Ezequiel']
const RUTA_JUEGO = /^\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})$/

let nube: Nube

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

function escapar(texto: string) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Los ítems de navegación pueden ser botones o links: lo que importa es el nombre. */
function accion(nombre: string) {
  return screen.queryByRole('button', { name: nombre }) ?? screen.getByRole('link', { name: nombre })
}

function queryAccion(nombre: string) {
  return screen.queryByRole('button', { name: nombre }) ?? screen.queryByRole('link', { name: nombre })
}

/** Casilla de presente de un jugador en el paso 1 (su nombre accesible es el nombre, con "Invitado" opcional). */
function casilla(nombre: string) {
  return screen.getByRole('checkbox', { name: new RegExp(`^${escapar(nombre)}( Invitado)?$`) })
}

/**
 * Fila (listitem) de un jugador, en cualquiera de los dos pasos: el ítem que tiene un texto
 * exactamente igual al nombre (el cartel "Invitado" va aparte).
 */
function fila(nombre: string) {
  const li = screen.getAllByRole('listitem').find((item) => within(item).queryByText(nombre) !== null)
  if (!li) throw new Error(`No encontré la fila de ${nombre}`)
  return li
}

function queryFila(nombre: string) {
  return screen.queryAllByRole('listitem').find((item) => within(item).queryByText(nombre) !== null) ?? null
}

/** Botón "A" o "B" de la fila en el paso 2 (se acepta "A" o "Equipo A" como nombre accesible). */
function botonEquipo(nombre: string, equipo: Equipo) {
  return within(fila(nombre)).getByRole('button', { name: new RegExp(`^(Equipo )?${equipo}$`) })
}

function queryBotonEquipo(nombre: string, equipo: Equipo) {
  return within(fila(nombre)).queryByRole('button', { name: new RegExp(`^(Equipo )?${equipo}$`) })
}

/** Paso 1: marca presentes a los nombres que todavía no lo están. */
async function marcar(user: UserEvent, nombres: string[]) {
  for (const nombre of nombres) if (!(casilla(nombre) as HTMLInputElement).checked) await user.click(casilla(nombre))
}

/** Paso 1 → paso 2: toca "Armar equipos" y espera el título "Equipos". */
async function armarEquipos(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: 'Armar equipos' }))
  expect(await screen.findByRole('heading', { name: 'Equipos' })).toBeVisible()
}

/** Paso 2 → paso 1: el único "‹ Volver" de la pantalla es un botón que vuelve a "Armar partido". */
async function volverAlPaso1(user: UserEvent) {
  await user.click(screen.getByRole('button', { name: '‹ Volver' }))
  expect(await screen.findByRole('heading', { name: 'Armar partido' })).toBeVisible()
}

/** Paso 2: asigna equipos (los primeros `enA` al A y el resto al B). */
async function asignarEquipos(user: UserEvent, nombres: string[], enA: number) {
  for (const [i, nombre] of nombres.entries()) await user.click(botonEquipo(nombre, i < enA ? 'A' : 'B'))
}

/** Flujo completo hasta el paso 2: marca presentes, "Armar equipos" y asigna equipos. */
async function armar(user: UserEvent, nombres: string[], enA: number) {
  await marcar(user, nombres)
  await armarEquipos(user)
  await asignarEquipos(user, nombres, enA)
}

function botonIniciar() {
  return screen.getByRole('button', { name: 'Iniciar partido' })
}

/** Espera el paso 1 de Armado con la lista de jugadores ya cargada (todos los tests tienen jugadores). */
async function esperarArmado() {
  expect(await screen.findByRole('heading', { name: 'Armar partido' })).toBeVisible()
  expect((await screen.findAllByRole('checkbox')).length).toBeGreaterThan(0)
}

/** Diálogo modal (se acepta role dialog o alertdialog). */
async function dialogo() {
  return screen.queryByRole('alertdialog') ?? (await screen.findByRole('dialog'))
}

/** Columna/grupo de un equipo en el Juego (se acepta role group o region con nombre "Equipo A"). */
function columnaEquipo(equipo: Equipo) {
  const nombre = `Equipo ${equipo}`
  return screen.queryByRole('group', { name: nombre }) ?? screen.getByRole('region', { name: nombre })
}

async function grupoCon(nombres: string[], invitados: string[] = []) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const n of nombres) ids[n] = (await agregarJugador(grupo.id, n)).id
  for (const n of invitados) ids[n] = (await agregarJugador(grupo.id, n, { invitado: true })).id
  return { grupo, ids }
}

/** Partido escrito directo en IndexedDB (sin pasar por la pantalla). */
async function partidoGuardado(grupoId: Id, equipos: Record<Id, Equipo>, extra: Partial<Partido> = {}) {
  const partido: Partido = {
    id: crypto.randomUUID(),
    grupoId,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: Date.now() - 2 * 60 * 60_000,
    terminadoEn: Date.now() - 60 * 60_000,
    ...extra,
  }
  await db.partidos.add(partido)
  await db.partidoJugadores.bulkAdd(
    Object.entries(equipos).map(([jugadorId, equipo]) => ({ partidoId: partido.id, jugadorId, equipo })),
  )
  return partido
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
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Armado (US-03)', () => {
  it('partido de 5 con 10 presentes', async () => {
    const user = userEvent.setup()
    // Dado que tengo 12 jugadores en el grupo y vinieron 10
    const { grupo, ids } = await grupoCon(DOCE)
    const vinieron = DOCE.slice(0, 10)
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    expect(screen.getByText('Presentes: 0 de 10')).toBeVisible()

    // Cuando marco los 10 presentes, elijo "Fútbol 5", toco "Armar equipos" y asigno 5 a cada equipo
    await marcar(user, vinieron)
    await user.click(screen.getByRole('button', { name: 'Fútbol 5' }))
    expect(screen.getByRole('button', { name: 'Fútbol 5' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Presentes: 10 de 10')).toBeVisible()
    await armarEquipos(user)
    await asignarEquipos(user, vinieron, 5)
    expect(screen.getByText('Presentes: 10 · Equipo A: 5 · Equipo B: 5')).toBeVisible()

    // Entonces puedo tocar "Iniciar partido"
    expect(botonIniciar()).toBeEnabled()
    await user.click(botonIniciar())

    // Y se navega al Juego del partido nuevo, sin diálogo (equipos parejos)
    await waitFor(() => expect(router.state.location.pathname).toMatch(RUTA_JUEGO))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    const [, grupoId, partidoId] = router.state.location.pathname.match(RUTA_JUEGO)!
    expect(grupoId).toBe(grupo.id)

    // Y la pantalla de juego muestra los 10 botones agrupados por color de equipo
    await waitFor(() => expect(within(columnaEquipo('A')).getAllByRole('button')).toHaveLength(5))
    expect(within(columnaEquipo('B')).getAllByRole('button')).toHaveLength(5)
    for (const [i, nombre] of vinieron.entries()) {
      const columna = columnaEquipo(i < 5 ? 'A' : 'B')
      expect(within(columna).getByRole('button', { name: new RegExp(`^${escapar(nombre)}\\b`) })).toBeVisible()
    }
    expect(screen.queryByRole('button', { name: /^Facu\b/ })).not.toBeInTheDocument()

    // Y el partido quedó guardado (F5, 60 min, en curso) y este celular lo marca
    const partido = await db.partidos.get(partidoId)
    expect(partido).toMatchObject({ grupoId: grupo.id, formato: 5, duracionMin: 60, cambioArqueroMin: 6, terminadoEn: null })
    const pjs = await db.partidoJugadores.where('partidoId').equals(partidoId).toArray()
    expect(pjs).toHaveLength(10)
    expect(pjs.find((pj) => pj.jugadorId === ids['Pablo'])?.equipo).toBe('A')
    expect(pjs.find((pj) => pj.jugadorId === ids['Rodri'])?.equipo).toBe('B')
    expect(localStorage.getItem(`golappzo:marcador:${partidoId}`)).toBe('1')
  })

  it('equipos desparejos', async () => {
    const user = userEvent.setup()
    // Dado que asigné 6 jugadores al Equipo A y 4 al B
    const { grupo } = await grupoCon(DOCE)
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await armar(user, DOCE.slice(0, 10), 6)
    expect(screen.getByText('Presentes: 10 · Equipo A: 6 · Equipo B: 4')).toBeVisible()

    // Cuando toco "Iniciar partido"
    await user.click(botonIniciar())

    // Entonces la app me avisa
    const aviso = await dialogo()
    expect(within(aviso).getByText('Los equipos tienen distinta cantidad (6 contra 4). ¿Empezar igual?')).toBeVisible()

    // ("Volver" cierra el aviso sin empezar y me deja en el paso 2)
    await user.click(within(aviso).getByRole('button', { name: 'Volver' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
    expect(screen.getByRole('heading', { name: 'Equipos' })).toBeVisible()
    expect(await db.partidos.count()).toBe(0)

    // Y si toco "Empezar igual" empieza el partido
    await user.click(botonIniciar())
    await user.click(within(await dialogo()).getByRole('button', { name: 'Empezar igual' }))
    await waitFor(() => expect(router.state.location.pathname).toMatch(RUTA_JUEGO))
    const partidoId = router.state.location.pathname.match(RUTA_JUEGO)![2]
    const pjs = await db.partidoJugadores.where('partidoId').equals(partidoId).toArray()
    expect(pjs.filter((pj) => pj.equipo === 'A')).toHaveLength(6)
    expect(pjs.filter((pj) => pj.equipo === 'B')).toHaveLength(4)
  })

  it('intervalo de arquero configurado', async () => {
    const user = userEvent.setup()
    // Dado que estoy armando el partido
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    expect(screen.getByText('6 min')).toBeVisible()

    // Cuando pongo el cambio de arquero en 10 min y empiezo el partido
    const mas = screen.getByRole('button', { name: 'Sumar un minuto' })
    for (let i = 0; i < 4; i++) await user.click(mas)
    expect(screen.getByText('10 min')).toBeVisible()
    await armar(user, ['Juan', 'Pedro'], 1)
    await user.click(botonIniciar())

    // Entonces el partido queda guardado con cambio de arquero cada 10 minutos
    await waitFor(() => expect(router.state.location.pathname).toMatch(RUTA_JUEGO))
    const partidoId = router.state.location.pathname.match(RUTA_JUEGO)![2]
    expect((await db.partidos.get(partidoId))?.cambioArqueroMin).toBe(10)
  })

  it('el cambio de arquero no baja de 1 ni pasa de 30 min', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    const menos = screen.getByRole('button', { name: 'Restar un minuto' })
    for (let i = 0; i < 6; i++) if (!(menos as HTMLButtonElement).disabled) await user.click(menos)
    expect(screen.getByText('1 min')).toBeVisible()
    if (!(menos as HTMLButtonElement).disabled) await user.click(menos)
    expect(screen.getByText('1 min')).toBeVisible()
    const mas = screen.getByRole('button', { name: 'Sumar un minuto' })
    for (let i = 0; i < 30; i++) if (!(mas as HTMLButtonElement).disabled) await user.click(mas)
    expect(screen.getByText('30 min')).toBeVisible()
  })

  it('intervalo por defecto', async () => {
    // Dado que el grupo no tiene partidos anteriores
    const { grupo } = await grupoCon(['Juan', 'Pedro'])

    // Cuando abro "Armar partido"
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Entonces el cambio de arquero dice "6 min" y el formato es "Fútbol 5"
    expect(screen.getByText('6 min')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Fútbol 5' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'Fútbol 7' })).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('10 jugadores')).toBeVisible()
    expect(screen.getByText('Cambio de arquero cada')).toBeVisible()
  })

  it('con un partido anterior arranca con su formato e intervalo, y "Fútbol 7" muestra "14 jugadores"', async () => {
    const user = userEvent.setup()
    // Dado que el último partido fue Fútbol 7 con cambio cada 8 min
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    await partidoGuardado(grupo.id, { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' }, { formato: 7, cambioArqueroMin: 8 })

    // Cuando abro "Armar partido"
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Entonces arranca en Fútbol 7 y 8 min, y el resumen compara contra 14
    await waitFor(() => expect(screen.getByRole('button', { name: 'Fútbol 7' })).toHaveAttribute('aria-pressed', 'true'))
    expect(screen.getByText('8 min')).toBeVisible()
    expect(screen.getByText('14 jugadores')).toBeVisible()
    expect(screen.getByText('Presentes: 0 de 14')).toBeVisible()

    // Y puedo volver a Fútbol 5
    await user.click(screen.getByRole('button', { name: 'Fútbol 5' }))
    expect(screen.getByText('10 jugadores')).toBeVisible()
    expect(screen.getByText('Presentes: 0 de 10')).toBeVisible()
  })

  it('falta asignar equipo', async () => {
    const user = userEvent.setup()
    // Dado que marqué 10 presentes y 1 no tiene equipo
    const { grupo } = await grupoCon(DOCE)
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await marcar(user, DOCE.slice(0, 10))
    await armarEquipos(user)
    await asignarEquipos(user, DOCE.slice(0, 9), 5)
    expect(screen.getByText('Presentes: 10 · Equipo A: 5 · Equipo B: 4')).toBeVisible()

    // Entonces "Iniciar partido" está deshabilitado y dice "Falta asignar equipo a 1 presente"
    expect(botonIniciar()).toBeDisabled()
    expect(screen.getByText('Falta asignar equipo a 1 presente')).toBeVisible()

    // (con 2 sin equipo, en plural: vuelvo al paso 1 y marco uno más)
    await volverAlPaso1(user)
    await marcar(user, [DOCE[10]])
    await armarEquipos(user)
    expect(screen.getByText('Falta asignar equipo a 2 presentes')).toBeVisible()
    expect(botonIniciar()).toBeDisabled()
  })

  it('sin un jugador en cada equipo, "Iniciar partido" está deshabilitado y dice "Asigná al menos un jugador a cada equipo"', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    // Dado que paso al armado de equipos y nadie tiene equipo
    await marcar(user, ['Juan', 'Pedro'])
    await armarEquipos(user)
    expect(botonIniciar()).toBeDisabled()
    expect(screen.getByText('Asigná al menos un jugador a cada equipo')).toBeVisible()
    // Dado que están los dos en el A
    await asignarEquipos(user, ['Juan', 'Pedro'], 2)
    expect(botonIniciar()).toBeDisabled()
    expect(screen.getByText('Asigná al menos un jugador a cada equipo')).toBeVisible()
    // Cuando paso a Pedro al B se habilita
    await user.click(botonEquipo('Pedro', 'B'))
    expect(botonIniciar()).toBeEnabled()
    expect(screen.queryByText('Asigná al menos un jugador a cada equipo')).not.toBeInTheDocument()
  })

  it('en el paso 1 no se ven botones de equipo ni "Iniciar partido"', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Dado que estoy en "Armar partido"
    // Cuando marco a Juan presente
    await marcar(user, ['Juan'])
    expect(casilla('Juan')).toBeChecked()

    // Entonces su fila no tiene botones A/B (los equipos se arman en el paso 2)
    expect(queryBotonEquipo('Juan', 'A')).not.toBeInTheDocument()
    expect(queryBotonEquipo('Juan', 'B')).not.toBeInTheDocument()
    expect(queryBotonEquipo('Pedro', 'A')).not.toBeInTheDocument()
    // Y el botón principal es "Armar equipos", no "Iniciar partido" ni "Empezar partido"
    expect(screen.getByRole('button', { name: 'Armar equipos' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Iniciar partido' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Empezar partido' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Equipos' })).not.toBeInTheDocument()
  })

  it('"Armar equipos" está deshabilitado con menos de 2 presentes y dice "Elegí al menos 2 jugadores"', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    const armarBtn = screen.getByRole('button', { name: 'Armar equipos' })

    // Dado que no marqué a nadie
    // Entonces "Armar equipos" está deshabilitado, con el motivo
    expect(armarBtn).toBeDisabled()
    expect(screen.getByText('Elegí al menos 2 jugadores')).toBeVisible()

    // Dado que marqué a uno solo, sigue deshabilitado
    await marcar(user, ['Juan'])
    expect(screen.getByText('Presentes: 1 de 10')).toBeVisible()
    expect(armarBtn).toBeDisabled()
    expect(screen.getByText('Elegí al menos 2 jugadores')).toBeVisible()
    // (tocarlo no hace nada)
    await user.click(armarBtn)
    expect(screen.getByRole('heading', { name: 'Armar partido' })).toBeVisible()

    // Cuando marco al segundo se habilita y el motivo desaparece
    await marcar(user, ['Pedro'])
    expect(screen.getByText('Presentes: 2 de 10')).toBeVisible()
    expect(armarBtn).toBeEnabled()
    expect(screen.queryByText('Elegí al menos 2 jugadores')).not.toBeInTheDocument()
  })

  it('el paso 2 "Equipos" muestra solo a los presentes, cada uno con sus botones A/B', async () => {
    const user = userEvent.setup()
    // Dado que el grupo tiene 4 jugadores y vinieron Juan y Tincho
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho', 'Nico'])
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await marcar(user, ['Juan', 'Tincho'])

    // Cuando toco "Armar equipos"
    await armarEquipos(user)

    // Entonces estoy en el paso 2, en la misma ruta
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
    expect(screen.queryByRole('heading', { name: 'Armar partido' })).not.toBeInTheDocument()
    // Y veo solo a los presentes, sin casillas
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0)
    expect(queryFila('Pedro')).toBeNull()
    expect(queryFila('Nico')).toBeNull()
    expect(screen.queryByText('Pedro')).not.toBeInTheDocument()
    for (const nombre of ['Juan', 'Tincho']) {
      expect(botonEquipo(nombre, 'A')).toHaveAttribute('aria-pressed', 'false')
      expect(botonEquipo(nombre, 'B')).toHaveAttribute('aria-pressed', 'false')
    }
    // Y el contador por equipo
    expect(screen.getByText('Presentes: 2 · Equipo A: 0 · Equipo B: 0')).toBeVisible()
    // Y no están los controles del paso 1
    expect(screen.queryByRole('button', { name: 'Fútbol 5' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sumar un minuto' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '+ Invitado' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Armar equipos' })).not.toBeInTheDocument()
    // Y el botón principal es "Iniciar partido"
    expect(botonIniciar()).toBeVisible()
  })

  it('tocar el equipo elegido otra vez lo deja sin equipo, y el contador por equipo se actualiza', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await marcar(user, ['Juan', 'Pedro'])
    await armarEquipos(user)

    // Cuando pongo a Juan en el A
    await user.click(botonEquipo('Juan', 'A'))
    expect(botonEquipo('Juan', 'A')).toHaveAttribute('aria-pressed', 'true')
    expect(botonEquipo('Juan', 'B')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Presentes: 2 · Equipo A: 1 · Equipo B: 0')).toBeVisible()

    // Cuando toco "A" otra vez queda sin equipo
    await user.click(botonEquipo('Juan', 'A'))
    expect(botonEquipo('Juan', 'A')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Presentes: 2 · Equipo A: 0 · Equipo B: 0')).toBeVisible()

    // Cuando lo paso al B
    await user.click(botonEquipo('Juan', 'B'))
    expect(botonEquipo('Juan', 'B')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Presentes: 2 · Equipo A: 0 · Equipo B: 1')).toBeVisible()
  })

  it('"‹ Volver" en el paso 2 regresa al paso 1 sin perder presentes, asignaciones, formato ni intervalo', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho', 'Nico'])
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Dado que elegí Fútbol 7, cambio cada 8 min, marqué 3 presentes y en el paso 2 puse a Juan en el A y a Pedro en el B
    await user.click(screen.getByRole('button', { name: 'Fútbol 7' }))
    for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Sumar un minuto' }))
    await marcar(user, ['Juan', 'Pedro', 'Tincho'])
    await armarEquipos(user)
    await user.click(botonEquipo('Juan', 'A'))
    await user.click(botonEquipo('Pedro', 'B'))

    // (en el paso 2 hay un solo "‹ Volver" y es el que vuelve al paso 1, no al hub)
    expect(screen.getAllByRole('button', { name: '‹ Volver' })).toHaveLength(1)
    expect(screen.queryByRole('link', { name: '‹ Volver' })).not.toBeInTheDocument()

    // Cuando toco "‹ Volver"
    await volverAlPaso1(user)

    // Entonces sigo en el armado (misma ruta, sin partido creado)
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
    expect(await db.partidos.count()).toBe(0)
    // Y siguen marcados los mismos presentes, con el formato y el intervalo que elegí
    expect(casilla('Juan')).toBeChecked()
    expect(casilla('Pedro')).toBeChecked()
    expect(casilla('Tincho')).toBeChecked()
    expect(casilla('Nico')).not.toBeChecked()
    expect(screen.getByText('Presentes: 3 de 14')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Fútbol 7' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('8 min')).toBeVisible()

    // Y al volver a "Armar equipos" están las asignaciones como las dejé
    await armarEquipos(user)
    expect(botonEquipo('Juan', 'A')).toHaveAttribute('aria-pressed', 'true')
    expect(botonEquipo('Pedro', 'B')).toHaveAttribute('aria-pressed', 'true')
    expect(botonEquipo('Tincho', 'A')).toHaveAttribute('aria-pressed', 'false')
    expect(botonEquipo('Tincho', 'B')).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText('Presentes: 3 · Equipo A: 1 · Equipo B: 1')).toBeVisible()
  })

  it('si en el paso 1 desmarco a un jugador que ya tenía equipo, pierde el equipo', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Dado que Juan estaba en el A y Pedro en el B
    await armar(user, ['Juan', 'Pedro', 'Tincho'], 1)
    expect(botonEquipo('Juan', 'A')).toHaveAttribute('aria-pressed', 'true')

    // Cuando vuelvo al paso 1 y desmarco a Juan
    await volverAlPaso1(user)
    await user.click(casilla('Juan'))
    expect(screen.getByText('Presentes: 2 de 10')).toBeVisible()

    // Entonces en el paso 2 Juan ya no aparece
    await armarEquipos(user)
    expect(queryFila('Juan')).toBeNull()
    expect(screen.getByText('Presentes: 2 · Equipo A: 0 · Equipo B: 2')).toBeVisible()

    // Y si lo vuelvo a marcar, vuelve sin equipo
    await volverAlPaso1(user)
    await user.click(casilla('Juan'))
    await armarEquipos(user)
    expect(botonEquipo('Juan', 'A')).toHaveAttribute('aria-pressed', 'false')
    expect(botonEquipo('Juan', 'B')).toHaveAttribute('aria-pressed', 'false')
    // Y los demás conservan el suyo
    expect(botonEquipo('Pedro', 'B')).toHaveAttribute('aria-pressed', 'true')
  })

  it('los habituales se listan en orden alfabético y la pantalla tiene "‹ Volver" y el nombre del grupo', async () => {
    const { grupo } = await grupoCon(['Tincho', 'ángel', 'Bruno'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    const casillas = screen.getAllByRole('checkbox')
    expect(casillas).toEqual([casilla('ángel'), casilla('Bruno'), casilla('Tincho')])
    expect(accion('‹ Volver')).toBeVisible()
    expect(screen.getByText('Fútbol de los martes')).toBeVisible()
  })

  it('en el paso 1, "‹ Volver" lleva al hub', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan'])
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await user.click(accion('‹ Volver'))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}`))
  })

  it('el "atrás" del celular en el paso 2 vuelve a "Armar partido" con los presentes conservados', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho', 'Nico'])
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Dado que marqué 3 presentes, elegí Fútbol 7 y toqué "Armar equipos"
    await user.click(screen.getByRole('button', { name: 'Fútbol 7' }))
    await marcar(user, ['Juan', 'Pedro', 'Tincho'])
    await armarEquipos(user)
    expect(router.state.location.search).toBe('?paso=equipos')
    await user.click(botonEquipo('Juan', 'A'))

    // Cuando navego atrás (el botón "atrás" del celular)
    await act(() => router.navigate(-1))

    // Entonces veo "Armar partido" en la misma ruta, sin el paso en la URL
    expect(await screen.findByRole('heading', { name: 'Armar partido' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Equipos' })).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
    expect(router.state.location.search).toBe('')
    // Y siguen marcados los mismos presentes, con el formato elegido
    expect(casilla('Juan')).toBeChecked()
    expect(casilla('Pedro')).toBeChecked()
    expect(casilla('Tincho')).toBeChecked()
    expect(casilla('Nico')).not.toBeChecked()
    expect(screen.getByText('Presentes: 3 de 14')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Fútbol 7' })).toHaveAttribute('aria-pressed', 'true')

    // Y al volver a "Armar equipos" la asignación sigue como la dejé
    await armarEquipos(user)
    expect(botonEquipo('Juan', 'A')).toHaveAttribute('aria-pressed', 'true')
    expect(await db.partidos.count()).toBe(0)
  })

  it('entrar directo a "?paso=equipos" sin presentes muestra el paso 1', async () => {
    const user = userEvent.setup()
    // Dado un grupo con jugadores y ningún presente marcado (recarga o link directo)
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho'])

    // Cuando abro directo "/armar?paso=equipos"
    const router = abrir(`/g/${grupo.id}/armar?paso=equipos`)

    // Entonces veo el paso 1 "Armar partido", no "Equipos"
    await esperarArmado()
    expect(screen.queryByRole('heading', { name: 'Equipos' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Iniciar partido' })).not.toBeInTheDocument()
    expect(screen.getByText('Presentes: 0 de 10')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Armar equipos' })).toBeDisabled()
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
  })

  it('entrar directo a "?paso=equipos": marcar presentes no salta solo al paso 2, hay que tocar "Armar equipos"', async () => {
    const user = userEvent.setup()
    // Dado que entré directo a "/armar?paso=equipos" y estoy en el paso 1
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho'])
    const router = abrir(`/g/${grupo.id}/armar?paso=equipos`)
    await esperarArmado()

    // Cuando marco 2 presentes (sin tocar "Armar equipos")
    await marcar(user, ['Juan', 'Pedro'])

    // Entonces sigo en el paso 1 y puedo seguir marcando
    expect(screen.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Equipos' })).not.toBeInTheDocument()
    expect(screen.getByText('Presentes: 2 de 10')).toBeVisible()
    // Y la URL ya no tiene `paso` (el paso 1 la limpió)
    await waitFor(() => expect(router.state.location.search).not.toContain('paso'))
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
    await marcar(user, ['Tincho'])

    // Y recién al tocar "Armar equipos" paso al paso 2, y "‹ Volver" me trae al paso 1 (no al hub)
    await armarEquipos(user)
    await volverAlPaso1(user)
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
    expect(casilla('Juan')).toBeChecked()
    expect(casilla('Pedro')).toBeChecked()
    expect(casilla('Tincho')).toBeChecked()
  })

  it('no se guarda nada antes de iniciar: salir al hub desde el paso 2 y volver arranca en el paso 1 sin presentes', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho'])
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Dado que llegué al paso 2 con equipos asignados
    await armar(user, ['Juan', 'Pedro'], 1)

    // Cuando salgo al hub ("‹ Volver" al paso 1 y "‹ Volver" al hub)
    await volverAlPaso1(user)
    await user.click(accion('‹ Volver'))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}`))

    // Y vuelvo a "Armar partido"
    await user.click(await waitFor(() => accion('Armar partido')))

    // Entonces arranca en el paso 1, sin presentes
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`))
    await esperarArmado()
    expect(router.state.location.search).not.toContain('paso')
    expect(screen.queryByRole('heading', { name: 'Equipos' })).not.toBeInTheDocument()
    for (const n of ['Juan', 'Pedro', 'Tincho']) expect(casilla(n)).not.toBeChecked()
    expect(screen.getByText('Presentes: 0 de 10')).toBeVisible()
    // Y no hay ningún partido guardado
    expect(await db.partidos.count()).toBe(0)
    expect(await db.partidoJugadores.count()).toBe(0)
  })

  it('el paso 2 muestra "Fútbol 7 · Arquero cada 8 min" según el formato y el intervalo elegidos', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Dado que elegí Fútbol 7 y cambio de arquero cada 8 min
    await user.click(screen.getByRole('button', { name: 'Fútbol 7' }))
    for (let i = 0; i < 2; i++) await user.click(screen.getByRole('button', { name: 'Sumar un minuto' }))
    await marcar(user, ['Juan', 'Pedro'])

    // Cuando toco "Armar equipos"
    await armarEquipos(user)

    // Entonces el paso 2 muestra la configuración elegida
    expect(screen.getByText('Fútbol 7 · Arquero cada 8 min')).toBeVisible()
  })

  it('el paso 2 muestra "Fútbol 5 · Arquero cada 6 min" con los valores por defecto', async () => {
    const user = userEvent.setup()
    // Dado un grupo sin partidos anteriores
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    // Cuando marco 2 presentes y toco "Armar equipos" sin tocar formato ni intervalo
    await marcar(user, ['Juan', 'Pedro'])
    await armarEquipos(user)
    // Entonces se ve la configuración por defecto
    expect(screen.getByText('Fútbol 5 · Arquero cada 6 min')).toBeVisible()
  })

  it('no se arman dos partidos a la vez: con un partido en curso, "/armar" redirige al hub', async () => {
    // Dado que hay un partido en curso en el grupo
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    await partidoGuardado(grupo.id, { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' }, { empezadoEn: Date.now(), terminadoEn: null })

    // Cuando abro "/armar"
    const router = abrir(`/g/${grupo.id}/armar`)

    // Entonces termino en el hub
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}`))
    expect(await screen.findByRole('heading', { name: 'Fútbol de los martes' })).toBeVisible()
    expect(screen.queryByRole('heading', { name: 'Armar partido' })).not.toBeInTheDocument()
  })
})

describe('Hub mientras hay partido en curso (US-03)', () => {
  it('no se arman dos partidos a la vez: si este celular marca, el hub muestra "Volver al partido" en lugar de "Armar partido"', async () => {
    const user = userEvent.setup()
    // Dado que hay un partido en curso en el grupo, empezado desde este celular
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const partido = await partidoGuardado(
      grupo.id,
      { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
      { empezadoEn: Date.now(), terminadoEn: null },
    )
    localStorage.setItem(`golappzo:marcador:${partido.id}`, '1')

    // Cuando abro el hub (navegando dentro de la app, desde Jugadores)
    const router = abrir(`/g/${grupo.id}/jugadores`)
    await user.click(await screen.findByRole('link', { name: '‹ Volver' }))

    // Entonces no veo "Armar partido" sino "Volver al partido"
    const volver = await waitFor(() => accion('Volver al partido'))
    expect(volver).toBeVisible()
    expect(queryAccion('Armar partido')).not.toBeInTheDocument()
    expect(queryAccion('Ver partido')).not.toBeInTheDocument()

    // Y me lleva al Juego
    await user.click(volver)
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`))
  })

  it('no se arman dos partidos a la vez: si lo marca otro celular, el hub muestra "Ver partido"', async () => {
    const user = userEvent.setup()
    // Dado que hay un partido en curso que este celular no marca
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    const partido = await partidoGuardado(
      grupo.id,
      { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
      { empezadoEn: Date.now(), terminadoEn: null },
    )

    // Cuando abro el hub
    const router = abrir(`/g/${grupo.id}`)

    // Entonces no veo "Armar partido" sino "Ver partido"
    const ver = await waitFor(() => accion('Ver partido'))
    expect(ver).toBeVisible()
    expect(queryAccion('Armar partido')).not.toBeInTheDocument()
    expect(queryAccion('Volver al partido')).not.toBeInTheDocument()
    await user.click(ver)
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`))
  })

  it('partido sin goles: el aviso dice "Partido en curso · Faltan MM:SS · 0 – 0"', async () => {
    // Dado un partido en curso empezado hace 36:50, sin goles
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    await partidoGuardado(
      grupo.id,
      { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
      { empezadoEn: Date.now() - (36 * 60 + 50) * 1000, terminadoEn: null },
    )

    // Cuando abro el hub
    abrir(`/g/${grupo.id}`)

    // Entonces veo el aviso con lo que falta (~23:10) y el marcador 0 – 0
    expect(await screen.findByText(/^Partido en curso · Faltan 23:(10|09|08) · 0 – 0$/)).toBeVisible()
  })

  it('con el partido terminado vuelve "Armar partido" y no hay aviso', async () => {
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'])
    await partidoGuardado(grupo.id, { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' })
    abrir(`/g/${grupo.id}`)
    expect(await waitFor(() => accion('Armar partido'))).toBeVisible()
    expect(screen.queryByText(/^Partido en curso/)).not.toBeInTheDocument()
  })

  it('app cerrada a mitad del partido: al reabrir el hub sigue el partido en curso', async () => {
    const user = userEvent.setup()
    // Dado que empecé un partido desde este celular
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await armar(user, ['Juan', 'Pedro'], 1)
    await user.click(botonIniciar())
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Equipos' })).not.toBeInTheDocument())
    expect(screen.queryByRole('heading', { name: 'Armar partido' })).not.toBeInTheDocument()

    // Cuando se cierra la app y la vuelvo a abrir en Jugadores y voy al hub
    cleanup()
    abrir(`/g/${grupo.id}/jugadores`)
    await user.click(await screen.findByRole('link', { name: '‹ Volver' }))

    // Entonces el partido sigue en curso y lo puedo retomar
    expect(await waitFor(() => accion('Volver al partido'))).toBeVisible()
    expect(screen.getByText(/^Partido en curso · Faltan \d{1,2}:\d{2} · 0 – 0$/)).toBeVisible()
  })
})

describe('Invitados en el armado (US-02)', () => {
  it('viene "el primo de Juan"', async () => {
    const user = userEvent.setup()
    // Dado que estoy armando el partido
    const { grupo } = await grupoCon(['Juan', 'Pedro'])
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Cuando toco "+ Invitado" y escribo "Primo de Juan"
    await user.click(screen.getByRole('button', { name: '+ Invitado' }))
    const campo = screen.getByRole('textbox', { name: 'Nombre del invitado' })
    expect(campo).toHaveFocus()
    await user.type(campo, 'Primo de Juan')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))

    // Entonces aparece en la lista de presentes, marcado como invitado
    await waitFor(() => expect(casilla('Primo de Juan')).toBeChecked())
    expect(within(fila('Primo de Juan')).getByText('Invitado')).toBeVisible()
    // primero en la lista, todavía sin botones de equipo (eso es en el paso 2)
    expect(screen.getAllByRole('listitem')[0]).toBe(fila('Primo de Juan'))
    expect(queryBotonEquipo('Primo de Juan', 'A')).not.toBeInTheDocument()
    expect(screen.getByText('Presentes: 1 de 10')).toBeVisible()

    // Y sin salir de la pantalla de armado
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/armar`)
    expect(screen.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
    expect(screen.queryByRole('textbox', { name: 'Nombre del invitado' })).not.toBeInTheDocument()

    // Y quedó guardado en el grupo como invitado
    const guardados = await db.jugadores.where('grupoId').equals(grupo.id).toArray()
    expect(guardados.find((j) => j.nombre === 'Primo de Juan')?.invitado).toBe(true)

    // Y en el paso 2 se le asigna equipo como a cualquiera (sigue marcado como invitado, primero y sin equipo)
    await marcar(user, ['Juan'])
    await armarEquipos(user)
    expect(screen.getAllByRole('listitem')[0]).toBe(fila('Primo de Juan'))
    expect(within(fila('Primo de Juan')).getByText('Invitado')).toBeVisible()
    expect(botonEquipo('Primo de Juan', 'A')).toHaveAttribute('aria-pressed', 'false')
    expect(botonEquipo('Primo de Juan', 'B')).toHaveAttribute('aria-pressed', 'false')
    await user.click(botonEquipo('Primo de Juan', 'B'))
    expect(screen.getByText('Presentes: 2 · Equipo A: 0 · Equipo B: 1')).toBeVisible()
  })

  it('"Cancelar" cierra la fila del invitado sin agregar a nadie', async () => {
    const user = userEvent.setup()
    const { grupo } = await grupoCon(['Juan'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await user.click(screen.getByRole('button', { name: '+ Invitado' }))
    await user.type(screen.getByRole('textbox', { name: 'Nombre del invitado' }), 'Alguien')
    await user.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(screen.queryByRole('textbox', { name: 'Nombre del invitado' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: /Alguien/ })).not.toBeInTheDocument()
    expect(await db.jugadores.count()).toBe(1)
  })

  it('dos jugadores con el mismo nombre: un invitado " juan " no se agrega y se ve el aviso de US-01', async () => {
    const user = userEvent.setup()
    // Dado que el grupo tiene a "Juan"
    const { grupo } = await grupoCon(['Juan'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Cuando intento agregar el invitado " juan "
    await user.click(screen.getByRole('button', { name: '+ Invitado' }))
    await user.type(screen.getByRole('textbox', { name: 'Nombre del invitado' }), ' juan ')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))

    // Entonces no se agrega y veo el aviso
    expect(await screen.findByText('Ya hay un jugador llamado Juan. Agregalo con otro apodo.')).toBeVisible()
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(await db.jugadores.count()).toBe(1)
  })

  it('el invitado vuelve otra semana', async () => {
    const user = userEvent.setup()
    // Dado que "Primo de Juan" jugó un partido anterior
    const { grupo, ids } = await grupoCon(['Juan', 'Pedro'], ['Primo de Juan'])
    await partidoGuardado(grupo.id, { [ids['Juan']]: 'A', [ids['Primo de Juan']]: 'B' })

    // Cuando abro "Armar partido"
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()

    // Entonces aparece en "Invitados anteriores", después de los habituales
    const titulo = await screen.findByRole('heading', { name: 'Invitados anteriores' })
    const primo = casilla('Primo de Juan')
    expect(titulo.compareDocumentPosition(primo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(casilla('Pedro').compareDocumentPosition(titulo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(fila('Primo de Juan')).getByText('Invitado')).toBeVisible()
    expect(primo).not.toBeChecked()

    // Y lo puedo marcar presente
    await user.click(primo)
    expect(primo).toBeChecked()
    expect(screen.getByText('Presentes: 1 de 10')).toBeVisible()
  })

  it('sin invitados no se muestra "Invitados anteriores"', async () => {
    const { grupo } = await grupoCon(['Juan'])
    abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    expect(screen.queryByRole('heading', { name: 'Invitados anteriores' })).not.toBeInTheDocument()
  })

  it('invitado sin señal', async () => {
    const user = userEvent.setup()
    // Dado que no tengo internet (el grupo ya está en el celular)
    const { grupo } = await grupoCon(['Juan', 'Pedro', 'Tincho'])
    vi.stubGlobal('fetch', fetchSinSenal)
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

    // Cuando agrego un invitado y empiezo el partido
    const router = abrir(`/g/${grupo.id}/armar`)
    await esperarArmado()
    await user.click(screen.getByRole('button', { name: '+ Invitado' }))
    await user.type(screen.getByRole('textbox', { name: 'Nombre del invitado' }), 'Primo de Juan')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))
    await waitFor(() => expect(casilla('Primo de Juan')).toBeChecked())
    await armar(user, ['Juan', 'Pedro', 'Tincho'], 2)
    await user.click(botonEquipo('Primo de Juan', 'B'))
    await user.click(botonIniciar())
    await waitFor(() => expect(router.state.location.pathname).toMatch(RUTA_JUEGO))
    const partidoId = router.state.location.pathname.match(RUTA_JUEGO)![2]
    expect(partidosEnLaNube(nube, grupo.id)).toHaveLength(0)

    // Entonces el invitado y el partido se suben cuando vuelve la señal
    // (los goles los cubre US-04; acá todavía no hay)
    vi.stubGlobal('fetch', nube.fetch)
    onLine.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))
    await waitFor(() => expect(partidosEnLaNube(nube, grupo.id)).toHaveLength(1))
    expect(jugadoresEnLaNube(nube, grupo.id)).toContainEqual({ nombre: 'Primo de Juan', invitado: 1 })
    expect(partidoJugadoresEnLaNube(nube, partidoId)).toHaveLength(4)
  })
})
