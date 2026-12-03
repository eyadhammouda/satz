/**
 * Peter's recordings. Every sentence was recorded once (ElevenLabs) and packed into bundles: one MP3 file per
 * course chunk, stored as release assets and served through /api/audio. Each clip is a byte range of its bundle,
 * which is a complete MP3 file on its own. Clips are kept on the device after the first play.
 */

export interface Clip {
  bundle: string
  /** Byte range in the bundle, end exclusive. */
  start: number
  end: number
}

/** One row of an audio index file: [course position or story sentence number, start, end]. */
export type ClipRow = [key: number, start: number, end: number]

const CACHE = 'satz-audio-1'
const clips = new Map<string, Clip>()
const urls = new Map<string, Promise<string>>()
const norm = (text: string) => text.normalize('NFC').trim()

export function registerClips(entries: Iterable<readonly [text: string, clip: Clip]>) {
  for (const [text, clip] of entries) clips.set(norm(text), clip)
}

/** The recording of this exact text, if there is one. */
export const clipFor = (text: string): Clip | undefined => clips.get(norm(text))

async function fetchClip(clip: Clip): Promise<Blob> {
  const key = `/audio-cache/${clip.bundle}/${clip.start}-${clip.end}`
  const cache = typeof caches === 'undefined' ? null : await caches.open(CACHE).catch(() => null)
  const hit = await cache?.match(key)
  if (hit) return hit.blob()
  const response = await fetch(`/api/audio?b=${clip.bundle}`, { headers: { Range: `bytes=${clip.start}-${clip.end - 1}` } })
  if (!response.ok) throw new Error(`Audio failed: ${response.status}`)
  const blob = new Blob([await response.arrayBuffer()], { type: 'audio/mpeg' })
  if (blob.size !== clip.end - clip.start) throw new Error('Audio was cut short')
  await cache?.put(key, new Response(blob, { headers: { 'Content-Type': 'audio/mpeg' } })).catch(() => undefined)
  return blob
}

/** A playable URL for the clip, fetched once per session and from the device cache after the first time. */
export function clipUrl(clip: Clip): Promise<string> {
  const key = `${clip.bundle}:${clip.start}`
  let url = urls.get(key)
  if (!url) {
    url = fetchClip(clip).then((blob) => URL.createObjectURL(blob))
    url.catch(() => urls.delete(key))
    urls.set(key, url)
  }
  return url
}

/** Starts loading the recordings of these texts, so they play without a wait. */
export function prefetch(texts: Iterable<string>) {
  for (const text of texts) {
    const clip = clipFor(text)
    if (clip) void clipUrl(clip).catch(() => undefined)
  }
}
