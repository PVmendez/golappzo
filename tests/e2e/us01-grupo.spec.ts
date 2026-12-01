// US-01 (#1) Tener al grupo cargado una sola vez. Corre contra `npm run dev`
// (Vite + Worker + D1 local). Antes: `npm run db:migrate:local`.
// Desde US-13 (#21) se crea desde Inicio → "Crear grupo" (`/crear`) y `/` ya no redirige al hub.
import { devices, expect, test, type Page } from '@playwright/test'

const DOCE = ['Pablo', 'Juan', 'Tincho', 'Nico', 'Lucho', 'Fede', 'Santi', 'Gonza', 'Mati', 'Rodri', 'Facu', 'Ezequiel']
const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/

/** Desde cualquier pantalla con "Crear grupo" (Inicio) o ya en `/crear`. */
async function crearGrupo(page: Page, nombre: string): Promise<string> {
  if (!page.url().endsWith('/crear')) {
    await page.getByRole('link', { name: 'Crear grupo' }).or(page.getByRole('button', { name: 'Crear grupo' })).click()
    await expect(page).toHaveURL(/\/crear$/)
  }
  await page.getByRole('textbox', { name: 'Nombre del grupo' }).fill(nombre)
  await page.getByRole('button', { name: 'Crear grupo' }).click()
  await expect(page).toHaveURL(RUTA_JUGADORES)
  return page.url().match(RUTA_JUGADORES)![1]
}

async function agregar(page: Page, nombres: string[]) {
  const campo = page.getByRole('textbox', { name: 'Nombre o apodo' })
  for (const nombre of nombres) {
    await campo.fill(nombre)
    await campo.press('Enter')
    await expect(campo).toHaveValue('')
  }
}

async function jugadoresEnLaNube(page: Page, grupoId: string): Promise<number> {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  if (!res.ok()) return -1
  return ((await res.json()) as { jugadores: unknown[] }).jugadores.length
}

test('el organizador carga su grupo por primera vez', async ({ page, browser, baseURL }) => {
  // Dado que abro la app por primera vez y no tengo cuenta creada
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Mis grupos' })).toBeVisible()

  // Cuando creo el grupo "Fútbol de los martes" y agrego 12 nombres
  const grupoId = await crearGrupo(page, 'Fútbol de los martes')
  await agregar(page, DOCE)
  await expect(page.getByText('12 jugadores')).toBeVisible()

  // Entonces el grupo queda guardado en la nube con los 12 jugadores
  await expect.poll(() => jugadoresEnLaNube(page, grupoId)).toBe(12)

  // Y cualquiera que abra el link del grupo desde otro celular los ve sin volver a cargarlos
  const otroCelular = await browser.newContext({ ...devices['Pixel 7'], baseURL })
  const otraPagina = await otroCelular.newPage()
  await otraPagina.goto(`/g/${grupoId}`)
  await expect(otraPagina.getByRole('heading', { name: 'Fútbol de los martes' }).first()).toBeVisible()
  await otraPagina.getByRole('button', { name: 'Jugadores' }).or(otraPagina.getByRole('link', { name: 'Jugadores' })).click()
  await expect(otraPagina.getByText('12 jugadores')).toBeVisible()
  for (const nombre of DOCE) await expect(otraPagina.getByText(nombre, { exact: true })).toBeVisible()
  await otroCelular.close()
})

test('crear el grupo sin señal', async ({ page, context }) => {
  // Dado que no tengo internet (la app ya está cargada)
  await page.goto('/crear')
  await expect(page.getByRole('textbox', { name: 'Nombre del grupo' })).toBeVisible()
  await context.setOffline(true)

  // Cuando creo el grupo y agrego 3 jugadores
  const grupoId = await crearGrupo(page, 'Sin señal en la cancha')
  await agregar(page, ['Juan', 'Pedro', 'Tincho'])

  // Entonces los veo en la lista
  await expect(page.getByText('3 jugadores')).toBeVisible()
  for (const nombre of ['Juan', 'Pedro', 'Tincho']) await expect(page.getByText(nombre, { exact: true })).toBeVisible()
  await expect(page.getByText(/Sin señal · \d+ sin subir/)).toBeVisible()

  // Y se suben a la nube cuando vuelve la señal
  await context.setOffline(false)
  await expect.poll(() => jugadoresEnLaNube(page, grupoId), { timeout: 15_000 }).toBe(3)
  await expect(page.getByText(/sin subir/)).toHaveCount(0)
})

test('nombre repetido', async ({ page }) => {
  // Dado que el grupo tiene a "Juan"
  await page.goto('/')
  await crearGrupo(page, 'Repetidos')
  await agregar(page, ['Juan'])

  // Cuando intento agregar " juan "
  const campo = page.getByRole('textbox', { name: 'Nombre o apodo' })
  await campo.fill(' juan ')
  await page.getByRole('button', { name: 'Agregar' }).click()

  // Entonces no se agrega y veo el aviso
  await expect(page.getByText('Ya hay un jugador llamado Juan. Agregalo con otro apodo.')).toBeVisible()
  await expect(page.getByRole('listitem')).toHaveCount(1)
})

test('link de un grupo inexistente', async ({ page }) => {
  // Cuando abro "/g/noexiste" con señal
  await page.goto('/g/noexiste')

  // Entonces veo el aviso
  await expect(page.getByText('Este grupo no existe. Revisá el link.')).toBeVisible()
})

test('reabrir la app', async ({ page }) => {
  // Dado que ya creé un grupo en este celular
  await page.goto('/')
  const grupoId = await crearGrupo(page, 'Para reabrir')

  // Cuando abro la app en "/"
  await page.goto('/')

  // Entonces veo el Inicio con mi grupo en "Mis grupos" (US-13: ya no redirige al hub)
  await expect(page).toHaveURL(/\/$/)
  const fila = page.getByRole('link', { name: /Para reabrir/ }).or(page.getByRole('button', { name: /Para reabrir/ }))
  await expect(fila).toBeVisible()

  // Y tocándolo entro al hub
  await fila.click()
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}$`))
  await expect(page.getByRole('heading', { name: 'Para reabrir' }).first()).toBeVisible()
})
