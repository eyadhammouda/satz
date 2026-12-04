import { createEmptyCard, fsrs, Rating, State, type Card, type FSRS } from 'ts-fsrs'
import { studyDay } from './day'
import { elapsed, newClock, ping, type Clock } from './timer'

/**
 * The daily plan, built on the research summarised in CLAUDE.md:
 * - Each study day has a goal: DAILY_NEW new sentences plus every review that is due.
 * - A new sentence is heard twice and read with its translation first, then tested after about
 *   1 minute and 10 minutes, checked again the next day, and then scheduled by FSRS.
 * - Reviews alternate between listening (hear the sentence, understand it, check) and speaking
 *   (see the English, say the German aloud, hear it), both graded by the learner.
 * - Due reviews come first, the most likely to be forgotten first; new sentences are mixed in
 *   after a short warm-up. On heavy days the new goal shrinks so a day stays under about three hours.
 */

export const DAILY_NEW = 40
export const MIN_DAILY_NEW = 10
/** New sentences added when the learner asks for more after the day's goal. */
export const BONUS_NEW = 10
/** Sentences being learned at once (introduced but not yet through their same-day steps). */
export const MAX_OPEN = 6
/** The most sentences in their first steps when nothing else is ready to check. */
export const MAX_OPEN_HARD = 10
/** A sentence is never checked sooner than this after it was last seen: an instant check only tests short-term memory. */
export const MIN_GAP_MS = 60_000
export const WARMUP_REVIEWS = 5
export const REVIEWS_BETWEEN_NEW = 3
export const LEARN_AHEAD_MS = 10 * 60_000
/** First test after the sentence is shown. */
export const FIRST_TEST_MS = 60_000
/** Rough time per review and per new sentence (with its tests), to keep a day within DAY_BUDGET_MS. */
export const REVIEW_MS = 12_000
export const NEW_MS = 75_000
export const DAY_BUDGET_MS = 170 * 60_000
/** Length of the challenge the home screen counts down. */
export const CHALLENGE_DAYS = 365
/**
 * The learner's fresh start: progress from before this moment was set aside on 2026-12-03, so the year begins with
 * an empty course (see `upgrade` in useProgress.ts).
 */
export const FRESH_START = Date.parse('2026-12-03T16:05:00+01:00')
/** Everyday phrases live at positions from PHRASE_BASE up. A few come each day, among the new sentences. */
export const PHRASE_BASE = 1_000_000
export const PHRASES_PER_DAY = 3
/** Course sentences between two phrases. */
export const PHRASE_EVERY = 13
export const isPhrase = (index: number) => index >= PHRASE_BASE

const SETTINGS = {
  request_retention: 0.9,
  learning_steps: ['1m', '10m', '1d'],
  relearning_steps: ['10m'],
  enable_fuzz: true,
  enable_short_term: true,
} as const

export const scheduler = fsrs(SETTINGS)

const personal = new Map<string, FSRS>()

/** The scheduler for this learner: their own fitted parameters when there are any, otherwise the defaults. */
export function schedulerFor(progress: Pick<Progress, 'model'>): FSRS {
  const w = progress.model?.parameters
  if (!w) return scheduler
  const key = w.join(',')
  let f = personal.get(key)
  if (!f) {
    f = fsrs({ ...SETTINGS, w })
    personal.set(key, f)
  }
  return f
}

export interface StoredCard {
  due: number
  stability: number
  difficulty: number
  elapsed_days: number
  scheduled_days: number
  learning_steps: number
  reps: number
  lapses: number
  state: State
  last_review: number | null
  /** When the sentence was first shown. */
  introduced: number
}

export interface Lesson {
  started: number
  /** The study day the session started on (see day.ts), kept for the record. A day ends when its goal is done, not by the clock. */
  day: string
  clock: Clock
  /** Course positions shown for the first time in this session, in order. */
  introduced: number[]
  /** First answer per course position in this session. */
  firstTry: Record<string, boolean>
  /** Kept for saved sessions from the timed lessons; no longer used. */
  passes: Record<string, number>
  /** Reviews since the last new sentence. */
  sinceNew: number
  /** Answers given in this session. */
  reviewed: number
  /** New sentences for this day, fixed when the session starts. */
  goal: number
  /** When this day's goal was met, or null while the day is still open. The next start then begins the next day. */
  done: number | null
  /** Extra new sentences asked for after the goal was met. */
  bonus: number
}

export interface LessonRecord {
  started: number
  ended: number
  activeMs: number
  introduced: number
  reviewed: number
  firstTryCorrect: number
  /** The day's goal, and whether it was met (see finishDay). Missing in records from before days followed the learner. */
  goal?: number
  done?: boolean
  /** Active milliseconds per study day (see Clock). */
  byDay?: Record<string, number>
}

/** A sentence learned on an earlier course that is not part of the current one. It keeps being reviewed. */
export interface ExtraSentence {
  tatoebaId: number
  german: string
  english: string
  alternatives: string[]
}

export interface Progress {
  version: 2
  /** The course version this progress is keyed to (see public/sentences/index.json). */
  course: number
  /** Course position of the next sentence to introduce. Positions already in `cards` are skipped. */
  next: number
  cards: Record<string, StoredCard>
  lesson: Lesson | null
  history: LessonRecord[]
  /** German answers the learner marked as right, per course position (from the typed lessons). */
  accepted: Record<string, string[]>
  /**
   * Sentences from an earlier course, keyed by negative positions (-1, -2, ...) in `cards`,
   * so they keep their review schedule.
   */
  extra: Record<string, ExtraSentence>
  /**
   * Every graded answer, oldest first: [course position, time in ms, 1 for a miss or 3 for a pass].
   * Kept so the FSRS parameters can later be fitted to this learner's own memory.
   */
  reviews: [number, number, 1 | 3][]
  /** FSRS parameters fitted to this learner's answers, see api/optimize.ts. Null until there is enough data. */
  model: PersonalModel | null
  /** When the year's challenge started: the first session on this course. */
  started: number | null
  /**
   * Days of the challenge whose goal is done. Days follow the learner, not the clock: a day lasts until its goal is
   * done, however late it runs, and the next start begins the next day.
   */
  daysDone: number
  /** Listening stories the learner has heard, by id. */
  stories: string[]
  /** Challenge days (as strings, such as "31") on which the learner had the day's AI conversation (see talk.ts). */
  talks: string[]
  /** When this progress last changed, in ms. Sync keeps the newer copy. 0 for progress that never changed. */
  savedAt: number
}

export interface PersonalModel {
  parameters: number[]
  /** When it was fitted, and on how many reviews. */
  fitted: number
  reviews: number
  /** Prediction error of the personal and default parameters on the learner's answers. Lower is better. */
  logLoss: number
  defaultLogLoss: number
}

export type Reason = 'learning' | 'review'
/** listen: hear it, understand it, then see it. speak: see the English, say the German, then hear it. */
export type Mode = 'listen' | 'speak'
export type Step =
  | { kind: 'intro'; index: number }
  | { kind: 'test'; index: number; reason: Reason; mode: Mode }
  | { kind: 'done'; why: 'goal' | 'empty' }
  /** Only checks of sentences just seen are left: a short pause until `until`, or check `index` now. */
  | { kind: 'wait'; until: number; index: number }

export const COURSE_VERSION = 3

export const emptyProgress = (): Progress => ({
  version: 2,
  course: COURSE_VERSION,
  next: 0,
  cards: {},
  lesson: null,
  history: [],
  accepted: {},
  extra: {},
  reviews: [],
  model: null,
  started: null,
  daysDone: 0,
  stories: [],
  talks: [],
  savedAt: 0,
})

/** The first course position at or after `from` that has not been learned yet. */
export function nextUnlearned(progress: Progress, from = progress.next): number {
  let i = from
  while (i in progress.cards) i++
  return i
}

export function toCard(stored: StoredCard): Card {
  const { introduced: _introduced, last_review, due, ...rest } = stored
  return { ...rest, due: new Date(due), last_review: last_review === null ? undefined : new Date(last_review) }
}

function fromCard(card: Card, introduced: number): StoredCard {
  return {
    due: card.due.getTime(),
    stability: card.stability,
    difficulty: card.difficulty,
    elapsed_days: card.elapsed_days,
    scheduled_days: card.scheduled_days,
    learning_steps: card.learning_steps,
    reps: card.reps,
    lapses: card.lapses,
    state: card.state,
    last_review: card.last_review ? card.last_review.getTime() : null,
    introduced,
  }
}

/** Cards in their same-day steps: new, learning or relearning. The next-day check is a review. */
const isLearning = (card: StoredCard) => card.state !== State.Review

/** The first checks of a sentence are listening; after that reviews alternate with speaking. */
export const modeFor = (card: StoredCard): Mode => (card.reps > 3 && card.reps % 2 === 0 ? 'speak' : 'listen')

export function dueReviewCount(progress: Progress, now: number): number {
  return Object.values(progress.cards).filter((c) => c.state === State.Review && c.due <= now).length
}

/** How many new sentences a day can take: DAILY_NEW, fewer when the due reviews alone fill most of the day. */
export function dailyGoal(dueReviews: number): number {
  const room = Math.floor((DAY_BUDGET_MS - dueReviews * REVIEW_MS) / NEW_MS)
  return Math.max(MIN_DAILY_NEW, Math.min(DAILY_NEW, room))
}

/**
 * Opens the day's practice. A day that is not done carries on, whatever the clock says. Once its goal is done, the
 * next start closes it and begins the next day.
 */
export function resumeOrStart(progress: Progress, now: number): Progress {
  const lesson = progress.lesson
  if (lesson && lesson.done === null) return progress
  return startLesson(lesson ? endLesson(progress, Math.max(lesson.done ?? 0, lesson.clock.lastActive ?? 0)) : progress, now)
}

/**
 * Marks the day's goal as done, once, and only for a day with some practice in it (after the whole course is
 * learned, a start with nothing due is not a day). Until the learner starts again, the day stays finished.
 */
export function finishDay(progress: Progress, now: number): Progress {
  const lesson = progress.lesson
  if (!lesson || lesson.done !== null || (lesson.introduced.length === 0 && lesson.reviewed === 0)) return progress
  return { ...progress, daysDone: progress.daysDone + 1, lesson: { ...lesson, done: now } }
}

/** Whether a day is in progress: started, and its goal not done yet. */
export const dayOpen = (progress: Progress): boolean => progress.lesson !== null && progress.lesson.done === null

/** Whether the last day's goal is done and the next day has not started yet. */
export const dayFinished = (progress: Progress): boolean => !dayOpen(progress) && progress.daysDone > 0

/** The challenge day: the one in progress, or the one just finished until the next one starts. Day 1 to begin with. */
export function currentDay(progress: Progress): number {
  return dayFinished(progress) ? progress.daysDone : progress.daysDone + 1
}

export function startLesson(progress: Progress, now: number): Progress {
  return {
    ...progress,
    started: progress.started ?? now,
    lesson: {
      started: now,
      day: studyDay(now),
      clock: ping(newClock(), now),
      introduced: [],
      firstTry: {},
      passes: {},
      sinceNew: 0,
      reviewed: 0,
      goal: dailyGoal(dueReviewCount(progress, now)),
      bonus: 0,
      done: null,
    },
  }
}

/** Adds BONUS_NEW new sentences to today's goal. */
export function addBonus(progress: Progress): Progress {
  return progress.lesson ? { ...progress, lesson: { ...progress.lesson, bonus: progress.lesson.bonus + BONUS_NEW } } : progress
}

export interface DayPlan {
  newToday: number
  goal: number
  dueReviews: number
  /** Sentences still in their same-day steps. */
  open: number
}

/** Where today stands: new sentences shown and the goal, reviews still due, and sentences still being learned. */
export function dayPlan(progress: Progress, now: number): DayPlan {
  const lesson = progress.lesson
  const dueReviews = dueReviewCount(progress, now)
  return {
    newToday: lesson ? lesson.introduced.length : 0,
    goal: lesson ? lesson.goal + lesson.bonus : dailyGoal(dueReviews),
    dueReviews,
    open: Object.values(progress.cards).filter(isLearning).length,
  }
}

/** Decides what to study next. Call it after every answer; it never interrupts a card. `phrases` is how many everyday phrases exist. */
export function nextStep(progress: Progress, total: number, now: number, phrases = 0): Step {
  const lesson = progress.lesson
  if (!lesson) return { kind: 'done', why: 'empty' }

  const entries = Object.entries(progress.cards).map(([key, card]) => ({ index: Number(key), card }))
  const learning = entries.filter((e) => isLearning(e.card)).sort((a, b) => a.card.due - b.card.due)
  const dueLearning = learning.find((e) => e.card.due <= now)
  if (dueLearning) return { kind: 'test', index: dueLearning.index, reason: 'learning', mode: 'listen' }

  const dueReviews = entries.filter((e) => e.card.state === State.Review && e.card.due <= now)
  const upcoming = nextUnlearned(progress)
  const goal = lesson.goal + lesson.bonus
  const newToday = lesson.introduced.length
  // Phrases are introduced in order, so the next one follows the count of those already learned.
  const phraseCards = entries.filter((e) => isPhrase(e.index))
  const phrasesToday = lesson.introduced.filter(isPhrase).length
  const phraseNext =
    phraseCards.length < phrases && phrasesToday < PHRASES_PER_DAY && newToday - phrasesToday >= phrasesToday * PHRASE_EVERY
  const canIntroduce = (phraseNext || upcoming < total) && learning.length < MAX_OPEN && newToday < goal
  const intro: Step = { kind: 'intro', index: phraseNext ? PHRASE_BASE + phraseCards.length : upcoming }

  if (dueReviews.length > 0) {
    if (canIntroduce && lesson.reviewed >= WARMUP_REVIEWS && lesson.sinceNew >= REVIEWS_BETWEEN_NEW) return intro
    // The sentence most likely to be forgotten comes first.
    const date = new Date(now)
    const hardest = dueReviews
      .map((e) => ({ ...e, r: schedulerFor(progress).get_retrievability(toCard(e.card), date, false) }))
      .sort((a, b) => a.r - b.r || a.index - b.index)[0]
    return { kind: 'test', index: hardest.index, reason: 'review', mode: modeFor(hardest.card) }
  }

  if (canIntroduce) return intro

  // Anki's "learn ahead": rather than wait, check a sentence due within a few minutes, but never one seen in the
  // last MIN_GAP_MS.
  const lastSeen = (c: StoredCard) => c.last_review ?? c.introduced
  const soon = learning.filter((e) => e.card.due - now <= LEARN_AHEAD_MS)
  const ready = soon.find((e) => now - lastSeen(e.card) >= MIN_GAP_MS)
  if (ready) return { kind: 'test', index: ready.index, reason: 'learning', mode: 'listen' }
  // Nothing is ready yet: teach the next new sentence if today has room for it, even past MAX_OPEN.
  if ((phraseNext || upcoming < total) && learning.length < MAX_OPEN_HARD && newToday < goal) return intro
  if (soon.length > 0) {
    const first = soon.reduce((a, b) => (lastSeen(a.card) <= lastSeen(b.card) ? a : b))
    return { kind: 'wait', until: lastSeen(first.card) + MIN_GAP_MS, index: first.index }
  }
  return { kind: 'done', why: upcoming >= total && learning.length === 0 ? 'empty' : 'goal' }
}

/** Marks a sentence as shown: the next course sentence, or the phrase given. Its first test comes about a minute later. */
export function introduce(progress: Progress, now: number, at?: number): Progress {
  const lesson = progress.lesson
  if (!lesson) return progress
  const index = at !== undefined && isPhrase(at) ? at : nextUnlearned(progress)
  const card = fromCard({ ...createEmptyCard(new Date(now)), due: new Date(now + FIRST_TEST_MS) }, now)
  return {
    ...progress,
    next: isPhrase(index) ? progress.next : nextUnlearned({ ...progress, cards: { ...progress.cards, [index]: card } }, index + 1),
    cards: { ...progress.cards, [index]: card },
    lesson: { ...lesson, clock: ping(lesson.clock, now), introduced: [...lesson.introduced, index], sinceNew: 0 },
  }
}

/** Records an answer the learner graded. A pass is FSRS "Good", a miss is "Again". */
export function recordAnswer(progress: Progress, index: number, pass: boolean, reason: Reason, now: number): Progress {
  const lesson = progress.lesson
  const stored = progress.cards[index]
  if (!lesson || !stored) return progress

  const { card } = schedulerFor(progress).next(toCard(stored), new Date(now), pass ? Rating.Good : Rating.Again)
  const key = String(index)
  return {
    ...progress,
    cards: { ...progress.cards, [index]: fromCard(card, stored.introduced) },
    reviews: [...progress.reviews, [index, now, pass ? 3 : 1]],
    lesson: {
      ...lesson,
      clock: ping(lesson.clock, now),
      firstTry: key in lesson.firstTry ? lesson.firstTry : { ...lesson.firstTry, [key]: pass },
      sinceNew: reason === 'review' ? lesson.sinceNew + 1 : lesson.sinceNew,
      reviewed: lesson.reviewed + 1,
    },
  }
}

export function summarise(lesson: Lesson, now: number): LessonRecord {
  const answers = Object.values(lesson.firstTry)
  const activeMs = elapsed(lesson.clock, now)
  // The few minutes since the last activity count on the day the session ended.
  const trailing = activeMs - lesson.clock.activeMs
  const days = lesson.clock.byDay
  const byDay = days && trailing > 0 ? { ...days, [studyDay(now)]: (days[studyDay(now)] ?? 0) + trailing } : days
  return {
    started: lesson.started,
    ended: now,
    activeMs,
    introduced: lesson.introduced.length,
    reviewed: answers.length,
    firstTryCorrect: answers.filter(Boolean).length,
    goal: lesson.goal,
    done: lesson.done !== null,
    ...(byDay ? { byDay } : {}),
  }
}

/** Closes the session and keeps a short record of it. */
export function endLesson(progress: Progress, now: number): Progress {
  if (!progress.lesson) return progress
  return { ...progress, lesson: null, history: [...progress.history, summarise(progress.lesson, now)].slice(-500) }
}
