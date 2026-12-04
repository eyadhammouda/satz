import { State } from 'ts-fsrs'
import { describe, expect, it } from 'vitest'
import {
  addBonus,
  BONUS_NEW,
  currentDay,
  DAILY_NEW,
  dailyGoal,
  dayFinished,
  dayOpen,
  dayPlan,
  emptyProgress,
  finishDay,
  introduce,
  isPhrase,
  MAX_OPEN_HARD,
  MIN_GAP_MS,
  PHRASE_BASE,
  PHRASES_PER_DAY,
  MIN_DAILY_NEW,
  modeFor,
  nextStep,
  recordAnswer,
  resumeOrStart,
  startLesson,
  WARMUP_REVIEWS,
  type Progress,
  type Step,
  type StoredCard,
} from './lesson'

const TOTAL = 1000
const MIN = 60_000
const DAY = 86_400_000
// 18:00 local time, well inside a study day.
const START = new Date(2026, 11, 4, 18, 0).getTime()

/**
 * Answers whatever comes next until the day is done, with `pass` deciding each answer and each card taking `stepMs`.
 * A pause is waited out. At the end the day is marked done, as the practice screen does.
 */
function run(progress: Progress, start: number, pass: (step: Step) => boolean = () => true, limit = 2000, phrases = 0, stepMs = 15_000) {
  let p = progress
  let now = start
  const steps: Step[] = []
  for (let i = 0; i < limit; i++) {
    const step = nextStep(p, TOTAL, now, phrases)
    steps.push(step)
    if (step.kind === 'done') {
      p = finishDay(p, now)
      break
    }
    if (step.kind === 'wait') {
      now = step.until
      continue
    }
    now += stepMs
    p = step.kind === 'intro' ? introduce(p, now, step.index) : recordAnswer(p, step.index, pass(step), step.reason, now)
  }
  return { p, now, steps }
}

const intros = (steps: Step[]) => steps.filter((s) => s.kind === 'intro').length

describe('a first day', () => {
  it("introduces the day's goal of new sentences, tests each one twice, then is done", () => {
    const { p, steps } = run(startLesson(emptyProgress(), START), START)
    expect(intros(steps)).toBe(DAILY_NEW)
    expect(steps.at(-1)).toEqual({ kind: 'done', why: 'goal' })
    // Each new sentence is tested after about a minute and after about ten.
    const tests = steps.filter((s) => s.kind === 'test')
    expect(tests).toHaveLength(2 * DAILY_NEW)
    expect(tests.every((s) => s.kind === 'test' && s.reason === 'learning' && s.mode === 'listen')).toBe(true)
    // After the same-day steps every card waits for its check tomorrow.
    expect(Object.values(p.cards).every((c) => c.state === State.Review)).toBe(true)
    expect(dayPlan(p, START + 3 * 60 * MIN).newToday).toBe(DAILY_NEW)
  })

  it('never has more than a few sentences in their first steps at once', () => {
    let p = startLesson(emptyProgress(), START)
    let now = START
    for (let i = 0; i < 300; i++) {
      const step = nextStep(p, TOTAL, now)
      if (step.kind === 'done') break
      if (step.kind === 'wait') {
        now = step.until
        continue
      }
      now += 5_000
      p = step.kind === 'intro' ? introduce(p, now) : recordAnswer(p, step.index, true, step.reason, now)
      const open = Object.values(p.cards).filter((c) => c.state !== State.Review).length
      expect(open).toBeLessThanOrEqual(MAX_OPEN_HARD)
    }
  })

  it('never checks a sentence within a minute of seeing it, even for a fast learner', () => {
    for (const stepMs of [3_000, 15_000, 40_000]) {
      let p = startLesson(emptyProgress(), START)
      let now = START
      const seen = new Map<number, number>()
      let tests = 0
      for (let i = 0; i < 1000; i++) {
        const step = nextStep(p, TOTAL, now)
        if (step.kind === 'done') break
        if (step.kind === 'wait') {
          expect(step.until).toBeGreaterThan(now)
          now = step.until
          continue
        }
        if (step.kind === 'test') {
          tests++
          expect(now - (seen.get(step.index) ?? -Infinity)).toBeGreaterThanOrEqual(MIN_GAP_MS)
        }
        now += stepMs
        seen.set(step.index, now)
        p = step.kind === 'intro' ? introduce(p, now, step.index) : recordAnswer(p, step.index, true, step.reason, now)
      }
      expect(tests).toBe(2 * DAILY_NEW)
    }
  })

  it('pauses rather than check a sentence just seen, then checks it once the minute is up', () => {
    // The last new sentence of the day, just shown: nothing else is left.
    let p = startLesson(emptyProgress(), START)
    p = { ...p, lesson: p.lesson && { ...p.lesson, goal: 1 } }
    p = introduce(p, START, 0)
    const pause = nextStep(p, TOTAL, START + 20_000)
    expect(pause).toEqual({ kind: 'wait', until: START + MIN_GAP_MS, index: 0 })
    expect(nextStep(p, TOTAL, START + MIN_GAP_MS)).toEqual({ kind: 'test', index: 0, reason: 'learning', mode: 'listen' })
  })

  it('brings a missed sentence back the same day', () => {
    const { steps } = run(startLesson(emptyProgress(), START), START, (s) => !(s.kind === 'test' && s.index === 0 && s.reason === 'learning'), 400)
    expect(steps.filter((s) => s.kind === 'test' && s.index === 0).length).toBeGreaterThan(2)
  })
})

describe('the next day', () => {
  const firstDay = () => run(startLesson(emptyProgress(), START), START).p

  it("checks yesterday's sentences by listening, then mixes new ones in after a warm-up", () => {
    // A couple of hours later than yesterday, so every check from yesterday is due.
    const next = START + DAY + 2 * 60 * MIN
    const p = resumeOrStart(firstDay(), next)
    const { steps } = run(p, next)
    const tests = steps.filter((s) => s.kind === 'test' && s.reason === 'review')
    expect(tests.length).toBeGreaterThanOrEqual(DAILY_NEW)
    expect(tests.every((s) => s.kind === 'test' && s.mode === 'listen')).toBe(true)
    const firstIntro = steps.findIndex((s) => s.kind === 'intro')
    expect(firstIntro).toBeGreaterThanOrEqual(WARMUP_REVIEWS)
    expect(intros(steps)).toBe(DAILY_NEW)
  })

  it('begins once the goal is done and the learner starts again, even in the middle of the night', () => {
    const p = firstDay()
    expect(dayFinished(p)).toBe(true)
    expect(currentDay(p)).toBe(1)
    // Finished after midnight, started again at 01:30: day 2, kept in step with the history.
    const late = START + 7.5 * 60 * MIN
    const next = resumeOrStart(p, late)
    expect(currentDay(next)).toBe(2)
    expect(next.lesson?.started).toBe(late)
    expect(next.history).toHaveLength(p.history.length + 1)
    expect(resumeOrStart(next, late + 5 * MIN)).toBe(next)
  })

  it('does not begin while the goal is not done, however many nights pass', () => {
    let p = startLesson(emptyProgress(), START)
    for (let i = 0; i < 10; i++) p = introduce(p, START + i * MIN)
    const twoEveningsLater = START + 2 * DAY
    expect(resumeOrStart(p, twoEveningsLater)).toBe(p)
    expect(currentDay(p)).toBe(1)
    expect(dayPlan(p, twoEveningsLater).newToday).toBe(10)
  })
})

describe('the daily goal', () => {
  it('shrinks on heavy days so a day stays within its time budget', () => {
    expect(dailyGoal(0)).toBe(DAILY_NEW)
    expect(dailyGoal(300)).toBe(DAILY_NEW)
    expect(dailyGoal(650)).toBeLessThan(DAILY_NEW)
    expect(dailyGoal(5000)).toBe(MIN_DAILY_NEW)
  })

  it('can grow by a few more sentences when the learner asks, still the same day', () => {
    const done = run(startLesson(emptyProgress(), START), START)
    const more = addBonus(done.p)
    const { p, steps } = run(more, done.now)
    expect(intros(steps)).toBe(BONUS_NEW)
    expect(p.daysDone).toBe(1)
    expect(currentDay(p)).toBe(1)
  })

  it('ends when every sentence is learned and nothing is waiting', () => {
    const p = startLesson({ ...emptyProgress(), next: TOTAL }, START)
    expect(nextStep(p, TOTAL, START)).toEqual({ kind: 'done', why: 'empty' })
  })
})

describe('everyday phrases', () => {
  it('opens each day with a phrase and spreads a few through the new sentences', () => {
    const { p, steps } = run(startLesson(emptyProgress(), START), START, () => true, 2000, 10)
    const introduced = steps.filter((s) => s.kind === 'intro').map((s) => (s.kind === 'intro' ? s.index : -1))
    expect(introduced).toHaveLength(DAILY_NEW)
    expect(isPhrase(introduced[0])).toBe(true)
    expect(introduced.filter(isPhrase)).toEqual([PHRASE_BASE, PHRASE_BASE + 1, PHRASE_BASE + 2].slice(0, PHRASES_PER_DAY))
    // The course carries on where it was: phrases do not use up course positions.
    expect(p.next).toBe(DAILY_NEW - PHRASES_PER_DAY)
  })

  it('stops adding phrases when they run out', () => {
    const { steps } = run(startLesson(emptyProgress(), START), START, () => true, 2000, 1)
    expect(steps.filter((s) => s.kind === 'intro' && isPhrase(s.index))).toHaveLength(1)
  })
})

describe('review modes', () => {
  const card = (reps: number): StoredCard => ({
    due: 0,
    stability: 10,
    difficulty: 5,
    elapsed_days: 0,
    scheduled_days: 10,
    learning_steps: 0,
    reps,
    lapses: 0,
    state: State.Review,
    last_review: 0,
    introduced: 0,
  })

  it('listens first, then alternates with speaking', () => {
    expect([1, 2, 3].map((r) => modeFor(card(r)))).toEqual(['listen', 'listen', 'listen'])
    expect([4, 5, 6, 7].map((r) => modeFor(card(r)))).toEqual(['speak', 'listen', 'speak', 'listen'])
  })
})

describe('the challenge', () => {
  it('counts days by goals done, not by the calendar', () => {
    expect(currentDay(emptyProgress())).toBe(1)
    let p = introduce(startLesson(emptyProgress(), START), START)
    expect(p.started).toBe(START)
    expect(dayOpen(p)).toBe(true)
    // Nine calendar days later the first day is still the first day.
    expect(currentDay(resumeOrStart(p, START + 9 * DAY))).toBe(1)
    p = finishDay(p, START + 3 * 60 * MIN)
    expect(dayOpen(p)).toBe(false)
    expect(currentDay(p)).toBe(1)
    // A day is done once, however often its goal is reached.
    expect(finishDay(p, START + 4 * 60 * MIN)).toBe(p)
    // A start with nothing practised in it (the course complete, nothing due) is not a day done.
    const empty = startLesson({ ...emptyProgress(), next: TOTAL }, START)
    expect(finishDay(empty, START + MIN)).toBe(empty)
    p = resumeOrStart(p, START + 3 * 60 * MIN + 5 * MIN)
    expect(currentDay(p)).toBe(2)
    expect(p.started).toBe(START)
  })

  it('logs every graded answer for the memory model', () => {
    let p = introduce(startLesson(emptyProgress(), START), START)
    p = recordAnswer(p, 0, false, 'learning', START + MIN)
    p = recordAnswer(p, 0, true, 'learning', START + 2 * MIN)
    expect(p.reviews).toEqual([
      [0, START + MIN, 1],
      [0, START + 2 * MIN, 3],
    ])
  })
})
