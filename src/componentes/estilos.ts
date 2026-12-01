// Clases compartidas para botones táctiles grandes (mínimo 48 px, spec 0.7), con el estilo
// "Transmisión": letra condensada itálica en mayúsculas y corte en diagonal (ver index.css).
const base =
  'corte titular flex min-h-16 w-full items-center justify-center px-6 text-[1.75rem] leading-none tracking-wide ' +
  'touch-manipulation select-none active:scale-[0.98] transition-transform'

export const botonPrincipal =
  `${base} boton-tv active:brightness-90 disabled:cursor-not-allowed disabled:bg-none disabled:bg-tiza/20 disabled:text-tiza/50`

export const botonSecundario = `${base} bg-tiza/10 text-tiza shadow-[inset_0_0_0_2px_rgb(255_255_255/0.35)] active:bg-tiza/20`

export const campoTexto =
  'min-h-14 w-full rounded-md border-2 border-tiza/40 bg-noche/60 px-4 text-xl text-tiza ' +
  'placeholder:text-tiza/40 focus:border-equipo-a focus:outline-none'

/** Título de pantalla (h1): condensado itálico en mayúsculas. */
export const tituloPantalla = 'titular text-[2.75rem] break-words'

/** Subtítulo de sección (h2). */
export const tituloSeccion = 'titular text-[1.75rem]'

/** Link de texto chico (pie de pantalla, "Cambiar", "Desvincular"): al menos 48 px de alto. */
export const linkTexto =
  'flex min-h-12 items-center px-4 text-lg underline underline-offset-4 opacity-90 active:opacity-100 ' +
  'disabled:cursor-not-allowed disabled:opacity-40'
