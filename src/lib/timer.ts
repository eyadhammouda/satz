import { studyDay } from './day'

/** Without a key press, click or tap for this long, the clock stops at the last activity. */
export const IDLE_MS = 2 * 60_000

/**
 * Counts active practice time for the stats. Time only accrues between activity pings that are
 * close together, so leaving the tab, walking away or closing the laptop does not count.
 */
export interface Clock {
  /** Active milliseconds counted so far. */
  activeMs: number
  /** Time of the last activity, or null while paused. */
  lastActive: number | null
  /**
   * Active milliseconds per study day, so a day of practice that runs past midnight or over several evenings is
   * counted on the days it happened. Clocks saved before have none; their time belongs to the day they started.
   */
  byDay?: Record<string, number>
}

export const newClock = (): Clock => ({ activeMs: 0, lastActive: null })

/** Records activity at `now`. A gap longer than IDLE_MS is not counted. */
export function ping(clock: Clock, now: number): Clock {
  if (clock.lastActive === null) return { ...clock, lastActive: now }
  const gap = Math.max(0, now - clock.lastActive)
  if (gap === 0 || gap > IDLE_MS) return { ...clock, lastActive: now }
  const day = studyDay(now)
  return { activeMs: clock.activeMs + gap, lastActive: now, byDay: { ...clock.byDay, [day]: (clock.byDay?.[day] ?? 0) + gap } }
}

/** Stops the clock at `now`, counting the time since the last activity if it was recent. */
export function pause(clock: Clock, now: number): Clock {
  return { ...ping(clock, now), lastActive: null }
}

/** Active time as of `now`, without changing the clock. Idle time beyond IDLE_MS is not shown. */
export function elapsed(clock: Clock, now: number): number {
  if (clock.lastActive === null) return clock.activeMs
  const gap = Math.max(0, now - clock.lastActive)
  return clock.activeMs + Math.min(gap, IDLE_MS)
}

export const isIdle = (clock: Clock, now: number) => clock.lastActive !== null && now - clock.lastActive > IDLE_MS
