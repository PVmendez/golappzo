import { Outlet } from 'react-router'
import { useSincronizacionGlobal } from '../datos/hooks'

/** Raíz de la app: sube los pendientes de todos los grupos del celular mientras está abierta. */
export function Raiz() {
  useSincronizacionGlobal()
  return <Outlet />
}
