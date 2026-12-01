export interface DatosCompartir {
  title: string
  text: string
  url: string
}

export function datosCompartirGrupo(nombreGrupo: string, grupoId: string, origen: string): DatosCompartir {
  return {
    title: 'GolAPPzo',
    text: `Sumate al grupo ${nombreGrupo} en GolAPPzo`,
    url: `${origen}/g/${grupoId}`,
  }
}

export type ResultadoCompartir = 'compartido' | 'copiado' | 'cancelado' | 'error'

interface NavegadorCompartir {
  share?: (datos: ShareData) => Promise<void>
  clipboard?: { writeText: (texto: string) => Promise<void> }
}

/** Usa el menú de compartir del celular (Web Share) y, si no hay, copia el link al portapapeles. */
export async function compartirLink(
  datos: DatosCompartir,
  nav: NavegadorCompartir = navigator as NavegadorCompartir,
): Promise<ResultadoCompartir> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share(datos)
      return 'compartido'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelado'
      // Si Web Share falla por otra razón, probamos con el portapapeles.
    }
  }
  try {
    if (!nav.clipboard) return 'error'
    await nav.clipboard.writeText(datos.url)
    return 'copiado'
  } catch {
    return 'error'
  }
}

/** Comparte un texto suelto (Web Share) o, si no hay, lo copia al portapapeles (US-13: código del grupo). */
export async function compartirTexto(
  datos: { title: string; text: string },
  nav: NavegadorCompartir = navigator as NavegadorCompartir,
): Promise<ResultadoCompartir> {
  if (typeof nav.share === 'function') {
    try {
      await nav.share(datos)
      return 'compartido'
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return 'cancelado'
    }
  }
  try {
    if (!nav.clipboard) return 'error'
    await nav.clipboard.writeText(datos.text)
    return 'copiado'
  } catch {
    return 'error'
  }
}
