// US-13 (#21) Lista de todos los grupos y código para los privados. Worker real + D1 en memoria.
//
// Interfaz que asumen estos tests (docs/arquitectura.md, docs/especificacion.md US-13):
// - GET /api/grupos/:grupoId suma `codigo` (6 caracteres de 23456789ABCDEFGHJKMNPQRSTUVWXYZ) e
//   `idPublico` (22 base62, siempre). El código lo genera el Worker al crear el grupo por sync o,
//   si falta, en el primer GET (lazy) y queda guardado.
// - POST /api/grupos/:grupoId/codigo (cuerpo JSON `{}`) → 200 { codigo } nuevo; el viejo deja de
//   servir. 404 si el grupo no existe; 415 si no es application/json; 403 con Origin de otro
//   sitio (mismas reglas CSRF que las escrituras con JSON).
// - GET /api/grupos-lista?q= → hasta 50 { idPublico, nombre, publico, jugadores, partidos,
//   ultimoPartidoEn } de TODOS los grupos (públicos y privados). Búsqueda sin mayúsculas, acentos
//   ni espacios de más. Orden: último partido terminado desc, después creado desc. Nunca el id
//   secreto ni el código.
// - POST /api/grupos-lista/:idPublico/entrar { codigo?: string } → público: 200 { grupoId } sin
//   código. Privado: compara sin distinguir mayúsculas ni espacios; 200 { grupoId } | 403
//   { error: 'codigo_incorrecto' } | 429 { error: 'demasiados_intentos', reintentarEn } (epoch ms)
//   después de 5 fallos en 15 min por IP (`CF-Connecting-IP`) y grupo, aunque el código sea
//   correcto. Un acierto borra los fallos. 404 si no existe. Sin `CF-Connecting-IP` (tests,
//   dev local) tiene que andar igual.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import worker from './index'
import { claveIp, MAX_FALLOS_GRUPO } from './rutas/lista'
import { crearD1EnMemoria, migracionesDesde, type D1Memoria } from '../tests/unit/d1-memoria'
import { datosGrupo, sembrarGrupo, sembrarGrupoVacio, type GrupoSembrado } from '../tests/unit/escenarios'
import { pedir } from '../tests/unit/google'
import { crearNube, subirLote, type Nube } from '../tests/unit/nube'

// Respuestas JSON de la API sin tipar (el contrato se verifica con los expect).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

const ID_PUBLICO = /^[0-9A-Za-z]{22}$/
const CODIGO = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/
const IP = '203.0.113.7'
const OTRA_IP = '198.51.100.20'
const MIN = 60_000

let nube: Nube
let martes: GrupoSembrado
let jueves: GrupoSembrado

async function infoGrupo(grupoId: string): Promise<Json> {
  const res = await pedir(nube, 'GET', `/api/grupos/${grupoId}`)
  expect(res.status).toBe(200)
  return res.json()
}

const codigoDe = async (grupoId: string): Promise<string> => (await infoGrupo(grupoId)).codigo
const idPublicoDe = async (grupoId: string): Promise<string> => (await infoGrupo(grupoId)).idPublico

function cambiarCodigo(grupoId: string, headers: Record<string, string> = {}): Promise<Response> {
  return pedir(nube, 'POST', `/api/grupos/${grupoId}/codigo`, { cuerpo: {}, headers })
}

async function hacerPublico(grupoId: string): Promise<void> {
  const res = await pedir(nube, 'PUT', `/api/grupos/${grupoId}/visibilidad`, { cuerpo: { publico: true } })
  expect(res.status).toBe(200)
}

function entrar(idPublico: string, codigo?: string, ip: string | null = IP): Promise<Response> {
  return pedir(nube, 'POST', `/api/grupos-lista/${idPublico}/entrar`, {
    cuerpo: codigo === undefined ? {} : { codigo },
    headers: ip === null ? {} : { 'CF-Connecting-IP': ip },
  })
}

async function listar(q?: string): Promise<{ status: number; texto: string; grupos: Json[] }> {
  const res = await pedir(nube, 'GET', q === undefined ? '/api/grupos-lista' : `/api/grupos-lista?q=${encodeURIComponent(q)}`)
  const texto = await res.clone().text()
  return { status: res.status, texto, grupos: res.status === 200 ? ((await res.json()) as Json) : [] }
}

/** Un código válido que no es `codigo` (para probar fallos). */
const otroCodigo = (codigo: string) => (codigo === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ')

/** "K7P2QX" → " k7p 2qx " (caso borde 11). */
const comoLoEscribe = (codigo: string) => ` ${codigo.slice(0, 3).toLowerCase()} ${codigo.slice(3).toLowerCase()} `

beforeEach(async () => {
  nube = crearNube()
  // Martes: privado, último partido terminado el 1/12. Jueves: público, un mes antes.
  martes = datosGrupo('MartesMartesMartes1234', 'Fútbol de los martes')
  jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves', new Date(2026, 10, 1, 20, 0).getTime())
  await sembrarGrupo(nube, martes)
  await sembrarGrupo(nube, jueves)
  await hacerPublico(jueves.grupo.id)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('código del grupo (US-13)', () => {
  it('un grupo creado por sync tiene código de 6 caracteres sin 0/O/1/I/L e idPublico propio', async () => {
    // Dado un grupo recién creado desde un celular
    await sembrarGrupoVacio(nube, 'NuevoNuevoNuevoNuevo12', 'Grupo nuevo')
    // Cuando alguien con el link lo abre
    const info = await infoGrupo('NuevoNuevoNuevoNuevo12')
    // Entonces ve el código y el id público (distinto del id secreto)
    expect(info.codigo).toMatch(CODIGO)
    expect(info.idPublico).toMatch(ID_PUBLICO)
    expect(info.idPublico).not.toBe('NuevoNuevoNuevoNuevo12')
    // Y no cambian entre un GET y otro
    const otra = await infoGrupo('NuevoNuevoNuevoNuevo12')
    expect(otra.codigo).toBe(info.codigo)
    expect(otra.idPublico).toBe(info.idPublico)
  })

  it('un grupo sin código lo recibe en el primer GET y queda guardado', async () => {
    // Dado un grupo que todavía no tiene código en la nube
    nube.d1.sqlite.prepare('UPDATE grupos SET codigo = NULL WHERE id = ?').run(martes.grupo.id)
    // Cuando se abre el link
    const codigo = await codigoDe(martes.grupo.id)
    // Entonces la respuesta trae un código nuevo, que queda guardado
    expect(codigo).toMatch(CODIGO)
    expect(nube.d1.sqlite.prepare('SELECT codigo FROM grupos WHERE id = ?').get(martes.grupo.id)).toMatchObject({ codigo })
    expect(await codigoDe(martes.grupo.id)).toBe(codigo)
  })

  it('después de "Cambiar código", el viejo da "Código incorrecto" y el nuevo entra (caso borde 13)', async () => {
    // Dado el código actual del grupo privado
    const viejo = await codigoDe(martes.grupo.id)
    const idPublico = await idPublicoDe(martes.grupo.id)
    // Cuando alguien del grupo toca "Cambiar código"
    const res = await cambiarCodigo(martes.grupo.id)
    // Entonces la nube devuelve uno nuevo y el GET lo muestra
    expect(res.status).toBe(200)
    const { codigo: nuevo } = (await res.json()) as Json
    expect(nuevo).toMatch(CODIGO)
    expect(nuevo).not.toBe(viejo)
    expect(await codigoDe(martes.grupo.id)).toBe(nuevo)
    // Y el viejo deja de servir
    const conViejo = await entrar(idPublico, viejo)
    expect(conViejo.status).toBe(403)
    expect(await conViejo.json()).toEqual({ error: 'codigo_incorrecto' })
    const conNuevo = await entrar(idPublico, nuevo)
    expect(conNuevo.status).toBe(200)
    expect(await conNuevo.json()).toEqual({ grupoId: martes.grupo.id })
  })

  it('cambiar el código: 404 si el grupo no existe, 415 sin JSON, 403 desde otro sitio, 405 con GET', async () => {
    expect((await cambiarCodigo('NoExisteNoExisteNoEx12')).status).toBe(404)
    const sinJson = await pedir(nube, 'POST', `/api/grupos/${martes.grupo.id}/codigo`, {
      cuerpo: 'x',
      headers: { 'content-type': 'text/plain' },
    })
    expect(sinJson.status).toBe(415)
    expect((await cambiarCodigo(martes.grupo.id, { origin: 'https://malo.example' })).status).toBe(403)
    expect((await pedir(nube, 'GET', `/api/grupos/${martes.grupo.id}/codigo`)).status).toBe(405)
  })

  it('cambiar la visibilidad desde otro sitio da 403 (CSRF) y no cambia nada', async () => {
    const res = await pedir(nube, 'PUT', `/api/grupos/${martes.grupo.id}/visibilidad`, {
      cuerpo: { publico: true },
      headers: { origin: 'https://malo.example' },
    })
    expect(res.status).toBe(403)
    expect(nube.d1.sqlite.prepare('SELECT publico FROM grupos WHERE id = ?').get(martes.grupo.id)).toMatchObject({ publico: 0 })
  })

  it('el link /g/:grupoId sigue entrando sin código, sea público o privado (caso borde 19)', async () => {
    expect((await pedir(nube, 'GET', `/api/grupos/${martes.grupo.id}`)).status).toBe(200)
    expect((await pedir(nube, 'GET', `/api/grupos/${jueves.grupo.id}`)).status).toBe(200)
  })
})

describe('GET /api/grupos-lista (US-13)', () => {
  it('ver todos los grupos: públicos y privados, con nombre, jugadores y partidos, sin id secreto ni código (caso borde 15)', async () => {
    // Dado que estoy en "Buscar grupos" con señal
    // Cuando pido la lista
    const { status, texto, grupos } = await listar()
    // Entonces veo los dos grupos, el privado marcado como tal
    expect(status).toBe(200)
    expect(grupos).toEqual([
      {
        idPublico: await idPublicoDe(martes.grupo.id),
        nombre: 'Fútbol de los martes',
        publico: false,
        jugadores: 5,
        partidos: 2,
        ultimoPartidoEn: martes.partidos[1].terminadoEn,
      },
      {
        idPublico: await idPublicoDe(jueves.grupo.id),
        nombre: 'Los del jueves',
        publico: true,
        jugadores: 5,
        partidos: 2,
        ultimoPartidoEn: jueves.partidos[1].terminadoEn,
      },
    ])
    // Y en ningún lado está el id secreto ni el código
    for (const g of [martes, jueves]) {
      expect(texto).not.toContain(g.grupo.id)
      expect(texto).not.toContain(await codigoDe(g.grupo.id))
      for (const j of g.jugadores) expect(texto).not.toContain(j.id)
    }
    expect(texto).not.toMatch(/codigo|grupoId/)
  })

  it('buscar "futbol" encuentra "Fútbol de los martes" (sin mayúsculas, acentos ni espacios de más, caso borde 16)', async () => {
    const nombres = async (q: string) => (await listar(q)).grupos.map((g: Json) => g.nombre)
    expect(await nombres('futbol')).toEqual(['Fútbol de los martes'])
    expect(await nombres('MARTES')).toEqual(['Fútbol de los martes'])
    expect(await nombres('  los   DEL  jueves ')).toEqual(['Los del jueves'])
    expect(await nombres('basquet')).toEqual([])
  })

  it('ordena por último partido, el más reciente primero; los que nunca jugaron, por creado más reciente', async () => {
    await sembrarGrupoVacio(nube, 'VacioViejoVacioViejo12', 'Vacío viejo', 1_000)
    await sembrarGrupoVacio(nube, 'VacioNuevoVacioNuevo12', 'Vacío nuevo', 2_000)
    const { grupos } = await listar()
    expect(grupos.map((g: Json) => g.nombre)).toEqual(['Fútbol de los martes', 'Los del jueves', 'Vacío nuevo', 'Vacío viejo'])
    expect(grupos[2]).toMatchObject({ partidos: 0, jugadores: 0, ultimoPartidoEn: null, publico: false })
  })

  it('devuelve hasta 50 resultados', async () => {
    for (let i = 0; i < 52; i++) await sembrarGrupoVacio(nube, `Muchos${String(i).padStart(2, '0')}MuchosMuchos12`, `Grupo ${i}`)
    expect((await listar()).grupos).toHaveLength(50)
  })

  it('un grupo creado sin señal aparece en la lista después de sincronizar (caso borde 20)', async () => {
    // Dado un grupo creado en un celular sin señal (todavía no llegó a la nube)
    expect((await listar('sin señal')).grupos).toEqual([])
    // Cuando vuelve la señal y se sincroniza
    const res = await subirLote(nube, 'SinSenalSinSenalSinS12', {
      grupo: { id: 'SinSenalSinSenalSinS12', nombre: 'Sin señal en la cancha', creadoEn: Date.now() },
      jugadores: [],
      partidos: [],
      partidoJugadores: [],
      eventos: [],
    })
    expect(res.status).toBe(200)
    // Entonces aparece en la lista, privado
    expect((await listar('sin senal')).grupos).toEqual([expect.objectContaining({ nombre: 'Sin señal en la cancha', publico: false })])
  })

  it('no acepta escrituras', async () => {
    const res = await pedir(nube, 'POST', '/api/grupos-lista', { cuerpo: {} })
    expect(res.status).toBe(405)
  })
})

describe('POST /api/grupos-lista/:idPublico/entrar (US-13)', () => {
  it('entrar a un grupo público: sin código devuelve el grupoId', async () => {
    // Cuando toco un grupo público
    const res = await entrar(await idPublicoDe(jueves.grupo.id))
    // Entonces la nube me da el id del grupo para entrar
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ grupoId: jueves.grupo.id })
  })

  it('entrar a un grupo privado con el código: el código correcto devuelve el grupoId', async () => {
    // Dado que el grupo "Fútbol de los martes" es privado
    const idPublico = await idPublicoDe(martes.grupo.id)
    // Cuando pongo el código correcto
    const res = await entrar(idPublico, await codigoDe(martes.grupo.id))
    // Entonces entro
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ grupoId: martes.grupo.id })
  })

  it('el código se acepta en minúsculas y con espacios (caso borde 11)', async () => {
    const res = await entrar(await idPublicoDe(martes.grupo.id), comoLoEscribe(await codigoDe(martes.grupo.id)))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ grupoId: martes.grupo.id })
  })

  it('código incorrecto: 403 "codigo_incorrecto" y no entro', async () => {
    const idPublico = await idPublicoDe(martes.grupo.id)
    const res = await entrar(idPublico, otroCodigo(await codigoDe(martes.grupo.id)))
    expect(res.status).toBe(403)
    const texto = await res.text()
    expect(JSON.parse(texto)).toEqual({ error: 'codigo_incorrecto' })
    expect(texto).not.toContain(martes.grupo.id)
    // Sin código tampoco se entra a un privado
    const sinCodigo = await entrar(idPublico)
    expect(sinCodigo.status).toBeGreaterThanOrEqual(400)
    expect(sinCodigo.status).toBeLessThan(500)
    expect(await sinCodigo.text()).not.toContain(martes.grupo.id)
  })

  it('código incorrecto: después de varios intentos fallidos tengo que esperar, aunque el código sea correcto (caso borde 12)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 1, 21, 0))
    const idPublico = await idPublicoDe(martes.grupo.id)
    const codigo = await codigoDe(martes.grupo.id)
    const malo = otroCodigo(codigo)
    const inicio = Date.now()

    // Dado que fallé 5 veces en 15 min desde la misma IP
    for (let i = 0; i < 5; i++) {
      vi.setSystemTime(inicio + i * MIN)
      expect((await entrar(idPublico, malo)).status).toBe(403)
    }

    // Cuando pruebo una sexta vez
    vi.setSystemTime(inicio + 6 * MIN)
    const sexto = await entrar(idPublico, malo)
    // Entonces la nube me frena y me dice hasta cuándo
    expect(sexto.status).toBe(429)
    const cuerpo = (await sexto.json()) as Json
    expect(cuerpo.error).toBe('demasiados_intentos')
    expect(typeof cuerpo.reintentarEn).toBe('number')
    expect(cuerpo.reintentarEn).toBeGreaterThan(Date.now())
    expect(cuerpo.reintentarEn).toBeLessThanOrEqual(inicio + 15 * MIN + 6 * MIN)

    // Y aunque ahora ponga el código correcto, no entro
    const correcto = await entrar(idPublico, codigo)
    expect(correcto.status).toBe(429)
    expect(await correcto.text()).not.toContain(martes.grupo.id)

    // Cuando pasa el tiempo que me dijo, el código correcto entra
    vi.setSystemTime(cuerpo.reintentarEn + 1)
    const despues = await entrar(idPublico, codigo)
    expect(despues.status).toBe(200)
    expect(await despues.json()).toEqual({ grupoId: martes.grupo.id })
  })

  it('el bloqueo es por IP y por grupo', async () => {
    const idMartes = await idPublicoDe(martes.grupo.id)
    const codigoMartes = await codigoDe(martes.grupo.id)
    // Dado que una IP quedó bloqueada en "Fútbol de los martes"
    for (let i = 0; i < 6; i++) await entrar(idMartes, otroCodigo(codigoMartes))
    expect((await entrar(idMartes, codigoMartes)).status).toBe(429)

    // Entonces otra IP entra con el código correcto
    expect((await entrar(idMartes, codigoMartes, OTRA_IP)).status).toBe(200)

    // Y la misma IP en otro grupo privado no está bloqueada
    await sembrarGrupoVacio(nube, 'OficinaOficinaOficina1', 'Fútbol de la oficina')
    const idOficina = await idPublicoDe('OficinaOficinaOficina1')
    const codigoOficina = await codigoDe('OficinaOficinaOficina1')
    expect((await entrar(idOficina, otroCodigo(codigoOficina))).status).toBe(403)
    expect((await entrar(idOficina, codigoOficina)).status).toBe(200)
  })

  it('un acierto antes del bloqueo reinicia la cuenta de fallos (caso borde 12)', async () => {
    const idPublico = await idPublicoDe(martes.grupo.id)
    const codigo = await codigoDe(martes.grupo.id)
    const malo = otroCodigo(codigo)
    // Dado que fallé 4 veces y acerté
    for (let i = 0; i < 4; i++) expect((await entrar(idPublico, malo)).status).toBe(403)
    expect((await entrar(idPublico, codigo)).status).toBe(200)
    // Cuando vuelvo a fallar 5 veces
    // Entonces son 5 "Código incorrecto", sin bloqueo
    for (let i = 0; i < 5; i++) expect((await entrar(idPublico, malo)).status).toBe(403)
    // Y recién el sexto fallo seguido bloquea
    expect((await entrar(idPublico, malo)).status).toBe(429)
  })

  it('IPv6: el bloqueo es por prefijo /64, no por IP (rotar dentro de la /64 no sirve)', async () => {
    const idPublico = await idPublicoDe(martes.grupo.id)
    const codigo = await codigoDe(martes.grupo.id)
    const malo = otroCodigo(codigo)
    // Dado que fallé 5 veces desde 5 IPs distintas de la misma /64, escritas de formas distintas
    const misma64 = ['2001:db8:1:2::1', '2001:0DB8:0001:0002::ffff', '2001:db8:1:2:aaaa:bbbb:cccc:dddd', '2001:db8:1:2:0::9', '2001:db8:1:2::1%eth0']
    for (const ip of misma64) expect((await entrar(idPublico, malo, ip)).status).toBe(403)
    // Cuando pruebo desde otra IP de esa /64, aun con el código correcto, me frena
    expect((await entrar(idPublico, codigo, '2001:db8:1:2:1234::5678')).status).toBe(429)
    // Y desde otra /64 entro
    expect((await entrar(idPublico, codigo, '2001:db8:1:3::1')).status).toBe(200)
  })

  it('claveIp: IPv4 entera, IPv6 al prefijo /64 normalizado, IPv4 mapeada como IPv4', () => {
    expect(claveIp('203.0.113.7')).toBe('203.0.113.7')
    expect(claveIp('')).toBe('')
    expect(claveIp('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64')
    expect(claveIp('2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64')
    expect(claveIp('2001:db8::1')).toBe('2001:db8:0:0::/64')
    expect(claveIp('::1')).toBe('0:0:0:0::/64')
    expect(claveIp('fe80::1%eth0')).toBe('fe80:0:0:0::/64')
    expect(claveIp('::ffff:203.0.113.7')).toBe('203.0.113.7')
    expect(claveIp('2001:db8:1:2:3:4:1.2.3.4')).toBe('2001:db8:1:2::/64')
  })

  it(`el grupo se bloquea con más de ${MAX_FALLOS_GRUPO} intentos en 15 min sumando todas las IPs`, async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 11, 1, 21, 0))
    const idPublico = await idPublicoDe(martes.grupo.id)
    const codigo = await codigoDe(martes.grupo.id)
    const malo = otroCodigo(codigo)
    const inicio = Date.now()
    // Dado que 50 IPs distintas fallaron una vez cada una (ninguna pasa su tope de 5)
    for (let i = 0; i < MAX_FALLOS_GRUPO; i++) expect((await entrar(idPublico, malo, `198.51.100.${i + 1}`)).status).toBe(403)
    // Cuando una IP nueva prueba, aun con el código correcto, la nube la frena
    vi.setSystemTime(inicio + 3 * MIN)
    const res = await entrar(idPublico, codigo, '192.0.2.200')
    expect(res.status).toBe(429)
    const cuerpo = (await res.json()) as Json
    expect(cuerpo).toEqual({ error: 'demasiados_intentos', reintentarEn: inicio + 15 * MIN })
    // Y otro grupo privado no está afectado
    await sembrarGrupoVacio(nube, 'OficinaOficinaOficina1', 'Fútbol de la oficina')
    expect((await entrar(await idPublicoDe('OficinaOficinaOficina1'), await codigoDe('OficinaOficinaOficina1'), '192.0.2.200')).status).toBe(200)
    // Y el link sigue entrando
    expect((await pedir(nube, 'GET', `/api/grupos/${martes.grupo.id}`)).status).toBe(200)
    // Cuando vence la ventana, el código correcto entra
    vi.setSystemTime(inicio + 15 * MIN + 1)
    expect((await entrar(idPublico, codigo, '192.0.2.200')).status).toBe(200)
  })

  it('un privado sin código (viejo) lo recibe al primer intento de entrar: cuenta el intento y queda el mismo que muestra el GET', async () => {
    nube.d1.sqlite.prepare('UPDATE grupos SET codigo = NULL WHERE id = ?').run(martes.grupo.id)
    const idPublico = await idPublicoDe(martes.grupo.id)
    // GET ya lo habría generado: lo vuelvo a borrar para simular que nadie abrió el link
    nube.d1.sqlite.prepare('UPDATE grupos SET codigo = NULL WHERE id = ?').run(martes.grupo.id)
    // Cuando alguien prueba un código desde la lista
    const res = await entrar(idPublico, 'ZZZZZZ')
    // Entonces el grupo queda con código guardado, y el intento se cuenta
    const fila = nube.d1.sqlite.prepare('SELECT codigo FROM grupos WHERE id = ?').get(martes.grupo.id) as { codigo: string | null }
    expect(fila.codigo).toMatch(CODIGO)
    expect(res.status).toBe(fila.codigo === 'ZZZZZZ' ? 200 : 403)
    const intentos = nube.d1.sqlite.prepare('SELECT fallos FROM intentos_codigo WHERE clave = ?').get(`${IP}|${idPublico}`) as
      | { fallos: number }
      | undefined
    if (fila.codigo !== 'ZZZZZZ') expect(intentos?.fallos).toBe(1)
    // Y el GET muestra ese mismo código, que entra
    expect(await codigoDe(martes.grupo.id)).toBe(fila.codigo)
    expect((await entrar(idPublico, fila.codigo as string)).status).toBe(200)
  })

  it('sin CF-Connecting-IP (dev local) anda igual', async () => {
    const idPublico = await idPublicoDe(martes.grupo.id)
    const codigo = await codigoDe(martes.grupo.id)
    expect((await entrar(idPublico, otroCodigo(codigo), null)).status).toBe(403)
    expect((await entrar(idPublico, codigo, null)).status).toBe(200)
    expect((await entrar(await idPublicoDe(jueves.grupo.id), undefined, null)).status).toBe(200)
  })

  it('404 si el idPublico no existe; el id secreto no sirve como idPublico', async () => {
    expect((await entrar('NoExisteNoExisteNoEx12')).status).toBe(404)
    expect((await entrar(martes.grupo.id, await codigoDe(martes.grupo.id))).status).toBe(404)
    expect((await entrar(jueves.grupo.id)).status).toBe(404)
  })
})

describe('migración 0005: grupos que ya existían (caso borde 21)', () => {
  /** Worker real sobre un D1 dado (para probar la migración sobre datos viejos). */
  function nubeSobre(d1: D1Memoria) {
    const env = { DB: d1, ASSETS: { fetch: async () => new Response('app') } }
    return (metodo: string, ruta: string, cuerpo?: unknown) =>
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      worker.fetch(
        new Request(`https://x${ruta}`, {
          method: metodo,
          headers: cuerpo === undefined ? {} : { 'content-type': 'application/json' },
          body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        }) as any,
        env as any,
        {} as any,
      )
  }

  it('los públicos siguen públicos con su idPublico; los privados aparecen con candado y se entra con su código', async () => {
    // Dado un D1 con las migraciones hasta 0004: un grupo público y uno privado sin id público
    const d1 = crearD1EnMemoria({ antesDe: '0005' })
    const s = d1.sqlite
    s.prepare('INSERT INTO grupos (id, nombre, creado_en, publico, id_publico, nombre_busqueda) VALUES (?, ?, ?, 1, ?, ?)').run(
      'PublicoViejoPublicoVi1',
      'Público de antes',
      1,
      'IdPublicoViejoIdPubli1',
      'publico de antes',
    )
    s.prepare('INSERT INTO grupos (id, nombre, creado_en) VALUES (?, ?, ?)').run('PrivadoViejoPrivadoVi1', 'Privado de antes', 2)

    // Cuando se aplica la migración nueva
    for (const sql of migracionesDesde('0005')) s.exec(sql)
    const api = nubeSobre(d1)

    // Entonces los dos aparecen en la lista; el público conserva su idPublico
    const lista = (await (await api('GET', '/api/grupos-lista')).json()) as Json[]
    const publico = lista.find((g) => g.nombre === 'Público de antes')
    const privado = lista.find((g) => g.nombre === 'Privado de antes')
    expect(publico).toMatchObject({ idPublico: 'IdPublicoViejoIdPubli1', publico: true })
    expect(privado).toMatchObject({ publico: false })
    expect(privado.idPublico).toMatch(ID_PUBLICO)

    // Y el público se entra directo
    const alPublico = await api('POST', '/api/grupos-lista/IdPublicoViejoIdPubli1/entrar', {})
    expect(await alPublico.json()).toEqual({ grupoId: 'PublicoViejoPublicoVi1' })

    // Y el privado recibe código al abrir el link, y con ese código se entra
    const info = (await (await api('GET', '/api/grupos/PrivadoViejoPrivadoVi1')).json()) as Json
    expect(info.codigo).toMatch(CODIGO)
    expect(info.idPublico).toBe(privado.idPublico)
    const alPrivado = await api('POST', `/api/grupos-lista/${privado.idPublico}/entrar`, { codigo: info.codigo })
    expect(alPrivado.status).toBe(200)
    expect(await alPrivado.json()).toEqual({ grupoId: 'PrivadoViejoPrivadoVi1' })
  })

  it('migración 0006: los grupos viejos sin código reciben uno, distinto por grupo, y se entra con él', async () => {
    const d1 = crearD1EnMemoria({ antesDe: '0006' })
    const s = d1.sqlite
    s.prepare('INSERT INTO grupos (id, nombre, creado_en, id_publico) VALUES (?, ?, ?, ?)').run(
      'SinCodigoSinCodigoSin1',
      'Sin código',
      1,
      'IdPublicoSinCodigoIdP1',
    )
    s.prepare('INSERT INTO grupos (id, nombre, creado_en, id_publico, codigo) VALUES (?, ?, ?, ?, ?)').run(
      'ConCodigoConCodigoCon1',
      'Con código',
      2,
      'IdPublicoConCodigoIdP1',
      'K7P2QX',
    )

    for (const sql of migracionesDesde('0006')) s.exec(sql)

    const filas = s.prepare('SELECT id, codigo FROM grupos ORDER BY creado_en').all() as { id: string; codigo: string }[]
    expect(filas[0].codigo).toMatch(CODIGO)
    expect(filas[1].codigo).toBe('K7P2QX')
    const api = nubeSobre(d1)
    const res = await api('POST', '/api/grupos-lista/IdPublicoSinCodigoIdP1/entrar', { codigo: filas[0].codigo })
    expect(await res.json()).toEqual({ grupoId: 'SinCodigoSinCodigoSin1' })
  })

  it('crea la tabla intentos_codigo', () => {
    const columnas = nube.d1.sqlite
      .prepare("SELECT name FROM pragma_table_info('intentos_codigo') ORDER BY name")
      .all()
      .map((f) => (f as { name: string }).name)
    expect(columnas).toEqual(['clave', 'desde', 'fallos'])
  })
})

