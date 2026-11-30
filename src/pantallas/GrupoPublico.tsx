import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import type { RespuestaGrupoPublico } from '../../shared/tipos'
import { obtenerPublico } from '../datos/cuenta'
import { BarraVolver } from '../componentes/BarraVolver'
import { MarcadorTarjeta, TablaGoleadores } from '../componentes/TablaGoleadores'
import { botonPrincipal, tituloPantalla, tituloSeccion } from '../componentes/estilos'
import { TEXTO_NO_PUBLICO, TEXTO_PUBLICOS_SIN_RED, TEXTO_SUMARTE } from '../logica/cuenta'
import { TEXTO_SIN_PARTIDOS, textoGoleadores } from '../logica/estadisticas'
import { fechaCorta } from '../logica/resumen'

type Estado = { tipo: 'cargando' } | { tipo: 'listo'; grupo: RespuestaGrupoPublico | null } | { tipo: 'error' }

/**
 * Grupo público `/publico/:idPublico` (US-12), solo lectura: último partido y tabla. Sin
 * acciones ni el link del grupo (no se cruza con lo local aunque el celular tenga el grupo).
 */
export function GrupoPublico() {
  const { idPublico = '' } = useParams()
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [vuelta, setVuelta] = useState(0)

  useEffect(() => {
    let vivo = true
    obtenerPublico(idPublico).then(
      (grupo) => vivo && setEstado({ tipo: 'listo', grupo }),
      () => vivo && setEstado({ tipo: 'error' }),
    )
    return () => {
      vivo = false
    }
  }, [idPublico, vuelta])

  const grupo = estado.tipo === 'listo' ? estado.grupo : null

  return (
    <div className="flex min-h-full flex-col">
      <BarraVolver a="/explorar" texto={grupo?.nombre} />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-3 py-6 sm:px-5">
        {estado.tipo === 'cargando' ? (
          <p role="status" className="px-2 text-xl text-niebla">
            Cargando…
          </p>
        ) : estado.tipo === 'error' ? (
          <div className="flex flex-col items-center gap-5 px-2 py-10 text-center">
            <p className="text-2xl font-bold">{TEXTO_PUBLICOS_SIN_RED}</p>
            <button
              type="button"
              onClick={() => {
                setEstado({ tipo: 'cargando' })
                setVuelta((v) => v + 1)
              }}
              className={botonPrincipal}
            >
              Reintentar
            </button>
          </div>
        ) : grupo === null ? (
          <div className="flex flex-col items-center gap-8 px-2 py-10 text-center">
            <p className="text-2xl font-bold">{TEXTO_NO_PUBLICO}</p>
            <Link to="/explorar" className={botonPrincipal}>
              Ver grupos públicos
            </Link>
          </div>
        ) : (
          <>
            <h1 className={`px-2 ${tituloPantalla}`}>{grupo.nombre}</h1>
            {grupo.ultimoPartido ? (
              <Seccion id="publico-ultimo" titulo="Último partido">
                <div className="flex flex-col gap-3 bg-panel/90 px-3 py-3 shadow-[inset_0_0_0_1px_rgb(255_255_255/0.1)]">
                  <span className="text-base font-semibold text-niebla">{fechaCorta(grupo.ultimoPartido.empezadoEn)}</span>
                  <MarcadorTarjeta a={grupo.ultimoPartido.marcador.A} b={grupo.ultimoPartido.marcador.B} />
                  <Goleadores goles={grupo.ultimoPartido.goles} />
                </div>
              </Seccion>
            ) : (
              <p className="px-2 text-2xl font-bold">{TEXTO_SIN_PARTIDOS}</p>
            )}
            {grupo.estadisticas.length > 0 && (
              <Seccion id="publico-tabla" titulo="Tabla">
                <TablaGoleadores filas={grupo.estadisticas} />
              </Seccion>
            )}
            <p className="mt-auto px-2 pt-4 text-center text-lg text-niebla">{TEXTO_SUMARTE}</p>
          </>
        )}
      </main>
    </div>
  )
}

function Goleadores({ goles }: { goles: readonly { nombre: string; goles: number }[] }) {
  const texto = textoGoleadores(goles)
  return texto ? <span className="text-lg">{texto}</span> : null
}

function Seccion({ id, titulo, children }: { id: string; titulo: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className={`px-2 ${tituloSeccion}`}>
        {titulo}
      </h2>
      {children}
    </section>
  )
}
