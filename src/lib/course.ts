import { registerClips, type ClipRow } from './audio'
import { PHRASE_BASE, type ExtraSentence } from './lesson'
import type { LegacyRow } from './progress'

/** One sentence of the course: the German, its English translation and other German answers that also count. */
export interface CourseSentence {
  /** Position in the course, from easiest to hardest. */
  index: number
  /** Tatoeba sentence id, for attribution: https://tatoeba.org/en/sentences/show/<id> */
  tatoebaId: number
  german: string
  english: string
  author: string
  /** The word this sentence introduces, lower case. Empty for sentences from an earlier course. */
  newWord: string
  alternatives: string[]
  /** For everyday phrases: when and how to use it. */
  note?: string
}

export interface CourseIndex {
  version: number
  total: number
  chunk: number
}

type RawSentence = [id: number, german: string, english: string, author: string, newWord: string, alternatives?: string[]]

const BASE = '/sentences/'
let indexPromise: Promise<CourseIndex> | undefined
const chunks = new Map<number, Promise<CourseSentence[]>>()
const loaded = new Map<number, CourseSentence[]>()

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Could not load ${url}`)
  return (await response.json()) as T
}

export function loadIndex(): Promise<CourseIndex> {
  indexPromise ??= getJson<CourseIndex>(`${BASE}index.json`).catch((error: unknown) => {
    indexPromise = undefined
    throw error
  })
  return indexPromise
}

function loadChunk(chunk: number, size: number): Promise<CourseSentence[]> {
  let promise = chunks.get(chunk)
  if (!promise) {
    promise = getJson<RawSentence[]>(`${BASE}${String(chunk).padStart(3, '0')}.json`).then(
      (rows) => {
        const sentences = rows.map(([tatoebaId, german, english, author, newWord, alternatives], i) => ({
          index: chunk * size + i,
          tatoebaId,
          german,
          english,
          author,
          newWord,
          alternatives: alternatives ?? [],
        }))
        loaded.set(chunk, sentences)
        void loadClips(chunk, sentences)
        return sentences
      },
      (error: unknown) => {
        chunks.delete(chunk)
        throw error
      },
    )
    chunks.set(chunk, promise)
  }
  return promise
}

/** Loads every chunk holding these course positions (and the phrases if asked), so getSentence can answer at once. */
export async function ensureLoaded(indices: Iterable<number>): Promise<void> {
  const { chunk, total } = await loadIndex()
  const needed = new Set<number>()
  let phrases = false
  for (const i of indices) {
    if (i >= PHRASE_BASE) phrases = true
    else if (i >= 0 && i < total) needed.add(Math.floor(i / chunk))
  }
  await Promise.all([...[...needed].map((n) => loadChunk(n, chunk)), phrases ? loadPhrases() : null])
}

type RawPhrase = [german: string, english: string, note?: string]
let phrasesPromise: Promise<number> | undefined
let phraseList: CourseSentence[] = []

/** Loads the everyday phrases (public/sentences/phrases.json) and their recordings. Resolves to how many there are, 0 if none. */
export function loadPhrases(): Promise<number> {
  phrasesPromise ??= getJson<RawPhrase[]>(`${BASE}phrases.json`).then(
    async (rows) => {
      phraseList = rows.map(([german, english, note], i) => ({
        index: PHRASE_BASE + i,
        tatoebaId: 0,
        german,
        english,
        author: '',
        newWord: '',
        alternatives: [],
        note,
      }))
      const clips = await getJson<ClipRow[]>('/audio/phrases-1.json').catch(() => [])
      registerClips(clips.flatMap(([i, start, end]) => (rows[i] ? [[rows[i][0], { bundle: 'phrases-1', start, end }] as const] : [])))
      return phraseList.length
    },
    () => {
      phrasesPromise = undefined
      return 0
    },
  )
  return phrasesPromise
}

/**
 * Registers Peter's recordings for a chunk: public/audio/course-NNN.json lists [position, start, end] of each
 * sentence in its bundle, and words-NNN.json the same for each sentence's new word said on its own.
 */
async function loadClips(chunk: number, sentences: CourseSentence[]) {
  const n = String(chunk).padStart(3, '0')
  const first = sentences[0]?.index ?? 0
  const register = async (bundle: string, text: (s: CourseSentence) => string | null) => {
    const rows = await getJson<ClipRow[]>(`/audio/${bundle}.json`).catch(() => [])
    registerClips(
      rows.flatMap(([position, start, end]) => {
        const s = sentences[position - first]
        const t = s && text(s)
        return t ? [[t, { bundle, start, end }] as const] : []
      }),
    )
  }
  await Promise.all([register(`course-${n}`, (s) => s.german), register(`words-${n}`, wordText)])
}

/** The new word as it is written in the sentence, with a full stop: the text of its recording on its own. */
export function wordText(sentence: Pick<CourseSentence, 'german' | 'newWord'>): string | null {
  if (!sentence.newWord) return null
  const word = sentence.german.match(/[A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*/g)?.find((t) => t.toLowerCase() === sentence.newWord)
  return word ? `${word}.` : null
}

/** Share of the words in everyday spoken German a learner knows after N sentences: [[sentences, percent], ...]. */
export type Coverage = [sentences: number, percent: number][]

let coveragePromise: Promise<Coverage> | undefined

/** The coverage table from public/sentences/coverage.json, loaded once. Empty if it cannot be loaded. */
export function loadCoverage(): Promise<Coverage> {
  coveragePromise ??= getJson<Coverage>(`${BASE}coverage.json`).catch(() => {
    coveragePromise = undefined
    return []
  })
  return coveragePromise
}

/** Whole percent of spoken German understood after `learned` sentences, or null without a table. */
export function coverageAt(table: Coverage, learned: number): number | null {
  if (table.length === 0) return null
  // Rows come every 100 sentences, so read between them: the share climbs steeply over the first ones.
  const after = table.findIndex((row) => row[0] > learned)
  if (after === -1) return Math.round(table.at(-1)![1])
  if (after === 0) return Math.round(table[0][1])
  const [x0, y0] = table[after - 1]
  const [x1, y1] = table[after]
  return Math.round(y0 + ((y1 - y0) * (learned - x0)) / (x1 - x0))
}

/** A short dictionary note for a new word: [base form with article, what this form is, meaning]. */
export type Gloss = [base: string, form: string, meaning: string]

let glossesPromise: Promise<Record<string, Gloss>> | undefined

/** Word notes from Wiktionary, loaded once. An empty map if they cannot be loaded. */
export function loadGlosses(): Promise<Record<string, Gloss>> {
  glossesPromise ??= getJson<Record<string, Gloss>>(`${BASE}glosses.json`).catch(() => {
    glossesPromise = undefined
    return {}
  })
  return glossesPromise
}

/** The map from course 1 positions to this course, for migrating saved progress. */
export async function loadLegacyV1(): Promise<LegacyRow[]> {
  return getJson<LegacyRow[]>(`${BASE}legacy-v1.json`)
}

let extras: Record<string, ExtraSentence> = {}

/** Sentences kept from an earlier course, which live at negative positions. */
export function setExtraSentences(value: Record<string, ExtraSentence>) {
  extras = value
}

/** A course sentence that is already loaded, or undefined. Negative positions are kept sentences from an earlier course. */
export function getSentence(index: number): CourseSentence | undefined {
  if (index >= PHRASE_BASE) return phraseList[index - PHRASE_BASE]
  if (index < 0) {
    const e = extras[index]
    return e && { index, tatoebaId: e.tatoebaId, german: e.german, english: e.english, author: '', newWord: '', alternatives: e.alternatives }
  }
  for (const [, sentences] of loaded) {
    const first = sentences[0]?.index ?? 0
    if (index >= first && index < first + sentences.length) return sentences[index - first]
  }
  return undefined
}

/** For tests: forget everything loaded. */
export function resetCourseCache() {
  indexPromise = undefined
  chunks.clear()
  loaded.clear()
}
