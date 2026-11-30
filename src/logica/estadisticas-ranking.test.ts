import { describe, expect, it } from 'vitest'
import { largoBarra, liderGoleador, textoLider } from './estadisticas'

describe('liderGoleador', () => {
  it('es el primero de la tabla si hizo goles', () => {
    expect(liderGoleador([{ nombre: 'Juan', goles: 3, pj: 2 }, { nombre: 'Pedro', goles: 1, pj: 2 }])?.nombre).toBe('Juan')
    expect(liderGoleador([{ nombre: 'Juan', goles: 0, pj: 2 }])).toBeNull()
    expect(liderGoleador([])).toBeNull()
  })
})

describe('textoLider', () => {
  it('singular y plural', () => {
    expect(textoLider(1)).toBe('Goleador del grupo · 1 partido')
    expect(textoLider(4)).toBe('Goleador del grupo · 4 partidos')
  })
})

describe('largoBarra', () => {
  it('es proporcional al máximo', () => {
    expect(largoBarra(2, 4)).toBe(50)
    expect(largoBarra(4, 4)).toBe(100)
    expect(largoBarra(0, 4)).toBe(0)
    expect(largoBarra(3, 0)).toBe(0)
  })
})
