// US-14 (#25) Tu jugador es uno solo para todos los grupos. Corre contra `npm run dev` (Vite +
// Worker + D1 local). Google no se puede usar en e2e: las rutas de cuenta (/api/sesion, /api/yo,
// /api/grupos/:id/yo y .../yo/sumarme) se interceptan con page.route; el grupo y sus jugadores son
// reales (D1 local). Cada test usa un nombre de grupo único.
import { expect, test, type Page, type Route } from '@playwright/test'

const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/
const CLIENT_ID = '1234567890-prueba.apps.googleusercontent.com'
const VALENTINO = { id: '330248495921238986422', nombre: 'Valentino Rossi', foto: null, nombreJugador: 'Valentino' }

const unico = (base: string) => `${base} ${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`

function accion(page: Page, nombre: string | RegExp) {
  return page.getByRole('link', { name: nombre }).or(page.getByRole('button', { name: nombre })).first()
}

const json = (route: Route, datos: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(datos) })

/** Crea el grupo con jugadores desde la app y espera a que llegue a la nube. */
async function crearGrupo(page: Page, nombre: string, jugadores: string[]): Promise<{ grupoId: string; ids: Record<string, string> }> {
  await page.goto('/')
  await accion(page, 'Crear grupo').click()
  await page.getByRole('textbox', { name: 'Nombre del grupo' }).fill(nombre)
  await page.getByRole('button', { name: 'Crear grupo' }).click()
  await expect(page).toHaveURL(RUTA_JUGADORES)
  const grupoId = page.url().match(RUTA_JUGADORES)![1]
  const campo = page.getByRole('textbox', { name: 'Nombre o apodo' })
  for (const j of jugadores) {
    await campo.fill(j)
    await campo.press('Enter')
    await expect(campo).toHaveValue('')
  }
  let ids: Record<string, string> = {}
  await expect
    .poll(async () => {
      const res = await page.request.get(`/api/grupos/${grupoId}`)
      if (!res.ok()) return -1
      const datos = (await res.json()) as { jugadores: { id: string; nombre: string }[] }
      ids = Object.fromEntries(datos.jugadores.map((j) => [j.nombre, j.id]))
      return datos.jugadores.length
    }, { timeout: 15_000 })
    .toBe(jugadores.length)
  return { grupoId, ids }
}

async function conSesion(page: Page, grupos: () => unknown[] = () => []) {
  await page.route('**/api/sesion', (r) => json(r, { usuario: VALENTINO, googleClientId: CLIENT_ID }))
  await page.route('**/api/yo', (r) => json(r, { usuario: VALENTINO, grupos: grupos() }))
}

test('entro a un grupo donde ya estoy cargado', async ({ page }) => {
  // Dado que mi nombre de jugador es "Valentino"
  // Y el grupo "Futbol" tiene un jugador "Valentino" sin cuenta
  const nombre = unico('Futbol')
  const { grupoId, ids } = await crearGrupo(page, nombre, ['Juan', 'Valentino', 'Pedro'])
  await conSesion(page)
  await page.route(`**/api/grupos/${grupoId}/yo`, (r) => json(r, { estado: 'auto', jugadorId: ids['Valentino'] }))

  // Cuando entro al grupo
  await page.goto(`/g/${grupoId}`)

  // Entonces quedo como "Valentino" sin elegir nada y veo "Jugás como Valentino"
  await expect(page.getByText(/Jugás como Valentino/)).toBeVisible({ timeout: 10_000 })
  await expect(accion(page, 'No soy yo')).toBeVisible()
  expect(await page.evaluate((id) => localStorage.getItem(`golappzo:soy:${id}`), grupoId)).toBe(ids['Valentino'])
})

test('entro a un grupo donde no estoy', async ({ page }) => {
  // Dado que el grupo no tiene ningún jugador con mi nombre
  const nombre = unico('Futbol')
  const { grupoId } = await crearGrupo(page, nombre, ['Juan', 'Pedro'])
  await conSesion(page)
  const sumarme: string[] = []
  await page.route(`**/api/grupos/${grupoId}/yo`, (r) => json(r, { estado: 'nuevo' }))
  await page.route(`**/api/grupos/${grupoId}/yo/sumarme`, (r) => {
    sumarme.push(r.request().method())
    return json(r, { error: 'nombre_tomado' }, 409)
  })

  // Cuando entro al grupo
  await page.goto(`/g/${grupoId}`)

  // Entonces veo "Sumarme como Valentino" y no me agrega solo
  await expect(page.getByText('No estás en este grupo')).toBeVisible({ timeout: 10_000 })
  await expect(accion(page, 'Sumarme como Valentino')).toBeVisible()
  expect(sumarme).toEqual([])
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  expect(((await res.json()) as { jugadores: unknown[] }).jugadores).toHaveLength(2)

  // Y si el nombre está tomado, lo dice sin crear duplicado
  await accion(page, 'Sumarme como Valentino').click()
  await expect(page.getByText('Ya hay un Valentino en este grupo.')).toBeVisible()
  expect(sumarme).toEqual(['POST'])
})

test('no soy ese', async ({ page }) => {
  // Dado que la app me vinculó con un jugador que no soy yo
  const nombre = unico('Futbol')
  const { grupoId, ids } = await crearGrupo(page, nombre, ['Juan', 'Valentino', 'Pedro'])
  await conSesion(page, () => [
    { grupoId, nombre, publico: false, jugadorId: ids['Valentino'], jugadorNombre: 'Valentino', pj: 0, goles: 0, asistencias: 0, estrellas: { cantidad: 0, suma: 0 } },
  ])
  await page.route(`**/api/grupos/${grupoId}/yo`, (r) => json(r, { estado: 'vinculado', jugadorId: ids['Valentino'] }))

  // Cuando toco "No soy yo"
  await page.goto(`/g/${grupoId}`)
  await accion(page, 'No soy yo').click({ timeout: 10_000 })

  // Entonces puedo elegir otro jugador o sumarme como nuevo
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}/vincular$`))
  await expect(page.getByRole('heading', { name: '¿Cuál sos vos?' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Pedro/ })).toBeVisible()
  await expect(accion(page, 'Sumarme como Valentino')).toBeVisible()
})
