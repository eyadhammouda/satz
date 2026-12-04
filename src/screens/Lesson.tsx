import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { CircleCheck, Play, X } from 'lucide-react'
import { ListenButton } from '@/components/ListenButton'
import { Button } from '@/components/ui/button'
import { useNow } from '@/hooks/useProgress'
import { useVoice } from '@/hooks/useGermanVoice'
import { prefetch } from '@/lib/audio'
import { ensureLoaded, getSentence, loadGlosses, loadPhrases, wordText, type CourseSentence, type Gloss } from '@/lib/course'
import {
  addBonus,
  BONUS_NEW,
  currentDay,
  dayPlan,
  endLesson,
  finishDay,
  introduce,
  isPhrase,
  nextStep,
  recordAnswer,
  summarise,
  type LessonRecord,
  type Progress,
  type Step,
} from '@/lib/lesson'
import { pause, ping } from '@/lib/timer'

/** question: the learner listens (or reads the English) and thinks. answer: the sentence is shown and graded. */
type Phase = 'question' | 'answer'

/** Thinking time after Peter finishes a listening check, before the answer shows itself. */
export const AUTO_SHOW_MS = 3000
/** Right after the answer shows itself, keys wait this long, so an Enter meant for "Show" does not count as "Knew it". */
const KEY_GUARD_MS = 500

interface Props {
  progress: Progress
  total: number
  setProgress: (update: (p: Progress) => Progress) => void
  onClose: () => void
}

export default function Lesson({ progress, total, setProgress, onClose }: Props) {
  const now = useNow(1000)
  const voice = useVoice()
  const [step, setStep] = useState<Step | null>(null)
  const [round, setRound] = useState(0)
  const [phase, setPhase] = useState<Phase>('question')
  const [summary, setSummary] = useState<LessonRecord | null>(null)
  const [loadError, setLoadError] = useState(false)
  // Bumped to ask for the next card again, for example after a failed load.
  const [attempt, setAttempt] = useState(0)
  const [glosses, setGlosses] = useState<Record<string, Gloss>>({})
  const primaryRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let cancelled = false
    void loadGlosses().then((g) => {
      if (!cancelled) setGlosses(g)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const sentence: CourseSentence | undefined = step && step.kind !== 'done' ? getSentence(step.index) : undefined
  const plan = dayPlan(progress, now)

  // Picks the next card, but only between cards: a card in progress is never interrupted.
  const choose = useEffectEvent(async () => {
    const phrases = await loadPhrases()
    const current = progress
    const at = Date.now()
    const next = nextStep(current, total, at, phrases)
    if (next.kind === 'done') {
      if (current.lesson) setSummary(summarise(current.lesson, at))
      // The day's goal is done: the next start begins the next day, whenever that is.
      setProgress((p) => finishDay(p, at))
      setStep(next)
      return
    }
    try {
      const ahead = [next.index, next.index + 1, next.index + 2, current.next, current.next + 1]
      await ensureLoaded(ahead)
      prefetch(ahead.flatMap((i) => getSentence(i)?.german ?? []))
      setLoadError(false)
    } catch {
      setLoadError(true)
      return
    }
    setStep(next)
    setPhase('question')
    setRound((r) => r + 1)
  })

  useEffect(() => {
    if (step === null) void choose()
  }, [step, attempt])

  const advance = () => setStep(null)

  // A new sentence is read twice, a second apart. A listening card is read once. A speaking card waits.
  const playCard = useEffectEvent(() => {
    if (!sentence || !voice) return
    if (step?.kind === 'intro') voice.speak(sentence.german, 2)
    else if (step?.kind === 'test' && step.mode === 'listen') voice.speak(sentence.german)
  })
  useEffect(() => {
    playCard()
  }, [round])

  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true })
  }, [round, phase, step])

  // Activity keeps the practice clock running. Leaving the tab pauses it.
  const touch = useEffectEvent(() => {
    setProgress((p) => (p.lesson ? { ...p, lesson: { ...p.lesson, clock: ping(p.lesson.clock, Date.now()) } } : p))
  })
  const stop = useEffectEvent(() => {
    setProgress((p) => (p.lesson ? { ...p, lesson: { ...p.lesson, clock: pause(p.lesson.clock, Date.now()) } } : p))
  })
  useEffect(() => {
    let last = 0
    const onActivity = () => {
      if (Date.now() - last < 5_000) return
      last = Date.now()
      touch()
    }
    const onVisibility = () => (document.hidden ? stop() : touch())
    window.addEventListener('keydown', onActivity)
    window.addEventListener('pointerdown', onActivity)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', stop)
    return () => {
      window.removeEventListener('keydown', onActivity)
      window.removeEventListener('pointerdown', onActivity)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', stop)
      stop()
    }
  }, [])

  const playWord = (s: CourseSentence) => {
    const text = wordText(s)
    if (text) voice?.speak(text)
  }

  const next = () => {
    if (step?.kind !== 'intro') return
    const index = step.index
    setProgress((p) => introduce(p, Date.now(), index))
    advance()
  }

  const reveal = () => {
    if (step?.kind !== 'test' || !sentence || phase !== 'question') return
    setPhase('answer')
    if (voice && step.mode === 'speak') voice.speak(sentence.german)
  }

  const checkNow = () => {
    if (step?.kind !== 'wait') return
    setStep({ kind: 'test', index: step.index, reason: 'learning', mode: 'listen' })
    setPhase('question')
    setRound((r) => r + 1)
  }

  // A pause ends by itself once the next check is ready.
  useEffect(() => {
    if (step?.kind !== 'wait') return
    const timer = setTimeout(() => setStep(null), Math.max(0, step.until - Date.now()))
    return () => clearTimeout(timer)
  }, [step])

  // A listening check shows its answer AUTO_SHOW_MS after Peter has read it to the end: only a reading heard during
  // this card counts, and none if the audio could not play. Enter still shows it at once.
  const heardBefore = useRef(0)
  const markCard = useEffectEvent(() => {
    heardBefore.current = voice?.heard?.count ?? 0
  })
  useEffect(() => {
    markCard()
  }, [round])
  const autoShownAt = useRef(0)
  const autoShow = useEffectEvent(() => {
    autoShownAt.current = Date.now()
    reveal()
  })
  const german = sentence?.german
  const heardCount = voice?.heard?.count ?? 0
  const heardText = voice?.heard?.text
  useEffect(() => {
    if (step?.kind !== 'test' || step.mode !== 'listen' || phase !== 'question' || !german) return
    if (voice?.playing != null || heardText !== german || heardCount <= heardBefore.current) return
    const timer = setTimeout(() => autoShow(), AUTO_SHOW_MS)
    return () => clearTimeout(timer)
  }, [voice?.playing, heardCount, heardText, phase, step, german])

  const grade = (pass: boolean) => {
    if (step?.kind !== 'test' || phase !== 'answer') return
    const at = Date.now()
    setProgress((p) => recordAnswer(p, step.index, pass, step.reason, at))
    advance()
  }

  const close = () => {
    setProgress((p) => {
      if (!p.lesson || !(summary || step?.kind === 'done')) return p
      // A start with nothing to practise (the course is complete and nothing is due) leaves no record.
      return p.lesson.introduced.length > 0 || p.lesson.reviewed > 0 ? endLesson(p, Date.now()) : { ...p, lesson: null }
    })
    onClose()
  }

  const more = () => {
    setProgress((p) => addBonus(p))
    setSummary(null)
    advance()
  }

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (!step || step.kind === 'done') return
    const key = event.key
    // Enter does nothing during a pause: pressing it out of habit would bring back the instant check.
    if (step.kind === 'wait') return
    if (!sentence) return
    if (step.kind === 'intro') {
      if (key === 'Enter') {
        event.preventDefault()
        next()
      } else if (key === 'w' || key === 'W') {
        event.preventDefault()
        playWord(sentence)
      } else if (key === ' ') {
        event.preventDefault()
        voice?.speak(sentence.german, 2)
      }
      return
    }
    if (phase === 'question') {
      if (key === 'Enter') {
        event.preventDefault()
        reveal()
      } else if (key === ' ') {
        event.preventDefault()
        // Space plays the sentence again; on a speaking card that would give the answer away.
        if (step.mode === 'listen') voice?.speak(sentence.german)
      }
      return
    }
    if (Date.now() - autoShownAt.current < KEY_GUARD_MS) {
      event.preventDefault()
      return
    }
    if (key === '1') {
      event.preventDefault()
      grade(false)
    } else if (key === '2' || key === 'Enter') {
      event.preventDefault()
      grade(true)
    } else if (key === ' ') {
      event.preventDefault()
      voice?.speak(sentence.german)
    }
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyDown(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  const goalShare = plan.goal > 0 ? Math.min(1, plan.newToday / plan.goal) : 1

  return (
    <div className="mx-auto flex min-h-dvh w-full max-w-[560px] flex-col px-6 pt-[max(env(safe-area-inset-top),1.25rem)] pb-[max(env(safe-area-inset-bottom),2rem)]">
      <header className="flex items-center gap-4">
        <div className="relative h-1 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden>
          <div
            className="absolute inset-0 origin-left bg-emerald-500 transition-transform duration-300 ease-out"
            style={{ transform: `scaleX(${goalShare})` }}
          />
        </div>
        <span className="text-[15px] whitespace-nowrap text-muted-foreground tabular-nums" role="status">
          {plan.newToday} of {plan.goal} new · {plan.dueReviews} {plan.dueReviews === 1 ? 'review' : 'reviews'}
        </span>
        <Button variant="ghost" size="icon" className="-mr-3 text-muted-foreground" aria-label="Close" onClick={close}>
          <X className="size-5" />
        </Button>
      </header>

      {summary || step?.kind === 'done' ? (
        <Summary
          record={summary}
          day={currentDay(progress)}
          empty={step?.kind === 'done' && step.why === 'empty'}
          onMore={more}
          onDone={close}
        />
      ) : loadError ? (
        <main className="flex flex-1 flex-col items-center pt-[20vh] text-center">
          <p className="text-[19px]">Could not load the next sentences.</p>
          <Button size="lg" className="mt-8" onClick={() => setAttempt((a) => a + 1)}>
            Try again
          </Button>
        </main>
      ) : step?.kind === 'wait' ? (
        <main className="fade-in flex flex-1 flex-col items-center pt-[20vh] text-center">
          <p className="text-[22px] font-medium">Short pause</p>
          <p className="mt-2 text-[19px] text-muted-foreground tabular-nums" role="timer">
            Next check in {clock(step.until - now)}
          </p>
          <p className="mt-6 max-w-[380px] text-[17px] text-muted-foreground text-balance">
            You just saw this sentence. It comes back after a minute, so the check tests your memory.
          </p>
          <Button variant="ghost" className="mt-8 text-muted-foreground" onClick={checkNow}>
            Check now
          </Button>
        </main>
      ) : !step || !sentence ? (
        <main className="flex-1" aria-busy />
      ) : step.kind === 'intro' ? (
        <main key={round} className="fade-in flex flex-1 flex-col pt-[12vh]">
          <p className="text-[15px] text-muted-foreground">{isPhrase(step.index) ? 'New phrase' : 'New sentence'}</p>
          <p className="mt-3 text-[22px] leading-[1.3] text-muted-foreground text-balance">{sentence.english}</p>
          <div className="mt-5 flex items-start gap-2">
            <p lang="de" className="flex-1 text-[34px] leading-[1.2] font-medium tracking-[-0.02em] text-balance">
              <Highlight text={sentence.german} word={sentence.newWord} onWord={() => playWord(sentence)} />
            </p>
            <ListenButton text={sentence.german} size="icon" className="-mt-0.5 -mr-3" />
          </div>
          {sentence.newWord && glosses[sentence.newWord] && <WordNote gloss={glosses[sentence.newWord]} />}
          {sentence.note && <p className="mt-5 text-[17px] text-muted-foreground">{sentence.note}</p>}
          <p className="mt-8 text-[17px] text-muted-foreground">
            Say it aloud twice, the way Peter says it.{sentence.newWord && wordText(sentence) ? ' Tap the underlined word to hear it on its own.' : ''}
          </p>
          <Button ref={primaryRef} size="lg" className="mt-10 self-start" onClick={next}>
            Next
            <Kbd>Enter</Kbd>
          </Button>
        </main>
      ) : (
        <main key={round} className="fade-in flex flex-1 flex-col pt-[12vh]">
          <p className="text-[15px] text-muted-foreground">
            {step.mode === 'speak' ? 'Say it in German' : step.reason === 'review' ? 'Review' : 'Quick check'}
          </p>

          {step.mode === 'speak' ? (
            <>
              <p className="mt-3 text-[32px] leading-[1.2] font-medium tracking-[-0.02em] text-balance">{sentence.english}</p>
              {phase === 'question' && (
                <p className="mt-4 text-[19px] text-muted-foreground">You learned this sentence before. Say it out loud in German, then hear Peter.</p>
              )}
            </>
          ) : phase === 'question' ? (
            <div className="mt-6 flex flex-col items-start gap-4">
              <Button
                variant="secondary"
                size="icon"
                className="size-16 rounded-full"
                aria-label="Play again"
                onClick={() => voice?.speak(sentence.german)}
              >
                <Play className="size-6" />
              </Button>
              <p className="text-[19px] text-muted-foreground">
                {step.reason === 'review' ? 'You learned this sentence before.' : 'You saw this sentence a minute ago.'} What does it mean?
              </p>
              <p className="hidden text-[15px] text-muted-foreground min-[420px]:[@media(pointer:fine)]:block">Space plays it again</p>
            </div>
          ) : null}

          {phase === 'question' ? (
            <Button ref={primaryRef} size="lg" className="mt-10 self-start" onClick={reveal}>
              {step.mode === 'speak' ? 'Hear Peter' : 'Show'}
              <Kbd>Enter</Kbd>
            </Button>
          ) : (
            <div className="mt-8">
              <div className="flex items-start gap-2">
                <p lang="de" className="flex-1 text-[30px] leading-[1.25] font-medium tracking-[-0.015em] text-balance">
                  {sentence.german}
                </p>
                <ListenButton text={sentence.german} size="icon" className="-mt-1 -mr-3" />
              </div>
              {step.mode === 'listen' && <p className="mt-3 text-[19px] text-muted-foreground">{sentence.english}</p>}
              <p className="mt-4 text-[17px] text-muted-foreground">
                {step.mode === 'speak' ? 'Did you say it like that?' : 'Did you know what it means?'} Answer honestly, then say it aloud once more.
              </p>
              <div className="mt-8 flex gap-3">
                <Button variant="secondary" size="lg" className="flex-1" onClick={() => grade(false)}>
                  {step.mode === 'speak' ? 'Not yet' : "Didn't know"}
                  <Kbd>1</Kbd>
                </Button>
                <Button
                  ref={primaryRef}
                  size="lg"
                  className="flex-1 bg-emerald-600 text-white hover:bg-emerald-700 focus-visible:border-emerald-700 focus-visible:ring-emerald-500/40 dark:bg-emerald-500 dark:hover:bg-emerald-600"
                  onClick={() => grade(true)}
                >
                  {step.mode === 'speak' ? 'Said it' : 'Knew it'}
                  <Kbd>Enter</Kbd>
                </Button>
              </div>
            </div>
          )}
        </main>
      )}
    </div>
  )
}

/** The new word's dictionary note: its base form (with der, die or das for nouns), what form it is, and its meaning. */
function WordNote({ gloss: [base, form, meaning] }: { gloss: Gloss }) {
  return (
    <p className="mt-5 text-[17px]">
      <span lang="de" className="font-medium">
        {base}
      </span>
      {form && <span className="text-muted-foreground">, {form}</span>}
      <span className="text-muted-foreground">: {meaning}</span>
    </p>
  )
}

/** The sentence with its new word underlined. Matches the word in any case. Tapping the word plays it on its own. */
function Highlight({ text, word, onWord }: { text: string; word: string; onWord?: () => void }) {
  if (!word) return text
  const parts = text.split(/([A-Za-zÄÖÜäöüß]+(?:-[A-Za-zÄÖÜäöüß]+)*)/)
  let done = false
  return parts.map((part, i) => {
    if (!done && part.toLowerCase() === word) {
      done = true
      return (
        <button
          key={i}
          type="button"
          title="Hear the word on its own (W)"
          className="cursor-pointer underline decoration-2 decoration-foreground/40 underline-offset-[6px] transition-transform duration-100 ease-out active:scale-[0.97]"
          onClick={onWord}
        >
          {part}
        </button>
      )
    }
    return part
  })
}

/** A countdown such as 0:42. */
function clock(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="ml-1 hidden rounded-[5px] border border-current/20 px-1.5 font-sans text-[12px] leading-[18px] opacity-60 min-[420px]:[@media(pointer:fine)]:inline-block">
      {children}
    </kbd>
  )
}

function Summary({
  record,
  day,
  empty,
  onMore,
  onDone,
}: {
  record: LessonRecord | null
  day: number
  empty: boolean
  onMore: () => void
  onDone: () => void
}) {
  const minutes = record ? Math.round(record.activeMs / 60_000) : 0
  // Nothing was due and nothing was new: no day was done (see finishDay).
  const idle = !record || (record.introduced === 0 && record.reviewed === 0)
  return (
    <main className="fade-in flex flex-1 flex-col items-center pt-[14vh] text-center">
      {!empty && !idle && <CircleCheck className="mb-4 size-12 text-emerald-500" aria-hidden />}
      <h1 className="text-[30px] leading-tight font-semibold tracking-tight">
        {empty ? 'Course complete' : idle ? 'Nothing to practise right now' : `Day ${day} is done`}
      </h1>
      <dl className="mt-10 grid w-full max-w-[360px] grid-cols-3 gap-4 tabular-nums">
        <Stat label="New sentences" value={record?.introduced ?? 0} />
        <Stat label="Practised" value={record?.reviewed ?? 0} />
        <Stat label="First try" value={record?.firstTryCorrect ?? 0} />
      </dl>
      <p className="mt-8 text-[17px] text-muted-foreground">{minutes} minutes of practice</p>
      <Button size="lg" className="mt-12 w-full max-w-[360px]" autoFocus onClick={onDone}>
        Done
      </Button>
      {!empty && (
        <Button variant="ghost" className="mt-3 text-muted-foreground" onClick={onMore}>
          {BONUS_NEW} more new sentences
        </Button>
      )}
    </main>
  )
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex flex-col-reverse items-center justify-end">
      <dt className="mt-1 text-[15px] text-balance text-muted-foreground">{label}</dt>
      <dd className="text-[46px] leading-none font-semibold tracking-[-0.03em]">{value}</dd>
    </div>
  )
}
