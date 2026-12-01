import { useEffect, useRef, useState } from 'react'

// Google Identity Services: solo lo que usamos.
interface RespuestaCredencial {
  credential: string
}
interface GoogleId {
  initialize(opciones: { client_id: string; callback: (r: RespuestaCredencial) => void; ux_mode?: 'popup' }): void
  renderButton(contenedor: HTMLElement, opciones: Record<string, string | number>): void
}
declare global {
  interface Window {
    google?: { accounts: { id: GoogleId } }
  }
}

// `hl` fija el idioma del botón y del popup (si no, Google usa el del navegador o la cuenta).
const URL_GIS = 'https://accounts.google.com/gsi/client?hl=es-419'
let cargando: Promise<GoogleId> | null = null

/** Carga el script de Google una sola vez, recién cuando hace falta el botón. */
function cargarGis(): Promise<GoogleId> {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id)
  cargando ??= new Promise<GoogleId>((resolver, rechazar) => {
    const script = document.createElement('script')
    script.src = URL_GIS
    script.async = true
    script.onload = () => (window.google?.accounts?.id ? resolver(window.google.accounts.id) : rechazar(new Error('GIS')))
    script.onerror = () => {
      cargando = null
      script.remove()
      rechazar(new Error('No cargó Google Identity Services'))
    }
    document.head.appendChild(script)
  })
  return cargando
}

interface Props {
  clientId: string
  /** Recibe el ID token de Google para mandarlo a la nube. */
  onCredencial: (credencial: string) => void
}

/** Botón oficial "Acceder con Google" (tema oscuro). Si Google no carga, no muestra nada. */
export function BotonGoogle({ clientId, onCredencial }: Props) {
  const contenedor = useRef<HTMLDivElement>(null)
  const alRecibir = useRef(onCredencial)
  const [fallo, setFallo] = useState(false)

  useEffect(() => {
    alRecibir.current = onCredencial
  })

  useEffect(() => {
    let vivo = true
    cargarGis().then(
      (gis) => {
        if (!vivo || !contenedor.current) return
        gis.initialize({ client_id: clientId, callback: (r) => alRecibir.current(r.credential), ux_mode: 'popup' })
        gis.renderButton(contenedor.current, {
          type: 'standard',
          theme: 'filled_black',
          size: 'large',
          text: 'signin_with',
          shape: 'pill',
          locale: 'es-419',
        })
      },
      () => vivo && setFallo(true),
    )
    return () => {
      vivo = false
    }
  }, [clientId])

  if (fallo) return null
  return <div ref={contenedor} className="flex min-h-11 items-center" />
}
