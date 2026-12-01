// US-13 (#21) Pantalla de inicio, lista de todos los grupos y código para los privados. Se monta la
// app con `createMemoryRouter(rutas)`; el fetch global va a la "nube" (Worker real + D1 en memoria)
// salvo las rutas que el test arma a mano (`conectar`).
//
// Interfaz que asumen estos tests (docs/especificacion.md US-13):
// - Inicio `/`: logo (img "GolAPPzo"), sección con heading "Mis grupos" y una fila por grupo
//   (botón o link con el nombre del grupo, "Último uso mar 1/12"); vacío: "Todavía no tenés grupos
//   en este celular. Buscá el tuyo o creá uno."; acciones "Buscar grupos" → `/grupos` y "Crear
//   grupo" → `/crear` (links o botones). No redirige al hub con un solo grupo. Si un grupo tiene un
//   partido en curso en IndexedDB su fila va primera, con "EN VIVO" y el marcador "2 – 1", y lleva
//   al Juego. Al abrir la app, si este celular marca un partido en curso, entra directo al Juego.
// - `/crear`: "‹ Volver" al Inicio, heading "Crear grupo" y el FormularioGrupo de US-01.
// - `/grupos`: "‹ Volver", heading "Buscar grupos", campo "Buscar por nombre", cabecera "Grupo",
//   "Jug.", "PJ", "Último"; una fila por grupo (botón o link cuyo nombre incluye el del grupo) con
//   candado `aria-label="Privado"` solo en los privados; "Tuyo" en los que ya están en el celular.
//   Vacío: "Todavía no hay grupos."; sin resultados: "No hay grupos con ese nombre."; sin señal:
//   "Necesitás conexión para buscar grupos." + "Reintentar".
// - Hoja "Código del grupo": role dialog con nombre "Código del grupo", un textbox (pasa a
//   mayúsculas y saca espacios, máx. 6, con foco al abrir), botón "Entrar" (habilitado con 6) y
//   "Cancelar". Errores: "Código incorrecto" (vacía el campo, conserva el foco), "Demasiados
//   intentos. Probá de nuevo en N min" (campo y "Entrar" deshabilitados), "Necesita conexión".
// - Hub, "Ajustes del grupo": el código visible, botón "Compartir código" (Web Share con
//   "Código de <grupo> en GolAPPzo: <código>" o copia y "Código copiado") y botón "Cambiar código"
//   (deshabilitado sin señal; si falla, "No se pudo cambiar. Probá de nuevo."). Textos del
//   interruptor: ver TEXTO_PRIVADO_US13 / TEXTO_PUBLICO_US13. Pie: "Crear otro grupo" → `/crear`,
//   "Cambiar de grupo" → `/`.
// - Redirecciones: `/explorar` y `/publico/:id` → `/grupos`; `/?nuevo` → `/`.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Evento, Id, Partido } from '../../shared/tipos'
import { datosGrupo, sembrarGrupo, type GrupoSembrado } from '../../tests/unit/escenarios'
import { pedir } from '../../tests/unit/google'
import { crearNube, fetchSinSenal, type Nube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { claveMarcador } from '../datos/marcador'
import { listarMisGrupos, registrarGrupo } from '../datos/misGrupos'
import { sincronizar } from '../datos/sync'
import { rutas } from '../rutas'

vi.mock('../componentes/BotonGoogle', () => ({
  BotonGoogle: () => <button type="button">Entrar con Google</button>,
}))

const MIN = 60_000
const VACIO = 'Todavía no tenés grupos en este celular. Buscá el tuyo o creá uno.'
const TEXTO_PRIVADO_US13 = 'Privado: aparece en la lista con candado. Se entra con el código o con el link.'
const TEXTO_PUBLICO_US13 = 'Público: cualquiera lo encuentra en Buscar grupos y entra.'
const ID_DE_GRUPO = /^\/g\/([0-9A-Za-z]{22})\/jugadores$/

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
function conectar(canned: Record<string, Manejador> = {}) {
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

const sinSesion = () => Response.json({ usuario: null, googleClientId: null })
const conEstado = (status: number, datos: unknown = { error: 'x' }) => () => Response.json(datos, { status })
const cortado = () => {
  throw new TypeError('Failed to fetch')
}

function sinSenal() {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  vi.stubGlobal('fetch', fetchSinSenal)
}

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

/** Acciones que pueden ser links o botones: lo que importa es el nombre. */
function accion(nombre: string | RegExp) {
  return screen.queryByRole('link', { name: nombre }) ?? screen.getByRole('button', { name: nombre })
}

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Fila de un grupo (en Mis grupos o en Buscar grupos): botón o link cuyo nombre incluye el del grupo. */
function fila(nombre: string) {
  const patron = new RegExp(escapar(nombre))
  return screen.queryByRole('button', { name: patron }) ?? screen.getByRole('link', { name: patron })
}

async function esperarFila(nombre: string) {
  return waitFor(() => fila(nombre), { timeout: 2000 })
}

async function esperarHub(nombre: string) {
  await waitFor(() => expect(screen.getAllByRole('heading', { name: nombre }).length).toBeGreaterThan(0), { timeout: 2000 })
  expect(accion(/^(Armar partido|Ver partido|Volver al partido)$/)).toBeVisible()
}

async function infoEnLaNube(grupoId: string): Promise<{ codigo: string; idPublico: string }> {
  const info = (await (await pedir(nube, 'GET', `/api/grupos/${grupoId}`)).json()) as { codigo: string; idPublico: string }
  expect(info.codigo, 'GET /api/grupos/:id tiene que traer `codigo`').toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/)
  return info
}

/** Partido en curso escrito directo en IndexedDB con goles; si `marcaEste`, lo marca este celular. */
async function partidoEnCurso(nombreGrupo: string, goles: [string, Equipo][], marcaEste: boolean) {
  const grupo = await crearGrupo(nombreGrupo)
  const ids: Record<string, Id> = {}
  for (const n of ['Juan', 'Pedro']) ids[n] = (await agregarJugador(grupo.id, n)).id
  const partido: Partido = {
    id: crypto.randomUUID(),
    grupoId: grupo.id,
    formato: 5,
    duracionMin: 60,
    cambioArqueroMin: 6,
    empezadoEn: Date.now() - 20 * MIN,
    terminadoEn: null,
  }
  await db.partidos.add(partido)
  await db.partidoJugadores.bulkAdd([
    { partidoId: partido.id, jugadorId: ids['Juan'], equipo: 'A' },
    { partidoId: partido.id, jugadorId: ids['Pedro'], equipo: 'B' },
  ])
  const eventos: Evento[] = goles.map(([nombre], i) => ({
    id: crypto.randomUUID(),
    partidoId: partido.id,
    tipo: 'gol',
    jugadorId: ids[nombre],
    eventoRef: null,
    minutoMs: (i + 1) * MIN,
    creadoEn: partido.empezadoEn + (i + 1) * MIN,
  }))
  await db.eventos.bulkAdd(eventos)
  if (marcaEste) localStorage.setItem(claveMarcador(partido.id), '1')
  return { grupo, partido }
}

let martes: GrupoSembrado
let jueves: GrupoSembrado

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  // En la nube: "Fútbol de los martes" (privado) y "Los del jueves" (público).
  martes = datosGrupo('MartesMartesMartes1234', 'Fútbol de los martes')
  jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves', new Date(2026, 10, 1, 20, 0).getTime())
  await sembrarGrupo(nube, martes)
  await sembrarGrupo(nube, jueves)
  expect((await pedir(nube, 'PUT', `/api/grupos/${jueves.grupo.id}/visibilidad`, { cuerpo: { publico: true } })).status).toBe(200)
  conectar({ 'GET /api/sesion': sinSesion })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  delete (navigator as { share?: unknown }).share
})

// =====================================================================================
describe('Inicio `/` (US-13)', () => {
  it('(1) la app abre en la pantalla de inicio', async () => {
    // Dado que abro la app
    // Y no hay un partido en curso que marque este celular
    const router = abrir('/')
    // Entonces veo la pantalla de inicio con el logo, "Mis grupos", "Buscar grupos" y "Crear grupo"
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    expect(screen.getAllByRole('img', { name: 'GolAPPzo' }).length).toBeGreaterThan(0)
    expect(accion('Buscar grupos')).toBeVisible()
    expect(accion('Crear grupo')).toBeVisible()
    // Y no me lleva directo a un formulario ni a un grupo
    expect(screen.queryByRole('textbox', { name: 'Nombre del grupo' })).not.toBeInTheDocument()
    expect(router.state.location.pathname).toBe('/')
  })

  it('"Mis grupos" vacío muestra el texto y los dos botones (caso borde 10)', async () => {
    abrir('/')
    expect(await screen.findByText(VACIO)).toBeVisible()
    expect(accion('Buscar grupos')).toBeVisible()
    expect(accion('Crear grupo')).toBeVisible()
  })

  it('con un solo grupo y sin partido, `/` muestra el Inicio y no el hub (caso borde 8)', async () => {
    const user = userEvent.setup()
    // Dado un solo grupo en el celular, usado el mar 1/12
    const grupo = await crearGrupo('Fútbol de los martes')
    registrarGrupo(grupo, new Date(2026, 11, 1, 20, 0).getTime())
    // Cuando abro la app
    const router = abrir('/')
    // Entonces veo el Inicio con mi grupo en "Mis grupos"
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    const miGrupo = await esperarFila('Fútbol de los martes')
    expect(within(miGrupo).getByText('Último uso mar 1/12')).toBeVisible()
    expect(router.state.location.pathname).toBe('/')
    expect(screen.queryByText(VACIO)).not.toBeInTheDocument()
    // Cuando toco la fila, entro al hub
    await user.click(miGrupo)
    await esperarHub('Fútbol de los martes')
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}`)
  })

  it('"Mis grupos" ordena por último uso, el más reciente arriba', async () => {
    const a = await crearGrupo('Fútbol de los martes')
    const b = await crearGrupo('Los del jueves')
    // (registrarGrupo siempre deja arriba al último registrado)
    registrarGrupo(b)
    registrarGrupo(a)
    abrir('/')
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    const martesFila = await esperarFila('Fútbol de los martes')
    const juevesFila = fila('Los del jueves')
    expect(martesFila.compareDocumentPosition(juevesFila) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('un grupo con partido en curso va primero, "EN VIVO" con el marcador, y lleva al Juego', async () => {
    const user = userEvent.setup()
    // Dado un grupo con un partido en curso que marca otro celular (2 – 1), usado hace rato
    const { grupo, partido } = await partidoEnCurso('Fútbol de los martes', [['Juan', 'A'], ['Juan', 'A'], ['Pedro', 'B']], false)
    registrarGrupo(grupo, 1_000)
    const otro = await crearGrupo('Los del jueves')
    registrarGrupo(otro, 5_000)
    // Cuando abro el Inicio
    const router = abrir('/')
    // Entonces la fila del partido en curso va primera, con "EN VIVO" y el marcador
    await waitFor(() => expect(within(fila('Fútbol de los martes')).getByText(/EN VIVO/)).toBeVisible(), { timeout: 2000 })
    const enVivo = fila('Fútbol de los martes')
    expect(enVivo).toHaveTextContent(/2\s*–\s*1/)
    expect(enVivo.compareDocumentPosition(fila('Los del jueves')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(within(fila('Los del jueves')).queryByText(/EN VIVO/)).not.toBeInTheDocument()
    // Cuando la toco, voy al Juego
    await user.click(enVivo)
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`))
  })

  it('(2) retomar el partido sigue igual: con un solo grupo, `/` entra directo al partido', async () => {
    // Dado que este celular está marcando un partido en curso
    const { grupo, partido } = await partidoEnCurso('Fútbol de los martes', [['Juan', 'A']], true)
    registrarGrupo(grupo)
    // Cuando abro la app
    const router = abrir('/')
    // Entonces entro directo al partido
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`), { timeout: 3000 })
  })

  it('volver al Inicio desde el Juego no vuelve a redirigir; la fila se ve "EN VIVO" (caso borde 9)', async () => {
    // Dado que estoy en el Juego de un partido que marca este celular
    const { grupo, partido } = await partidoEnCurso('Fútbol de los martes', [['Juan', 'A']], true)
    registrarGrupo(grupo)
    const router = abrir(`/g/${grupo.id}/partido/${partido.id}`)
    await waitFor(() => expect(router.state.location.pathname).toBe(`/g/${grupo.id}/partido/${partido.id}`))
    // Cuando navego al Inicio desde adentro de la app
    await router.navigate('/')
    // Entonces me quedo en el Inicio con la fila "EN VIVO"
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    await waitFor(() => expect(within(fila('Fútbol de los martes')).getByText(/EN VIVO/)).toBeVisible(), { timeout: 2000 })
    expect(router.state.location.pathname).toBe('/')
  })

  it('"Buscar grupos" lleva a `/grupos` y "Crear grupo" a `/crear`', async () => {
    const user = userEvent.setup()
    const router = abrir('/')
    await user.click(await waitFor(() => accion('Buscar grupos')))
    expect(await screen.findByRole('heading', { name: 'Buscar grupos' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/grupos')
    await user.click(accion('‹ Volver'))
    await user.click(await waitFor(() => accion('Crear grupo')))
    await waitFor(() => expect(router.state.location.pathname).toBe('/crear'))
  })

  it('sin señal el Inicio y "Mis grupos" andan igual (caso borde 17)', async () => {
    const grupo = await crearGrupo('Fútbol de los martes')
    registrarGrupo(grupo)
    sinSenal()
    abrir('/')
    expect(await esperarFila('Fútbol de los martes')).toBeVisible()
    expect(accion('Buscar grupos')).toBeVisible()
    expect(accion('Crear grupo')).toBeVisible()
  })
})

// =====================================================================================
describe('Crear grupo `/crear` (US-13)', () => {
  it('muestra el formulario de US-01: crear lleva a Jugadores y el grupo queda en "Mis grupos"', async () => {
    const user = userEvent.setup()
    // Dado que estoy en "Crear grupo"
    const router = abrir('/crear')
    expect(await screen.findByRole('heading', { name: 'Crear grupo' })).toBeVisible()
    const campo = screen.getByRole('textbox', { name: 'Nombre del grupo' })
    expect(campo).toHaveAttribute('placeholder', 'Ej: Fútbol de los martes')
    const crear = screen.getByRole('button', { name: 'Crear grupo' })
    expect(crear).toBeDisabled()
    // Cuando escribo el nombre y creo
    await user.type(campo, 'Fútbol de los miércoles')
    await user.click(crear)
    // Entonces voy a Jugadores del grupo nuevo
    expect(await screen.findByRole('heading', { name: 'Jugadores' })).toBeVisible()
    const grupoId = router.state.location.pathname.match(ID_DE_GRUPO)![1]
    // Y aparece en "Mis grupos"
    expect(listarMisGrupos()[0]).toMatchObject({ id: grupoId, nombre: 'Fútbol de los miércoles' })
  })

  it('funciona sin señal y aparece en "Mis grupos" enseguida (caso borde 20)', async () => {
    const user = userEvent.setup()
    sinSenal()
    const router = abrir('/crear')
    await user.type(await screen.findByRole('textbox', { name: 'Nombre del grupo' }), 'Sin señal en la cancha')
    await user.click(screen.getByRole('button', { name: 'Crear grupo' }))
    await waitFor(() => expect(router.state.location.pathname).toMatch(ID_DE_GRUPO))
    cleanup()
    abrir('/')
    expect(await esperarFila('Sin señal en la cancha')).toBeVisible()
  })

  it('"‹ Volver" lleva al Inicio', async () => {
    const user = userEvent.setup()
    const router = abrir('/crear')
    await user.click(await waitFor(() => accion('‹ Volver')))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})

// =====================================================================================
describe('Buscar grupos `/grupos` (US-13)', () => {
  it('(3) ver todos los grupos: públicos y privados con candado, y buscar por nombre', async () => {
    const user = userEvent.setup()
    // Dado que estoy en "Buscar grupos" con señal
    abrir('/grupos')
    expect(await screen.findByRole('heading', { name: 'Buscar grupos' })).toBeVisible()
    // Entonces veo todos los grupos, con su nombre y un candado en los privados
    const filaMartes = await esperarFila('Fútbol de los martes')
    const filaJueves = fila('Los del jueves')
    expect(within(filaMartes).getByLabelText('Privado')).toBeInTheDocument()
    expect(within(filaJueves).queryByLabelText('Privado')).not.toBeInTheDocument()
    // Con jugadores y partidos jugados
    expect(within(filaMartes).getByText('5')).toBeInTheDocument()
    expect(within(filaMartes).getByText('2')).toBeInTheDocument()
    for (const columna of ['Grupo', 'Jug.', 'PJ', 'Último']) expect(screen.getByText(columna)).toBeInTheDocument()
    // Y puedo buscar por nombre (sin acentos)
    await user.type(screen.getByRole('textbox', { name: 'Buscar por nombre' }), 'futbol')
    await waitFor(() => expect(screen.queryByRole('button', { name: /Los del jueves/ }) ?? screen.queryByRole('link', { name: /Los del jueves/ })).toBeNull(), {
      timeout: 2000,
    })
    expect(fila('Fútbol de los martes')).toBeVisible()
    expect(pedidos.some((p) => p.ruta === '/api/grupos-lista' && new URLSearchParams(p.busqueda).get('q') === 'futbol')).toBe(true)
  })

  it('(4) entrar a un grupo público: entro al grupo y queda en "Mis grupos"', async () => {
    const user = userEvent.setup()
    const router = abrir('/grupos')
    // Cuando toco un grupo público
    await user.click(await esperarFila('Los del jueves'))
    // Entonces entro al grupo sin que me pida código
    await esperarHub('Los del jueves')
    expect(router.state.location.pathname).toBe(`/g/${jueves.grupo.id}`)
    expect(screen.queryByRole('dialog', { name: 'Código del grupo' })).not.toBeInTheDocument()
    // Y queda en "Mis grupos"
    expect(listarMisGrupos().map((g) => g.id)).toContain(jueves.grupo.id)
  })

  it('(5) entrar a un grupo privado con el código', async () => {
    const user = userEvent.setup()
    const { codigo } = await infoEnLaNube(martes.grupo.id)
    // Dado que el grupo "Fútbol de los martes" es privado
    const router = abrir('/grupos')
    // Cuando lo toco
    await user.click(await esperarFila('Fútbol de los martes'))
    // Entonces me pide el código del grupo
    const hoja = await screen.findByRole('dialog', { name: 'Código del grupo' })
    expect(within(hoja).getByText('Pedíselo a alguien del grupo. Lo ve en Ajustes del grupo.')).toBeVisible()
    const campo = within(hoja).getByRole('textbox')
    await waitFor(() => expect(campo).toHaveFocus())
    const entrar = within(hoja).getByRole('button', { name: 'Entrar' })
    expect(entrar).toBeDisabled()
    // Y si pongo el código correcto (en minúsculas y con espacio, caso borde 11)
    await user.type(campo, `${codigo.slice(0, 3).toLowerCase()} ${codigo.slice(3).toLowerCase()}`)
    expect(campo).toHaveValue(codigo)
    expect(entrar).toBeEnabled()
    await user.click(entrar)
    // Entro y queda en "Mis grupos"
    await esperarHub('Fútbol de los martes')
    expect(router.state.location.pathname).toBe(`/g/${martes.grupo.id}`)
    expect(listarMisGrupos().map((g) => g.id)).toContain(martes.grupo.id)
  })

  it('(6) código incorrecto: veo "Código incorrecto" y no entro', async () => {
    const user = userEvent.setup()
    const { codigo } = await infoEnLaNube(martes.grupo.id)
    const router = abrir('/grupos')
    await user.click(await esperarFila('Fútbol de los martes'))
    const hoja = await screen.findByRole('dialog', { name: 'Código del grupo' })
    const campo = within(hoja).getByRole('textbox')
    // Cuando pongo un código incorrecto
    await user.type(campo, codigo === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ')
    await user.click(within(hoja).getByRole('button', { name: 'Entrar' }))
    // Entonces veo "Código incorrecto" y no entro
    expect(await within(hoja).findByText('Código incorrecto')).toBeVisible()
    expect(campo).toHaveValue('')
    expect(campo).toHaveFocus()
    expect(router.state.location.pathname).toBe('/grupos')
    expect(listarMisGrupos()).toEqual([])
  })

  it('(6) después de varios intentos fallidos tengo que esperar: "Demasiados intentos. Probá de nuevo en 15 min"', async () => {
    const user = userEvent.setup()
    const { idPublico } = await infoEnLaNube(martes.grupo.id)
    conectar({
      'GET /api/sesion': sinSesion,
      [`POST /api/grupos-lista/${idPublico}/entrar`]: () =>
        Response.json({ error: 'demasiados_intentos', reintentarEn: Date.now() + 14.5 * MIN }, { status: 429 }),
    })
    abrir('/grupos')
    await user.click(await esperarFila('Fútbol de los martes'))
    const hoja = await screen.findByRole('dialog', { name: 'Código del grupo' })
    const campo = within(hoja).getByRole('textbox')
    await user.type(campo, 'ABCDEF')
    await user.click(within(hoja).getByRole('button', { name: 'Entrar' }))
    expect(await within(hoja).findByText('Demasiados intentos. Probá de nuevo en 15 min')).toBeVisible()
    expect(campo).toBeDisabled()
    expect(within(hoja).getByRole('button', { name: 'Entrar' })).toBeDisabled()
  })

  it('sin señal al entrar con el código: "Necesita conexión"', async () => {
    const user = userEvent.setup()
    const { idPublico } = await infoEnLaNube(martes.grupo.id)
    conectar({ 'GET /api/sesion': sinSesion, [`POST /api/grupos-lista/${idPublico}/entrar`]: cortado })
    abrir('/grupos')
    await user.click(await esperarFila('Fútbol de los martes'))
    const hoja = await screen.findByRole('dialog', { name: 'Código del grupo' })
    await user.type(within(hoja).getByRole('textbox'), 'ABCDEF')
    await user.click(within(hoja).getByRole('button', { name: 'Entrar' }))
    expect(await within(hoja).findByText('Necesita conexión')).toBeVisible()
  })

  it('"Cancelar" cierra la hoja del código', async () => {
    const user = userEvent.setup()
    abrir('/grupos')
    await user.click(await esperarFila('Fútbol de los martes'))
    const hoja = await screen.findByRole('dialog', { name: 'Código del grupo' })
    await user.click(within(hoja).getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Código del grupo' })).not.toBeInTheDocument())
  })

  it('un privado que ya está en "Mis grupos" dice "Tuyo" y entra directo, sin código (caso borde 14)', async () => {
    const user = userEvent.setup()
    // Dado que ya abrí el link de "Fútbol de los martes" en este celular
    abrir(`/g/${martes.grupo.id}`)
    await esperarHub('Fútbol de los martes')
    cleanup()
    // Cuando lo toco en "Buscar grupos"
    const router = abrir('/grupos')
    await esperarFila('Fútbol de los martes')
    await waitFor(() => expect(within(fila('Fútbol de los martes')).getByText('Tuyo')).toBeVisible())
    await user.click(fila('Fútbol de los martes'))
    // Entonces entro directo al hub
    await esperarHub('Fútbol de los martes')
    expect(router.state.location.pathname).toBe(`/g/${martes.grupo.id}`)
    expect(screen.queryByRole('dialog', { name: 'Código del grupo' })).not.toBeInTheDocument()
  })

  it('sin grupos: "Todavía no hay grupos."; búsqueda sin resultados: "No hay grupos con ese nombre."', async () => {
    const user = userEvent.setup()
    conectar({
      'GET /api/sesion': sinSesion,
      'GET /api/grupos-lista': () => Response.json([]),
    })
    abrir('/grupos')
    expect(await screen.findByText('Todavía no hay grupos.')).toBeVisible()
    await user.type(screen.getByRole('textbox', { name: 'Buscar por nombre' }), 'basquet')
    expect(await screen.findByText('No hay grupos con ese nombre.', {}, { timeout: 2000 })).toBeVisible()
  })

  it('sin señal: "Necesitás conexión para buscar grupos." y "Reintentar" (caso borde 17)', async () => {
    const user = userEvent.setup()
    conectar({ 'GET /api/sesion': sinSesion, 'GET /api/grupos-lista': cortado })
    abrir('/grupos')
    expect(await screen.findByText('Necesitás conexión para buscar grupos.')).toBeVisible()
    // Cuando vuelve la señal y toco "Reintentar"
    conectar({ 'GET /api/sesion': sinSesion })
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))
    // Entonces veo la lista
    expect(await esperarFila('Fútbol de los martes')).toBeVisible()
  })

  it('"‹ Volver" lleva al Inicio', async () => {
    const user = userEvent.setup()
    const router = abrir('/grupos')
    await user.click(await waitFor(() => accion('‹ Volver')))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})

// =====================================================================================
describe('Ajustes del grupo: código (US-13)', () => {
  /** "Los de la oficina" creado en este celular y subido a la nube. */
  async function grupoPropio() {
    const grupo = await crearGrupo('Los de la oficina')
    await agregarJugador(grupo.id, 'Juan')
    await sincronizar(grupo.id, { fetch: nube.fetch })
    return grupo
  }

  it('(7) ver y compartir el código', async () => {
    const user = userEvent.setup()
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    // Dado que estoy en un grupo
    const grupo = await grupoPropio()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    // Cuando abro "Ajustes del grupo"
    expect(screen.getByRole('heading', { name: 'Ajustes del grupo' })).toBeVisible()
    // Entonces veo el código del grupo
    const { codigo } = await infoEnLaNube(grupo.id)
    expect(await screen.findByText(codigo)).toBeVisible()
    // Y lo puedo compartir
    await user.click(screen.getByRole('button', { name: 'Compartir código' }))
    expect(share).toHaveBeenCalledWith(expect.objectContaining({ text: `Código de Los de la oficina en GolAPPzo: ${codigo}` }))
    // Y lo puedo cambiar
    expect(screen.getByRole('button', { name: 'Cambiar código' })).toBeEnabled()
  })

  it('sin Web Share copia el texto del código y muestra "Código copiado"', async () => {
    const user = userEvent.setup()
    const grupo = await grupoPropio()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    const { codigo } = await infoEnLaNube(grupo.id)
    await screen.findByText(codigo)
    await user.click(screen.getByRole('button', { name: 'Compartir código' }))
    expect(await screen.findByText('Código copiado')).toBeVisible()
    expect(await navigator.clipboard.readText()).toBe(`Código de Los de la oficina en GolAPPzo: ${codigo}`)
  })

  it('"Cambiar código" pide uno nuevo sin confirmar y lo muestra; el viejo deja de verse', async () => {
    const user = userEvent.setup()
    const grupo = await grupoPropio()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    const viejo = (await infoEnLaNube(grupo.id)).codigo
    await screen.findByText(viejo)
    await user.click(screen.getByRole('button', { name: 'Cambiar código' }))
    await waitFor(() => expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'POST', ruta: `/api/grupos/${grupo.id}/codigo` })))
    const nuevo = (await infoEnLaNube(grupo.id)).codigo
    expect(nuevo).not.toBe(viejo)
    expect(await screen.findByText(nuevo)).toBeVisible()
    expect(screen.queryByText(viejo)).not.toBeInTheDocument()
  })

  it('si falla el cambio: "No se pudo cambiar. Probá de nuevo."', async () => {
    const user = userEvent.setup()
    const grupo = await grupoPropio()
    conectar({ 'GET /api/sesion': sinSesion, [`POST /api/grupos/${grupo.id}/codigo`]: conEstado(500) })
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    await screen.findByText((await infoEnLaNube(grupo.id)).codigo)
    await user.click(screen.getByRole('button', { name: 'Cambiar código' }))
    expect(await screen.findByText('No se pudo cambiar. Probá de nuevo.')).toBeVisible()
  })

  it('sin señal se ve el último código conocido y "Cambiar código" está deshabilitado', async () => {
    const grupo = await grupoPropio()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    const { codigo } = await infoEnLaNube(grupo.id)
    await screen.findByText(codigo)
    cleanup()
    sinSenal()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    expect(await screen.findByText(codigo)).toBeVisible()
    expect(screen.getByRole('button', { name: 'Cambiar código' })).toBeDisabled()
    expect(screen.getAllByText('Necesita conexión').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Compartir código' })).toBeEnabled()
  })

  it('el interruptor "Grupo público" explica privado y público con los textos nuevos', async () => {
    const user = userEvent.setup()
    const grupo = await grupoPropio()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    expect(await screen.findByText(TEXTO_PRIVADO_US13)).toBeVisible()
    const control = screen.queryByRole('switch', { name: 'Grupo público' }) ?? screen.getByRole('checkbox', { name: 'Grupo público' })
    await user.click(control)
    expect(await screen.findByText(TEXTO_PUBLICO_US13)).toBeVisible()
  })

  it('el pie del hub lleva a `/crear` ("Crear otro grupo") y a `/` ("Cambiar de grupo")', async () => {
    const grupo = await grupoPropio()
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    expect(screen.getByRole('link', { name: 'Crear otro grupo' })).toHaveAttribute('href', '/crear')
    cleanup()
    registrarGrupo({ id: martes.grupo.id, nombre: 'Fútbol de los martes' })
    abrir(`/g/${grupo.id}`)
    await esperarHub('Los de la oficina')
    expect(await screen.findByRole('link', { name: 'Cambiar de grupo' })).toHaveAttribute('href', '/')
  })
})

// =====================================================================================
describe('Rutas viejas (US-13, caso borde 18)', () => {
  it('`/explorar` redirige a `/grupos`', async () => {
    const router = abrir('/explorar')
    await waitFor(() => expect(router.state.location.pathname).toBe('/grupos'))
    expect(await screen.findByRole('heading', { name: 'Buscar grupos' })).toBeVisible()
  })

  it('`/publico/:idPublico` redirige a `/grupos`', async () => {
    const router = abrir('/publico/PublicoPublicoPublico1')
    await waitFor(() => expect(router.state.location.pathname).toBe('/grupos'))
  })

  it('`/?nuevo` redirige a `/` y muestra el Inicio', async () => {
    const grupo = await crearGrupo('Fútbol de los martes')
    registrarGrupo(grupo)
    const router = abrir('/?nuevo')
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    await waitFor(() => expect(router.state.location.search).toBe(''))
    expect(router.state.location.pathname).toBe('/')
    expect(screen.queryByRole('textbox', { name: 'Nombre del grupo' })).not.toBeInTheDocument()
  })
})
