// US-13 (#21), ajuste: con sesión de Google en un celular sin grupos, el Inicio guía a "Buscar mi
// grupo"; y el hub muestra la tarjeta aunque el perfil no haya podido bajarse (US-14: "No estás
// en este grupo · Sumarme como Pablo").
// Se monta la app con `createMemoryRouter(rutas)`; /api/sesion y /api/yo responden lo armado, el
// resto va a la "nube" (Worker real + D1 en memoria).
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { datosGrupo, sembrarGrupo, type GrupoSembrado } from '../../tests/unit/escenarios'
import { pedir } from '../../tests/unit/google'
import { crearNube, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { rutas } from '../rutas'

vi.mock('../componentes/BotonGoogle', () => ({
  BotonGoogle: () => <button type="button">Entrar con Google</button>,
}))

const CLIENT_ID = '1234567890-prueba.apps.googleusercontent.com'
const PABLO = { id: '110248495921238986421', nombre: 'Pablo Gómez', foto: null, nombreJugador: 'Pablo' }
const VACIO = 'Todavía no tenés grupos en este celular. Buscá el tuyo o creá uno.'
// US-14: la app te encuentra sola en cada grupo
const BIENVENIDA = 'Hola, Pablo. Buscá tu grupo y la app te encuentra sola.'

type Manejador = () => Response | Promise<Response>

let nube: Nube
let martes: GrupoSembrado
let jueves: GrupoSembrado

function conectar(canned: Record<string, Manejador>) {
  vi.stubGlobal('fetch', async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const request = entrada instanceof Request ? entrada : new Request(new URL(String(entrada), 'http://localhost'), init)
    const manejador = canned[`${request.method} ${new URL(request.url).pathname}`]
    if (manejador) return manejador()
    return nube.fetch(request)
  })
}

const ok = (datos: unknown) => () => Response.json(datos)
const sinSesion = ok({ usuario: null, googleClientId: CLIENT_ID })
const conSesion = ok({ usuario: PABLO, googleClientId: CLIENT_ID })
const yoSinGrupos = ok({ usuario: PABLO, grupos: [] })

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

function accion(nombre: string | RegExp) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.getByRole('button', { name: nombre })
}

const vinculoEn = (g: GrupoSembrado) => ({
  grupoId: g.grupo.id,
  nombre: g.grupo.nombre,
  publico: true,
  jugadorId: g.id('Juan'),
  jugadorNombre: 'Juan',
  pj: 0,
  goles: 0,
  asistencias: 0,
  estrellas: { cantidad: 0, suma: 0 },
})

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  martes = datosGrupo('MartesMartesMartes1234', 'Fútbol de los martes')
  jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves')
  await sembrarGrupo(nube, martes)
  await sembrarGrupo(nube, jueves)
  expect((await pedir(nube, 'PUT', `/api/grupos/${jueves.grupo.id}/visibilidad`, { cuerpo: { publico: true } })).status).toBe(200)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Inicio sin grupos y con sesión de Google', () => {
  it('muestra "Hola, Pablo…" con "Buscar mi grupo" que lleva a `/grupos`', async () => {
    conectar({ 'GET /api/sesion': conSesion, 'GET /api/yo': yoSinGrupos })
    const router = abrir('/')
    expect(await screen.findByText(BIENVENIDA)).toBeVisible()
    expect(screen.queryByText(VACIO)).not.toBeInTheDocument()
    await userEvent.setup().click(accion('Buscar mi grupo'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/grupos'))
  })

  it('sin sesión queda el texto de siempre', async () => {
    conectar({ 'GET /api/sesion': sinSesion })
    abrir('/')
    expect(await screen.findByText(VACIO)).toBeVisible()
    expect(screen.queryByText(BIENVENIDA)).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Buscar mi grupo' })).not.toBeInTheDocument()
  })
})

describe('Hub recién bajado con sesión', () => {
  // US-14: la tarjeta de US-12 ("¿Sos uno de este grupo?") pasa a "No estás en este grupo" con
  // "Sumarme como Pablo", según POST /api/grupos/:id/yo (no depende de GET /api/yo).
  const yoNuevo = ok({ estado: 'nuevo' })

  it('muestra "Sumarme como Pablo" aunque el perfil no se pueda bajar', async () => {
    conectar({
      'GET /api/sesion': conSesion,
      'GET /api/yo': () => Response.json({ error: 'x' }, { status: 500 }),
      [`POST /api/grupos/${jueves.grupo.id}/yo`]: yoNuevo,
    })
    abrir(`/g/${jueves.grupo.id}`)
    expect(await screen.findByText('No estás en este grupo', {}, { timeout: 2000 })).toBeVisible()
    expect(accion('Sumarme como Pablo')).toBeVisible()
  })

  it('el perfil sin este grupo (recién bajado) no esconde la tarjeta', async () => {
    conectar({
      'GET /api/sesion': conSesion,
      'GET /api/yo': ok({ usuario: PABLO, grupos: [vinculoEn(martes)] }),
      [`POST /api/grupos/${jueves.grupo.id}/yo`]: yoNuevo,
    })
    abrir(`/g/${jueves.grupo.id}`)
    expect(await screen.findByText('No estás en este grupo', {}, { timeout: 2000 })).toBeVisible()
  })
})
