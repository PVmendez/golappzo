// Ganados y perdidos: textos y orden de la sección (src/logica/estadisticas.ts).
import { describe, expect, it } from 'vitest'
import { masGanador, ordenarPorResultados, textoGanadosDe, textoPorcentaje, tramosResultados } from './estadisticas'

const fila = (nombre: string, victorias: number, empates: number, derrotas: number) => {
  const pj = victorias + empates + derrotas
  return { jugadorId: nombre.toLowerCase(), nombre, pj, victorias, empates, derrotas, porcentajeVictorias: (victorias / pj) * 100 }
}

describe('ganados y perdidos', () => {
  it('redondea el % sin decimales', () => {
    expect(textoPorcentaje(200 / 3)).toBe('67')
    expect(textoPorcentaje(50)).toBe('50')
    expect(textoPorcentaje(0)).toBe('0')
    expect(textoPorcentaje(100)).toBe('100')
  })

  it('ordena por victorias, después %, después menos derrotas y después nombre', () => {
    const filas = [fila('Ana', 0, 0, 3), fila('Lucho', 1, 0, 0), fila('Juan', 3, 1, 2), fila('Beto', 0, 2, 0), fila('Tincho', 3, 0, 1)]
    expect(ordenarPorResultados(filas).map((f) => f.nombre)).toEqual(['Tincho', 'Juan', 'Lucho', 'Beto', 'Ana'])
    // No modifica lo que recibe
    expect(filas[0].nombre).toBe('Ana')
  })

  it('más ganador: el primero si ganó al menos un partido', () => {
    expect(masGanador([fila('Juan', 2, 0, 1)])?.nombre).toBe('Juan')
    expect(masGanador([fila('Juan', 0, 2, 1)])).toBeNull()
    expect(masGanador([])).toBeNull()
  })

  it('"5 ganados de 7" y "1 ganado de 1"', () => {
    expect(textoGanadosDe(5, 7)).toBe('5 ganados de 7')
    expect(textoGanadosDe(1, 1)).toBe('1 ganado de 1')
    expect(textoGanadosDe(0, 3)).toBe('0 ganados de 3')
  })

  it('tramos de la barra en proporción a los resultados', () => {
    expect(tramosResultados(fila('Juan', 2, 1, 1))).toEqual({ v: 50, e: 25, d: 25 })
    expect(tramosResultados({ nombre: 'X', pj: 0, victorias: 0, empates: 0, derrotas: 0, porcentajeVictorias: 0 })).toEqual({ v: 0, e: 0, d: 0 })
  })
})

describe('Mi perfil: total de ganados y perdidos', () => {
  it('suma V / E / D de cada grupo y toma como 0 los que no los traen (respuesta guardada vieja)', async () => {
    const { totalPerfil } = await import('./cuenta')
    const estrellas = { cantidad: 0, suma: 0 }
    const total = totalPerfil([
      { pj: 3, goles: 1, asistencias: 0, estrellas, victorias: 2, empates: 0, derrotas: 1 },
      { pj: 2, goles: 0, asistencias: 1, estrellas },
      { pj: 4, goles: 2, asistencias: 2, estrellas, victorias: 1, empates: 2, derrotas: 1 },
    ])
    expect(total).toMatchObject({ pj: 9, victorias: 3, empates: 2, derrotas: 2 })
  })
})
