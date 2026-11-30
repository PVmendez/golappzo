// US-01: el id del grupo es el secreto del link (22 caracteres base62 aleatorios).
// Vive en tests/unit porque vitest.config.ts no incluye shared/**.
import { describe, expect, it } from 'vitest'
import { nuevoId, nuevoIdGrupo } from '../../shared/ids'

describe('ids', () => {
  it('nuevoIdGrupo genera 22 caracteres base62', () => {
    const id = nuevoIdGrupo()
    expect(id).toMatch(/^[0-9A-Za-z]{22}$/)
  })

  it('nuevoIdGrupo no se repite (es imposible de adivinar)', () => {
    const ids = new Set(Array.from({ length: 2000 }, () => nuevoIdGrupo()))
    expect(ids.size).toBe(2000)
  })

  it('nuevoIdGrupo usa crypto.getRandomValues', () => {
    const original = crypto.getRandomValues.bind(crypto)
    let llamadas = 0
    const espia = <T extends ArrayBufferView | null>(arr: T): T => {
      llamadas++
      return original(arr as never) as T
    }
    Object.defineProperty(crypto, 'getRandomValues', { value: espia, configurable: true })
    try {
      nuevoIdGrupo()
    } finally {
      Object.defineProperty(crypto, 'getRandomValues', { value: original, configurable: true })
    }
    expect(llamadas).toBeGreaterThan(0)
  })

  it('nuevoId genera un UUID', () => {
    expect(nuevoId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    expect(nuevoId()).not.toBe(nuevoId())
  })
})
