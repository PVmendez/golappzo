// US-14 (#25) Tu jugador es uno solo para todos los grupos: Worker real + D1 en memoria + Google
// falso. Plan: docs/arquitectura.md.
//
// Interfaz que asumen estos tests:
// - Migración `migrations/0007_jugador_global.sql`: `usuarios.nombre_jugador TEXT` (null hasta que
//   la persona lo confirma).
// - `Usuario` suma `nombreJugador: string | null` (en POST/GET /api/sesion y en GET /api/yo).
//   Volver a entrar con Google no lo pisa.
// - PUT /api/yo/nombre { nombreJugador } → 200 { nombreJugador } (recortado, 1 a 24 caracteres);
//   400 vacío/largo/cuerpo inválido; 401 sin sesión; 403 Origin de otro host; 415 sin JSON.
// - POST /api/grupos/:grupoId/yo {} → 401 sin sesión; 403 otro origen; 404 grupo inexistente.
//   200 { estado: 'vinculado', jugadorId } si ya tenía vínculo en el grupo;
//       { estado: 'auto', jugadorId } si un solo habitual sin vínculo tiene el mismo nombre
//         normalizado (minúsculas, sin acentos, espacios simples y recortados) → lo vincula;
//       { estado: 'elegir', candidatos: { jugadorId, nombre }[] } si hay varios (no vincula);
//       { estado: 'nuevo' } si no hay ninguno (no vincula ni crea).
//   Con { autoVincular: false } nunca vincula solo: 'elegir' con candidatos (aunque sea uno) o
//   'nuevo' (el cliente lo manda donde tocaron "Desvincular"/"No soy yo" en ese celular).
// - POST /api/grupos/:grupoId/yo/sumarme {} → 200 { jugadorId } (UUID, como los del cliente):
//   crea un habitual con tu nombreJugador y lo vincula; 409 si ya tenés vínculo en el grupo;
//   409 { error: 'nombre_tomado' } si hay un jugador con el mismo nombre normalizado vinculado
//   a otra cuenta (no crea duplicado);
//   401 sin sesión; 403 otro origen; 404 grupo inexistente.
// - POST /sync: una puntuación cuyo deJugadorId está vinculado a una cuenta solo vale con la cookie
//   de esa cuenta; si no, se descarta en silencio (200). La nube sigue sin guardar el `de`.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Jugador, Puntuacion } from '../shared/tipos'
import { datosGrupo, HORA, sembrarGrupo, sembrarGrupoVacio, type GrupoSembrado } from '../tests/unit/escenarios'
import { CLIENT_ID_PRUEBA, crearGoogleFalso, entrar, pedir, type GoogleFalso } from '../tests/unit/google'
import { crearNube, jugadoresEnLaNube, puntuacionesEnLaNube, subirLote, type Nube } from '../tests/unit/nube'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

const VALENTINO = { sub: '330248495921238986422', name: 'Valentino Rossi' }
const ANA = { sub: '220248495921238986421', name: 'Ana Gómez' }
const FUTBOL = 'FutbolFutbolFutbol1234'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

let google: GoogleFalso
let nube: Nube
let deValentino: string
let deAna: string

const yo = (grupoId: string) => `/api/grupos/${grupoId}/yo`
const sumarme = (grupoId: string) => `/api/grupos/${grupoId}/yo/sumarme`
const vinculos = () =>
  nube.d1.sqlite
    .prepare('SELECT usuario_id, grupo_id, jugador_id FROM vinculos ORDER BY usuario_id, grupo_id')
    .all()
    .map((f) => ({ ...(f as Record<string, unknown>) }))

async function ponerNombre(cookie: string, nombreJugador: string) {
  const res = await pedir(nube, 'PUT', '/api/yo/nombre', { cookie, cuerpo: { nombreJugador } })
  expect(res.status).toBe(200)
}

/** Grupo "Futbol" con los jugadores dados (habituales salvo que se diga). */
async function grupoCon(jugadores: { nombre: string; invitado?: boolean }[], grupoId = FUTBOL): Promise<Record<string, string>> {
  const ahora = Date.now()
  const ids: Record<string, string> = {}
  const lista: Jugador[] = jugadores.map((j, i) => {
    const id = crypto.randomUUID()
    ids[j.nombre] = id
    return { id, grupoId, nombre: j.nombre, invitado: j.invitado ?? false, creadoEn: ahora + i }
  })
  const res = await subirLote(nube, grupoId, {
    grupo: { id: grupoId, nombre: 'Futbol', creadoEn: ahora - 1000 },
    jugadores: lista,
    partidos: [],
    partidoJugadores: [],
    eventos: [],
  })
  expect(res.status).toBe(200)
  return ids
}

beforeAll(async () => {
  google = await crearGoogleFalso()
})

beforeEach(async () => {
  nube = crearNube({ googleClientId: CLIENT_ID_PRUEBA })
  vi.stubGlobal('fetch', google.fetch)
  deValentino = await entrar(nube, google, VALENTINO)
  deAna = await entrar(nube, google, ANA)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('migración 0007: nombre de jugador en la cuenta (US-14)', () => {
  it('usuarios tiene la columna nombre_jugador', () => {
    const columnas = nube.d1.sqlite
      .prepare(`SELECT name FROM pragma_table_info('usuarios')`)
      .all()
      .map((f) => (f as { name: string }).name)
    expect(columnas).toContain('nombre_jugador')
  })
})

describe('PUT /api/yo/nombre: elijo mi nombre de jugador una sola vez (US-14)', () => {
  it('elijo mi nombre de jugador una sola vez: queda null hasta confirmarlo y después lo devuelven sesión y perfil', async () => {
    // Dado que entro con Google por primera vez
    const antes = (await (await pedir(nube, 'GET', '/api/sesion', { cookie: deValentino })).json()) as Json
    expect(antes.usuario.nombreJugador).toBeNull()

    // Cuando confirmo "Valentino"
    const res = await pedir(nube, 'PUT', '/api/yo/nombre', { cookie: deValentino, cuerpo: { nombreJugador: 'Valentino' } })

    // Entonces queda guardado en la cuenta
    expect(res.status).toBe(200)
    expect((await res.json()) as Json).toEqual({ nombreJugador: 'Valentino' })
    const sesion = (await (await pedir(nube, 'GET', '/api/sesion', { cookie: deValentino })).json()) as Json
    expect(sesion.usuario.nombreJugador).toBe('Valentino')
    const perfil = (await (await pedir(nube, 'GET', '/api/yo', { cookie: deValentino })).json()) as Json
    expect(perfil.usuario.nombreJugador).toBe('Valentino')

    // Y no me lo vuelve a preguntar: volver a entrar con Google no lo pisa
    const otraVez = await pedir(nube, 'POST', '/api/sesion', { cuerpo: { credencial: await google.token(VALENTINO) } })
    expect(((await otraVez.json()) as Json).usuario.nombreJugador).toBe('Valentino')
  })

  it('recorta espacios y acepta hasta 24 caracteres', async () => {
    const res = await pedir(nube, 'PUT', '/api/yo/nombre', { cookie: deValentino, cuerpo: { nombreJugador: '  Valen  ' } })
    expect(res.status).toBe(200)
    expect((await res.json()) as Json).toEqual({ nombreJugador: 'Valen' })
    const largo = 'V'.repeat(24)
    expect((await pedir(nube, 'PUT', '/api/yo/nombre', { cookie: deValentino, cuerpo: { nombreJugador: largo } })).status).toBe(200)
  })

  it('vacío, solo espacios, más de 24 caracteres o cuerpo inválido → 400', async () => {
    for (const cuerpo of [{ nombreJugador: '' }, { nombreJugador: '   ' }, { nombreJugador: 'V'.repeat(25) }, { nombreJugador: 7 }, {}]) {
      expect((await pedir(nube, 'PUT', '/api/yo/nombre', { cookie: deValentino, cuerpo })).status).toBe(400)
    }
  })

  it('sin sesión → 401; desde otro origen → 403; sin JSON → 415', async () => {
    expect((await pedir(nube, 'PUT', '/api/yo/nombre', { cuerpo: { nombreJugador: 'Valentino' } })).status).toBe(401)
    const otroOrigen = await pedir(nube, 'PUT', '/api/yo/nombre', {
      cookie: deValentino,
      cuerpo: { nombreJugador: 'Valentino' },
      headers: { origin: 'https://malo.example' },
    })
    expect(otroOrigen.status).toBe(403)
    const comoFormulario = await pedir(nube, 'PUT', '/api/yo/nombre', {
      cookie: deValentino,
      cuerpo: JSON.stringify({ nombreJugador: 'Valentino' }),
      headers: { 'content-type': 'text/plain' },
    })
    expect(comoFormulario.status).toBe(415)
  })
})

describe('POST /api/grupos/:grupoId/yo: al entrar a un grupo (US-14)', () => {
  beforeEach(async () => {
    await ponerNombre(deValentino, 'Valentino')
  })

  it('entro a un grupo donde ya estoy cargado: quedo como "Valentino" sin elegir nada (estado auto)', async () => {
    // Dado que mi nombre de jugador es "Valentino"
    // Y el grupo "Futbol" tiene un jugador "Valentino" sin cuenta
    const ids = await grupoCon([{ nombre: 'Juan' }, { nombre: 'Valentino' }, { nombre: 'Pedro' }])

    // Cuando entro al grupo
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })

    // Entonces quedo como "Valentino" sin elegir nada
    expect(res.status).toBe(200)
    expect((await res.json()) as Json).toEqual({ estado: 'auto', jugadorId: ids['Valentino'] })
    expect(vinculos()).toEqual([{ usuario_id: VALENTINO.sub, grupo_id: FUTBOL, jugador_id: ids['Valentino'] }])
  })

  it('el nombre se compara sin acentos, mayúsculas ni espacios de más', async () => {
    const ids = await grupoCon([{ nombre: '  valentíno ' }, { nombre: 'Juan' }])
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect((await res.json()) as Json).toEqual({ estado: 'auto', jugadorId: ids['  valentíno '] })
  })

  it('"Valen" no coincide con "Valentino": nada de parecidos (estado nuevo)', async () => {
    await grupoCon([{ nombre: 'Valen' }, { nombre: 'Valentino Gómez' }])
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect((await res.json()) as Json).toEqual({ estado: 'nuevo' })
    expect(vinculos()).toEqual([])
  })

  it('con autoVincular: false no vincula solo: un solo candidato vuelve como elegir', async () => {
    const ids = await grupoCon([{ nombre: 'Valentino' }, { nombre: 'Juan' }])
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: { autoVincular: false } })
    expect(res.status).toBe(200)
    expect((await res.json()) as Json).toEqual({ estado: 'elegir', candidatos: [{ jugadorId: ids['Valentino'], nombre: 'Valentino' }] })
    expect(vinculos()).toEqual([])
  })

  it('con autoVincular: false y sin candidatos responde nuevo; con vínculo sigue respondiendo vinculado', async () => {
    const ids = await grupoCon([{ nombre: 'Juan' }])
    expect((await (await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: { autoVincular: false } })).json()) as Json).toEqual({ estado: 'nuevo' })
    expect((await pedir(nube, 'PUT', `/api/grupos/${FUTBOL}/vinculo`, { cookie: deValentino, cuerpo: { jugadorId: ids['Juan'] } })).status).toBe(200)
    expect((await (await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: { autoVincular: false } })).json()) as Json).toEqual({
      estado: 'vinculado',
      jugadorId: ids['Juan'],
    })
  })

  it('cuerpo inválido (autoVincular no booleano o campos de más) → 400', async () => {
    await grupoCon([{ nombre: 'Valentino' }])
    expect((await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: { autoVincular: 'no' } })).status).toBe(400)
    expect((await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: { otro: 1 } })).status).toBe(400)
    expect(vinculos()).toEqual([])
  })

  it('cambiar el nombre de jugador no cambia vínculos ya hechos (caso borde 15)', async () => {
    const ids = await grupoCon([{ nombre: 'Valentino' }, { nombre: 'Vale' }])
    expect(((await (await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })).json()) as Json).estado).toBe('auto')
    await ponerNombre(deValentino, 'Vale')
    expect((await (await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })).json()) as Json).toEqual({
      estado: 'vinculado',
      jugadorId: ids['Valentino'],
    })
    expect(jugadoresEnLaNube(nube, FUTBOL).map((j) => j.nombre)).toEqual(['Vale', 'Valentino'])
  })

  it('con vínculo en el grupo responde vinculado (aunque mi nombre no coincida)', async () => {
    const ids = await grupoCon([{ nombre: 'Juan' }, { nombre: 'Valentino' }])
    expect((await pedir(nube, 'PUT', `/api/grupos/${FUTBOL}/vinculo`, { cookie: deValentino, cuerpo: { jugadorId: ids['Juan'] } })).status).toBe(200)
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect((await res.json()) as Json).toEqual({ estado: 'vinculado', jugadorId: ids['Juan'] })
    expect(vinculos()).toHaveLength(1)
  })

  it('dos jugadores con el mismo nombre: estado elegir con los candidatos y sin vincular', async () => {
    const ids = await grupoCon([{ nombre: 'Valentino' }, { nombre: 'VALENTINO' }, { nombre: 'Juan' }])
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })
    const cuerpo = (await res.json()) as Json
    expect(cuerpo.estado).toBe('elegir')
    expect(cuerpo.jugadorId).toBeUndefined()
    expect([...cuerpo.candidatos].sort((a: Json, b: Json) => a.jugadorId.localeCompare(b.jugadorId))).toEqual(
      [
        { jugadorId: ids['Valentino'], nombre: 'Valentino' },
        { jugadorId: ids['VALENTINO'], nombre: 'VALENTINO' },
      ].sort((a, b) => a.jugadorId.localeCompare(b.jugadorId)),
    )
    expect(vinculos()).toEqual([])
  })

  it('entro a un grupo donde no estoy: estado nuevo y no me agrega solo', async () => {
    // Dado que el grupo no tiene ningún jugador con mi nombre
    await grupoCon([{ nombre: 'Juan' }, { nombre: 'Pedro' }])
    // Cuando entro al grupo
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })
    // Entonces estado nuevo
    expect(res.status).toBe(200)
    expect((await res.json()) as Json).toEqual({ estado: 'nuevo' })
    // Y no me agrega solo
    expect(jugadoresEnLaNube(nube, FUTBOL).map((j) => j.nombre)).toEqual(['Juan', 'Pedro'])
    expect(vinculos()).toEqual([])
  })

  it('un invitado con mi nombre no cuenta (estado nuevo)', async () => {
    await grupoCon([{ nombre: 'Valentino', invitado: true }, { nombre: 'Juan' }])
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect((await res.json()) as Json).toEqual({ estado: 'nuevo' })
    expect(vinculos()).toEqual([])
  })

  it('un "Valentino" vinculado a otra cuenta no es candidato (estado nuevo)', async () => {
    const ids = await grupoCon([{ nombre: 'Valentino' }, { nombre: 'Juan' }])
    expect((await pedir(nube, 'PUT', `/api/grupos/${FUTBOL}/vinculo`, { cookie: deAna, cuerpo: { jugadorId: ids['Valentino'] } })).status).toBe(200)
    const res = await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect((await res.json()) as Json).toEqual({ estado: 'nuevo' })
    expect(vinculos()).toEqual([{ usuario_id: ANA.sub, grupo_id: FUTBOL, jugador_id: ids['Valentino'] }])
  })

  it('sin sesión → 401; desde otro origen → 403; grupo inexistente → 404; nada se vincula', async () => {
    await grupoCon([{ nombre: 'Valentino' }])
    expect((await pedir(nube, 'POST', yo(FUTBOL), { cuerpo: {} })).status).toBe(401)
    expect((await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {}, headers: { origin: 'https://malo.example' } })).status).toBe(403)
    expect((await pedir(nube, 'POST', yo('NoExisteNoExisteNoEx12'), { cookie: deValentino, cuerpo: {} })).status).toBe(404)
    expect(vinculos()).toEqual([])
  })
})

describe('POST /api/grupos/:grupoId/yo/sumarme (US-14)', () => {
  beforeEach(async () => {
    await ponerNombre(deValentino, 'Valentino')
  })

  it('sumarme como Valentino: crea un habitual con mi nombre, lo vincula y aparece en el grupo', async () => {
    await grupoCon([{ nombre: 'Juan' }, { nombre: 'Pedro' }])
    const res = await pedir(nube, 'POST', sumarme(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect(res.status).toBe(200)
    const { jugadorId } = (await res.json()) as Json
    expect(jugadorId).toMatch(UUID)
    expect(jugadoresEnLaNube(nube, FUTBOL)).toEqual([
      { nombre: 'Juan', invitado: 0 },
      { nombre: 'Pedro', invitado: 0 },
      { nombre: 'Valentino', invitado: 0 },
    ])
    expect(vinculos()).toEqual([{ usuario_id: VALENTINO.sub, grupo_id: FUTBOL, jugador_id: jugadorId }])
    // El celular lo baja con el GET del grupo, ya marcado como vinculado
    const grupo = (await (await nube.fetch(`https://x/api/grupos/${FUTBOL}`)).json()) as Json
    expect(grupo.jugadores.map((j: Json) => j.id)).toContain(jugadorId)
    expect(grupo.vinculados).toContain(jugadorId)
    // Y después /yo responde vinculado
    expect((await (await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })).json()) as Json).toEqual({
      estado: 'vinculado',
      jugadorId,
    })
  })

  it('si ya tengo vínculo en el grupo → 409 y no crea nada', async () => {
    const ids = await grupoCon([{ nombre: 'Valentino' }])
    expect((await pedir(nube, 'POST', yo(FUTBOL), { cookie: deValentino, cuerpo: {} })).status).toBe(200)
    const res = await pedir(nube, 'POST', sumarme(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect(res.status).toBe(409)
    expect(jugadoresEnLaNube(nube, FUTBOL)).toHaveLength(1)
    expect(vinculos()).toEqual([{ usuario_id: VALENTINO.sub, grupo_id: FUTBOL, jugador_id: ids['Valentino'] }])
  })

  it('con el nombre tomado por un jugador vinculado a otra cuenta → 409 nombre_tomado y no crea duplicado', async () => {
    const ids = await grupoCon([{ nombre: 'valentíno' }, { nombre: 'Juan' }])
    expect((await pedir(nube, 'PUT', `/api/grupos/${FUTBOL}/vinculo`, { cookie: deAna, cuerpo: { jugadorId: ids['valentíno'] } })).status).toBe(200)
    const res = await pedir(nube, 'POST', sumarme(FUTBOL), { cookie: deValentino, cuerpo: {} })
    expect(res.status).toBe(409)
    expect((await res.json()) as Json).toEqual({ error: 'nombre_tomado' })
    expect(jugadoresEnLaNube(nube, FUTBOL).map((j) => j.nombre)).toEqual(['Juan', 'valentíno'])
    expect(vinculos()).toEqual([{ usuario_id: ANA.sub, grupo_id: FUTBOL, jugador_id: ids['valentíno'] }])
  })

  it('sin sesión → 401; desde otro origen → 403; grupo inexistente → 404', async () => {
    await sembrarGrupoVacio(nube, FUTBOL, 'Futbol')
    expect((await pedir(nube, 'POST', sumarme(FUTBOL), { cuerpo: {} })).status).toBe(401)
    expect((await pedir(nube, 'POST', sumarme(FUTBOL), { cookie: deValentino, cuerpo: {}, headers: { origin: 'https://malo.example' } })).status).toBe(403)
    expect((await pedir(nube, 'POST', sumarme('NoExisteNoExisteNoEx12'), { cookie: deValentino, cuerpo: {} })).status).toBe(404)
    expect(jugadoresEnLaNube(nube, FUTBOL)).toEqual([])
  })
})

describe('estadísticas globales (US-14)', () => {
  it('estadísticas globales: al quedar vinculado solo en cada grupo, GET /api/yo trae todos mis grupos', async () => {
    // Dado que me llamo "Juan" como jugador y estoy cargado en dos grupos
    const jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves')
    const oficina = datosGrupo('OficinaOficinaOficina1', 'Fútbol de la oficina')
    await sembrarGrupo(nube, jueves)
    await sembrarGrupo(nube, oficina)
    await ponerNombre(deValentino, 'Juan')
    // Cuando entro a cada grupo
    for (const g of [jueves, oficina]) {
      expect(((await (await pedir(nube, 'POST', yo(g.grupo.id), { cookie: deValentino, cuerpo: {} })).json()) as Json).estado).toBe('auto')
    }
    // Entonces mi perfil suma los dos grupos
    const perfil = (await (await pedir(nube, 'GET', '/api/yo', { cookie: deValentino })).json()) as Json
    expect(perfil.grupos.map((g: Json) => g.grupoId).sort()).toEqual([jueves.grupo.id, oficina.grupo.id].sort())
    for (const g of perfil.grupos) expect(g).toMatchObject({ jugadorNombre: 'Juan', pj: 2, goles: 2, asistencias: 1 })
  })
})

describe('nadie se hace pasar por mí: /sync (US-14)', () => {
  let g: GrupoSembrado
  const p1 = () => g.partidos[0]
  const pu = (de: string, a: string, estrellas: number): Puntuacion => ({
    id: crypto.randomUUID(),
    partidoId: p1().id,
    deJugadorId: g.id(de),
    aJugadorId: g.id(a),
    estrellas,
    actualizadoEn: p1().terminadoEn! + HORA,
  })
  const lote = (puntuaciones: Puntuacion[]) => ({ jugadores: [], partidos: [], partidoJugadores: [], eventos: [], puntuaciones })
  const sync = (puntuaciones: Puntuacion[], cookie?: string) =>
    pedir(nube, 'POST', `/api/grupos/${g.grupo.id}/sync`, { cookie, cuerpo: lote(puntuaciones) })

  beforeEach(async () => {
    g = datosGrupo('SyncSyncSyncSyncSync12', 'Los del jueves')
    await sembrarGrupo(nube, g, { conPuntuaciones: false })
    // "Juan" está vinculado a la cuenta de Valentino
    expect((await pedir(nube, 'PUT', `/api/grupos/${g.grupo.id}/vinculo`, { cookie: deValentino, cuerpo: { jugadorId: g.id('Juan') } })).status).toBe(200)
  })

  it('nadie se hace pasar por mí: la nube descarta puntuaciones a nombre de mi jugador sin mi cookie', async () => {
    // Dado que "Juan" está vinculado a mi cuenta
    // Cuando otro celular (sin sesión, o con otra cuenta) manda una puntuación como Juan
    const sinSesion = await sync([pu('Juan', 'Tincho', 1)])
    const deOtraCuenta = await sync([pu('Juan', 'Tincho', 1)], deAna)
    // Entonces la nube responde 200 pero no la guarda
    expect(sinSesion.status).toBe(200)
    expect(deOtraCuenta.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id)).toEqual([])
  })

  it('el resto del lote se escribe igual (solo se descarta la de mi jugador)', async () => {
    const buena = pu('Tincho', 'Juan', 4)
    const res = await sync([pu('Juan', 'Tincho', 1), buena])
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id)).toEqual([
      { id: buena.id, a_jugador_id: g.id('Juan'), estrellas: 4, actualizado_en: buena.actualizadoEn },
    ])
  })

  it('con mi cookie la puntuación de mi jugador vale y la nube sigue sin guardar quién puntuó', async () => {
    const mia = pu('Juan', 'Tincho', 5)
    const res = await sync([mia], deValentino)
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id)).toEqual([
      { id: mia.id, a_jugador_id: g.id('Tincho'), estrellas: 5, actualizado_en: mia.actualizadoEn },
    ])
    const columnas = nube.d1.sqlite
      .prepare(`SELECT name FROM pragma_table_info('puntuaciones_anonimas')`)
      .all()
      .map((f) => (f as { name: string }).name)
    expect(columnas).not.toContain('de_jugador_id')
  })

  it('jugadores sin cuenta siguen igual: su puntuación vale sin cookie', async () => {
    const res = await sync([pu('Nico', 'Pedro', 3)])
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id)).toHaveLength(1)
  })
})
