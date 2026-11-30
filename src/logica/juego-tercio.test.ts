import { describe, expect, it } from 'vitest'
import { pelotitas, tamanoNombreTercio } from './juego'

describe('pelotitas', () => {
  it('una por gol hasta 3; con más, una sola con ×N', () => {
    expect(pelotitas(0)).toEqual({ cantidad: 0, multiplicador: null })
    expect(pelotitas(1)).toEqual({ cantidad: 1, multiplicador: null })
    expect(pelotitas(3)).toEqual({ cantidad: 3, multiplicador: null })
    expect(pelotitas(4)).toEqual({ cantidad: 1, multiplicador: 4 })
  })
})

describe('tamanoNombreTercio', () => {
  it('usa el ancho según la palabra más larga, con el alto como tope', () => {
    expect(tamanoNombreTercio('Ale')).toBe('clamp(1rem, min(70cqw, 6.5dvh), 4.5rem)')
    expect(tamanoNombreTercio('Juanma')).toBe('clamp(1rem, min(35cqw, 6.5dvh), 4.5rem)')
    expect(tamanoNombreTercio('Juan Cruz')).toBe('clamp(1rem, min(53cqw, 6.5dvh), 4.5rem)')
  })
})
