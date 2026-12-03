import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AUDIO_BASE, GET, MAX_RANGE } from '../audio.js'
import { createSession, readSessionConfig, SESSION_COOKIE } from './auth.js'

const env = { ALLOWED_EMAIL: 'me@example.com', SESSION_SECRET: 'x'.repeat(48) }
const saved = { ...process.env }

beforeEach(() => Object.assign(process.env, env))
afterEach(() => {
  process.env = { ...saved }
  vi.unstubAllGlobals()
})

async function request(bundle: string | null, range: string | null, signedIn = true) {
  const url = new URL('https://satz.test/api/audio')
  if (bundle !== null) url.searchParams.set('b', bundle)
  const headers: Record<string, string> = {}
  if (range !== null) headers.range = range
  if (signedIn) headers.cookie = `${SESSION_COOKIE}=${await createSession('me@example.com', readSessionConfig()!.secret)}`
  return GET(new Request(url, { headers }))
}

function fakeRelease(status = 206) {
  const calls: { url: string; init: RequestInit }[] = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return new Response(new Uint8Array([1, 2, 3, 4]), { status, headers: { 'Content-Range': 'bytes 10-13/999' } })
  })
  return calls
}

describe('/api/audio', () => {
  it('passes a byte range of a bundle through for a signed-in request', async () => {
    const calls = fakeRelease()
    const response = await request('course-003', 'bytes=10-13')
    expect(response.status).toBe(206)
    expect(response.headers.get('content-type')).toBe('audio/mpeg')
    expect(response.headers.get('content-range')).toBe('bytes 10-13/999')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]))
    expect(calls[0].url).toBe(`${AUDIO_BASE}/course-003.mp3`)
    expect((calls[0].init.headers as Record<string, string>).Range).toBe('bytes=10-13')
  })

  it('refuses a request without a session', async () => {
    const calls = fakeRelease()
    expect((await request('course-003', 'bytes=0-9', false)).status).toBe(404)
    expect(calls).toHaveLength(0)
  })

  it('refuses odd bundle names and missing or oversized ranges', async () => {
    const calls = fakeRelease()
    expect((await request('../secret', 'bytes=0-9')).status).toBe(400)
    expect((await request('course-003', null)).status).toBe(400)
    expect((await request('course-003', 'bytes=9-0')).status).toBe(400)
    expect((await request('course-003', `bytes=0-${MAX_RANGE}`)).status).toBe(400)
    expect(calls).toHaveLength(0)
  })

  it('does not pass on a whole bundle when the range is ignored upstream', async () => {
    fakeRelease(200)
    expect((await request('course-003', 'bytes=0-9')).status).toBe(502)
  })
})
