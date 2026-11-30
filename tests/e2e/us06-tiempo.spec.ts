// US-06 (#6) Ver el marcador desde la cancha y US-10 (#10) Saber cuándo rotar al arquero.
// Corre contra `npm run dev` (Vite + Worker + D1 local). Antes: `npm run db:migrate:local`.
// El tiempo se maneja con `page.clock` (sin esperas reales).
// Roles y textos: ver la cabecera de src/pantallas/JuegoTiempo.test.tsx (cronómetro = role
// "timer" "Cronómetro"; contador de arquero = role "timer" "Próximo cambio de arquero";
// cartel con el texto "Cambio de arquero").
import { expect, test, type Locator, type Page } from '@playwright/test'

const RUTA_JUGADORES = /\/g\/([0-9A-Za-z]{22})\/jugadores$/
const RUTA_JUEGO = /\/g\/([0-9A-Za-z]{22})\/partido\/([0-9a-f-]{36})$/
const AVISO_WAKE_LOCK = 'Tu celular puede apagar la pantalla. Subí el tiempo de bloqueo.'
const VEINTE = new Date(2026, 11, 1, 20, 0, 0)
const MIN = 60_000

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

/** Crea el grupo, arma el partido (equipos: nombre → A/B) y entra al Juego. */
async function empezarPartido(page: Page, nombreGrupo: string, equipos: Record<string, 'A' | 'B'>) {
  const grupoId = await crearGrupoCon(page, nombreGrupo, Object.keys(equipos))
  await page.goto(`/g/${grupoId}`)
  await page.getByRole('link', { name: 'Armar partido' }).or(page.getByRole('button', { name: 'Armar partido' })).click()
  await expect(page.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
  // Paso 1 "Armar partido": presentes. Paso 2 "Equipos": A/B e "Iniciar partido".
  for (const nombre of Object.keys(equipos)) {
    const c = page.getByRole('checkbox', { name: new RegExp(`^${escapar(nombre)}( Invitado)?$`) })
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

const marcador = (page: Page) => page.getByRole('status', { name: 'Marcador' })
const cronometro = (page: Page) => page.getByRole('timer', { name: 'Cronómetro' })
const contadorArquero = (page: Page) => page.getByRole('timer', { name: 'Próximo cambio de arquero' })
const cartelArquero = (page: Page) => page.getByText('Cambio de arquero', { exact: true })

async function esperarMarcador(page: Page, a: number, b: number, timeout = 1000) {
  await expect(marcador(page)).toHaveText(new RegExp(`(^|\\D)${a}\\s*–\\s*${b}(\\D|$)`), { timeout })
}

/** `empezadoEn` del partido tal como quedó en la nube (espera a que suba). */
async function empezadoEnDeLaNube(page: Page, grupoId: string, partidoId: string): Promise<number> {
  let empezadoEn = 0
  await expect
    .poll(
      async () => {
        const res = await page.request.get(`/api/grupos/${grupoId}`)
        if (!res.ok()) return 0
        const datos = (await res.json()) as { partidos: { id: string; empezadoEn: number }[] }
        empezadoEn = datos.partidos.find((p) => p.id === partidoId)?.empezadoEn ?? 0
        return empezadoEn
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0)
  return empezadoEn
}

/**
 * Espías en la página: vibraciones (window.__vibraciones), Web Audio falso que cuenta
 * contextos, resume() y pitidos (window.__audio) y Wake Lock falso que cuenta pedidos
 * (window.__wakeLock). Con `wakeLock: false` el navegador no tiene Wake Lock.
 */
async function espiar(page: Page, { wakeLock = true } = {}) {
  await page.addInitScript((conWakeLock: boolean) => {
    const w = window as unknown as Record<string, unknown>
    const vibraciones: unknown[] = []
    w.__vibraciones = vibraciones
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      value: (patron: unknown) => {
        vibraciones.push(patron)
        return true
      },
    })

    const audio = { creados: 0, resumes: 0, pitidos: 0 }
    w.__audio = audio
    const param = () => ({
      value: 0,
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
      setTargetAtTime() {},
      cancelScheduledValues() {},
    })
    class AudioFalso {
      state = 'suspended'
      currentTime = 0
      destination = {}
      constructor() {
        audio.creados++
      }
      resume() {
        audio.resumes++
        this.state = 'running'
        return Promise.resolve()
      }
      close() {
        return Promise.resolve()
      }
      createOscillator() {
        return {
          type: 'sine',
          frequency: param(),
          detune: param(),
          connect: (n: unknown) => n,
          disconnect() {},
          start() {
            audio.pitidos++
          },
          stop() {},
          addEventListener() {},
          onended: null,
        }
      }
      createGain() {
        return { gain: param(), connect: (n: unknown) => n, disconnect() {} }
      }
    }
    w.AudioContext = AudioFalso
    w.webkitAudioContext = AudioFalso

    const wl = { pedidos: 0 }
    w.__wakeLock = wl
    Object.defineProperty(Navigator.prototype, 'wakeLock', {
      configurable: true,
      get: () =>
        conWakeLock
          ? {
              request: async () => {
                wl.pedidos++
                const candado = new EventTarget() as EventTarget & { released: boolean; type: string; release: () => Promise<void> }
                candado.released = false
                candado.type = 'screen'
                candado.release = async () => {
                  candado.released = true
                  candado.dispatchEvent(new Event('release'))
                }
                return candado
              },
            }
          : undefined,
    })
  }, wakeLock)
}

const espia = <T,>(page: Page, nombre: string) => page.evaluate((n) => (window as unknown as Record<string, T>)[n], nombre)

/** Color CSS (cualquier formato, también oklch) → [r, g, b] 0..255, vía canvas. */
async function contraste(page: Page, locator: Locator): Promise<number> {
  return locator.evaluate((el) => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 1
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    const rgba = (color: string) => {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = '#000'
      ctx.fillStyle = color
      ctx.fillRect(0, 0, 1, 1)
      return Array.from(ctx.getImageData(0, 0, 1, 1).data)
    }
    const alfa = (color: string) => {
      const m = color.match(/\/\s*([\d.]+%?)\s*\)$|rgba\([^)]*,\s*([\d.]+)\)$/)
      if (color === 'transparent') return 0
      if (!m) return 1
      const v = m[1] ?? m[2]
      return v.endsWith('%') ? parseFloat(v) / 100 : parseFloat(v)
    }
    let fondo: HTMLElement | null = el as HTMLElement
    let colorFondo = 'rgb(0, 0, 0)'
    while (fondo) {
      const bg = getComputedStyle(fondo).backgroundColor
      if (alfa(bg) > 0.99) {
        colorFondo = bg
        break
      }
      fondo = fondo.parentElement
    }
    const lum = ([r, g, b]: number[]) => {
      const c = [r, g, b].map((v) => {
        const s = v / 255
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
    }
    const l1 = lum(rgba(getComputedStyle(el).color))
    const l2 = lum(rgba(colorFondo))
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  })
}

async function tamanoLetra(locator: Locator): Promise<number> {
  return locator.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
}

const altoPantalla = (page: Page) => page.evaluate(() => window.innerHeight)

function seSolapan(a: { x: number; y: number; width: number; height: number }, b: typeof a) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

test('consulta desde el medio de la cancha', async ({ page }) => {
  await espiar(page)
  // Dado que el dispositivo está al costado, a mitad de cancha, y el partido está en curso
  await empezarPartido(page, 'Desde la cancha', { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
  await boton(page, 'Pedro', 'B').click()
  await page.getByRole('button', { name: 'Sin asistencia' }).click()
  await esperarMarcador(page, 0, 1)

  // Cuando miro la pantalla desde unos 15 metros
  const alto = await altoPantalla(page)
  const digitoA = marcador(page).getByText('0', { exact: true })
  const digitoB = marcador(page).getByText('1', { exact: true })

  // Entonces leo el resultado: dígitos de al menos 20% del alto, en negrita, contraste ≥ 7:1
  for (const digito of [digitoA, digitoB]) {
    await expect(digito).toBeInViewport()
    expect(await tamanoLetra(digito)).toBeGreaterThanOrEqual(alto * 0.2)
    expect(Number(await digito.evaluate((el) => getComputedStyle(el).fontWeight))).toBeGreaterThanOrEqual(700)
    expect(await contraste(page, digito)).toBeGreaterThanOrEqual(7)
  }
  // Y el cronómetro se lee: dígitos de al menos 5% del alto y contraste ≥ 7:1
  await expect(cronometro(page)).toHaveText(/^Faltan \d\d:\d\d$/)
  await expect(cronometro(page)).toBeInViewport()
  expect(await tamanoLetra(cronometro(page))).toBeGreaterThanOrEqual(alto * 0.05)
  expect(await contraste(page, cronometro(page))).toBeGreaterThanOrEqual(7)
  await expect(contadorArquero(page)).toHaveText(/^Arquero \d+:\d\d$/)

  // Y la pantalla no se apagó durante el partido (Wake Lock pedido, sin aviso)
  await expect.poll(() => espia<{ pedidos: number }>(page, '__wakeLock').then((w) => w.pedidos)).toBeGreaterThan(0)
  await expect(page.getByText(AVISO_WAKE_LOCK)).toHaveCount(0)
  // Y todo entra sin scroll
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight <= window.innerHeight)).toBe(true)
})

test('sin Wake Lock aparece el aviso una sola vez', async ({ page }) => {
  await espiar(page, { wakeLock: false })
  await empezarPartido(page, 'Sin Wake Lock', { Juan: 'A', Pedro: 'B' })
  await expect(page.getByText(AVISO_WAKE_LOCK)).toHaveCount(1)
  await expect(page.getByText(AVISO_WAKE_LOCK)).toBeVisible()
  // Y el Juego sigue funcionando
  await boton(page, 'Juan', 'A').click()
  await esperarMarcador(page, 1, 0)
})

test('cronómetro tras cerrar la app', async ({ page }) => {
  await espiar(page)
  // Dado que empecé el partido a las 20:00
  await page.clock.install({ time: VEINTE })
  const { grupoId, partidoId } = await empezarPartido(page, 'Cerré la app', { Juan: 'A', Pedro: 'B' })
  const empezadoEn = await empezadoEnDeLaNube(page, grupoId, partidoId)
  // Y cerré la app
  await page.goto('about:blank')

  // Cuando la vuelvo a abrir a las 20:25
  await page.clock.setFixedTime(empezadoEn + 25 * MIN)
  await page.goto('/')

  // Entonces entro directo al Juego
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}/partido/${partidoId}$`))
  // Y el cronómetro dice "Faltan 35:00"
  await expect(cronometro(page)).toHaveText('Faltan 35:00')
  // (y el arquero cuenta desde el inicio: el próximo cambio es en el minuto 30)
  await expect(contadorArquero(page)).toHaveText('Arquero 5:00')
})

test('cronómetro calculado desde el inicio', async ({ page }) => {
  await espiar(page)
  await page.clock.install({ time: VEINTE })
  const { grupoId, partidoId } = await empezarPartido(page, 'Arquero desde el inicio', { Juan: 'A', Pedro: 'B' })
  const empezadoEn = await empezadoEnDeLaNube(page, grupoId, partidoId)
  await page.goto('about:blank')

  // Dado que el partido empezó hace 13 minutos y reabro la app
  await page.clock.setFixedTime(empezadoEn + 13 * MIN)
  await page.goto(`/g/${grupoId}`)
  await expect(page).toHaveURL(new RegExp(`/g/${grupoId}/partido/${partidoId}$`))

  // Entonces "Arquero" muestra 5:00
  await expect(contadorArquero(page)).toHaveText('Arquero 5:00')
  await expect(cartelArquero(page)).toHaveCount(0)
})

test('alerta por defecto, cartel que no tapa los botones y fin del tiempo', async ({ page }) => {
  await espiar(page)
  await page.clock.install({ time: VEINTE })
  // Dado que empezó un partido de 60 minutos sin cambiar el intervalo de arquero (6 min)
  await empezarPartido(page, 'Arquero', { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' })
  // (tocar "Iniciar partido" desbloqueó el audio)
  expect((await espia<{ resumes: number; creados: number }>(page, '__audio')).creados).toBeGreaterThan(0)
  await expect(cartelArquero(page)).toHaveCount(0)

  // Cuando se cumplen 6 minutos de juego
  await page.clock.fastForward('06:00')

  // Entonces suena una alerta (tres pitidos) y la pantalla muestra "Cambio de arquero"
  await expect(cartelArquero(page)).toBeVisible()
  await expect.poll(() => espia<{ pitidos: number }>(page, '__audio').then((a) => a.pitidos)).toBe(3)
  expect(await espia<unknown[]>(page, '__vibraciones')).toContainEqual([300, 150, 300])

  // Y el cartel no tapa los botones de jugadores
  const cajaCartel = (await cartelArquero(page).boundingBox())!
  for (const equipo of ['A', 'B'] as const) {
    const cajaColumna = (await columna(page, equipo).boundingBox())!
    expect(seSolapan(cajaCartel, cajaColumna)).toBe(false)
  }
  await boton(page, 'Juan', 'A').click()
  await page.getByRole('button', { name: 'Sin asistencia' }).click()
  await esperarMarcador(page, 1, 0)

  // Y se va solo a los 10 s
  await page.clock.fastForward(10_500)
  await expect(cartelArquero(page)).toHaveCount(0)

  // Y se repite cada 6 minutos (minuto 12)
  await page.clock.fastForward('05:50')
  await expect(cartelArquero(page)).toBeVisible()
  await expect.poll(() => espia<{ pitidos: number }>(page, '__audio').then((a) => a.pitidos)).toBe(6)

  // Cuando se cumplen 60 minutos (alerta justo al terminar)
  await page.clock.fastForward('48:05')

  // Entonces el cronómetro muestra "¡Tiempo!", no aparece "Cambio de arquero" y suena una sola alerta
  await expect(cronometro(page)).toHaveText('¡Tiempo!')
  await expect(cartelArquero(page)).toHaveCount(0)
  await expect.poll(() => espia<{ pitidos: number }>(page, '__audio').then((a) => a.pitidos)).toBe(9)
  // Y puedo seguir registrando goles
  await boton(page, 'Pedro', 'B').click()
  await page.getByRole('button', { name: 'Sin asistencia' }).click()
  await esperarMarcador(page, 1, 1)
})

test('intervalo configurado', async ({ page }) => {
  await espiar(page)
  await page.clock.install({ time: VEINTE })
  // Dado que al armar el partido configuré el cambio de arquero cada 10 minutos
  const grupoId = await crearGrupoCon(page, 'Arquero cada 10', ['Juan', 'Pedro'])
  await page.goto(`/g/${grupoId}/armar`)
  await expect(page.getByRole('heading', { name: 'Armar partido' })).toBeVisible()
  const subir = page.getByRole('button', { name: 'Sumar un minuto' })
  await expect(page.getByText('6 min', { exact: true })).toBeVisible()
  for (let i = 0; i < 4; i++) await subir.click()
  await expect(page.getByText('10 min', { exact: true })).toBeVisible()
  for (const nombre of ['Juan', 'Pedro']) {
    const c = page.getByRole('checkbox', { name: new RegExp(`^${nombre}( Invitado)?$`) })
    if (!(await c.isChecked())) await c.check()
  }
  await page.getByRole('button', { name: 'Armar equipos' }).click()
  await expect(page.getByRole('heading', { name: 'Equipos' })).toBeVisible()
  for (const [nombre, equipo] of [
    ['Juan', 'A'],
    ['Pedro', 'B'],
  ] as const) {
    await page
      .getByRole('listitem')
      .filter({ has: page.getByText(nombre, { exact: true }) })
      .getByRole('button', { name: new RegExp(`^(Equipo )?${equipo}$`) })
      .click()
  }
  await page.getByRole('button', { name: 'Iniciar partido' }).click()
  await expect(page).toHaveURL(RUTA_JUEGO)
  await expect(contadorArquero(page)).toHaveText(/^Arquero (10:00|9:5\d)$/)

  // (en el minuto 6 no suena)
  await page.clock.fastForward('06:00')
  await expect(cartelArquero(page)).toHaveCount(0)

  // Cuando se cumplen 10 minutos de juego
  await page.clock.fastForward('04:00')

  // Entonces suena la alerta de cambio de arquero
  await expect(cartelArquero(page)).toBeVisible()
  await expect.poll(() => espia<{ pitidos: number }>(page, '__audio').then((a) => a.pitidos)).toBe(3)
})
