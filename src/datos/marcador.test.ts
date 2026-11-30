// Celular que marca (spec 0.2 y 0.6), lo que US-04/05/09 necesitan para decidir entre
// modo marcar y "Solo mirar":
// - Si localStorage falla (modo privado), el celular que empezó el partido sigue marcando
//   mientras la app esté abierta (respaldo en memoria). Si no, quedaría en "Solo mirar"
//   sin poder registrar goles de su propio partido.
// - useEsteCelularMarca(partidoId): boolean reactivo (se actualiza al marcar sin recargar).
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { esteCelularMarca, marcarEsteCelular, useEsteCelularMarca } from './marcador'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

function sinLocalStorage() {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('SecurityError')
  })
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError')
  })
}

describe('respaldo en memoria si localStorage falla', () => {
  it('sin localStorage (modo privado): el celular que empezó el partido sigue marcando mientras la app está abierta', () => {
    // Dado que el navegador no deja usar localStorage
    sinLocalStorage()
    // Cuando este celular empieza un partido
    expect(() => marcarEsteCelular('partido-modo-privado')).not.toThrow()
    // Entonces lo sigue marcando (no cae en "Solo mirar")
    expect(esteCelularMarca('partido-modo-privado')).toBe(true)
    // Y no marca otros partidos
    expect(esteCelularMarca('otro-partido')).toBe(false)
  })

  it('si solo falla la escritura, igual queda marcando', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    marcarEsteCelular('partido-cuota-llena')
    expect(esteCelularMarca('partido-cuota-llena')).toBe(true)
  })
})

describe('useEsteCelularMarca', () => {
  it('modo solo mirar: false si el partido lo marca otro celular', () => {
    const { result } = renderHook(() => useEsteCelularMarca('partido-de-otro'))
    expect(result.current).toBe(false)
  })

  it('true si este celular marca el partido', () => {
    localStorage.setItem('golappzo:marcador:partido-mio', '1')
    const { result } = renderHook(() => useEsteCelularMarca('partido-mio'))
    expect(result.current).toBe(true)
  })

  it('se actualiza solo cuando este celular pasa a marcar', () => {
    const { result } = renderHook(() => useEsteCelularMarca('partido-tomado'))
    expect(result.current).toBe(false)
    act(() => marcarEsteCelular('partido-tomado'))
    expect(result.current).toBe(true)
  })

  it('cambia con el partidoId', () => {
    localStorage.setItem('golappzo:marcador:p1', '1')
    const { result, rerender } = renderHook(({ id }) => useEsteCelularMarca(id), { initialProps: { id: 'p1' } })
    expect(result.current).toBe(true)
    rerender({ id: 'p2' })
    expect(result.current).toBe(false)
  })

  it('sin partidoId: false', () => {
    const { result } = renderHook(() => useEsteCelularMarca(undefined))
    expect(result.current).toBe(false)
  })
})
