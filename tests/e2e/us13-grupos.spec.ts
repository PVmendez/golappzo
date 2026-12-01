// US-13 (#21) Pantalla de inicio, lista de todos los grupos y código para los privados.
// Corre contra `npm run dev` (Vite + Worker + D1 local). Antes: `npm run db:migrate:local`.
// D1 local persiste entre corridas: cada test usa un nombre de grupo único.
import { devices, expect, test, type Browser, type Page } from '@playwright/test'

const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const unico = (base: string) => `${base} ${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`

function accion(page: Page, nombre: string | RegExp) {
  return page.getByRole('link', { name: nombre }).or(page.getByRole('button', { name: nombre })).first()
}

function fila(page: Page, nombre: string) {
  return accion(page, new RegExp(escapar(nombre)))
}

/** Inicio → "Crear grupo" → crea el grupo con jugadores y espera a que llegue a la nube. */
async function crearGrupoDesdeElInicio(page: Page, nombre: string, jugadores: string[]): Promise<string> {
  await page.goto('/')
  await accion(page, 'Crear grupo').click()
  await expect(page).toHaveURL(/\/crear$/)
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
  await expect
    .poll(async () => {
      const res = await page.request.get(`/api/grupos/${grupoId}`)
      return res.ok() ? ((await res.json()) as { jugadores: unknown[] }).jugadores.length : -1
    }, { timeout: 15_000 })
    .toBe(jugadores.length)
  return grupoId
}

async function codigoEnLaNube(page: Page, grupoId: string): Promise<string> {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  return ((await res.json()) as { codigo: string }).codigo
}

async function otroCelular(browser: Browser, baseURL: string | undefined) {
  const contexto = await browser.newContext({ ...devices['Pixel 7'], baseURL })
  return { contexto, pagina: await contexto.newPage() }
}

/** Inicio → "Buscar grupos" → busca `nombre` y espera su fila. */
async function buscar(page: Page, nombre: string) {
  await page.goto('/')
  await accion(page, 'Buscar grupos').click()
  await expect(page).toHaveURL(/\/grupos$/)
  await page.getByRole('textbox', { name: 'Buscar por nombre' }).fill(nombre)
  await expect(fila(page, nombre)).toBeVisible({ timeout: 10_000 })
}

test('(1) la app abre en la pantalla de inicio', async ({ page }) => {
  // Dado que abro la app sin partido en curso
  await page.goto('/')
  // Entonces veo el logo, "Mis grupos", "Buscar grupos" y "Crear grupo"
  await expect(page.getByRole('img', { name: 'GolAPPzo' }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Mis grupos' })).toBeVisible()
  await expect(accion(page, 'Buscar grupos')).toBeVisible()
  await expect(accion(page, 'Crear grupo')).toBeVisible()
  // Y no me lleva a un formulario
  await expect(page.getByRole('textbox', { name: 'Nombre del grupo' })).toHaveCount(0)
})

test('(5) entrar a un grupo privado con el código, y (6) código incorrecto', async ({ page, browser, baseURL }) => {
  // Dado que el grupo "Los del jueves" es privado (lo creó otro celular)
  const nombre = unico('Los del jueves')
  const grupoId = await crearGrupoDesdeElInicio(page, nombre, ['Juan', 'Pedro'])
  const codigo = await codigoEnLaNube(page, grupoId)
  expect(codigo).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/)

  const { contexto, pagina } = await otroCelular(browser, baseURL)
  // Cuando lo busco y lo toco
  await buscar(pagina, nombre)
  await expect(fila(pagina, nombre).getByLabel('Privado')).toBeVisible()
  await fila(pagina, nombre).click()

  // Entonces me pide el código del grupo
  const hoja = pagina.getByRole('dialog', { name: 'Código del grupo' })
  await expect(hoja).toBeVisible()
  const campo = hoja.getByRole('textbox')
  await expect(campo).toBeFocused()

  // Y con un código incorrecto veo "Código incorrecto" y no entro
  await campo.fill(codigo === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ')
  await hoja.getByRole('button', { name: 'Entrar' }).click()
  await expect(hoja.getByText('Código incorrecto')).toBeVisible()
  await expect(pagina).toHaveURL(/\/grupos$/)

  // Y si pongo el código correcto (en minúsculas y con espacio) entro
  await campo.pressSequentially(`${codigo.slice(0, 3).toLowerCase()} ${codigo.slice(3).toLowerCase()}`)
  await expect(campo).toHaveValue(codigo)
  await hoja.getByRole('button', { name: 'Entrar' }).click()
  await expect(pagina).toHaveURL(new RegExp(`/g/${grupoId}$`))
  await expect(pagina.getByRole('heading', { name: nombre }).first()).toBeVisible()

  // Y queda en "Mis grupos"
  await pagina.goto('/')
  await expect(fila(pagina, nombre)).toBeVisible()
  await contexto.close()
})

test('(4) entrar a un grupo público', async ({ page, browser, baseURL }) => {
  // Dado un grupo que su organizador hizo público desde "Ajustes del grupo"
  const nombre = unico('Fútbol de los martes')
  const grupoId = await crearGrupoDesdeElInicio(page, nombre, ['Juan'])
  await page.goto(`/g/${grupoId}`)
  const interruptor = page.getByRole('switch', { name: 'Grupo público' }).or(page.getByRole('checkbox', { name: 'Grupo público' }))
  await interruptor.click()
  await expect(interruptor).toBeChecked()

  // Cuando otro celular lo busca y lo toca
  const { contexto, pagina } = await otroCelular(browser, baseURL)
  await buscar(pagina, nombre)
  await expect(fila(pagina, nombre).getByLabel('Privado')).toHaveCount(0)
  await fila(pagina, nombre).click()

  // Entonces entra directo al grupo y queda en "Mis grupos"
  await expect(pagina).toHaveURL(new RegExp(`/g/${grupoId}$`))
  await pagina.goto('/')
  await expect(fila(pagina, nombre)).toBeVisible()
  await contexto.close()
})

test('(7) ver y compartir el código, y cambiarlo (caso borde 13)', async ({ page }) => {
  // Dado que estoy en un grupo
  const nombre = unico('Código')
  const grupoId = await crearGrupoDesdeElInicio(page, nombre, ['Juan'])
  await page.goto(`/g/${grupoId}`)
  // Cuando abro "Ajustes del grupo"
  await expect(page.getByRole('heading', { name: 'Ajustes del grupo' })).toBeVisible()
  // Entonces veo el código, lo puedo compartir y lo puedo cambiar
  const viejo = await codigoEnLaNube(page, grupoId)
  await expect(page.getByText(viejo, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Compartir código' })).toBeVisible()
  await page.getByRole('button', { name: 'Cambiar código' }).click()
  await expect.poll(() => codigoEnLaNube(page, grupoId)).not.toBe(viejo)
  const nuevo = await codigoEnLaNube(page, grupoId)
  await expect(page.getByText(nuevo, { exact: true })).toBeVisible()
  await expect(page.getByText(viejo, { exact: true })).toHaveCount(0)
})

test('rutas viejas: /explorar → /grupos y /?nuevo → / (caso borde 18)', async ({ page }) => {
  await page.goto('/explorar')
  await expect(page).toHaveURL(/\/grupos$/)
  await page.goto('/?nuevo')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('heading', { name: 'Mis grupos' })).toBeVisible()
})
