// US-14 (#25) Tu jugador es uno solo para todos los grupos: capa de datos del cliente. Las rutas
// de cuenta responden lo armado en el test; el GET del grupo va a la "nube" (Worker real + D1 en
// memoria).
//
// Interfaz que asumen estos tests (módulo nuevo src/datos/jugadorGlobal.ts):
// - confirmarNombreJugador(nombre): Promise<string>  PUT /api/yo/nombre { nombreJugador } (JSON).
//     Devuelve el nombre guardado y actualiza `sesionActual().usuario.nombreJugador`.
//     Sin señal → SinConexionError; otro error → CuentaError.
// - entrarComoYo(grupoId): Promise<ResultadoYo>  POST /api/grupos/:id/yo. Cuerpo `{}`, o
//     `{ autoVincular: false }` si en este celular se desvinculó (desvincular de cuenta.ts) ese grupo.
//     ResultadoYo = { estado: 'vinculado' | 'auto' | 'elegir' | 'nuevo', jugadorId?, candidatos? }
//     con candidatos: { jugadorId, nombre }[]. Con vinculado/auto: elegirSoy(grupoId, jugadorId) y
//     `vinculoEn(grupoId)` lo devuelve (para verlo sin señal). Con elegir/nuevo no toca "Soy".
// - sumarme(grupoId): Promise<Id>  POST /api/grupos/:id/yo/sumarme {}. Con 200: descargarGrupo (el
//     jugador nuevo queda en IndexedDB), elegirSoy y vinculoEn. 409 { error: 'nombre_tomado' } →
//     NombreTomadoError (exportado de jugadorGlobal.ts). Sin señal → SinConexionError.
// - `Usuario` (shared/tipos.ts) suma `nombreJugador: string | null`.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id, Jugador } from '../../shared/tipos'
import { crearNube, fetchSinSenal, subirLote, type Nube } from '../../tests/unit/nube'
import { desvincular, sesionActual, SinConexionError, vinculoEn } from './cuenta'
import { db } from './db'
import { confirmarNombreJugador, entrarComoYo, NombreTomadoError, sumarme } from './jugadorGlobal'
import { registrarGrupo } from './misGrupos'
import { soyEn } from './soy'

const CLIENT_ID = '1234567890-prueba.apps.googleusercontent.com'
const VALENTINO = { id: '330248495921238986422', nombre: 'Valentino Rossi', foto: null, nombreJugador: 'Valentino' }
const FUTBOL = 'FutbolFutbolFutbol1234'
const ID_VALENTINO: Id = '00000000-0000-4000-8000-000000000001'
const ID_JUAN: Id = '00000000-0000-4000-8000-000000000002'
const ID_NUEVO: Id = '00000000-0000-4000-8000-000000000009'

interface Pedido {
  metodo: string
  ruta: string
  contentType: string | null
  cuerpo: unknown
}
type Manejador = (p: Pedido) => Response | Promise<Response>

let nube: Nube
let pedidos: Pedido[]

function conectar(canned: Record<string, Manejador>) {
  pedidos = []
  vi.stubGlobal('fetch', async (entrada: RequestInfo | URL, init?: RequestInit) => {
    const request = entrada instanceof Request ? entrada : new Request(new URL(String(entrada), 'http://localhost'), init)
    const url = new URL(request.url)
    const texto = request.method === 'GET' ? '' : await request.clone().text()
    const pedido = { metodo: request.method, ruta: url.pathname, contentType: request.headers.get('content-type'), cuerpo: texto ? JSON.parse(texto) : undefined }
    pedidos.push(pedido)
    const manejador = canned[`${request.method} ${url.pathname}`]
    if (manejador) return manejador(pedido)
    return nube.fetch(request)
  })
}

const ok = (datos: unknown) => () => Response.json(datos)
const conEstado = (status: number, datos: unknown = { error: 'x' }) => () => Response.json(datos, { status })

const jugador = (id: Id, nombre: string): Jugador => ({ id, grupoId: FUTBOL, nombre, invitado: false, creadoEn: 1_000 })

/** El grupo "Futbol" está en la nube con los jugadores dados. */
async function enLaNube(jugadores: Jugador[]) {
  const res = await subirLote(nube, FUTBOL, {
    grupo: { id: FUTBOL, nombre: 'Futbol', creadoEn: 500 },
    jugadores,
    partidos: [],
    partidoJugadores: [],
    eventos: [],
  })
  expect(res.status).toBe(200)
}

/** Sesión guardada de Valentino (como la deja entrarConGoogle). */
function conSesionGuardada(nombreJugador: string | null = 'Valentino') {
  localStorage.setItem('golappzo:sesion', JSON.stringify({ usuario: { ...VALENTINO, nombreJugador }, googleClientId: CLIENT_ID }))
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  nube = crearNube()
  conectar({})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('confirmarNombreJugador (US-14)', () => {
  it('elijo mi nombre de jugador una sola vez: manda el nombre como JSON y queda en la sesión guardada', async () => {
    // Dado que entré con Google por primera vez (sin nombre de jugador)
    conSesionGuardada(null)
    conectar({ 'PUT /api/yo/nombre': ({ cuerpo }) => Response.json({ nombreJugador: (cuerpo as { nombreJugador: string }).nombreJugador }) })
    // Cuando confirmo "Valentino"
    const guardado = await confirmarNombreJugador('Valentino')
    // Entonces la nube lo recibe y la sesión guardada lo tiene (no se vuelve a preguntar)
    expect(guardado).toBe('Valentino')
    expect(pedidos).toContainEqual({ metodo: 'PUT', ruta: '/api/yo/nombre', contentType: expect.stringContaining('application/json'), cuerpo: { nombreJugador: 'Valentino' } })
    expect(sesionActual().usuario).toMatchObject({ id: VALENTINO.id, nombreJugador: 'Valentino' })
  })

  it('sin señal tira SinConexionError y no cambia la sesión guardada', async () => {
    conSesionGuardada(null)
    vi.stubGlobal('fetch', fetchSinSenal)
    await expect(confirmarNombreJugador('Valentino')).rejects.toBeInstanceOf(SinConexionError)
    expect(sesionActual().usuario?.nombreJugador ?? null).toBeNull()
  })

  it('si la nube lo rechaza (400) tira y no cambia la sesión guardada', async () => {
    conSesionGuardada(null)
    conectar({ 'PUT /api/yo/nombre': conEstado(400) })
    await expect(confirmarNombreJugador('V'.repeat(25))).rejects.toThrow()
    expect(sesionActual().usuario?.nombreJugador ?? null).toBeNull()
  })
})

describe('entrarComoYo (US-14)', () => {
  beforeEach(async () => {
    conSesionGuardada()
    await enLaNube([jugador(ID_VALENTINO, 'Valentino'), jugador(ID_JUAN, 'Juan')])
    registrarGrupo({ id: FUTBOL, nombre: 'Futbol' })
    await db.grupos.put({ id: FUTBOL, nombre: 'Futbol', creadoEn: 500 })
    await db.jugadores.bulkPut([jugador(ID_VALENTINO, 'Valentino'), jugador(ID_JUAN, 'Juan')])
  })

  it('entro a un grupo donde ya estoy cargado: con auto queda "Soy Valentino" sin elegir nada', async () => {
    // Dado que el grupo tiene un "Valentino" sin cuenta y la nube me vincula sola
    conectar({ [`POST /api/grupos/${FUTBOL}/yo`]: ok({ estado: 'auto', jugadorId: ID_VALENTINO }) })
    // Cuando entro al grupo
    const r = await entrarComoYo(FUTBOL)
    // Entonces quedo como Valentino
    expect(r).toEqual({ estado: 'auto', jugadorId: ID_VALENTINO })
    expect(pedidos).toContainEqual({ metodo: 'POST', ruta: `/api/grupos/${FUTBOL}/yo`, contentType: expect.stringContaining('application/json'), cuerpo: {} })
    expect(soyEn(FUTBOL)).toBe(ID_VALENTINO)
    expect(vinculoEn(FUTBOL)?.jugadorId).toBe(ID_VALENTINO)
  })

  it('con vinculado también fija "Soy"', async () => {
    conectar({ [`POST /api/grupos/${FUTBOL}/yo`]: ok({ estado: 'vinculado', jugadorId: ID_JUAN }) })
    expect(await entrarComoYo(FUTBOL)).toEqual({ estado: 'vinculado', jugadorId: ID_JUAN })
    expect(soyEn(FUTBOL)).toBe(ID_JUAN)
  })

  it('con elegir devuelve los candidatos y no toca "Soy"', async () => {
    const candidatos = [
      { jugadorId: ID_VALENTINO, nombre: 'Valentino' },
      { jugadorId: ID_JUAN, nombre: 'valentino' },
    ]
    conectar({ [`POST /api/grupos/${FUTBOL}/yo`]: ok({ estado: 'elegir', candidatos }) })
    expect(await entrarComoYo(FUTBOL)).toEqual({ estado: 'elegir', candidatos })
    expect(soyEn(FUTBOL)).toBeNull()
  })

  it('entro a un grupo donde no estoy: con nuevo no toca "Soy" ni crea jugadores', async () => {
    conectar({ [`POST /api/grupos/${FUTBOL}/yo`]: ok({ estado: 'nuevo' }) })
    expect(await entrarComoYo(FUTBOL)).toEqual({ estado: 'nuevo' })
    expect(soyEn(FUTBOL)).toBeNull()
    expect(await db.jugadores.where('grupoId').equals(FUTBOL).count()).toBe(2)
    expect(pedidos.filter((p) => p.metodo !== 'GET').map((p) => p.ruta)).toEqual([`/api/grupos/${FUTBOL}/yo`])
  })

  it('después de "Desvincular" en este celular manda autoVincular: false', async () => {
    conectar({
      [`DELETE /api/grupos/${FUTBOL}/vinculo`]: ok({ ok: true }),
      [`POST /api/grupos/${FUTBOL}/yo`]: ok({ estado: 'elegir', candidatos: [{ jugadorId: ID_VALENTINO, nombre: 'Valentino' }] }),
    })
    await desvincular(FUTBOL)
    await entrarComoYo(FUTBOL)
    expect(pedidos).toContainEqual(expect.objectContaining({ metodo: 'POST', ruta: `/api/grupos/${FUTBOL}/yo`, cuerpo: { autoVincular: false } }))
    expect(soyEn(FUTBOL)).toBeNull()
  })

  it('sin señal tira SinConexionError y no toca "Soy"', async () => {
    vi.stubGlobal('fetch', fetchSinSenal)
    await expect(entrarComoYo(FUTBOL)).rejects.toBeInstanceOf(SinConexionError)
    expect(soyEn(FUTBOL)).toBeNull()
  })
})

describe('sumarme (US-14)', () => {
  beforeEach(async () => {
    conSesionGuardada()
    await enLaNube([jugador(ID_JUAN, 'Juan')])
    registrarGrupo({ id: FUTBOL, nombre: 'Futbol' })
    await db.grupos.put({ id: FUTBOL, nombre: 'Futbol', creadoEn: 500 })
    await db.jugadores.put(jugador(ID_JUAN, 'Juan'))
  })

  it('sumarme como Valentino: la nube crea el jugador, el celular lo baja y quedo como "Soy Valentino"', async () => {
    conectar({
      [`POST /api/grupos/${FUTBOL}/yo/sumarme`]: async () => {
        // La nube crea el habitual "Valentino" (acá lo simula otro lote)
        await enLaNube([jugador(ID_NUEVO, 'Valentino')])
        return Response.json({ jugadorId: ID_NUEVO })
      },
    })
    expect(await sumarme(FUTBOL)).toBe(ID_NUEVO)
    expect(pedidos).toContainEqual({ metodo: 'POST', ruta: `/api/grupos/${FUTBOL}/yo/sumarme`, contentType: expect.stringContaining('application/json'), cuerpo: {} })
    expect(await db.jugadores.get(ID_NUEVO)).toMatchObject({ nombre: 'Valentino', invitado: false })
    expect(soyEn(FUTBOL)).toBe(ID_NUEVO)
    expect(vinculoEn(FUTBOL)?.jugadorId).toBe(ID_NUEVO)
  })

  it('con el nombre tomado (409 nombre_tomado) tira NombreTomadoError y no toca "Soy"', async () => {
    conectar({ [`POST /api/grupos/${FUTBOL}/yo/sumarme`]: conEstado(409, { error: 'nombre_tomado' }) })
    await expect(sumarme(FUTBOL)).rejects.toBeInstanceOf(NombreTomadoError)
    expect(soyEn(FUTBOL)).toBeNull()
  })

  it('sin señal tira SinConexionError (no se encola)', async () => {
    vi.stubGlobal('fetch', fetchSinSenal)
    await expect(sumarme(FUTBOL)).rejects.toBeInstanceOf(SinConexionError)
    expect(await db.pendientes.count()).toBe(0)
  })
})
