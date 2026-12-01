// US-12 (#19) Grupos públicos: PUT /api/grupos/:grupoId/visibilidad, GET /api/publicos?q= y
// GET /api/publicos/:idPublico. Worker real + D1 en memoria.
//
// Interfaz que asumen estos tests (docs/arquitectura.md, US-12):
// - PUT /api/grupos/:grupoId/visibilidad { publico: boolean } → sin sesión (el link es la llave).
//   404 si el grupo no existe; 400 cuerpo inválido. La primera vez que se hace público genera
//   `id_publico` (22 base62, ≠ id del grupo) y lo conserva. 200 { publico, idPublico }.
// - GET /api/publicos?q= → hasta 50 GrupoPublico { idPublico, nombre, jugadores, partidos,
//   ultimoPartidoEn }, filtro por nombre sin distinguir mayúsculas ni acentos (caso borde 18),
//   orden por último partido terminado desc.
// - GET /api/publicos/:idPublico → 404 si no existe o es privado; 200 RespuestaGrupoPublico
//   { idPublico, nombre, estadisticas, ultimoPartido: { empezadoEn, terminadoEn, marcador: {A, B},
//   goles: { nombre, goles }[] } | null }. Nunca el id secreto ni ids de grupo, jugadores, partidos
//   o eventos (las filas de `estadisticas` van sin `jugadorId`).
import { beforeEach, describe, expect, it } from 'vitest'
import { calcularEstadisticas } from '../shared/estadisticas'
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

async function listar(q?: string): Promise<{ status: number; texto: string; grupos: Record<string, unknown>[] }> {
  const res = await pedir(nube, 'GET', q === undefined ? '/api/publicos' : `/api/publicos?q=${encodeURIComponent(q)}`)
  const texto = await res.clone().text()
  return { status: res.status, texto, grupos: res.status === 200 ? await res.json() as Json : [] }
}

/** Todos los ids secretos o internos del grupo sembrado. */
function idsInternos(g: GrupoSembrado): string[] {
  return [g.grupo.id, ...g.jugadores.map((j) => j.id), ...g.partidos.map((p) => p.id), ...g.eventos.map((e) => e.id)]
}

beforeEach(async () => {
  nube = crearNube()
  martes = datosGrupo('MartesMartesMartes1234', 'Fútbol de los martes')
  await sembrarGrupo(nube, martes)
})

describe('PUT /api/grupos/:grupoId/visibilidad (US-12)', () => {
  it('el grupo es privado por defecto: no aparece en "Grupos públicos"', async () => {
    // Dado que creo un grupo nuevo
    await sembrarGrupoVacio(nube, 'NuevoNuevoNuevoNuevo12', 'Grupo nuevo')
    // Entonces es privado
    expect((await (await pedir(nube, 'GET', '/api/grupos/NuevoNuevoNuevoNuevo12')).json() as Json).publico).toBe(false)
    // Y no aparece en "Grupos públicos"
    const { status, grupos } = await listar()
    expect(status).toBe(200)
    expect(grupos).toEqual([])
  })

  it('hacer público el grupo: sin sesión, genera un idPublico distinto del id secreto', async () => {
    // Dado que estoy en el grupo con señal (sin cuenta: el link es la llave)
    // Cuando activo "Grupo público"
    const res = await visibilidad(martes.grupo.id, true)
    // Entonces queda público con un idPublico propio
    expect(res.status).toBe(200)
    const { publico, idPublico } = await res.json() as Json
    expect(publico).toBe(true)
    expect(idPublico).toMatch(ID_PUBLICO)
    expect(idPublico).not.toBe(martes.grupo.id)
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

describe('GET /api/publicos (US-12)', () => {
  it('hacer público el grupo: aparece en "Grupos públicos" con nombre, jugadores y partidos, sin el link', async () => {
    const idPublico = await hacerPublico(martes.grupo.id)
    const { status, texto, grupos } = await listar()
    expect(status).toBe(200)
    expect(grupos).toEqual([
      {
        idPublico,
        nombre: 'Fútbol de los martes',
        jugadores: expect.any(Number),
        partidos: expect.any(Number),
        ultimoPartidoEn: martes.partidos[1].terminadoEn,
      },
    ])
    // P1 y P2 terminados (P3 sigue en curso)
    expect(grupos[0].partidos).toBe(2)
    for (const id of idsInternos(martes)) expect(texto).not.toContain(id)
  })

  it('buscar "futbol" encuentra "Fútbol de los martes" (sin mayúsculas ni acentos, caso borde 18)', async () => {
    await hacerPublico(martes.grupo.id)
    const jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves')
    await sembrarGrupo(nube, jueves)
    await hacerPublico(jueves.grupo.id)

    expect((await listar('futbol')).grupos.map((g) => g.nombre)).toEqual(['Fútbol de los martes'])
    expect((await listar('MARTES')).grupos.map((g) => g.nombre)).toEqual(['Fútbol de los martes'])
    expect((await listar('jueves')).grupos.map((g) => g.nombre)).toEqual(['Los del jueves'])
    expect((await listar('basquet')).grupos).toEqual([])
  })

  it('ordena por último partido terminado, el más reciente primero; sin partidos al final', async () => {
    const viejo = datosGrupo('ViejoViejoViejoViejo12', 'Viejo', new Date(2026, 9, 1, 20, 0).getTime())
    await sembrarGrupo(nube, viejo)
    await sembrarGrupoVacio(nube, 'VacioVacioVacioVacio12', 'Vacío')
    await hacerPublico('VacioVacioVacioVacio12')
    await hacerPublico(viejo.grupo.id)
    await hacerPublico(martes.grupo.id)
    const { grupos } = await listar()
    expect(grupos.map((g) => g.nombre)).toEqual(['Fútbol de los martes', 'Viejo', 'Vacío'])
    expect(grupos[2]).toMatchObject({ partidos: 0, ultimoPartidoEn: null })
  })

  it('apagar "Grupo público" lo saca de la lista (caso borde 16)', async () => {
    await hacerPublico(martes.grupo.id)
    await visibilidad(martes.grupo.id, false)
    expect((await listar()).grupos).toEqual([])
  })

  it('devuelve hasta 50 resultados', async () => {
    for (let i = 0; i < 52; i++) {
      const id = `Muchos${String(i).padStart(2, '0')}MuchosMuchos12`
      await sembrarGrupoVacio(nube, id, `Grupo ${i}`)
      await hacerPublico(id)
    }
    expect((await listar()).grupos).toHaveLength(50)
  })
})

describe('GET /api/publicos/:idPublico (US-12)', () => {
  it('quien lo ve desde "Grupos públicos" ve la tabla y el último partido, pero no el link ni ids', async () => {
    // Dado que el grupo es público
    const idPublico = await hacerPublico(martes.grupo.id)
    // Cuando alguien sin el link lo abre desde "Grupos públicos"
    const res = await pedir(nube, 'GET', `/api/publicos/${idPublico}`)
    // Entonces ve nombre, tabla y último partido
    expect(res.status).toBe(200)
    const texto = await res.clone().text()
    const datos = await res.json() as Json
    expect(datos.idPublico).toBe(idPublico)
    expect(datos.nombre).toBe('Fútbol de los martes')

    // La tabla es la de US-08 (calcularEstadisticas), sin jugadorId
    const esperada = calcularEstadisticas(martes.partidos, martes.partidoJugadores, martes.eventos, martes.jugadores, {
      [martes.id('Juan')]: { cantidad: 2, suma: 9 },
      [martes.id('Pedro')]: { cantidad: 1, suma: 3 },
    }).map(({ jugadorId: _, ...fila }) => fila)
    expect(datos.estadisticas).toEqual(esperada)
    expect(datos.estadisticas[0]).toMatchObject({ nombre: 'Juan', pj: 2, goles: 2, asistencias: 1, estrellas: 4.5 })

    // Último partido: P2, 1–0 con gol de Tincho (el de Juan se deshizo)
    expect(datos.ultimoPartido).toEqual({
      empezadoEn: martes.partidos[1].empezadoEn,
      terminadoEn: martes.partidos[1].terminadoEn,
      marcador: { A: 1, B: 0 },
      goles: [{ nombre: 'Tincho', goles: 1 }],
    })

    // Y en ningún lado está el id secreto ni ids internos (caso borde 17)
    for (const id of idsInternos(martes)) expect(texto).not.toContain(id)
    expect(texto).not.toMatch(/jugadorId|grupoId|partidoId/)
  })

  it('un grupo público sin partidos terminados tiene tabla vacía y ultimoPartido null', async () => {
    await sembrarGrupoVacio(nube, 'VacioVacioVacioVacio12', 'Vacío')
    const idPublico = await hacerPublico('VacioVacioVacioVacio12')
    const datos = await (await pedir(nube, 'GET', `/api/publicos/${idPublico}`)).json() as Json
    expect(datos).toEqual({ idPublico, nombre: 'Vacío', estadisticas: [], ultimoPartido: null })
  })

  it('si el grupo dejó de ser público → 404 (caso borde 16)', async () => {
    const idPublico = await hacerPublico(martes.grupo.id)
    await visibilidad(martes.grupo.id, false)
    expect((await pedir(nube, 'GET', `/api/publicos/${idPublico}`)).status).toBe(404)
  })

  it('un id que no existe → 404; el id secreto del grupo no sirve como idPublico', async () => {
    await hacerPublico(martes.grupo.id)
    expect((await pedir(nube, 'GET', '/api/publicos/NoExisteNoExisteNoEx12')).status).toBe(404)
    expect((await pedir(nube, 'GET', `/api/publicos/${martes.grupo.id}`)).status).toBe(404)
  })

  it('es solo lectura: no acepta escrituras', async () => {
    const idPublico = await hacerPublico(martes.grupo.id)
    const res = await pedir(nube, 'POST', `/api/publicos/${idPublico}`, { cuerpo: {} })
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.status).toBeLessThan(500)
  })
})
