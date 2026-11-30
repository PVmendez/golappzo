// US-10 (#10) y US-06 (#6): sonido de las alertas con Web Audio (sin archivos, anda offline).
// iOS solo deja arrancar el AudioContext después de un gesto: por eso `desbloquearAudio()` se
// llama al tocar "Iniciar partido" y con el primer toque en el Juego. Nada de esto tira: si no
// hay audio, quedan el cartel y la vibración.

type ConstructorAudio = new () => AudioContext

declare global {
  interface Window {
    webkitAudioContext?: ConstructorAudio
  }
}

let contexto: AudioContext | null = null

function obtenerContexto(): AudioContext | null {
  if (contexto) return contexto
  try {
    if (typeof window === 'undefined') return null
    const Constructor: ConstructorAudio | undefined = window.AudioContext ?? window.webkitAudioContext
    if (!Constructor) return null
    contexto = new Constructor()
  } catch {
    contexto = null
  }
  return contexto
}

function reanudar(ctx: AudioContext): void {
  try {
    void ctx.resume?.()?.catch(() => undefined)
  } catch {
    // sin permiso todavía: se reintenta en el próximo toque o alerta
  }
}

/**
 * Crea (una sola vez) el AudioContext y lo reanuda. Llamar desde un toque (click). Resuelve
 * true si el audio quedó habilitado ('running'); si no, conviene reintentar en el próximo
 * toque. Nunca tira ni rechaza.
 */
export function desbloquearAudio(): Promise<boolean> {
  try {
    const ctx = obtenerContexto()
    if (!ctx) return Promise.resolve(false)
    if (ctx.state === 'running') return Promise.resolve(true)
    const promesa = ctx.resume?.()
    if (!promesa || typeof promesa.then !== 'function') return Promise.resolve(audioListo())
    return promesa.then(
      () => audioListo(),
      () => false,
    )
  } catch {
    return Promise.resolve(false)
  }
}

/** true si el AudioContext existe y está sonando ('running'). */
export function audioListo(): boolean {
  return contexto?.state === 'running'
}

const PITIDOS = 3
const DURACION_PITIDO_S = 0.22
const PAUSA_PITIDO_S = 0.12
const FRECUENCIA_HZ = 1760

/** Tres pitidos agudos y fuertes (se tienen que oír en la cancha). */
export function sonarAlerta(): void {
  try {
    const ctx = obtenerContexto()
    if (!ctx) return
    if (ctx.state === 'suspended') reanudar(ctx)
    const inicio = ctx.currentTime + 0.02
    for (let i = 0; i < PITIDOS; i++) {
      const t = inicio + i * (DURACION_PITIDO_S + PAUSA_PITIDO_S)
      const oscilador = ctx.createOscillator()
      const volumen = ctx.createGain()
      oscilador.type = 'square'
      oscilador.frequency.setValueAtTime(FRECUENCIA_HZ, t)
      volumen.gain.setValueAtTime(0.0001, t)
      volumen.gain.exponentialRampToValueAtTime(0.6, t + 0.01)
      volumen.gain.setValueAtTime(0.6, t + DURACION_PITIDO_S - 0.03)
      volumen.gain.exponentialRampToValueAtTime(0.0001, t + DURACION_PITIDO_S)
      oscilador.connect(volumen)
      volumen.connect(ctx.destination)
      oscilador.start(t)
      oscilador.stop(t + DURACION_PITIDO_S)
    }
  } catch {
    // sin audio: quedan el cartel y la vibración
  }
}
