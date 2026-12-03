import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { ArrowLeft, Check, Lock } from 'lucide-react'
import { cn } from 'cn'
import { Button } from '@/components/ui/button'
import { useVoice } from '@/hooks/useGermanVoice'
import { isPhrase, type Progress } from '@/lib/lesson'
import { loadStories, type Story } from '@/lib/stories'

interface Props {
  progress: Progress
  onBack: () => void
  onHeard: (id: string) => void
}

/** The library of listening stories, unlocked as the course goes on, and the story player. */
export default function Stories({ progress, onBack, onHeard }: Props) {
  const [stories, setStories] = useState<Story[] | null>(null)
  const [open, setOpen] = useState<Story | null>(null)
  useEffect(() => {
    let cancelled = false
    void loadStories().then((s) => {
      if (!cancelled) setStories(s)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (open) return <StoryView story={open} onBack={() => setOpen(null)} onHeard={onHeard} />

  // Stories use course words only, so the daily phrases do not count toward unlocking them.
  const learned = Object.keys(progress.cards).filter((k) => !isPhrase(Number(k))).length
  const heard = new Set(progress.stories)
  const next = stories?.find((s) => s.level <= learned && !heard.has(s.id))
  const levels = [...new Set((stories ?? []).map((s) => s.level))]

  return (
    <section className="flex flex-1 flex-col">
      <Button variant="ghost" size="sm" className="-ml-3 self-start text-muted-foreground" onClick={onBack}>
        <ArrowLeft className="size-4" />
        Back
      </Button>
      <h1 className="mt-4 text-[28px] leading-tight font-semibold tracking-tight">Listening stories</h1>
      <p className="mt-2 text-[15px] text-muted-foreground">
        Peter's life in Linz, told only with words you already know. Listen once without the text, once reading along, then repeat
        each sentence after him.
      </p>

      {stories === null ? (
        <div className="mt-10" aria-busy />
      ) : stories.length === 0 ? (
        <p className="mt-10 text-[15px] text-muted-foreground">The stories are on their way.</p>
      ) : (
        <>
          {next && (
            <button
              type="button"
              className="mt-8 rounded-2xl bg-secondary p-5 text-left transition-transform duration-100 ease-out active:scale-[0.98]"
              onClick={() => setOpen(next)}
            >
              <span className="text-[13px] text-muted-foreground">Today's story</span>
              <span lang="de" className="mt-1 block text-[20px] font-semibold">
                {next.title}
              </span>
              <span className="block text-[15px] text-muted-foreground">{next.titleEn}</span>
            </button>
          )}
          {levels.map((level) => (
            <div key={level} className="mt-8">
              <h2 className="text-[13px] font-medium text-muted-foreground">
                {level <= learned ? `After ${level.toLocaleString('en')} sentences` : `Unlocks at ${level.toLocaleString('en')} sentences`}
              </h2>
              <ul className="mt-2 divide-y divide-border">
                {stories
                  .filter((s) => s.level === level)
                  .map((s) => {
                    const locked = s.level > learned
                    return (
                      <li key={s.id}>
                        <button
                          type="button"
                          disabled={locked}
                          className="flex w-full items-center gap-3 py-3 text-left disabled:opacity-40"
                          onClick={() => setOpen(s)}
                        >
                          <span className="flex-1">
                            <span lang="de" className="block text-[17px]">
                              {s.title}
                            </span>
                            <span className="block text-[13px] text-muted-foreground">{s.titleEn}</span>
                          </span>
                          {locked ? (
                            <Lock className="size-4 text-muted-foreground" aria-label="Locked" />
                          ) : heard.has(s.id) ? (
                            <Check className="size-4 text-muted-foreground" aria-label="Heard" />
                          ) : null}
                        </button>
                      </li>
                    )
                  })}
              </ul>
            </div>
          ))}
        </>
      )}
    </section>
  )
}

/** listen: audio only. read: audio with the text. repeat: each sentence, then a pause to say it back. */
type Mode = 'listen' | 'read' | 'repeat'

function StoryView({ story, onBack, onHeard }: { story: Story; onBack: () => void; onHeard: (id: string) => void }) {
  const voice = useVoice()
  const [mode, setMode] = useState<Mode | null>(null)
  const [at, setAt] = useState(-1)
  const [english, setEnglish] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const started = useRef(false)

  const playAt = (i: number) => {
    setAt(i)
    started.current = true
    voice?.speak(story.sentences[i][0])
  }

  // When a sentence ends, move on after a pause; in repeat mode the pause leaves time to say it back.
  const onEnded = useEffectEvent(() => {
    if (!mode || !started.current) return
    started.current = false
    const i = at + 1
    if (i >= story.sentences.length) {
      setMode(null)
      setAt(-1)
      onHeard(story.id)
      return
    }
    const pause = mode === 'repeat' ? 1200 + story.sentences[at][0].length * 70 : 700
    timer.current = setTimeout(() => playAt(i), pause)
  })
  useEffect(() => {
    if (voice?.playing === null) onEnded()
  }, [voice?.playing])

  // Stop playing when the story closes.
  const leave = useEffectEvent(() => {
    if (timer.current) clearTimeout(timer.current)
    voice?.stop()
  })
  useEffect(() => () => leave(), [])

  const start = (m: Mode) => {
    if (timer.current) clearTimeout(timer.current)
    setMode(m)
    playAt(0)
  }
  const stopAll = () => {
    if (timer.current) clearTimeout(timer.current)
    setMode(null)
    setAt(-1)
    started.current = false
    voice?.stop()
  }

  const textShown = mode !== 'listen'

  return (
    <section className="flex flex-1 flex-col">
      <Button
        variant="ghost"
        size="sm"
        className="-ml-3 self-start text-muted-foreground"
        onClick={() => {
          stopAll()
          onBack()
        }}
      >
        <ArrowLeft className="size-4" />
        Stories
      </Button>
      <h1 lang="de" className="mt-4 text-[28px] leading-tight font-semibold tracking-tight">
        {story.title}
      </h1>
      <p className="mt-1 text-[15px] text-muted-foreground">{story.titleEn}</p>

      <div className="mt-6 flex flex-wrap gap-2">
        {mode ? (
          <Button size="lg" variant="secondary" onClick={stopAll}>
            Stop
          </Button>
        ) : (
          <>
            <Button size="lg" onClick={() => start('listen')}>
              Listen
            </Button>
            <Button size="lg" variant="secondary" onClick={() => start('read')}>
              Read along
            </Button>
            <Button size="lg" variant="secondary" onClick={() => start('repeat')}>
              Repeat after Peter
            </Button>
          </>
        )}
      </div>
      <Button variant="ghost" size="sm" className="-ml-3 mt-3 self-start text-muted-foreground" onClick={() => setEnglish((e) => !e)}>
        {english ? 'Hide English' : 'Show English'}
      </Button>

      {mode === 'listen' ? (
        <p className="mt-10 text-[17px] text-muted-foreground">
          Sentence {at + 1} of {story.sentences.length}. Just listen.
        </p>
      ) : (
        <ol className="mt-6 flex flex-col gap-4 pb-10">
          {story.sentences.map(([german, en], i) => (
            <li key={i}>
              <button
                type="button"
                className={cn('w-full text-left transition-colors', textShown && at === i ? 'text-foreground' : at >= 0 ? 'text-muted-foreground' : '')}
                onClick={() => {
                  if (timer.current) clearTimeout(timer.current)
                  if (mode) playAt(i)
                  else voice?.speak(german)
                }}
              >
                <span lang="de" className={cn('block text-[19px] leading-snug', at === i && 'font-medium')}>
                  {german}
                </span>
                {english && <span className="block text-[15px] text-muted-foreground">{en}</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}
