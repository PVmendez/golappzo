// Verificación del ID token de Google Identity Services (US-12) con WebCrypto, sin librerías.
// Firma RS256 con las claves públicas de Google (cache en memoria según `cache-control`),
// `iss` de Google, `aud` = nuestro client ID y `exp` vigente.

export const URL_CERTS_GOOGLE = 'https://www.googleapis.com/oauth2/v3/certs'
const EMISORES = new Set(['accounts.google.com', 'https://accounts.google.com'])
const ALGORITMO = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const
/** Tolerancia de reloj para exp/iat, en segundos. */
const TOLERANCIA_S = 60
/** Si llega un kid desconocido, volver a pedir las claves como mucho cada este tiempo. */
const REFRESCO_MINIMO_MS = 5 * 60_000
const MAX_LARGO_TOKEN = 4096

export interface PerfilGoogle {
  sub: string
  nombre: string
  foto: string | null
}

interface JwkGoogle {
  kid?: string
  kty?: string
  n?: string
  e?: string
}

let cache: { claves: Map<string, CryptoKey>; venceEn: number; pedidoEn: number } | null = null

function base64urlABytes(texto: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(texto)) throw new Error('base64url inválido')
  const b64 = texto.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (texto.length % 4)) % 4)
  const binario = atob(b64)
  const bytes = new Uint8Array(binario.length)
  for (let i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i)
  return bytes
}

function decodificarJson(parte: string): Record<string, unknown> {
  const valor: unknown = JSON.parse(new TextDecoder().decode(base64urlABytes(parte)))
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) throw new Error('JSON inválido')
  return valor as Record<string, unknown>
}

function maxAge(cacheControl: string | null): number {
  const m = /max-age=(\d+)/i.exec(cacheControl ?? '')
  return m ? Number(m[1]) * 1000 : 60 * 60_000
}

async function pedirClaves(ahora: number): Promise<Map<string, CryptoKey>> {
  const res = await fetch(URL_CERTS_GOOGLE)
  if (!res.ok) throw new Error(`certs de Google: HTTP ${res.status}`)
  const datos = (await res.json()) as { keys?: JwkGoogle[] }
  const claves = new Map<string, CryptoKey>()
  for (const k of datos.keys ?? []) {
    if (!k.kid || k.kty !== 'RSA' || !k.n || !k.e) continue
    const clave = await crypto.subtle.importKey('jwk', { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true }, ALGORITMO, false, ['verify'])
    claves.set(k.kid, clave)
  }
  cache = { claves, venceEn: ahora + maxAge(res.headers.get('cache-control')), pedidoEn: ahora }
  return claves
}

async function claveDe(kid: string, ahora: number): Promise<CryptoKey | undefined> {
  if (cache && ahora < cache.venceEn) {
    const clave = cache.claves.get(kid)
    if (clave || ahora - cache.pedidoEn < REFRESCO_MINIMO_MS) return clave
  }
  return (await pedirClaves(ahora)).get(kid)
}

/** Solo para tests: olvida las claves cacheadas. */
export function olvidarClavesGoogle(): void {
  cache = null
}

function textoCorto(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null
  const limpio = v.trim()
  return limpio.length === 0 ? null : [...limpio].slice(0, max).join('')
}

/**
 * Verifica el ID token y devuelve sub, nombre y foto; null si no vale por cualquier motivo
 * (forma, firma, emisor, audiencia, vencimiento). Puede tirar si no se pueden bajar las
 * claves de Google (error de la nube, no del token).
 */
export async function verificarIdToken(token: string, clientId: string, ahora = Date.now()): Promise<PerfilGoogle | null> {
  if (token.length > MAX_LARGO_TOKEN) return null
  const partes = token.split('.')
  if (partes.length !== 3) return null
  let header: Record<string, unknown>
  let payload: Record<string, unknown>
  let firma: Uint8Array<ArrayBuffer>
  try {
    header = decodificarJson(partes[0])
    payload = decodificarJson(partes[1])
    firma = base64urlABytes(partes[2])
  } catch {
    return null
  }
  if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null

  const clave = await claveDe(header.kid, ahora)
  if (!clave) return null
  const firmado = new TextEncoder().encode(`${partes[0]}.${partes[1]}`)
  if (!(await crypto.subtle.verify(ALGORITMO, clave, firma, firmado))) return null

  const segundos = ahora / 1000
  if (typeof payload.iss !== 'string' || !EMISORES.has(payload.iss)) return null
  const aud = payload.aud
  if (!(aud === clientId || (Array.isArray(aud) && aud.includes(clientId)))) return null
  if (typeof payload.exp !== 'number' || payload.exp + TOLERANCIA_S < segundos) return null
  if (typeof payload.iat === 'number' && payload.iat - TOLERANCIA_S > segundos) return null
  const sub = payload.sub
  if (typeof sub !== 'string' || !/^[0-9A-Za-z_-]{1,64}$/.test(sub)) return null

  const nombre = textoCorto(payload.name, 80) ?? textoCorto(payload.given_name, 80) ?? 'Jugador'
  const foto = textoCorto(payload.picture, 500)
  return { sub, nombre, foto: foto && foto.startsWith('https://') ? foto : null }
}
