# Satz

A private, single-user web app that teaches Austrian Standard German through sentences, on a one-year plan: day 1 is the first session, and the home screen counts "Day X of 365". The owner opens it, presses "Start today's practice" and studies. The app chooses every sentence; the learner adds nothing. Every sentence is written as it is written in Austria and read aloud by Peter (ElevenLabs library voice "Peter - Confident and Wise", a speaker from Linz), so what you read is what you hear. No dialect: the owner decided against it.

Live: https://satz-app.vercel.app (Vercel project `satz`, team `eyadsahers-projects`). Repo: https://github.com/eyadhammouda/satz (public).

## How it behaves

- **Home** (`src/screens/Home.tsx`): "Day X of 365", today's goal ("Today: 40 new sentences and N reviews", progress, or done), "Start today's practice" (or Continue, or "Practise more" once done), "Listening stories", stats (sentences learned, % of everyday spoken German understood from `public/sentences/coverage.json`, minutes today), the finish date at 40 a day, the memory model line, See progress, Export, Import, Sign out, and the credits.
- **Practice** (`src/screens/Lesson.tsx`): one session per study day. The header shows "N of goal new · M reviews".
  - **New sentence:** English, German with its new word underlined, a dictionary note, Peter twice a second apart. The learner says it aloud twice, then Next (Enter).
  - **Listen:** audio only. Show (Space) reveals the German and English; Missed (1) or Got it (2, Enter); say it once more.
  - **Speak:** the English only. "Hear Peter" (Space) plays and shows the German; Missed or Got it.
  - **New phrase:** an everyday expression with a note on when to use it (`public/sentences/phrases.json`). Three a day: the first new card of the day, then one after every 13 course sentences. They count toward the day's goal.
  - **Words on their own:** tapping the underlined new word, or pressing W, plays Peter saying just that word.
  - **Done:** "Today's goal is done" with the day's numbers. "10 more new sentences" adds `BONUS_NEW` to today's goal.
- **Listening stories** (`src/screens/Stories.tsx`, data in `src/lib/stories.ts`): short stories about Peter's life in Linz, each unlocked at a course level (sentences learned). "Today's story" is the first unheard unlocked one. Modes: Listen (no text), Read along, Repeat after Peter (a pause after each sentence). Heard ids are saved in `progress.stories`.
- **Today's conversation** (`src/lib/talk.ts`, a card on Home from day 30): the day's topic, a prompt to copy into ChatGPT or Claude voice mode (the learner's level, Austrian Standard German, the 15 newest words, no corrections until the learner says "Fertig", then the 3 most useful corrections), and Done, saved in `progress.talks`. 5 minutes from day 30, 10 from day 90, 15 from day 180; four stages of topics, each repeating within its stage because retelling builds fluency.
- **Progress** (`src/screens/Progress.tsx`, numbers from `src/lib/stats.ts`): unchanged.
- **The clock** (`src/lib/timer.ts`) only measures active minutes for the stats; it no longer ends a session.
- **Study day** (`src/lib/day.ts`): runs 04:00 to 04:00 local time. A new day closes the old session and opens a new one.

## Learning method (`src/lib/lesson.ts`, see `nextStep`)

Based on research into retrieval practice, the production effect, spacing and FSRS benchmarks. Constants are at the top of the file.
- **Daily goal:** `DAILY_NEW` (40) new sentences plus every due review, fixed when the session starts. `dailyGoal` lowers it when the due reviews alone would push the day past `DAY_BUDGET_MS` (170 minutes at 12 s per review and 75 s per new sentence), never below `MIN_DAILY_NEW`.
- **New sentences** are shown before they are tested, never guessed. Learning steps 1m, 10m and 1d (the next-day check), relearning 10m. At most `MAX_OPEN` (6) in their same-day steps at once.
- **Order:** due learning cards first, then due reviews by lowest FSRS retrievability, with new sentences mixed in after `WARMUP_REVIEWS` (5), one per `REVIEWS_BETWEEN_NEW` (3). Learn ahead up to 10 minutes rather than wait.
- **Review modes** (`modeFor`): listening for the first checks (reps up to 3), then speaking and listening alternate. Grading is the learner's own and binary: pass is FSRS Good, miss is Again. Scheduler `ts-fsrs`, retention 0.9, fuzz on.
- **Personal memory model:** every graded answer is logged in `progress.reviews`; after 200, and then every 300 more and at most weekly (`src/lib/model.ts`), `api/optimize.ts` fits the 21 FSRS parameters, kept only if they predict better than the defaults.
- **Simulation** (FSRS defaults, 12 s per review, 30 s per new sentence): 40 a day is about 80 minutes a day on average in the first 150 days, rising to about 110 to 130 by day 365, and finishes the course in about 359 days.
- `src/lib/check.ts` is left from the typed lessons and is not used by the practice flow.
- **Scheduler version:** the app stays on `ts-fsrs` 5 (FSRS-6, 21 weights) and `@open-spaced-repetition/binding` 0.5 on purpose. ts-fsrs 6 and binding 0.6 move to FSRS-7 (34 weights, a new card format without `elapsed_days`, an async scheduler, Node 24), so `.github/dependabot.yml` ignores them. Moving to FSRS-7 means replaying each card's review history into the new model, not a version bump.

## Data

- **Course (version 3):** `public/sentences/NNN.json`, chunks of 500, plus `index.json`. Each row is `[tatoebaId, german, english, author, newWord, alternatives?]`. Course 3 keeps course 2's sentences in the same order, so saved progress keeps its positions (`upgrade` in `useProgress.ts` turns 2 into 3), adapted to Austrian Standard German: Germany-only words replaced (Tüte Sackerl, Tomate Paradeiser, Januar Jänner, Treppe Stiege, Stuhl Sessel, Junge Bub, gucken schauen, Plätzchen Kekse), the Austrian perfect (ist gesessen), typos and three nonsense rows fixed, new words that were fragments of names fixed, dashes removed. It is built outside the repo by `~/projects/satz-audio/scripts/build_v3.py` into `course-v3.jsonl` and exported to `public/sentences/`. Course 2 itself came from `scripts/build-sentences.py` (Tatoeba, native authors, one new word per sentence by frequency). Changing the order is a new course version and needs a migration.
- **Audio:** every course sentence was recorded once on 2026-12-03 (ElevenLabs `eleven_v4`, voice `LHOUp1qVxeUvxAUA7vdm`, Creator plan, so commercial use is allowed). The masters (MP3, 128 kbps) are in `~/projects/satz-audio/masters`. `scripts/bundle.py` there packs them without re-encoding into bundles (one MP3 per 500 sentences, `stories-1` for the stories), uploaded as assets of the GitHub release `audio-1` of this repo. `public/audio/course-NNN.json` lists `[position, start, end]` byte ranges. `src/lib/audio.ts` fetches a clip's range through `/api/audio` and keeps it on the device (Cache Storage). Fallbacks: `/api/speak`, then the browser voice. The ElevenLabs plan ended on 2026-12-05 and the free plan cannot use library voices through the API, so new audio needs a paid month.
- **Phrases:** `public/sentences/phrases.json`, `[[german, english, note?]]`, 550 everyday expressions in Austrian Standard German written on 2026-12-03 (source and categories in `~/projects/satz-audio/phrasebook`). They live at positions from `PHRASE_BASE` (1,000,000) up, introduced in order, so `next` is untouched. Recordings in the `phrases-1` bundle, index `public/audio/phrases-1.json` (`[phrase number, start, end]`).
- **Single words:** every sentence's new word recorded on its own (text: the word as written in the sentence plus a full stop, `wordText` in `course.ts`), in `words-NNN` bundles with indexes `public/audio/words-NNN.json`.
- **Word notes:** `public/sentences/glosses.json`, `{ newWord: [base form with article, form, meaning] }`, from English Wiktionary via kaikki.org (CC BY-SA 4.0) by `scripts/build-glosses.py`, plus hand-written notes for the Austrian words.
- **Coverage:** `public/sentences/coverage.json`, `[[sentences learned, % of spoken German tokens known]]`, from the OpenSubtitles frequency list (names excluded, by dictionary word).
- **Stories:** `public/stories/stories.json`, `{ bundle, stories: [{ id, level, title, titleEn, sentences: [[german, english, start?, end?]] }] }`. Each story uses only words from course sentences before its level, checked by `~/projects/satz-audio/scripts/check_story.py`.
- **Migration from course 1:** `public/sentences/legacy-v1.json` and `migrateFromCourse1` in `progress.ts`, unchanged; it lands on the current course.
- **Progress:** localStorage key `satz.v2` (and the server copy, see `api/progress.ts`), type `Progress` in `lesson.ts`, parsed in `src/lib/progress.ts`. It holds the course version, cards keyed by course position (negative for extras), `next`, today's session (`day`, `goal`, `bonus`, `reviewed`), history, accepted answers, extras, the review log, the model, `started` (the first session of the year), `stories` and `talks`. Export and Import write and read this JSON.
- **Licence:** sentences are CC BY 2.0 FR, adapted. Keep the Tatoeba credit in the UI and README, and keep ids and authors in the data.

## Server (Vercel)

- `middleware.ts` locks everything behind a signed session cookie. Only `/login`, the icons and `/api/auth/*` are public.
- `api/auth/*` is Google OAuth with PKCE, state and nonce, using `jose` (HS256 session, 60 days). Only `ALLOWED_EMAIL` gets in.
- `api/audio.ts` serves one byte range of an audio bundle from the release (session required, a Range of at most 2 MB, and only a partial 206 answer is passed on). The CSP allows `media-src blob:` for the clips.
- `api/progress.ts` keeps the progress on the server (GET returns it or 204; PUT saves it): gzipped JSON in the private Blob store `satz-progress` (fra1, token `BLOB_READ_WRITE_TOKEN`, connected by the Vercel CLI). It refuses (409) a copy whose `savedAt` is older than the saved one, and also writes `progress/daily/YYYY-MM-DD.json.gz` as a backup. The client (`src/lib/sync.ts`, wired in `useProgress.ts`) stamps `savedAt` on every change, pulls once at start and keeps the newer copy, and pushes after a session ends, when the page is hidden, and at most every 15 minutes, which keeps within the Hobby limit of 2,000 uploads a month.
- `api/optimize.ts` fits FSRS parameters to the posted review log (session required, 200 to 100,000 reviews).
- `api/speak.ts` is the old live ElevenLabs voice, now only a fallback.
- Environment variables (production): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `ALLOWED_EMAIL`, `SESSION_SECRET`, `ELEVENLABS_API_KEY`, `BLOB_READ_WRITE_TOKEN`. None are in the repo; never commit secrets or the owner's email. The ElevenLabs key is also in 1Password (`op://Employee/ElevenLabs-Satz/credential`, used through `~/.config/op-secrets/elevenlabs.env`).

## Stack and commands

- Vite, React 19, TypeScript, Tailwind 4, shadcn/ui (radix), lucide icons, sonner. No router or state library.
- `npm run dev`, `npm test` (Vitest: lib, api, middleware), `npm run test:e2e` (Playwright on a production build, with a fake clock), `npm run lint` (oxlint), `npm run build`, `npm run screenshots` (README images, needs Node 22 and cutaway in `~/.cutaway`).
- Local Playwright: the cached Chromium may not match the Playwright version. Set `PW_CHROMIUM_PATH` to a Chromium binary under `~/Library/Caches/ms-playwright`.

## Working rules for this repo

- Design: quiet, Apple-like. One narrow column (560px max), system font, neutral greys, destructive red only for errors. Motion follows Emil Kowalski's rules: short ease-out, press scale, nothing on keyboard actions.
- No em or en dashes anywhere (code, docs, UI, commits).
- No co-author trailers on commits. Commit as `116634909+eyadhammouda@users.noreply.github.com`, never the work email.
- `main` is protected: work on a branch, open a PR, and merge (squash) once CI is green, then deploy (`vercel deploy --prod`). The owner wants this done without asking. Vercel is not linked to GitHub, so deploys are manual.
- npm on this machine goes through a company Artifactory. `package-lock.json` must only contain `https://registry.npmjs.org/` URLs, and CI fails otherwise. After installing, fix any new `resolved` lines by hand.
