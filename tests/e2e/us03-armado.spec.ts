// US-03 (#3) Armar los dos equipos de hoy y US-02 (#2) Sumar a un invitado en segundos.
// Corre contra `npm run dev` (Vite + Worker + D1 local). Antes: `npm run db:migrate:local`.
import { expect, test, type Locator, type Page } from '@playwright/test'

const DOCE = ['Pablo', 'Juan', 'Tincho', 'Nico', 'Lucho', 'Fede', 'Santi', 'Gonza', 'Mati', 'Rodri', 'Facu', 'Ezequiel']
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

async function abrirArmado(page: Page, grupoId: string) {
  await page.goto(`/g/${grupoId}`)
  await page.getByRole('link', { name: 'Armar partido' }).or(page.getByRole('button', { name: 'Armar partido' })).click()
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}/armar$`))
  await expect(page.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
}

function casilla(page: Page, nombre: string): Locator {
  return page.getByRole('checkbox', { name: new RegExp(`^${escapar(nombre)}( Invitado)?$`) })
}

function fila(page: Page, nombre: string): Locator {
  return page.getByRole('listitem').filter({ has: casilla(page, nombre) })
}

async function asignar(page: Page, nombre: string, equipo: 'A' | 'B') {
  const c = casilla(page, nombre)
  if (!(await c.isChecked())) await c.check()
  await fila(page, nombre).getByRole('button', { name: new RegExp(`^(Equipo )?${equipo}$`) }).click()
}

async function armar(page: Page, nombres: string[], enA: number) {
  for (const [i, n] of nombres.entries()) await asignar(page, n, i < enA ? 'A' : 'B')
}

function columna(page: Page, equipo: 'A' | 'B'): Locator {
  const nombre = `Equipo ${equipo}`
  return page.getByRole('group', { name: nombre }).or(page.getByRole('region', { name: nombre }))
}

async function nube(page: Page, grupoId: string) {
  const res = await page.request.get(`/api/grupos/${grupoId}`)
  if (!res.ok()) return { jugadores: [], partidos: [], partidoJugadores: [] }
  return (await res.json()) as {
    jugadores: { nombre: string; invitado: boolean }[]
    partidos: { id: string; cambioArqueroMin: number; formato: number }[]
    partidoJugadores: { partidoId: string; jugadorId: string; equipo: string }[]
  }
}

test('partido de 5 con 10 presentes', async ({ page }) => {
  // Dado que tengo 12 jugadores en el grupo y vinieron 10
  const grupoId = await crearGrupoCon(page, 'Armado F5', DOCE)
  await abrirArmado(page, grupoId)

  // Cuando marco los 10 presentes, elijo "Fútbol 5" y asigno 5 a cada equipo
  await page.getByRole('button', { name: 'Fútbol 5' }).click()
  await armar(page, DOCE.slice(0, 10), 5)
  await expect(page.getByText('Presentes: 10 · Equipo A: 5 · Equipo B: 5')).toBeVisible()

  // Entonces puedo tocar "Empezar partido"
  await page.getByRole('button', { name: 'Empezar partido' }).click()
  await expect(page).toHaveURL(RUTA_JUEGO)

  // Y la pantalla de juego muestra los 10 botones agrupados por color de equipo
  await expect(columna(page, 'A').getByRole('button')).toHaveCount(5)
  await expect(columna(page, 'B').getByRole('button')).toHaveCount(5)
  for (const n of DOCE.slice(0, 5)) await expect(columna(page, 'A').getByRole('button', { name: new RegExp(`^${n}\\b`) })).toBeVisible()
  for (const n of DOCE.slice(5, 10)) await expect(columna(page, 'B').getByRole('button', { name: new RegExp(`^${n}\\b`) })).toBeVisible()

  // Y el partido llega a la nube con sus 10 jugadores
  const partidoId = page.url().match(RUTA_JUEGO)![2]
  await expect.poll(async () => (await nube(page, grupoId)).partidoJugadores.filter((pj) => pj.partidoId === partidoId).length, { timeout: 15_000 }).toBe(10)
})

test('equipos desparejos', async ({ page }) => {
  // Dado que asigné 6 jugadores al Equipo A y 4 al B
  const grupoId = await crearGrupoCon(page, 'Desparejos', DOCE.slice(0, 10))
  await abrirArmado(page, grupoId)
  await armar(page, DOCE.slice(0, 10), 6)

  // Cuando toco "Empezar partido"
  await page.getByRole('button', { name: 'Empezar partido' }).click()

  // Entonces la app me avisa
  await expect(page.getByText('Los equipos tienen distinta cantidad (6 contra 4). ¿Empezar igual?')).toBeVisible()

  // Y si toco "Empezar igual" empieza el partido
  await page.getByRole('button', { name: 'Empezar igual' }).click()
  await expect(page).toHaveURL(RUTA_JUEGO)
  await expect(columna(page, 'A').getByRole('button')).toHaveCount(6)
  await expect(columna(page, 'B').getByRole('button')).toHaveCount(4)
})

test('intervalo de arquero configurado e intervalo por defecto', async ({ page }) => {
  // Dado que el grupo no tiene partidos anteriores
  const grupoId = await crearGrupoCon(page, 'Arquero', ['Juan', 'Pedro'])

  // Cuando abro "Armar partido"
  await abrirArmado(page, grupoId)

  // Entonces el cambio de arquero dice "6 min" y el formato es "Fútbol 5"
  await expect(page.getByText('6 min', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Fútbol 5' })).toHaveAttribute('aria-pressed', 'true')

  // Cuando pongo el cambio de arquero en 10 min y empiezo el partido
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Sumar un minuto' }).click()
  await expect(page.getByText('10 min', { exact: true })).toBeVisible()
  await armar(page, ['Juan', 'Pedro'], 1)
  await page.getByRole('button', { name: 'Empezar partido' }).click()
  await expect(page).toHaveURL(RUTA_JUEGO)

  // Entonces el partido queda guardado con cambio de arquero cada 10 minutos
  await expect.poll(async () => (await nube(page, grupoId)).partidos[0]?.cambioArqueroMin, { timeout: 15_000 }).toBe(10)
})

test('falta asignar equipo', async ({ page }) => {
  // Dado que marqué 10 presentes y 1 no tiene equipo
  const grupoId = await crearGrupoCon(page, 'Sin equipo', DOCE.slice(0, 10))
  await abrirArmado(page, grupoId)
  await armar(page, DOCE.slice(0, 9), 5)
  await casilla(page, DOCE[9]).check()

  // Entonces "Empezar partido" está deshabilitado y dice "Falta asignar equipo a 1 presente"
  await expect(page.getByRole('button', { name: 'Empezar partido' })).toBeDisabled()
  await expect(page.getByText('Falta asignar equipo a 1 presente')).toBeVisible()
})

test('no se arman dos partidos a la vez', async ({ page, browser, baseURL }) => {
  // Dado que hay un partido en curso en el grupo (empezado desde este celular)
  const grupoId = await crearGrupoCon(page, 'Uno a la vez', ['Juan', 'Pedro'])
  await abrirArmado(page, grupoId)
  await armar(page, ['Juan', 'Pedro'], 1)
  await page.getByRole('button', { name: 'Empezar partido' }).click()
  await expect(page).toHaveURL(RUTA_JUEGO)
  const partidoId = page.url().match(RUTA_JUEGO)![2]
  await expect.poll(async () => (await nube(page, grupoId)).partidos.length, { timeout: 15_000 }).toBe(1)

  // Cuando otro celular abre el hub
  const otro = await browser.newContext({ baseURL })
  const otraPagina = await otro.newPage()
  await otraPagina.goto(`/g/${grupoId}`)

  // Entonces no ve "Armar partido" sino "Ver partido"
  const ver = otraPagina.getByRole('link', { name: 'Ver partido' }).or(otraPagina.getByRole('button', { name: 'Ver partido' }))
  await expect(ver).toBeVisible()
  await expect(otraPagina.getByRole('link', { name: 'Armar partido' })).toHaveCount(0)
  await expect(otraPagina.getByText(/^Partido en curso · Faltan \d{1,2}:\d{2} · 0 – 0$/)).toBeVisible()

  // Y si abre "/armar" a mano, vuelve al hub
  await otraPagina.goto(`/g/${grupoId}/armar`)
  await expect(otraPagina).toHaveURL(new RegExp(`/g/${grupoId}$`))
  await otro.close()

  // Y este celular, yendo al hub desde otra pantalla, ve "Volver al partido"
  await page.goto(`/g/${grupoId}/jugadores`)
  await page.getByRole('link', { name: '‹ Volver' }).click()
  const volver = page.getByRole('link', { name: 'Volver al partido' }).or(page.getByRole('button', { name: 'Volver al partido' }))
  await expect(volver).toBeVisible()
  await volver.click()
  await expect(page).toHaveURL(new RegExp(`/partido/${partidoId}$`))
})

test('viene "el primo de Juan"', async ({ page }) => {
  // Dado que estoy armando el partido
  const grupoId = await crearGrupoCon(page, 'Con invitado', ['Juan', 'Pedro'])
  await abrirArmado(page, grupoId)

  // Cuando toco "+ Invitado" y escribo "Primo de Juan"
  await page.getByRole('button', { name: '+ Invitado' }).click()
  const campo = page.getByRole('textbox', { name: 'Nombre del invitado' })
  await expect(campo).toBeFocused()
  await campo.fill('Primo de Juan')
  await page.getByRole('button', { name: 'Agregar' }).click()

  // Entonces aparece en la lista de presentes, marcado como invitado, sin salir de la pantalla de armado
  await expect(casilla(page, 'Primo de Juan')).toBeChecked()
  await expect(fila(page, 'Primo de Juan').getByText('Invitado')).toBeVisible()
  await expect(page.getByRole('listitem').first()).toContainText('Primo de Juan')
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}/armar$`))
})

test('el invitado vuelve otra semana', async ({ page }) => {
  // Dado que "Primo de Juan" jugó un partido anterior
  const grupoId = await crearGrupoCon(page, 'Invitado vuelve', ['Juan', 'Pedro'])
  await abrirArmado(page, grupoId)
  await page.getByRole('button', { name: '+ Invitado' }).click()
  await page.getByRole('textbox', { name: 'Nombre del invitado' }).fill('Primo de Juan')
  await page.getByRole('button', { name: 'Agregar' }).click()
  await asignar(page, 'Primo de Juan', 'B')
  await asignar(page, 'Juan', 'A')
  await page.getByRole('button', { name: 'Empezar partido' }).click()
  await expect(page).toHaveURL(RUTA_JUEGO)
  // (el partido se cierra en la nube: US-07 todavía no existe, así que se cierra por sync)
  const partidoId = page.url().match(RUTA_JUEGO)![2]
  await page.evaluate(async (id) => {
    const req = indexedDB.open('golappzo')
    const base: IDBDatabase = await new Promise((ok, mal) => {
      req.onsuccess = () => ok(req.result)
      req.onerror = () => mal(req.error)
    })
    await new Promise<void>((ok, mal) => {
      const tx = base.transaction('partidos', 'readwrite')
      const store = tx.objectStore('partidos')
      const get = store.get(id)
      get.onsuccess = () => store.put({ ...get.result, terminadoEn: Date.now() })
      tx.oncomplete = () => ok()
      tx.onerror = () => mal(tx.error)
    })
    base.close()
  }, partidoId)

  // Cuando abro "Armar partido"
  await abrirArmado(page, grupoId)

  // Entonces aparece en "Invitados anteriores" y lo puedo marcar presente
  await expect(page.getByRole('heading', { name: 'Invitados anteriores' })).toBeVisible()
  await expect(casilla(page, 'Primo de Juan')).not.toBeChecked()
  await casilla(page, 'Primo de Juan').check()
  await expect(casilla(page, 'Primo de Juan')).toBeChecked()
})

test('invitado sin señal', async ({ page, context }) => {
  // Dado que no tengo internet (el grupo ya está en la nube y la app cargada)
  const grupoId = await crearGrupoCon(page, 'Invitado sin señal', ['Juan', 'Pedro', 'Tincho'])
  await expect.poll(async () => (await nube(page, grupoId)).jugadores.length, { timeout: 15_000 }).toBe(3)
  await abrirArmado(page, grupoId)
  await context.setOffline(true)

  // Cuando agrego un invitado y empiezo el partido
  await page.getByRole('button', { name: '+ Invitado' }).click()
  await page.getByRole('textbox', { name: 'Nombre del invitado' }).fill('Primo de Juan')
  await page.getByRole('button', { name: 'Agregar' }).click()
  await asignar(page, 'Primo de Juan', 'B')
  await armar(page, ['Juan', 'Pedro', 'Tincho'], 2)
  await page.getByRole('button', { name: 'Empezar partido' }).click()
  await expect(page).toHaveURL(RUTA_JUEGO)
  await expect(page.getByText(/Sin señal · \d+ sin subir/)).toBeVisible()

  // Entonces el invitado (y sus goles, US-04) se suben cuando vuelve la señal
  await context.setOffline(false)
  await expect.poll(async () => (await nube(page, grupoId)).partidos.length, { timeout: 20_000 }).toBe(1)
  const datos = await nube(page, grupoId)
  expect(datos.jugadores).toContainEqual(expect.objectContaining({ nombre: 'Primo de Juan', invitado: true }))
  expect(datos.partidoJugadores).toHaveLength(4)
})
