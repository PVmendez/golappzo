// US-11 (#12): "¿Quién sos?" se recuerda en el celular (spec 0.2):
// localStorage `golappzo:soy:<grupoId>` = jugadorId. Estado local, no se sincroniza.
//
// Interfaz esperada (src/datos/soy.ts):
//   claveSoy(grupoId: Id): string                 // 'golappzo:soy:<grupoId>'
//   soyEn(grupoId: Id): Id | null                 // quién es el dueño del celular en ese grupo
//   elegirSoy(grupoId: Id, jugadorId: Id): void   // nunca tira; si localStorage falla, recuerda en memoria
//   useSoy(grupoId: Id | undefined): Id | null    // reactivo (cambia al elegir)
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { claveSoy, elegirSoy, soyEn, useSoy } from './soy'

const MARTES = 'MartesMartesMartes1234'
const JUEVES = 'JuevesJuevesJueves1234'

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('quién soy en este celular (US-11)', () => {
  it('se recuerda quién soy: elegir "Juan" lo guarda en golappzo:soy:<grupoId>', () => {
    // Dado que no elegí a nadie
    expect(soyEn(MARTES)).toBeNull()
    // Cuando elijo a Juan
    elegirSoy(MARTES, 'id-juan')
    // Entonces queda recordado en el celular
    expect(claveSoy(MARTES)).toBe(`golappzo:soy:${MARTES}`)
    expect(localStorage.getItem(`golappzo:soy:${MARTES}`)).toBe('id-juan')
    expect(soyEn(MARTES)).toBe('id-juan')
  })

  it('es por grupo: en otro grupo puedo ser otro', () => {
    elegirSoy(MARTES, 'id-juan')
    expect(soyEn(JUEVES)).toBeNull()
    elegirSoy(JUEVES, 'id-juancito')
    expect(soyEn(MARTES)).toBe('id-juan')
    expect(soyEn(JUEVES)).toBe('id-juancito')
  })

  it('"Cambiar": elegir otro reemplaza al anterior', () => {
    elegirSoy(MARTES, 'id-juan')
    elegirSoy(MARTES, 'id-pedro')
    expect(soyEn(MARTES)).toBe('id-pedro')
  })

  it('si localStorage falla no tira y lo recuerda mientras la app está abierta', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('QuotaExceededError')
    })
    expect(() => elegirSoy(MARTES, 'id-juan')).not.toThrow()
    expect(soyEn(MARTES)).toBe('id-juan')
  })

  it('useSoy se actualiza al elegir', () => {
    const { result } = renderHook(() => useSoy(JUEVES))
    expect(result.current).toBeNull()
    act(() => elegirSoy(JUEVES, 'id-nico'))
    expect(result.current).toBe('id-nico')
  })
})
