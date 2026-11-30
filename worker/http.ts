export function json(datos: unknown, status = 200): Response {
  return Response.json(datos, { status, headers: { 'cache-control': 'no-store' } })
}

export function error(status: number, mensaje: string): Response {
  return json({ error: mensaje }, status)
}
