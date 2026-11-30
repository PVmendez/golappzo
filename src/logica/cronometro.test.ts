// US-06 (#6) Ver el marcador desde la cancha: cronómetro "Faltan MM:SS" en cuenta regresiva,
// sin pausa, calculado siempre desde `empezadoEn`; al llegar a cero, "¡Tiempo!".
//
// Interfaz nueva que asumen estos tests (src/logica/cronometro.ts):
//   textoCronometro(ms: number): string  →  "Faltan 35:00" o, con 0 ms, "¡Tiempo!".
//   tiempoCumplido(p: Pick<Partido, 'duracionMin' | 'empezadoEn'>, ahora: number): boolean
// msRestantes y formatoMinutosSegundos ya existen (US-03).
import { describe, expect, it } from 'vitest'
import { formatoMinutosSegundos, msRestantes, textoCronometro, tiempoCumplido } from './cronometro'

const MIN = 60_000
const VEINTE = new Date(2026, 11, 1, 20, 0, 0).getTime()
const partido = { duracionMin: 60, empezadoEn: VEINTE }

describe('cronómetro (US-06)', () => {
  it('cronómetro tras cerrar la app', () => {
    // Dado que empecé el partido a las 20:00 y cerré la app
    // Cuando la vuelvo a abrir a las 20:25
    const ahora = new Date(2026, 11, 1, 20, 25, 0).getTime()
    // Entonces el cronómetro dice "Faltan 35:00"
    expect(textoCronometro(msRestantes(partido, ahora))).toBe('Faltan 35:00')
  })

  it('fin del tiempo', () => {
    // Cuando se cumplen 60 minutos de juego
    const ahora = VEINTE + 60 * MIN
    // Entonces el cronómetro muestra "¡Tiempo!"
    expect(msRestantes(partido, ahora)).toBe(0)
    expect(textoCronometro(msRestantes(partido, ahora))).toBe('¡Tiempo!')
    expect(tiempoCumplido(partido, ahora)).toBe(true)
  })

  it('después de los 60 minutos se queda en "¡Tiempo!" (no cuenta en negativo)', () => {
    const ahora = VEINTE + 75 * MIN
    expect(textoCronometro(msRestantes(partido, ahora))).toBe('¡Tiempo!')
    expect(tiempoCumplido(partido, ahora)).toBe(true)
  })

  it('al empezar dice "Faltan 60:00" y un segundo después "Faltan 59:59"', () => {
    expect(textoCronometro(msRestantes(partido, VEINTE))).toBe('Faltan 60:00')
    expect(textoCronometro(msRestantes(partido, VEINTE + 1000))).toBe('Faltan 59:59')
    expect(tiempoCumplido(partido, VEINTE)).toBe(false)
  })

  it('en el último segundo todavía dice "Faltan 00:01", no "¡Tiempo!"', () => {
    expect(textoCronometro(msRestantes(partido, VEINTE + 60 * MIN - 400))).toBe('Faltan 00:01')
    expect(tiempoCumplido(partido, VEINTE + 60 * MIN - 1)).toBe(false)
  })

  it('formato MM:SS con ceros a la izquierda', () => {
    expect(formatoMinutosSegundos(36 * MIN + 19_000)).toBe('36:19')
    expect(formatoMinutosSegundos(9_000)).toBe('00:09')
  })
})
