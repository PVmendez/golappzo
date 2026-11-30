import { useState } from 'react'
import { inicial } from '../logica/cuenta'

interface Props {
  nombre: string
  foto: string | null
  /** Clases de tamaño (p. ej. "size-10 text-xl"). */
  className?: string
}

/** Foto redonda de Google; si no hay o no carga, la inicial sobre el color del tema. Decorativo. */
export function Avatar({ nombre, foto, className = 'size-10 text-xl' }: Props) {
  const [fallo, setFallo] = useState(false)
  const base = `${className} shrink-0 rounded-full ring-2 ring-equipo-a`
  if (foto && !fallo)
    return (
      <img
        src={foto}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setFallo(true)}
        className={`${base} object-cover`}
      />
    )
  return (
    <span aria-hidden="true" className={`${base} titular flex items-center justify-center bg-equipo-a text-noche`}>
      {inicial(nombre)}
    </span>
  )
}
