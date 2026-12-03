import { registerClips } from './audio'

/** One sentence of a story: German, English, and its byte range in the stories audio bundle. */
type StorySentence = [german: string, english: string, start?: number, end?: number]

export interface Story {
  id: string
  /** Course sentences the learner needs first: the story uses only words from them. */
  level: number
  title: string
  titleEn: string
  sentences: StorySentence[]
}

interface StoryFile {
  bundle: string
  stories: Story[]
}

let storiesPromise: Promise<Story[]> | undefined

/** The listening stories from public/stories/stories.json, with their recordings registered. Empty if missing. */
export function loadStories(): Promise<Story[]> {
  storiesPromise ??= fetch('/stories/stories.json')
    .then((r) => (r.ok ? (r.json() as Promise<StoryFile>) : Promise.reject(new Error('No stories'))))
    .then((file) => {
      registerClips(
        file.stories.flatMap((s) =>
          s.sentences.flatMap(([german, , start, end]) =>
            start === undefined || end === undefined ? [] : [[german, { bundle: file.bundle, start, end }] as const],
          ),
        ),
      )
      return file.stories
    })
    .catch(() => {
      storiesPromise = undefined
      return []
    })
  return storiesPromise
}
