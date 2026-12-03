import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createSession, readSessionConfig, SESSION_COOKIE } from './auth.js'

// An in-memory Blob store.
const store = new Map<string, Buffer>()
vi.mock('@vercel/blob', () => ({
  get: async (pathname: string) => {
    const data = store.get(pathname)
    return data ? { statusCode: 200, stream: new Blob([new Uint8Array(data)]).stream(), headers: new Headers(), blob: {} } : null
  },
  put: async (pathname: string, body: Buffer) => {
    store.set(pathname, Buffer.from(body))
    return { pathname }
  },
}))
const { GET, PUT, MAIN, daily } = await import('../progress.js')

const env = { ALLOWED_EMAIL: 'me@example.com', SESSION_SECRET: 'x'.repeat(48), BLOB_READ_WRITE_TOKEN: 'test-token' }
const saved = { ...process.env }
beforeEach(() => {
  Object.assign(process.env, env)
  store.clear()
})
afterEach(() => {
  process.env = { ...saved }
})

const progress = (savedAt: number) => gzipSync(JSON.stringify({ version: 2, course: 3, next: 0, cards: {}, savedAt }))

async function request(method: 'GET' | 'PUT', body?: Buffer, signedIn = true) {
  const headers: Record<string, string> = {}
  if (signedIn) headers.cookie = `${SESSION_COOKIE}=${await createSession('me@example.com', readSessionConfig()!.secret)}`
  const init: RequestInit = { method, headers, body: body ? new Uint8Array(body) : undefined }
  return (method === 'GET' ? GET : PUT)(new Request('https://satz.test/api/progress', init))
}

describe('/api/progress', () => {
  it('answers 204 before anything is saved, then returns the saved copy', async () => {
    expect((await request('GET')).status).toBe(204)
    expect((await request('PUT', progress(100))).status).toBe(204)
    const response = await request('GET')
    expect(response.status).toBe(200)
    expect(Buffer.from(await response.arrayBuffer())).toEqual(progress(100))
  })

  it('keeps a backup for the day as well', async () => {
    await request('PUT', progress(100))
    expect(store.get(daily(new Date()))).toEqual(store.get(MAIN))
  })

  it('never lets an older copy overwrite a newer one', async () => {
    await request('PUT', progress(200))
    expect((await request('PUT', progress(100))).status).toBe(409)
    expect(store.get(MAIN)).toEqual(progress(200))
    expect((await request('PUT', progress(300))).status).toBe(204)
  })

  it('refuses anything that is not gzipped Satz progress', async () => {
    expect((await request('PUT', Buffer.from('hello'))).status).toBe(400)
    expect((await request('PUT', gzipSync('{"not":"progress"}'))).status).toBe(400)
    expect(store.size).toBe(0)
  })

  it('refuses requests without a session', async () => {
    expect((await request('GET', undefined, false)).status).toBe(404)
    expect((await request('PUT', progress(1), false)).status).toBe(404)
    expect(store.size).toBe(0)
  })
})
