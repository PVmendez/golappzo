// US-10 (#10) y US-06 (#6): sonido de la alerta (tres pitidos con Web Audio) y desbloqueo del
// audio con un toque (restricción de iOS: el AudioContext solo arranca tras un gesto).
//
// Interfaz que asumen estos tests (src/logica/sonido.ts):
//   desbloquearAudio(): void  →  crea (una sola vez) el AudioContext y lo `resume()`. Nunca tira.
//   sonarAlerta(): void       →  tres pitidos (tres osciladores con start/stop). Nunca tira,
//                                aunque no haya Web Audio.
// Usa `window.AudioContext` o, si no hay, `window.webkitAudioContext`. El contexto es único
// por módulo (por eso cada test importa el módulo de nuevo).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function parametro() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  }
}

let creados: AudioContextFalso[]

class AudioContextFalso {
  state: 'suspended' | 'running' = 'suspended'
  currentTime = 0
  destination = {}
  osciladores: { start: ReturnType<typeof vi.fn>; stop: ReturnType<typeof vi.fn> }[] = []
  resume = vi.fn(async () => {
    this.state = 'running'
  })
  close = vi.fn(async () => undefined)
  constructor() {
    creados.push(this)
  }
  createOscillator() {
    const osc = {
      type: 'sine',
      frequency: parametro(),
      detune: parametro(),
      connect: vi.fn((n: unknown) => n),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      addEventListener: vi.fn(),
      onended: null,
    }
    this.osciladores.push(osc)
    return osc
  }
  createGain() {
    return { gain: parametro(), connect: vi.fn((n: unknown) => n), disconnect: vi.fn() }
  }
}

async function importarSonido() {
  vi.resetModules()
  return import('./sonido')
}

beforeEach(() => {
  creados = []
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('sonido de la alerta', () => {
  it('desbloqueo de audio al tocar: crea el contexto y lo reanuda', async () => {
    vi.stubGlobal('AudioContext', AudioContextFalso)
    const { desbloquearAudio } = await importarSonido()
    // Cuando toco "Iniciar partido" (o el primer toque en el Juego al retomar)
    desbloquearAudio()
    // Entonces el audio queda habilitado
    expect(creados).toHaveLength(1)
    expect(creados[0].resume).toHaveBeenCalled()
  })

  it('desbloquear dos veces reusa el mismo contexto', async () => {
    vi.stubGlobal('AudioContext', AudioContextFalso)
    const { desbloquearAudio } = await importarSonido()
    desbloquearAudio()
    desbloquearAudio()
    expect(creados).toHaveLength(1)
  })

  it('la alerta son tres pitidos', async () => {
    vi.stubGlobal('AudioContext', AudioContextFalso)
    const { desbloquearAudio, sonarAlerta } = await importarSonido()
    desbloquearAudio()
    sonarAlerta()
    expect(creados).toHaveLength(1)
    const osc = creados[0].osciladores
    expect(osc).toHaveLength(3)
    for (const o of osc) {
      expect(o.start).toHaveBeenCalledTimes(1)
      expect(o.stop).toHaveBeenCalledTimes(1)
    }
  })

  it('usa webkitAudioContext si es lo único que hay (Safari viejo)', async () => {
    vi.stubGlobal('AudioContext', undefined)
    vi.stubGlobal('webkitAudioContext', AudioContextFalso)
    const { desbloquearAudio, sonarAlerta } = await importarSonido()
    desbloquearAudio()
    sonarAlerta()
    expect(creados).toHaveLength(1)
    expect(creados[0].osciladores).toHaveLength(3)
  })

  it('sin Web Audio no tira: la alerta visual y la vibración siguen', async () => {
    vi.stubGlobal('AudioContext', undefined)
    vi.stubGlobal('webkitAudioContext', undefined)
    const { desbloquearAudio, sonarAlerta } = await importarSonido()
    expect(() => desbloquearAudio()).not.toThrow()
    expect(() => sonarAlerta()).not.toThrow()
  })

  it('si el constructor de AudioContext tira, no rompe', async () => {
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          throw new Error('NotAllowedError')
        }
      },
    )
    const { desbloquearAudio, sonarAlerta } = await importarSonido()
    expect(() => desbloquearAudio()).not.toThrow()
    expect(() => sonarAlerta()).not.toThrow()
  })
})
