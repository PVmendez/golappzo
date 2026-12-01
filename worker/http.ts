export function json(datos: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(datos, { status, headers: { 'cache-control': 'no-store', ...headers } })
}

export function error(status: number, mensaje: string): Response {
  return json({ error: mensaje }, status)
}

/** true si el pedido declara un cuerpo JSON (content-type application/json). */
export function esJson(request: Request): boolean {
  return (request.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')
}

/**
 * CSRF (US-12): en pedidos que cambian algo y usan la cookie de sesión, si el navegador manda
 * `Origin`, tiene que ser el mismo host que la API. Sin `Origin` (pedidos del mismo origen en
 * navegadores viejos, herramientas) se acepta: la cookie es SameSite=Lax y los cuerpos exigen
 * content-type JSON, que un formulario de otro sitio no puede mandar.
 */
export function mismoOrigen(request: Request): boolean {
  const origen = request.headers.get('origin')
  if (origen === null) return true
  try {
    return new URL(origen).host === new URL(request.url).host
  } catch {
    return false
  }
}

/** Lee un cuerpo JSON chico: 413 si pasa de `maxBytes`, 400 si no es JSON. */
export async function leerJson(request: Request, maxBytes: number): Promise<{ ok: true; valor: unknown } | { ok: false; respuesta: Response }> {
  const largo = Number(request.headers.get('content-length') ?? '0')
  if (largo > maxBytes) return { ok: false, respuesta: error(413, 'cuerpo demasiado grande') }
  const texto = await request.text()
  if (new TextEncoder().encode(texto).length > maxBytes) return { ok: false, respuesta: error(413, 'cuerpo demasiado grande') }
  try {
    return { ok: true, valor: JSON.parse(texto) }
  } catch {
    return { ok: false, respuesta: error(400, 'el cuerpo no es JSON') }
  }
}

export function esObjeto(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}
