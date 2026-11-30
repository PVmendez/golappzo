// US-08 (#8) Ver quién es el goleador del grupo. Corre contra `npm run dev` (Vite + Worker +
// D1 local). Antes: `npm run db:migrate:local`.
// Roles y textos: ver la cabecera de src/pantallas/Estadisticas.test.tsx.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/
const RUTA_JUEGO = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})$/
const RUTA_RESUMEN = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})\/resumen$/
const LEYENDA = 'PJ: partidos jugados · G: goles · A: asistencias · Prom.: goles por partido · ★: promedio de estrellas'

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

/** Desde el hub: arma con esos presentes (los demás ausentes) y empieza. Devuelve el partidoId. */
async function armarYEmpezar(page: Page, grupoId: string, equipos: Record<string, 'A' | 'B'>, todos: string[]) {
  await page.goto(`/g/${grupoId}`)
  await page.getByRole('link', { name: 'Armar partido' }).or(page.getByRole('button', { name: 'Armar partido' })).click()
  await expect(page.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
  // Paso 1 "Armar partido": presentes (los demás ausentes). Paso 2 "Equipos": A/B e "Iniciar partido".
  for (const nombre of todos) {
    const c = casilla(page, nombre)
    if (!equipos[nombre]) {
      if (await c.isChecked()) await c.uncheck()
    } else if (!(await c.isChecked())) await c.check()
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
  return page.url().match(RUTA_JUEGO)![2]
}

function columna(page: Page, equipo: 'A' | 'B'): Locator {
  const nombre = `Equipo ${equipo}`
  return page.getByRole('group', { name: nombre }).or(page.getByRole('region', { name: nombre }))
}

function boton(page: Page, nombre: string, equipo: 'A' | 'B'): Locator {
  return columna(page, equipo).getByRole('button', { name: new RegExp(`^${escapar(nombre)}( · \\d+)?$`) })
}

function panel(page: Page, goleador: string): Locator {
  const nombre = `¿Quién asistió a ${goleador}?`
  return page
    .getByRole('region', { name: nombre })
    .or(page.getByRole('group', { name: nombre }))
    .or(page.getByRole('dialog', { name: nombre }))
}

async function esperarMarcador(page: Page, a: number, b: number) {
  await expect(page.getByRole('status', { name: 'Marcador' })).toHaveText(new RegExp(`(^|\\D)${a}\\s*–\\s*${b}(\\D|$)`))
}

/** Gol con asistencia opcional. Si se abre el panel, elige al asistidor o "Sin asistencia". */
async function gol(page: Page, nombre: string, equipo: 'A' | 'B', asistidor?: string) {
  // Regla de US-04: el mismo jugador no suma dos goles en menos de 400 ms (anti doble toque).
  // Un gol real nunca llega tan rápido; acá se espera para no caer en esa ventana.
  await page.waitForTimeout(450)
  await boton(page, nombre, equipo).click()
  const p = panel(page, nombre)
  const abrio = await p.waitFor({ state: 'visible', timeout: 1000 }).then(
    () => true,
    () => false,
  )
  if (!abrio) return
  if (asistidor) await p.getByRole('button', { name: new RegExp(`^${escapar(asistidor)}( · \\d+)?$`) }).click()
  else await p.getByRole('button', { name: 'Sin asistencia' }).click()
}

async function terminar(page: Page) {
  await page.getByRole('button', { name: 'Terminar partido' }).click()
  await page
    .getByRole('alertdialog', { name: '¿Terminar el partido?' })
    .or(page.getByRole('dialog', { name: '¿Terminar el partido?' }))
    .getByRole('button', { name: 'Terminar', exact: true })
    .click()
  await expect(page).toHaveURL(RUTA_RESUMEN)
}

async function terminadosEnLaNube(page: Page, grupoId: string): Promise<number> {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  if (!res.ok()) return 0
  const datos = (await res.json()) as { partidos: { terminadoEn: number | null }[] }
  return datos.partidos.filter((p) => p.terminadoEn !== null).length
}

function seccion(page: Page, nombre: string): Locator {
  return page.getByRole('region', { name: nombre })
}

/** Filas de datos de la tabla: ['Juan', '2', '2', '0', '1,0', '—']. */
async function filasTabla(page: Page): Promise<string[][]> {
  const filas = seccion(page, 'Tabla').getByRole('table').getByRole('row')
  const resultado: string[][] = []
  for (const fila of await filas.all()) {
    if ((await fila.getByRole('columnheader').count()) > 0) continue
    const celdas = await fila.getByRole('rowheader').or(fila.getByRole('cell')).allInnerTexts()
    resultado.push(celdas.map((t) => t.replace(/\s+/g, ' ').trim()))
  }
  return resultado
}

async function historial(page: Page): Promise<string[]> {
  const textos = await seccion(page, 'Historial').getByRole('link').allInnerTexts()
  return textos.map((t) => t.replace(/\s+/g, ' ').trim())
}

async function celular(browser: Browser, ancho = 412) {
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: ancho, height: 800 } })
  return contexto.newPage()
}

const TABLA = [
  ['Juan', '2', '2', '0', '1,0', '—'],
  ['Pedro', '2', '1', '0', '0,5', '—'],
  ['Tincho', '2', '0', '1', '0,0', '—'],
  ['Nico', '2', '0', '0', '0,0', '—'],
]
const FECHA = '\\S+ \\d{1,2}/\\d{1,2}'

/**
 * Grupo con 2 partidos terminados y uno en curso:
 * - P1 2–1: Juan (asist. Tincho), Pedro, Juan; un gol de Pedro deshecho.
 * - P2 0–0 (Juan y Pedro contra Tincho y Nico).
 * - P3 en curso: Fede (nunca terminó un partido) hace un gol.
 */
async function grupoConPartidos(page: Page, nombre: string) {
  const todos = ['Juan', 'Tincho', 'Pedro', 'Nico', 'Fede']
  const grupoId = await crearGrupoCon(page, nombre, todos)

  const p1 = await armarYEmpezar(page, grupoId, { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' }, todos)
  await gol(page, 'Juan', 'A', 'Tincho')
  await gol(page, 'Pedro', 'B')
  await gol(page, 'Juan', 'A')
  await gol(page, 'Pedro', 'B')
  await esperarMarcador(page, 2, 2)
  await page.getByRole('button', { name: 'Deshacer gol de Pedro' }).click()
  await esperarMarcador(page, 2, 1)
  await terminar(page)

  const p2 = await armarYEmpezar(page, grupoId, { Juan: 'A', Pedro: 'A', Tincho: 'B', Nico: 'B' }, todos)
  await esperarMarcador(page, 0, 0)
  await terminar(page)

  await armarYEmpezar(page, grupoId, { Fede: 'A', Nico: 'B' }, todos)
  await gol(page, 'Fede', 'A')
  await esperarMarcador(page, 1, 0)

  return { grupoId, p1, p2 }
}

test('tabla después de varias fechas, goles deshechos y partido en curso no cuentan', async ({ page }) => {
  // Dado que el grupo tiene partidos guardados (uno con un gol deshecho) y uno en curso
  const { grupoId } = await grupoConPartidos(page, 'Estadísticas tabla')

  // Cuando abro "Estadísticas"
  await page.goto(`/g/${grupoId}/estadisticas`)

  // Entonces veo a cada jugador con PJ, G, A, Prom. y ★, ordenados por goles
  await expect(seccion(page, 'Tabla').getByRole('columnheader')).toHaveText(['Jugador', 'PJ', 'G', 'A', 'Prom.', '★'])
  await expect.poll(() => filasTabla(page)).toEqual(TABLA)
  await expect(page.getByText(LEYENDA)).toBeVisible()
  // Y el partido en curso no aparece: ni Fede en la tabla ni en el historial
  await expect(seccion(page, 'Tabla').getByText('Fede')).toHaveCount(0)
  const h = await historial(page)
  expect(h).toHaveLength(2)
  expect(h[0]).toMatch(new RegExp(`^${FECHA} · 0 – 0$`))
  expect(h[1]).toMatch(new RegExp(`^${FECHA} · 2 – 1$`))
})

test('resumen del último partido e historial', async ({ page }) => {
  // Dado que hay partidos terminados
  const { grupoId, p1, p2 } = await grupoConPartidos(page, 'Estadísticas historial')
  await page.goto(`/g/${grupoId}/estadisticas`)

  // Entonces veo la tarjeta "Último partido" (el 0–0, no el que está en curso)
  const tarjeta = seccion(page, 'Último partido').getByRole('link')
  await expect(tarjeta).toContainText(/0\s*–\s*0/)
  await tarjeta.click()
  await expect(page).toHaveURL(new RegExp(`/partido/${p2}/resumen$`))

  // Y el "Historial" del más reciente al más viejo; el más viejo abre su Resumen con su marcador
  await page.goBack()
  const links = seccion(page, 'Historial').getByRole('link')
  await expect(links).toHaveCount(2)
  await links.nth(1).click()
  await expect(page).toHaveURL(new RegExp(`/partido/${p1}/resumen$`))
  await expect(page.locator('main')).toContainText(/2\s*–\s*1/)
})

test('otro celular ve las mismas estadísticas y entran en 360 px', async ({ page, browser }) => {
  // Dado que los partidos terminados ya están en la nube
  const { grupoId } = await grupoConPartidos(page, 'Estadísticas otro celular')
  await expect.poll(() => terminadosEnLaNube(page, grupoId), { timeout: 40_000 }).toBe(2)

  // Cuando otro celular de 360 px abre las estadísticas por link
  const otro = await celular(browser, 360)
  await otro.goto(`/g/${grupoId}/estadisticas`)

  // Entonces ve la misma tabla, sin scroll horizontal
  await expect.poll(() => filasTabla(otro), { timeout: 15_000 }).toEqual(TABLA)
  const desborde = await otro.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(desborde).toBeLessThanOrEqual(0)
  await otro.context().close()
})

test('sin partidos terminados se ofrece armar uno', async ({ page }) => {
  // Dado un grupo recién creado
  const grupoId = await crearGrupoCon(page, 'Estadísticas vacío', ['Juan', 'Pedro'])
  // Cuando abro "Estadísticas" desde el hub
  await page.goto(`/g/${grupoId}`)
  await page.getByRole('link', { name: 'Estadísticas' }).or(page.getByRole('button', { name: 'Estadísticas' })).click()
  // Entonces veo el vacío y "Armar partido"
  await expect(page.getByText('Todavía no hay partidos terminados.')).toBeVisible()
  await expect(page.getByRole('table')).toHaveCount(0)
  await page.getByRole('link', { name: 'Armar partido' }).or(page.getByRole('button', { name: 'Armar partido' })).click()
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}/armar$`))
})
