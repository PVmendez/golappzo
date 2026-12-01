// US-12 (#19) Cuenta de Google opcional: sesión (GET/POST/DELETE /api/sesion) y perfil
// (GET /api/yo). El Worker real corre contra un D1 en memoria; "Google" es falso: un par RSA
// generado con WebCrypto y el fetch global de las certs mockeado (tests/unit/google.ts).
//
// Interfaz que asumen estos tests (docs/arquitectura.md, US-12):
// - Env suma `GOOGLE_CLIENT_ID?: string` (var pública). Vacío/ausente = login apagado.
// - GET /api/sesion → 200 RespuestaSesion { usuario: Usuario | null, googleClientId: string | null }.
// - POST /api/sesion { credencial } → verifica RS256 con https://www.googleapis.com/oauth2/v3/certs,
//   iss ∈ {accounts.google.com, https://accounts.google.com}, aud = GOOGLE_CLIENT_ID, exp vigente.
//   200 { usuario: { id: sub, nombre: name, foto: picture, nombreJugador } } + Set-Cookie (US-14:
//   nombreJugador null hasta que lo confirma con PUT /api/yo/nombre)
//   `golappzo_sesion=<token>; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`.
//   401 token inválido; 503 sin client ID.
// - DELETE /api/sesion → 200 { ok: true } siempre, Set-Cookie con Max-Age=0.
// - D1 (migrations/0003_cuentas.sql): `usuarios` (id, nombre, foto, creado_en, actualizado_en),
//   sin email; `sesiones` (token_hash = SHA-256 hex del token, usuario_id, creada_en, vence_en).
// - GET /api/yo → 401 sin sesión; 200 RespuestaYo { usuario, grupos: GrupoDeUsuario[] } con stats
//   calculadas con calcularEstadisticas (shared/estadisticas.ts).
// - CSRF: POST/PUT/DELETE con `Origin` de otro host → 4xx; con cuerpo, exige content-type JSON.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { calcularEstadisticas } from '../shared/estadisticas'
import { datosGrupo, sembrarGrupo } from '../tests/unit/escenarios'
import { CLIENT_ID_PRUEBA, cookieDe, crearGoogleFalso, entrar, generarParRsa, pedir, type GoogleFalso } from '../tests/unit/google'
import { crearNube, type Nube } from '../tests/unit/nube'

// Respuestas JSON de la API sin tipar (el contrato se verifica con los expect).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

const JUAN = { sub: '110248495921238986420', name: 'Juan Pérez', picture: 'https://lh3.googleusercontent.com/a/juan', email: 'juan.perez@gmail.com' }
const ANA = { sub: '220248495921238986421', name: 'Ana Gómez', picture: 'https://lh3.googleusercontent.com/a/ana', email: 'ana@gmail.com' }

let google: GoogleFalso
let nube: Nube

async function sha256Hex(texto: string): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function filas(sql: string, ...params: (string | number)[]): Record<string, unknown>[] {
  return nube.d1.sqlite
    .prepare(sql)
    .all(...params)
    .map((f) => ({ ...(f as Record<string, unknown>) }))
}

async function postSesion(credencial: string, extra: { headers?: Record<string, string> } = {}) {
  return pedir(nube, 'POST', '/api/sesion', { cuerpo: { credencial }, headers: extra.headers })
}

beforeAll(async () => {
  google = await crearGoogleFalso()
})

beforeEach(() => {
  nube = crearNube({ googleClientId: CLIENT_ID_PRUEBA })
  vi.stubGlobal('fetch', google.fetch)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('GET /api/sesion (US-12)', () => {
  it('la app sigue andando sin cuenta: sin cookie responde usuario null y el client ID público', async () => {
    // Dado que nunca entré con Google
    // Cuando la app pregunta por la sesión
    const res = await pedir(nube, 'GET', '/api/sesion')
    // Entonces no hay usuario y sabe con qué client ID mostrar el botón
    expect(res.status).toBe(200)
    expect(await res.json() as Json).toEqual({ usuario: null, googleClientId: CLIENT_ID_PRUEBA })
  })

  it('sin GOOGLE_CLIENT_ID configurado, googleClientId viene null (el Inicio no muestra el botón)', async () => {
    nube = crearNube()
    const res = await pedir(nube, 'GET', '/api/sesion')
    expect(res.status).toBe(200)
    expect(await res.json() as Json).toEqual({ usuario: null, googleClientId: null })
  })

  it('con una cookie inventada responde usuario null (no 401)', async () => {
    const res = await pedir(nube, 'GET', '/api/sesion', { cookie: 'golappzo_sesion=inventada' })
    expect(res.status).toBe(200)
    expect((await res.json() as Json).usuario).toBeNull()
  })
})

describe('POST /api/sesion: entrar con Google (US-12)', () => {
  it('entrar con Google: con un ID token válido crea el usuario, la sesión y la cookie HttpOnly', async () => {
    // Dado que estoy en el inicio con señal
    // Cuando toco "Entrar con Google" y elijo mi cuenta (Google le da un ID token a la app)
    const res = await postSesion(await google.token(JUAN))

    // Entonces la nube devuelve mi nombre y mi foto
    expect(res.status).toBe(200)
    expect(await res.json() as Json).toEqual({ usuario: { id: JUAN.sub, nombre: JUAN.name, foto: JUAN.picture, nombreJugador: null } })

    // Y deja la sesión en una cookie HttpOnly, Secure, SameSite=Lax, de 30 días
    const setCookie = res.headers.get('set-cookie') ?? ''
    expect(setCookie).toMatch(/^golappzo_sesion=[^;]{20,}/)
    expect(setCookie).toMatch(/;\s*HttpOnly/i)
    expect(setCookie).toMatch(/;\s*Secure/i)
    expect(setCookie).toMatch(/;\s*SameSite=Lax/i)
    expect(setCookie).toMatch(/;\s*Path=\//i)
    expect(setCookie).toMatch(/;\s*Max-Age=2592000/i)

    // Y la sesión queda abierta: GET /api/sesion con la cookie me trae
    const cookie = cookieDe(res)
    const sesion = await pedir(nube, 'GET', '/api/sesion', { cookie })
    expect(await sesion.json() as Json).toEqual({
      usuario: { id: JUAN.sub, nombre: JUAN.name, foto: JUAN.picture, nombreJugador: null },
      googleClientId: CLIENT_ID_PRUEBA,
    })
  })

  it('la base guarda solo el hash del token de sesión, nunca el token', async () => {
    const res = await postSesion(await google.token(JUAN))
    const token = cookieDe(res).slice('golappzo_sesion='.length)
    const sesiones = filas('SELECT * FROM sesiones')
    expect(sesiones).toHaveLength(1)
    expect(sesiones[0]).toMatchObject({ token_hash: await sha256Hex(token), usuario_id: JUAN.sub })
    expect(JSON.stringify(sesiones)).not.toContain(token)
    // vence en ~30 días
    const venceEn = sesiones[0].vence_en as number
    expect(venceEn - Date.now()).toBeGreaterThan(29 * 24 * 3600_000)
    expect(venceEn - Date.now()).toBeLessThanOrEqual(30 * 24 * 3600_000 + 60_000)
  })

  it('la base no guarda el email de Google (caso borde 23)', async () => {
    await postSesion(await google.token(JUAN))
    const columnas = filas("SELECT name FROM pragma_table_info('usuarios')").map((f) => f.name)
    expect(columnas).toEqual(expect.arrayContaining(['id', 'nombre', 'foto']))
    expect(columnas.join(',')).not.toMatch(/mail/i)
    expect(JSON.stringify(filas('SELECT * FROM usuarios'))).not.toContain(JUAN.email)
  })

  it('cada entrada actualiza nombre y foto, sin duplicar el usuario', async () => {
    await postSesion(await google.token(JUAN))
    const res = await postSesion(await google.token({ ...JUAN, name: 'Juancito', picture: 'https://lh3.googleusercontent.com/a/nueva' }))
    expect(res.status).toBe(200)
    expect(filas('SELECT id, nombre, foto FROM usuarios')).toEqual([
      { id: JUAN.sub, nombre: 'Juancito', foto: 'https://lh3.googleusercontent.com/a/nueva' },
    ])
  })

  it('acepta iss "accounts.google.com" sin https', async () => {
    const res = await postSesion(await google.token(JUAN, { payload: { iss: 'accounts.google.com' } }))
    expect(res.status).toBe(200)
  })

  it('pide las certs de Google y las reutiliza (cache en memoria)', async () => {
    const antes = google.pedidosCerts()
    expect((await postSesion(await google.token(JUAN))).status).toBe(200)
    expect((await postSesion(await google.token(ANA))).status).toBe(200)
    expect(google.pedidosCerts() - antes).toBeLessThanOrEqual(1)
  })

  describe('token rechazado → 401, sin usuario, sin sesión y sin cookie', () => {
    async function rechazado(credencial: string) {
      const res = await postSesion(credencial)
      expect(res.status).toBe(401)
      expect(res.headers.get('set-cookie') ?? '').not.toMatch(/golappzo_sesion=[^;]+/)
      expect(filas('SELECT * FROM usuarios')).toEqual([])
      expect(filas('SELECT * FROM sesiones')).toEqual([])
    }

    it('firma inválida (firmado con otra clave)', async () => {
      const otra = await generarParRsa()
      await rechazado(await google.token(JUAN, { clavePrivada: otra.privateKey }))
    })

    it('payload adulterado después de firmar', async () => {
      const [h, , f] = (await google.token(JUAN)).split('.')
      const trucho = btoa(JSON.stringify({ iss: 'https://accounts.google.com', aud: CLIENT_ID_PRUEBA, sub: ANA.sub, name: 'Ana', exp: Math.floor(Date.now() / 1000) + 3600 }))
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '')
      await rechazado(`${h}.${trucho}.${f}`)
    })

    it('aud de otra app', async () => {
      await rechazado(await google.token(JUAN, { payload: { aud: 'otra-app.apps.googleusercontent.com' } }))
    })

    it('iss que no es Google', async () => {
      await rechazado(await google.token(JUAN, { payload: { iss: 'https://accounts.trucho.com' } }))
    })

    it('exp vencido', async () => {
      const haceUnaHora = Math.floor(Date.now() / 1000) - 3600
      await rechazado(await google.token(JUAN, { payload: { exp: haceUnaHora, iat: haceUnaHora - 3600 } }))
    })

    it('kid que no está en las certs', async () => {
      await rechazado(await google.token(JUAN, { kid: 'otra-clave' }))
    })

    it('algo que no es un JWT', async () => {
      await rechazado('no-es-un-jwt')
    })
  })

  it('sin GOOGLE_CLIENT_ID configurado responde 503 y no crea nada', async () => {
    nube = crearNube()
    const res = await postSesion(await google.token(JUAN))
    expect(res.status).toBe(503)
    expect(res.headers.get('set-cookie') ?? '').not.toMatch(/golappzo_sesion=[^;]+/)
    expect(filas('SELECT * FROM sesiones')).toEqual([])
  })

  it('cuerpo sin credencial o que no es JSON → 4xx', async () => {
    // 400 (cuerpo inválido) o 401 (token inválido); nunca 404 ni 5xx
    expect([400, 401]).toContain((await pedir(nube, 'POST', '/api/sesion', { cuerpo: {} })).status)
    const noJson = await pedir(nube, 'POST', '/api/sesion', { cuerpo: 'credencial=x', headers: { 'content-type': 'text/plain' } })
    expect([400, 401, 415]).toContain(noJson.status)
  })
})

describe('DELETE /api/sesion: salir (US-12)', () => {
  it('"Salir" borra la sesión en la nube y la cookie', async () => {
    // Dado que entré con Google
    const cookie = await entrar(nube, google, JUAN)
    // Cuando toco "Salir"
    const res = await pedir(nube, 'DELETE', '/api/sesion', { cookie })
    // Entonces la nube responde ok, borra la cookie y la sesión deja de valer
    expect(res.status).toBe(200)
    expect(await res.json() as Json).toEqual({ ok: true })
    expect(res.headers.get('set-cookie') ?? '').toMatch(/golappzo_sesion=;?.*Max-Age=0/i)
    expect(filas('SELECT * FROM sesiones')).toEqual([])
    expect((await (await pedir(nube, 'GET', '/api/sesion', { cookie })).json() as Json).usuario).toBeNull()
    expect((await pedir(nube, 'GET', '/api/yo', { cookie })).status).toBe(401)
  })

  it('sin sesión también responde 200 { ok: true }', async () => {
    const res = await pedir(nube, 'DELETE', '/api/sesion')
    expect(res.status).toBe(200)
    expect(await res.json() as Json).toEqual({ ok: true })
  })

  it('salir en un celular no cierra la sesión de otro', async () => {
    const enUno = await entrar(nube, google, JUAN)
    const enOtro = await entrar(nube, google, JUAN)
    await pedir(nube, 'DELETE', '/api/sesion', { cookie: enUno })
    expect((await (await pedir(nube, 'GET', '/api/sesion', { cookie: enOtro })).json() as Json).usuario).toMatchObject({ id: JUAN.sub })
  })
})

describe('sesión vencida (caso borde 22)', () => {
  it('con la sesión vencida, /api/sesion da usuario null y /api/yo 401', async () => {
    const cookie = await entrar(nube, google, JUAN)
    nube.d1.sqlite.prepare('UPDATE sesiones SET vence_en = ?').run(Date.now() - 1000)
    expect((await (await pedir(nube, 'GET', '/api/sesion', { cookie })).json() as Json).usuario).toBeNull()
    expect((await pedir(nube, 'GET', '/api/yo', { cookie })).status).toBe(401)
  })
})

describe('CSRF en pedidos con cookie (US-12)', () => {
  it('un DELETE /api/sesion desde otro origen no cierra la sesión', async () => {
    const cookie = await entrar(nube, google, JUAN)
    const res = await pedir(nube, 'DELETE', '/api/sesion', { cookie, headers: { origin: 'https://malo.example' } })
    expect(res.status).toBeGreaterThanOrEqual(400)
    expect(res.status).toBeLessThan(500)
    expect(filas('SELECT * FROM sesiones')).toHaveLength(1)
  })

  it('el mismo origen sí pasa', async () => {
    const cookie = await entrar(nube, google, JUAN)
    const res = await pedir(nube, 'DELETE', '/api/sesion', { cookie, headers: { origin: 'https://x' } })
    expect(res.status).toBe(200)
  })
})

describe('GET /api/yo: Mi perfil (US-12)', () => {
  it('sin sesión responde 401', async () => {
    expect((await pedir(nube, 'GET', '/api/yo')).status).toBe(401)
    expect((await pedir(nube, 'GET', '/api/yo', { cookie: 'golappzo_sesion=inventada' })).status).toBe(401)
  })

  it('sin vínculos devuelve el usuario y grupos vacío', async () => {
    const cookie = await entrar(nube, google, JUAN)
    const res = await pedir(nube, 'GET', '/api/yo', { cookie })
    expect(res.status).toBe(200)
    expect(await res.json() as Json).toEqual({ usuario: { id: JUAN.sub, nombre: JUAN.name, foto: JUAN.picture, nombreJugador: null }, grupos: [] })
  })

  it('ver todos mis grupos en otro celular: cada grupo vinculado con PJ, G, A y estrellas calculados por la nube', async () => {
    // Dado que vinculé mi jugador en "Los del jueves" (como Juan) y en "Fútbol de la oficina" (como Tincho)
    const jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves')
    const oficina = datosGrupo('OficinaOficinaOficina1', 'Fútbol de la oficina')
    await sembrarGrupo(nube, jueves)
    await sembrarGrupo(nube, oficina)
    const enElViejo = await entrar(nube, google, JUAN)
    expect((await pedir(nube, 'PUT', `/api/grupos/${jueves.grupo.id}/vinculo`, { cookie: enElViejo, cuerpo: { jugadorId: jueves.id('Juan') } })).status).toBe(200)
    expect((await pedir(nube, 'PUT', `/api/grupos/${oficina.grupo.id}/vinculo`, { cookie: enElViejo, cuerpo: { jugadorId: oficina.id('Tincho') } })).status).toBe(200)

    // Cuando entro con Google en un celular nuevo y pido mi perfil
    const enElNuevo = await entrar(nube, google, JUAN)
    const res = await pedir(nube, 'GET', '/api/yo', { cookie: enElNuevo })

    // Entonces vienen los dos grupos con mis partidos, goles, asistencias y estrellas
    expect(res.status).toBe(200)
    const yo = (await res.json()) as { usuario: unknown; grupos: Record<string, unknown>[] }
    expect(yo.usuario).toEqual({ id: JUAN.sub, nombre: JUAN.name, foto: JUAN.picture, nombreJugador: null })
    const porGrupo = Object.fromEntries(yo.grupos.map((g) => [g.grupoId, g]))
    expect(Object.keys(porGrupo).sort()).toEqual([jueves.grupo.id, oficina.grupo.id].sort())

    // Juan en los jueves: P1 y P2 terminados (P3 en curso no cuenta), 2 goles (uno deshecho), 1 asistencia, ★ 4 (de Tincho, su único compañero)
    expect(porGrupo[jueves.grupo.id]).toEqual({
      grupoId: jueves.grupo.id,
      nombre: 'Los del jueves',
      publico: false,
      jugadorId: jueves.id('Juan'),
      jugadorNombre: 'Juan',
      pj: 2,
      goles: 2,
      asistencias: 1,
      victorias: 2,
      empates: 0,
      derrotas: 0,
      estrellas: { cantidad: 1, suma: 4 },
    })
    // Tincho en la oficina: 2 PJ, 1 gol, 1 asistencia, sin estrellas
    expect(porGrupo[oficina.grupo.id]).toMatchObject({
      nombre: 'Fútbol de la oficina',
      jugadorId: oficina.id('Tincho'),
      jugadorNombre: 'Tincho',
      pj: 2,
      goles: 1,
      asistencias: 1,
      victorias: 2,
      empates: 0,
      derrotas: 0,
      estrellas: { cantidad: 0, suma: 0 },
    })

    // Y coinciden con calcularEstadisticas (las mismas funciones puras de US-08)
    const fila = calcularEstadisticas(jueves.partidos, jueves.partidoJugadores, jueves.eventos, jueves.jugadores).find(
      (f) => f.jugadorId === jueves.id('Juan'),
    )!
    expect(porGrupo[jueves.grupo.id]).toMatchObject({
      pj: fila.pj,
      goles: fila.goles,
      asistencias: fila.asistencias,
      victorias: fila.victorias,
      empates: fila.empates,
      derrotas: fila.derrotas,
    })
  })

  it('un jugador vinculado que todavía no jugó tiene todo en cero', async () => {
    const jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves')
    await sembrarGrupo(nube, jueves)
    const cookie = await entrar(nube, google, JUAN)
    // Primo es invitado (no se puede vincular): agrego a Fede, habitual sin partidos
    const fede = { id: crypto.randomUUID(), grupoId: jueves.grupo.id, nombre: 'Fede', invitado: false, creadoEn: jueves.grupo.creadoEn + 100 }
    await pedir(nube, 'POST', `/api/grupos/${jueves.grupo.id}/sync`, {
      cuerpo: { jugadores: [fede], partidos: [], partidoJugadores: [], eventos: [] },
    })
    expect((await pedir(nube, 'PUT', `/api/grupos/${jueves.grupo.id}/vinculo`, { cookie, cuerpo: { jugadorId: fede.id } })).status).toBe(200)
    const yo = await (await pedir(nube, 'GET', '/api/yo', { cookie })).json() as Json
    expect(yo.grupos).toEqual([
      expect.objectContaining({ jugadorId: fede.id, jugadorNombre: 'Fede', pj: 0, goles: 0, asistencias: 0, estrellas: { cantidad: 0, suma: 0 } }),
    ])
  })

  it('no muestra los vínculos de otra cuenta', async () => {
    const jueves = datosGrupo('JuevesJuevesJueves1234', 'Los del jueves')
    await sembrarGrupo(nube, jueves)
    const deAna = await entrar(nube, google, ANA)
    await pedir(nube, 'PUT', `/api/grupos/${jueves.grupo.id}/vinculo`, { cookie: deAna, cuerpo: { jugadorId: jueves.id('Pedro') } })
    const deJuan = await entrar(nube, google, JUAN)
    expect((await (await pedir(nube, 'GET', '/api/yo', { cookie: deJuan })).json() as Json).grupos).toEqual([])
  })
})
