import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { loadIndex, loadLegacyV1, setExtraSentences } from '@/lib/course'
import { COURSE_VERSION, dayOpen, emptyProgress, FRESH_START, type Progress } from '@/lib/lesson'
import { isBeforeFreshStart, loadProgress, migrateFromCourse1, parseProgress, PROGRESS_KEY, saveProgress } from '@/lib/progress'
import { newer, pullProgress, pushProgress } from '@/lib/sync'

/** Longest gap between two saves to the server while progress keeps changing. */
export const PUSH_EVERY_MS = 15 * 60_000

/** Brings progress from an earlier course onto the current one, and sets aside anything from before the fresh start. */
export async function upgrade(progress: Progress): Promise<Progress> {
  const current = await toCurrentCourse(progress)
  if (!isBeforeFreshStart(current)) return current
  try {
    localStorage.setItem(`${PROGRESS_KEY}.before-fresh-start`, JSON.stringify(current))
  } catch {
    // Keeping the old copy is only a courtesy.
  }
  // A fixed time, so every device and the server copy agree on the same empty start.
  return { ...emptyProgress(), savedAt: FRESH_START }
}

async function toCurrentCourse(progress: Progress): Promise<Progress> {
  if (progress.course === COURSE_VERSION) return progress
  if (progress.course === 1) return migrateFromCourse1(progress, await loadLegacyV1())
  // Course 3 keeps course 2's sentences in the same order, in Austrian Standard German, so every card stays put.
  if (progress.course === 2) return { ...progress, course: COURSE_VERSION }
  throw new Error(`Unknown course ${progress.course}`)
}

export interface CourseState {
  progress: Progress
  /** Number of sentences in the course. */
  total: number
}

/**
 * The learner's progress and the course, or null while loading. Progress is saved to
 * localStorage after every change, kept in step across tabs, and moved onto the
 * current course first if it was saved against an earlier one.
 */
export function useProgress() {
  const [state, setState] = useState<CourseState | null>(null)
  const [failed, setFailed] = useState(false)

  // The server copy: pulled once at start, then pushed when there are changes (see PUSH_EVERY_MS).
  const [pulled, setPulled] = useState(false)
  const pushed = useRef({ at: 0, savedAt: 0 })
  const pushing = useRef(false)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadIndex(), upgrade(loadProgress())]).then(
      ([index, progress]) => {
        if (cancelled) return
        setState({ progress, total: index.total })
        // Start at once with this device's copy, then take the server's if it is newer and nothing changed meanwhile.
        void pullProgress()
          .then((remote) => (remote ? upgrade(remote) : null))
          .then((remote) => {
            if (cancelled) return
            if (remote) pushed.current = { at: Date.now(), savedAt: remote.savedAt }
            setState((s) => (s && s.progress.savedAt === progress.savedAt && newer(progress, remote) !== progress ? { ...s, progress: remote! } : s))
            setPulled(true)
          })
          .catch(() => setPulled(true))
      },
      () => {
        if (!cancelled) setFailed(true)
      },
    )
    return () => {
      cancelled = true
    }
  }, [])

  const push = useEffectEvent(async (force: boolean) => {
    const p = state?.progress
    if (!pulled || !p || pushing.current || p.savedAt <= pushed.current.savedAt) return
    if (!force && Date.now() - pushed.current.at < PUSH_EVERY_MS) return
    pushing.current = true
    const result = await pushProgress(p)
    pushing.current = false
    if (result === 'saved') pushed.current = { at: Date.now(), savedAt: p.savedAt }
    if (result === 'conflict') {
      // Another device saved later: take its copy.
      const remote = await pullProgress().then((r) => (r ? upgrade(r) : null)).catch(() => null)
      if (remote) {
        pushed.current = { at: Date.now(), savedAt: remote.savedAt }
        setState((s) => (s ? { ...s, progress: newer(s.progress, remote) } : s))
      }
    }
  })

  const sessionOpen = state ? dayOpen(state.progress) : false
  const sessionClosed = state ? state.progress.lesson === null : false
  useEffect(() => {
    void push(false)
  }, [state?.progress.savedAt, pulled])
  // Saved at once when a day's goal is done, and again when its session closes (after any extra sentences).
  useEffect(() => {
    if (!sessionOpen) void push(true)
  }, [sessionOpen, sessionClosed])
  useEffect(() => {
    const onHide = () => {
      if (document.hidden) void push(true)
    }
    document.addEventListener('visibilitychange', onHide)
    return () => document.removeEventListener('visibilitychange', onHide)
  }, [])

  const progress = state?.progress
  useEffect(() => {
    if (!progress) return
    setExtraSentences(progress.extra)
    saveProgress(progress)
  }, [progress])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key !== PROGRESS_KEY || event.newValue === null) return
      try {
        const next = parseProgress(JSON.parse(event.newValue))
        if (next.course === COURSE_VERSION) setState((s) => s && { ...s, progress: next })
      } catch {
        // Ignore a value this tab cannot read.
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Every change is stamped, so the newer copy wins when devices sync.
  const setProgress = (update: Progress | ((p: Progress) => Progress)) =>
    setState((s) => {
      if (!s) return s
      const next = typeof update === 'function' ? update(s.progress) : update
      return next === s.progress ? s : { ...s, progress: { ...next, savedAt: Date.now() } }
    })

  return { state, failed, setProgress }
}

/** The current time, updated every `ms` milliseconds while mounted. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), ms)
    const refresh = () => setNow(Date.now())
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [ms])
  return now
}
