import { gunzipSync } from 'node:zlib'
import { get, put } from '@vercel/blob'
import { hasValidSession, readSessionConfig } from './_lib/auth.js'

/** The learner's progress, gzipped JSON, in the private Blob store connected to the project. */
export const MAIN = 'progress/satz.json.gz'
export const daily = (now: Date) => `progress/daily/${now.toISOString().slice(0, 10)}.json.gz`
/** Largest upload accepted (compressed), and largest progress after unpacking. */
export const MAX_BYTES = 4_000_000
const MAX_UNPACKED = 60_000_000

/** The saved progress, or 204 when nothing is saved yet. Session required. */
export async function GET(request: Request): Promise<Response> {
  if (!(await hasValidSession(request, readSessionConfig()))) return text('Not found', 404)
  if (!process.env.BLOB_READ_WRITE_TOKEN) return empty(204)
  const saved = await get(MAIN, { access: 'private', useCache: false }).catch(() => null)
  if (saved?.statusCode !== 200) return empty(204)
  return new Response(saved.stream, { headers: { 'Content-Type': 'application/gzip', 'Cache-Control': 'no-store' } })
}

/**
 * Saves the progress over the last copy, and as today's backup. Refuses (409) a copy older than the saved one, so a
 * device that has fallen behind never overwrites newer progress. Session required.
 */
export async function PUT(request: Request): Promise<Response> {
  if (!(await hasValidSession(request, readSessionConfig()))) return text('Not found', 404)
  if (!process.env.BLOB_READ_WRITE_TOKEN) return text('Sync is not set up', 503)
  const body = Buffer.from(await request.arrayBuffer())
  if (body.length < 2 || body.length > MAX_BYTES) return text('Bad request', 400)
  const savedAt = readSavedAt(body)
  if (savedAt === null) return text('Bad request', 400)

  const current = await get(MAIN, { access: 'private', useCache: false }).catch(() => null)
  if (current?.statusCode === 200) {
    const stored = readSavedAt(Buffer.from(await new Response(current.stream).arrayBuffer()))
    if (stored !== null && stored > savedAt) return text('A newer copy is saved', 409)
  }
  const options = { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'application/gzip' } as const
  try {
    await put(MAIN, body, options)
    await put(daily(new Date()), body, options)
  } catch (error) {
    console.error('Saving progress failed', error instanceof Error ? error.message : error)
    return text('Saving failed', 502)
  }
  return empty(204)
}

/** The `savedAt` of gzipped Satz progress, or null if it is not that. */
function readSavedAt(gz: Buffer): number | null {
  try {
    const data = JSON.parse(gunzipSync(gz, { maxOutputLength: MAX_UNPACKED }).toString('utf8')) as Record<string, unknown>
    if (data.version !== 2 || typeof data.cards !== 'object' || data.cards === null) return null
    return typeof data.savedAt === 'number' && Number.isFinite(data.savedAt) ? data.savedAt : 0
  } catch {
    return null
  }
}

const empty = (status: number) => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } })

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } })
}
