import { Link } from 'react-router'

/** Barra de arriba de las pantallas fuera de un grupo (US-12): "‹ Volver" y un texto opcional. */
export function BarraVolver({ a, texto }: { a: string; texto?: string }) {
  return (
    <header className="flex min-h-14 items-center gap-3 border-b border-tiza/10 bg-noche/40 px-3 py-2 backdrop-blur-sm">
      <Link
        to={a}
        className="corte titular flex min-h-12 shrink-0 items-center px-4 text-[1.35rem] font-extrabold [--corte:0.4rem] active:bg-tiza/15"
      >
        ‹ Volver
      </Link>
      {texto !== undefined && <p className="min-w-0 flex-1 truncate text-base font-semibold text-niebla">{texto}</p>}
    </header>
  )
}
