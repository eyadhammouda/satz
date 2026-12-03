import { hasValidSession, readSessionConfig } from './_lib/auth.js'

/** Where the audio bundles live: release assets of the public repo, one MP3 file per course chunk. */
export const AUDIO_BASE = 'https://github.com/eyadhammouda/satz/releases/download/audio-1'
const BUNDLE = /^[a-z]+-\d{1,3}$/
const RANGE = /^bytes=(\d+)-(\d+)$/
/** A clip is a few seconds of speech; this keeps the endpoint from serving whole bundles. */
export const MAX_RANGE = 2_000_000

/** Serves one recording: a byte range of an audio bundle. Session required. */
export async function GET(request: Request): Promise<Response> {
  if (!(await hasValidSession(request, readSessionConfig()))) return text('Not found', 404)
  const bundle = new URL(request.url).searchParams.get('b') ?? ''
  const range = request.headers.get('range') ?? ''
  const match = RANGE.exec(range)
  if (!BUNDLE.test(bundle) || !match) return text('Bad request', 400)
  const [start, end] = [Number(match[1]), Number(match[2])]
  if (end < start || end - start + 1 > MAX_RANGE) return text('Bad request', 400)

  const upstream = await fetch(`${AUDIO_BASE}/${bundle}.mp3`, { headers: { Range: range } }).catch(() => null)
  // Only a partial answer is right: a 200 would be the whole bundle.
  if (upstream?.status !== 206) {
    console.error('Audio request failed', bundle, upstream?.status)
    return text('Audio not available', 502)
  }
  return new Response(upstream.body, {
    status: 206,
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Range': upstream.headers.get('content-range') ?? `bytes ${start}-${end}/*`,
      'Content-Length': String(end - start + 1),
      'Cache-Control': 'private, max-age=31536000, immutable',
    },
  })
}

function text(body: string, status: number): Response {
  return new Response(body, { status, headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' } })
}
