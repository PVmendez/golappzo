// US-04 (#4): un doble toque sobre el mismo jugador registra un solo gol (bloqueante del
// review). Mientras se guarda el gol y hasta que aparece el panel de asistencia, los toques
// de jugador se ignoran; el mismo jugador no puede meter dos goles en 400 ms.
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Equipo, Evento, Id } from '../../shared/tipos'
import { crearNube } from '../../tests/unit/nube'
import { db } from '../datos/db'
import { agregarJugador, crearGrupo } from '../datos/grupos'
import { empezarPartido } from '../datos/partidos'
import { rutas } from '../rutas'

async function partidoEnJuego(equipos: Record<string, Equipo>) {
  const grupo = await crearGrupo('Fútbol de los martes')
  const ids: Record<string, Id> = {}
  for (const nombre of Object.keys(equipos)) ids[nombre] = (await agregarJugador(grupo.id, nombre)).id
  const partido = await empezarPartido({
    grupoId: grupo.id,
    formato: 5,
    cambioArqueroMin: 6,
    equipos: Object.fromEntries(Object.entries(equipos).map(([n, e]) => [ids[n], e])),
  })
  return { grupo, partido }
}

async function eventosLocales(partidoId: Id): Promise<Evento[]> {
  return db.eventos.where('[partidoId+creadoEn]').between([partidoId, -Infinity], [partidoId, Infinity]).toArray()
}

function botonJuan() {
  return within(screen.getByRole('region', { name: 'Equipo A' })).getByRole('button', { name: /^Juan( · \d+)?$/ })
}

function marcador() {
  return screen.getByRole('status', { name: 'Marcador' })
}

beforeEach(async () => {
  await db.open()
  await Promise.all(db.tables.map((t) => t.clear()))
  localStorage.clear()
  vi.stubGlobal('fetch', crearNube().fetch)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Doble toque (US-04)', () => {
  it.each([
    ['con compañeros (se abre el panel)', { Juan: 'A', Tincho: 'A', Pedro: 'B' } as Record<string, Equipo>],
    ['sin compañeros (no hay panel)', { Juan: 'A', Pedro: 'B' } as Record<string, Equipo>],
  ])('dos toques seguidos sobre Juan %s registran un solo gol', async (_caso, equipos) => {
    const { grupo, partido } = await partidoEnJuego(equipos)
    const router = createMemoryRouter(rutas, { initialEntries: [`/g/${grupo.id}/partido/${partido.id}`] })
    render(<RouterProvider router={router} />)
    const juan = await waitFor(() => botonJuan())

    // Cuando toco dos veces seguidas a Juan, sin esperar nada entre los toques
    fireEvent.click(juan)
    fireEvent.click(juan)

    // Entonces el marcador queda 1 – 0 y hay un solo gol guardado
    await waitFor(() => expect(marcador()).toHaveTextContent(/(^|\D)1\s*–\s*0(\D|$)/))
    // (se deja pasar un momento por si un segundo gol llegara tarde)
    await new Promise((r) => setTimeout(r, 200))
    expect(marcador()).toHaveTextContent(/(^|\D)1\s*–\s*0(\D|$)/)
    expect((await eventosLocales(partido.id)).filter((e) => e.tipo === 'gol')).toHaveLength(1)
  })
})
