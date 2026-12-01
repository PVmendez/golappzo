// US-11 (#12) Puntuar a los compañeros: puntuaciones en el celular (IndexedDB + cola de
// subida), su subida a la nube y los agregados anónimos que baja el GET.
//
// Interfaz esperada:
// - shared/puntuaciones.ts (pura, la usan la PWA y el Worker):
//     PLAZO_PUNTUAR_MS = 24 * 60 * 60 * 1000
//     puntuacionAbierta(partido: Pick<Partido, 'terminadoEn'>, ahora: number): boolean
//       // true si terminó y ahora <= terminadoEn + 24 h
// - src/datos/puntuaciones.ts:
//     class PuntuacionInvalidaError extends Error
//     puntuar(partidoId, deJugadorId, aJugadorId, estrellas): Promise<Puntuacion>
//       // upsert en la tabla Dexie `puntuaciones` (clave [partidoId+deJugadorId+aJugadorId]) +
//       // pendiente { entidad: 'puntuacion', clave: claveCompuesta(partidoId, de, a) }, en una
//       // transacción. actualizadoEn = Date.now(). Tira PuntuacionInvalidaError sin escribir si:
//       // estrellas no es entero de 1 a 5, de = a, de o a no jugaron el partido, el partido no está,
//       // sigue en curso o pasaron más de 24 h desde terminadoEn.
//       // US-12 (#19): cada puntuación lleva `id` (aleatorio, se genera una vez por (partido, de, a)
//       // y se reutiliza al cambiar las estrellas). Viaja en el lote; la nube no guarda `de`.
//     misPuntuaciones(partidoId, deJugadorId): Promise<Record<Id, number>>   // aJugadorId → estrellas
//     usePuntuacionesPromedio(grupoId): Record<Id, { cantidad: number; suma: number }> | undefined
//       // agregados por jugador que bajó GET /api/grupos/:id (campo `estrellas`)
// - src/datos/db.ts: EntidadPendiente suma 'puntuacion'; tabla `puntuaciones` (versión nueva).
import { renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Id, Partido, Puntuacion } from '../../shared/tipos'
import { PLAZO_PUNTUAR_MS, puntuacionAbierta } from '../../shared/puntuaciones'
import { crearNube, fetchSinSenal, puntuacionesEnLaNube, subirLote, type Nube } from '../../tests/unit/nube'
import { claveCompuesta, db } from './db'
import { agregarJugador, crearGrupo } from './grupos'
import { empezarPartido, terminarPartido } from './partidos'
import {
  misPuntuaciones,
  PuntuacionInvalidaError,
  puntuar,
  usePuntuacionesPromedio,
} from './puntuaciones'
import { contarPendientes, descargarGrupo, sincronizar } from './sync'

const EMPEZO = new Date('2026-12-01T20:05:00-03:00').getTime()
const TERMINO = EMPEZO + 60 * 60_000
const HORA = 60 * 60_000

let nube: Nube

async function borrarCelular() {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
}

/**
 * Partido de Juan, Tincho, Pedro y Nico (A) contra Rulo y Lucho (B), empezado 20:05 y terminado 21:05 en
 * este celular. Fede es del grupo pero no jugó. El reloj (solo Date) queda en `ahora`.
 */
async function partidoTerminado(ahora = TERMINO + HORA) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of ['Juan', 'Tincho', 'Pedro', 'Nico', 'Fede', 'Rulo', 'Lucho']) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(EMPEZO)
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin: 6,
    equipos: {
      [ids['Juan']]: 'A',
      [ids['Tincho']]: 'A',
      [ids['Pedro']]: 'A',
      [ids['Nico']]: 'A',
      [ids['Rulo']]: 'B',
      [ids['Lucho']]: 'B',
    },
  })
  vi.setSystemTime(TERMINO)
  await terminarPartido(partido.id)
  vi.setSystemTime(ahora)
  return { grupo, ids, partido: { ...partido, terminadoEn: TERMINO } as Partido }
}

const tablaPuntuaciones = () => db.table<Puntuacion>('puntuaciones')

async function pendientesDePuntuaciones(grupoId: Id) {
  return (await db.pendientes.where('grupoId').equals(grupoId).toArray()).filter((p) => p.entidad === 'puntuacion')
}

beforeEach(async () => {
  await borrarCelular()
  nube = crearNube()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('puntuacionAbierta (plazo de 24 h)', () => {
  const terminado = { terminadoEn: TERMINO }
  it('abierta hasta 24 h después de terminar, cerrada después y cerrada si sigue en curso', () => {
    expect(PLAZO_PUNTUAR_MS).toBe(24 * HORA)
    expect(puntuacionAbierta(terminado, TERMINO + HORA)).toBe(true)
    expect(puntuacionAbierta(terminado, TERMINO + 24 * HORA)).toBe(true)
    expect(puntuacionAbierta(terminado, TERMINO + 25 * HORA)).toBe(false)
    expect(puntuacionAbierta({ terminadoEn: null }, TERMINO)).toBe(false)
  })
})

describe('puntuar (US-11)', () => {
  it('Juan puntúa desde su celular: 4 estrellas a Pedro quedan en el celular y en la cola de subida', async () => {
    // Dado que el partido terminó hace 1 hora
    const { grupo, ids, partido } = await partidoTerminado()

    // Cuando Juan le pone 4 estrellas a Pedro
    const p = await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)

    // Entonces la puntuación queda guardada
    const esperada: Puntuacion = {
      id: expect.any(String),
      partidoId: partido.id,
      deJugadorId: ids['Juan'],
      aJugadorId: ids['Pedro'],
      estrellas: 4,
      actualizadoEn: TERMINO + HORA,
    }
    expect(p).toEqual(esperada)
    expect(await tablaPuntuaciones().toArray()).toEqual([esperada])
    expect(await misPuntuaciones(partido.id, ids['Juan'])).toEqual({ [ids['Pedro']]: 4 })
    expect(await pendientesDePuntuaciones(grupo.id)).toEqual([
      expect.objectContaining({ entidad: 'puntuacion', clave: claveCompuesta(partido.id, ids['Juan'], ids['Pedro']) }),
    ])
    // Y se sube a la nube
    expect(await sincronizar(grupo.id, { fetch: nube.fetch })).toMatchObject({ ok: true, rechazados: 0 })
    expect(puntuacionesEnLaNube(nube, partido.id)).toEqual([
      { id: p.id, a_jugador_id: ids['Pedro'], estrellas: 4, actualizado_en: TERMINO + HORA },
    ])
  })

  it('cambiar una puntuación', async () => {
    // Dado que le puse 4 estrellas a Pedro
    const { grupo, ids, partido } = await partidoTerminado()
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)
    await sincronizar(grupo.id, { fetch: nube.fetch })

    const [primera] = await tablaPuntuaciones().toArray()

    // Cuando toco la tercera estrella
    vi.setSystemTime(TERMINO + 2 * HORA)
    const cambiada = await puntuar(partido.id, ids['Juan'], ids['Pedro'], 3)
    // (US-12: misma puntuación, mismo id)
    expect(cambiada.id).toBe(primera.id)

    // Entonces queda en 3 y hay una sola puntuación de Juan a Pedro para ese partido
    expect(await tablaPuntuaciones().toArray()).toEqual([
      expect.objectContaining({ deJugadorId: ids['Juan'], aJugadorId: ids['Pedro'], estrellas: 3, actualizadoEn: TERMINO + 2 * HORA }),
    ])
    expect(await misPuntuaciones(partido.id, ids['Juan'])).toEqual({ [ids['Pedro']]: 3 })
    await sincronizar(grupo.id, { fetch: nube.fetch })
    expect(puntuacionesEnLaNube(nube, partido.id)).toEqual([expect.objectContaining({ id: primera.id, estrellas: 3 })])
  })

  it('puntuar sin señal', async () => {
    // Dado que no tengo internet y el partido está en mi celular (terminado y sin subir)
    const { grupo, ids, partido } = await partidoTerminado()
    expect(await sincronizar(grupo.id, { fetch: fetchSinSenal })).toEqual({ ok: false, motivo: 'sin-red' })

    // Cuando puntúo a 3 compañeros
    await puntuar(partido.id, ids['Juan'], ids['Tincho'], 5)
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)
    await puntuar(partido.id, ids['Juan'], ids['Nico'], 2)
    expect(await sincronizar(grupo.id, { fetch: fetchSinSenal })).toEqual({ ok: false, motivo: 'sin-red' })
    expect(await pendientesDePuntuaciones(grupo.id)).toHaveLength(3)

    // Entonces se suben cuando vuelve la señal (junto con el partido terminado)
    expect(await sincronizar(grupo.id, { fetch: nube.fetch })).toMatchObject({ ok: true, rechazados: 0 })
    expect(await contarPendientes(grupo.id)).toBe(0)
    expect(puntuacionesEnLaNube(nube, partido.id).map((f) => [f.a_jugador_id, f.estrellas]).sort()).toEqual(
      [
        [ids['Tincho'], 5],
        [ids['Pedro'], 4],
        [ids['Nico'], 2],
      ].sort(),
    )
  })

  it('no me puedo puntuar: Juan a Juan tira y no escribe nada', async () => {
    const { grupo, ids, partido } = await partidoTerminado()
    const antes = await contarPendientes(grupo.id)
    await expect(puntuar(partido.id, ids['Juan'], ids['Juan'], 5)).rejects.toBeInstanceOf(PuntuacionInvalidaError)
    expect(await tablaPuntuaciones().count()).toBe(0)
    expect(await contarPendientes(grupo.id)).toBe(antes)
  })

  it.each([0, 6, 2.5, -1, Number.NaN])('estrellas fuera de 1 a 5 (%s) tira y no escribe nada', async (estrellas) => {
    const { ids, partido } = await partidoTerminado()
    await expect(puntuar(partido.id, ids['Juan'], ids['Pedro'], estrellas)).rejects.toBeInstanceOf(PuntuacionInvalidaError)
    expect(await tablaPuntuaciones().count()).toBe(0)
  })

  it('solo entre los que jugaron ese partido: Fede (del grupo, no jugó) no puntúa ni recibe', async () => {
    const { ids, partido } = await partidoTerminado()
    await expect(puntuar(partido.id, ids['Fede'], ids['Pedro'], 4)).rejects.toBeInstanceOf(PuntuacionInvalidaError)
    await expect(puntuar(partido.id, ids['Juan'], ids['Fede'], 4)).rejects.toBeInstanceOf(PuntuacionInvalidaError)
    expect(await tablaPuntuaciones().count()).toBe(0)
  })

  it('solo a tu equipo: Juan (A) no puntúa a Rulo (B) ni Rulo a Juan, y no escribe nada', async () => {
    const { grupo, ids, partido } = await partidoTerminado()
    await expect(puntuar(partido.id, ids['Juan'], ids['Rulo'], 5)).rejects.toThrow('Solo se puntúa a compañeros de tu equipo.')
    await expect(puntuar(partido.id, ids['Rulo'], ids['Juan'], 1)).rejects.toBeInstanceOf(PuntuacionInvalidaError)
    expect(await tablaPuntuaciones().count()).toBe(0)
    expect(await pendientesDePuntuaciones(grupo.id)).toHaveLength(0)
  })

  it('plazo vencido: 25 h después de terminar no se puede puntuar', async () => {
    // Dado que el partido terminó hace 25 horas
    const { ids, partido } = await partidoTerminado(TERMINO + 25 * HORA)
    // Cuando intento puntuar
    await expect(puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)).rejects.toBeInstanceOf(PuntuacionInvalidaError)
    // Entonces no se guarda nada
    expect(await tablaPuntuaciones().count()).toBe(0)
  })

  it('un partido en curso no se puntúa', async () => {
    const grupo = await crearGrupo('Fútbol de los martes')
    const juan = await agregarJugador(grupo.id, 'Juan')
    const pedro = await agregarJugador(grupo.id, 'Pedro')
    const rulo = await agregarJugador(grupo.id, 'Rulo')
    const partido = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [juan.id]: 'A', [pedro.id]: 'A', [rulo.id]: 'B' },
    })
    await expect(puntuar(partido.id, juan.id, pedro.id, 4)).rejects.toBeInstanceOf(PuntuacionInvalidaError)
  })

  it('misPuntuaciones solo trae las que dio ese jugador en ese partido', async () => {
    const { ids, partido } = await partidoTerminado()
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)
    await puntuar(partido.id, ids['Juan'], ids['Nico'], 5)
    await puntuar(partido.id, ids['Tincho'], ids['Pedro'], 1)
    expect(await misPuntuaciones(partido.id, ids['Juan'])).toEqual({ [ids['Pedro']]: 4, [ids['Nico']]: 5 })
    expect(await misPuntuaciones(partido.id, ids['Nico'])).toEqual({})
  })

  it('bajar el grupo no borra las puntuaciones propias que guarda el celular', async () => {
    const { grupo, ids, partido } = await partidoTerminado()
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)
    await sincronizar(grupo.id, { fetch: nube.fetch })
    expect(await descargarGrupo(grupo.id, { fetch: nube.fetch })).toBe('ok')
    expect(await misPuntuaciones(partido.id, ids['Juan'])).toEqual({ [ids['Pedro']]: 4 })
  })
})

describe('usePuntuacionesPromedio (agregados anónimos de la nube)', () => {
  it('Pedro no ve que fue Juan: el celular solo recibe cantidad y suma por jugador', async () => {
    // Dado que Juan (desde este celular) le puso 4 a Pedro y Nico (desde otro) le puso 3
    const { grupo, ids, partido } = await partidoTerminado()
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)
    await sincronizar(grupo.id, { fetch: nube.fetch })
    const res = await subirLote(nube, grupo.id, {
      jugadores: [],
      partidos: [],
      partidoJugadores: [],
      eventos: [],
      puntuaciones: [
        { id: crypto.randomUUID(), partidoId: partido.id, deJugadorId: ids['Nico'], aJugadorId: ids['Pedro'], estrellas: 3, actualizadoEn: TERMINO + HORA },
      ],
    })
    expect(res.status).toBe(200)

    // Cuando el celular baja el grupo
    expect(await descargarGrupo(grupo.id, { fetch: nube.fetch })).toBe('ok')

    // Entonces sabe que Pedro tiene 2 puntuaciones que suman 7, sin contar dos veces la propia
    const { result } = renderHook(() => usePuntuacionesPromedio(grupo.id))
    await waitFor(() => expect(result.current?.[ids['Pedro']]).toEqual({ cantidad: 2, suma: 7 }))
    // Y la puntuación de Nico no está en el celular: solo las propias
    expect((await tablaPuntuaciones().toArray()).map((p) => p.deJugadorId)).toEqual([ids['Juan']])
  })
})

describe('puntuaciones anónimas (US-12 #19)', () => {
  it('las estrellas siguen siendo anónimas: el celular sube id y deJugadorId, la nube guarda solo id, a quién y estrellas', async () => {
    // Dado que entré con Google, vinculé a Juan y el partido terminó hace 1 hora
    const { grupo, ids, partido } = await partidoTerminado()

    // Cuando puntúo a Pedro y a Nico
    const aPedro = await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)
    const aNico = await puntuar(partido.id, ids['Juan'], ids['Nico'], 2)
    expect(await sincronizar(grupo.id, { fetch: nube.fetch })).toMatchObject({ ok: true, rechazados: 0 })

    // Entonces cada puntuación tiene su propio id
    expect(aPedro.id).toEqual(expect.any(String))
    expect(aNico.id).toEqual(expect.any(String))
    expect(aPedro.id).not.toBe(aNico.id)
    // Y el lote viajó con id y deJugadorId (la nube lo usa solo para validar)
    const lotes = nube.pedidos.filter((p) => p.ruta.endsWith('/sync')).map((p) => p.cuerpo as { puntuaciones?: Puntuacion[] })
    const subidas = lotes.flatMap((l) => l.puntuaciones ?? [])
    expect(subidas).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: aPedro.id, deJugadorId: ids['Juan'], aJugadorId: ids['Pedro'], estrellas: 4 }),
        expect.objectContaining({ id: aNico.id, deJugadorId: ids['Juan'], aJugadorId: ids['Nico'], estrellas: 2 }),
      ]),
    )
    // Y en la nube no queda quién las dio
    expect(puntuacionesEnLaNube(nube, partido.id).map((f) => [f.id, f.a_jugador_id, f.estrellas]).sort()).toEqual(
      [
        [aPedro.id, ids['Pedro'], 4],
        [aNico.id, ids['Nico'], 2],
      ].sort(),
    )
  })

  it('cambiar las estrellas varias veces deja una sola puntuación en la nube con el mismo id', async () => {
    const { grupo, ids, partido } = await partidoTerminado()
    const primera = await puntuar(partido.id, ids['Juan'], ids['Pedro'], 4)
    await sincronizar(grupo.id, { fetch: nube.fetch })
    vi.setSystemTime(TERMINO + 2 * HORA)
    await puntuar(partido.id, ids['Juan'], ids['Pedro'], 2)
    vi.setSystemTime(TERMINO + 3 * HORA)
    const ultima = await puntuar(partido.id, ids['Juan'], ids['Pedro'], 5)
    await sincronizar(grupo.id, { fetch: nube.fetch })

    expect(ultima.id).toBe(primera.id)
    expect(await tablaPuntuaciones().count()).toBe(1)
    expect(puntuacionesEnLaNube(nube, partido.id)).toEqual([
      { id: primera.id, a_jugador_id: ids['Pedro'], estrellas: 5, actualizado_en: TERMINO + 3 * HORA },
    ])
  })
})
