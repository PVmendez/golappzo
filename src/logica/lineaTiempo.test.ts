import { describe, expect, it } from 'vitest'
import type { Evento } from '../../shared/tipos'
import { avanceArquero, posicionEnLinea, puntosLineaTiempo, textoLineaTiempo } from './lineaTiempo'

const MIN = 60_000
let n = 0
function ev(tipo: Evento['tipo'], minutoMs: number, extra: Partial<Evento> = {}): Evento {
  n += 1
  return {
    id: `e${n}`,
    partidoId: 'p',
    tipo,
    jugadorId: null,
    eventoRef: null,
    minutoMs,
    creadoEn: 1000 + n,
    ...extra,
  }
}

describe('puntosLineaTiempo', () => {
  it('un punto por gol vigente, en su minuto y con el color del equipo', () => {
    const g1 = ev('gol', 3 * MIN + 30_000, { jugadorId: 'juan' })
    const g2 = ev('gol', 11 * MIN, { jugadorId: 'pedro' })
    const asis = ev('asistencia', 11 * MIN, { jugadorId: 'tincho', eventoRef: g2.id })
    const puntos = puntosLineaTiempo([g1, g2, asis], { juan: 'A', pedro: 'B', tincho: 'B' }, 60)
    expect(puntos).toEqual([
      { id: g1.id, equipo: 'A', minuto: 4, posicion: (210 / 3600) * 100, conEtiqueta: true },
      { id: g2.id, equipo: 'B', minuto: 12, posicion: (11 / 60) * 100, conEtiqueta: true },
    ])
  })

  it('no dibuja los goles deshechos ni los de alguien que no está en el partido', () => {
    const g1 = ev('gol', MIN, { jugadorId: 'juan' })
    const g2 = ev('gol', 2 * MIN, { jugadorId: 'juan' })
    const des = ev('deshacer', 2 * MIN, { eventoRef: g2.id })
    const g3 = ev('gol', 3 * MIN, { jugadorId: 'fantasma' })
    expect(puntosLineaTiempo([g1, g2, des, g3], { juan: 'A' }, 60).map((p) => p.id)).toEqual([g1.id])
  })

  it('oculta la etiqueta de un gol pegado al anterior y deja en 100 los goles después del final', () => {
    const puntos = puntosLineaTiempo(
      [
        ev('gol', 10 * MIN, { jugadorId: 'a' }),
        ev('gol', 12 * MIN, { jugadorId: 'a' }),
        ev('gol', 16 * MIN, { jugadorId: 'a' }),
        ev('gol', 62 * MIN, { jugadorId: 'a' }),
      ],
      { a: 'A' },
      60,
    )
    expect(puntos.map((p) => p.conEtiqueta)).toEqual([true, false, true, true])
    expect(puntos[3].posicion).toBe(100)
  })
})

describe('posicionEnLinea', () => {
  it('va de 0 a 100 y nunca se sale', () => {
    expect(posicionEnLinea(30 * MIN, 60)).toBe(50)
    expect(posicionEnLinea(-5, 60)).toBe(0)
    expect(posicionEnLinea(90 * MIN, 60)).toBe(100)
    expect(posicionEnLinea(MIN, 0)).toBe(0)
  })
})

describe('textoLineaTiempo', () => {
  it('describe los goles para lectores de pantalla', () => {
    expect(textoLineaTiempo([])).toBe('Línea de tiempo: sin goles todavía')
    expect(
      textoLineaTiempo([
        { id: 'x', equipo: 'A', minuto: 4, posicion: 6, conEtiqueta: true },
        { id: 'y', equipo: 'B', minuto: 12, posicion: 18, conEtiqueta: true },
      ]),
    ).toBe("Línea de tiempo: 4' Equipo A, 12' Equipo B")
  })
})

describe('avanceArquero', () => {
  it('se llena hasta el próximo cambio', () => {
    expect(avanceArquero(6 * MIN, 6)).toBe(0)
    expect(avanceArquero(3 * MIN, 6)).toBe(0.5)
    expect(avanceArquero(0, 6)).toBe(1)
    expect(avanceArquero(MIN, 0)).toBe(0)
  })
})
