// US-03 (#3): reglas puras del armado del partido (spec US-03, pantalla Armado).
// La asignación es un Record<jugadorId, Equipo | null>: está la clave = presente; null = sin equipo.
import { describe, expect, it } from 'vitest'
import type { Equipo, Partido } from '../../shared/tipos'
import {
  CAMBIO_ARQUERO,
  ajustarCambioArquero,
  avisoDesparejos,
  equiposParaEmpezar,
  motivoNoArmarEquipos,
  motivoNoEmpezar,
  resumenArmado,
  textoConfiguracion,
  textoJugadoresFormato,
  textoPresentes,
  textoResumen,
  valoresIniciales,
  type Asignacion,
} from './armado'

/** n jugadores en A, m en B y s presentes sin equipo. */
function asignacion(a: number, b: number, sinEquipo = 0): Asignacion {
  const r: Record<string, Equipo | null> = {}
  for (let i = 0; i < a; i++) r[`a${i}`] = 'A'
  for (let i = 0; i < b; i++) r[`b${i}`] = 'B'
  for (let i = 0; i < sinEquipo; i++) r[`s${i}`] = null
  return r
}

function partido(extra: Partial<Partido> = {}): Partido {
  return {
    id: 'p1',
    grupoId: 'g',
    formato: 7,
    duracionMin: 60,
    cambioArqueroMin: 8,
    empezadoEn: 1,
    terminadoEn: 2,
    ...extra,
  }
}

describe('armado: resumen y textos (US-03)', () => {
  it('partido de 5 con 10 presentes: el resumen dice "Presentes: 10 · Equipo A: 5 · Equipo B: 5"', () => {
    // Dado que marqué 10 presentes y asigné 5 a cada equipo
    const asig = asignacion(5, 5)
    // Cuando calculo el resumen
    const resumen = resumenArmado(asig)
    // Entonces cuenta presentes y equipos
    expect(resumen).toEqual({ presentes: 10, equipoA: 5, equipoB: 5, sinEquipo: 0 })
    expect(textoResumen(asig)).toBe('Presentes: 10 · Equipo A: 5 · Equipo B: 5')
  })

  it('el resumen cuenta a los presentes sin equipo como presentes', () => {
    // Dado 4 en A, 3 en B y 2 sin equipo
    // Entonces son 9 presentes
    expect(textoResumen(asignacion(4, 3, 2))).toBe('Presentes: 9 · Equipo A: 4 · Equipo B: 3')
    expect(textoResumen({})).toBe('Presentes: 0 · Equipo A: 0 · Equipo B: 0')
  })

  it('el texto informativo del formato: Fútbol 5 = "10 jugadores", Fútbol 7 = "14 jugadores"', () => {
    expect(textoJugadoresFormato(5)).toBe('10 jugadores')
    expect(textoJugadoresFormato(7)).toBe('14 jugadores')
  })
})

describe('armado en dos pasos: paso 1 "Armar partido" (presentes)', () => {
  it('el resumen del paso 1 dice cuántos vinieron sobre los que pide el formato: "Presentes: 8 de 10"', () => {
    // Dado que marqué 8 presentes (sin equipo todavía) en Fútbol 5
    const asig = asignacion(0, 0, 8)
    // Cuando calculo el resumen del paso 1
    // Entonces dice "Presentes: 8 de 10"
    expect(textoPresentes(asig, 5)).toBe('Presentes: 8 de 10')
    // Y en Fútbol 7 compara contra 14
    expect(textoPresentes(asig, 7)).toBe('Presentes: 8 de 14')
    // Y cuenta a todos los presentes, tengan o no equipo
    expect(textoPresentes(asignacion(2, 1, 1), 5)).toBe('Presentes: 4 de 10')
    expect(textoPresentes({}, 5)).toBe('Presentes: 0 de 10')
    // Y si vinieron de más lo muestra igual (el formato es informativo)
    expect(textoPresentes(asignacion(0, 0, 12), 5)).toBe('Presentes: 12 de 10')
  })

  it('"Armar equipos" está bloqueado con menos de 2 presentes: "Elegí al menos 2 jugadores"', () => {
    // Dado que no marqué a nadie, o a uno solo
    // Entonces "Armar equipos" está bloqueado con ese motivo
    expect(motivoNoArmarEquipos({})).toBe('Elegí al menos 2 jugadores')
    expect(motivoNoArmarEquipos(asignacion(0, 0, 1))).toBe('Elegí al menos 2 jugadores')
    expect(motivoNoArmarEquipos(asignacion(1, 0))).toBe('Elegí al menos 2 jugadores')
  })

  it('con 2 o más presentes se puede pasar a armar los equipos, tengan o no equipo', () => {
    // Dado 2 presentes sin equipo
    // Entonces no hay motivo para bloquear "Armar equipos"
    expect(motivoNoArmarEquipos(asignacion(0, 0, 2))).toBeNull()
    expect(motivoNoArmarEquipos(asignacion(5, 4, 1))).toBeNull()
    expect(motivoNoArmarEquipos(asignacion(0, 0, 14))).toBeNull()
  })
})

describe('armado: cuándo se puede empezar (US-03)', () => {
  it('partido de 5 con 10 presentes: con 5 y 5 asignados se puede empezar', () => {
    // Dado 10 presentes, 5 en cada equipo
    // Entonces no hay motivo para bloquear "Empezar partido"
    expect(motivoNoEmpezar(asignacion(5, 5))).toBeNull()
  })

  it('falta asignar equipo: con 10 presentes y 1 sin equipo dice "Falta asignar equipo a 1 presente"', () => {
    // Dado que marqué 10 presentes y 1 no tiene equipo
    const asig = asignacion(5, 4, 1)
    // Entonces "Empezar partido" está bloqueado con ese motivo
    expect(motivoNoEmpezar(asig)).toBe('Falta asignar equipo a 1 presente')
  })

  it('falta asignar equipo: con varios sin equipo usa el plural', () => {
    expect(motivoNoEmpezar(asignacion(3, 3, 4))).toBe('Falta asignar equipo a 4 presentes')
  })

  it('sin al menos un jugador en cada equipo dice "Asigná al menos un jugador a cada equipo"', () => {
    // Dado que nadie está presente, o todos en el mismo equipo
    expect(motivoNoEmpezar({})).toBe('Asigná al menos un jugador a cada equipo')
    expect(motivoNoEmpezar(asignacion(5, 0))).toBe('Asigná al menos un jugador a cada equipo')
    expect(motivoNoEmpezar(asignacion(0, 1))).toBe('Asigná al menos un jugador a cada equipo')
  })

  it('si faltan las dos cosas, manda el primer motivo de la spec (un jugador en cada equipo)', () => {
    // Dado 3 presentes, todos sin equipo
    expect(motivoNoEmpezar(asignacion(0, 0, 3))).toBe('Asigná al menos un jugador a cada equipo')
  })

  it('el formato es informativo: 3 contra 3 en Fútbol 5 se puede empezar', () => {
    expect(motivoNoEmpezar(asignacion(3, 3))).toBeNull()
  })
})

describe('armado: equipos desparejos (US-03)', () => {
  it('equipos desparejos: 6 contra 4 avisa "Los equipos tienen distinta cantidad (6 contra 4). ¿Empezar igual?"', () => {
    // Dado que asigné 6 jugadores al Equipo A y 4 al B
    // Cuando pregunto si hay que avisar
    // Entonces el aviso nombra primero al Equipo A
    expect(avisoDesparejos(asignacion(6, 4))).toBe(
      'Los equipos tienen distinta cantidad (6 contra 4). ¿Empezar igual?',
    )
    expect(avisoDesparejos(asignacion(4, 6))).toBe(
      'Los equipos tienen distinta cantidad (4 contra 6). ¿Empezar igual?',
    )
  })

  it('con equipos parejos no hay aviso', () => {
    expect(avisoDesparejos(asignacion(5, 5))).toBeNull()
    expect(avisoDesparejos(asignacion(7, 7))).toBeNull()
  })

  it('equiposParaEmpezar devuelve solo los presentes con equipo (lo que recibe empezarPartido)', () => {
    expect(equiposParaEmpezar({ j1: 'A', j2: 'B', j3: 'A' })).toEqual({ j1: 'A', j2: 'B', j3: 'A' })
  })
})

describe('armado: formato e intervalo de arquero (US-03)', () => {
  it('intervalo por defecto: sin partidos anteriores arranca en Fútbol 5 y 6 min', () => {
    // Dado que el grupo no tiene partidos anteriores
    // Cuando calculo los valores iniciales del armado
    // Entonces son Fútbol 5 y cambio de arquero cada 6 min
    expect(valoresIniciales(undefined)).toEqual({ formato: 5, cambioArqueroMin: 6 })
    expect(CAMBIO_ARQUERO).toEqual({ min: 1, max: 30, porDefecto: 6 })
  })

  it('con un partido anterior arranca con su formato e intervalo', () => {
    // Dado que el último partido fue Fútbol 7 con cambio cada 8 min
    expect(valoresIniciales(partido({ formato: 7, cambioArqueroMin: 8 }))).toEqual({ formato: 7, cambioArqueroMin: 8 })
  })

  it('intervalo de arquero configurado: [+] y [−] mueven de a 1 minuto dentro de 1 a 30', () => {
    // Dado 6 min
    // Cuando sumo 4 veces
    let min = 6
    for (let i = 0; i < 4; i++) min = ajustarCambioArquero(min, +1)
    // Entonces queda en 10
    expect(min).toBe(10)
    // Y no baja de 1 ni pasa de 30
    expect(ajustarCambioArquero(1, -1)).toBe(1)
    expect(ajustarCambioArquero(30, +1)).toBe(30)
    expect(ajustarCambioArquero(2, -1)).toBe(1)
  })
})

describe('armado: línea de configuración del paso 2', () => {
  it('textoConfiguracion arma "Fútbol N · Arquero cada M min" con el formato y el intervalo', () => {
    // Dado Fútbol 7 con cambio cada 8 min
    // Cuando armo la línea del paso 2
    // Entonces dice "Fútbol 7 · Arquero cada 8 min"
    expect(textoConfiguracion(7, 8)).toBe('Fútbol 7 · Arquero cada 8 min')
    expect(textoConfiguracion(5, 6)).toBe('Fútbol 5 · Arquero cada 6 min')
    expect(textoConfiguracion(5, 1)).toBe('Fútbol 5 · Arquero cada 1 min')
    expect(textoConfiguracion(7, 30)).toBe('Fútbol 7 · Arquero cada 30 min')
  })
})
