import { gunzipSync, gzipSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'

// 2026-12-20 18:00 local time, after the fresh start.
const START = new Date(2026, 11, 20, 18, 0)
const MIN = 60_000
const DAY = 86_400_000
/** The home screen's main button: "Start day 3", "Continue day 3". */
const START_DAY = /^(Start|Continue) day \d+$/
/** The heading when a day's goal is done: "Day 3 is done". */
const DAY_DONE = /^Day \d+ is done$/

/** Fails the test on any console warning or error. */
function watchConsole(page: Page) {
  const problems: string[] = []
  page.on('console', (msg) => {
    if (msg.type() === 'warning' || msg.type() === 'error') problems.push(msg.text())
  })
  page.on('pageerror', (err) => problems.push(err.message))
  return problems
}

const STORIES = {
  bundle: 'stories-1',
  stories: [
    { id: 's-first', level: 0, title: 'Das ist Peter', titleEn: 'This is Peter', sentences: [['Das ist Peter.', 'This is Peter.'], ['Er ist hier.', 'He is here.']] },
    { id: 's-later', level: 500, title: 'Später', titleEn: 'Later', sentences: [['Später.', 'Later.']] },
  ],
}

/**
 * Records what would be read aloud, instead of playing it. The preview server has no API, so the app's
 * stored recordings are routed away (no clips) and a stand-in for Audio "plays" each sentence at once.
 */
async function fakeVoice(page: Page, phrases: unknown[] = []) {
  await page.route('**/audio/*.json', (route) => route.fulfill({ json: [] }))
  // No saved copy on the server unless a test says so; saves are accepted and dropped.
  await page.route('**/api/progress', (route) => route.fulfill({ status: 204 }))
  await page.route('**/sentences/phrases.json', (route) => route.fulfill({ json: phrases }))
  await page.route('**/stories/stories.json', (route) => route.fulfill({ json: STORIES }))
  await page.addInitScript(() => {
    const played: string[] = []
    class FakeAudio extends EventTarget {
      constructor(public src: string) {
        super()
      }
      play() {
        played.push(new URL(this.src, location.href).searchParams.get('text') ?? '')
        setTimeout(() => this.dispatchEvent(new Event('ended')), 0)
        return Promise.resolve()
      }
      pause() {}
    }
    Object.assign(window, { played, Audio: FakeAudio })
  })
}

const played = (page: Page) => page.evaluate(() => (window as unknown as { played: string[] }).played)
const progress = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('satz.v2') ?? 'null'))
const label = (page: Page) => page.locator('main > p').first()
const german = (page: Page) => page.locator('main p[lang="de"]').first()

async function open(page: Page, at = START) {
  await fakeVoice(page)
  await page.clock.install({ time: at })
  await page.goto('/')
  await expect(page.getByRole('button', { name: START_DAY })).toBeEnabled()
}

/** Seeds saved progress before the app loads. */
async function seed(page: Page, data: unknown) {
  await page.addInitScript((json) => {
    if (!sessionStorage.getItem('seeded')) {
      localStorage.setItem('satz.v2', json)
      sessionStorage.setItem('seeded', '1')
    }
  }, JSON.stringify(data))
}

const reviewCard = (reps: number, at: number) => ({
  due: at - MIN,
  stability: 5,
  difficulty: 5,
  elapsed_days: 3,
  scheduled_days: 3,
  learning_steps: 0,
  reps,
  lapses: 0,
  state: 2,
  last_review: at - 3 * DAY,
  introduced: at - 5 * DAY,
})

/** What is on screen now: the card's label, its German if shown, and whether it waits for a grade. */
async function cardKey(page: Page) {
  if (await page.getByRole('heading', { name: DAY_DONE }).isVisible()) return 'done'
  const l = (await label(page).textContent()) ?? ''
  const g = (await german(page).count()) ? ((await german(page).textContent()) ?? '') : ''
  const grading = await page.getByRole('button', { name: /Knew it|Said it/ }).isVisible()
  return `${l}|${g}|${grading}|${(await played(page)).length}`
}

/** Waits for a new sentence on screen, then moves past it. */
async function next(page: Page) {
  await expect(label(page)).toHaveText('New sentence')
  const before = await cardKey(page)
  await page.keyboard.press('Enter')
  await expect.poll(() => cardKey(page)).not.toBe(before)
}

/**
 * Answers whatever is on screen: past a new sentence, through a short pause, or show and grade a check.
 * Grading clicks, because keys briefly wait after an answer shows itself; the keys have their own tests.
 */
async function answer(page: Page, pass = true) {
  await expect(label(page)).toBeVisible()
  const text = await label(page).textContent()
  if (text === 'New sentence') {
    await next(page)
    return 'intro'
  }
  if (text === 'Short pause') {
    await page.clock.fastForward(MIN)
    await expect(label(page)).not.toHaveText('Short pause')
    return 'pause'
  }
  const knew = page.getByRole('button', { name: /Knew it|Said it/ })
  if (!(await knew.isVisible())) {
    await page.keyboard.press('Enter')
    await expect(knew).toBeVisible()
  }
  const before = await cardKey(page)
  await (pass ? knew : page.getByRole('button', { name: /Didn't know|Not yet/ })).click()
  await expect.poll(() => cardKey(page)).not.toBe(before)
  return 'test'
}

test('home shows the day of the year, the goal and the stories', async ({ page }) => {
  await open(page)
  await expect(page.getByRole('heading', { name: 'Day 1 of 365' })).toBeVisible()
  await expect(page.getByText('Today: 40 new sentences')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Listening stories' })).toBeVisible()
  await expect(page.getByRole('tab')).toHaveCount(0)
  // The AI conversation only starts on day 30.
  await expect(page.getByText("Today's conversation")).toHaveCount(0)
  for (const name of ['See progress', 'Export', 'Import', 'Sign out']) await expect(page.getByRole('button', { name })).toBeVisible()
  // The credits are on the progress page, not here.
  await expect(page.getByText(/Tatoeba/)).toHaveCount(0)
})

test('a new sentence plays twice, then about a minute later it is checked by listening', async ({ page }) => {
  const problems = watchConsole(page)
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  await expect(label(page)).toHaveText('New sentence')
  const first = (await german(page).textContent())!
  await expect.poll(() => played(page)).toEqual([first])
  await page.clock.fastForward(1000)
  await expect.poll(() => played(page)).toEqual([first, first])
  await expect(german(page).locator('.underline')).toBeVisible()

  await next(page)
  await page.clock.fastForward(MIN)
  await next(page)
  await expect(label(page)).toHaveText('Quick check')
  await expect(page.getByText('What does it mean?')).toBeVisible()
  await expect.poll(async () => (await played(page)).at(-1)).toBe(first)
  // Space plays the sentence again, Enter shows the answer, Enter again is "Knew it".
  const plays = (await played(page)).length
  await page.keyboard.press('Space')
  await expect.poll(async () => (await played(page)).length).toBe(plays + 1)
  await expect(german(page)).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(german(page)).toHaveText(first)
  await page.keyboard.press('Enter')
  await expect(label(page)).not.toHaveText('Quick check')
  expect((await progress(page)).reviews.at(-1)).toEqual([0, expect.any(Number), 3])
  await expect(page.getByRole('status')).toContainText('of 40 new')
  expect(problems).toEqual([])
})

test('a listening check shows its answer by itself a few seconds after Peter finishes', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  const first = (await german(page).textContent())!
  await next(page)
  await page.clock.fastForward(MIN)
  await next(page)
  await expect(label(page)).toHaveText('Quick check')
  await expect.poll(async () => (await played(page)).at(-1)).toBe(first)
  const knew = page.getByRole('button', { name: 'Knew it' })
  await expect(knew).toBeHidden()
  await page.clock.fastForward(3_100)
  await expect(knew).toBeVisible()
  await expect(german(page)).toHaveText(first)
  // An Enter pressed just as the answer appears was meant for "Show", so it does not count as "Knew it".
  await page.keyboard.press('Enter')
  await expect(knew).toBeVisible()
  await page.clock.fastForward(1_000)
  await page.keyboard.press('Enter')
  await expect(knew).toBeHidden()
  expect((await progress(page)).reviews).toHaveLength(1)
})

test('a listening check waits for Enter when the audio could not play', async ({ page }) => {
  await fakeVoice(page)
  // The browser blocks the audio, as iOS can.
  await page.addInitScript(() => {
    class Blocked extends EventTarget {
      constructor(public src: string) {
        super()
      }
      play() {
        return Promise.reject(new DOMException('blocked', 'NotAllowedError'))
      }
      pause() {}
    }
    Object.assign(window, { Audio: Blocked })
  })
  await page.clock.install({ time: START })
  await page.goto('/')
  await page.getByRole('button', { name: START_DAY }).click()
  await expect(label(page)).toHaveText('New sentence')
  await page.keyboard.press('Enter')
  await page.clock.fastForward(MIN)
  await expect(label(page)).toHaveText('New sentence')
  await page.keyboard.press('Enter')
  await expect(label(page)).toHaveText('Quick check')
  await page.clock.fastForward(5_000)
  await expect(page.getByRole('button', { name: 'Knew it' })).toBeHidden()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Knew it' })).toBeVisible()
})

test('a sentence just seen is never checked at once: a short pause comes first', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  // Ten new sentences in a few seconds, faster than any of them can be checked.
  for (let i = 0; i < 10; i++) await next(page)
  await expect(label(page)).toHaveText('Short pause')
  await expect(page.getByRole('timer')).toContainText(/Next check in 0:\d\d/)
  // Enter out of habit does not skip it.
  await page.keyboard.press('Enter')
  await expect(label(page)).toHaveText('Short pause')
  await page.getByRole('button', { name: 'Check now' }).click()
  await expect(label(page)).toHaveText('Quick check')
  // Without "Check now", the pause ends by itself once the minute is up.
  await answer(page)
  await expect(label(page)).toHaveText(/Short pause|Quick check/)
  if ((await label(page).textContent()) === 'Short pause') {
    await page.clock.fastForward(MIN)
    await expect(label(page)).toHaveText('Quick check')
  }
})

test('an everyday phrase opens the day, with its note, and the course carries on after it', async ({ page }) => {
  await fakeVoice(page, [['Servus!', 'Hi! / Bye!', 'Informal, with people you say du to.'], ['Passt schon.', "It's fine."]])
  await page.clock.install({ time: START })
  await page.goto('/')
  await page.getByRole('button', { name: START_DAY }).click()
  await expect(label(page)).toHaveText('New phrase')
  await expect(german(page)).toHaveText('Servus!')
  await expect(page.getByText('Informal, with people you say du to.')).toBeVisible()
  await expect.poll(() => played(page)).toEqual(['Servus!'])
  await page.keyboard.press('Enter')
  await expect(label(page)).toHaveText('New sentence')
  const p = await progress(page)
  expect(Object.keys(p.cards)).toEqual(['1000000'])
  expect(p.next).toBe(0)
})

test('the underlined new word plays on its own', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  const word = german(page).getByRole('button')
  await expect(word).toBeVisible()
  const text = (await word.textContent())!
  await word.click()
  await expect.poll(async () => (await played(page)).at(-1)).toBe(`${text}.`)
})

test('a missed sentence comes back within minutes', async ({ page }) => {
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  const first = (await german(page).textContent())!
  await next(page)
  await page.clock.fastForward(MIN)
  await next(page)
  await expect(label(page)).toHaveText('Quick check')
  await page.keyboard.press('Enter')
  await page.keyboard.press('1')
  await expect(label(page)).not.toHaveText('Quick check')
  const before = (await played(page)).filter((t) => t === first).length
  for (let i = 0; i < 12; i++) {
    await page.clock.fastForward(MIN)
    await answer(page)
    if ((await played(page)).filter((t) => t === first).length > before) break
  }
  expect((await played(page)).filter((t) => t === first).length).toBeGreaterThan(before)
})

test('a whole first day: 40 new sentences, each checked, then the goal is done', async ({ page }) => {
  test.setTimeout(240_000)
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  let intros = 0
  let tests = 0
  for (let i = 0; i < 400; i++) {
    if (await page.getByRole('heading', { name: DAY_DONE }).isVisible()) break
    const did = await answer(page)
    if (did === 'intro') intros++
    if (did === 'test') tests++
  }
  await expect(page.getByRole('heading', { name: DAY_DONE })).toBeVisible()
  expect(intros).toBe(40)
  expect(tests).toBe(80)
  await expect(page.getByRole('heading', { name: 'Day 1 is done' })).toBeVisible()
  await expect(page.locator('dd').first()).toHaveText('40')

  await page.getByRole('button', { name: '10 more new sentences' }).click()
  await expect(label(page)).toHaveText('New sentence')
  await page.getByRole('button', { name: 'Close' }).click()
  // Day 1 stays done. The next start, whenever it comes, begins day 2.
  await expect(page.getByRole('heading', { name: 'Day 1 of 365' })).toBeVisible()
  await expect(page.getByText('Done. Day 2 begins whenever you start it.')).toBeVisible()
  await page.getByRole('button', { name: 'Start day 2' }).click()
  await expect(label(page)).toHaveText('New sentence')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('heading', { name: 'Day 2 of 365' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Continue day 2' })).toBeVisible()
})

test('a day lasts until its goal is done: two evenings later it is still day 1', async ({ page }) => {
  await fakeVoice(page)
  const at = START.getTime()
  await page.clock.install({ time: at + 2 * DAY })
  const cards = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [i, { ...reviewCard(2, at), due: at + 5 * DAY, introduced: at + i * MIN }]))
  const lesson = { started: at, day: '2026-12-20', clock: { activeMs: 12 * MIN, lastActive: at + 12 * MIN }, introduced: Object.keys(cards).map(Number), firstTry: {}, passes: {}, sinceNew: 0, reviewed: 0, goal: 40, bonus: 0, done: null }
  await seed(page, { version: 2, course: 3, next: 10, cards, lesson, history: [], accepted: {}, extra: {}, reviews: [], started: at, daysDone: 0, stories: [] })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Day 1 of 365' })).toBeVisible()
  await expect(page.getByText('10 of 40 new sentences done')).toBeVisible()
  await page.getByRole('button', { name: 'Continue day 1' }).click()
  await expect(page.getByRole('status')).toContainText('10 of 40 new')
})

test('progress from when days followed the clock: a first day finished after midnight is day 1, done', async ({ page }) => {
  await fakeVoice(page)
  const at = START.getTime()
  // Begun one evening (15 new sentences), finished the next night at 01:00 (40 more), then saved by the old version.
  const done = at + DAY + 7 * 60 * MIN
  await page.clock.install({ time: done + 18 * 60 * MIN })
  const cards = Object.fromEntries(Array.from({ length: 55 }, (_, i) => [i, { ...reviewCard(2, at), due: done + DAY, introduced: at + i * MIN }]))
  const lesson = { started: at + DAY, day: '2026-12-21', clock: { activeMs: 95 * MIN, lastActive: done }, introduced: Array.from({ length: 40 }, (_, i) => 15 + i), firstTry: {}, passes: {}, sinceNew: 0, reviewed: 80, goal: 40, bonus: 0 }
  const history = [{ started: at, ended: at + 40 * MIN, activeMs: 35 * MIN, introduced: 15, reviewed: 30, firstTryCorrect: 25 }]
  await seed(page, { version: 2, course: 3, next: 55, cards, lesson, history, accepted: {}, extra: {}, reviews: [], started: at, stories: [] })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Day 1 of 365' })).toBeVisible()
  await expect(page.getByText('Done. Day 2 begins whenever you start it.')).toBeVisible()
  await page.getByRole('button', { name: 'Start day 2' }).click()
  await expect(page.getByRole('status')).toContainText('0 of 40 new')
  await page.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('heading', { name: 'Day 2 of 365' })).toBeVisible()
  expect((await progress(page)).daysDone).toBe(1)
})

test("the next day opens with yesterday's sentences, checked by listening", async ({ page }) => {
  await fakeVoice(page)
  await page.clock.install({ time: START })
  const at = START.getTime()
  await seed(page, { version: 2, course: 3, next: 3, cards: { 0: reviewCard(3, at), 1: reviewCard(3, at), 2: reviewCard(3, at) }, lesson: null, history: [], accepted: {}, extra: {}, reviews: [], started: at - 5 * DAY, daysDone: 5, stories: [] })
  await page.goto('/')
  // Day 5 is done; day 6 begins with the next start.
  await expect(page.getByRole('heading', { name: 'Day 5 of 365' })).toBeVisible()
  await page.getByRole('button', { name: 'Start day 6' }).click()
  await expect(page.getByRole('status')).toContainText('0 of 40 new · 3 reviews')
  for (let i = 0; i < 3; i++) {
    await expect(label(page)).toHaveText('Review')
    await expect(page.getByRole('button', { name: 'Play again' })).toBeVisible()
    await answer(page)
  }
  await expect(label(page)).toHaveText('New sentence')
})

test('a speaking review shows the English, then plays the German', async ({ page }) => {
  await fakeVoice(page)
  await page.clock.install({ time: START })
  const at = START.getTime()
  await seed(page, { version: 2, course: 3, next: 1, cards: { 0: reviewCard(4, at) }, lesson: null, history: [], accepted: {}, extra: {}, reviews: [], started: at - 9 * DAY, stories: [] })
  await page.goto('/')
  const [first, english] = await page.evaluate(async () => (await (await fetch('/sentences/000.json')).json())[0] as [number, string, string])
    .then((row) => [row[1], row[2]])
  await page.getByRole('button', { name: START_DAY }).click()
  await expect(label(page)).toHaveText('Say it in German')
  await expect(page.getByText(english, { exact: true })).toBeVisible()
  await expect(german(page)).toHaveCount(0)
  await page.getByRole('button', { name: /Hear Peter/ }).click()
  await expect(german(page)).toHaveText(first)
  await expect.poll(async () => (await played(page)).at(-1)).toBe(first)
  await page.getByRole('button', { name: /Knew it|Said it/ }).click()
  await expect(label(page)).toHaveText('New sentence')
})

test('progress from course 2 keeps every sentence and its schedule on course 3', async ({ page }) => {
  await fakeVoice(page)
  await page.clock.install({ time: START })
  const at = START.getTime()
  await seed(page, { version: 2, course: 2, next: 2, cards: { 0: reviewCard(3, at + DAY), 1: reviewCard(3, at + DAY) }, lesson: null, history: [], accepted: {}, extra: {}, reviews: [] })
  await page.goto('/')
  await expect(page.locator('dd').first()).toHaveText('2')
  const p = await progress(page)
  expect(p.course).toBe(3)
  expect(Object.keys(p.cards)).toEqual(['0', '1'])
  expect(p.cards[0].due).toBe(at + DAY - MIN)
})

test('progress from the first course moves over, keeping every learned sentence', async ({ page }) => {
  await fakeVoice(page)
  await page.clock.install({ time: START })
  const legacy = await (await page.request.get('/sentences/legacy-v1.json')).json()
  const card = { due: START.getTime() + DAY, stability: 3, difficulty: 5, elapsed_days: 0, scheduled_days: 1, learning_steps: 0, reps: 2, lapses: 0, state: 2, last_review: START.getTime() - MIN, introduced: START.getTime() - 20 * MIN }
  await seed(page, {
    version: 2,
    next: 2,
    cards: { 0: card, 1: card },
    lesson: { started: START.getTime() - 25 * MIN, clock: { activeMs: 19 * MIN, lastActive: null }, introduced: [0, 1], firstTry: { 0: true, 1: true }, passes: {}, sinceNew: 0 },
    history: [],
    accepted: {},
  })
  // Opened the next morning: the first day is not done, so it carries on.
  await page.clock.setSystemTime(START.getTime() + 15 * 3_600_000)
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Continue day 1' })).toBeVisible()
  await expect(page.locator('dd').first()).toHaveText('2')
  const p = await progress(page)
  expect(p.course).toBe(3)
  const keys = Object.keys(p.cards).map(Number)
  // Each kept sentence sits at its new position, or as an extra if the new course does not have it.
  for (const [i, row] of legacy.slice(0, 2).entries()) {
    const target = row[0] >= 0 ? row[0] : keys.find((k) => k < 0 && p.extra[k].tatoebaId === row[1])
    expect(keys, `course 1 sentence ${i}`).toContain(target)
  }
})

test('progress from before the fresh start is set aside, so the year begins at day 1', async ({ page }) => {
  await fakeVoice(page)
  await page.clock.install({ time: START })
  const old = new Date(2026, 9, 10, 18, 0).getTime()
  const card = { ...reviewCard(3, old), introduced: old }
  await seed(page, { version: 2, course: 2, next: 2, cards: { 0: card, 1: card }, lesson: null, history: [], accepted: {}, extra: {}, reviews: [[0, old, 3]] })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Day 1 of 365' })).toBeVisible()
  await expect(page.locator('dd').first()).toHaveText('0')
  const p = await progress(page)
  expect(Object.keys(p.cards)).toHaveLength(0)
  expect(p.next).toBe(0)
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('satz.v2.before-fresh-start') ?? 'null'))
  expect(Object.keys(kept.cards)).toHaveLength(2)
})

test('from day 30, home offers a daily AI conversation with a prompt to copy', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'])
  await fakeVoice(page)
  // Day 41 is done; its conversation is still on offer until day 42 starts.
  const now = new Date(2027, 0, 20, 18, 0)
  await page.clock.install({ time: now })
  const at = now.getTime()
  const card = { ...reviewCard(3, at + DAY), introduced: at - DAY }
  await seed(page, { version: 2, course: 3, next: 3, cards: { 0: card, 1: card, 2: card }, lesson: null, history: [], accepted: {}, extra: {}, reviews: [], started: at - 40 * DAY, daysDone: 41, stories: [] })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Day 41 of 365' })).toBeVisible()
  await expect(page.getByText("Today's conversation · 5 minutes")).toBeVisible()
  await page.getByRole('button', { name: 'Copy prompt' }).click()
  await expect(page.getByText('Prompt copied')).toBeVisible()
  const prompt = await page.evaluate(() => navigator.clipboard.readText())
  expect(prompt).toContain("Today's topic:")
  expect(prompt).toContain('about 5 minutes')
  await page.getByRole('button', { name: 'Done', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Done today' })).toBeDisabled()
  expect((await progress(page)).talks).toEqual(['41'])
})

test('a new word shows its dictionary note', async ({ page }) => {
  await open(page)
  const [word, note] = await page.evaluate(async () => {
    const rows = await (await fetch('/sentences/000.json')).json()
    const glosses = await (await fetch('/sentences/glosses.json')).json()
    return [rows[0][4], glosses[rows[0][4]]] as [string, [string, string, string]]
  })
  expect(note, `a note for ${word}`).toBeTruthy()
  await page.getByRole('button', { name: START_DAY }).click()
  await expect(page.getByText(`: ${note[2]}`, { exact: false })).toBeVisible()
})

test('the progress page shows sentences learned, minutes and the memory model', async ({ page }) => {
  const problems = watchConsole(page)
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  await next(page)
  await next(page)
  await page.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'See progress' }).click()
  await expect(page.getByRole('heading', { name: 'Progress' })).toBeVisible()
  await expect(page.locator('dd').first()).toHaveText('2')
  await expect(page.getByRole('img', { name: /Minutes studied/ })).toBeVisible()
  await expect(page.getByText('Your memory model')).toBeVisible()
  await expect(page.getByText(/After 200 answers \(0 so far\)/)).toBeVisible()
  // The credits live here, at the bottom.
  await expect(page.getByRole('link', { name: 'Tatoeba' })).toBeVisible()
  await expect(page.getByText(/Voice by ElevenLabs/)).toBeVisible()
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('button', { name: START_DAY })).toBeVisible()
  expect(problems).toEqual([])
})

test('after enough answers, reviews are tuned to a fitted model', async ({ page }) => {
  await fakeVoice(page)
  await page.clock.install({ time: START })
  // The preview server has no /api/optimize, so answer it here.
  let posted: { reviews: unknown[] } | null = null
  await page.route('**/api/optimize', async (route) => {
    posted = route.request().postDataJSON()
    await route.fulfill({ json: { parameters: Array.from({ length: 21 }, (_, i) => [0.2, 1.2, 3, 16, 7, 0.5, 1.6, 0.01, 1.5, 0.15, 1, 1.9, 0.11, 0.3, 2.3, 0.2, 3, 0.5, 0.6, 0.2, 0.1][i]), logLoss: 0.3, defaultLogLoss: 0.4, reviews: 250 } })
  })
  // Answers from the last few hours, after the fresh start.
  const reviews = Array.from({ length: 250 }, (_, i) => [i % 50, START.getTime() - (250 - i) * 60_000, i % 7 === 0 ? 1 : 3])
  await page.addInitScript((data) => localStorage.setItem('satz.v2', data), JSON.stringify({ version: 2, course: 3, next: 0, cards: {}, lesson: null, history: [], accepted: {}, extra: {}, reviews }))
  await page.goto('/')
  await expect.poll(() => progress(page).then((p) => p.model?.reviews)).toBe(250)
  await page.getByRole('button', { name: 'See progress' }).click()
  await expect(page.getByText(/Fitted to your 250 answers/)).toBeVisible()
  await expect(page.getByText(/25% better than the average learner model/)).toBeVisible()
  expect(posted!.reviews).toHaveLength(250)
  expect((await progress(page)).model.parameters).toHaveLength(21)
})

test('progress survives reload, and export then import restores it', async ({ page, browser }) => {
  await open(page)
  await page.getByRole('button', { name: START_DAY }).click()
  await next(page)
  await next(page)
  await page.getByRole('button', { name: 'Close' }).click()
  await page.reload()
  await expect(page.locator('dd').first()).toHaveText('2')
  const original = await progress(page)

  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toBe('satz-progress-2026-12-20.json')
  const path = test.info().outputPath('progress.json')
  await download.saveAs(path)

  const fresh = await browser.newContext()
  const other = await fresh.newPage()
  await fakeVoice(other)
  await other.clock.install({ time: START })
  await other.goto('/')
  const chooserPromise = other.waitForEvent('filechooser')
  await other.getByRole('button', { name: 'Import' }).click()
  await (await chooserPromise).setFiles(path)
  await expect(other.getByText('Progress restored')).toBeVisible()
  await expect(other.locator('dd').first()).toHaveText('2')
  // An import is a change on that device, so only its save time differs.
  expect({ ...(await progress(other)), savedAt: 0 }).toEqual({ ...original, savedAt: 0 })
  await fresh.close()
})

test('listening stories unlock with progress and play in repeat mode', async ({ page }) => {
  const problems = watchConsole(page)
  await open(page)
  await page.getByRole('button', { name: 'Listening stories' }).click()
  await expect(page.getByRole('heading', { name: 'Listening stories' })).toBeVisible()
  await expect(page.getByRole('button', { name: /Später/ })).toBeDisabled()
  await page.getByRole('button', { name: /Today's story/ }).click()
  await expect(page.getByRole('heading', { name: 'Das ist Peter' })).toBeVisible()
  await page.getByRole('button', { name: 'Repeat after Peter' }).click()
  await expect.poll(async () => (await played(page)).at(-1)).toBe('Das ist Peter.')
  await page.clock.fastForward(5000)
  await expect.poll(async () => (await played(page)).at(-1)).toBe('Er ist hier.')
  await page.clock.fastForward(5000)
  await expect(page.getByRole('button', { name: 'Listen' })).toBeVisible()
  await expect.poll(async () => (await progress(page)).stories).toEqual(['s-first'])
  expect(problems).toEqual([])
})

test('a newer copy on the server replaces the older progress on this device', async ({ page }) => {
  await fakeVoice(page)
  await page.clock.install({ time: START })
  const at = START.getTime()
  const card = reviewCard(3, at + DAY)
  const base = { version: 2, course: 3, lesson: null, history: [], accepted: {}, extra: {}, reviews: [], started: at - DAY, stories: [] }
  await seed(page, { ...base, next: 1, cards: { 0: card }, savedAt: at - 60 * MIN })
  const remote = { ...base, next: 5, cards: { 0: card, 1: card, 2: card, 3: card, 4: card }, savedAt: at - MIN }
  await page.route('**/api/progress', (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 200, contentType: 'application/gzip', body: gzipSync(JSON.stringify(remote)) })
      : route.fulfill({ status: 204 }),
  )
  await page.goto('/')
  await expect(page.locator('dd').first()).toHaveText('5')
  expect(Object.keys((await progress(page)).cards)).toHaveLength(5)
})

test('leaving the app saves the progress to the server, compressed', async ({ page }) => {
  await open(page)
  const saves: Buffer[] = []
  await page.route('**/api/progress', (route) => {
    if (route.request().method() === 'PUT') saves.push(route.request().postDataBuffer()!)
    return route.fulfill({ status: 204 })
  })
  await page.getByRole('button', { name: START_DAY }).click()
  await next(page)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const cardsIn = (b: Buffer) => Object.keys(JSON.parse(gunzipSync(b).toString('utf8')).cards).length
  await expect.poll(() => saves.map(cardsIn).at(-1)).toBe(1)
  expect(JSON.parse(gunzipSync(saves.at(-1)!).toString('utf8')).savedAt).toBeGreaterThan(0)
})

test('usable at 360px wide in dark mode', async ({ page }) => {
  const problems = watchConsole(page)
  await page.setViewportSize({ width: 360, height: 740 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await open(page)
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(bg).not.toBe('rgb(255, 255, 255)')
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(await overflow()).toBeLessThanOrEqual(0)
  await page.getByRole('button', { name: START_DAY }).click()
  await next(page)
  await page.clock.fastForward(MIN)
  await next(page)
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: /Knew it|Said it/ })).toBeVisible()
  expect(await overflow()).toBeLessThanOrEqual(0)
  const height = await page.getByRole('button', { name: /Knew it|Said it/ }).evaluate((el) => el.getBoundingClientRect().height)
  expect(height).toBeGreaterThanOrEqual(44)
  expect(problems).toEqual([])
})
