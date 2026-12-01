// US-12 (#19) Vincular mi cuenta con mi jugador: PUT/DELETE /api/grupos/:grupoId/vinculo y
// `vinculados` en GET /api/grupos/:grupoId. Worker real + D1 en memoria + Google falso.
//
// Interfaz que asumen estos tests (docs/arquitectura.md, US-12):
// - PUT /api/grupos/:grupoId/vinculo { jugadorId } → 401 sin sesión; 404 grupo o jugador no existe o
//   no es del grupo; 400 si es invitado; 409 { error: 'jugador_vinculado' } si es de otra cuenta.
//   Reemplaza el vínculo anterior de esa cuenta en ese grupo. 200 { jugadorId }.
// - DELETE /api/grupos/:grupoId/vinculo → 401 sin sesión; 200 siempre (idempotente).
// - D1: `vinculos` (usuario_id, grupo_id, jugador_id UNIQUE, creado_en), PK (usuario_id, grupo_id).
// - GET /api/grupos/:grupoId suma `publico: boolean` y `vinculados: Id[]` (sin decir de quién).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { datosGrupo, sembrarGrupo, type GrupoSembrado } from '../tests/unit/escenarios'
import { CLIENT_ID_PRUEBA, crearGoogleFalso, entrar, pedir, type GoogleFalso } from '../tests/unit/google'
import { crearNube, type Nube } from '../tests/unit/nube'

// Respuestas JSON de la API sin tipar (el contrato se verifica con los expect).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

const JUAN = { sub: '110248495921238986420', name: 'Juan Pérez' }
const ANA = { sub: '220248495921238986421', name: 'Ana Gómez' }

let google: GoogleFalso
let nube: Nube
let jueves: GrupoSembrado
let otro: GrupoSembrado
let deJuan: string
let deAna: string

const vinculo = (grupoId: string) => `/api/grupos/${grupoId}/vinculo`
const vinculos = () =>
  nube.d1.sqlite
    .prepare('SELECT usuario_id, grupo_id, jugador_id FROM vinculos ORDER BY usuario_id, grupo_id')
    .all()
    .map((f) => ({ ...(f as Record<string, unknown>) }))

beforeAll(async () => {
  google = await crearGoogleFalso()
})

beforeEach(async () => {
  nube = crearNube({ googleClientId: CLIENT_ID_PRUEBA })
  vi.stubGlobal('fetch', google.fetch)
  jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves')
  otro = datosGrupo('OtroGrupoOtroGrupo1234', 'Otro grupo')
  await sembrarGrupo(nube, jueves)
  await sembrarGrupo(nube, otro)
  deJuan = await entrar(nube, google, JUAN)
  deAna = await entrar(nube, google, ANA)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PUT /api/grupos/:grupoId/vinculo (US-12)', () => {
  it('vincular mi cuenta con mi jugador: "Juan" queda vinculado a mi cuenta', async () => {
    // Dado que entré con Google y abro el grupo "Los del jueves"
    // Cuando elijo "Juan"
    const res = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    // Entonces "Juan" queda vinculado a mi cuenta
    expect(res.status).toBe(200)
    expect(await res.json() as Json).toEqual({ jugadorId: jueves.id('Juan') })
    expect(vinculos()).toEqual([{ usuario_id: JUAN.sub, grupo_id: jueves.grupo.id, jugador_id: jueves.id('Juan') }])
  })

  it('sin sesión responde 401 y no vincula', async () => {
    const res = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cuerpo: { jugadorId: jueves.id('Juan') } })
    expect(res.status).toBe(401)
    expect(vinculos()).toEqual([])
  })

  it('un jugador tiene una sola cuenta: si "Juan" ya es de otra persona → 409 jugador_vinculado y no cambia nada', async () => {
    // Dado que "Juan" ya está vinculado a la cuenta de Ana y yo estaba vinculado como Tincho
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deAna, cuerpo: { jugadorId: jueves.id('Juan') } })
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Tincho') } })
    // Cuando intento vincular "Juan" a mi cuenta
    const res = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    // Entonces 409 y no cambia nada
    expect(res.status).toBe(409)
    expect(await res.json() as Json).toEqual({ error: 'jugador_vinculado' })
    expect(vinculos()).toEqual(
      [
        { usuario_id: ANA.sub, grupo_id: jueves.grupo.id, jugador_id: jueves.id('Juan') },
        { usuario_id: JUAN.sub, grupo_id: jueves.grupo.id, jugador_id: jueves.id('Tincho') },
      ].sort((a, b) => a.usuario_id.localeCompare(b.usuario_id)),
    )
  })

  it('volver a vincular el mismo jugador a mi cuenta es idempotente (200)', async () => {
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    const res = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    expect(res.status).toBe(200)
    expect(vinculos()).toHaveLength(1)
  })

  it('elegir otro jugador en el mismo grupo reemplaza el vínculo anterior (caso borde 13)', async () => {
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    const res = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Pedro') } })
    expect(res.status).toBe(200)
    expect(vinculos()).toEqual([{ usuario_id: JUAN.sub, grupo_id: jueves.grupo.id, jugador_id: jueves.id('Pedro') }])
    // Y Juan quedó libre para otra cuenta
    expect((await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deAna, cuerpo: { jugadorId: jueves.id('Juan') } })).status).toBe(200)
  })

  it('puedo estar vinculado en varios grupos a la vez (uno por grupo)', async () => {
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    await pedir(nube, 'PUT', vinculo(otro.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: otro.id('Nico') } })
    expect(vinculos()).toHaveLength(2)
  })

  it('los invitados no se vinculan → 400 (caso borde 12)', async () => {
    const res = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Primo') } })
    expect(res.status).toBe(400)
    expect(vinculos()).toEqual([])
  })

  it('un jugador de otro grupo, un jugador que no existe o un grupo que no existe → 404', async () => {
    const deOtro = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: otro.id('Juan') } })
    expect(deOtro.status).toBe(404)
    const inexistente = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: crypto.randomUUID() } })
    expect(inexistente.status).toBe(404)
    const sinGrupo = await pedir(nube, 'PUT', vinculo('NoExisteNoExisteNoEx12'), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    expect(sinGrupo.status).toBe(404)
    expect(vinculos()).toEqual([])
  })

  it('cuerpo inválido → 400', async () => {
    const res = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: 42 } })
    expect(res.status).toBe(400)
  })

  it('CSRF: desde otro origen o sin content-type JSON no vincula', async () => {
    const otroOrigen = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), {
      cookie: deJuan,
      cuerpo: { jugadorId: jueves.id('Juan') },
      headers: { origin: 'https://malo.example' },
    })
    expect(otroOrigen.status).toBeGreaterThanOrEqual(400)
    expect(otroOrigen.status).toBeLessThan(500)
    const comoFormulario = await pedir(nube, 'PUT', vinculo(jueves.grupo.id), {
      cookie: deJuan,
      cuerpo: JSON.stringify({ jugadorId: jueves.id('Juan') }),
      headers: { 'content-type': 'text/plain' },
    })
    expect(comoFormulario.status).toBeGreaterThanOrEqual(400)
    expect(comoFormulario.status).toBeLessThan(500)
    expect(vinculos()).toEqual([])
  })
})

describe('DELETE /api/grupos/:grupoId/vinculo (US-12)', () => {
  it('"Desvincular" libera al jugador: otra cuenta lo puede vincular (caso borde 14)', async () => {
    // Dado que estoy vinculado como Juan
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    // Cuando toco "Desvincular"
    const res = await pedir(nube, 'DELETE', vinculo(jueves.grupo.id), { cookie: deJuan })
    // Entonces se borra el vínculo
    expect(res.status).toBe(200)
    expect(vinculos()).toEqual([])
    // Y Ana puede vincular a Juan
    expect((await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deAna, cuerpo: { jugadorId: jueves.id('Juan') } })).status).toBe(200)
  })

  it('es idempotente: sin vínculo también responde 200', async () => {
    expect((await pedir(nube, 'DELETE', vinculo(jueves.grupo.id), { cookie: deJuan })).status).toBe(200)
    expect((await pedir(nube, 'DELETE', vinculo(jueves.grupo.id), { cookie: deJuan })).status).toBe(200)
  })

  it('solo borra mi vínculo, no el de otra cuenta', async () => {
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deAna, cuerpo: { jugadorId: jueves.id('Pedro') } })
    await pedir(nube, 'DELETE', vinculo(jueves.grupo.id), { cookie: deJuan })
    expect(vinculos()).toHaveLength(1)
  })

  it('sin sesión responde 401', async () => {
    expect((await pedir(nube, 'DELETE', vinculo(jueves.grupo.id))).status).toBe(401)
  })
})

describe('GET /api/grupos/:grupoId con vinculados y publico (US-12)', () => {
  it('trae publico=false por defecto y los jugadores vinculados, sin decir de quién', async () => {
    await pedir(nube, 'PUT', vinculo(jueves.grupo.id), { cookie: deJuan, cuerpo: { jugadorId: jueves.id('Juan') } })
    const res = await pedir(nube, 'GET', `/api/grupos/${jueves.grupo.id}`)
    expect(res.status).toBe(200)
    const texto = await res.clone().text()
    const datos = await res.json() as Json
    expect(datos.publico).toBe(false)
    expect(datos.vinculados).toEqual([jueves.id('Juan')])
    expect(texto).not.toContain(JUAN.sub)
    expect(texto).not.toContain(JUAN.name)
  })
})
