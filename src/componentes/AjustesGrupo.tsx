import { useEffect, useId, useRef, useState } from 'react'
import { cambiarVisibilidad, useInfoGrupo } from '../datos/cuenta'
import { useEnLinea } from '../datos/hooks'
import { cambiarCodigo } from '../datos/listaGrupos'
import { compartirTexto, type ResultadoCompartir } from '../logica/compartir'
import { TEXTO_CODIGO_COPIADO, TEXTO_ERROR_CAMBIAR_CODIGO, textoCompartirCodigo } from '../logica/grupos'
import {
  TEXTO_ERROR_VISIBILIDAD,
  TEXTO_NECESITA_CONEXION,
  TEXTO_PRIVADO,
  TEXTO_PUBLICO,
} from '../logica/cuenta'
import { botonSecundario, linkTexto, tituloSeccion } from './estilos'

/**
 * "Ajustes del grupo" al pie del hub (US-12, US-13): el código del grupo (compartir y cambiar) y
 * el interruptor "Grupo público". Lo cambia cualquiera con el link, sin confirmar. Cambiar algo
 * necesita señal: es un cambio en la nube que no se encola.
 */
export function AjustesGrupo({ grupoId, nombreGrupo }: { grupoId: string; nombreGrupo: string }) {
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
      <CodigoGrupo grupoId={grupoId} nombreGrupo={nombreGrupo} codigo={info?.codigo ?? null} enLinea={enLinea} />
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

interface PropsCodigo {
  grupoId: string
  nombreGrupo: string
  /** Último código conocido (null si nunca se bajó). */
  codigo: string | null
  enLinea: boolean
}

/** Bloque "Código del grupo" (US-13): el código grande, "Compartir código" y "Cambiar código". */
function CodigoGrupo({ grupoId, nombreGrupo, codigo, enLinea }: PropsCodigo) {
  // El código recién pedido se muestra enseguida, aunque la info local tarde en refrescarse.
  const [nuevo, setNuevo] = useState<{ viejo: string | null; codigo: string } | null>(null)
  const [cambiando, setCambiando] = useState(false)
  const [errorCambio, setErrorCambio] = useState(false)
  const [compartido, setCompartido] = useState<ResultadoCompartir | null>(null)
  const temporizador = useRef<ReturnType<typeof setTimeout>>(undefined)
  const idTitulo = useId()

  useEffect(() => () => clearTimeout(temporizador.current), [])

  const actual = nuevo && nuevo.viejo === codigo ? nuevo.codigo : codigo

  async function compartir() {
    if (!actual) return
    const r = await compartirTexto({ title: 'GolAPPzo', text: textoCompartirCodigo(nombreGrupo, actual) })
    setCompartido(r)
    clearTimeout(temporizador.current)
    if (r === 'copiado') temporizador.current = setTimeout(() => setCompartido(null), 3000)
  }

  async function cambiar() {
    setCambiando(true)
    setErrorCambio(false)
    try {
      const c = await cambiarCodigo(grupoId)
      setNuevo({ viejo: codigo, codigo: c })
    } catch {
      setErrorCambio(true)
    } finally {
      setCambiando(false)
    }
  }

  return (
    <div role="group" aria-labelledby={idTitulo} className="flex flex-col gap-3 border-l-4 border-equipo-a bg-panel/90 px-4 py-4">
      <span id={idTitulo} className="text-xl font-bold">
        Código del grupo
      </span>
      <p className="titular text-center text-[3.25rem] tracking-[0.25em] tabular-nums">{actual ?? '—'}</p>
      <button type="button" onClick={compartir} disabled={!actual} className={`${botonSecundario} disabled:opacity-40`}>
        Compartir código
      </button>
      <button type="button" onClick={cambiar} disabled={!enLinea || cambiando} className={`${linkTexto} self-center`}>
        Cambiar código
      </button>
      <div aria-live="polite" className="flex flex-col gap-1 text-center text-lg font-bold">
        {!enLinea && <p className="text-equipo-b">{TEXTO_NECESITA_CONEXION}</p>}
        {errorCambio && <p className="text-equipo-b">{TEXTO_ERROR_CAMBIAR_CODIGO}</p>}
        {compartido === 'copiado' && <p className="text-equipo-a">{TEXTO_CODIGO_COPIADO}</p>}
        {compartido === 'error' && actual && (
          <p className="font-normal">{`Mandalo al grupo: ${textoCompartirCodigo(nombreGrupo, actual)}`}</p>
        )}
      </div>
    </div>
  )
}
