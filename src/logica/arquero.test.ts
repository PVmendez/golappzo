// US-10 (#10) Saber cuándo rotar al arquero: lógica pura del contador "Arquero M:SS" y de la
// alerta "Cambio de arquero". Todo se calcula desde `empezadoEn` y `cambioArqueroMin`, sin
// temporizadores acumulados (spec US-10 y 0.5).
//
// Interfaz que asumen estos tests (src/logica/arquero.ts):
//   cambiosDeArquero(p: Pick<Partido, 'duracionMin' | 'cambioArqueroMin'>): number[]
//     ms desde el inicio de cada cambio: N, 2N, 3N… estrictamente menores que duracionMin.
//   proximoCambioMs(p: Pick<Partido, 'duracionMin' | 'cambioArqueroMin' | 'empezadoEn'>, ahora: number): number | null
//     ms que faltan para el próximo cambio; null si no quedan cambios antes del final.
//   cambioVigente(p: Pick<Partido, 'duracionMin' | 'cambioArqueroMin' | 'empezadoEn'>, ahora: number): number | null
//     ms desde el inicio del último cambio que pasó hace menos de 60 s (0 ≤ ahora − cambio < 60 000);
//     null si no hay. Sirve para mostrar la alerta al volver a la app (spec US-10).
//   VENTANA_CAMBIO_PERDIDO_MS = 60_000
//   textoArquero(ms: number): string  →  "Arquero 5:00" (M:SS, segundos redondeados hacia arriba).
import { describe, expect, it } from 'vitest'
import type { Partido } from '../../shared/tipos'
import { VENTANA_CAMBIO_PERDIDO_MS, cambioVigente, cambiosDeArquero, proximoCambioMs, textoArquero } from './arquero'

const MIN = 60_000
const SEG = 1000
const EMPEZADO = Date.UTC(2026, 11, 1, 23, 0, 0) // 20:00 en Buenos Aires

function partido(extra: Partial<Pick<Partido, 'duracionMin' | 'cambioArqueroMin'>> = {}) {
  return { duracionMin: 60, cambioArqueroMin: 6, empezadoEn: EMPEZADO, ...extra }
}

/** Instante a `min` minutos y `seg` segundos de juego. */
const a = (min: number, seg = 0) => EMPEZADO + min * MIN + seg * SEG

describe('cambiosDeArquero', () => {
  it('alerta por defecto: cada 6 minutos hasta el final, sin el minuto 60', () => {
    // Dado que empezó un partido de 60 minutos sin cambiar el intervalo de arquero (6 min)
    const p = partido()
    // Entonces los cambios son en los minutos 6, 12, … 54 (el 60 no: solo "¡Tiempo!")
    expect(cambiosDeArquero(p)).toEqual([6, 12, 18, 24, 30, 36, 42, 48, 54].map((m) => m * MIN))
  })

  it('intervalo configurado: cada 10 minutos', () => {
    // Dado que al armar el partido configuré el cambio de arquero cada 10 minutos
    expect(cambiosDeArquero(partido({ cambioArqueroMin: 10 }))).toEqual([10, 20, 30, 40, 50].map((m) => m * MIN))
  })

  it('alerta justo al terminar: con 6, 10, 12, 15, 20 o 30 min no hay cambio en el minuto 60', () => {
    for (const n of [1, 6, 10, 12, 15, 20, 30]) {
      const cambios = cambiosDeArquero(partido({ cambioArqueroMin: n }))
      expect(cambios).not.toContain(60 * MIN)
      expect(Math.max(...cambios)).toBeLessThan(60 * MIN)
    }
  })

  it('intervalo que no divide 60 (7 min): el último cambio es el 56', () => {
    expect(cambiosDeArquero(partido({ cambioArqueroMin: 7 }))).toEqual([7, 14, 21, 28, 35, 42, 49, 56].map((m) => m * MIN))
  })

  it('intervalo de 1 min: 59 cambios', () => {
    expect(cambiosDeArquero(partido({ cambioArqueroMin: 1 }))).toHaveLength(59)
  })

  it('intervalo de 30 min: un solo cambio, en el 30', () => {
    expect(cambiosDeArquero(partido({ cambioArqueroMin: 30 }))).toEqual([30 * MIN])
  })
})

describe('proximoCambioMs', () => {
  it('cronómetro calculado desde el inicio', () => {
    // Dado que el partido empezó hace 13 minutos y reabro la app
    const p = partido()
    // Entonces "Arquero" muestra 5:00 y la próxima alerta suena al minuto 18
    expect(proximoCambioMs(p, a(13))).toBe(5 * MIN)
    expect(textoArquero(proximoCambioMs(p, a(13))!)).toBe('Arquero 5:00')
    expect(a(13) + proximoCambioMs(p, a(13))!).toBe(a(18))
  })

  it('al empezar falta un intervalo entero', () => {
    expect(proximoCambioMs(partido(), a(0))).toBe(6 * MIN)
    expect(proximoCambioMs(partido({ cambioArqueroMin: 10 }), a(0))).toBe(10 * MIN)
  })

  it('justo en un cambio ya cuenta hacia el siguiente', () => {
    expect(proximoCambioMs(partido(), a(6))).toBe(6 * MIN)
    expect(proximoCambioMs(partido(), a(5, 59))).toBe(1 * SEG)
  })

  it('después del último cambio (min 54 con intervalo 6) no hay próximo: el 60 es "¡Tiempo!"', () => {
    expect(proximoCambioMs(partido(), a(54))).toBeNull()
    expect(proximoCambioMs(partido(), a(57, 30))).toBeNull()
    expect(proximoCambioMs(partido(), a(75))).toBeNull()
  })

  it('no se pausa: solo depende de empezadoEn y de ahora', () => {
    // Dos lecturas al mismo instante dan lo mismo aunque entre medio se haya "cerrado la app".
    expect(proximoCambioMs(partido(), a(40, 15))).toBe(proximoCambioMs(partido(), a(40, 15)))
    expect(proximoCambioMs(partido(), a(40, 15))).toBe(1 * MIN + 45 * SEG)
  })
})

describe('cambioVigente', () => {
  it('justo al cumplirse 6 minutos hay un cambio vigente', () => {
    expect(cambioVigente(partido(), a(6))).toBe(6 * MIN)
  })

  it('antes del primer cambio no hay', () => {
    expect(cambioVigente(partido(), a(0))).toBeNull()
    expect(cambioVigente(partido(), a(5, 59))).toBeNull()
  })

  it('app cerrada: el cambio de hace 30 s sigue vigente (se muestra al volver)', () => {
    expect(cambioVigente(partido(), a(12, 30))).toBe(12 * MIN)
  })

  it('app cerrada: un cambio de hace 60 s o más se omite', () => {
    expect(VENTANA_CAMBIO_PERDIDO_MS).toBe(60_000)
    expect(cambioVigente(partido(), a(12, 59))).toBe(12 * MIN)
    expect(cambioVigente(partido(), a(13))).toBeNull()
    expect(cambioVigente(partido(), a(15))).toBeNull()
  })

  it('alerta justo al terminar: en el minuto 60 no hay cambio vigente', () => {
    expect(cambioVigente(partido(), a(60))).toBeNull()
    expect(cambioVigente(partido(), a(60, 20))).toBeNull()
  })

  it('intervalo configurado de 10: en el minuto 6 no hay cambio, en el 10 sí', () => {
    const p = partido({ cambioArqueroMin: 10 })
    expect(cambioVigente(p, a(6))).toBeNull()
    expect(cambioVigente(p, a(10))).toBe(10 * MIN)
  })
})

describe('textoArquero', () => {
  it('formato M:SS sin cero a la izquierda en los minutos', () => {
    expect(textoArquero(5 * MIN)).toBe('Arquero 5:00')
    expect(textoArquero(2 * MIN + 19 * SEG)).toBe('Arquero 2:19')
    expect(textoArquero(10 * MIN)).toBe('Arquero 10:00')
    expect(textoArquero(9 * SEG)).toBe('Arquero 0:09')
  })

  it('redondea los segundos hacia arriba, como el cronómetro', () => {
    expect(textoArquero(2 * MIN + 18 * SEG + 400)).toBe('Arquero 2:19')
    expect(textoArquero(400)).toBe('Arquero 0:01')
  })
})
