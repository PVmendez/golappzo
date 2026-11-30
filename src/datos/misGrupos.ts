// Grupos abiertos en este celular (spec 0.2). Estado local: no se sincroniza.
// localStorage `golappzo:grupos` = MiGrupo[] ordenado del último usado al más viejo.
import type { Grupo, Id } from '../../shared/tipos'

export interface MiGrupo {
  id: Id
  nombre: string
  /** epoch ms del último uso en este celular */
  ultimoUso: number
}

export const CLAVE_MIS_GRUPOS = 'golappzo:grupos'
const EVENTO_CAMBIO = 'golappzo:mis-grupos'

function leerCrudo(): string | null {
  try {
    return localStorage.getItem(CLAVE_MIS_GRUPOS)
  } catch {
    return null
  }
}

function leer(crudo = leerCrudo()): MiGrupo[] {
  try {
    if (!crudo) return []
    const datos: unknown = JSON.parse(crudo)
    if (!Array.isArray(datos)) return []
    return datos.filter(
      (g): g is MiGrupo =>
        typeof g === 'object' && g !== null && typeof g.id === 'string' && typeof g.nombre === 'string' &&
        typeof g.ultimoUso === 'number',
    )
  } catch {
    return []
  }
}

function escribir(grupos: MiGrupo[]) {
  try {
    localStorage.setItem(CLAVE_MIS_GRUPOS, JSON.stringify(grupos))
  } catch {
    // Sin localStorage (modo privado, cuota llena): la app sigue andando sin la lista.
  }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(EVENTO_CAMBIO))
}

let cache: { crudo: string | null; grupos: MiGrupo[] } = { crudo: null, grupos: [] }

/** Grupos de este celular, del último usado al más viejo. Devuelve el mismo arreglo mientras no cambie. */
export function listarMisGrupos(): MiGrupo[] {
  const crudo = leerCrudo()
  if (crudo !== cache.crudo) cache = { crudo, grupos: leer(crudo).sort((a, b) => b.ultimoUso - a.ultimoUso) }
  return cache.grupos
}

/** Marca el grupo como usado ahora (lo agrega si no estaba) y actualiza su nombre. */
export function registrarGrupo(grupo: Pick<Grupo, 'id' | 'nombre'>, ahora = Date.now()): void {
  const otros = leer().filter((g) => g.id !== grupo.id)
  // Siempre por encima del más reciente, aunque caigan en el mismo milisegundo.
  const ultimoUso = Math.max(ahora, ...otros.map((g) => g.ultimoUso + 1))
  escribir([{ id: grupo.id, nombre: grupo.nombre, ultimoUso }, ...otros].sort((a, b) => b.ultimoUso - a.ultimoUso))
}

export function olvidarGrupo(grupoId: Id): void {
  escribir(leer().filter((g) => g.id !== grupoId))
}

/** Para useSyncExternalStore: avisa cuando cambia la lista (en esta pestaña o en otra). */
export function suscribirMisGrupos(aviso: () => void): () => void {
  const alCambiar = (e: Event) => {
    if (e instanceof StorageEvent && e.key !== null && e.key !== CLAVE_MIS_GRUPOS) return
    aviso()
  }
  window.addEventListener(EVENTO_CAMBIO, alCambiar)
  window.addEventListener('storage', alCambiar)
  return () => {
    window.removeEventListener(EVENTO_CAMBIO, alCambiar)
    window.removeEventListener('storage', alCambiar)
  }
}
