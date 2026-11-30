// Verifica la infraestructura de tests (D1 en memoria), no código de producción.
import { describe, expect, it } from 'vitest'
import { crearD1EnMemoria } from './d1-memoria'

describe('D1 en memoria (helper de tests)', () => {
  it('aplica las migraciones y permite insertar y leer', async () => {
    const d1 = crearD1EnMemoria()
    await d1.prepare('INSERT INTO grupos (id, nombre, creado_en) VALUES (?, ?, ?)').bind('g1', 'Martes', 1).run()
    expect(await d1.prepare('SELECT nombre FROM grupos WHERE id = ?').bind('g1').first('nombre')).toBe('Martes')
    const { results } = await d1.prepare('SELECT * FROM grupos').all()
    expect(results).toEqual([expect.objectContaining({ id: 'g1', nombre: 'Martes', creado_en: 1 })]) // US-12 suma columnas a grupos
  })

  it('batch es atómico: si una sentencia falla no queda nada', async () => {
    const d1 = crearD1EnMemoria()
    const insertar = d1.prepare('INSERT INTO grupos (id, nombre, creado_en) VALUES (?, ?, ?)')
    await expect(d1.batch([insertar.bind('g1', 'A', 1), insertar.bind('g1', 'B', 2)])).rejects.toThrow()
    expect(await d1.prepare('SELECT COUNT(*) AS n FROM grupos').first('n')).toBe(0)
  })

  it('convierte booleanos a 0/1 y respeta claves foráneas', async () => {
    const d1 = crearD1EnMemoria()
    const jugador = d1.prepare(
      'INSERT INTO jugadores (id, grupo_id, nombre, invitado, creado_en) VALUES (?, ?, ?, ?, ?)',
    )
    await expect(jugador.bind('j1', 'no-existe', 'Juan', true, 1).run()).rejects.toThrow()
    await d1.prepare('INSERT INTO grupos (id, nombre, creado_en) VALUES (?, ?, ?)').bind('g1', 'A', 1).run()
    await jugador.bind('j1', 'g1', 'Juan', true, 1).run()
    expect(await d1.prepare('SELECT invitado FROM jugadores').first('invitado')).toBe(1)
  })
})
