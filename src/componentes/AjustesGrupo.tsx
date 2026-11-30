import { useId, useState } from 'react'
import { cambiarVisibilidad, useInfoGrupo } from '../datos/cuenta'
import { useEnLinea } from '../datos/hooks'
import {
  TEXTO_ERROR_VISIBILIDAD,
  TEXTO_NECESITA_CONEXION,
  TEXTO_PRIVADO,
  TEXTO_PUBLICO,
} from '../logica/cuenta'
import { tituloSeccion } from './estilos'

/**
 * "Ajustes del grupo" al pie del hub (US-12): interruptor "Grupo público". Lo cambia cualquiera
 * con el link, sin confirmar. Necesita señal: es un cambio en la nube que no se encola.
 */
export function AjustesGrupo({ grupoId }: { grupoId: string }) {
  const info = useInfoGrupo(grupoId)
  const enLinea = useEnLinea()
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState(false)
  const idTitulo = useId()
  const idTexto = useId()

  // cambiarVisibilidad guarda el resultado en el celular: el interruptor lo toma de ahí.
  const publico = info?.publico ?? false

  async function alternar() {
    const nuevo = !publico
    setEnviando(true)
    setError(false)
    try {
      await cambiarVisibilidad(grupoId, nuevo)
    } catch {
      setError(true)
    } finally {
      setEnviando(false)
    }
  }

  return (
    <section aria-labelledby={idTitulo} className="flex flex-col gap-3 border-t border-tiza/15 pt-5">
      <h2 id={idTitulo} className={tituloSeccion}>
        Ajustes del grupo
      </h2>
      <div className="flex items-center justify-between gap-4">
        <span id={`${idTitulo}-nombre`} className="text-xl font-bold">
          Grupo público
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={publico}
          aria-labelledby={`${idTitulo}-nombre`}
          aria-describedby={idTexto}
          disabled={!enLinea || enviando}
          onClick={alternar}
          className={`relative h-12 w-20 shrink-0 rounded-full transition-colors touch-manipulation disabled:cursor-not-allowed disabled:opacity-50 ${
            publico ? 'bg-equipo-a' : 'bg-tiza/20 shadow-[inset_0_0_0_2px_rgb(255_255_255/0.35)]'
          }`}
        >
          <span
            aria-hidden="true"
            className={`absolute top-1.5 left-1.5 size-9 rounded-full bg-tiza shadow transition-transform ${
              publico ? 'translate-x-8' : ''
            }`}
          />
        </button>
      </div>
      <div id={idTexto} className="flex flex-col gap-1 text-lg">
        <p className="text-niebla">{publico ? TEXTO_PUBLICO : TEXTO_PRIVADO}</p>
        {!enLinea && <p className="font-bold text-equipo-b">{TEXTO_NECESITA_CONEXION}</p>}
        <div aria-live="polite">{error && <p className="font-bold text-equipo-b">{TEXTO_ERROR_VISIBILIDAD}</p>}</div>
      </div>
    </section>
  )
}
