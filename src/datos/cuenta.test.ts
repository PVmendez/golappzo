// US-12 (#19) Cuenta de Google opcional: capa de datos del cliente (src/datos/cuenta.ts) con
// fetch global mockeado (no hay Google real).
//
// Interfaz que asumen estos tests (docs/arquitectura.md, US-12):
// - obtenerSesion(): Promise<RespuestaSesion>        GET /api/sesion. Actualiza el cache
//     `golappzo:sesion` en localStorage (lo borra si usuario es null). Sin red → SinConexionError.
// - entrarConGoogle(credencial): Promise<Usuario>    POST /api/sesion { credencial } (JSON). Guarda
//     el cache. 401/503 → tira (Error) sin guardar nada.
// - salir(): Promise<void>                           DELETE /api/sesion y borra el cache.
// - obtenerYo(): Promise<RespuestaYo | null>         GET /api/yo. Agrega los grupos a "Tus grupos"
//     (registrarGrupo) sin pisar el orden de uso de los que ya estaban. 401 → null y borra el cache.
// - vincularJugador(grupoId, jugadorId): Promise<void>  PUT /api/grupos/:id/vinculo. Al confirmar,
//     elegirSoy(grupoId, jugadorId). 409 → JugadorVinculadoError (no toca "Soy").
// - desvincular(grupoId): Promise<void>               DELETE /api/grupos/:id/vinculo ("Soy" queda).
// - cambiarVisibilidad(grupoId, publico): Promise<{ publico, idPublico }>  PUT .../visibilidad.
// - buscarPublicos(q): Promise<GrupoPublico[]>        GET /api/publicos?q=
// - obtenerPublico(idPublico): Promise<RespuestaGrupoPublico | null>  404 → null.
// - Errores tipados: JugadorVinculadoError, SinConexionError (fetch rechazado por red).
// - Hook useSesion(): { usuario, googleClientId } que arranca del cache (sin señal se ve el avatar)
//   y se refresca con la red.
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id } from '../../shared/tipos'
import {
  buscarPublicos,
  cambiarVisibilidad,
  desvincular,
  entrarConGoogle,
  JugadorVinculadoError,
  obtenerPublico,
  obtenerSesion,
  obtenerYo,
  salir,
  SinConexionError,
  useSesion,
  vincularJugador,
} from './cuenta'
import { listarMisGrupos, registrarGrupo } from './misGrupos'
import { elegirSoy, soyEn } from './soy'

const CLAVE_SESION = 'golappzo:sesion'
const CLIENT_ID = '1234567890-prueba.apps.googleusercontent.com'
const JUAN = { id: '110248495921238986420', nombre: 'Juan Pérez', foto: 'https://lh3.googleusercontent.com/a/juan' }
const JUEVES = 'JuevesJuevesJueves1234'
const OFICINA = 'OficinaOficinaOficina1'
const ID_JUAN: Id = '00000000-0000-4000-8000-000000000001'
const ID_TINCHO: Id = '00000000-0000-4000-8000-000000000003'

interface Pedido {
  metodo: string
  ruta: string
  busqueda: string
  contentType: string | null
  cuerpo: unknown
}

type Manejador = (p: Pedido) => Response | Promise<Response>

let pedidos: Pedido[]

/** Reemplaza el fetch global por uno que responde según "MÉTODO /ruta". */
function nubeFalsa(rutas: Record<string, Manejador>) {
  pedidos = []
  const f = vi.fn(async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const request = entrada instanceof Request ? entrada : new Request(new URL(String(entrada), 'http://localhost'), init)
    const url = new URL(request.url)
    const texto = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text()
    const pedido: Pedido = {
      metodo: request.method,
      ruta: url.pathname,
      busqueda: url.search,
      contentType: request.headers.get('content-type'),
      cuerpo: texto ? JSON.parse(texto) : undefined,
    }
    pedidos.push(pedido)
    const manejador = rutas[`${request.method} ${url.pathname}`]
    if (!manejador) return Response.json({ error: 'no encontrado' }, { status: 404 })
    return manejador(pedido)
  })
  vi.stubGlobal('fetch', f)
  return f
}

const sinSenal = () =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => {
      throw new TypeError('Failed to fetch')
    }),
  )

const ok = (datos: unknown) => () => Response.json(datos)
const conEstado = (status: number, datos: unknown = { error: 'x' }) => () => Response.json(datos, { status })

const grupoDeUsuario = (grupoId: Id, nombre: string, jugadorId: Id, jugadorNombre: string) => ({
  grupoId,
  nombre,
  publico: false,
  jugadorId,
  jugadorNombre,
  pj: 3,
  goles: 2,
  asistencias: 1,
  estrellas: { cantidad: 2, suma: 9 },
})

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('obtenerSesion / entrarConGoogle / salir (US-12)', () => {
  it('la app sigue andando sin cuenta: sin sesión devuelve usuario null y el client ID', async () => {
    nubeFalsa({ 'GET /api/sesion': ok({ usuario: null, googleClientId: CLIENT_ID }) })
    expect(await obtenerSesion()).toEqual({ usuario: null, googleClientId: CLIENT_ID })
    expect(localStorage.getItem(CLAVE_SESION)).toBeNull()
  })

  it('entrar con Google: manda el ID token como JSON, devuelve el usuario y lo guarda para verlo sin señal', async () => {
    // Dado que estoy en el inicio con señal
    nubeFalsa({ 'POST /api/sesion': ok({ usuario: JUAN }) })
    // Cuando Google me da la credencial
    const usuario = await entrarConGoogle('id-token-de-google')
    // Entonces la nube la recibe y vuelvo con mi nombre y foto
    expect(pedidos).toEqual([
      expect.objectContaining({ metodo: 'POST', ruta: '/api/sesion', cuerpo: { credencial: 'id-token-de-google' } }),
    ])
    expect(pedidos[0].contentType).toMatch(/application\/json/)
    expect(usuario).toEqual(JUAN)
    // Y queda en el cache local
    expect(localStorage.getItem(CLAVE_SESION)).toContain('Juan Pérez')
  })

  it('error al entrar (token rechazado): tira y no guarda sesión', async () => {
    nubeFalsa({ 'POST /api/sesion': conEstado(401, { error: 'token inválido' }) })
    await expect(entrarConGoogle('trucho')).rejects.toThrow()
    expect(localStorage.getItem(CLAVE_SESION)).toBeNull()
  })

  it('error al entrar (red caída en el medio): SinConexionError', async () => {
    sinSenal()
    await expect(entrarConGoogle('id-token')).rejects.toBeInstanceOf(SinConexionError)
  })

  it('obtenerSesion con sesión actualiza el cache; si la nube dice que no hay sesión lo borra (caso borde 22)', async () => {
    nubeFalsa({ 'GET /api/sesion': ok({ usuario: JUAN, googleClientId: CLIENT_ID }) })
    expect((await obtenerSesion()).usuario).toEqual(JUAN)
    expect(localStorage.getItem(CLAVE_SESION)).toContain('Juan Pérez')

    nubeFalsa({ 'GET /api/sesion': ok({ usuario: null, googleClientId: CLIENT_ID }) })
    expect((await obtenerSesion()).usuario).toBeNull()
    expect(localStorage.getItem(CLAVE_SESION)).toBeNull()
  })

  it('obtenerSesion sin señal tira SinConexionError y no borra el cache', async () => {
    nubeFalsa({ 'POST /api/sesion': ok({ usuario: JUAN }) })
    await entrarConGoogle('id-token')
    sinSenal()
    await expect(obtenerSesion()).rejects.toBeInstanceOf(SinConexionError)
    expect(localStorage.getItem(CLAVE_SESION)).toContain('Juan Pérez')
  })

  it('"Salir" borra la sesión en la nube y el cache, pero deja los grupos locales (caso borde 21)', async () => {
    nubeFalsa({ 'POST /api/sesion': ok({ usuario: JUAN }), 'DELETE /api/sesion': ok({ ok: true }) })
    registrarGrupo({ id: JUEVES, nombre: 'Los del jueves' })
    await entrarConGoogle('id-token')
    await salir()
    expect(pedidos.at(-1)).toMatchObject({ metodo: 'DELETE', ruta: '/api/sesion' })
    expect(localStorage.getItem(CLAVE_SESION)).toBeNull()
    expect(listarMisGrupos().map((g) => g.id)).toEqual([JUEVES])
  })
})

describe('useSesion (US-12)', () => {
  it('sin señal muestra el usuario guardado (el avatar se ve sin señal)', async () => {
    nubeFalsa({ 'POST /api/sesion': ok({ usuario: JUAN }) })
    await entrarConGoogle('id-token')
    sinSenal()
    const { result } = renderHook(() => useSesion())
    await waitFor(() => expect(result.current.usuario).toEqual(JUAN))
  })

  it('con señal se refresca: si la sesión venció (usuario null) deja de mostrar el usuario', async () => {
    nubeFalsa({ 'POST /api/sesion': ok({ usuario: JUAN }) })
    await entrarConGoogle('id-token')
    nubeFalsa({ 'GET /api/sesion': ok({ usuario: null, googleClientId: CLIENT_ID }) })
    const { result } = renderHook(() => useSesion())
    await waitFor(() => expect(result.current.googleClientId).toBe(CLIENT_ID))
    expect(result.current.usuario).toBeNull()
    expect(localStorage.getItem(CLAVE_SESION)).toBeNull()
  })
})

describe('obtenerYo (US-12)', () => {
  it('ver todos mis grupos en otro celular: los grupos vinculados se suman a "Tus grupos"', async () => {
    // Dado que vinculé mi jugador en "Los del jueves" y en "Fútbol de la oficina"
    nubeFalsa({
      'GET /api/yo': ok({
        usuario: JUAN,
        grupos: [
          grupoDeUsuario(JUEVES, 'Los del jueves', ID_JUAN, 'Juan'),
          grupoDeUsuario(OFICINA, 'Fútbol de la oficina', ID_TINCHO, 'Tincho'),
        ],
      }),
    })
    // Cuando entro con Google en un celular nuevo (sin grupos)
    const yo = await obtenerYo()
    // Entonces los dos grupos aparecen en "Tus grupos"
    expect(yo?.grupos).toHaveLength(2)
    expect(listarMisGrupos().map((g) => [g.id, g.nombre]).sort()).toEqual(
      [
        [JUEVES, 'Los del jueves'],
        [OFICINA, 'Fútbol de la oficina'],
      ].sort(),
    )
  })

  it('no pisa el orden de uso de los grupos que ya estaban en el celular', async () => {
    registrarGrupo({ id: JUEVES, nombre: 'Los del jueves' }, 1_000)
    registrarGrupo({ id: 'MartesMartesMartes1234', nombre: 'Martes' }, 2_000)
    nubeFalsa({ 'GET /api/yo': ok({ usuario: JUAN, grupos: [grupoDeUsuario(JUEVES, 'Los del jueves', ID_JUAN, 'Juan')] }) })
    await obtenerYo()
    const jueves = listarMisGrupos().find((g) => g.id === JUEVES)
    expect(jueves?.ultimoUso).toBe(1_000)
    expect(listarMisGrupos()[0].id).toBe('MartesMartesMartes1234')
  })

  it('con la sesión vencida (401) devuelve null y borra el cache', async () => {
    nubeFalsa({ 'POST /api/sesion': ok({ usuario: JUAN }), 'GET /api/yo': conEstado(401) })
    await entrarConGoogle('id-token')
    expect(await obtenerYo()).toBeNull()
    expect(localStorage.getItem(CLAVE_SESION)).toBeNull()
  })
})

describe('vincularJugador / desvincular (US-12)', () => {
  it('vincular mi cuenta con mi jugador: el celular queda como "Soy Juan" para puntuar', async () => {
    // Dado que entré con Google y abro el grupo "Los del jueves"
    nubeFalsa({ [`PUT /api/grupos/${JUEVES}/vinculo`]: ok({ jugadorId: ID_JUAN }) })
    // Cuando elijo "Juan"
    await vincularJugador(JUEVES, ID_JUAN)
    // Entonces la nube lo recibe
    expect(pedidos).toEqual([expect.objectContaining({ metodo: 'PUT', ruta: `/api/grupos/${JUEVES}/vinculo`, cuerpo: { jugadorId: ID_JUAN } })])
    expect(pedidos[0].contentType).toMatch(/application\/json/)
    // Y el celular queda como "Soy Juan"
    expect(soyEn(JUEVES)).toBe(ID_JUAN)
  })

  it('un jugador tiene una sola cuenta: 409 → JugadorVinculadoError y "Soy" no cambia', async () => {
    elegirSoy(JUEVES, ID_TINCHO)
    nubeFalsa({ [`PUT /api/grupos/${JUEVES}/vinculo`]: conEstado(409, { error: 'jugador_vinculado' }) })
    await expect(vincularJugador(JUEVES, ID_JUAN)).rejects.toBeInstanceOf(JugadorVinculadoError)
    expect(soyEn(JUEVES)).toBe(ID_TINCHO)
  })

  it('sin señal: SinConexionError y "Soy" no cambia', async () => {
    sinSenal()
    await expect(vincularJugador(JUEVES, ID_JUAN)).rejects.toBeInstanceOf(SinConexionError)
    expect(soyEn(JUEVES)).toBeNull()
  })

  it('"Desvincular" borra el vínculo en la nube y "Soy Juan" local queda como está', async () => {
    elegirSoy(JUEVES, ID_JUAN)
    nubeFalsa({ [`DELETE /api/grupos/${JUEVES}/vinculo`]: ok({ ok: true }) })
    await desvincular(JUEVES)
    expect(pedidos).toEqual([expect.objectContaining({ metodo: 'DELETE', ruta: `/api/grupos/${JUEVES}/vinculo` })])
    expect(soyEn(JUEVES)).toBe(ID_JUAN)
  })
})

describe('grupos públicos (US-12)', () => {
  it('cambiarVisibilidad manda { publico } y devuelve el idPublico', async () => {
    nubeFalsa({ [`PUT /api/grupos/${JUEVES}/visibilidad`]: ok({ publico: true, idPublico: 'PublicoPublicoPublico1' }) })
    expect(await cambiarVisibilidad(JUEVES, true)).toEqual({ publico: true, idPublico: 'PublicoPublicoPublico1' })
    expect(pedidos[0]).toMatchObject({ metodo: 'PUT', cuerpo: { publico: true } })
  })

  it('cambiarVisibilidad sin señal tira SinConexionError', async () => {
    sinSenal()
    await expect(cambiarVisibilidad(JUEVES, true)).rejects.toBeInstanceOf(SinConexionError)
  })

  it('buscarPublicos manda la búsqueda en ?q= y devuelve la lista', async () => {
    const lista = [{ idPublico: 'PublicoPublicoPublico1', nombre: 'Fútbol de los martes', jugadores: 12, partidos: 23, ultimoPartidoEn: 1 }]
    nubeFalsa({ 'GET /api/publicos': ok(lista) })
    expect(await buscarPublicos('futbol')).toEqual(lista)
    expect(new URLSearchParams(pedidos[0].busqueda).get('q')).toBe('futbol')
  })

  it('obtenerPublico: 404 (dejó de ser público) → null', async () => {
    nubeFalsa({})
    expect(await obtenerPublico('PublicoPublicoPublico1')).toBeNull()
  })

  it('obtenerPublico devuelve la tabla y el último partido', async () => {
    const detalle = { idPublico: 'PublicoPublicoPublico1', nombre: 'Fútbol de los martes', estadisticas: [], ultimoPartido: null }
    nubeFalsa({ 'GET /api/publicos/PublicoPublicoPublico1': ok(detalle) })
    expect(await obtenerPublico('PublicoPublicoPublico1')).toEqual(detalle)
  })

  it('buscarPublicos sin señal tira SinConexionError', async () => {
    sinSenal()
    await expect(buscarPublicos('')).rejects.toBeInstanceOf(SinConexionError)
  })
})
