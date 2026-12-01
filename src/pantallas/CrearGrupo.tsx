import { useNavigate } from 'react-router'
import { crearGrupo } from '../datos/grupos'
import { BarraVolver } from '../componentes/BarraVolver'
import { FormularioGrupo } from '../componentes/FormularioGrupo'
import { tituloPantalla } from '../componentes/estilos'

/** Crear grupo `/crear` (US-13, formulario de US-01). Funciona sin señal. */
export function CrearGrupo() {
  const navigate = useNavigate()

  async function crear(nombre: string) {
    const grupo = await crearGrupo(nombre)
    navigate(`/g/${grupo.id}/jugadores`)
  }

  return (
    <div className="flex min-h-full flex-col">
      <BarraVolver a="/" />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-6 px-5 py-6">
        <h1 className={`${tituloPantalla} flex items-center gap-3`}>
          <span aria-hidden="true" className="franja-a corte h-10 w-4 shrink-0 [--corte:0.3rem]" />
          Crear grupo
        </h1>
        <FormularioGrupo onCrear={crear} />
      </main>
    </div>
  )
}
