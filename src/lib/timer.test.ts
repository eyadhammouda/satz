import { describe, expect, it } from 'vitest'
import { elapsed, IDLE_MS, isIdle, newClock, pause, ping } from './timer'

describe('practice clock', () => {
  it('counts time between close activity', () => {
    let c = ping(newClock(), 0)
    c = ping(c, 30_000)
    c = ping(c, 90_000)
    expect(c.activeMs).toBe(90_000)
    expect(elapsed(c, 90_000)).toBe(90_000)
  })

  it('does not count a long gap', () => {
    let c = ping(newClock(), 0)
    c = ping(c, 60_000)
    c = ping(c, 60_000 + IDLE_MS + 1)
    expect(c.activeMs).toBe(60_000)
  })

  it('shows at most IDLE_MS of trailing time and reports idle after that', () => {
    const c = ping(ping(newClock(), 0), 10_000)
    expect(elapsed(c, 10_000 + 30_000)).toBe(40_000)
    expect(elapsed(c, 10_000 + IDLE_MS * 5)).toBe(10_000 + IDLE_MS)
    expect(isIdle(c, 10_000 + IDLE_MS - 1)).toBe(false)
    expect(isIdle(c, 10_000 + IDLE_MS + 1)).toBe(true)
  })

  it('counts active time on the study day it happened, with the day turning at 04:00', () => {
    const evening = new Date(2026, 11, 4, 23, 50).getTime()
    let c = ping(newClock(), evening)
    // Ten minutes up to 00:00, then ten more up to 00:10: all of it the evening's study day.
    for (let t = 60_000; t <= 20 * 60_000; t += 60_000) c = ping(c, evening + t)
    expect(c.byDay).toEqual({ '2026-12-04': 20 * 60_000 })
    // The next evening is the next study day.
    const next = new Date(2026, 11, 5, 20, 0).getTime()
    c = ping(ping(c, next), next + 60_000)
    expect(c.byDay).toEqual({ '2026-12-04': 20 * 60_000, '2026-12-05': 60_000 })
    expect(c.activeMs).toBe(21 * 60_000)
  })

  it('pauses and resumes without counting the break', () => {
    let c = ping(newClock(), 0)
    c = pause(c, 20_000)
    expect(c.lastActive).toBeNull()
    expect(elapsed(c, 10 * 60_000)).toBe(20_000)
    c = ping(c, 10 * 60_000)
    c = ping(c, 10 * 60_000 + 5_000)
    expect(c.activeMs).toBe(25_000)
  })
})
