import { describe, expect, it } from 'vitest'
import worker, { type Env } from './index'

const env = { DB: {} as D1Database, ASSETS: { fetch: async () => new Response('app') } as unknown as Fetcher } as Env

describe('worker', () => {
  it('responde /api/salud', async () => {
    const res = await worker.fetch(new Request('https://x/api/salud'), env)
    expect(await res.json()).toEqual({ ok: true })
  })

  it('un /assets/ que no existe da 404 en vez del index.html del fallback de SPA', async () => {
    const html = { DB: {} as D1Database, ASSETS: { fetch: async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }) } as unknown as Fetcher } as Env
    const res = await worker.fetch(new Request('https://x/assets/index-viejo.js'), html)
    expect(res.status).toBe(404)
  })

  it('un /assets/ que existe pasa tal cual', async () => {
    const js = { DB: {} as D1Database, ASSETS: { fetch: async () => new Response('export {}', { headers: { 'content-type': 'text/javascript' } }) } as unknown as Fetcher } as Env
    const res = await worker.fetch(new Request('https://x/assets/index-nuevo.js'), js)
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('export {}')
  })
})
