// Íconos chicos en SVG (trazo grueso, se leen de lejos). Decorativos salvo que lleven `etiqueta`.

interface Props {
  className?: string
  /** Si viene, el ícono se anuncia con este nombre (role img); si no, queda oculto. */
  etiqueta?: string
}

function a11y(etiqueta?: string) {
  return etiqueta ? { role: 'img', 'aria-label': etiqueta } : { 'aria-hidden': true }
}

export function IconoLupa({ className = '', etiqueta }: Props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" className={className} {...a11y(etiqueta)}>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </svg>
  )
}

export function IconoCandado({ className = '', etiqueta }: Props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinejoin="round" className={className} {...a11y(etiqueta)}>
      <rect x="4.5" y="10.5" width="15" height="10.5" rx="1.5" fill="currentColor" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
    </svg>
  )
}

export function IconoTilde({ className = '', etiqueta }: Props) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" className={className} {...a11y(etiqueta)}>
      <path d="m4.5 12.5 5 5 10-11" />
    </svg>
  )
}
