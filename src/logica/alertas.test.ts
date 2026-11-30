import { describe, expect, it } from 'vitest'
import { SIN_ALERTAS, revisarAlertas } from './alertas'

const MIN = 60_000
const p = { duracionMin: 60, cambioArqueroMin: 6, empezadoEn: 0 }

describe('revisarAlertas', () => {
  it('avisa cada cambio una sola vez', () => {
    const r1 = revisarAlertas(p, 6 * MIN, SIN_ALERTAS)
    expect(r1.cambio).toBe(6 * MIN)
    const r2 = revisarAlertas(p, 6 * MIN + 5000, r1.avisadas)
    expect(r2.cambio).toBeNull()
    expect(revisarAlertas(p, 12 * MIN, r2.avisadas).cambio).toBe(12 * MIN)
  })

  it('"¡Tiempo!" suena una vez y no si ya pasó hace más de 60 s', () => {
    const r = revisarAlertas(p, 60 * MIN + 1000, SIN_ALERTAS)
    expect(r.tiempo).toBe(true)
    expect(r.cambio).toBeNull()
    expect(revisarAlertas(p, 60 * MIN + 2000, r.avisadas).tiempo).toBe(false)
    const tarde = revisarAlertas(p, 75 * MIN, SIN_ALERTAS)
    expect(tarde.tiempo).toBe(false)
    expect(tarde.avisadas.tiempo).toBe(true)
  })
})
