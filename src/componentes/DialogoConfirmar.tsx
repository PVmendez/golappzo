import { useId } from 'react'
import { botonPrincipal, botonSecundario } from './estilos'

interface Props {
  titulo: string
  texto?: string
  confirmar: string
  cancelar: string
  onConfirmar: () => void
  onCancelar: () => void
  /** Deshabilita el botón de confirmar (p. ej. mientras se guarda). */
  ocupado?: boolean
}

/**
 * Diálogo modal de confirmación (alertdialog) con dos botones grandes. El foco arranca en
 * "cancelar": en la cancha, un toque apurado no tiene que confirmar nada.
 */
export function DialogoConfirmar({ titulo, texto, confirmar, cancelar, onConfirmar, onCancelar, ocupado = false }: Props) {
  const idTitulo = useId()
  const idTexto = useId()
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        aria-describedby={texto ? idTexto : undefined}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onCancelar()
        }}
        className="flex w-full max-w-md flex-col gap-5 border-t-4 border-vivo bg-cancha p-6 shadow-2xl"
      >
        <h2 id={idTitulo} className="titular text-[2.25rem]">
          {titulo}
        </h2>
        {texto && (
          <p id={idTexto} className="titular text-[clamp(2rem,10vw,3.25rem)] normal-case tabular-nums">
            {texto}
          </p>
        )}
        <button type="button" onClick={onConfirmar} disabled={ocupado} className={botonPrincipal}>
          {confirmar}
        </button>
        <button type="button" autoFocus onClick={onCancelar} className={botonSecundario}>
          {cancelar}
        </button>
      </div>
    </div>
  )
}
