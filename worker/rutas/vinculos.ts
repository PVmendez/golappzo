// Vincular la cuenta con un jugador del grupo (US-12): PUT/DELETE /api/grupos/:grupoId/vinculo.
// Una cuenta tiene un jugador por grupo; un jugador tiene una sola cuenta; invitados no.
import { esId, esIdGrupo } from '../../shared/validacion'
import { error, esJson, esObjeto, json, leerJson, mismoOrigen } from '../http'
import { usuarioDeSesion } from './sesion'

const MAX_BYTES_CUERPO = 4096

function esConflictoUnico(e: unknown): boolean {
  return /UNIQUE|constraint/i.test(e instanceof Error ? e.message : String(e))
}

export async function vincular(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  if (!mismoOrigen(request)) return error(403, 'origen no permitido')
  if (!esJson(request)) return error(415, 'el cuerpo debe ser application/json')
  const usuario = await usuarioDeSesion(db, request)
  if (!usuario) return error(401, 'sin sesión')
  if (!esIdGrupo(grupoId)) return error(404, 'grupo no encontrado')
  const cuerpo = await leerJson(request, MAX_BYTES_CUERPO)
  if (!cuerpo.ok) return cuerpo.respuesta
  const valor = cuerpo.valor
  if (!esObjeto(valor) || Object.keys(valor).some((k) => k !== 'jugadorId') || !esId(valor.jugadorId)) {
    return error(400, 'se espera { jugadorId }')
  }
  const jugadorId = valor.jugadorId

  const jugador = await db
    .prepare('SELECT invitado FROM jugadores WHERE id = ?1 AND grupo_id = ?2')
    .bind(jugadorId, grupoId)
    .first<{ invitado: number }>()
  if (!jugador) return error(404, 'el jugador no existe en este grupo')
  if (jugador.invitado === 1) return error(400, 'los invitados no se vinculan')

  const dueno = await db.prepare('SELECT usuario_id FROM vinculos WHERE jugador_id = ?').bind(jugadorId).first<{ usuario_id: string }>()
  if (dueno && dueno.usuario_id !== usuario.id) return error(409, 'jugador_vinculado')
  if (dueno) return json({ jugadorId })

  try {
    // Reemplaza el vínculo anterior de esta cuenta en el grupo, en una sola transacción.
    await db.batch([
      db.prepare('DELETE FROM vinculos WHERE usuario_id = ?1 AND grupo_id = ?2').bind(usuario.id, grupoId),
      db
        .prepare('INSERT INTO vinculos (usuario_id, grupo_id, jugador_id, creado_en) VALUES (?1, ?2, ?3, ?4)')
        .bind(usuario.id, grupoId, jugadorId, Date.now()),
    ])
  } catch (e) {
    // Otra cuenta lo vinculó entre la consulta y la escritura.
    if (esConflictoUnico(e)) return error(409, 'jugador_vinculado')
    throw e
  }
  return json({ jugadorId })
}

export async function desvincular(db: D1Database, grupoId: string, request: Request): Promise<Response> {
  if (!mismoOrigen(request)) return error(403, 'origen no permitido')
  const usuario = await usuarioDeSesion(db, request)
  if (!usuario) return error(401, 'sin sesión')
  if (esIdGrupo(grupoId)) {
    await db.prepare('DELETE FROM vinculos WHERE usuario_id = ?1 AND grupo_id = ?2').bind(usuario.id, grupoId).run()
  }
  return json({ ok: true })
}
