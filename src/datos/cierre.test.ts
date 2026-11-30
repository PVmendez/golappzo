// US-07 (#7) Cerrar y guardar el partido: `terminarPartido` en el celular (IndexedDB + cola
// de subida, offline primero) y su subida a la nube (Worker real sobre D1 en memoria).
//
// Interfaz esperada (src/datos/partidos.ts):
//   terminarPartido(partidoId: Id): Promise<Partido>
//     - Fija `terminadoEn = Date.now()` y encola ('partido', partidoId) en una sola transacción.
//     - Borra `golappzo:marcador:<partidoId>` de localStorage (este celular deja de marcar).
//     - Si el partido no está en el celular, tira (no escribe nada).
//     - Si ya estaba terminado, no cambia `terminadoEn` (puede devolver el partido o tirar).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Id, RespuestaGrupo } from '../../shared/tipos'
import { crearNube, eventosEnLaNube, fetchSinSenal, partidosEnLaNube, type Nube } from '../../tests/unit/nube'
import { db } from './db'
import { EventoInvalidoError, registrarAsistencia, registrarGol } from './eventos'
import { agregarJugador, crearGrupo } from './grupos'
import { claveMarcador, esteCelularMarca } from './marcador'
import { empezarPartido, partidoEnCurso, terminarPartido } from './partidos'
import { contarPendientes, descargarGrupo, sincronizar } from './sync'

const EMPEZO = new Date('2026-12-01T20:05:00-03:00').getTime()
const minutos = (m: number) => m * 60_000

let nube: Nube

async function borrarCelular() {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
}

/** Partido en curso empezado a las 20:05 desde este celular. Reloj (solo Date) falso. */
async function partidoEnJuego(equipos: Record<string, Equipo> = { Juan: 'A', Tincho: 'A', Pedro: 'B', Nico: 'B' }) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of Object.keys(equipos)) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(EMPEZO)
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin: 6,
    equipos: Object.fromEntries(Object.entries(equipos).map(([n, e]) => [ids[n], e])),
  })
  return { grupo, ids, partido }
}

function pasan(ms: number) {
  vi.setSystemTime(Date.now() + ms)
}

async function pendientesDelPartido(grupoId: Id, partidoId: Id) {
  return (await db.pendientes.where('grupoId').equals(grupoId).toArray()).filter(
    (p) => p.entidad === 'partido' && p.clave === partidoId,
  )
}

beforeEach(async () => {
  await borrarCelular()
  nube = crearNube()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('terminarPartido (US-07)', () => {
  it('fin del partido con un corte de señal', async () => {
    // Dado que el partido terminó 7–5 y el dispositivo no tiene internet
    const { grupo, ids, partido } = await partidoEnJuego()
    const goleadores = ['Juan', 'Pedro', 'Juan', 'Tincho', 'Nico', 'Juan', 'Pedro', 'Tincho', 'Pedro', 'Juan', 'Nico', 'Tincho']
    for (const nombre of goleadores) {
      pasan(minutos(4))
      await registrarGol(partido.id, ids[nombre])
    }
    pasan(minutos(5))
    const termino = Date.now()
    expect(await sincronizar(grupo.id, { fetch: fetchSinSenal })).toEqual({ ok: false, motivo: 'sin-red' })

    // Cuando toco "Terminar partido" y confirmo
    const terminado = await terminarPartido(partido.id)

    // Entonces el partido queda guardado con fecha, equipos, resultado y goles por jugador
    expect(terminado).toEqual({ ...partido, terminadoEn: termino })
    expect(await db.partidos.get(partido.id)).toEqual({ ...partido, terminadoEn: termino })
    expect(await db.partidoJugadores.where('partidoId').equals(partido.id).count()).toBe(4)
    expect(await db.eventos.where('partidoId').equals(partido.id).count()).toBe(12)
    expect(await partidoEnCurso(grupo.id)).toBeUndefined()
    // Y queda en la cola de subida (sin señal no se pierde nada)
    expect(await pendientesDelPartido(grupo.id, partido.id)).not.toHaveLength(0)
    expect(await sincronizar(grupo.id, { fetch: fetchSinSenal })).toEqual({ ok: false, motivo: 'sin-red' })
    expect(partidosEnLaNube(nube, grupo.id)).toEqual([])

    // Y se sube a la nube apenas vuelve la señal, así que cualquiera del grupo lo ve en el historial
    expect(await sincronizar(grupo.id, { fetch: nube.fetch })).toMatchObject({ ok: true, rechazados: 0 })
    expect(await contarPendientes(grupo.id)).toBe(0)
    expect(partidosEnLaNube(nube, grupo.id)).toEqual([expect.objectContaining({ id: partido.id, terminado_en: termino })])
    expect(eventosEnLaNube(nube, partido.id)).toHaveLength(12)
    const res = await nube.fetch(`/api/grupos/${grupo.id}`)
    const datos = (await res.json()) as RespuestaGrupo
    expect(datos.partidos).toEqual([{ ...partido, terminadoEn: termino }])
    expect(datos.partidoJugadores).toHaveLength(4)
  })

  it('partido sin goles: un 0–0 se termina igual y queda con sus jugadores', async () => {
    // Dado que el partido va 0–0
    const { grupo, partido } = await partidoEnJuego()
    pasan(minutos(60))
    // Cuando lo termino
    const terminado = await terminarPartido(partido.id)
    // Entonces queda terminado, con sus 4 jugadores (cuenta como partido jugado) y sin eventos
    expect(terminado.terminadoEn).toBe(EMPEZO + minutos(60))
    expect(await db.partidoJugadores.where('partidoId').equals(partido.id).count()).toBe(4)
    expect(await db.eventos.where('partidoId').equals(partido.id).count()).toBe(0)
    await sincronizar(grupo.id, { fetch: nube.fetch })
    expect(partidosEnLaNube(nube, grupo.id)[0].terminado_en).toBe(EMPEZO + minutos(60))
  })

  it('este celular deja de marcar: se borra golappzo:marcador:<id>', async () => {
    const { partido } = await partidoEnJuego()
    expect(esteCelularMarca(partido.id)).toBe(true)
    await terminarPartido(partido.id)
    expect(localStorage.getItem(claveMarcador(partido.id))).toBeNull()
    expect(esteCelularMarca(partido.id)).toBe(false)
  })

  it('un partido terminado no se edita: no acepta goles ni asistencias', async () => {
    const { ids, partido } = await partidoEnJuego()
    pasan(1000)
    const gol = await registrarGol(partido.id, ids['Juan'])
    await terminarPartido(partido.id)
    await expect(registrarGol(partido.id, ids['Pedro'])).rejects.toBeInstanceOf(EventoInvalidoError)
    await expect(registrarAsistencia(gol.id, ids['Tincho'])).rejects.toBeInstanceOf(EventoInvalidoError)
    expect(await db.eventos.where('partidoId').equals(partido.id).count()).toBe(1)
  })

  it('terminar dos veces no cambia la fecha de fin', async () => {
    const { partido } = await partidoEnJuego()
    pasan(minutos(60))
    await terminarPartido(partido.id)
    pasan(minutos(3))
    await terminarPartido(partido.id).catch(() => undefined)
    expect((await db.partidos.get(partido.id))?.terminadoEn).toBe(EMPEZO + minutos(60))
  })

  it('un partido que no está en el celular no se puede terminar (y no escribe nada)', async () => {
    const { grupo } = await partidoEnJuego()
    const antes = await contarPendientes(grupo.id)
    await expect(terminarPartido('no-existe-este-partido')).rejects.toThrow()
    expect(await contarPendientes(grupo.id)).toBe(antes)
  })

  it('app cerrada justo después de terminar: el cierre ya está en IndexedDB y en la cola', async () => {
    const { grupo, partido } = await partidoEnJuego()
    pasan(minutos(60))
    await terminarPartido(partido.id)
    // "Cerrar la app": se cierra la conexión con IndexedDB y se vuelve a abrir
    db.close()
    await db.open()
    expect((await db.partidos.get(partido.id))?.terminadoEn).toBe(EMPEZO + minutos(60))
    expect(await pendientesDelPartido(grupo.id, partido.id)).not.toHaveLength(0)
  })

  it('después de terminar se puede armar otro partido en el grupo', async () => {
    const { grupo, ids, partido } = await partidoEnJuego()
    await terminarPartido(partido.id)
    pasan(minutos(5))
    const otro = await empezarPartido({
      grupoId: grupo.id,
      formato: 5,
      cambioArqueroMin: 6,
      equipos: { [ids['Juan']]: 'A', [ids['Pedro']]: 'B' },
    })
    expect((await partidoEnCurso(grupo.id))?.id).toBe(otro.id)
  })

  it('otro celular ve el cierre: al bajar el grupo, el partido le queda terminado', async () => {
    // Dado que otro celular ya tenía el partido en curso
    const { grupo, partido } = await partidoEnJuego()
    await sincronizar(grupo.id, { fetch: nube.fetch })
    // Cuando el marcador lo termina y sincroniza
    pasan(minutos(60))
    await terminarPartido(partido.id)
    await sincronizar(grupo.id, { fetch: nube.fetch })
    // Entonces al bajar el grupo (simulamos el otro celular volviendo el local a "en curso")
    await db.partidos.update(partido.id, { terminadoEn: null })
    expect(await descargarGrupo(grupo.id, { fetch: nube.fetch })).toBe('ok')
    expect((await db.partidos.get(partido.id))?.terminadoEn).toBe(EMPEZO + minutos(60))
  })
})
