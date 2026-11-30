import { useId, useState, type FormEvent } from 'react'
import { LIMITES } from '../../shared/validacion'
import { botonPrincipal, campoTexto, tituloSeccion } from './estilos'

interface Props {
  titulo?: string
  onCrear: (nombre: string) => Promise<void>
}

export function FormularioGrupo({ titulo, onCrear }: Props) {
  const idCampo = useId()
  const idTitulo = useId()
  const [nombre, setNombre] = useState('')
  const [creando, setCreando] = useState(false)
  const [error, setError] = useState(false)
  const limpio = nombre.trim()

  async function enviar(e: FormEvent) {
    e.preventDefault()
    if (!limpio || creando) return
    setCreando(true)
    setError(false)
    try {
      await onCrear(limpio)
    } catch {
      setError(true)
      setCreando(false)
    }
  }

  return (
    <form onSubmit={enviar} className="flex w-full flex-col gap-3" aria-labelledby={titulo ? idTitulo : undefined}>
      {titulo && (
        <h2 id={idTitulo} className={tituloSeccion}>
          {titulo}
        </h2>
      )}
      <label htmlFor={idCampo} className="text-lg font-semibold">
        Nombre del grupo
      </label>
      <input
        id={idCampo}
        type="text"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        placeholder="Ej: Fútbol de los martes"
        maxLength={LIMITES.nombreGrupo}
        autoComplete="off"
        enterKeyHint="go"
        className={campoTexto}
      />
      <button type="submit" disabled={!limpio || creando} className={botonPrincipal}>
        Crear grupo
      </button>
      {error && (
        <p role="alert" className="text-lg font-semibold text-equipo-b">
          No pudimos crear el grupo. Probá de nuevo.
        </p>
      )}
    </form>
  )
}
