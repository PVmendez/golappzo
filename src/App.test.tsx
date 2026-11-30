import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import App from './App'

afterEach(() => cleanup())

describe('App', () => {
  it('muestra el nombre de la app', async () => {
    // Inicio sin grupos: la carga de "mis grupos" puede ser asincrónica
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'GolAPPzo' })).toBeInTheDocument()
  })
})
