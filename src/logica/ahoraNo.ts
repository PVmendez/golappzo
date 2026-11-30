// US-12: "Ahora no" en la tarjeta "Vincular mi jugador". Estado local del celular, por grupo,
// hasta volver a entrar con Google. localStorage `golappzo:vincular-no:<grupoId>` = `1`.
const PREFIJO = 'golappzo:vincular-no:'

export function vincularOculto(grupoId: string): boolean {
  try {
    return localStorage.getItem(PREFIJO + grupoId) === '1'
  } catch {
    return false
  }
}

export function ocultarVincular(grupoId: string): void {
  try {
    localStorage.setItem(PREFIJO + grupoId, '1')
  } catch {
    // Sin localStorage la tarjeta se oculta solo mientras la pantalla está abierta.
  }
}

/** Al entrar con Google vuelve a mostrarse la tarjeta en todos los grupos. */
export function mostrarVincularDeNuevo(): void {
  try {
    const claves: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const clave = localStorage.key(i)
      if (clave?.startsWith(PREFIJO)) claves.push(clave)
    }
    for (const clave of claves) localStorage.removeItem(clave)
  } catch {
    // Nada que limpiar.
  }
}
