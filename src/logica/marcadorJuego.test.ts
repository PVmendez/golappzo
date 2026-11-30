import { describe, expect, it } from 'vitest'
import { tamanoDigitosMarcador } from './marcadorJuego'

describe('tamanoDigitosMarcador', () => {
  it('se achica con dos dígitos', () => {
    expect(tamanoDigitosMarcador(0, 1)).toBe('min(100cqh, 46cqw)')
    expect(tamanoDigitosMarcador(10, 9)).toBe('min(100cqh, 35cqw)')
    expect(tamanoDigitosMarcador(10, 10)).toBe('min(100cqh, 28cqw)')
  })
})
