// US-13 (#21) Lista de todos los grupos y código para los privados: capa de datos del cliente.
// La nube es el Worker real sobre un D1 en memoria (tests/unit/nube.ts) puesto como fetch global;
// para el 429 se arma la respuesta a mano.
//
// Interfaz que asumen estos tests (módulo nuevo src/datos/listaGrupos.ts):
// - listarGrupos(q: string): Promise<GrupoLista[]>    GET /api/grupos-lista?q=  (todos los grupos,
//     { idPublico, nombre, publico, jugadores, partidos, ultimoPartidoEn }).
// - entrarAGrupo(idPublico: string, codigo?: string): Promise<Id>   POST /api/grupos-lista/:id/entrar
//     { codigo? } → grupoId; después descargarGrupo(grupoId) + registrarGrupo (queda en "Mis grupos").
//     403 → CodigoIncorrectoError; 429 → DemasiadosIntentosError (con `reintentarEn`, epoch ms);
//     sin red → SinConexionError. Si falla no registra nada.
// - cambiarCodigo(grupoId: Id): Promise<string>       POST /api/grupos/:id/codigo (JSON `{}`) →
//     el código nuevo; lo guarda en infoGrupos (useInfoGrupo lo ve). Sin red → SinConexionError.
// - Errores exportados desde listaGrupos.ts: CodigoIncorrectoError, DemasiadosIntentosError,
//     SinConexionError (el mismo de cuenta.ts, re-exportado).
// - useInfoGrupo(grupoId) (cuenta.ts) suma `codigo: string | null` (null si nunca se bajó).
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { datosGrupo, sembrarGrupo, type GrupoSembrado } from '../../tests/unit/escenarios'
import { pedir } from '../../tests/unit/google'
import { crearNube, fetchSinSenal, type Nube } from '../../tests/unit/nube'
import { SinConexionError as SinConexionDeCuenta, useInfoGrupo } from './cuenta'
import { db } from './db'
import {
  cambiarCodigo,
  CodigoIncorrectoError,
  DemasiadosIntentosError,
  entrarAGrupo,
  listarGrupos,
  SinConexionError,
} from './listaGrupos'
import { listarMisGrupos } from './misGrupos'
import { descargarGrupo } from './sync'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

let nube: Nube
let martes: GrupoSembrado
let jueves: GrupoSembrado

async function infoEnLaNube(grupoId: string): Promise<{ codigo: string; idPublico: string }> {
  const info = (await (await pedir(nube, 'GET', `/api/grupos/${grupoId}`)).json()) as Json
  expect(info.codigo, 'GET /api/grupos/:id tiene que traer `codigo`').toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/)
  return info
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  martes = datosGrupo('MartesMartesMartes1234', 'Fútbol de los martes')
  jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves', new Date(2026, 10, 1, 20, 0).getTime())
  await sembrarGrupo(nube, martes)
  await sembrarGrupo(nube, jueves)
  expect((await pedir(nube, 'PUT', `/api/grupos/${jueves.grupo.id}/visibilidad`, { cuerpo: { publico: true } })).status).toBe(200)
  vi.stubGlobal('fetch', nube.fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('listarGrupos (US-13)', () => {
  it('ver todos los grupos: trae públicos y privados, y manda la búsqueda en ?q=', async () => {
    // Dado que estoy en "Buscar grupos" con señal
    // Cuando pido la lista sin filtro
    const todos = await listarGrupos('')
    // Entonces vienen los dos, el privado marcado
    expect(todos.map((g) => [g.nombre, g.publico])).toEqual([
      ['Fútbol de los martes', false],
      ['Los del jueves', true],
    ])
    // Y puedo buscar por nombre
    expect((await listarGrupos('futbol')).map((g) => g.nombre)).toEqual(['Fútbol de los martes'])
    const pedido = nube.pedidos.filter((p) => p.ruta === '/api/grupos-lista')
    expect(pedido).toHaveLength(2)
  })

  it('sin señal tira SinConexionError', async () => {
    vi.stubGlobal('fetch', fetchSinSenal)
    await expect(listarGrupos('')).rejects.toBeInstanceOf(SinConexionError)
  })

  it('SinConexionError es el mismo que el de cuenta.ts', () => {
    expect(SinConexionError).toBe(SinConexionDeCuenta)
  })
})

describe('entrarAGrupo (US-13)', () => {
  it('entrar a un grupo público: baja el grupo y queda en "Mis grupos"', async () => {
    // Dado el id público de un grupo público
    const { idPublico } = await infoEnLaNube(jueves.grupo.id)
    // Cuando entro sin código
    const grupoId = await entrarAGrupo(idPublico)
    // Entonces tengo el grupo en el celular, con sus jugadores
    expect(grupoId).toBe(jueves.grupo.id)
    expect((await db.grupos.get(grupoId))?.nombre).toBe('Los del jueves')
    expect(await db.jugadores.where('grupoId').equals(grupoId).count()).toBe(5)
    // Y queda primero en "Mis grupos"
    expect(listarMisGrupos()[0]).toMatchObject({ id: jueves.grupo.id, nombre: 'Los del jueves' })
  })

  it('entrar a un grupo privado con el código: con el código correcto entra y queda en "Mis grupos"', async () => {
    // Dado que "Fútbol de los martes" es privado
    const { idPublico, codigo } = await infoEnLaNube(martes.grupo.id)
    // Cuando pongo el código correcto (como lo escribe la gente: minúsculas y con espacio)
    const grupoId = await entrarAGrupo(idPublico, `${codigo.slice(0, 3).toLowerCase()} ${codigo.slice(3).toLowerCase()}`)
    // Entonces entro y queda en "Mis grupos"
    expect(grupoId).toBe(martes.grupo.id)
    expect((await db.grupos.get(grupoId))?.nombre).toBe('Fútbol de los martes')
    expect(listarMisGrupos().map((g) => g.id)).toEqual([martes.grupo.id])
    const pedido = nube.pedidos.find((p) => p.ruta === `/api/grupos-lista/${idPublico}/entrar`)
    expect(pedido).toMatchObject({ metodo: 'POST' })
  })

  it('código incorrecto: tira CodigoIncorrectoError y no entro', async () => {
    const { idPublico, codigo } = await infoEnLaNube(martes.grupo.id)
    // Cuando pongo un código incorrecto
    const error = await entrarAGrupo(idPublico, codigo === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ').catch((e: unknown) => e)
    // Entonces no entro: nada en el celular ni en "Mis grupos"
    expect(error).toBeInstanceOf(CodigoIncorrectoError)
    expect(await db.grupos.get(martes.grupo.id)).toBeUndefined()
    expect(listarMisGrupos()).toEqual([])
  })

  it('código incorrecto: después de varios intentos tira DemasiadosIntentosError con reintentarEn', async () => {
    const reintentarEn = Date.now() + 12 * 60_000
    vi.stubGlobal('fetch', async (entrada: RequestInfo | URL, init?: RequestInit) => {
      const request = entrada instanceof Request ? entrada : new Request(new URL(String(entrada), 'http://localhost'), init)
      if (new URL(request.url).pathname.endsWith('/entrar')) {
        return Response.json({ error: 'demasiados_intentos', reintentarEn }, { status: 429 })
      }
      return nube.fetch(request)
    })
    const error = await entrarAGrupo('MartesPublicoMartesPu1', 'K7P2QX').catch((e: unknown) => e)
    expect(error).toBeInstanceOf(DemasiadosIntentosError)
    expect((error as DemasiadosIntentosError).reintentarEn).toBe(reintentarEn)
    expect(listarMisGrupos()).toEqual([])
  })

  it('sin señal tira SinConexionError (entrar no se encola)', async () => {
    vi.stubGlobal('fetch', fetchSinSenal)
    await expect(entrarAGrupo('MartesPublicoMartesPu1', 'K7P2QX')).rejects.toBeInstanceOf(SinConexionError)
    expect(listarMisGrupos()).toEqual([])
  })
})

describe('código en el celular (US-13)', () => {
  it('useInfoGrupo trae el código bajado con el grupo; null si nunca se bajó', async () => {
    const { result } = renderHook(() => useInfoGrupo(martes.grupo.id))
    await waitFor(() => expect(result.current).toBeDefined())
    expect(result.current!.codigo).toBeNull()

    expect(await descargarGrupo(martes.grupo.id)).toBe('ok')
    const { codigo } = await infoEnLaNube(martes.grupo.id)
    await waitFor(() => expect(result.current?.codigo).toBe(codigo))
  })

  it('ver y compartir el código: cambiarCodigo pide uno nuevo, lo devuelve y lo guarda en el celular', async () => {
    // Dado que estoy en un grupo (bajado al celular)
    expect(await descargarGrupo(martes.grupo.id)).toBe('ok')
    const viejo = (await infoEnLaNube(martes.grupo.id)).codigo
    const { result } = renderHook(() => useInfoGrupo(martes.grupo.id))
    await waitFor(() => expect(result.current?.codigo).toBe(viejo))

    // Cuando toco "Cambiar código"
    const nuevo = await cambiarCodigo(martes.grupo.id)

    // Entonces la nube tiene el nuevo y el celular también
    expect(nuevo).toMatch(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/)
    expect(nuevo).not.toBe(viejo)
    expect((await infoEnLaNube(martes.grupo.id)).codigo).toBe(nuevo)
    await waitFor(() => expect(result.current?.codigo).toBe(nuevo))
    expect(nube.pedidos).toContainEqual(expect.objectContaining({ metodo: 'POST', ruta: `/api/grupos/${martes.grupo.id}/codigo` }))
  })

  it('cambiarCodigo sin señal tira SinConexionError', async () => {
    vi.stubGlobal('fetch', fetchSinSenal)
    await expect(cambiarCodigo(martes.grupo.id)).rejects.toBeInstanceOf(SinConexionError)
  })
})
