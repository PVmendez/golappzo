// US-12 (#19): hooks de pantalla sobre la capa de datos de cuentas (src/datos/cuenta.ts).
// Agregan lo que necesitan las pantallas: saber cuándo la nube ya confirmó la sesión (para
// redirigir sin parpadeo) y refrescar el perfil al montar, con lo guardado como respaldo sin señal.
import { useEffect, useRef, useState } from 'react'
import type { RespuestaYo, Usuario } from '../../shared/tipos'
import { obtenerSesion, obtenerYo, useSesion, useYo } from '../datos/cuenta'

/**
 * Usuario de la sesión según la nube: undefined mientras pregunta, null si no hay sesión.
 * Sin señal (o si la nube falla) se queda con la sesión guardada en el celular.
 */
export function useSesionConfirmada(): Usuario | null | undefined {
  const { usuario: guardado } = useSesion()
  const guardadoRef = useRef(guardado)
  guardadoRef.current = guardado
  const [confirmado, setConfirmado] = useState<Usuario | null | undefined>(undefined)

  useEffect(() => {
    let vivo = true
    obtenerSesion().then(
      (s) => vivo && setConfirmado(s.usuario),
      () => vivo && setConfirmado(guardadoRef.current ?? null),
    )
    return () => {
      vivo = false
    }
  }, [])

  return confirmado
}

/**
 * Perfil para Mi perfil: lo de `useYo()` (reactivo, con los números locales de US-08) más saber
 * cuándo la nube ya contestó. undefined mientras carga; null si la nube dice que no hay sesión.
 * Sin señal y sin nada guardado, el perfil de la sesión guardada sin grupos.
 */
export function usePerfil(activo: boolean): RespuestaYo | null | undefined {
  const yo = useYo()
  const { usuario } = useSesion()
  const [respuesta, setRespuesta] = useState<'cargando' | 'sin-sesion' | 'listo'>('cargando')

  useEffect(() => {
    if (!activo) return
    let vivo = true
    obtenerYo().then(
      (r) => vivo && setRespuesta(r ? 'listo' : 'sin-sesion'),
      () => vivo && setRespuesta('listo'),
    )
    return () => {
      vivo = false
    }
  }, [activo])

  if (!activo) return undefined
  if (respuesta === 'sin-sesion') return null
  if (yo) return yo
  if (respuesta === 'cargando') return undefined
  return usuario ? { usuario, grupos: [] } : null
}
