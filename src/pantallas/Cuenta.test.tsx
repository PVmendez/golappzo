// US-12 (#19) Cuenta de Google opcional y grupos públicos: pantallas. Se monta la app con
// `createMemoryRouter(rutas)`. Las rutas de cuentas y públicos (/api/sesion, /api/yo,
// /api/publicos, .../vinculo, .../visibilidad) responden con datos armados en el test; el resto
// (GET y sync del grupo) va a la "nube" (Worker real + D1 en memoria).
//
// Interfaz que asumen estos tests (docs/especificacion.md US-12 + docs/arquitectura.md):
// - src/componentes/BotonGoogle.tsx exporta `BotonGoogle({ clientId, onCredencial })`: carga GIS
//   y llama `onCredencial(credencial)` con el ID token. Acá se mockea con un botón "Entrar con Google".
// - El Inicio pide GET /api/sesion: con `googleClientId` y señal muestra <BotonGoogle>; con sesión,
//   un link a `/yo` con el nombre de pila (avatar). Link "Grupos públicos" → `/explorar` siempre.
// - Hub: con sesión y sin vínculo, "¿Sos uno de este grupo?" + "Vincular mi jugador"; vinculado,
//   "Vinculado como Juan · Cambiar"; sin sesión, nada. Sección "Ajustes del grupo" con un
//   interruptor (role switch o checkbox) "Grupo público".
// - Rutas nuevas: /g/:grupoId/vincular, /yo, /explorar, /publico/:idPublico.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Grupo, Id } from '../../shared/tipos'
import { crearNube, fetchSinSenal, type Nube } from '../../tests/unit/nube'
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
const JUAN = { id: '110248495921238986420', nombre: 'Juan Pérez', foto: null }
const ID_PUBLICO = 'PublicoPublicoPublico1'

interface Pedido {
  metodo: string
  ruta: string
  busqueda: string
  cuerpo: unknown
}

type Manejador = (p: Pedido) => Response | Promise<Response>

let nube: Nube
let pedidos: Pedido[]

/** fetch global: las rutas de `canned` responden lo armado; el resto va a la nube. */
function conectar(canned: Record<string, Manejador>) {
  pedidos = []
  vi.stubGlobal('fetch', async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const request = entrada instanceof Request ? entrada : new Request(new URL(String(entrada), 'http://localhost'), init)
    const url = new URL(request.url)
    const texto = request.method === 'GET' ? '' : await request.clone().text()
    const pedido = { metodo: request.method, ruta: url.pathname, busqueda: url.search, cuerpo: texto ? JSON.parse(texto) : undefined }
    pedidos.push(pedido)
    const manejador = canned[`${request.method} ${url.pathname}`]
    if (manejador) return manejador(pedido)
    return nube.fetch(request)
  })
}

const ok = (datos: unknown) => () => Response.json(datos)
const conEstado = (status: number, datos: unknown = { error: 'x' }) => () => Response.json(datos, { status })
const sinSesion = ok({ usuario: null, googleClientId: CLIENT_ID })
const conSesion = ok({ usuario: JUAN, googleClientId: CLIENT_ID })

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

function interruptor(nombre: string) {
  return screen.queryByRole('switch', { name: nombre }) ?? screen.getByRole('checkbox', { name: nombre })
}

/** Grupo "Los del jueves" con Juan, Pedro, Tincho y Primo (invitado), en el celular y en la nube. */
async function grupoJueves(): Promise<{ grupo: Grupo; ids: Record<string, Id> }> {
  const grupo = await crearGrupo('Los del jueves')
  const ids: Record<string, Id> = {}
  for (const n of ['Juan', 'Pedro', 'Tincho']) ids[n] = (await agregarJugador(grupo.id, n)).id
  const primo = await agregarJugador(grupo.id, 'Primo')
  await db.jugadores.update(primo.id, { invitado: true })
  ids['Primo'] = primo.id
  await sincronizar(grupo.id, { fetch: nube.fetch })
  return { grupo, ids }
}

async function esperarHub(nombre: string) {
  await waitFor(() => expect(screen.getAllByRole('heading', { name: nombre }).length).toBeGreaterThan(0))
  expect(accion('Armar partido')).toBeVisible()
}

const grupoDeUsuario = (grupoId: Id, nombre: string, jugadorId: Id, jugadorNombre: string, stats: Partial<Record<string, unknown>> = {}) => ({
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

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  conectar({})
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Inicio con cuenta de Google (US-12)', () => {
  it('con señal y client ID configurado muestra "Entrar con Google" y el link "Grupos públicos"', async () => {
    conectar({ 'GET /api/sesion': sinSesion })
    abrir('/')
    expect(await screen.findByRole('button', { name: 'Entrar con Google' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Grupos públicos' })).toHaveAttribute('href', '/explorar')
  })

  it('sin client ID configurado no muestra el botón de Google y el resto anda igual (caso borde 9)', async () => {
    conectar({ 'GET /api/sesion': ok({ usuario: null, googleClientId: null }) })
    abrir('/')
    expect(await screen.findByRole('button', { name: 'Crear grupo' })).toBeInTheDocument()
    await waitFor(() => expect(pedidos.some((p) => p.ruta === '/api/sesion')).toBe(true))
    expect(screen.queryByRole('button', { name: 'Entrar con Google' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Grupos públicos' })).toBeVisible()
  })

  it('sin señal no muestra el botón de Google y el resto anda igual (caso borde 9)', async () => {
    sinSenal()
    abrir('/')
    expect(await screen.findByRole('button', { name: 'Crear grupo' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Entrar con Google' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Grupos públicos' })).toBeVisible()
  })

  it('entrar con Google: veo mi nombre arriba y mis grupos vinculados en "Tus grupos"', async () => {
    // Dado que estoy en el inicio con señal
    conectar({
      'GET /api/sesion': sinSesion,
      'POST /api/sesion': ok({ usuario: JUAN }),
      'GET /api/yo': ok({
        usuario: JUAN,
        grupos: [
          grupoDeUsuario('JuevesJuevesJueves1234', 'Los del jueves', 'j1', 'Juan'),
          grupoDeUsuario('OficinaOficinaOficina1', 'Fútbol de la oficina', 'j2', 'Juan'),
        ],
      }),
    })
    const router = abrir('/')
    const user = userEvent.setup()

    // Cuando toco "Entrar con Google" y elijo mi cuenta
    await user.click(await screen.findByRole('button', { name: 'Entrar con Google' }))

    // Entonces la credencial llega a la nube y veo mi nombre arriba (link a Mi perfil)
    await waitFor(() => expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'POST', ruta: '/api/sesion', cuerpo: { credencial: 'id-token-de-google' } })))
    const avatar = await screen.findByRole('link', { name: /Juan/ })
    expect(avatar).toHaveAttribute('href', '/yo')
    expect(screen.queryByRole('button', { name: 'Entrar con Google' })).not.toBeInTheDocument()
    // Y los dos grupos aparecen en "Tus grupos", sin redirigir
    expect(await screen.findByRole('link', { name: 'Los del jueves' })).toBeVisible()
    expect(screen.getByRole('link', { name: 'Fútbol de la oficina' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/')
  })

  it('error al entrar: "No pudimos entrar. Probá de nuevo."', async () => {
    conectar({ 'GET /api/sesion': sinSesion, 'POST /api/sesion': conEstado(401) })
    abrir('/')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Entrar con Google' }))
    expect(await screen.findByText('No pudimos entrar. Probá de nuevo.')).toBeVisible()
  })

  it('con sesión guardada se ve el avatar aunque no haya señal', async () => {
    conectar({ 'GET /api/sesion': conSesion, 'GET /api/yo': ok({ usuario: JUAN, grupos: [] }) })
    abrir('/')
    expect(await screen.findByRole('link', { name: /Juan/ })).toBeVisible()
    cleanup()
    sinSenal()
    abrir('/')
    expect(await screen.findByRole('link', { name: /Juan/ })).toHaveAttribute('href', '/yo')
  })
})

describe('Hub con cuenta (US-12)', () => {
  it('sin sesión el hub no muestra nada de cuentas (caso borde 10)', async () => {
    const { grupo } = await grupoJueves()
    conectar({ 'GET /api/sesion': sinSesion })
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los del jueves')
    await waitFor(() => expect(pedidos.some((p) => p.ruta === '/api/sesion')).toBe(true))
    expect(screen.queryByText(/Vincular mi jugador/)).not.toBeInTheDocument()
    expect(screen.queryByText(/Vinculado como/)).not.toBeInTheDocument()
  })

  it('con sesión y sin vínculo muestra "¿Sos uno de este grupo?" y "Vincular mi jugador"', async () => {
    const { grupo } = await grupoJueves()
    conectar({ 'GET /api/sesion': conSesion, 'GET /api/yo': ok({ usuario: JUAN, grupos: [] }) })
    const router = abrir(`/g/${grupo.id}`)
    await esperarHub('Los del jueves')
    expect(await screen.findByText('¿Sos uno de este grupo?')).toBeVisible()
    await userEvent.setup().click(accion('Vincular mi jugador'))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/vincular`))
  })

  it('con sesión y vinculado muestra "Vinculado como Juan · Cambiar" y no la tarjeta (caso borde 11)', async () => {
    const { grupo, ids } = await grupoJueves()
    conectar({
      'GET /api/sesion': conSesion,
      'GET /api/yo': ok({ usuario: JUAN, grupos: [grupoDeUsuario(grupo.id, 'Los del jueves', ids['Juan'], 'Juan')] }),
    })
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los del jueves')
    expect(await screen.findByText(/Vinculado como Juan/)).toBeVisible()
    expect(accion('Cambiar')).toBeVisible()
    expect(screen.queryByText('¿Sos uno de este grupo?')).not.toBeInTheDocument()
  })

  it('hacer público el grupo: el interruptor "Grupo público" manda el cambio y actualiza el texto', async () => {
    // Dado que estoy en el grupo con señal (sin cuenta)
    const { grupo } = await grupoJueves()
    conectar({
      'GET /api/sesion': sinSesion,
      [`PUT /api/grupos/${grupo.id}/visibilidad`]: ok({ publico: true, idPublico: ID_PUBLICO }),
    })
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los del jueves')
    // Privado por defecto
    expect(screen.getByRole('heading', { name: 'Ajustes del grupo' })).toBeVisible()
    const control = await waitFor(() => interruptor('Grupo público'))
    expect(control).not.toBeChecked()
    expect(screen.getByText('Solo entra quien tiene el link.')).toBeVisible()

    // Cuando activo "Grupo público"
    await userEvent.setup().click(control)

    // Entonces se manda a la nube y cambia el texto
    await waitFor(() =>
      expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'PUT', ruta: `/api/grupos/${grupo.id}/visibilidad`, cuerpo: { publico: true } })),
    )
    await waitFor(() => expect(interruptor('Grupo público')).toBeChecked())
    expect(screen.getByText('Aparece en Grupos públicos. Cualquiera ve la tabla, pero no el link.')).toBeVisible()
  })

  it('si falla el cambio, el interruptor vuelve y dice "No se pudo cambiar. Probá de nuevo."', async () => {
    const { grupo } = await grupoJueves()
    conectar({ 'GET /api/sesion': sinSesion, [`PUT /api/grupos/${grupo.id}/visibilidad`]: conEstado(500) })
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los del jueves')
    await userEvent.setup().click(await waitFor(() => interruptor('Grupo público')))
    expect(await screen.findByText('No se pudo cambiar. Probá de nuevo.')).toBeVisible()
    expect(interruptor('Grupo público')).not.toBeChecked()
  })

  it('sin señal el interruptor está deshabilitado con "Necesita conexión" (caso borde 15)', async () => {
    const { grupo } = await grupoJueves()
    sinSenal()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los del jueves')
    expect(await waitFor(() => interruptor('Grupo público'))).toBeDisabled()
    expect(screen.getByText('Necesita conexión')).toBeVisible()
  })
})

describe('Vincular mi jugador /g/:grupoId/vincular (US-12)', () => {
  it('vincular mi cuenta con mi jugador: elijo "Juan", vuelvo al hub y el celular queda como "Soy Juan"', async () => {
    // Dado que entré con Google y abro el grupo "Los del jueves"
    const { grupo, ids } = await grupoJueves()
    let vinculado = false
    conectar({
      'GET /api/sesion': conSesion,
      'GET /api/yo': () =>
        Response.json({ usuario: JUAN, grupos: vinculado ? [grupoDeUsuario(grupo.id, 'Los del jueves', ids['Juan'], 'Juan')] : [] }),
      [`PUT /api/grupos/${grupo.id}/vinculo`]: () => {
        vinculado = true
        return Response.json({ jugadorId: ids['Juan'] })
      },
    })
    const router = abrir(`/g/${grupo.id}/vincular`)
    expect(await screen.findByRole('heading', { name: '¿Cuál sos vos?' })).toBeVisible()
    // Los invitados no aparecen (caso borde 12)
    expect(screen.queryByRole('button', { name: /Primo/ })).not.toBeInTheDocument()

    // Cuando elijo "Juan"
    await userEvent.setup().click(screen.getByRole('button', { name: /^Juan/ }))

    // Entonces la nube lo vincula, vuelvo al hub y quedo como "Soy Juan"
    await waitFor(() =>
      expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'PUT', ruta: `/api/grupos/${grupo.id}/vinculo`, cuerpo: { jugadorId: ids['Juan'] } })),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}`))
    expect(localStorage.getItem(`golappzo:soy:${grupo.id}`)).toBe(ids['Juan'])
  })

  it('un jugador tiene una sola cuenta: "Juan ya está vinculado a otra cuenta" y no cambia nada', async () => {
    const { grupo, ids } = await grupoJueves()
    conectar({
      'GET /api/sesion': conSesion,
      'GET /api/yo': ok({ usuario: JUAN, grupos: [] }),
      [`PUT /api/grupos/${grupo.id}/vinculo`]: conEstado(409, { error: 'jugador_vinculado' }),
    })
    const router = abrir(`/g/${grupo.id}/vincular`)
    await userEvent.setup().click(await screen.findByRole('button', { name: /^Juan/ }))
    expect(await screen.findByText('Juan ya está vinculado a otra cuenta')).toBeVisible()
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/vincular`)
    expect(localStorage.getItem(`golappzo:soy:${grupo.id}`)).toBeNull()
    expect(ids['Juan']).toBeTruthy()
  })

  it('sin sesión redirige al hub', async () => {
    const { grupo } = await grupoJueves()
    conectar({ 'GET /api/sesion': sinSesion })
    const router = abrir(`/g/${grupo.id}/vincular`)
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}`))
  })
})

describe('Mi perfil /yo (US-12)', () => {
  it('ver todos mis grupos: totales y una fila por grupo vinculado "como Juan"', async () => {
    // Dado que vinculé mi jugador en "Los del jueves" y en "Fútbol de la oficina"
    registrarGrupo({ id: 'JuevesJuevesJueves1234', nombre: 'Los del jueves' })
    conectar({
      'GET /api/sesion': conSesion,
      'GET /api/yo': ok({
        usuario: JUAN,
        grupos: [
          grupoDeUsuario('JuevesJuevesJueves1234', 'Los del jueves', 'j1', 'Juan', { pj: 12, goles: 9, asistencias: 4, estrellas: { cantidad: 4, suma: 18 } }),
          grupoDeUsuario('OficinaOficinaOficina1', 'Fútbol de la oficina', 'j2', 'Juancho', { pj: 8, goles: 5, asistencias: 3, estrellas: { cantidad: 1, suma: 2 } }),
        ],
      }),
    })
    // Cuando abro "Mi perfil"
    abrir('/yo')
    // Entonces veo mi nombre, el total y cada grupo
    expect(await screen.findByText('Juan Pérez')).toBeVisible()
    expect(await screen.findByText('Los del jueves')).toBeVisible()
    expect(screen.getByText('Fútbol de la oficina')).toBeVisible()
    expect(screen.getByText('como Juan')).toBeVisible()
    expect(screen.getByText('como Juancho')).toBeVisible()
    expect(screen.getByText('Total')).toBeVisible()
    // Total: 20 PJ, 14 G, 7 A, ★ (18 + 2) / (4 + 1) = 4,0
    for (const n of ['20', '14', '7', '4,0']) expect(screen.getAllByText(n).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Salir' })).toBeVisible()
  })

  it('sin vínculos muestra el texto para vincular', async () => {
    conectar({ 'GET /api/sesion': conSesion, 'GET /api/yo': ok({ usuario: JUAN, grupos: [] }) })
    abrir('/yo')
    expect(
      await screen.findByText('Todavía no vinculaste tu jugador en ningún grupo. Entrá a un grupo y tocá Vincular mi jugador.'),
    ).toBeVisible()
  })

  it('"Salir" cierra la sesión y vuelve al Inicio sin sesión (caso borde 21)', async () => {
    let conectado = true
    conectar({
      'GET /api/sesion': () => Response.json({ usuario: conectado ? JUAN : null, googleClientId: CLIENT_ID }),
      'GET /api/yo': ok({ usuario: JUAN, grupos: [] }),
      'DELETE /api/sesion': () => {
        conectado = false
        return Response.json({ ok: true })
      },
    })
    const router = abrir('/yo')
    await userEvent.setup().click(await screen.findByRole('button', { name: 'Salir' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'DELETE', ruta: '/api/sesion' }))
    expect(await screen.findByRole('button', { name: 'Entrar con Google' })).toBeVisible()
    expect(localStorage.getItem('golappzo:sesion')).toBeNull()
  })

  it('sin sesión redirige al Inicio', async () => {
    conectar({ 'GET /api/sesion': sinSesion, 'GET /api/yo': conEstado(401) })
    const router = abrir('/yo')
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})

describe('Grupos públicos /explorar (US-12)', () => {
  it('lista los grupos públicos con nombre y "23 partidos"', async () => {
    conectar({
      'GET /api/publicos': ok([
        { idPublico: ID_PUBLICO, nombre: 'Fútbol de los martes', jugadores: 12, partidos: 23, ultimoPartidoEn: 2 },
        { idPublico: 'OtroPublicoOtroPublic1', nombre: 'Los del jueves', jugadores: 10, partidos: 1, ultimoPartidoEn: 1 },
      ]),
    })
    abrir('/explorar')
    expect(await screen.findByRole('heading', { name: 'Grupos públicos' })).toBeVisible()
    const martes = await screen.findByRole('link', { name: /Fútbol de los martes/ })
    expect(martes).toHaveAttribute('href', `/publico/${ID_PUBLICO}`)
    expect(within(martes).getByText('23 partidos')).toBeVisible()
    expect(screen.getByRole('textbox', { name: 'Buscar por nombre' })).toBeVisible()
  })

  it('buscar manda el texto a la nube; sin resultados dice "No hay grupos públicos con ese nombre."', async () => {
    conectar({
      'GET /api/publicos': (p) =>
        Response.json(
          new URLSearchParams(p.busqueda).get('q')
            ? []
            : [{ idPublico: ID_PUBLICO, nombre: 'Fútbol de los martes', jugadores: 12, partidos: 23, ultimoPartidoEn: 2 }],
        ),
    })
    abrir('/explorar')
    await screen.findByRole('link', { name: /Fútbol de los martes/ })
    await userEvent.setup().type(screen.getByRole('textbox', { name: 'Buscar por nombre' }), 'basquet')
    expect(await screen.findByText('No hay grupos públicos con ese nombre.', {}, { timeout: 2000 })).toBeVisible()
    expect(pedidos.some((p) => new URLSearchParams(p.busqueda).get('q') === 'basquet')).toBe(true)
  })

  it('sin grupos públicos: "Todavía no hay grupos públicos."', async () => {
    conectar({ 'GET /api/publicos': ok([]) })
    abrir('/explorar')
    expect(await screen.findByText('Todavía no hay grupos públicos.')).toBeVisible()
  })

  it('sin señal: "Necesitás conexión para ver los grupos públicos." y "Reintentar"', async () => {
    sinSenal()
    abrir('/explorar')
    expect(await screen.findByText('Necesitás conexión para ver los grupos públicos.')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeVisible()
  })
})

describe('Grupo público /publico/:idPublico (US-12)', () => {
  const detalle = {
    idPublico: ID_PUBLICO,
    nombre: 'Fútbol de los martes',
    estadisticas: [
      { nombre: 'Juan', invitado: false, pj: 2, goles: 3, asistencias: 1, promedio: 1.5, estrellas: 4.5 },
      { nombre: 'Pedro', invitado: false, pj: 2, goles: 1, asistencias: 0, promedio: 0.5, estrellas: null },
    ],
    ultimoPartido: {
      empezadoEn: new Date(2026, 11, 1, 20, 5).getTime(),
      terminadoEn: new Date(2026, 11, 1, 21, 5).getTime(),
      marcador: { A: 2, B: 1 },
      goles: [
        { nombre: 'Juan', goles: 2 },
        { nombre: 'Pedro', goles: 1 },
      ],
    },
  }

  it('quien lo ve desde ahí solo puede mirar: tabla y último partido, sin acciones ni link', async () => {
    conectar({ [`GET /api/publicos/${ID_PUBLICO}`]: ok(detalle) })
    abrir(`/publico/${ID_PUBLICO}`)
    expect(await screen.findByRole('heading', { name: 'Fútbol de los martes' })).toBeVisible()
    const tabla = screen.getByRole('region', { name: 'Tabla' })
    expect(within(tabla).getByText('Juan')).toBeVisible()
    expect(within(tabla).getByText('Pedro')).toBeVisible()
    expect(screen.getByRole('region', { name: 'Último partido' })).toBeVisible()
    expect(screen.getByText('Para sumarte, pedile el link a alguien del grupo.')).toBeVisible()
    for (const nombre of ['Armar partido', 'Jugadores', 'Compartir link', 'Puntuar', 'Estadísticas']) {
      expect(screen.queryByRole('button', { name: nombre })).not.toBeInTheDocument()
      expect(screen.queryByRole('link', { name: nombre })).not.toBeInTheDocument()
    }
    expect(document.body.innerHTML).not.toMatch(/\/g\//)
  })

  it('si el grupo dejó de ser público: "Este grupo no es público." y "Ver grupos públicos" (caso borde 16)', async () => {
    conectar({ [`GET /api/publicos/${ID_PUBLICO}`]: conEstado(404, { error: 'no encontrado' }) })
    const router = abrir(`/publico/${ID_PUBLICO}`)
    expect(await screen.findByText('Este grupo no es público.')).toBeVisible()
    await userEvent.setup().click(accion('Ver grupos públicos'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/explorar'))
  })
})

