// Writes the README screenshots to docs/, light and dark, all on the macOS Sonoma wallpaper:
// three desktop shots in a Safari window (home, a new sentence, a listening review) and three iPhones side by side
// (home, a speaking review, the listening stories).
// The framing is cutaway's (https://github.com/half144/cutaway): its frame command for the windows,
// and its phone drawing for the row of phones.
// Needs cutaway in ~/.cutaway (or CUTAWAY_DIR) and Node 22. Run with: npm run screenshots
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from '@playwright/test'
import { build, preview } from 'vite'

const CUTAWAY_DIR = process.env.CUTAWAY_DIR ?? join(homedir(), '.cutaway')
const cutaway = (path) => import(pathToFileURL(join(CUTAWAY_DIR, path)).href)
const { createCanvas, loadImage } = await cutaway('node_modules/@napi-rs/canvas/index.js')
const { backgrounds } = await cutaway('src/render/wallpapers.mjs')
const { createDeviceFrame, deviceLayout, drawDeviceBody, drawScreen } = await cutaway('src/render/device.mjs')
const { mobileDevice } = await cutaway('src/plan.mjs')

const PORT = 4175
const NOW = new Date(2027, 0, 21, 18, 0)
const URL = 'https://satz-app.vercel.app'
const WALLPAPER = 'sonoma'
const PHONE = mobileDevice('iPhone 15 Pro')
// The page between the iPhone's status bar and home indicator.
const PHONE_VIEWPORT = {
  width: PHONE.screen.width,
  height: PHONE.screen.height - PHONE.insets.top - PHONE.insets.bottom,
}

// A learner on day 50 of the year: 1,980 sentences learned. `due` maps positions due now to their review count,
// which decides the review mode (an odd count above 3 listens, an even one speaks).
const DAY = 86_400_000
const LEARNED = 1980
const card = (due, reps) => ({
  due,
  stability: 8,
  difficulty: 5,
  elapsed_days: 3,
  scheduled_days: 8,
  learning_steps: 0,
  reps,
  lapses: 0,
  state: 2,
  last_review: NOW.getTime() - 3 * DAY,
  introduced: NOW.getTime() - 30 * DAY,
})
// `lesson`: day 50 in progress with this many new sentences so far, or null for day 49 just done.
const progress = (due = {}, lesson = null) =>
  JSON.stringify({
    version: 2,
    course: 3,
    next: LEARNED,
    cards: Object.fromEntries(
      Array.from({ length: LEARNED }, (_, i) => [i, due[i] ? card(NOW.getTime() - 60_000, due[i]) : card(NOW.getTime() + ((i % 20) + 1) * DAY, 6)]),
    ),
    lesson:
      lesson === null
        ? null
        : {
            started: NOW.getTime() - 30 * 60_000,
            day: '2027-01-21',
            clock: { activeMs: 26 * 60_000, lastActive: NOW.getTime() - 60_000 },
            introduced: Array.from({ length: lesson }, (_, k) => LEARNED - lesson + k),
            firstTry: {},
            passes: {},
            sinceNew: 0,
            reviewed: lesson,
            goal: 40,
            bonus: 0,
            done: null,
          },
    history: [],
    accepted: {},
    extra: {},
    reviews: [],
    model: null,
    started: NOW.getTime() - 49 * DAY,
    daysDone: 49,
    stories: [],
    savedAt: NOW.getTime() - 3_600_000,
  })

const start = (page) => page.getByRole('button', { name: /^(Start|Continue) day \d+$/ }).click()
const screens = {
  // Day 50 under way: 12 of the day's 40 new sentences done, and its reviews still due.
  home: { progress: progress(Object.fromEntries(Array.from({ length: 28 }, (_, k) => [LEARNED - 40 + k, 5])), 12), show: async () => {} },
  // Nothing due, so the next new sentence comes at once: "Dieser Sessel gefällt mir." with its Austrian word.
  intro: {
    progress: progress(),
    show: async (page) => {
      await start(page)
      await page.getByText('New sentence').waitFor()
    },
  },
  // A listening review, after "Show".
  review: {
    progress: progress({ 1968: 5 }),
    show: async (page) => {
      await start(page)
      await page.getByText('What does it mean?').waitFor()
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: /Knew it/ }).waitFor()
    },
  },
  // A speaking review: the English, waiting for the learner to say it.
  speak: {
    progress: progress({ 1879: 4 }),
    show: async (page) => {
      await start(page)
      await page.getByRole('button', { name: /Hear Peter/ }).waitFor()
    },
  },
  stories: {
    progress: progress(),
    show: async (page) => {
      await page.getByRole('button', { name: 'Listening stories' }).click()
      await page.getByText("Today's story").waitFor()
    },
  },
}

async function screenshot(browser, { scheme, phone, screen }) {
  const context = await browser.newContext({
    colorScheme: scheme,
    ...(phone
      ? { viewport: PHONE_VIEWPORT, deviceScaleFactor: 3, isMobile: true, hasTouch: true }
      : { viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 }),
  })
  const page = await context.newPage()
  await page.clock.install({ time: NOW })
  await page.addInitScript((data) => localStorage.setItem('satz.v2', data), screens[screen].progress)
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () => Promise.resolve()
  })
  // The preview server has no API, and the day's phrase would come before the sentence shown.
  await page.route('**/api/**', (route) => route.fulfill({ status: 204 }))
  await page.route('**/sentences/phrases.json', (route) => route.fulfill({ json: [] }))
  await page.goto(`http://localhost:${PORT}`)
  await page.getByRole('button', { name: /^(Start|Continue) day \d+$/ }).waitFor({ state: 'visible' })
  await page.waitForFunction(() => !document.querySelector('button[disabled]'))
  await screens[screen].show(page)
  await page.waitForTimeout(300)
  const png = await page.screenshot()
  await context.close()
  return png
}

// A Safari window on the wallpaper, by cutaway's frame command.
function frameWindow(input, output) {
  execFileSync(
    process.execPath,
    [join(CUTAWAY_DIR, 'src/cli.mjs'), 'frame', input, '--output', output, '--url', URL, '--preset', WALLPAPER],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  )
}

// Phones side by side on one wallpaper, each drawn like cutaway's single phone.
async function phoneRow(pngs, output) {
  const layout = deviceLayout(PHONE, PHONE_VIEWPORT)
  const scale = 2
  const phoneWidth = layout.body.width * scale
  const phoneHeight = layout.body.height * scale
  const gap = Math.round(phoneWidth * 0.14)
  const border = Math.round(phoneHeight * 0.07)
  const width = pngs.length * phoneWidth + (pngs.length - 1) * gap + border * 2
  const height = phoneHeight + border * 2

  const canvas = createCanvas(width, height)
  const context = canvas.getContext('2d')
  const wallpaper = await loadImage(await readFile(backgrounds[WALLPAPER]))
  const cover = Math.max(width / wallpaper.width, height / wallpaper.height)
  context.drawImage(
    wallpaper,
    (width - wallpaper.width * cover) / 2,
    (height - wallpaper.height * cover) / 2,
    wallpaper.width * cover,
    wallpaper.height * cover,
  )

  for (const [i, png] of pngs.entries()) {
    const x = border + i * (phoneWidth + gap)
    const { window, frame } = createDeviceFrame(phoneWidth, phoneHeight, PHONE_VIEWPORT, 0, layout)
    const shift = (box) => ({ ...box, x: box.x + x, y: box.y + border })
    const placed = shift(window)
    // A soft shadow under each phone, like cutaway's.
    context.save()
    context.shadowColor = '#00000059'
    context.shadowBlur = phoneHeight * 0.03
    context.shadowOffsetY = phoneHeight * 0.015
    context.fillStyle = '#000'
    context.beginPath()
    context.roundRect(placed.x, placed.y, placed.width, placed.height, placed.radius)
    context.fill()
    context.restore()
    drawDeviceBody(context, placed, layout)
    drawScreen(context, {
      source: await loadImage(png),
      frame: { ...shift(frame), screen: shift(frame.screen) },
      device: layout,
    })
  }
  await writeFile(output, await canvas.encode('png'))
}

await build({ logLevel: 'warn' })
const server = await preview({ preview: { port: PORT, strictPort: true }, logLevel: 'warn' })
const browser = await chromium.launch(
  process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
)
const raw = await mkdtemp(join(tmpdir(), 'satz-shots-'))
try {
  for (const scheme of ['light', 'dark']) {
    for (const screen of ['home', 'intro', 'review']) {
      const input = join(raw, `${screen}-${scheme}.png`)
      await writeFile(input, await screenshot(browser, { scheme, phone: false, screen }))
      frameWindow(input, `docs/desktop-${screen}-${scheme}.png`)
    }
    const phones = []
    for (const screen of ['home', 'speak', 'stories']) phones.push(await screenshot(browser, { scheme, phone: true, screen }))
    await phoneRow(phones, `docs/phones-${scheme}.png`)
  }
} finally {
  await browser.close()
  await new Promise((resolve) => server.httpServer.close(resolve))
  await rm(raw, { recursive: true, force: true })
}
console.log('Wrote 3 desktop shots and a row of phones to docs/, light and dark')
