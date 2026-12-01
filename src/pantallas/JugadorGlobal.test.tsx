// US-14 (#25) Tu jugador es uno solo para todos los grupos: pantallas. Se monta la app con
// `createMemoryRouter(rutas)`. Las rutas de cuenta (/api/sesion, /api/yo, /api/yo/nombre,
// .../yo, .../yo/sumarme, .../vinculo) responden lo armado en el test; el resto (GET y sync del
// grupo) va a la "nube" (Worker real + D1 en memoria).
//
// Interfaz que asumen estos tests (docs/especificacion.md US-14):
// - Ruta `/yo/nombre`: heading "¿Cómo te dicen en la cancha?", un textbox con el nombre de pila
//   precargado y botón "Listo" (deshabilitado vacío) → PUT /api/yo/nombre { nombreJugador } y vuelve
//   al Inicio. Error: "No se pudo guardar. Probá de nuevo.". Se abre sola después de entrar con
//   Google si `usuario.nombreJugador` es null; si no es null, nunca.
// - Al entrar con Google (con nombre de jugador) se pide POST /api/grupos/:id/yo por cada grupo del
//   celular. Al abrir un grupo con sesión y señal, también.
// - Hub con sesión: "Jugás como Valentino" + link "No soy yo" (→ vincular); estado nuevo: "No estás
//   en este grupo" + "Sumarme como Valentino" + "Soy otro de la lista" (→ vincular); estado elegir:
//   "¿Cuál sos vos?" con un botón por candidato. Sumarme con 409 nombre_tomado: "Ya hay un
//   Valentino en este grupo." + link "Cambiar mi nombre de jugador" (→ /yo/nombre).
// - Vincular: suma "Sumarme como Valentino"; no muestra jugadores vinculados a otras cuentas.
//   Después de "Desvincular", el próximo POST .../yo lleva { autoVincular: false }.
// - Puntuar: "¿Quién sos?" sin jugadores vinculados a cuentas (salvo el propio); con sesión y
//   vínculo, "Sos Juan" fijo sin "Cambiar".
// - Mi perfil: heading "Tus números en todos los grupos" arriba del detalle por grupo y "Nombre de
//   jugador: Valentino · Cambiar".
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Grupo, Id, Jugador, Partido, PartidoJugador } from '../../shared/tipos'
import { crearNube, fetchSinSenal, subirLote, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { registrarGrupo } from '../datos/misGrupos'
import { sincronizar } from '../datos/sync'
import { rutas } from '../rutas'

vi.mock('../componentes/BotonGoogle', () => ({
  BotonGoogle: ({ onCredencial }: { clientId: string; onCredencial: (credencial: string) => void }) => (
    <button type="button" onClick={() => onCredencial('id-token-de-google')}>
      Entrar con Google
    </button>
  ),
}))

const CLIENT_ID = '1234567890-prueba.apps.googleusercontent.com'
const VALENTINO = { id: '330248495921238986422', nombre: 'Valentino Rossi', foto: null, nombreJugador: 'Valentino' }
const OTRA_CUENTA = '440248495921238986499'

interface Pedido {
  metodo: string
  ruta: string
  cuerpo: unknown
}
type Manejador = (p: Pedido) => Response | Promise<Response>

let nube: Nube
let pedidos: Pedido[]

function conectar(canned: Record<string, Manejador>) {
  pedidos = []
  vi.stubGlobal('fetch', async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const request = entrada instanceof Request ? entrada : new Request(new URL(String(entrada), 'http://localhost'), init)
    const url = new URL(request.url)
    const texto = request.method === 'GET' ? '' : await request.clone().text()
    const pedido = { metodo: request.method, ruta: url.pathname, cuerpo: texto ? JSON.parse(texto) : undefined }
    pedidos.push(pedido)
    const manejador = canned[`${request.method} ${url.pathname}`]
    if (manejador) return manejador(pedido)
    return nube.fetch(request)
  })
}

const ok = (datos: unknown) => () => Response.json(datos)
const conEstado = (status: number, datos: unknown = { error: 'x' }) => () => Response.json(datos, { status })
const sinSesion = ok({ usuario: null, googleClientId: CLIENT_ID })
const sesionDe = (usuario: unknown) => ok({ usuario, googleClientId: CLIENT_ID })

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

function sinSenal() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  vi.stubGlobal('fetch', fetchSinSenal)
}

function accion(nombre: string | RegExp) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.getByRole('button', { name: nombre })
}
function queryAccion(nombre: string | RegExp) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.queryByRole('button', { name: nombre })
}

async function esperarRuta(router: ReturnType<typeof abrir>, ruta: string) {
  await waitFor(() => expect(router.state.location.pathname).toBe(ruta), { timeout: 3000 })
}

const grupoDeUsuario = (grupoId: Id, nombre: string, jugadorId: Id, jugadorNombre: string, stats: Record<string, unknown> = {}) => ({
  grupoId,
  nombre,
  publico: false,
  jugadorId,
  jugadorNombre,
  pj: 0,
  goles: 0,
  asistencias: 0,
  estrellas: { cantidad: 0, suma: 0 },
  ...stats,
})

/** Vínculo hecho directo en el D1 de la nube (para que `vinculados` del GET lo traiga). */
function vincularEnNube(usuarioId: string, grupoId: Id, jugadorId: Id) {
  const s = nube.d1.sqlite
  s.prepare('INSERT OR IGNORE INTO usuarios (id, nombre, foto, creado_en, actualizado_en) VALUES (?, ?, NULL, 1, 1)').run(usuarioId, 'Alguien')
  s.prepare('INSERT INTO vinculos (usuario_id, grupo_id, jugador_id, creado_en) VALUES (?, ?, ?, 1)').run(usuarioId, grupoId, jugadorId)
}

/** Grupo "Futbol" con los jugadores dados, en el celular y en la nube. */
async function grupoFutbol(nombres: string[] = ['Juan', 'Valentino', 'Pedro']): Promise<{ grupo: Grupo; ids: Record<string, Id> }> {
  const grupo = await crearGrupo('Futbol')
  const ids: Record<string, Id> = {}
  for (const n of nombres) ids[n] = (await agregarJugador(grupo.id, n)).id
  await sincronizar(grupo.id, { fetch: nube.fetch })
  return { grupo, ids }
}

async function esperarHub() {
  await waitFor(() => expect(screen.getAllByRole('heading', { name: 'Futbol' }).length).toBeGreaterThan(0))
  expect(accion('Armar partido')).toBeVisible()
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  conectar({})
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('¿Cómo te dicen en la cancha? (US-14)', () => {
  it('elijo mi nombre de jugador una sola vez', async () => {
    // Dado que entro con Google por primera vez
    let nombreJugador: string | null = null
    let haber = false
    conectar({
      'GET /api/sesion': () => Response.json({ usuario: haber ? { ...VALENTINO, nombreJugador } : null, googleClientId: CLIENT_ID }),
      'POST /api/sesion': () => {
        haber = true
        return Response.json({ usuario: { ...VALENTINO, nombreJugador } })
      },
      'GET /api/yo': () => Response.json({ usuario: { ...VALENTINO, nombreJugador }, grupos: [] }),
      'PUT /api/yo/nombre': ({ cuerpo }) => {
        nombreJugador = (cuerpo as { nombreJugador: string }).nombreJugador
        return Response.json({ nombreJugador })
      },
    })
    const router = abrir('/')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Entrar con Google' }))

    // Entonces la app me pregunta "¿Cómo te dicen en la cancha?" con mi nombre precargado
    expect(await screen.findByRole('heading', { name: '¿Cómo te dicen en la cancha?' }, { timeout: 3000 })).toBeVisible()
    expect(screen.getByRole('textbox')).toHaveValue('Valentino')
    await user.click(screen.getByRole('button', { name: 'Listo' }))
    await waitFor(() => expect(pedidos).toContainEqual({ metodo: 'PUT', ruta: '/api/yo/nombre', cuerpo: { nombreJugador: 'Valentino' } }))
    await esperarRuta(router, '/')
    await waitFor(() => expect(screen.queryByRole('heading', { name: '¿Cómo te dicen en la cancha?' })).not.toBeInTheDocument())

    // Y no me lo vuelve a preguntar
    cleanup()
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }),
    })
    const otra = abrir('/')
    expect(await screen.findByRole('link', { name: /Valentino/ })).toBeVisible()
    expect(screen.queryByRole('heading', { name: '¿Cómo te dicen en la cancha?' })).not.toBeInTheDocument()
    expect(otra.state.location.pathname).toBe('/')
    expect(pedidos.some((p) => p.ruta === '/api/yo/nombre')).toBe(false)
  })

  it('puedo cambiar el nombre precargado; vacío no deja tocar "Listo"', async () => {
    conectar({
      'GET /api/sesion': sesionDe({ ...VALENTINO, nombreJugador: null }),
      'GET /api/yo': ok({ usuario: { ...VALENTINO, nombreJugador: null }, grupos: [] }),
      'PUT /api/yo/nombre': ({ cuerpo }) => Response.json(cuerpo),
    })
    abrir('/yo/nombre')
    const user = userEvent.setup()
    const campo = await screen.findByRole('textbox')
    await user.clear(campo)
    expect(screen.getByRole('button', { name: 'Listo' })).toBeDisabled()
    await user.type(campo, 'Vale')
    await user.click(screen.getByRole('button', { name: 'Listo' }))
    await waitFor(() => expect(pedidos).toContainEqual({ metodo: 'PUT', ruta: '/api/yo/nombre', cuerpo: { nombreJugador: 'Vale' } }))
  })

  it('si no se puede guardar: "No se pudo guardar. Probá de nuevo." y queda en la pantalla', async () => {
    conectar({
      'GET /api/sesion': sesionDe({ ...VALENTINO, nombreJugador: null }),
      'GET /api/yo': ok({ usuario: { ...VALENTINO, nombreJugador: null }, grupos: [] }),
      'PUT /api/yo/nombre': conEstado(500),
    })
    const router = abrir('/yo/nombre')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Listo' }))
    expect(await screen.findByText('No se pudo guardar. Probá de nuevo.')).toBeVisible()
    expect(router.state.location.pathname).toBe('/yo/nombre')
  })

  it('al entrar con Google (con nombre ya elegido) pregunta quién soy en cada grupo del celular', async () => {
    registrarGrupo({ id: 'JuevesJuevesJueves1234', nombre: 'Los del jueves' })
    let conectado = false
    conectar({
      'GET /api/sesion': () => Response.json({ usuario: conectado ? VALENTINO : null, googleClientId: CLIENT_ID }),
      'POST /api/sesion': () => {
        conectado = true
        return Response.json({ usuario: VALENTINO })
      },
      'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }),
      'POST /api/grupos/JuevesJuevesJueves1234/yo': ok({ estado: 'nuevo' }),
    })
    const router = abrir('/')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Entrar con Google' }))
    await waitFor(() => expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'POST', ruta: '/api/grupos/JuevesJuevesJueves1234/yo' })), { timeout: 3000 })
    expect(router.state.location.pathname).toBe('/')
  })
})

describe('Hub con jugador global (US-14)', () => {
  it('entro a un grupo donde ya estoy cargado', async () => {
    // Dado que mi nombre de jugador es "Valentino"
    // Y el grupo "Futbol" tiene un jugador "Valentino" sin cuenta
    const { grupo, ids } = await grupoFutbol()
    let vinculado = false
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': () =>
        Response.json({ usuario: VALENTINO, grupos: vinculado ? [grupoDeUsuario(grupo.id, 'Futbol', ids['Valentino'], 'Valentino')] : [] }),
      [`POST /api/grupos/${grupo.id}/yo`]: () => {
        vinculado = true
        return Response.json({ estado: 'auto', jugadorId: ids['Valentino'] })
      },
    })
    // Cuando entro al grupo
    abrir(`/g/${grupo.id}`)
    await esperarHub()
    // Entonces quedo como "Valentino" sin elegir nada
    await waitFor(() => expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'POST', ruta: `/api/grupos/${grupo.id}/yo` })))
    // Y veo "Jugás como Valentino"
    expect(await screen.findByText(/Jugás como Valentino/)).toBeVisible()
    expect(accion('No soy yo')).toBeVisible()
    expect(localStorage.getItem(`golappzo:soy:${grupo.id}`)).toBe(ids['Valentino'])
    expect(screen.queryByText('¿Sos uno de este grupo?')).not.toBeInTheDocument()
    expect(queryAccion('Vincular mi jugador')).toBeNull()
  })

  it('no soy ese', async () => {
    // Dado que la app me vinculó con un jugador que no soy yo
    const { grupo, ids } = await grupoFutbol()
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': ok({ usuario: VALENTINO, grupos: [grupoDeUsuario(grupo.id, 'Futbol', ids['Valentino'], 'Valentino')] }),
      [`POST /api/grupos/${grupo.id}/yo`]: ok({ estado: 'vinculado', jugadorId: ids['Valentino'] }),
      [`PUT /api/grupos/${grupo.id}/vinculo`]: ({ cuerpo }) => Response.json(cuerpo),
    })
    const router = abrir(`/g/${grupo.id}`)
    await esperarHub()
    const user = userEvent.setup()
    // Cuando toco "No soy yo"
    await user.click(await waitFor(() => accion('No soy yo')))
    // Entonces puedo elegir otro jugador o sumarme como nuevo
    await esperarRuta(router, `/g/${grupo.id}/vincular`)
    expect(await screen.findByRole('heading', { name: '¿Cuál sos vos?' })).toBeVisible()
    expect(accion('Sumarme como Valentino')).toBeVisible()
    await user.click(screen.getByRole('button', { name: /^Pedro/ }))
    await waitFor(() =>
      expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'PUT', ruta: `/api/grupos/${grupo.id}/vinculo`, cuerpo: { jugadorId: ids['Pedro'] } })),
    )
  })

  it('entro a un grupo donde no estoy', async () => {
    // Dado que el grupo no tiene ningún jugador con mi nombre
    const { grupo } = await grupoFutbol(['Juan', 'Pedro'])
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }),
      [`POST /api/grupos/${grupo.id}/yo`]: ok({ estado: 'nuevo' }),
    })
    // Cuando entro al grupo
    const router = abrir(`/g/${grupo.id}`)
    await esperarHub()
    // Entonces veo "Sumarme como Valentino"
    expect(await screen.findByText('No estás en este grupo')).toBeVisible()
    expect(accion('Sumarme como Valentino')).toBeVisible()
    // Y no me agrega solo
    expect(pedidos.some((p) => p.ruta.endsWith('/yo/sumarme'))).toBe(false)
    expect(await db.jugadores.where('grupoId').equals(grupo.id).count()).toBe(2)
    expect(localStorage.getItem(`golappzo:soy:${grupo.id}`)).toBeNull()
    // "Soy otro de la lista" lleva a elegir
    await userEvent.setup().click(accion('Soy otro de la lista'))
    await esperarRuta(router, `/g/${grupo.id}/vincular`)
  })

  it('"Sumarme como Valentino" me crea, me vincula y pasa a "Jugás como Valentino" (caso borde 10)', async () => {
    const { grupo } = await grupoFutbol(['Juan', 'Pedro'])
    const ID_NUEVO = '00000000-0000-4000-8000-000000000099'
    let sumado = false
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': () => Response.json({ usuario: VALENTINO, grupos: sumado ? [grupoDeUsuario(grupo.id, 'Futbol', ID_NUEVO, 'Valentino')] : [] }),
      [`POST /api/grupos/${grupo.id}/yo`]: () => Response.json(sumado ? { estado: 'vinculado', jugadorId: ID_NUEVO } : { estado: 'nuevo' }),
      [`POST /api/grupos/${grupo.id}/yo/sumarme`]: async () => {
        const jugador: Jugador = { id: ID_NUEVO, grupoId: grupo.id, nombre: 'Valentino', invitado: false, creadoEn: Date.now() }
        await subirLote(nube, grupo.id, { jugadores: [jugador], partidos: [], partidoJugadores: [], eventos: [] })
        sumado = true
        return Response.json({ jugadorId: ID_NUEVO })
      },
    })
    abrir(`/g/${grupo.id}`)
    await esperarHub()
    await userEvent.setup().click(await waitFor(() => accion('Sumarme como Valentino')))
    expect(await screen.findByText(/Jugás como Valentino/, {}, { timeout: 3000 })).toBeVisible()
    expect(localStorage.getItem(`golappzo:soy:${grupo.id}`)).toBe(ID_NUEVO)
    expect(await db.jugadores.get(ID_NUEVO)).toMatchObject({ nombre: 'Valentino', invitado: false })
  })

  it('con el nombre tomado: "Ya hay un Valentino en este grupo." y link para cambiar mi nombre', async () => {
    const { grupo } = await grupoFutbol(['Juan', 'Pedro'])
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }),
      [`POST /api/grupos/${grupo.id}/yo`]: ok({ estado: 'nuevo' }),
      [`POST /api/grupos/${grupo.id}/yo/sumarme`]: conEstado(409, { error: 'nombre_tomado' }),
    })
    const router = abrir(`/g/${grupo.id}`)
    await esperarHub()
    const user = userEvent.setup()
    await user.click(await waitFor(() => accion('Sumarme como Valentino')))
    expect(await screen.findByText('Ya hay un Valentino en este grupo.')).toBeVisible()
    expect(await db.jugadores.where('grupoId').equals(grupo.id).count()).toBe(2)
    await user.click(accion('Cambiar mi nombre de jugador'))
    await esperarRuta(router, '/yo/nombre')
  })

  it('dos jugadores con el mismo nombre: "¿Cuál sos vos?" con un botón por candidato', async () => {
    const { grupo } = await grupoFutbol(['Juan', 'Pedro'])
    // Dos "Valentino" en el grupo (cargados desde otro celular, que no valida repetidos)
    const v1: Jugador = { id: '00000000-0000-4000-8000-0000000000a1', grupoId: grupo.id, nombre: 'Valentino', invitado: false, creadoEn: Date.now() }
    const v2: Jugador = { id: '00000000-0000-4000-8000-0000000000a2', grupoId: grupo.id, nombre: 'valentino', invitado: false, creadoEn: Date.now() + 1 }
    expect((await subirLote(nube, grupo.id, { jugadores: [v1, v2], partidos: [], partidoJugadores: [], eventos: [] })).status).toBe(200)
    await db.jugadores.bulkPut([v1, v2])
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }),
      [`POST /api/grupos/${grupo.id}/yo`]: ok({
        estado: 'elegir',
        candidatos: [
          { jugadorId: v1.id, nombre: v1.nombre },
          { jugadorId: v2.id, nombre: v2.nombre },
        ],
      }),
      [`PUT /api/grupos/${grupo.id}/vinculo`]: ({ cuerpo }) => Response.json(cuerpo),
    })
    abrir(`/g/${grupo.id}`)
    await esperarHub()
    expect(await screen.findByText('¿Cuál sos vos?')).toBeVisible()
    const botones = screen.getAllByRole('button', { name: /^valentino/i })
    expect(botones).toHaveLength(2)
    expect(localStorage.getItem(`golappzo:soy:${grupo.id}`)).toBeNull()
    await userEvent.setup().click(botones[1])
    await waitFor(() =>
      expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'PUT', ruta: `/api/grupos/${grupo.id}/vinculo`, cuerpo: { jugadorId: v2.id } })),
    )
    await waitFor(() => expect(localStorage.getItem(`golappzo:soy:${grupo.id}`)).toBe(v2.id))
  })

  it('después de "Desvincular" la app no me vuelve a vincular sola: manda autoVincular false y muestra "No estás en este grupo" (caso borde 14)', async () => {
    const { grupo, ids } = await grupoFutbol()
    let vinculado = true
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': () => Response.json({ usuario: VALENTINO, grupos: vinculado ? [grupoDeUsuario(grupo.id, 'Futbol', ids['Valentino'], 'Valentino')] : [] }),
      [`POST /api/grupos/${grupo.id}/yo`]: ({ cuerpo }) =>
        Response.json(
          vinculado
            ? { estado: 'vinculado', jugadorId: ids['Valentino'] }
            : (cuerpo as { autoVincular?: boolean } | undefined)?.autoVincular === false
              ? { estado: 'elegir', candidatos: [{ jugadorId: ids['Valentino'], nombre: 'Valentino' }] }
              : { estado: 'auto', jugadorId: ids['Valentino'] },
        ),
      [`DELETE /api/grupos/${grupo.id}/vinculo`]: () => {
        vinculado = false
        return Response.json({ ok: true })
      },
    })
    // El celular ya sabía que estaba vinculado como Valentino (cache de Mi perfil)
    localStorage.setItem('golappzo:sesion', JSON.stringify({ usuario: VALENTINO, googleClientId: CLIENT_ID }))
    localStorage.setItem('golappzo:yo', JSON.stringify({ usuario: VALENTINO, grupos: [grupoDeUsuario(grupo.id, 'Futbol', ids['Valentino'], 'Valentino')] }))
    const router = abrir(`/g/${grupo.id}/vincular`)
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Desvincular' }))
    await waitFor(() => expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'DELETE', ruta: `/api/grupos/${grupo.id}/vinculo` })))
    if (router.state.location.pathname !== `/g/${grupo.id}`) await router.navigate(`/g/${grupo.id}`)
    await esperarHub()
    await waitFor(() =>
      expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'POST', ruta: `/api/grupos/${grupo.id}/yo`, cuerpo: { autoVincular: false } })),
    )
    expect(screen.queryByText(/Jugás como Valentino/)).not.toBeInTheDocument()
  })

  it('Vincular no ofrece jugadores vinculados a otras cuentas', async () => {
    const { grupo, ids } = await grupoFutbol()
    vincularEnNube(OTRA_CUENTA, grupo.id, ids['Juan'])
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }),
      [`POST /api/grupos/${grupo.id}/yo`]: ok({ estado: 'nuevo' }),
    })
    abrir(`/g/${grupo.id}/vincular`)
    expect(await screen.findByRole('button', { name: /^Pedro/ })).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Juan/ })).not.toBeInTheDocument())
  })

  it('sin sesión el hub no pregunta quién sos ni muestra nada de cuentas (caso borde 16)', async () => {
    const { grupo } = await grupoFutbol()
    conectar({ 'GET /api/sesion': sinSesion })
    abrir(`/g/${grupo.id}`)
    await esperarHub()
    await waitFor(() => expect(pedidos.some((p) => p.ruta === '/api/sesion')).toBe(true))
    expect(pedidos.some((p) => p.ruta === `/api/grupos/${grupo.id}/yo`)).toBe(false)
    expect(screen.queryByText(/Jugás como/)).not.toBeInTheDocument()
    expect(queryAccion(/Sumarme como/)).toBeNull()
  })

  it('sin señal muestra el último vínculo conocido y no "Sumarme" (caso borde 17)', async () => {
    const { grupo, ids } = await grupoFutbol()
    localStorage.setItem('golappzo:sesion', JSON.stringify({ usuario: VALENTINO, googleClientId: CLIENT_ID }))
    localStorage.setItem('golappzo:yo', JSON.stringify({ usuario: VALENTINO, grupos: [grupoDeUsuario(grupo.id, 'Futbol', ids['Valentino'], 'Valentino')] }))
    sinSenal()
    abrir(`/g/${grupo.id}`)
    await esperarHub()
    expect(await screen.findByText(/Jugás como Valentino/)).toBeVisible()
    expect(queryAccion(/Sumarme como/)).toBeNull()
    expect(screen.queryByText('No estás en este grupo')).not.toBeInTheDocument()
  })
})

// ---- Puntuar ----

const HORA = 60 * 60_000
const EMPEZO = new Date(2026, 11, 1, 20, 5).getTime()
const TERMINO = EMPEZO + HORA
const GRUPO_P = 'PuntuarGlobalPuntua123'

function relojEn(ahora: number) {
  vi.useFakeTimers({ toFake: ['Date'], shouldAdvanceTime: true })
  vi.setSystemTime(ahora)
}

const normalizar = (t: string | null) => (t ?? '').replace(/\s+/g, ' ').trim()
function porTextoExacto(texto: string): HTMLElement {
  const candidatos = screen.getAllByText((_, el) => normalizar(el?.textContent ?? null) === texto)
  return candidatos.find((el) => ![...el.children].some((h) => normalizar(h.textContent) === texto)) ?? candidatos[0]
}

/** Juan y Tincho (A) vs Pedro y Nico (B), terminado 21:05; en la nube y en el celular. */
async function partidoTerminado() {
  const grupo: Grupo = { id: GRUPO_P, nombre: 'Futbol', creadoEn: EMPEZO - 7 * 24 * HORA }
  const nombres = ['Juan', 'Tincho', 'Pedro', 'Nico']
  const ids: Record<string, Id> = {}
  const jugadores: Jugador[] = nombres.map((nombre, i) => {
    ids[nombre] = `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`
    return { id: ids[nombre], grupoId: GRUPO_P, nombre, invitado: false, creadoEn: grupo.creadoEn + i }
  })
  const partido: Partido = {
    id: '13131313-1313-4131-8131-131313131313',
    grupoId: GRUPO_P,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: EMPEZO,
    terminadoEn: TERMINO,
  }
  const equipos: Record<string, Equipo> = { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' }
  const partidoJugadores: PartidoJugador[] = nombres.map((n) => ({ partidoId: partido.id, jugadorId: ids[n], equipo: equipos[n] }))
  expect((await subirLote(nube, GRUPO_P, { grupo, jugadores, partidos: [partido], partidoJugadores, eventos: [] })).status).toBe(200)
  await db.grupos.add(grupo)
  await db.jugadores.bulkAdd(jugadores)
  await db.partidos.add(partido)
  await db.partidoJugadores.bulkAdd(partidoJugadores)
  return { ids, partido }
}

describe('Puntuar con jugadores vinculados (US-14)', () => {
  it('nadie se hace pasar por mí', async () => {
    // Dado que "Juan" está vinculado a mi cuenta
    relojEn(TERMINO + HORA)
    const { ids, partido } = await partidoTerminado()
    vincularEnNube(VALENTINO.id, GRUPO_P, ids['Juan'])
    // Cuando otro celular (sin sesión) quiere elegir "Soy Juan" para puntuar
    conectar({ 'GET /api/sesion': sinSesion })
    abrir(`/g/${GRUPO_P}/puntuar/${partido.id}`)
    expect(await screen.findByRole('heading', { name: '¿Quién sos?' })).toBeVisible()
    expect(await screen.findByRole('button', { name: 'Tincho' })).toBeVisible()
    // Entonces Juan no aparece en la lista
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Juan/ })).not.toBeInTheDocument())
  })

  it('un "Soy" guardado que es un jugador vinculado a otra cuenta se ignora y se pregunta "¿Quién sos?"', async () => {
    relojEn(TERMINO + HORA)
    const { ids, partido } = await partidoTerminado()
    vincularEnNube(OTRA_CUENTA, GRUPO_P, ids['Juan'])
    localStorage.setItem(`golappzo:soy:${GRUPO_P}`, ids['Juan'])
    conectar({ 'GET /api/sesion': sinSesion })
    abrir(`/g/${GRUPO_P}/puntuar/${partido.id}`)
    expect(await screen.findByRole('heading', { name: '¿Quién sos?' }, { timeout: 3000 })).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Juan/ })).not.toBeInTheDocument()
  })

  it('con sesión y vínculo, "Sos Juan" queda fijo sin "Cambiar" (caso borde 12)', async () => {
    relojEn(TERMINO + HORA)
    const { ids, partido } = await partidoTerminado()
    vincularEnNube(VALENTINO.id, GRUPO_P, ids['Juan'])
    // Este celular tenía guardado "Soy Tincho" de antes
    localStorage.setItem(`golappzo:soy:${GRUPO_P}`, ids['Tincho'])
    const juan = { ...VALENTINO, nombreJugador: 'Juan' }
    conectar({
      'GET /api/sesion': sesionDe(juan),
      'GET /api/yo': ok({ usuario: juan, grupos: [grupoDeUsuario(GRUPO_P, 'Futbol', ids['Juan'], 'Juan')] }),
      [`POST /api/grupos/${GRUPO_P}/yo`]: ok({ estado: 'vinculado', jugadorId: ids['Juan'] }),
    })
    abrir(`/g/${GRUPO_P}/puntuar/${partido.id}`)
    await waitFor(() => expect(porTextoExacto('Sos Juan')).toBeVisible(), { timeout: 3000 })
    expect(screen.queryByRole('button', { name: 'Cambiar' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '¿Quién sos?' })).not.toBeInTheDocument()
    expect(screen.getByRole('radiogroup', { name: 'Tincho' })).toBeVisible()
    expect(screen.queryByRole('radiogroup', { name: 'Juan' })).not.toBeInTheDocument()
  })
})

describe('Mi perfil con estadísticas globales (US-14)', () => {
  it('estadísticas globales', async () => {
    // Dado que estoy en dos grupos
    conectar({
      'GET /api/sesion': sesionDe(VALENTINO),
      'GET /api/yo': ok({
        usuario: VALENTINO,
        grupos: [
          grupoDeUsuario('JuevesJuevesJueves1234', 'Los del jueves', 'j1', 'Valentino', { pj: 12, goles: 9, asistencias: 4, estrellas: { cantidad: 4, suma: 18 } }),
          grupoDeUsuario('OficinaOficinaOficina1', 'Fútbol de la oficina', 'j2', 'Valentino', { pj: 8, goles: 5, asistencias: 3, estrellas: { cantidad: 1, suma: 2 } }),
        ],
      }),
    })
    // Cuando abro "Mi perfil"
    abrir('/yo')
    // Entonces veo mis partidos, goles, asistencias y estrellas sumando todos mis grupos
    const titulo = await screen.findByRole('heading', { name: 'Tus números en todos los grupos' })
    expect(titulo).toBeVisible()
    const total = titulo.closest('section') as HTMLElement
    expect(total).not.toBeNull()
    for (const n of ['20', '14', '7', '4,0']) expect(within(total).getAllByText(n).length).toBeGreaterThan(0)
    // Arriba del detalle por grupo
    const grupo = screen.getByText('Los del jueves')
    expect(titulo.compareDocumentPosition(grupo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Y el nombre de jugador con "Cambiar" → /yo/nombre
    expect(screen.getByText(/Nombre de jugador: Valentino/)).toBeVisible()
  })

  it('"Cambiar" el nombre de jugador abre /yo/nombre con el nombre actual', async () => {
    conectar({ 'GET /api/sesion': sesionDe(VALENTINO), 'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }) })
    const router = abrir('/yo')
    await userEvent.setup().click(await screen.findByRole('link', { name: 'Cambiar' }))
    await esperarRuta(router, '/yo/nombre')
    expect(await screen.findByRole('textbox')).toHaveValue('Valentino')
  })

  it('sin grupos vinculados muestra que la app te encuentra sola', async () => {
    conectar({ 'GET /api/sesion': sesionDe(VALENTINO), 'GET /api/yo': ok({ usuario: VALENTINO, grupos: [] }) })
    abrir('/yo')
    expect(await screen.findByText('Todavía no estás en ningún grupo. Entrá a tu grupo y la app te encuentra sola.')).toBeVisible()
  })
})
