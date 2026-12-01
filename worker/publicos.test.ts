// US-12 (#19) Grupos públicos: PUT /api/grupos/:grupoId/visibilidad. Worker real + D1 en memoria.
// Desde US-13 (#21) la lista de grupos es GET /api/grupos-lista (worker/grupos-lista.test.ts) y la
// vista pública de solo lectura (GET /api/publicos/:idPublico) se quita.
//
// Interfaz que asumen estos tests (docs/arquitectura.md, US-12):
// - PUT /api/grupos/:grupoId/visibilidad { publico: boolean } → sin sesión (el link es la llave).
//   404 si el grupo no existe; 400 cuerpo inválido. La primera vez que se hace público genera
//   `id_publico` (22 base62, ≠ id del grupo) y lo conserva. 200 { publico, idPublico }.
// - US-13: todos los grupos tienen idPublico desde que se crean; la visibilidad solo cambia `publico`.
import { beforeEach, describe, expect, it } from 'vitest'
import { datosGrupo, sembrarGrupo, sembrarGrupoVacio, type GrupoSembrado } from '../tests/unit/escenarios'
import { pedir } from '../tests/unit/google'
import { crearNube, type Nube } from '../tests/unit/nube'

// Respuestas JSON de la API sin tipar (el contrato se verifica con los expect).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

const ID_PUBLICO = /^[0-9A-Za-z]{22}$/

let nube: Nube
let martes: GrupoSembrado

async function visibilidad(grupoId: string, publico: boolean): Promise<Response> {
  return pedir(nube, 'PUT', `/api/grupos/${grupoId}/visibilidad`, { cuerpo: { publico } })
}

async function hacerPublico(grupoId: string): Promise<string> {
  const res = await visibilidad(grupoId, true)
  expect(res.status).toBe(200)
  return ((await res.json()) as { idPublico: string }).idPublico
}

async function listar(): Promise<{ status: number; grupos: Record<string, unknown>[] }> {
  const res = await pedir(nube, 'GET', '/api/grupos-lista')
  return { status: res.status, grupos: res.status === 200 ? await res.json() as Json : [] }
}

beforeEach(async () => {
  nube = crearNube()
  martes = datosGrupo('MartesMartesMartes1234', 'Fútbol de los martes')
  await sembrarGrupo(nube, martes)
})

describe('PUT /api/grupos/:grupoId/visibilidad (US-12)', () => {
  it('el grupo es privado por defecto: aparece en la lista de grupos con publico false (US-13)', async () => {
    // Dado que creo un grupo nuevo
    await sembrarGrupoVacio(nube, 'NuevoNuevoNuevoNuevo12', 'Grupo nuevo')
    // Entonces es privado
    expect((await (await pedir(nube, 'GET', '/api/grupos/NuevoNuevoNuevoNuevo12')).json() as Json).publico).toBe(false)
    // Y aparece en la lista de todos los grupos como privado (con candado)
    const { status, grupos } = await listar()
    expect(status).toBe(200)
    expect(grupos).toContainEqual(expect.objectContaining({ nombre: 'Grupo nuevo', publico: false }))
  })

  it('hacer público el grupo: sin sesión, conserva el idPublico que el grupo ya tenía (US-13)', async () => {
    const antes = ((await (await pedir(nube, 'GET', `/api/grupos/${martes.grupo.id}`)).json()) as Json).idPublico
    expect(antes).toMatch(ID_PUBLICO)
    // Dado que estoy en el grupo con señal (sin cuenta: el link es la llave)
    // Cuando activo "Grupo público"
    const res = await visibilidad(martes.grupo.id, true)
    // Entonces queda público con un idPublico propio
    expect(res.status).toBe(200)
    const { publico, idPublico } = await res.json() as Json
    expect(publico).toBe(true)
    expect(idPublico).toMatch(ID_PUBLICO)
    expect(idPublico).not.toBe(martes.grupo.id)
    expect(idPublico).toBe(antes)
    expect((await (await pedir(nube, 'GET', `/api/grupos/${martes.grupo.id}`)).json() as Json).publico).toBe(true)
  })

  it('apagar y volver a prender conserva el mismo idPublico', async () => {
    const primero = await hacerPublico(martes.grupo.id)
    const apagado = await visibilidad(martes.grupo.id, false)
    expect(apagado.status).toBe(200)
    expect((await apagado.json() as Json).publico).toBe(false)
    expect(await hacerPublico(martes.grupo.id)).toBe(primero)
  })

  it('grupo que no existe → 404; cuerpo inválido → 400', async () => {
    expect((await visibilidad('NoExisteNoExisteNoEx12', true)).status).toBe(404)
    const malo = await pedir(nube, 'PUT', `/api/grupos/${martes.grupo.id}/visibilidad`, { cuerpo: { publico: 'si' } })
    expect(malo.status).toBe(400)
  })
})

describe('vista pública de solo lectura (se quita en US-13)', () => {
  it('GET /api/publicos/:idPublico ya no devuelve la tabla del grupo: un público se entra directo', async () => {
    await hacerPublico(martes.grupo.id)
    const idPublico = ((await (await pedir(nube, 'GET', `/api/grupos/${martes.grupo.id}`)).json()) as Json).idPublico
    const res = await pedir(nube, 'GET', `/api/publicos/${idPublico}`)
    expect(res.status).toBe(404)
    expect(await res.text()).not.toContain('estadisticas')
  })
})
