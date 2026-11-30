import { describe, expect, it } from 'vitest'
import worker, { type Env } from './index'

const env = { DB: {} as D1Database, ASSETS: { fetch: async () => new Response('app') } as unknown as Fetcher } as Env

describe('worker', () => {
  it('responde /api/salud', async () => {
    const res = await worker.fetch(new Request('https://x/api/salud'), env)
    expect(await res.json()).toEqual({ ok: true })
  })
})
