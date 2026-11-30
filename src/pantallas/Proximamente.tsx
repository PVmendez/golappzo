import { BarraSuperior } from '../componentes/BarraSuperior'
import { useGrupoCargado } from './CargaGrupo'

/** Lugar reservado para pantallas de historias siguientes (Armar partido, Estadísticas). */
export function Proximamente({ titulo }: { titulo: string }) {
  const grupo = useGrupoCargado()
  return (
    <div className="flex min-h-full flex-col">
      <BarraSuperior grupoId={grupo.id} nombreGrupo={grupo.nombre} volver />
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-4 px-5 py-6">
        <h1 className="text-4xl font-black">{titulo}</h1>
        <p className="text-lg opacity-70">Todavía no está disponible.</p>
      </main>
    </div>
  )
}
