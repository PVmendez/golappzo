// US-01 (#1): pantallas Crear grupo, hub `/g/:grupoId` y Jugadores `/g/:grupoId/jugadores`.
// Desde US-13 (#21) el formulario de crear grupo está en `/crear` y `/` es el Inicio con
// "Mis grupos", "Buscar grupos" y "Crear grupo" (no redirige al hub con un solo grupo).
// Se monta la app con `createMemoryRouter(rutas)`; el fetch global apunta a la "nube"
// (Worker real + D1 en memoria) o simula estar sin señal.
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Grupo, Jugador, LoteSync } from '../shared/tipos'
import { crearNube, fetchSinSenal, grupoEnLaNube, jugadoresEnLaNube, type Nube } from '../tests/unit/nube'
import { db } from './datos/db'
import { agregarJugador, crearGrupo } from './datos/grupos'
import { rutas } from './rutas'

const DOCE = ['Pablo', 'Juan', 'Tincho', 'Nico', 'Lucho', 'Fede', 'Santi', 'Gonza', 'Mati', 'Rodri', 'Facu', 'Ezequiel']
const ID_MARTES = 'MartesMartesMartes1234'
const ID_JUEVES = 'JuevesJuevesJueves1234'
const ID_DE_GRUPO = /^\/g\/([0-9A-Za-z]{22})\/jugadores$/

let nube: Nube

function abrir(ruta: string) {
  const router = createMemoryRouter(rutas, { initialEntries: [ruta] })
  render(<RouterProvider router={router} />)
  return router
}

/** "Cerrar la app": desmonta todo pero deja IndexedDB y localStorage como están. */
function cerrarApp() {
  cleanup()
}

/** Los ítems de navegación del hub pueden ser botones o links: lo que importa es el nombre. */
function accion(nombre: string | RegExp) {
  return screen.queryByRole('button', { name: nombre }) ?? screen.getByRole('link', { name: nombre })
}

async function esperarHub(nombreGrupo: string) {
  await waitFor(() => expect(screen.getAllByRole('heading', { name: nombreGrupo }).length).toBeGreaterThan(0))
  for (const a of ['Armar partido', 'Estadísticas', 'Jugadores', 'Compartir link']) expect(accion(a)).toBeVisible()
}

async function subirALaNube(grupo: Grupo, nombres: string[]) {
  const jugadores: Jugador[] = nombres.map((nombre, i) => ({
    id: crypto.randomUUID(),
    grupoId: grupo.id,
    nombre,
    invitado: false,
    creadoEn: grupo.creadoEn + i + 1,
  }))
  const lote: LoteSync = { grupo, jugadores, partidos: [], partidoJugadores: [], eventos: [] }
  const res = await nube.fetch(`/api/grupos/${grupo.id}/sync`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(lote),
  })
  expect(res.status).toBe(200)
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

describe('Inicio y Crear grupo (US-01, US-13)', () => {
  it('"Crear grupo" (`/crear`) muestra el formulario, con "Crear grupo" deshabilitado si el campo está vacío', async () => {
    // Dado que abro "Crear grupo"
    abrir('/crear')

    // Entonces veo el título y el formulario
    expect(await screen.findByRole('heading', { name: 'Crear grupo' })).toBeVisible()
    const campo = screen.getByRole('textbox', { name: 'Nombre del grupo' })
    expect(campo).toHaveAttribute('placeholder', 'Ej: Fútbol de los martes')
    const crear = screen.getByRole('button', { name: 'Crear grupo' })
    expect(crear).toBeDisabled()

    // Cuando escribo solo espacios sigue deshabilitado; con un nombre se habilita
    const user = userEvent.setup()
    await user.type(campo, '   ')
    expect(crear).toBeDisabled()
    await user.type(campo, 'Martes')
    expect(crear).toBeEnabled()
  })

  it('el organizador carga su grupo por primera vez: crea el grupo, agrega 12 nombres y queda en la nube', async () => {
    const user = userEvent.setup()
    // Dado que abro la app por primera vez y no tengo cuenta creada
    const router = abrir('/')

    // Cuando toco "Crear grupo" y creo el grupo "Fútbol de los martes"
    await user.click(await waitFor(() => accion('Crear grupo')))
    await user.type(await screen.findByRole('textbox', { name: 'Nombre del grupo' }), 'Fútbol de los martes')
    await user.click(screen.getByRole('button', { name: 'Crear grupo' }))

    // Entonces voy a la pantalla de Jugadores del grupo nuevo
    expect(await screen.findByRole('heading', { name: 'Jugadores' })).toBeVisible()
    const coincidencia = router.state.location.pathname.match(ID_DE_GRUPO)
    expect(coincidencia).not.toBeNull()
    const grupoId = coincidencia![1]

    // Cuando agrego 12 nombres uno tras otro con Enter
    const campo = screen.getByRole('textbox', { name: 'Nombre o apodo' })
    for (const nombre of DOCE) {
      await user.type(campo, `${nombre}{Enter}`)
      // el campo se vacía y conserva el foco para cargar el siguiente
      expect(campo).toHaveValue('')
      expect(campo).toHaveFocus()
    }

    // Entonces veo los 12 en orden alfabético y el contador
    expect(await screen.findByText('12 jugadores')).toBeVisible()
    const items = screen.getAllByRole('listitem').map((li) => li.textContent?.trim())
    expect(items).toEqual([...DOCE].sort((a, b) => a.localeCompare(b, 'es')))

    // Y el grupo queda guardado en la nube con los 12 jugadores
    await waitFor(() => expect(jugadoresEnLaNube(nube, grupoId)).toHaveLength(12))
    expect(grupoEnLaNube(nube, grupoId)?.nombre).toBe('Fútbol de los martes')

    // Y con "Listo" vuelvo al hub del grupo
    await user.click(accion('Listo'))
    await esperarHub('Fútbol de los martes')
    expect(router.state.location.pathname).toBe(`/g/${grupoId}`)
  })

  it('reabrir la app: si ya creé un grupo en este celular, "/" muestra el Inicio con el grupo en "Mis grupos" (US-13)', async () => {
    const user = userEvent.setup()
    // Dado que ya creé un grupo en este celular
    abrir('/crear')
    await user.type(await screen.findByRole('textbox', { name: 'Nombre del grupo' }), 'Fútbol de los martes')
    await user.click(screen.getByRole('button', { name: 'Crear grupo' }))
    await screen.findByRole('heading', { name: 'Jugadores' })
    cerrarApp()

    // Cuando abro la app en "/"
    const router = abrir('/')

    // Entonces veo el Inicio con mi grupo, y tocándolo entro al hub
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/')
    await user.click(await waitFor(() => accion(/Fútbol de los martes/)))
    await esperarHub('Fútbol de los martes')
    expect(router.state.location.pathname).toMatch(/^\/g\/[0-9A-Za-z]{22}$/)
  })

  it('reabrir la app sin señal también muestra mi grupo y entra al hub (todo sale de IndexedDB)', async () => {
    const user = userEvent.setup()
    // Dado que ya creé un grupo en este celular
    abrir('/crear')
    await user.type(await screen.findByRole('textbox', { name: 'Nombre del grupo' }), 'Fútbol de los martes')
    await user.click(screen.getByRole('button', { name: 'Crear grupo' }))
    await screen.findByRole('heading', { name: 'Jugadores' })
    cerrarApp()

    // Cuando abro la app en "/" sin señal
    vi.stubGlobal('fetch', fetchSinSenal)
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    abrir('/')

    // Entonces igual veo mi grupo y entro al hub, sin pantalla de error
    await user.click(await waitFor(() => accion(/Fútbol de los martes/)))
    await esperarHub('Fútbol de los martes')
    expect(screen.queryByText(/No pudimos cargar el grupo/)).not.toBeInTheDocument()
  })

  it('con varios grupos muestra "Mis grupos" por último uso (US-13)', async () => {
    const user = userEvent.setup()
    // Dado que abrí el link de dos grupos en este celular (primero martes, después jueves)
    await subirALaNube({ id: ID_MARTES, nombre: 'Fútbol de los martes', creadoEn: 1 }, ['Juan'])
    await subirALaNube({ id: ID_JUEVES, nombre: 'Jueves con los del laburo', creadoEn: 2 }, ['Pedro'])
    abrir(`/g/${ID_MARTES}`)
    await esperarHub('Fútbol de los martes')
    cerrarApp()
    abrir(`/g/${ID_JUEVES}`)
    await esperarHub('Jueves con los del laburo')
    cerrarApp()

    // Cuando abro la app en "/"
    const router = abrir('/')

    // Entonces veo "Mis grupos" con el último usado primero
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    const jueves = await waitFor(() => accion(/Jueves con los del laburo/))
    const martes = accion(/Fútbol de los martes/)
    expect(jueves.compareDocumentPosition(martes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // Y no hay formulario en el Inicio
    expect(screen.queryByRole('textbox', { name: 'Nombre del grupo' })).not.toBeInTheDocument()

    // Cuando toco uno, se abre su hub
    await user.click(martes)
    await esperarHub('Fútbol de los martes')
    expect(router.state.location.pathname).toBe(`/g/${ID_MARTES}`)
  })

  it('cualquier otra ruta redirige a "/"', async () => {
    const router = abrir('/cualquier/cosa')
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    expect(router.state.location.pathname).toBe('/')
  })
})

describe('Jugadores (US-01)', () => {
  it('nombre repetido: con "Juan" en el grupo, " juan " no se agrega y se ve el aviso', async () => {
    const user = userEvent.setup()
    // Dado que el grupo tiene a "Juan"
    const grupo = await crearGrupo('Fútbol de los martes')
    await agregarJugador(grupo.id, 'Juan')
    abrir(`/g/${grupo.id}/jugadores`)
    expect(await screen.findByText('Juan')).toBeVisible()

    // Cuando intento agregar " juan "
    await user.type(screen.getByRole('textbox', { name: 'Nombre o apodo' }), ' juan ')
    await user.click(screen.getByRole('button', { name: 'Agregar' }))

    // Entonces no se agrega y veo el aviso
    expect(await screen.findByText('Ya hay un jugador llamado Juan. Agregalo con otro apodo.')).toBeVisible()
    expect(screen.getAllByRole('listitem')).toHaveLength(1)
  })

  it('el aviso de nombre repetido desaparece al agregar uno válido', async () => {
    const user = userEvent.setup()
    // Dado que vi el aviso de nombre repetido
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    abrir(`/g/${grupo.id}/jugadores`)
    const campo = await screen.findByRole('textbox', { name: 'Nombre o apodo' })
    await user.type(campo, 'JUAN{Enter}')
    await screen.findByText('Ya hay un jugador llamado Juan. Agregalo con otro apodo.')

    // Cuando agrego otro apodo
    await user.clear(campo)
    await user.type(campo, 'Juancho{Enter}')

    // Entonces se agrega y el aviso se va
    expect(await screen.findByText('Juancho')).toBeVisible()
    expect(screen.queryByText(/Ya hay un jugador llamado/)).not.toBeInTheDocument()
  })

  it('"Agregar" no hace nada con el campo vacío', async () => {
    const user = userEvent.setup()
    const grupo = await crearGrupo('Martes')
    abrir(`/g/${grupo.id}/jugadores`)
    const agregar = await screen.findByRole('button', { name: 'Agregar' })
    await user.click(agregar)
    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })

  it('muestra los invitados aparte, en la sección "Invitados"', async () => {
    // Dado un grupo con habituales y un invitado
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    await agregarJugador(grupo.id, 'Pedro')
    await agregarJugador(grupo.id, 'Tincho', { invitado: true })

    // Cuando abro Jugadores
    abrir(`/g/${grupo.id}/jugadores`)

    // Entonces el invitado aparece bajo "Invitados" y los habituales arriba
    const invitados = await screen.findByRole('heading', { name: 'Invitados' })
    const tincho = screen.getByText('Tincho')
    const juan = screen.getByText('Juan')
    expect(invitados.compareDocumentPosition(tincho) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(juan.compareDocumentPosition(invitados) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('tiene "‹ Volver" al hub y el nombre del grupo arriba', async () => {
    const user = userEvent.setup()
    const grupo = await crearGrupo('Fútbol de los martes')
    const router = abrir(`/g/${grupo.id}/jugadores`)
    expect(await screen.findByText('Fútbol de los martes')).toBeVisible()
    await user.click(accion('‹ Volver'))
    await esperarHub('Fútbol de los martes')
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}`)
  })

  it('crear el grupo sin señal: veo los 3 jugadores y se suben a la nube cuando vuelve la señal', async () => {
    const user = userEvent.setup()
    // Dado que no tengo internet
    vi.stubGlobal('fetch', fetchSinSenal)
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)

    // Cuando creo el grupo y agrego 3 jugadores
    const router = abrir('/crear')
    await user.type(await screen.findByRole('textbox', { name: 'Nombre del grupo' }), 'Fútbol de los martes')
    await user.click(screen.getByRole('button', { name: 'Crear grupo' }))
    const campo = await screen.findByRole('textbox', { name: 'Nombre o apodo' })
    for (const nombre of ['Juan', 'Pedro', 'Tincho']) await user.type(campo, `${nombre}{Enter}`)
    const grupoId = router.state.location.pathname.match(ID_DE_GRUPO)![1]

    // Entonces los veo en la lista y el aviso de que hay datos sin subir
    expect(await screen.findByText('3 jugadores')).toBeVisible()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent?.trim())).toEqual(['Juan', 'Pedro', 'Tincho'])
    expect(await screen.findByText(/^Sin señal · \d+ sin subir$/)).toBeVisible()
    expect(grupoEnLaNube(nube, grupoId)).toBeUndefined()

    // Cuando vuelve la señal
    vi.stubGlobal('fetch', nube.fetch)
    onLine.mockReturnValue(true)
    window.dispatchEvent(new Event('online'))

    // Entonces se suben a la nube y el aviso desaparece
    await waitFor(() => expect(jugadoresEnLaNube(nube, grupoId)).toHaveLength(3))
    expect(grupoEnLaNube(nube, grupoId)?.nombre).toBe('Fútbol de los martes')
    await waitFor(() => expect(screen.queryByText(/sin subir/)).not.toBeInTheDocument())
  })
})

describe('Abrir el link del grupo (US-01, 0.3)', () => {
  it('el organizador carga su grupo por primera vez: otro celular abre el link y ve los 12 sin volver a cargarlos', async () => {
    const user = userEvent.setup()
    // Dado un grupo con 12 jugadores guardado en la nube y un celular que nunca lo abrió
    await subirALaNube({ id: ID_MARTES, nombre: 'Fútbol de los martes', creadoEn: 1 }, DOCE)

    // Cuando abro el link del grupo
    abrir(`/g/${ID_MARTES}`)

    // Entonces veo el hub del grupo
    await esperarHub('Fútbol de los martes')

    // Y en "Jugadores" están los 12
    await user.click(accion('Jugadores'))
    expect(await screen.findByText('12 jugadores')).toBeVisible()
    for (const nombre of DOCE) expect(screen.getByText(nombre)).toBeVisible()
  })

  it('abrir directo el link de Jugadores de otro celular también trae los 12', async () => {
    await subirALaNube({ id: ID_MARTES, nombre: 'Fútbol de los martes', creadoEn: 1 }, DOCE)
    abrir(`/g/${ID_MARTES}/jugadores`)
    expect(await screen.findByText('12 jugadores')).toBeVisible()
  })

  it('link de un grupo inexistente: con señal veo "Este grupo no existe. Revisá el link."', async () => {
    const user = userEvent.setup()
    // Cuando abro "/g/noexiste" con señal
    const router = abrir('/g/noexiste')

    // Entonces veo el aviso y el botón para ir al inicio
    expect(await screen.findByText('Este grupo no existe. Revisá el link.')).toBeVisible()
    await user.click(accion('Ir al inicio'))

    // Y el inicio muestra "Mis grupos" vacío (el grupo inexistente no quedó guardado como "mi grupo")
    expect(
      await screen.findByText('Todavía no tenés grupos en este celular. Buscá el tuyo o creá uno.'),
    ).toBeVisible()
    expect(router.state.location.pathname).toBe('/')
  })

  it('sin señal y con un grupo que no está en el celular: aviso y "Reintentar"', async () => {
    const user = userEvent.setup()
    // Dado un grupo en la nube que este celular nunca abrió, y sin señal
    await subirALaNube({ id: ID_MARTES, nombre: 'Fútbol de los martes', creadoEn: 1 }, ['Juan'])
    vi.stubGlobal('fetch', fetchSinSenal)

    // Cuando abro el link
    abrir(`/g/${ID_MARTES}`)

    // Entonces veo el aviso de señal
    expect(
      await screen.findByText('No pudimos cargar el grupo. Revisá la señal y probá de nuevo.'),
    ).toBeVisible()

    // Cuando vuelve la señal y toco "Reintentar"
    vi.stubGlobal('fetch', nube.fetch)
    await user.click(screen.getByRole('button', { name: 'Reintentar' }))

    // Entonces veo el hub
    await esperarHub('Fútbol de los martes')
  })
})

describe('Compartir link (US-01)', () => {
  it('usa el menú de compartir del celular con el texto y la URL del grupo', async () => {
    const user = userEvent.setup()
    // Dado un celular con Web Share y el hub de mi grupo abierto
    const share = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', { value: share, configurable: true })
    try {
      const grupo = await crearGrupo('Fútbol de los martes')
      abrir(`/g/${grupo.id}`)
      await esperarHub('Fútbol de los martes')

      // Cuando toco "Compartir link"
      await user.click(accion('Compartir link'))

      // Entonces se abre el menú de compartir con el link del grupo
      expect(share).toHaveBeenCalledWith(
        expect.objectContaining({
          text: 'Sumate al grupo Fútbol de los martes en GolAPPzo',
          url: `${window.location.origin}/g/${grupo.id}`,
        }),
      )
    } finally {
      delete (navigator as { share?: unknown }).share
    }
  })

  it('sin Web Share copia el link y muestra "Link copiado"', async () => {
    // Dado un celular sin Web Share (userEvent instala un portapapeles falso)
    const user = userEvent.setup()
    expect((navigator as { share?: unknown }).share).toBeUndefined()
    const grupo = await crearGrupo('Fútbol de los martes')
    abrir(`/g/${grupo.id}`)
    await esperarHub('Fútbol de los martes')

    // Cuando toco "Compartir link"
    await user.click(accion('Compartir link'))

    // Entonces el link queda en el portapapeles y veo "Link copiado"
    expect(await screen.findByText('Link copiado')).toBeVisible()
    expect(await navigator.clipboard.readText()).toBe(`${window.location.origin}/g/${grupo.id}`)
  })
})

describe('Hub (US-01)', () => {
  it('no tiene "‹ Volver" y muestra el nombre del grupo como título', async () => {
    const grupo = await crearGrupo('Fútbol de los martes')
    abrir(`/g/${grupo.id}`)
    await esperarHub('Fútbol de los martes')
    expect(screen.queryByRole('link', { name: '‹ Volver' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '‹ Volver' })).not.toBeInTheDocument()
  })

  it('"Jugadores" lleva a la lista del grupo', async () => {
    const user = userEvent.setup()
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    const router = abrir(`/g/${grupo.id}`)
    await esperarHub('Martes')
    await user.click(accion('Jugadores'))
    expect(await screen.findByRole('heading', { name: 'Jugadores' })).toBeVisible()
    expect(within(screen.getByRole('list')).getByText('Juan')).toBeVisible()
    expect(router.state.location.pathname).toBe(`/g/${grupo.id}/jugadores`)
  })
})

describe('Crear un segundo grupo (US-01)', () => {
  it('desde el hub con un solo grupo: "Crear otro grupo" lleva a `/crear`, y después "/" lista los dos (US-13)', async () => {
    const user = userEvent.setup()
    // Dado que tengo un solo grupo en este celular y estoy en su hub
    abrir('/crear')
    await user.type(await screen.findByRole('textbox', { name: 'Nombre del grupo' }), 'Fútbol de los martes')
    await user.click(screen.getByRole('button', { name: 'Crear grupo' }))
    await user.click(await screen.findByRole('link', { name: 'Listo' }))
    await esperarHub('Fútbol de los martes')
    expect(screen.queryByRole('link', { name: 'Cambiar de grupo' })).not.toBeInTheDocument()

    // Cuando toco "Crear otro grupo"
    await user.click(screen.getByRole('link', { name: 'Crear otro grupo' }))

    // Entonces veo el formulario "Crear grupo"
    expect(await screen.findByRole('heading', { name: 'Crear grupo' })).toBeVisible()

    // Y al crear "Fútbol de los jueves" voy a sus Jugadores
    await user.type(screen.getByRole('textbox', { name: 'Nombre del grupo' }), 'Fútbol de los jueves')
    await user.click(screen.getByRole('button', { name: 'Crear grupo' }))
    expect(await screen.findByRole('heading', { name: 'Jugadores' })).toBeVisible()
    expect(screen.getByText('Fútbol de los jueves')).toBeVisible()
    cerrarApp()

    // Y al abrir la app en "/" veo los dos en "Mis grupos", el último usado primero
    abrir('/')
    expect(await screen.findByRole('heading', { name: 'Mis grupos' })).toBeVisible()
    const jueves = await waitFor(() => accion(/Fútbol de los jueves/))
    const martes = accion(/Fútbol de los martes/)
    expect(jueves.compareDocumentPosition(martes) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('con varios grupos el hub ofrece "Cambiar de grupo"', async () => {
    await subirALaNube({ id: ID_MARTES, nombre: 'Fútbol de los martes', creadoEn: 1 }, ['Juan'])
    await subirALaNube({ id: ID_JUEVES, nombre: 'Jueves con los del laburo', creadoEn: 2 }, ['Pedro'])
    abrir(`/g/${ID_MARTES}`)
    await esperarHub('Fútbol de los martes')
    cerrarApp()
    abrir(`/g/${ID_JUEVES}`)
    await esperarHub('Jueves con los del laburo')
    expect(await screen.findByRole('link', { name: 'Cambiar de grupo' })).toHaveAttribute('href', '/')
    expect(screen.queryByRole('link', { name: 'Crear otro grupo' })).not.toBeInTheDocument()
  })
})
