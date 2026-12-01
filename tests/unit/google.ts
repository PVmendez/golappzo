// "Google" falso para tests del Worker (US-12 #19): genera un par RSA con WebCrypto, firma ID
// tokens RS256 como los de Google Identity Services y sirve las claves públicas en
// https://www.googleapis.com/oauth2/v3/certs a través de un fetch falso (para vi.stubGlobal).
// Es infraestructura de tests: no se usa en producción.
import type { Nube } from './nube'

export const URL_CERTS_GOOGLE = 'https://www.googleapis.com/oauth2/v3/certs'
export const CLIENT_ID_PRUEBA = '1234567890-prueba.apps.googleusercontent.com'

const ALGORITMO = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }

export interface PerfilGoogle {
  sub: string
  name: string
  picture?: string
  email?: string
}

export interface OpcionesToken {
  /** Campos del payload a pisar o agregar (aud, iss, exp...). */
  payload?: Record<string, unknown>
  /** Firmar con otra clave privada (firma inválida). */
  clavePrivada?: CryptoKey
  kid?: string
}

export interface GoogleFalso {
  clientId: string
  kid: string
  /** ID token firmado con la clave de "Google" (válido salvo que `opciones` diga otra cosa). */
  token(perfil: PerfilGoogle, opciones?: OpcionesToken): Promise<string>
  /** fetch para vi.stubGlobal: responde las certs y falla con cualquier otra URL. */
  fetch: typeof fetch
  /** Cuántas veces se pidieron las certs. */
  pedidosCerts: () => number
}

function base64url(bytes: Uint8Array): string {
  let binario = ''
  for (const b of bytes) binario += String.fromCharCode(b)
  return btoa(binario).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const textoABase64url = (texto: string) => base64url(new TextEncoder().encode(texto))

export async function generarParRsa(): Promise<CryptoKeyPair> {
  return (await crypto.subtle.generateKey(ALGORITMO, true, ['sign', 'verify'])) as CryptoKeyPair
}

export async function crearGoogleFalso(clientId = CLIENT_ID_PRUEBA): Promise<GoogleFalso> {
  const par = await generarParRsa()
  const kid = 'clave-de-prueba-1'
  const jwk = { ...(await crypto.subtle.exportKey('jwk', par.publicKey)), kid, alg: 'RS256', use: 'sig' }
  delete (jwk as { key_ops?: unknown }).key_ops
  delete (jwk as { ext?: unknown }).ext
  let pedidos = 0

  async function token(perfil: PerfilGoogle, opciones: OpcionesToken = {}): Promise<string> {
    const ahora = Math.floor(Date.now() / 1000)
    const header = { alg: 'RS256', kid: opciones.kid ?? kid, typ: 'JWT' }
    const payload = {
      iss: 'https://accounts.google.com',
      azp: clientId,
      aud: clientId,
      sub: perfil.sub,
      email: perfil.email ?? `${perfil.sub}@gmail.com`,
      email_verified: true,
      name: perfil.name,
      picture: perfil.picture ?? `https://lh3.googleusercontent.com/a/${perfil.sub}`,
      iat: ahora - 10,
      exp: ahora + 3600,
      ...opciones.payload,
    }
    const firmado = `${textoABase64url(JSON.stringify(header))}.${textoABase64url(JSON.stringify(payload))}`
    const firma = await crypto.subtle.sign(ALGORITMO.name, opciones.clavePrivada ?? par.privateKey, new TextEncoder().encode(firmado))
    return `${firmado}.${base64url(new Uint8Array(firma))}`
  }

  const fetchFalso = (async (entrada: RequestInfo | URL) => {
    const url = entrada instanceof Request ? entrada.url : String(entrada)
    if (url.startsWith(URL_CERTS_GOOGLE)) {
      pedidos++
      return Response.json({ keys: [jwk] }, { headers: { 'cache-control': 'public, max-age=21600, must-revalidate' } })
    }
    throw new TypeError(`fetch inesperado en el test: ${url}`)
  }) as typeof fetch

  return { clientId, kid, token, fetch: fetchFalso, pedidosCerts: () => pedidos }
}

/** Valor para el header `cookie` sacado del Set-Cookie de una respuesta (`golappzo_sesion=...`). */
export function cookieDe(res: Response): string {
  const setCookie = res.headers.get('set-cookie') ?? ''
  const par = setCookie.split(';')[0].trim()
  if (!par.startsWith('golappzo_sesion=')) throw new Error(`la respuesta no trae la cookie de sesión: "${setCookie}"`)
  return par
}

/** Entra con Google en la nube y devuelve la cookie de sesión. */
export async function entrar(nube: Nube, google: GoogleFalso, perfil: PerfilGoogle): Promise<string> {
  const res = await nube.fetch('https://x/api/sesion', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ credencial: await google.token(perfil) }),
  })
  if (res.status !== 200) throw new Error(`no se pudo entrar: ${res.status} ${await res.text()}`)
  return cookieDe(res)
}

/** Pedido JSON a la nube con cookie opcional. */
export function pedir(
  nube: Nube,
  metodo: string,
  ruta: string,
  { cookie, cuerpo, headers = {} }: { cookie?: string; cuerpo?: unknown; headers?: Record<string, string> } = {},
): Promise<Response> {
  const h: Record<string, string> = { ...headers }
  if (cookie) h.cookie = cookie
  if (cuerpo !== undefined && !('content-type' in h)) h['content-type'] = 'application/json'
  return nube.fetch(`https://x${ruta}`, {
    method: metodo,
    headers: h,
    body: cuerpo === undefined ? undefined : typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo),
  })
}
