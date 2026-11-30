import { describe, expect, it } from 'vitest'
import { textoEstrellas, textoGoleadores, textoHistorial, unDecimal } from './estadisticas'

describe('formato de Estadísticas (US-08)', () => {
  it('un decimal con coma', () => {
    expect(unDecimal(0.75)).toBe('0,8')
    expect(unDecimal(1)).toBe('1,0')
    expect(unDecimal(1 / 3)).toBe('0,3')
    expect(unDecimal(10 / 3)).toBe('3,3')
    expect(unDecimal(0)).toBe('0,0')
  })

  it('estrellas: "—" sin puntuaciones', () => {
    expect(textoEstrellas(null)).toBe('—')
    expect(textoEstrellas(4.5)).toBe('4,5')
  })

  it('línea del historial', () => {
    expect(textoHistorial(new Date(2026, 11, 1, 20, 5).getTime(), 7, 5)).toBe('mar 1/12 · 7 – 5')
  })

  it('goleadores en el orden recibido, sin los que no hicieron', () => {
    const goles = [
      { nombre: 'Juan', goles: 3 },
      { nombre: 'Ana', goles: 1 },
      { nombre: 'Nico', goles: 0 },
    ]
    expect(textoGoleadores(goles)).toBe('Goles: Juan 3, Ana 1')
    expect(textoGoleadores([])).toBeNull()
  })
})
