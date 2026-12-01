// US-11 (#12) Puntuar a los compañeros (1 a 5 estrellas). Corre contra `npm run dev`
// (Vite + Worker + D1 local). Antes: `npm run db:migrate:local` (incluye 0002_puntuaciones).
// Roles y textos: ver la cabecera de src/pantallas/Puntuar.test.tsx.
import { expect, test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test'

const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/
const RUTA_JUEGO = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})$/
const RUTA_RESUMEN = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})\/resumen$/
const HORA = 60 * 60_000

const escapar = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function crearGrupoCon(page: Page, nombre: string, jugadores: string[]): Promise<string> {
  await page.goto('/crear')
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

/** El organizador arma y termina un partido 0–0 de Juan, Tincho y Pedro (A) contra Nico, Rulo y Lucho (B). */
async function partidoTerminado(page: Page, nombreGrupo: string) {
  const equipos = { Juan: 'A', Tincho: 'A', Pedro: 'A', Nico: 'B', Rulo: 'B', Lucho: 'B' } as const
  const grupoId = await crearGrupoCon(page, nombreGrupo, [...Object.keys(equipos), 'Fede'])
  await page.goto(`/g/${grupoId}`)
  await page.getByRole('link', { name: 'Armar partido' }).or(page.getByRole('button', { name: 'Armar partido' })).click()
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
  await expect(page).toHaveURL(RUTA_JUEGO)
  const [, , partidoId] = page.url().match(RUTA_JUEGO)!
  await page.getByRole('button', { name: 'Terminar partido' }).click()
  await page
    .getByRole('alertdialog', { name: '¿Terminar el partido?' })
    .or(page.getByRole('dialog', { name: '¿Terminar el partido?' }))
    .getByRole('button', { name: 'Terminar', exact: true })
    .click()
  await expect(page).toHaveURL(RUTA_RESUMEN)
  await expect
    .poll(async () => {
      const res = await page.request.get(`/api/grupos/${grupoId}`)
      if (!res.ok()) return null
      const datos = (await res.json()) as { partidos: { id: string; terminadoEn: number | null }[] }
      return datos.partidos.find((p) => p.id === partidoId)?.terminadoEn ?? null
    }, { timeout: 15_000 })
    .not.toBeNull()
  return { grupoId, partidoId }
}

async function celularDe(browser: Browser): Promise<{ contexto: BrowserContext; pagina: Page }> {
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 412, height: 915 } })
  return { contexto, pagina: await contexto.newPage() }
}

function accion(page: Page, nombre: string): Locator {
  return page.getByRole('link', { name: nombre, exact: true }).or(page.getByRole('button', { name: nombre, exact: true }))
}

function fila(page: Page, nombre: string): Locator {
  return page.getByRole('radiogroup', { name: new RegExp(`^${escapar(nombre)}( \\(inv\\.\\))?$`) })
}

function estrella(page: Page, nombre: string, n: number): Locator {
  return fila(page, nombre).getByRole('radio', { name: n === 1 ? '1 estrella' : `${n} estrellas`, exact: true })
}

async function estrellasEnLaNube(page: Page, grupoId: string) {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  return { texto: await res.text() }
}

/** Suma de estrellas recibidas por todos, según los agregados del GET. */
async function sumaDeEstrellas(page: Page, grupoId: string): Promise<number> {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  if (!res.ok()) return 0
  const datos = (await res.json()) as { estrellas?: { cantidad: number; suma: number }[] }
  return (datos.estrellas ?? []).reduce((acc, e) => acc + e.suma, 0)
}

test('Juan puntúa desde su celular', async ({ page, browser }) => {
  // Dado que el partido terminó hace un rato y abro el link del grupo en mi celular
  const { grupoId, partidoId } = await partidoTerminado(page, 'Puntuar e2e')
  const { contexto, pagina: juan } = await celularDe(browser)
  await juan.goto(`/g/${grupoId}`)
  await expect(juan.getByText(/^Puntuá a tus compañeros del partido del \S+ \d{1,2}\/\d{1,2}$/)).toBeVisible()

  // Cuando toco "Puntuar", elijo "Juan" y le pongo 4 estrellas a Pedro
  await accion(juan, 'Puntuar').click()
  await expect(juan).toHaveURL(new RegExp(`/g/${grupoId}/puntuar/${partidoId}$`))
  await expect(juan.getByRole('heading', { name: '¿Quién sos?' })).toBeVisible()
  await expect(juan.getByRole('button', { name: 'Fede' })).toHaveCount(0)
  await juan.getByRole('button', { name: 'Juan', exact: true }).click()
  await expect(juan.getByText('Puntuá a tus compañeros de equipo. Es anónimo: solo se ve el promedio.')).toBeVisible()
  await expect(fila(juan, 'Juan')).toHaveCount(0)
  // Solo sus compañeros del Equipo A: a los rivales (Nico, Rulo y Lucho) no los puede puntuar
  await expect(fila(juan, 'Tincho')).toBeVisible()
  for (const rival of ['Nico', 'Rulo', 'Lucho']) await expect(fila(juan, rival)).toHaveCount(0)
  await estrella(juan, 'Pedro', 4).click()

  // Entonces la puntuación queda guardada
  await expect(juan.getByText('Guardado', { exact: true })).toBeVisible()
  await expect(estrella(juan, 'Pedro', 4)).toBeChecked()
  // Las estrellas son grandes (≥ 44 px) para el dedo
  const caja = (await estrella(juan, 'Pedro', 4).boundingBox())!
  expect(Math.min(caja.width, caja.height)).toBeGreaterThanOrEqual(44)
  await expect.poll(() => sumaDeEstrellas(juan, grupoId), { timeout: 40_000 }).toBe(4)
  // Y Pedro no ve que fue Juan
  expect((await estrellasEnLaNube(juan, grupoId)).texto).not.toMatch(/deJugadorId|de_jugador_id/)

  // Se recuerda quién soy: al volver a abrir "Puntuar" no pregunta de nuevo y precarga lo dado
  await juan.goto(`/g/${grupoId}/puntuar/${partidoId}`)
  await expect(juan.getByText(/^Sos Juan/).first()).toBeVisible()
  await expect(juan.getByRole('heading', { name: '¿Quién sos?' })).toHaveCount(0)
  await expect(estrella(juan, 'Pedro', 4)).toBeChecked()

  // Cambiar una puntuación: la tercera estrella la deja en 3 (una sola de Juan a Pedro)
  await estrella(juan, 'Pedro', 3).click()
  await expect(estrella(juan, 'Pedro', 3)).toBeChecked()
  await expect.poll(() => sumaDeEstrellas(juan, grupoId), { timeout: 40_000 }).toBe(3)
  await contexto.close()
})

test('saltear', async ({ page, browser }) => {
  const { grupoId, partidoId } = await partidoTerminado(page, 'Saltear e2e')
  const { contexto, pagina } = await celularDe(browser)
  await pagina.goto(`/g/${grupoId}/puntuar/${partidoId}`)
  await pagina.getByRole('button', { name: 'Nico', exact: true }).click()
  await expect(fila(pagina, 'Rulo')).toBeVisible()
  // Cuando toco "Listo" sin puntuar a nadie
  await accion(pagina, 'Listo').click()
  // Entonces vuelvo al grupo y no se guarda nada
  await expect(pagina).toHaveURL(new RegExp(`/g/${grupoId}$`))
  expect(await sumaDeEstrellas(pagina, grupoId)).toBe(0)
  await contexto.close()
})

test('puntuar sin señal', async ({ page, browser }) => {
  // Dado que no tengo internet y el partido está en mi celular
  const { grupoId, partidoId } = await partidoTerminado(page, 'Sin señal e2e')
  const { contexto, pagina } = await celularDe(browser)
  await pagina.goto(`/g/${grupoId}/puntuar/${partidoId}`)
  await pagina.getByRole('button', { name: 'Juan', exact: true }).click()
  await expect(fila(pagina, 'Pedro')).toBeVisible()
  await contexto.setOffline(true)

  // Cuando puntúo a mis 2 compañeros
  await estrella(pagina, 'Tincho', 5).click()
  await estrella(pagina, 'Pedro', 4).click()
  await expect(estrella(pagina, 'Pedro', 4)).toBeChecked()
  expect(await sumaDeEstrellas(page, grupoId)).toBe(0)

  // Entonces se suben cuando vuelve la señal
  await contexto.setOffline(false)
  await expect.poll(() => sumaDeEstrellas(page, grupoId), { timeout: 40_000 }).toBe(9)
  await contexto.close()
})

test('solo puntúo a mi equipo: si soy del B veo solo al B', async ({ page, browser }) => {
  const { grupoId, partidoId } = await partidoTerminado(page, 'Mi equipo e2e')
  const { contexto, pagina } = await celularDe(browser)
  await pagina.goto(`/g/${grupoId}/puntuar/${partidoId}`)
  await pagina.getByRole('button', { name: 'Rulo', exact: true }).click()
  await expect(fila(pagina, 'Lucho')).toBeVisible()
  await expect(fila(pagina, 'Nico')).toBeVisible()
  for (const rival of ['Juan', 'Tincho', 'Pedro']) await expect(fila(pagina, rival)).toHaveCount(0)
  await contexto.close()
})

test('plazo vencido', async ({ page }) => {
  // Dado que el partido terminó hace 25 horas
  await page.clock.install()
  const { grupoId, partidoId } = await partidoTerminado(page, 'Plazo vencido e2e')
  await page.clock.setSystemTime(Date.now() + 25 * HORA)

  // Cuando abro su pantalla de puntuar
  await page.goto(`/g/${grupoId}/puntuar/${partidoId}`)

  // Entonces veo "La puntuación de este partido ya cerró."
  await expect(page.getByText('La puntuación de este partido ya cerró.')).toBeVisible()
  await expect(page.getByRole('radio')).toHaveCount(0)
  await accion(page, 'Volver al grupo').click()
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}$`))
  await expect(page.getByText(/^Puntuá a tus compañeros/)).toHaveCount(0)
})
