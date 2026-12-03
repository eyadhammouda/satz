import type { Progress } from './lesson'
import { parseProgress } from './progress'

/**
 * Keeps a copy of the progress on the server (api/progress.ts), so it survives a cleared browser and follows the
 * learner between devices. The copy is the progress JSON, gzipped. The newer copy wins, by `savedAt`.
 */

async function gzip(text: string): Promise<Uint8Array> {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

async function gunzip(body: Response): Promise<string> {
  const blob = await body.blob()
  return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text()
}

/** The progress saved on the server, or null when there is none or it cannot be reached. */
export async function pullProgress(): Promise<Progress | null> {
  try {
    const response = await fetch('/api/progress', { cache: 'no-store' })
    if (response.status !== 200) return null
    return parseProgress(JSON.parse(await gunzip(response)))
  } catch {
    return null
  }
}

/** Saves the progress on the server. "conflict" means the server has a newer copy. */
export async function pushProgress(progress: Progress): Promise<'saved' | 'conflict' | 'failed'> {
  try {
    const response = await fetch('/api/progress', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/gzip' },
      body: new Blob([(await gzip(JSON.stringify(progress))) as BlobPart]),
    })
    return response.ok ? 'saved' : response.status === 409 ? 'conflict' : 'failed'
  } catch {
    return 'failed'
  }
}

/** The copy to keep: the remote one only when it changed later than this one. */
export const newer = (local: Progress, remote: Progress | null): Progress =>
  remote && remote.savedAt > local.savedAt ? remote : local
