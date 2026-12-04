import { useEffect, useRef, useState } from 'react'
import { ChartLine, Check, Copy, Download, LogOut, Upload } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useNow, type CourseState } from '@/hooks/useProgress'
import { coverageAt, ensureLoaded, getSentence, loadCoverage, type Coverage } from '@/lib/course'
import { studyDay } from '@/lib/day'
import { CHALLENGE_DAYS, currentDay, dayFinished, dayOpen, dayPlan, emptyProgress, isPhrase, type Progress } from '@/lib/lesson'
import { exportProgress, readProgressFile } from '@/lib/progress'
import { talkFor, talkPrompt } from '@/lib/talk'

/** Every block on the home screen shares this width, so their edges line up. */
const COLUMN = 'w-full max-w-[360px]'
/** A white button on the grey conversation card. */
const CARD_BUTTON = 'bg-background text-foreground shadow-xs hover:bg-background/70 dark:bg-white/10 dark:hover:bg-white/15'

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
  // Days follow the learner, not the clock: the day in progress, or the one just finished until the next start.
  const day = currentDay(progress)
  const open = dayOpen(progress)
  const done = dayFinished(progress)
  const courseDone = total !== null && progress.next >= total && plan.dueReviews === 0
  // Minutes of the day in progress, or of the day just finished.
  const minutesMs = progress.lesson ? progress.lesson.clock.activeMs : done ? (progress.history.at(-1)?.activeMs ?? 0) : 0
  const minutes = Math.round(minutesMs / 60_000)
  const understood = coverageAt(coverage, learned)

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
      <p className="flex items-center gap-2.5 text-[19px] font-semibold tracking-[-0.01em]">
        <img src="/favicon.svg" alt="" className="size-8" />
        Satz
      </p>
      <h1 className="mt-6 text-[44px] leading-none font-semibold tracking-[-0.03em] tabular-nums">
        Day {Math.min(day, CHALLENGE_DAYS)} of {CHALLENGE_DAYS}
      </h1>
      <p className="mt-4 max-w-[360px] text-[17px] text-muted-foreground">
        {courseDone
          ? 'You have learned every sentence. Reviews keep them fresh.'
          : done
            ? `Done. Day ${day + 1} begins whenever you start it.`
            : open && plan.newToday > 0
              ? `${plan.newToday} of ${plan.goal} new sentences done${plan.dueReviews > 0 ? `, ${plan.dueReviews} ${plan.dueReviews === 1 ? 'review' : 'reviews'} left` : ''}`
              : `Today: ${plan.goal} new sentences${plan.dueReviews > 0 ? ` and ${plan.dueReviews} ${plan.dueReviews === 1 ? 'review' : 'reviews'}` : ''}`}
      </p>

      <div className={`mt-10 flex flex-col gap-3 ${COLUMN}`}>
        <Button size="lg" onClick={onStart} disabled={total === null}>
          {done ? `Start day ${day + 1}` : open ? `Continue day ${day}` : `Start day ${day}`}
        </Button>
        <Button size="lg" variant="secondary" onClick={onShowStories} disabled={!state}>
          Listening stories
        </Button>
      </div>

      {total === null && (
        <p className="mt-4 text-[15px] text-muted-foreground">{failed ? 'Could not load the sentences. Reload to try again.' : 'Loading sentences'}</p>
      )}
      {state && <TalkCard progress={progress} day={day} onDone={() => onTalkDone(String(day))} />}

      <dl className={`mt-12 grid grid-cols-3 gap-4 tabular-nums ${COLUMN}`}>
        <Stat label="Sentences" value={String(learned)} />
        <Stat label="Understood" value={understood === null ? '·' : `${understood}%`} />
        <Stat label="Minutes today" value={String(minutes)} />
      </dl>
      <Button
        variant="ghost"
        size="lg"
        className={`mt-10 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-400 dark:hover:bg-emerald-950 dark:hover:text-emerald-300 ${COLUMN}`}
        disabled={!state}
        onClick={onShowProgress}
      >
        <ChartLine />
        See progress
      </Button>

      <div className={`mt-auto grid grid-cols-3 gap-2 pt-12 ${COLUMN}`}>
        <Button variant="ghost" size="sm" disabled={!state} onClick={() => exportProgress(progress, today)}>
          <Download />
          Export
        </Button>
        <Button variant="ghost" size="sm" disabled={!state} onClick={() => fileRef.current?.click()}>
          <Upload />
          Import
        </Button>
        <form method="post" action="/api/auth/logout" className="grid">
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            className="text-red-600 hover:bg-red-50 hover:text-red-700 dark:text-red-400 dark:hover:bg-red-950/50 dark:hover:text-red-300"
          >
            <LogOut />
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
    </section>
  )
}

/** Today's conversation with an AI voice partner, from day TALK_FROM_DAY: the topic, the prompt to copy, and Done. */
function TalkCard({ progress, day, onDone }: { progress: Progress; day: number; onDone: () => void }) {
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
  const done = progress.talks.includes(String(day))
  const copy = () => {
    navigator.clipboard.writeText(talkPrompt(talk, words)).then(
      () => toast('Prompt copied. Paste it into ChatGPT or Claude in voice mode, then talk.'),
      () => toast('Could not copy the prompt'),
    )
  }
  return (
    <section className={`mt-8 rounded-2xl bg-secondary p-5 text-left ${COLUMN}`}>
      <p className="text-[15px] text-muted-foreground">Today's conversation · {talk.minutes} minutes</p>
      <p lang="de" className="mt-1 text-[19px] font-semibold">
        {talk.topic[0]}
      </p>
      <p className="text-[15px] text-muted-foreground">{talk.topic[1]}</p>
      <p className="mt-3 text-[15px] text-muted-foreground">
        Copy the prompt, open ChatGPT or Claude in voice mode, paste it and talk. Say "Fertig" at the end for your feedback.
      </p>
      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button className={CARD_BUTTON} onClick={copy}>
          <Copy />
          Copy prompt
        </Button>
        <Button className={CARD_BUTTON} disabled={done} onClick={onDone}>
          <Check />
          {done ? 'Done today' : 'Done'}
        </Button>
      </div>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse items-center justify-end">
      <dt className="mt-1 text-[15px] text-balance text-muted-foreground">{label}</dt>
      <dd className="text-[32px] leading-none font-semibold tracking-[-0.02em]">{value}</dd>
    </div>
  )
}
