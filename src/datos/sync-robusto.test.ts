// US-01 (#1), arreglos de revisión: historial grande, cola envenenada y sync de todos los grupos.
import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Jugador } from '../../shared/tipos'
import { crearNube, grupoEnLaNube, jugadoresEnLaNube, type Nube } from '../../tests/unit/nube'
import { db, encolar } from './db'
import { agregarJugador, crearGrupo } from './grupos'
import { useEstadoConexion } from './hooks'
import { iniciarSincronizacionGlobal } from './sincronizacion'
import { contarPendientes, contarRechazados, descargarGrupo, sincronizar } from './sync'

let nube: Nube

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  nube = crearNube()
})

describe('descargarGrupo con historial grande', () => {
  it('baja un grupo con más de 2000 eventos (más de un año de partidos)', async () => {
    // Dado un grupo en la nube con 2500 eventos
    const id = 'HistorialHistorial1234'
    const sql = nube.d1.sqlite
    sql.prepare('INSERT INTO grupos (id, nombre, creado_en) VALUES (?, ?, ?)').run(id, 'Martes', 1)
    sql.prepare('INSERT INTO jugadores (id, grupo_id, nombre, invitado, creado_en) VALUES (?, ?, ?, 0, 1)').run('j1', id, 'Juan')
    sql
      .prepare('INSERT INTO partidos (id, grupo_id, formato, duracion_min, cambio_arquero_min, empezado_en, terminado_en) VALUES (?, ?, 5, 60, 6, 1, 2)')
      .run('p1', id)
    const evento = sql.prepare(
      "INSERT INTO eventos (id, partido_id, tipo, jugador_id, evento_ref, minuto_ms, creado_en) VALUES (?, 'p1', 'gol', 'j1', NULL, 0, ?)",
    )
    for (let i = 0; i < 2500; i++) evento.run(`e${i}`, i)

    // Cuando abro el link
    // Entonces se descarga entero
    expect(await descargarGrupo(id, { fetch: nube.fetch })).toBe('ok')
    expect(await db.eventos.count()).toBe(2500)
  })
})

describe('cola envenenada', () => {
  it('un pendiente que la nube rechaza se aparta y el resto se sube', async () => {
    // Dado un grupo con jugadores válidos y, en el medio, uno que la nube rechaza (nombre muy largo)
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    const malo: Jugador = { id: crypto.randomUUID(), grupoId: grupo.id, nombre: 'x'.repeat(30), invitado: false, creadoEn: 1 }
    await db.transaction('rw', db.jugadores, db.pendientes, async () => {
      await db.jugadores.add(malo)
      await encolar(grupo.id, 'jugador', malo.id)
    })
    await agregarJugador(grupo.id, 'Pedro')

    // Cuando sincronizo
    const resultado = await sincronizar(grupo.id, { fetch: nube.fetch })

    // Entonces sube lo válido, aparta al rechazado con su motivo y la cola queda vacía
    expect(resultado).toEqual({ ok: true, enviados: 3, rechazados: 1 })
    expect(grupoEnLaNube(nube, grupo.id)).toBeDefined()
    expect(jugadoresEnLaNube(nube, grupo.id).map((j) => j.nombre)).toEqual(['Juan', 'Pedro'])
    expect(await contarPendientes(grupo.id)).toBe(0)
    expect(await contarRechazados(grupo.id)).toBe(1)
    const [rechazado] = await db.rechazados.toArray()
    expect(rechazado).toMatchObject({ entidad: 'jugador', clave: malo.id, status: 400 })
    expect(rechazado.motivo).toMatch(/nombre/)
    // Y el dato no se borra del celular
    expect(await db.jugadores.get(malo.id)).toEqual(malo)

    // Y el indicador no queda en "Subiendo…"
    const { result } = renderHook(() => useEstadoConexion(grupo.id))
    await waitFor(() => expect(result.current.pendientes).toBe(0))
    expect(result.current.texto).toBeNull()
  })

  it('un 5xx no aparta nada: es un problema de la nube, se reintenta después', async () => {
    const grupo = await crearGrupo('Martes')
    await agregarJugador(grupo.id, 'Juan')
    const fetch503 = (async () => new Response('caído', { status: 503 })) as typeof fetch
    expect(await sincronizar(grupo.id, { fetch: fetch503 })).toEqual({ ok: false, motivo: 'error', status: 503 })
    expect(await contarPendientes(grupo.id)).toBe(2)
    expect(await contarRechazados(grupo.id)).toBe(0)
  })
})

describe('iniciarSincronizacionGlobal', () => {
  it('al iniciar la app sube los pendientes de todos los grupos, no solo el abierto', async () => {
    // Dado dos grupos con cosas sin subir
    const martes = await crearGrupo('Martes')
    const jueves = await crearGrupo('Jueves')
    await agregarJugador(martes.id, 'Juan')
    await agregarJugador(jueves.id, 'Pedro')

    // Cuando arranca la app
    const parar = iniciarSincronizacionGlobal({ fetch: nube.fetch })
    try {
      // Entonces se suben los dos
      await waitFor(async () => {
        expect(jugadoresEnLaNube(nube, martes.id)).toHaveLength(1)
        expect(jugadoresEnLaNube(nube, jueves.id)).toHaveLength(1)
        expect(await db.pendientes.count()).toBe(0)
      })

      // Y lo que se escribe después también
      await agregarJugador(jueves.id, 'Tincho')
      await waitFor(() => expect(jugadoresEnLaNube(nube, jueves.id)).toHaveLength(2))
    } finally {
      parar()
    }
  })
})
