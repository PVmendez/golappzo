import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { crearGrupo } from '../datos/grupos'
import { listarMisGrupos } from '../datos/misGrupos'
import { FormularioGrupo } from '../componentes/FormularioGrupo'
import { Logo } from '../componentes/Logo'
import { useRetomarPartido } from '../hooks/useRetomarPartido'
import { botonSecundario, tituloSeccion } from '../componentes/estilos'

/** Inicio `/` (US-01): crear grupo, o elegir entre "Tus grupos", o entrar directo si hay uno solo. */
export function Inicio() {
  const navigate = useNavigate()
  // Se lee una sola vez al montar: si acabo de crear un grupo no quiero que me redirija.
  const [misGrupos] = useState(() => listarMisGrupos())
  // `/?nuevo` viene del hub ("Crear otro grupo" / "Cambiar de grupo"): nunca redirige.
  const [busqueda] = useSearchParams()
  const nuevo = busqueda.has('nuevo')
  const mostrarLista = misGrupos.length > 1 || (nuevo && misGrupos.length > 0)
  // Spec 0.5: solo al abrir la app (primera entrada del historial), no al navegar a `/` desde
  // adentro ("Ir al inicio"). Con varios grupos, si alguno tiene un partido en curso que marca
  // este celular, se entra directo al Juego; con uno solo lo decide el hub.
  const alAbrir = useLocation().key === 'default'
  const retomar = useRetomarPartido(
    misGrupos.map((g) => g.id),
    alAbrir && !nuevo && misGrupos.length > 1,
  )

  if (misGrupos.length === 1 && !nuevo)
    return <Navigate to={`/g/${misGrupos[0].id}`} replace state={alAbrir ? { retomar: true } : null} />
  if (retomar) return <Navigate to={retomar} replace />
  if (retomar === undefined) return null

  async function crear(nombre: string) {
    const grupo = await crearGrupo(nombre)
    navigate(`/g/${grupo.id}/jugadores`)
  }

  return (
    <main className="mx-auto flex min-h-full w-full max-w-xl flex-col gap-8 px-5 py-8">
      <header className="flex flex-col gap-3 text-center">
        <h1 className="mx-auto w-full max-w-[22rem]">
          <Logo className="block h-auto w-full" />
        </h1>
        <p className="text-lg text-niebla">Marcador de fútbol 5 y 7. Cada uno toca su nombre cuando hace un gol.</p>
      </header>

      {mostrarLista && (
        <section aria-labelledby="tus-grupos" className="flex flex-col gap-3">
          <h2 id="tus-grupos" className={tituloSeccion}>
            Tus grupos
          </h2>
          <ul className="flex flex-col gap-3">
            {misGrupos.map((g) => (
              <li key={g.id}>
                <Link to={`/g/${g.id}`} className={`${botonSecundario} justify-start text-left`}>
                  <span className="truncate">{g.nombre}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <FormularioGrupo titulo={mostrarLista ? 'Crear otro grupo' : undefined} onCrear={crear} />
    </main>
  )
}
