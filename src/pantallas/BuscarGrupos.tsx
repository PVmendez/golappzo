import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useNavigate } from 'react-router'
import type { Id } from '../../shared/tipos'
import { useInfoGrupo } from '../datos/cuenta'
import { useMisGrupos } from '../datos/hooks'
import {
  CodigoIncorrectoError,
  DemasiadosIntentosError,
  entrarAGrupo,
  listarGrupos,
  SinConexionError,
} from '../datos/listaGrupos'
import { BarraVolver } from '../componentes/BarraVolver'
import { IconoCandado, IconoLupa, IconoTilde } from '../componentes/Iconos'
import { botonPrincipal, campoTexto, linkTexto, tituloPantalla } from '../componentes/estilos'
import { useAhora } from '../hooks/useAhora'
import { TEXTO_NECESITA_CONEXION } from '../logica/cuenta'
import {
  LARGO_CODIGO,
  minutosParaReintentar,
  normalizarCodigo,
  TEXTO_BUSQUEDA_VACIA,
  TEXTO_CODIGO_INCORRECTO,
  TEXTO_ERROR_ENTRAR_GRUPO,
  TEXTO_LISTA_SIN_RED,
  TEXTO_PEDI_CODIGO,
  TEXTO_SIN_GRUPOS,
  textoDemasiadosIntentos,
  textoUltimoPartido,
} from '../logica/grupos'

const PAUSA_BUSQUEDA_MS = 300

type GrupoLista = Awaited<ReturnType<typeof listarGrupos>>[number]
type Estado = { tipo: 'cargando' } | { tipo: 'listo'; q: string; grupos: GrupoLista[] } | { tipo: 'error' }

/** Columnas de la tabla: posición | grupo | jugadores | partidos | último. */
const COLUMNAS = 'grid grid-cols-[1.5rem_minmax(0,1fr)_2.25rem_2.25rem_4.25rem] items-center gap-x-2 sm:grid-cols-[2rem_minmax(0,1fr)_4rem_4rem_6rem] sm:gap-x-3'

/**
 * Buscar grupos `/grupos` (US-13): todos los grupos como tabla de posiciones de TV. Público o
 * ya mío → entra directo; privado ajeno → hoja "Código del grupo". Necesita señal.
 */
export function BuscarGrupos() {
  const navigate = useNavigate()
  const [texto, setTexto] = useState('')
  const [q, setQ] = useState('')
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [vuelta, setVuelta] = useState(0)
  const [entrando, setEntrando] = useState<string | null>(null)
  const [errorEntrar, setErrorEntrar] = useState<string | null>(null)
  const [hoja, setHoja] = useState<GrupoLista | null>(null)
  const mios = useIdPublicosMios()
  const idBusqueda = useId()

  // Filtra mientras se escribe, con una pausa para no pedir una vez por letra.
  useEffect(() => {
    const t = setTimeout(() => setQ(texto.trim().replace(/\s+/g, ' ')), PAUSA_BUSQUEDA_MS)
    return () => clearTimeout(t)
  }, [texto])

  useEffect(() => {
    let vivo = true
    listarGrupos(q).then(
      (grupos) => vivo && setEstado({ tipo: 'listo', q, grupos }),
      () => vivo && setEstado({ tipo: 'error' }),
    )
    return () => {
      vivo = false
    }
  }, [q, vuelta])

  function reintentar() {
    setEstado({ tipo: 'cargando' })
    setVuelta((v) => v + 1)
  }

  async function tocar(g: GrupoLista) {
    if (entrando) return
    setErrorEntrar(null)
    const mio = mios.porIdPublico[g.idPublico]
    if (mio) return navigate(`/g/${mio}`)
    if (!g.publico) return setHoja(g)
    setEntrando(g.idPublico)
    try {
      const grupoId = await entrarAGrupo(g.idPublico)
      navigate(`/g/${grupoId}`)
    } catch (e) {
      setEntrando(null)
      setErrorEntrar(e instanceof SinConexionError ? TEXTO_NECESITA_CONEXION : TEXTO_ERROR_ENTRAR_GRUPO)
    }
  }

  return (
    <div className="flex min-h-full flex-col">
      {mios.sondas}
      <BarraVolver a="/" />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-5 px-3 py-6 sm:px-5">
        <h1 className={`${tituloPantalla} flex items-center gap-3 px-1`}>
          <span aria-hidden="true" className="franja-a corte h-10 w-4 shrink-0 [--corte:0.3rem]" />
          Buscar grupos
        </h1>
        <div className="relative px-1">
          <label htmlFor={idBusqueda} className="sr-only">
            Buscar por nombre
          </label>
          <IconoLupa className="pointer-events-none absolute top-1/2 left-5 size-6 -translate-y-1/2 text-niebla" />
          <input
            id={idBusqueda}
            type="text"
            autoComplete="off"
            enterKeyHint="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Buscar por nombre"
            className={`${campoTexto} pl-12`}
          />
        </div>
        <div aria-live="polite">{errorEntrar && <p className="px-1 text-lg font-bold text-vivo">{errorEntrar}</p>}</div>
        <Resultados
          estado={estado}
          mios={mios.porIdPublico}
          entrando={entrando}
          onTocar={tocar}
          onReintentar={reintentar}
        />
      </main>
      {hoja && <HojaCodigo grupo={hoja} onCerrar={() => setHoja(null)} onEntrar={(id) => navigate(`/g/${id}`)} />}
    </div>
  )
}

interface PropsResultados {
  estado: Estado
  mios: Readonly<Record<string, Id>>
  entrando: string | null
  onTocar: (g: GrupoLista) => void
  onReintentar: () => void
}

function Resultados({ estado, mios, entrando, onTocar, onReintentar }: PropsResultados) {
  if (estado.tipo === 'cargando')
    return (
      <p role="status" className="px-1 text-xl text-niebla">
        Cargando…
      </p>
    )
  if (estado.tipo === 'error')
    return (
      <div className="flex flex-col items-center gap-5 py-6 text-center">
        <p className="text-2xl font-bold">{TEXTO_LISTA_SIN_RED}</p>
        <button type="button" onClick={onReintentar} className={botonPrincipal}>
          Reintentar
        </button>
      </div>
    )
  if (estado.grupos.length === 0)
    return <p className="py-6 text-center text-2xl font-bold">{estado.q ? TEXTO_BUSQUEDA_VACIA : TEXTO_SIN_GRUPOS}</p>
  return (
    <div className="flex flex-col gap-1">
      {/* Cabecera de la tabla, chica, como en la TV. */}
      <div aria-hidden="true" className={`${COLUMNAS} titular px-3 pb-1 text-[1rem] tracking-wider text-niebla`}>
        <span />
        <span>Grupo</span>
        <span className="text-center">Jug.</span>
        <span className="text-center">PJ</span>
        <span className="text-right">Último</span>
      </div>
      <ul className="tabla-posiciones flex flex-col gap-1">
        {estado.grupos.map((g) => (
          <li key={g.idPublico} className="odd:[&>button]:bg-panel even:[&>button]:bg-[#141d33]">
            <FilaTabla
              grupo={g}
              mio={g.idPublico in mios}
              entrando={entrando === g.idPublico}
              bloqueada={entrando !== null}
              onTocar={() => onTocar(g)}
            />
          </li>
        ))}
      </ul>
    </div>
  )
}

interface PropsFila {
  grupo: GrupoLista
  mio: boolean
  entrando: boolean
  bloqueada: boolean
  onTocar: () => void
}

function FilaTabla({ grupo, mio, entrando, bloqueada, onTocar }: PropsFila) {
  return (
    <button
      type="button"
      onClick={onTocar}
      disabled={bloqueada}
      aria-busy={entrando || undefined}
      className={`${COLUMNAS} corte min-h-16 w-full px-3 py-2 text-left shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] [--corte:0.5rem] touch-manipulation active:brightness-125 disabled:cursor-wait ${
        bloqueada && !entrando ? 'opacity-50' : ''
      } ${mio ? 'shadow-[inset_0.3rem_0_0_var(--color-equipo-a)]' : ''}`}
    >
      <span aria-hidden="true" className="pos titular text-center text-[1.3rem] text-niebla tabular-nums" />
      <span className="flex min-w-0 items-center gap-2">
        {!grupo.publico && <IconoCandado etiqueta="Privado" className="size-5 shrink-0 text-niebla" />}
        <span className="titular min-w-0 text-[1.45rem] break-words sm:text-[1.75rem]">{grupo.nombre}</span>
      </span>
      <span className="titular text-center text-[1.45rem] tabular-nums">
        {grupo.jugadores}
        <span className="sr-only"> jugadores</span>
      </span>
      <span className="titular text-center text-[1.45rem] tabular-nums">
        {grupo.partidos}
        <span className="sr-only"> partidos</span>
      </span>
      <span className="text-right text-sm font-bold">
        {entrando ? (
          <span className="text-tiza">Entrando…</span>
        ) : mio ? (
          <span className="inline-flex items-center gap-1 text-equipo-a">
            <IconoTilde className="size-4 shrink-0" />
            <span>Tuyo</span>
          </span>
        ) : (
          <span className="text-niebla">{textoUltimoPartido(grupo.ultimoPartidoEn)}</span>
        )}
      </span>
    </button>
  )
}

/**
 * idPublico → grupoId de los grupos de este celular (para "Tuyo" y entrar sin código). El
 * idPublico de cada uno viene con la info del grupo (useInfoGrupo): una "sonda" por grupo.
 */
function useIdPublicosMios() {
  const misGrupos = useMisGrupos()
  const [porGrupo, setPorGrupo] = useState<Record<Id, string>>({})
  const reportar = useCallback((grupoId: Id, idPublico: string | null) => {
    setPorGrupo((prev) => {
      if ((prev[grupoId] ?? null) === idPublico) return prev
      const sig = { ...prev }
      if (idPublico) sig[grupoId] = idPublico
      else delete sig[grupoId]
      return sig
    })
  }, [])
  const porIdPublico: Record<string, Id> = {}
  for (const g of misGrupos) {
    const idPublico = porGrupo[g.id]
    if (idPublico) porIdPublico[idPublico] = g.id
  }
  const sondas = misGrupos.map((g) => <SondaIdPublico key={g.id} grupoId={g.id} onIdPublico={reportar} />)
  return { porIdPublico, sondas }
}

function SondaIdPublico({ grupoId, onIdPublico }: { grupoId: Id; onIdPublico: (grupoId: Id, idPublico: string | null) => void }) {
  const idPublico = useInfoGrupo(grupoId)?.idPublico
  useEffect(() => {
    if (idPublico !== undefined) onIdPublico(grupoId, idPublico)
  }, [grupoId, idPublico, onIdPublico])
  return null
}

type ErrorHoja = { tipo: 'incorrecto' } | { tipo: 'bloqueo'; hasta: number } | { tipo: 'sin-red' } | { tipo: 'otro' }

interface PropsHoja {
  grupo: GrupoLista
  onCerrar: () => void
  onEntrar: (grupoId: Id) => void
}

/** Hoja "Código del grupo": sube desde abajo sobre la lista oscurecida. */
function HojaCodigo({ grupo, onCerrar, onEntrar }: PropsHoja) {
  const [codigo, setCodigo] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<ErrorHoja | null>(null)
  const campo = useRef<HTMLInputElement>(null)
  const idTitulo = useId()
  const idTexto = useId()
  const idError = useId()
  const ahora = useAhora(1000)

  const bloqueado = error?.tipo === 'bloqueo' && error.hasta > ahora
  const listo = codigo.length === LARGO_CODIGO && !enviando && !bloqueado

  useEffect(() => {
    campo.current?.focus()
  }, [])

  // Cuando termina el bloqueo se limpia el aviso y vuelve el foco al campo.
  useEffect(() => {
    if (error?.tipo === 'bloqueo' && !bloqueado) {
      setError(null)
      campo.current?.focus()
    }
  }, [error, bloqueado])

  async function entrar() {
    if (!listo) return
    setEnviando(true)
    setError(null)
    try {
      const grupoId = await entrarAGrupo(grupo.idPublico, codigo)
      onEntrar(grupoId)
    } catch (e) {
      setEnviando(false)
      if (e instanceof CodigoIncorrectoError) {
        setError({ tipo: 'incorrecto' })
        setCodigo('')
        campo.current?.focus()
      } else if (e instanceof DemasiadosIntentosError) {
        setError({ tipo: 'bloqueo', hasta: e.reintentarEn })
      } else if (e instanceof SinConexionError) {
        setError({ tipo: 'sin-red' })
      } else {
        setError({ tipo: 'otro' })
      }
    }
  }

  function teclas(e: KeyboardEvent) {
    if (e.key === 'Escape') onCerrar()
  }

  const textoError =
    error === null
      ? null
      : error.tipo === 'incorrecto'
        ? TEXTO_CODIGO_INCORRECTO
        : error.tipo === 'bloqueo'
          ? bloqueado
            ? textoDemasiadosIntentos(minutosParaReintentar(error.hasta, ahora))
            : null
          : error.tipo === 'sin-red'
            ? TEXTO_NECESITA_CONEXION
            : TEXTO_ERROR_ENTRAR_GRUPO

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end" onKeyDown={teclas}>
      {/* Fondo oscurecido: tocarlo cierra la hoja. */}
      <div aria-hidden="true" onClick={onCerrar} className="absolute inset-0 bg-noche/80 backdrop-blur-[2px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={idTitulo}
        aria-describedby={idTexto}
        className="animar-subir relative mx-auto flex w-full max-w-xl flex-col gap-4 border-t-4 border-equipo-a bg-panel px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(0,0,0,0.6)]"
      >
        <h2 id={idTitulo} className="titular text-[2rem]">
          Código del grupo
        </h2>
        <p className="flex items-center gap-2 text-xl font-bold">
          <IconoCandado className="size-5 shrink-0 text-niebla" />
          <span className="min-w-0 break-words">{grupo.nombre}</span>
        </p>
        <p id={idTexto} className="text-lg text-niebla">
          {TEXTO_PEDI_CODIGO}
        </p>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void entrar()
          }}
        >
          <input
            ref={campo}
            type="text"
            aria-label="Código"
            aria-describedby={idError}
            aria-invalid={error?.tipo === 'incorrecto' || undefined}
            value={codigo}
            onChange={(e) => setCodigo(normalizarCodigo(e.target.value))}
            disabled={bloqueado}
            autoCapitalize="characters"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="······"
            className="titular min-h-20 w-full rounded-md border-2 border-tiza/40 bg-noche px-3 text-center text-[3.25rem] tracking-[0.3em] text-tiza tabular-nums placeholder:text-tiza/25 focus:border-equipo-a focus:outline-none disabled:opacity-50"
          />
          <div id={idError} aria-live="polite" className="min-h-7 text-center text-xl font-bold text-vivo">
            {textoError && <p>{textoError}</p>}
          </div>
          <button type="submit" disabled={!listo} className={botonPrincipal}>
            {enviando ? 'Entrando…' : 'Entrar'}
          </button>
        </form>
        <button type="button" onClick={onCerrar} className={`${linkTexto} self-center`}>
          Cancelar
        </button>
      </div>
    </div>
  )
}
