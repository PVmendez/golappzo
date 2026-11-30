// Estado de la red visto por la app: navigator.onLine + resultado del último pedido a la nube.
// Store mínimo para useSyncExternalStore.

let enLinea = typeof navigator === 'undefined' ? true : navigator.onLine
const avisos = new Set<() => void>()

function avisar() {
  for (const a of avisos) a()
}

/** Lo llama sync.ts: false si un fetch falló por red, true si la nube respondió algo. */
export function marcarRed(hayRed: boolean): void {
  if (hayRed === enLinea) return
  enLinea = hayRed
  avisar()
}

export function hayRed(): boolean {
  return enLinea && (typeof navigator === 'undefined' || navigator.onLine)
}

export function suscribirRed(aviso: () => void): () => void {
  avisos.add(aviso)
  const online = () => {
    enLinea = true
    aviso()
  }
  const offline = () => {
    enLinea = false
    aviso()
  }
  window.addEventListener('online', online)
  window.addEventListener('offline', offline)
  return () => {
    avisos.delete(aviso)
    window.removeEventListener('online', online)
    window.removeEventListener('offline', offline)
  }
}
