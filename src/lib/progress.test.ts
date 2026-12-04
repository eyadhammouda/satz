import { describe, expect, it } from 'vitest'
import { COURSE_VERSION, currentDay, DAILY_NEW, dayFinished, dayOpen, emptyProgress, endLesson, FRESH_START, introduce, recordAnswer, startLesson, type Progress } from './lesson'
import { isBeforeFreshStart, migrateFromCourse1, parseProgress, type LegacyRow } from './progress'

describe('progress storage', () => {
  it('round trips a progress with an open lesson and history', () => {
    let p = startLesson(emptyProgress(), 0)
    p = introduce(p, 0)
    p = recordAnswer(p, 0, true, 'learning', 60_000)
    const withHistory = endLesson(startLesson(endLesson(p, 70_000), 80_000), 90_000)
    const open = startLesson(withHistory, 100_000)
    const copy = parseProgress(JSON.parse(JSON.stringify({ ...open, accepted: { 0: ['Ich bin da.'] } })))
    expect(copy).toEqual({ ...open, accepted: { 0: ['Ich bin da.'] } })
  })

  it('drops invalid cards and rejects other data', () => {
    const p = introduce(startLesson(emptyProgress(), 0), 0)
    const data = JSON.parse(JSON.stringify(p))
    data.cards['7'] = { due: 'soon' }
    data.cards.x = data.cards['0']
    expect(Object.keys(parseProgress(data).cards)).toEqual(['0'])
    expect(() => parseProgress({ version: 1, sentences: [] })).toThrow()
    expect(() => parseProgress(null)).toThrow()
  })
})

describe('moving from course 1', () => {
  // Course 1 positions 0 to 3: two are in the new course (at 10 and 4), two are not.
  const legacy: LegacyRow[] = [
    [10, 111, 'Das war ich.', 'That was me.'],
    [-1, 222, 'Du oder ich?', 'You or I?', ['Ihr oder ich?']],
    [4, 333, 'Sie ist hier.', "She's here."],
    [-1, 444, 'Ich will sie.', 'I want them.'],
  ]

  function course1(): Progress {
    let p = startLesson(emptyProgress(), 0)
    for (let i = 0; i < 4; i++) p = introduce(p, i * 1000)
    p = recordAnswer(p, 1, false, 'learning', 60_000)
    p = { ...endLesson(p, 70_000), accepted: { 1: ['Ich oder du?'] } }
    // Saved before course versions existed.
    const { course: _course, extra: _extra, ...old } = p
    return parseProgress(JSON.parse(JSON.stringify(old)))
  }

  it('reads progress saved before course versions as course 1', () => {
    expect(course1().course).toBe(1)
    expect(course1().extra).toEqual({})
  })

  it('keeps every learned sentence and its schedule', () => {
    const old = course1()
    const p = migrateFromCourse1(old, legacy)
    expect(p.course).toBe(COURSE_VERSION)
    expect(Object.keys(p.cards).map(Number).sort((a, b) => a - b)).toEqual([-2, -1, 4, 10])
    expect(p.cards[10]).toEqual(old.cards[0])
    expect(p.cards[4]).toEqual(old.cards[2])
    expect(p.cards[-1]).toEqual(old.cards[1])
    expect(p.extra[-1]).toEqual({ tatoebaId: 222, german: 'Du oder ich?', english: 'You or I?', alternatives: ['Ihr oder ich?'] })
    expect(p.extra[-2].german).toBe('Ich will sie.')
    expect(p.accepted[-1]).toEqual(['Ich oder du?'])
    expect(p.reviews).toEqual([[-1, 60_000, 1]])
    expect(p.history).toEqual(old.history)
    expect(p.next).toBe(0)
  })

  it('keeps an open lesson going, with its clock and its sentences at their new positions', () => {
    let open = startLesson(emptyProgress(), 0)
    for (let i = 0; i < 3; i++) open = introduce(open, i * 1000)
    open = recordAnswer(open, 0, true, 'learning', 60_000)
    open = recordAnswer(open, 1, false, 'learning', 61_000)
    open = { ...open, lesson: { ...open.lesson!, clock: { activeMs: 19 * 60_000, lastActive: 61_000 } } }
    const p = migrateFromCourse1({ ...open, course: 1 }, legacy)
    expect(p.lesson?.clock).toEqual({ activeMs: 19 * 60_000, lastActive: 61_000 })
    expect(p.lesson?.started).toBe(0)
    expect(p.lesson?.introduced).toEqual([10, -1, 4])
    expect(p.lesson?.firstTry).toEqual({ 10: true, [-1]: false })
    expect(p.history).toEqual([])
  })

  it('round trips migrated progress', () => {
    const p = migrateFromCourse1(course1(), legacy)
    expect(parseProgress(JSON.parse(JSON.stringify(p)))).toEqual(p)
  })
})

describe('sessions saved by the timed lessons', () => {
  it('keep their practice minutes and get a study day and a goal when they move over', () => {
    let open = startLesson(emptyProgress(), 0)
    open = introduce(open, 0)
    const old = { ...open.lesson!, clock: { activeMs: 19 * 60_000, lastActive: null } } as Record<string, unknown>
    delete old.day
    delete old.goal
    const p = migrateFromCourse1(parseProgress(JSON.parse(JSON.stringify({ ...open, lesson: old, course: 1 }))), [[0, 1, 'Das war ich.', 'That was me.']])
    expect(p.lesson!.clock.activeMs).toBe(19 * 60_000)
    expect(p.lesson!.day).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(p.lesson!.goal).toBe(DAILY_NEW)
  })
})

describe('days saved while they followed the clock', () => {
  const HOUR = 3_600_000
  const evening = FRESH_START + 2 * HOUR
  /** Progress as the clock-based version saved it: no daysDone, no done. */
  const saved = (history: { introduced: number }[], introduced: number, bonus = 0) => {
    const p = startLesson(emptyProgress(), evening + 24 * HOUR)
    const lesson = { ...p.lesson!, bonus, introduced: Array.from({ length: introduced }, (_, i) => 100 + i), clock: { activeMs: 95 * 60_000, lastActive: evening + 33 * HOUR } } as Record<string, unknown>
    delete lesson.done
    const data = { ...p, lesson, history: history.map((h, i) => ({ started: evening + i * 24 * HOUR, ended: evening + i * 24 * HOUR + HOUR, activeMs: HOUR, reviewed: 0, firstTryCorrect: 0, ...h })), savedAt: evening + 33 * HOUR } as Record<string, unknown>
    delete data.daysDone
    return parseProgress(JSON.parse(JSON.stringify(data)))
  }

  it('count the first day as done when it was begun one evening and finished the next night', () => {
    const p = saved([{ introduced: 15 }], DAILY_NEW)
    expect(p.daysDone).toBe(1)
    expect(p.lesson!.done).toBe(evening + 33 * HOUR)
    expect(dayFinished(p)).toBe(true)
    expect(currentDay(p)).toBe(1)
  })

  it('count a day as done when its goal was met, even if extra sentences added after it were left', () => {
    const p = saved([{ introduced: 15 }], DAILY_NEW + 3, 10)
    expect(p.daysDone).toBe(1)
    expect(dayFinished(p)).toBe(true)
  })

  it('keep a day that was not finished open, after the days that were', () => {
    const p = saved([{ introduced: DAILY_NEW }], 12)
    expect(p.daysDone).toBe(1)
    expect(dayOpen(p)).toBe(true)
    expect(currentDay(p)).toBe(2)
  })

  it('trust records that say whether their day was done, whatever its goal', () => {
    const p = saved([{ introduced: 22, goal: 22, done: true } as { introduced: number }, { introduced: 30, goal: 25 } as { introduced: number }], 5)
    expect(p.daysDone).toBe(2)
    expect(currentDay(p)).toBe(3)
  })

  it('keep minutes per day in the clock and the history, and drop ones that are not valid', () => {
    const p = saved([{ introduced: 15, byDay: { '2026-12-03': 60_000, junk: 5 } } as { introduced: number }], 5)
    expect(p.history[0].byDay).toBeUndefined()
    const withDays = { ...p, lesson: { ...p.lesson!, clock: { ...p.lesson!.clock, byDay: { '2026-12-04': 90_000 } } } }
    expect(parseProgress(JSON.parse(JSON.stringify(withDays))).lesson!.clock.byDay).toEqual({ '2026-12-04': 90_000 })
  })

  it('are counted once: progress that has its days keeps them', () => {
    const p = saved([{ introduced: 15 }], DAILY_NEW)
    expect(parseProgress(JSON.parse(JSON.stringify(p)))).toEqual(p)
    expect(parseProgress(JSON.parse(JSON.stringify({ ...p, daysDone: 7 }))).daysDone).toBe(7)
  })
})

describe('the fresh start', () => {
  it('marks progress with anything from before it, and nothing after it', () => {
    expect(isBeforeFreshStart(emptyProgress())).toBe(false)
    const before = introduce(startLesson(emptyProgress(), FRESH_START - 60_000), FRESH_START - 60_000)
    expect(isBeforeFreshStart(before)).toBe(true)
    const after = introduce(startLesson(emptyProgress(), FRESH_START + 60_000), FRESH_START + 60_000)
    expect(isBeforeFreshStart(after)).toBe(false)
  })
})
