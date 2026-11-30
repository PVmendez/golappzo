// US-07 (#7) Cerrar y guardar el partido. Corre contra `npm run dev` (Vite + Worker + D1
// local). Antes: `npm run db:migrate:local`.
// Roles y textos: ver la cabecera de src/pantallas/Cierre.test.tsx.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/
const RUTA_JUEGO = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})$/
const RUTA_RESUMEN = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})\/resumen$/

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function crearGrupoCon(page: Page, nombre: string, jugadores: string[]): Promise<string> {
  await page.goto('/?nuevo')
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
  // El campo se vacía antes de que IndexedDB guarde: esperar a que estén todos en la lista
  // antes de navegar, o la última alta puede quedar a medio escribir.
  for (const j of jugadores) {
    await expect(page.getByRole('listitem').filter({ hasText: new RegExp(`^${j.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) })).toBeVisible()
  }
  return grupoId
}

function casilla(page: Page, nombre: string): Locator {
  return page.getByRole('checkbox', { name: new RegExp(`^${escapar(nombre)}( Invitado)?$`) })
}

async function empezarPartido(page: Page, nombreGrupo: string, equipos: Record<string, 'A' | 'B'>) {
  const grupoId = await crearGrupoCon(page, nombreGrupo, Object.keys(equipos))
  await page.goto(`/g/${grupoId}`)
  await page.getByRole('link', { name: 'Armar partido' }).or(page.getByRole('button', { name: 'Armar partido' })).click()
  await expect(page.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
  // Paso 1 "Armar partido": presentes. Paso 2 "Equipos": A/B e "Iniciar partido".
  for (const nombre of Object.keys(equipos)) {
    const c = casilla(page, nombre)
    if (!(await c.isChecked())) await c.check()
  }
  await page.getByRole('button', { name: 'Armar equipos' }).click()
  await expect(page.getByRole('heading', { name: 'Equipos' })).toBeVisible()
  for (const [nombre, equipo] of Object.entries(equipos)) {
    await page
      .getByRole('listitem')
      .filter({ has: page.getByText(nombre, { exact: true }) })
      .getByRole('button', { name: new RegExp(`^(Equipo )?${equipo}$`) })
      .click()
  }
  await page.getByRole('button', { name: 'Iniciar partido' }).click()
  const empezarIgual = page.getByRole('button', { name: 'Empezar igual' })
  if (await empezarIgual.isVisible().catch(() => false)) await empezarIgual.click()
  await expect(page).toHaveURL(RUTA_JUEGO)
  const [, , partidoId] = page.url().match(RUTA_JUEGO)!
  return { grupoId, partidoId }
}

function columna(page: Page, equipo: 'A' | 'B'): Locator {
  const nombre = `Equipo ${equipo}`
  return page.getByRole('group', { name: nombre }).or(page.getByRole('region', { name: nombre }))
}

function boton(page: Page, nombre: string, equipo: 'A' | 'B'): Locator {
  return columna(page, equipo).getByRole('button', { name: new RegExp(`^${escapar(nombre)}( · \\d+)?$`) })
}

async function esperarMarcador(page: Page, a: number, b: number, timeout = 1000) {
  await expect(page.getByRole('status', { name: 'Marcador' })).toHaveText(new RegExp(`(^|\\D)${a}\\s*–\\s*${b}(\\D|$)`), {
    timeout,
  })
}

/** Gol sin asistencia: toca al jugador y, si se abre el panel, "Sin asistencia". */
async function gol(page: Page, nombre: string, equipo: 'A' | 'B') {
  // Regla de US-04: el mismo jugador no suma dos goles en menos de 400 ms (anti doble toque).
  // Un gol real nunca llega tan rápido; acá se espera para no caer en esa ventana.
  await page.waitForTimeout(450)
  await boton(page, nombre, equipo).click()
  // El panel se abre cuando el gol ya quedó en IndexedDB (unos ms después del toque): hay que
  // esperarlo; con isVisible() inmediato el próximo toque caía sobre botones que el panel tapaba.
  const sin = page.getByRole('button', { name: 'Sin asistencia' })
  const abrio = await sin.waitFor({ state: 'visible', timeout: 1000 }).then(
    () => true,
    () => false,
  )
  if (abrio) await sin.click()
}

function dialogoTerminar(page: Page): Locator {
  const nombre = '¿Terminar el partido?'
  return page.getByRole('alertdialog', { name: nombre }).or(page.getByRole('dialog', { name: nombre }))
}

async function terminar(page: Page) {
  await page.getByRole('button', { name: 'Terminar partido' }).click()
  await dialogoTerminar(page).getByRole('button', { name: 'Terminar', exact: true }).click()
  await expect(page).toHaveURL(RUTA_RESUMEN)
}

async function partidoEnLaNube(page: Page, grupoId: string, partidoId: string) {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  if (!res.ok()) return undefined
  const datos = (await res.json()) as { partidos: { id: string; terminadoEn: number | null }[] }
  return datos.partidos.find((p) => p.id === partidoId)
}

async function abrirOtroCelular(browser: Browser, ruta: string): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 412, height: 915 } })
  const pagina = await contexto.newPage()
  await pagina.goto(ruta)
  return pagina
}

test('fin del partido con un corte de señal', async ({ page, context }) => {
  // Dado que el partido terminó 7–5 y el dispositivo no tiene internet
  const { grupoId, partidoId } = await empezarPartido(page, 'Cierre sin señal', { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
  for (const n of ['Juan', 'Juan', 'Tincho', 'Juan', 'Tincho', 'Juan', 'Tincho']) await gol(page, n, 'A')
  for (const n of ['Pedro', 'Nico', 'Pedro', 'Pedro', 'Nico']) await gol(page, n, 'B')
  await esperarMarcador(page, 7, 5)
  await context.setOffline(true)

  // Cuando toco "Terminar partido" y confirmo
  await page.getByRole('button', { name: 'Terminar partido' }).click()
  await expect(dialogoTerminar(page).getByText('Va 7 – 5.')).toBeVisible()
  await dialogoTerminar(page).getByRole('button', { name: 'Terminar', exact: true }).click()

  // Entonces el partido queda guardado con fecha, equipos, resultado y goles por jugador
  await expect(page).toHaveURL(RUTA_RESUMEN)
  await expect(page.locator('main')).toContainText(/7\s*–\s*5/)
  await expect(page.getByRole('listitem').filter({ hasText: 'Juan' })).toContainText('4 goles')
  await expect(page.getByRole('listitem').filter({ hasText: 'Nico' })).toContainText('2 goles')
  await expect(page.getByText('Guardado en este celular. Se sube cuando vuelva la señal.')).toBeVisible()

  // Y se sube a la nube apenas vuelve la señal, así que cualquiera del grupo lo ve en el historial
  await context.setOffline(false)
  await expect
    .poll(async () => (await partidoEnLaNube(page, grupoId, partidoId))?.terminadoEn ?? null, { timeout: 40_000 })
    .not.toBeNull()
  await expect(page.getByText('Guardado en la nube')).toBeVisible({ timeout: 15_000 })
})

test('me arrepiento', async ({ page }) => {
  const { partidoId } = await empezarPartido(page, 'Me arrepiento', { Juan: 'A', Pedro: 'B' })
  await gol(page, 'Juan', 'A')
  await esperarMarcador(page, 1, 0)

  // Cuando toco "Terminar partido" y después "Seguir jugando"
  await page.getByRole('button', { name: 'Terminar partido' }).click()
  await dialogoTerminar(page).getByRole('button', { name: 'Seguir jugando' }).click()

  // Entonces el partido sigue en curso sin cambios
  await expect(dialogoTerminar(page)).toHaveCount(0)
  await expect(page).toHaveURL(new RegExp(`/partido/${partidoId}$`))
  await esperarMarcador(page, 1, 0)
  await gol(page, 'Pedro', 'B')
  await esperarMarcador(page, 1, 1)
})

test('partido sin goles', async ({ page }) => {
  // Dado que el partido va 0–0
  await empezarPartido(page, 'Cero a cero', { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
  await esperarMarcador(page, 0, 0)
  // Cuando lo termino
  await terminar(page)
  // Entonces el resumen muestra "0 – 0" y cuenta como partido jugado para todos
  await expect(page.locator('main')).toContainText(/0\s*–\s*0/)
  for (const n of ['Juan', 'Tincho', 'Pedro', 'Nico']) await expect(page.getByRole('listitem').filter({ hasText: n })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Volver al grupo' }).or(page.getByRole('button', { name: 'Volver al grupo' }))).toBeVisible()
})

test('otro celular ve el cierre', async ({ page, browser }) => {
  // Dado que otro celular está mirando el partido
  const { grupoId, partidoId } = await empezarPartido(page, 'Ver el cierre', { Juan: 'A', Pedro: 'B' })
  await gol(page, 'Juan', 'A')
  await expect.poll(async () => Boolean(await partidoEnLaNube(page, grupoId, partidoId)), { timeout: 15_000 }).toBe(true)
  const otro = await abrirOtroCelular(browser, `/g/${grupoId}/partido/${partidoId}`)
  await expect(otro.getByText('Solo mirar · Lo marca otro celular')).toBeVisible()

  // Cuando el marcador lo termina y sincroniza
  await terminar(page)
  await expect
    .poll(async () => (await partidoEnLaNube(page, grupoId, partidoId))?.terminadoEn ?? null, { timeout: 15_000 })
    .not.toBeNull()

  // Entonces el otro celular pasa al resumen en su próximo refresco (cada 15 s)
  await expect(otro).toHaveURL(RUTA_RESUMEN, { timeout: 20_000 })
  await expect(otro.locator('main')).toContainText(/1\s*–\s*0/)
  await otro.context().close()
})
