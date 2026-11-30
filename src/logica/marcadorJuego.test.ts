import { describe, expect, it } from 'vitest'
import { tamanoGolesBloque } from './marcadorJuego'

describe('tamanoGolesBloque', () => {
  it('usa el alto del bloque con un dígito y se achica a lo ancho con dos', () => {
    expect(tamanoGolesBloque(0, 1)).toBe('min(96cqh, 165cqw)')
    expect(tamanoGolesBloque(10, 3)).toBe('min(96cqh, 82cqw)')
    expect(tamanoGolesBloque(3, 10)).toBe('min(96cqh, 82cqw)')
  })
})
