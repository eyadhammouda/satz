import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useNow, type CourseState } from '@/hooks/useProgress'
import { coverageAt, ensureLoaded, getSentence, loadCoverage, type Coverage } from '@/lib/course'
import { studyDay } from '@/lib/day'
import { CHALLENGE_DAYS, challengeDay, DAILY_NEW, dayPlan, emptyProgress, isPhrase, type Progress } from '@/lib/lesson'
import { MIN_REVIEWS } from '@/lib/model'
import { exportProgress, readProgressFile } from '@/lib/progress'
import { talkFor, talkPrompt } from '@/lib/talk'

interface Props {
  state: CourseState | null
  failed: boolean
  onStart: () => void
  onImport: (progress: Progress) => Promise<void>
  onShowProgress: () => void
  onShowStories: () => void
  onTalkDone: (day: string) => void
}

export default function Home({ state, failed, onStart, onImport, onShowProgress, onShowStories, onTalkDone }: Props) {
  const now = useNow(30_000)
  const fileRef = useRef<HTMLInputElement>(null)
  const [coverage, setCoverage] = useState<Coverage>([])
  useEffect(() => {
    let cancelled = false
    void loadCoverage().then((c) => {
      if (!cancelled) setCoverage(c)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const progress = state?.progress ?? emptyProgress()
  const total = state?.total ?? null
  const learned = Object.keys(progress.cards).filter((k) => !isPhrase(Number(k))).length
  const today = studyDay(now)
  const plan = dayPlan(progress, now)
  const day = challengeDay(progress, now)
  const openToday = progress.lesson?.day === today
  const goalMet = plan.newToday >= plan.goal && plan.dueReviews === 0
  const finished = total !== null && progress.next >= total && plan.dueReviews === 0
  const todays = [
    ...progress.history,
    ...(progress.lesson ? [{ started: progress.lesson.started, activeMs: progress.lesson.clock.activeMs }] : []),
  ].filter((h) => studyDay(h.started) === today)
  const minutesToday = Math.round(todays.reduce((sum, h) => sum + h.activeMs, 0) / 60_000)
  const understood = coverageAt(coverage, learned)
  const remaining = total === null ? 0 : Math.max(0, total - learned)
  const finishOn = new Date(now + Math.ceil(remaining / DAILY_NEW) * 86_400_000)

  const importFile = async (file: File) => {
    try {
      await onImport(await readProgressFile(file))
      toast('Progress restored')
    } catch {
      toast('This file is not Satz progress')
    }
  }

  return (
    <section className="flex flex-1 flex-col items-center pt-[10vh] text-center">
      <p className="text-[13px] font-medium tracking-wide text-muted-foreground uppercase">Satz</p>
      <h1 className="mt-2 text-[40px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
        Day {Math.min(day, CHALLENGE_DAYS)} of {CHALLENGE_DAYS}
      </h1>
      <p className="mt-3 max-w-[340px] text-[15px] text-muted-foreground">
        {finished
          ? 'You have learned every sentence. Reviews keep them fresh.'
          : goalMet
            ? "Today's goal is done. See you tomorrow."
            : openToday && plan.newToday > 0
              ? `${plan.newToday} of ${plan.goal} new sentences done${plan.dueReviews > 0 ? `, ${plan.dueReviews} ${plan.dueReviews === 1 ? 'review' : 'reviews'} left` : ''}`
              : `Today: ${plan.goal} new sentences${plan.dueReviews > 0 ? ` and ${plan.dueReviews} ${plan.dueReviews === 1 ? 'review' : 'reviews'}` : ''}`}
      </p>

      <div className="mt-10 flex w-full max-w-[280px] flex-col gap-3">
        <Button size="lg" onClick={onStart} disabled={total === null}>
          {goalMet ? 'Practise more' : openToday ? "Continue today's practice" : "Start today's practice"}
        </Button>
        <Button size="lg" variant="secondary" onClick={onShowStories} disabled={!state}>
          Listening stories
        </Button>
      </div>

      {total === null && (
        <p className="mt-4 text-[13px] text-muted-foreground">{failed ? 'Could not load the sentences. Reload to try again.' : 'Loading sentences'}</p>
      )}
      {state && <TalkCard progress={progress} day={day} today={today} onDone={() => onTalkDone(today)} />}
      {day <= 3 && !goalMet && (
        <p className="mt-6 max-w-[340px] text-[13px] text-muted-foreground">
          New sentences come first: listen, read, say each one twice. Quick checks follow: Peter says a sentence you just
          saw, and you answer honestly whether you knew what it means. The app tells you when the day is done.
        </p>
      )}

      <dl className="mt-12 flex gap-10 tabular-nums">
        <Stat label="Sentences" value={String(learned)} />
        <Stat label="Words understood" value={understood === null ? '·' : `${understood}%`} />
        <Stat label="Minutes today" value={String(minutesToday)} />
      </dl>
      {learned > 0 && remaining > 0 && (
        <p className="mt-6 max-w-[320px] text-[13px] text-muted-foreground">
          At {DAILY_NEW} a day you finish the course on {finishOn.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.
        </p>
      )}

      <p className="mt-6 max-w-[320px] text-[13px] text-muted-foreground">{memoryLine(progress)}</p>
      <Button variant="ghost" size="sm" className="mt-2 text-muted-foreground" disabled={!state} onClick={onShowProgress}>
        See progress
      </Button>

      <div className="mt-auto flex justify-center gap-2 pt-12">
        <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={!state} onClick={() => exportProgress(progress, today)}>
          Export
        </Button>
        <Button variant="ghost" size="sm" className="text-muted-foreground" disabled={!state} onClick={() => fileRef.current?.click()}>
          Import
        </Button>
        <form method="post" action="/api/auth/logout">
          <Button type="submit" variant="ghost" size="sm" className="text-muted-foreground">
            Sign out
          </Button>
        </form>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="hidden"
          aria-hidden
          tabIndex={-1}
          onChange={(e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (file) void importFile(file)
          }}
        />
      </div>
      <p className="mt-3 max-w-[360px] text-[11px] text-muted-foreground/70">
        Sentences from{' '}
        <a href="https://tatoeba.org" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          Tatoeba
        </a>
        , CC BY 2.0 FR, adapted to Austrian German. Word notes from{' '}
        <a href="https://en.wiktionary.org" target="_blank" rel="noreferrer" className="underline underline-offset-2">
          Wiktionary
        </a>
        , CC BY-SA 4.0. Voice by ElevenLabs.
      </p>
    </section>
  )
}

/** Today's conversation with an AI voice partner, from day TALK_FROM_DAY: the topic, the prompt to copy, and Done. */
function TalkCard({ progress, day, today, onDone }: { progress: Progress; day: number; today: string; onDone: () => void }) {
  const talk = talkFor(day)
  const topic = talk?.topic[0]
  const [words, setWords] = useState<string[]>([])
  const next = progress.next
  // The words learned most recently, loaded ahead so copying happens right in the tap (Safari requires that).
  useEffect(() => {
    if (!topic) return
    let cancelled = false
    const positions = Array.from({ length: Math.min(15, next) }, (_, i) => next - 1 - i)
    void ensureLoaded(positions)
      .then(() => {
        if (!cancelled) setWords([...new Set(positions.flatMap((i) => getSentence(i)?.newWord || []))])
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [topic, next])
  if (!talk) return null
  const done = progress.talks.includes(today)
  const copy = () => {
    navigator.clipboard.writeText(talkPrompt(talk, words)).then(
      () => toast('Prompt copied. Paste it into ChatGPT or Claude in voice mode, then talk.'),
      () => toast('Could not copy the prompt'),
    )
  }
  return (
    <section className="mt-8 w-full max-w-[340px] rounded-2xl bg-secondary p-5 text-left">
      <p className="text-[13px] text-muted-foreground">Today's conversation · {talk.minutes} minutes</p>
      <p lang="de" className="mt-1 text-[17px] font-semibold">
        {talk.topic[0]}
      </p>
      <p className="text-[13px] text-muted-foreground">{talk.topic[1]}</p>
      <p className="mt-3 text-[13px] text-muted-foreground">
        Copy the prompt, open ChatGPT or Claude in voice mode, paste it and talk. Say "Fertig" at the end for your feedback.
      </p>
      <div className="mt-4 flex gap-2">
        <Button size="sm" onClick={copy}>
          Copy the prompt
        </Button>
        <Button size="sm" variant="ghost" disabled={done} onClick={onDone}>
          {done ? 'Done today' : 'Done'}
        </Button>
      </div>
    </section>
  )
}

/** One quiet line about the memory model that times the reviews. */
function memoryLine(progress: Progress): string {
  const answers = progress.reviews.length
  const m = progress.model
  if (!m) {
    return answers < MIN_REVIEWS
      ? `Reviews will be tuned to your memory after ${MIN_REVIEWS} answers. ${answers} so far.`
      : 'Tuning reviews to your memory.'
  }
  const better = Math.max(0, Math.round((1 - m.logLoss / m.defaultLogLoss) * 100))
  return `Reviews are tuned to your memory, from ${m.reviews} answers${better > 0 ? `, ${better}% more accurate than the default` : ''}.`
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse items-center">
      <dt className="mt-1 text-[13px] text-muted-foreground">{label}</dt>
      <dd className="text-[28px] leading-none font-semibold tracking-[-0.02em]">{value}</dd>
    </div>
  )
}
