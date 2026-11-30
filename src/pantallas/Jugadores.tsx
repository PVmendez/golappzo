import { useId, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import type { Jugador } from '../../shared/tipos'
import { agregarJugador, JugadorRepetidoError } from '../datos/grupos'
import { useJugadores } from '../datos/hooks'
import { BarraSuperior } from '../componentes/BarraSuperior'
import { botonPrincipal, campoTexto, tituloPantalla, tituloSeccion } from '../componentes/estilos'
import { avisoNombreRepetido, separarJugadores, textoContadorJugadores } from '../logica/jugadores'
import { LIMITES } from '../../shared/validacion'
import { useGrupoCargado } from './CargaGrupo'

/** Jugadores `/g/:grupoId/jugadores` (US-01): carga rápida de nombres, uno tras otro. */
export function Jugadores() {
  const grupo = useGrupoCargado()
  const jugadores = useJugadores(grupo.id)
  const { habituales, invitados } = separarJugadores(jugadores ?? [])

  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-5 py-6">
        <div className="flex items-baseline justify-between gap-3">
          <h1 className={tituloPantalla}>Jugadores</h1>
          {jugadores && <p className="text-xl font-semibold text-niebla">{textoContadorJugadores(habituales.length)}</p>}
        </div>

        <FormularioJugador grupoId={grupo.id} />

        {jugadores && habituales.length === 0 && invitados.length === 0 && (
          <p className="text-lg text-niebla">Todavía no hay jugadores. Cargá los nombres de los que juegan siempre.</p>
        )}
        {habituales.length > 0 && <ListaJugadores jugadores={habituales} />}

        {invitados.length > 0 && (
          <section aria-labelledby="titulo-invitados" className="flex flex-col gap-3">
            <h2 id="titulo-invitados" className={tituloSeccion}>
              Invitados
            </h2>
            <ListaJugadores jugadores={invitados} />
          </section>
        )}

        <div className="sticky bottom-0 mt-auto bg-gradient-to-t from-noche via-noche/95 to-noche/0 pt-6 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Link to={`/g/${grupo.id}`} className={botonPrincipal}>
            Listo
          </Link>
        </div>
      </main>
    </div>
  )
}

function ListaJugadores({ jugadores }: { jugadores: Jugador[] }) {
  return (
    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {jugadores.map((j) => (
        <li
          key={j.id}
          data-equipo="ninguno"
          className="tercio corte flex min-h-12 items-center pr-4 pl-5 text-xl font-semibold [--corte:0.45rem]"
        >
          {j.nombre}
        </li>
      ))}
    </ul>
  )
}

function FormularioJugador({ grupoId }: { grupoId: string }) {
  const idCampo = useId()
  const campo = useRef<HTMLInputElement>(null)
  const [nombre, setNombre] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  // Las altas se encadenan para que lleguen en orden aunque se carguen muy rápido.
  const cola = useRef<Promise<void>>(Promise.resolve())

  function enviar(e: FormEvent) {
    e.preventDefault()
    campo.current?.focus()
    const limpio = nombre.trim()
    if (!limpio) return
    // El campo se vacía al instante para cargar el siguiente sin esperar a IndexedDB.
    setNombre('')
    cola.current = cola.current.then(async () => {
      try {
        await agregarJugador(grupoId, limpio)
        setAviso(null)
      } catch (error) {
        // Si es repetido, se devuelve el nombre al campo (si no se empezó a escribir otro) para corregirlo.
        setNombre((actual) => (actual === '' ? limpio : actual))
        setAviso(
          error instanceof JugadorRepetidoError
            ? avisoNombreRepetido(error.jugadorExistente.nombre)
            : 'No pudimos agregar el jugador. Probá de nuevo.',
        )
      }
    })
  }

  return (
    <form onSubmit={enviar} className="flex flex-col gap-2">
      <label htmlFor={idCampo} className="text-lg font-semibold">
        Nombre o apodo
      </label>
      <div className="flex gap-2">
        <input
          id={idCampo}
          ref={campo}
          type="text"
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
          maxLength={LIMITES.nombreJugador}
          autoComplete="off"
          autoCapitalize="words"
          enterKeyHint="enter"
          aria-describedby={aviso ? `${idCampo}-aviso` : undefined}
          className={`${campoTexto} flex-1`}
        />
        <button
          type="submit"
          className="corte titular min-h-14 shrink-0 bg-equipo-a px-5 text-[1.6rem] text-noche active:brightness-90"
        >
          Agregar
        </button>
      </div>
      {aviso && (
        <p id={`${idCampo}-aviso`} role="alert" className="text-lg font-semibold text-equipo-b">
          {aviso}
        </p>
      )}
    </form>
  )
}
