// US-04 (#4) Registrar un gol, US-05 (#5) Corregir un toque equivocado (sin confirmación) y
// US-09 (#9) Sumar la asistencia sin frenar. Corre contra `npm run dev` (Vite + Worker + D1
// local). Antes: `npm run db:migrate:local`.
// Roles y textos: ver la cabecera de src/pantallas/Juego.test.tsx.
import { expect, test, type Browser, type Locator, type Page } from '@playwright/test'

const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/
const RUTA_JUEGO = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})$/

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

/** Crea el grupo, arma el partido (equipos: nombre → A/B) y entra al Juego. Devuelve los ids. */
async function empezarPartido(page: Page, nombreGrupo: string, equipos: Record<string, 'A' | 'B'>, formato = 'Fútbol 5') {
  const grupoId = await crearGrupoCon(page, nombreGrupo, Object.keys(equipos))
  await page.goto(`/g/${grupoId}`)
  await page.getByRole('link', { name: 'Armar partido' }).or(page.getByRole('button', { name: 'Armar partido' })).click()
  await expect(page.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
  await page.getByRole('button', { name: formato }).click()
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

function marcador(page: Page): Locator {
  return page.getByRole('status', { name: 'Marcador' })
}

async function esperarMarcador(page: Page, a: number, b: number, timeout = 1000) {
  await expect(marcador(page)).toHaveText(new RegExp(`(^|\\D)${a}\\s*–\\s*${b}(\\D|$)`), { timeout })
}

function panel(page: Page, goleador: string): Locator {
  const nombre = `¿Quién asistió a ${goleador}?`
  return page
    .getByRole('region', { name: nombre })
    .or(page.getByRole('group', { name: nombre }))
    .or(page.getByRole('dialog', { name: nombre }))
}

async function eventosEnLaNube(page: Page, grupoId: string) {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  if (!res.ok()) return []
  return ((await res.json()) as { eventos: { tipo: string; jugadorId: string | null; eventoRef: string | null }[] })
    .eventos
}

/** Registra las llamadas a navigator.vibrate en window.__vibraciones. */
async function espiarVibracion(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __vibraciones: unknown[] }
    w.__vibraciones = []
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (patron: unknown) => {
        w.__vibraciones.push(patron)
        return true
      },
    })
  })
}

test('Juan (Equipo A) mete un gol', async ({ page }) => {
  await espiarVibracion(page)
  // Dado que el partido está en curso y va 2–1 a favor del Equipo A
  await empezarPartido(page, 'Gol de Juan', { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
  for (const [nombre, equipo, goleador] of [
    ['Tincho', 'A', 'Tincho'],
    ['Pedro', 'B', 'Pedro'],
    ['Tincho', 'A', 'Tincho'],
  ] as const) {
    await boton(page, nombre, equipo).click()
    await panel(page, goleador).getByRole('button', { name: 'Sin asistencia' }).click()
  }
  await esperarMarcador(page, 2, 1)

  // Y el botón de Juan está en la columna del Equipo A
  await expect(boton(page, 'Juan', 'A')).toHaveAccessibleName('Juan')

  // Cuando toco el botón de Juan
  await boton(page, 'Juan', 'A').click()

  // Entonces en menos de 1 segundo el marcador pasa a 3–1
  await esperarMarcador(page, 3, 1, 1000)
  // Y hay una confirmación visual y vibración
  await expect(page.getByText('+1')).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { __vibraciones: unknown[] }).__vibraciones)).toContain(100)
  // Y el contador de Juan muestra un gol más
  await panel(page, 'Juan').getByRole('button', { name: 'Sin asistencia' }).click()
  await expect(boton(page, 'Juan', 'A')).toHaveAccessibleName('Juan · 1')
})

test('gol sin señal', async ({ page, context }) => {
  const { grupoId } = await empezarPartido(page, 'Sin señal', { Juan: 'A', Pedro: 'B' })
  // Dado que no hay internet
  await context.setOffline(true)

  // Cuando toco el botón de Juan (único del A: no hay panel)
  await boton(page, 'Juan', 'A').click()

  // Entonces el marcador se actualiza igual
  await esperarMarcador(page, 1, 0)
  await expect(page.getByText(/^Sin señal · \d+ sin subir$/)).toBeVisible()

  // Y el gol se sube cuando vuelve la señal
  await context.setOffline(false)
  await expect.poll(async () => (await eventosEnLaNube(page, grupoId)).map((e) => e.tipo), { timeout: 15_000 }).toEqual([
    'gol',
  ])
})

test('dos goles seguidos', async ({ page }) => {
  // Dado que acabo de registrar un gol de Juan
  await empezarPartido(page, 'Dos goles', { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
  await boton(page, 'Juan', 'A').click()
  // Cuando toco "Sin asistencia" y después el botón de Pedro (Equipo B)
  await panel(page, 'Juan').getByRole('button', { name: 'Sin asistencia' }).click()
  await boton(page, 'Pedro', 'B').click()
  // Entonces el marcador suma uno a cada equipo
  await esperarMarcador(page, 1, 1)
})

test.describe('F7 en un celular de 640 px de alto', () => {
  test.use({ viewport: { width: 360, height: 640 } })

  test('F7 entra en pantalla', async ({ page }) => {
    // Dado un partido de Fútbol 7 con 7 jugadores por equipo en un celular de 640 px de alto
    const nombres = ['Ale', 'Beto', 'Caco', 'Dani', 'Edu', 'Fito', 'Gus', 'Hugo', 'Iván', 'Javi', 'Kevin', 'Leo', 'Mauro', 'Nacho']
    const equipos = Object.fromEntries(nombres.map((n, i) => [n, i < 7 ? 'A' : 'B'])) as Record<string, 'A' | 'B'>
    await empezarPartido(page, 'Fútbol 7', equipos, 'Fútbol 7')

    // Entonces los 14 botones se ven sin scroll y cada uno mide al menos 1/7 del alto
    for (const [nombre, equipo] of Object.entries(equipos)) {
      const b = boton(page, nombre, equipo)
      await expect(b).toBeInViewport({ ratio: 1 })
      const caja = (await b.boundingBox())!
      expect(caja.height).toBeGreaterThanOrEqual(640 / 7 - 0.5)
    }
    // Y el marcador y "Deshacer" también están en pantalla
    await expect(marcador(page)).toBeInViewport()
    await expect(page.getByRole('button', { name: 'Deshacer' })).toBeInViewport()
    expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight)).toBe(true)
  })
})

test('modo solo mirar', async ({ page, browser }) => {
  // Dado que el partido lo marca otro celular
  const { grupoId, partidoId } = await empezarPartido(page, 'Solo mirar', { Juan: 'A', Pedro: 'B' })
  await expect.poll(async () => (await page.request.get(`/api/grupos/${grupoId}`)).ok(), { timeout: 15_000 }).toBe(true)
  const otro = await abrirOtroCelular(browser, `/g/${grupoId}/partido/${partidoId}`)
  await expect(otro.getByText('Solo mirar · Lo marca otro celular')).toBeVisible()

  // Cuando toco el botón de un jugador
  await expect(boton(otro, 'Juan', 'A')).toBeDisabled()
  await boton(otro, 'Juan', 'A').click({ force: true })

  // Entonces no se registra ningún gol
  await esperarMarcador(otro, 0, 0)
  await expect(otro.getByRole('button', { name: /^Deshacer/ })).toHaveCount(0)
  expect(await eventosEnLaNube(otro, grupoId)).toEqual([])
  await otro.context().close()
})

async function abrirOtroCelular(browser: Browser, ruta: string): Promise<Page> {
  const contexto = await browser.newContext({ baseURL: test.info().project.use.baseURL, viewport: { width: 412, height: 915 } })
  const pagina = await contexto.newPage()
  await pagina.goto(ruta)
  return pagina
}

test('se tocó a Pedro en vez de a Juan', async ({ page }) => {
  // Dado que el último gol se registró a nombre de Pedro por error
  await empezarPartido(page, 'Deshacer', { Juan: 'A', Pedro: 'B', Nico: 'B' })
  await boton(page, 'Juan', 'A').click()
  await boton(page, 'Pedro', 'B').click()
  await esperarMarcador(page, 1, 1)

  // Cuando toco "Deshacer gol de Pedro"
  await page.getByRole('button', { name: 'Deshacer gol de Pedro' }).click()

  // Entonces se resta el gol de Pedro y el marcador vuelve al valor anterior, sin pedir confirmación
  await expect(page.getByRole('dialog').or(page.getByRole('alertdialog'))).toHaveCount(0)
  await esperarMarcador(page, 1, 0)
  await expect(page.getByText('Gol de Pedro anulado')).toBeVisible()
  await expect(boton(page, 'Pedro', 'B')).toHaveAccessibleName('Pedro')
})

test('deshacer anula también la asistencia', async ({ page }) => {
  // Dado que el último gol fue de Juan con asistencia de Pedro
  const { grupoId } = await empezarPartido(page, 'Deshacer asistencia', { Juan: 'A', Pedro: 'A', Nico: 'B' })
  await boton(page, 'Juan', 'A').click()
  await panel(page, 'Juan').getByRole('button', { name: /^Pedro/ }).click()
  await expect(panel(page, 'Juan')).toHaveCount(0)

  // Cuando toco "Deshacer"
  await page.getByRole('button', { name: 'Deshacer gol de Juan' }).click()

  // Entonces Juan pierde el gol y Pedro la asistencia
  await esperarMarcador(page, 0, 0)
  await expect(boton(page, 'Juan', 'A')).toHaveAccessibleName('Juan')
  await expect
    .poll(async () => (await eventosEnLaNube(page, grupoId)).map((e) => e.tipo).sort(), { timeout: 15_000 })
    .toEqual(['asistencia', 'deshacer', 'gol'])
})

test('deshacer dos veces y nada para deshacer', async ({ page }) => {
  // Dado que van goles de Juan y después de Pedro
  await empezarPartido(page, 'Deshacer dos', { Juan: 'A', Pedro: 'B' })
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled()
  await boton(page, 'Juan', 'A').click()
  await boton(page, 'Pedro', 'B').click()
  await esperarMarcador(page, 1, 1)

  // Cuando toco "Deshacer" dos veces
  await page.getByRole('button', { name: 'Deshacer gol de Pedro' }).click()
  await page.getByRole('button', { name: 'Deshacer gol de Juan' }).click()

  // Entonces se anulan los dos y el marcador vuelve al de antes de ambos
  await esperarMarcador(page, 0, 0)
  // Y con 0–0 el botón "Deshacer" está deshabilitado
  await expect(page.getByRole('button', { name: 'Deshacer' })).toBeDisabled()
})

test('Pedro asiste a Juan', async ({ page }) => {
  // Dado que acabo de tocar el botón de Juan y el gol ya se registró
  const { grupoId } = await empezarPartido(page, 'Asistencia', { Juan: 'A', Pedro: 'A', Tincho: 'A', Nico: 'B' })
  await boton(page, 'Juan', 'A').click()
  await esperarMarcador(page, 1, 0)

  // Y aparecen los compañeros de equipo de Juan y un botón "Sin asistencia"
  const p = panel(page, 'Juan')
  await expect(p.getByRole('button', { name: 'Sin asistencia' })).toBeVisible()
  await expect(p.getByRole('button', { name: /^Tincho/ })).toBeVisible()
  // (solo compañeros de equipo: ni Nico ni el propio Juan)
  await expect(p.getByRole('button', { name: /^Nico/ })).toHaveCount(0)
  await expect(p.getByRole('button', { name: /^Juan/ })).toHaveCount(0)

  // Cuando toco a Pedro
  await p.getByRole('button', { name: /^Pedro/ }).click()

  // Entonces Pedro suma una asistencia y la pantalla vuelve al marcador
  await expect(p).toHaveCount(0)
  await expect(boton(page, 'Juan', 'A')).toHaveAccessibleName('Juan · 1')
  await expect
    .poll(async () => (await eventosEnLaNube(page, grupoId)).map((e) => e.tipo), { timeout: 15_000 })
    .toEqual(['gol', 'asistencia'])
})

test('nadie elige asistidor', async ({ page }) => {
  await page.clock.install()
  // Dado que acabo de registrar un gol
  await empezarPartido(page, 'Sin elegir', { Juan: 'A', Pedro: 'A', Nico: 'B' })
  await boton(page, 'Juan', 'A').click()
  await expect(panel(page, 'Juan')).toBeVisible()

  // Cuando pasan 5 segundos sin tocar nada
  await page.clock.fastForward(5100)

  // Entonces el gol queda sin asistencia y la pantalla vuelve al marcador
  await expect(panel(page, 'Juan')).toHaveCount(0)
  await expect(boton(page, 'Juan', 'A')).toHaveAccessibleName('Juan · 1')
  await esperarMarcador(page, 1, 0)
})
