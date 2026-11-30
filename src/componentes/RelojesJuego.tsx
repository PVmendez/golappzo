import { textoArquero } from '../logica/arquero'
import { textoCronometro } from '../logica/cronometro'

interface Props {
  /** ms que faltan para el final (0 = "¡Tiempo!"). */
  msRestantes: number
  /** ms hasta el próximo cambio de arquero; null si no quedan cambios. */
  msArquero: number | null
}

/** Separa "Faltan 35:00" / "Arquero 5:00" en etiqueta chica y número grande. */
function partes(texto: string): [string, string] {
  const i = texto.indexOf(' ')
  return i < 0 ? ['', texto] : [texto.slice(0, i), texto.slice(i + 1)]
}

/**
 * Barra de tiempo del Juego (US-06 y US-10): cronómetro "Faltan MM:SS" / "¡Tiempo!" a la
 * izquierda, con dígitos de al menos 5% del alto, y "Arquero M:SS" a la derecha. Una sola
 * línea para dejarle el alto al marcador.
 */
export function RelojesJuego({ msRestantes, msArquero }: Props) {
  const [etiqueta, valor] = partes(textoCronometro(msRestantes))
  return (
    <div className="flex shrink-0 items-baseline justify-between gap-2 px-2 leading-none font-black whitespace-nowrap">
      <p
        role="timer"
        aria-label="Cronómetro"
        className={`text-[max(5.5dvh,1.75rem)] tabular-nums ${msRestantes <= 0 ? 'text-equipo-b' : 'text-tiza'}`}
      >
        {etiqueta && (
          <>
            <span className="text-[0.5em] font-bold">{etiqueta}</span>{' '}
          </>
        )}
        {valor}
      </p>
      {msArquero !== null && <RelojArquero texto={textoArquero(msArquero)} />}
    </div>
  )
}

function RelojArquero({ texto }: { texto: string }) {
  const [etiqueta, valor] = partes(texto)
  return (
    <p role="timer" aria-label="Próximo cambio de arquero" className="text-[max(3.6dvh,1.25rem)] text-tiza tabular-nums">
      <span className="text-[0.55em] font-bold">{etiqueta}</span> {valor}
    </p>
  )
}
