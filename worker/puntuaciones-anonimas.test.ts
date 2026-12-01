// US-12 (#19) Las estrellas siguen siendo anónimas: POST /sync guarda las puntuaciones en
// `puntuaciones_anonimas` (migrations/0004_puntuaciones_anonimas.sql) sin quién puntuó.
//
// Interfaz que asumen estos tests (docs/arquitectura.md, US-12):
// - Puntuacion suma `id: Id` (aleatorio, uno por (partido, de, a), lo genera el celular).
// - El Worker valida igual que en US-11 (incluido `deJugadorId`: jugó, ≠ a) y guarda
//   (id, partido_id, a_jugador_id, estrellas, actualizado_en). Upsert por id, gana el
//   actualizado_en mayor. Si el id ya existe con otro partido o a_jugador → se descarta.
// - Puntuaciones sin `id` (clientes viejos) se descartan en silencio (200, el resto se escribe).
// - La tabla `puntuaciones` vieja desaparece; la migración copia las filas con un id aleatorio.
// - Los agregados `estrellas` del GET salen de la tabla nueva.
import { beforeEach, describe, expect, it } from 'vitest'
import type { Puntuacion } from '../shared/tipos'
import { datosGrupo, HORA, sembrarGrupo, type GrupoSembrado } from '../tests/unit/escenarios'
import { crearD1EnMemoria, migracionesDesde } from '../tests/unit/d1-memoria'
import { crearNube, puntuacionesEnLaNube, subirLote, type Nube } from '../tests/unit/nube'

let nube: Nube
let g: GrupoSembrado

const p1 = () => g.partidos[0]
const p2 = () => g.partidos[1]

const pu = (de: string, a: string, estrellas: number, extra: Partial<Puntuacion> = {}): Puntuacion => ({
  id: crypto.randomUUID(),
  partidoId: p1().id,
  deJugadorId: g.id(de),
  aJugadorId: g.id(a),
  estrellas,
  actualizadoEn: p1().terminadoEn! + HORA,
  ...extra,
})

const lote = (puntuaciones: unknown[]) => ({ jugadores: [], partidos: [], partidoJugadores: [], eventos: [], puntuaciones })

async function estrellasDelGet(): Promise<Record<string, { cantidad: number; suma: number }>> {
  const res = await nube.fetch(`https://x/api/grupos/${g.grupo.id}`)
  expect(res.status).toBe(200)
  const datos = (await res.json()) as { estrellas: { jugadorId: string; cantidad: number; suma: number }[] }
  return Object.fromEntries(datos.estrellas.map((e) => [e.jugadorId, { cantidad: e.cantidad, suma: e.suma }]))
}

const columnas = (d: { sqlite: Nube['d1']['sqlite'] }, tabla: string) =>
  d.sqlite
    .prepare(`SELECT name FROM pragma_table_info('${tabla}') ORDER BY name`)
    .all()
    .map((f) => (f as { name: string }).name)

beforeEach(async () => {
  nube = crearNube()
  g = datosGrupo('AnonimasAnonimasAnon12', 'Los del jueves')
  // Grupo sin puntuaciones: cada test manda las suyas
  await sembrarGrupo(nube, g, { conPuntuaciones: false })
})

describe('esquema: la base no tiene quién puntuó (US-12, caso borde 19)', () => {
  it('puntuaciones_anonimas tiene id, partido, a quién, estrellas y fecha, y no tiene de_jugador_id', () => {
    expect(columnas(nube.d1, 'puntuaciones_anonimas')).toEqual(['a_jugador_id', 'actualizado_en', 'estrellas', 'id', 'partido_id'])
    // La tabla vieja (con de_jugador_id) ya no existe
    expect(columnas(nube.d1, 'puntuaciones')).toEqual([])
  })

  it('la migración 0004 copia las puntuaciones viejas con un id aleatorio y sin de (caso borde 20)', () => {
    // Dado un D1 con las migraciones hasta 0003 y puntuaciones viejas
    const d1 = crearD1EnMemoria({ antesDe: '0004' })
    const s = d1.sqlite
    s.prepare('INSERT INTO grupos (id, nombre, creado_en) VALUES (?, ?, ?)').run('ViejoViejoViejoViejo12', 'Viejo', 1)
    for (const j of ['j1', 'j2', 'j3']) {
      s.prepare('INSERT INTO jugadores (id, grupo_id, nombre, invitado, creado_en) VALUES (?, ?, ?, 0, 1)').run(j, 'ViejoViejoViejoViejo12', j)
    }
    s.prepare(
      'INSERT INTO partidos (id, grupo_id, formato, duracion_min, cambio_arquero_min, empezado_en, terminado_en) VALUES (?, ?, 5, 60, 6, 1, 2)',
    ).run('p1', 'ViejoViejoViejoViejo12')
    const insertar = s.prepare(
      'INSERT INTO puntuaciones (partido_id, de_jugador_id, a_jugador_id, estrellas, actualizado_en) VALUES (?, ?, ?, ?, ?)',
    )
    insertar.run('p1', 'j1', 'j2', 4, 10)
    insertar.run('p1', 'j3', 'j2', 5, 11)
    insertar.run('p1', 'j2', 'j1', 3, 12)

    // Cuando se aplica la migración nueva
    for (const sql of migracionesDesde('0004')) s.exec(sql)

    // Entonces las tres siguen sumando, con ids distintos y sin quién puntuó
    const filas = s
      .prepare('SELECT id, partido_id, a_jugador_id, estrellas, actualizado_en FROM puntuaciones_anonimas ORDER BY actualizado_en')
      .all()
      .map((f) => ({ ...(f as Record<string, unknown>) }))
    expect(filas.map(({ id: _, ...resto }) => resto)).toEqual([
      { partido_id: 'p1', a_jugador_id: 'j2', estrellas: 4, actualizado_en: 10 },
      { partido_id: 'p1', a_jugador_id: 'j2', estrellas: 5, actualizado_en: 11 },
      { partido_id: 'p1', a_jugador_id: 'j1', estrellas: 3, actualizado_en: 12 },
    ])
    const ids = filas.map((f) => f.id as string)
    expect(new Set(ids).size).toBe(3)
    for (const id of ids) expect(id).toMatch(/^[0-9A-Za-z_-]{16,64}$/)
    expect(columnas(d1, 'puntuaciones')).toEqual([])
  })
})

describe('POST /sync con puntuaciones anónimas (US-12)', () => {
  it('las estrellas siguen siendo anónimas: la nube guarda las estrellas sin guardar quién las dio', async () => {
    // Dado que entré con Google y vinculé mi jugador (Juan)
    // Cuando puntúo a mi compañero (y en el mismo lote Nico puntúa al suyo)
    const aTincho = pu('Juan', 'Tincho', 4)
    const aPedro = pu('Nico', 'Pedro', 2)
    const res = await subirLote(nube, g.grupo.id, lote([aTincho, aPedro]))
    // Entonces la nube guarda las estrellas sin guardar quién las dio
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id)).toEqual(
      [
        { id: aTincho.id, a_jugador_id: g.id('Tincho'), estrellas: 4, actualizado_en: aTincho.actualizadoEn },
        { id: aPedro.id, a_jugador_id: g.id('Pedro'), estrellas: 2, actualizado_en: aPedro.actualizadoEn },
      ].sort((x, y) => x.a_jugador_id.localeCompare(y.a_jugador_id)),
    )
    const todo = JSON.stringify(nube.d1.sqlite.prepare('SELECT * FROM puntuaciones_anonimas').all())
    expect(todo).not.toContain(g.id('Juan'))
    expect(todo).not.toContain(g.id('Nico'))
  })

  it('cambiar una estrella deja una sola puntuación (mismo id) y gana la más reciente', async () => {
    const primera = pu('Juan', 'Tincho', 4)
    await subirLote(nube, g.grupo.id, lote([primera]))
    await subirLote(nube, g.grupo.id, lote([{ ...primera, estrellas: 2, actualizadoEn: primera.actualizadoEn + HORA }]))
    // Una más vieja que llega tarde no pisa
    await subirLote(nube, g.grupo.id, lote([{ ...primera, estrellas: 5, actualizadoEn: primera.actualizadoEn + 1 }]))
    expect(puntuacionesEnLaNube(nube, p1().id)).toEqual([
      { id: primera.id, a_jugador_id: g.id('Tincho'), estrellas: 2, actualizado_en: primera.actualizadoEn + HORA },
    ])
  })

  it('mandar el mismo lote dos veces no duplica', async () => {
    const tres = lote([pu('Juan', 'Tincho', 4), pu('Tincho', 'Juan', 2), pu('Nico', 'Pedro', 5)])
    expect((await subirLote(nube, g.grupo.id, tres)).status).toBe(200)
    expect((await subirLote(nube, g.grupo.id, tres)).status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id)).toHaveLength(3)
  })

  it('una puntuación a uno mismo o de alguien que no jugó se descarta (caso borde 19)', async () => {
    // Fede es del grupo pero no jugó
    const fede = { id: crypto.randomUUID(), grupoId: g.grupo.id, nombre: 'Fede', invitado: false, creadoEn: g.grupo.creadoEn + 100 }
    await subirLote(nube, g.grupo.id, { jugadores: [fede], partidos: [], partidoJugadores: [], eventos: [] })
    const valida = pu('Juan', 'Tincho', 4)
    const res = await subirLote(
      nube,
      g.grupo.id,
      lote([
        pu('Juan', 'Juan', 5),
        { ...pu('Juan', 'Tincho', 3), deJugadorId: fede.id },
        { ...pu('Juan', 'Tincho', 3), aJugadorId: fede.id },
        valida,
      ]),
    )
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id).map((f) => f.id)).toEqual([valida.id])
  })

  it('un id que ya existe con otro partido o con otro jugador se descarta', async () => {
    const original = pu('Juan', 'Tincho', 4)
    await subirLote(nube, g.grupo.id, lote([original]))
    // Mismo id, otro "a"
    await subirLote(nube, g.grupo.id, lote([{ ...original, aJugadorId: g.id('Nico'), estrellas: 1, actualizadoEn: original.actualizadoEn + HORA }]))
    // Mismo id, otro partido (P2, también terminado)
    await subirLote(
      nube,
      g.grupo.id,
      lote([{ ...original, partidoId: p2().id, estrellas: 1, actualizadoEn: p2().terminadoEn! + HORA }]),
    )
    expect(puntuacionesEnLaNube(nube, p1().id)).toEqual([
      { id: original.id, a_jugador_id: g.id('Tincho'), estrellas: 4, actualizado_en: original.actualizadoEn },
    ])
    expect(puntuacionesEnLaNube(nube, p2().id)).toEqual([])
  })

  it('puntuaciones sin id (clientes viejos) se descartan en silencio y el resto del lote se escribe', async () => {
    const { id: _, ...sinId } = pu('Juan', 'Tincho', 4)
    const conId = pu('Nico', 'Pedro', 3)
    const fede = { id: crypto.randomUUID(), grupoId: g.grupo.id, nombre: 'Fede', invitado: false, creadoEn: g.grupo.creadoEn + 100 }
    const res = await subirLote(nube, g.grupo.id, { ...lote([sinId, conId]), jugadores: [fede] })
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id).map((f) => f.id)).toEqual([conId.id])
    const nombres = nube.d1.sqlite.prepare('SELECT nombre FROM jugadores WHERE grupo_id = ?').all(g.grupo.id).map((f) => (f as { nombre: string }).nombre)
    expect(nombres).toContain('Fede')
  })

  it('tope: un jugador no recibe más de (jugadores de su equipo − 1) puntuaciones nuevas; cambiar una existente siempre pasa', async () => {
    // En P1 el Equipo A es Juan y Tincho: Juan puede recibir como mucho 1 puntuación
    const primeras = [pu('Tincho', 'Juan', 4)]
    expect((await subirLote(nube, g.grupo.id, lote(primeras))).status).toBe(200)
    // Un celular reinstalado (o alguien con el link) manda ids nuevos para el mismo "a"
    const extras = [pu('Tincho', 'Juan', 1), pu('Tincho', 'Juan', 1)]
    expect((await subirLote(nube, g.grupo.id, lote(extras))).status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id).filter((f) => f.a_jugador_id === g.id('Juan'))).toHaveLength(1)
    expect(puntuacionesEnLaNube(nube, p1().id).map((f) => f.id)).not.toEqual(expect.arrayContaining([extras[0].id]))
    // Cambiar una que ya existe sigue andando
    const cambio = { ...primeras[0], estrellas: 2, actualizadoEn: primeras[0].actualizadoEn + HORA }
    expect((await subirLote(nube, g.grupo.id, lote([cambio]))).status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id).find((f) => f.id === cambio.id)?.estrellas).toBe(2)
    // Y el tope cuenta también dentro de un mismo lote (a Pedro: 3 nuevas de Nico, entra 1)
    const aPedro = [1, 2, 3].map((n) => pu('Nico', 'Pedro', n))
    expect((await subirLote(nube, g.grupo.id, lote(aPedro))).status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id).filter((f) => f.a_jugador_id === g.id('Pedro'))).toHaveLength(1)
  })

  it('solo a tu equipo: al rival se descarta aunque el resto del lote valga', async () => {
    // Juan y Tincho (A) contra Pedro y Nico (B)
    const valida = pu('Juan', 'Tincho', 4)
    const res = await subirLote(nube, g.grupo.id, lote([pu('Juan', 'Pedro', 1), pu('Nico', 'Juan', 1), valida]))
    expect(res.status).toBe(200)
    expect(puntuacionesEnLaNube(nube, p1().id).map((f) => f.id)).toEqual([valida.id])
  })

  it('un id con caracteres raros es un lote inválido (400)', async () => {
    const res = await subirLote(nube, g.grupo.id, lote([{ ...pu('Juan', 'Tincho', 4), id: 'no vale; DROP' }]))
    expect(res.status).toBe(400)
  })

  it('los agregados del GET salen de la tabla nueva y siguen sin decir quién puntuó', async () => {
    await subirLote(nube, g.grupo.id, lote([pu('Tincho', 'Juan', 4), pu('Nico', 'Pedro', 5), pu('Juan', 'Tincho', 3)]))
    expect(await estrellasDelGet()).toEqual({
      [g.id('Juan')]: { cantidad: 1, suma: 4 },
      [g.id('Pedro')]: { cantidad: 1, suma: 5 },
      [g.id('Tincho')]: { cantidad: 1, suma: 3 },
    })
    const texto = await (await nube.fetch(`https://x/api/grupos/${g.grupo.id}`)).text()
    expect(texto).not.toMatch(/deJugadorId|de_jugador_id|puntuaciones/)
  })
})
