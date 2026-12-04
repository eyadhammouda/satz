import { createContext, use, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { clipFor, clipUrl } from '@/lib/audio'

function findGermanVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null
  const voices = window.speechSynthesis.getVoices()
  return (
    voices.find((v) => v.lang.replace('_', '-') === 'de-DE' && v.localService) ??
    voices.find((v) => v.lang.replace('_', '-') === 'de-DE') ??
    voices.find((v) => v.lang.toLowerCase().startsWith('de')) ??
    null
  )
}

// The browser keeps each sentence's audio for a year. Change `voice` when the server's voice changes.
export const speechUrl = (text: string) =>
  `/api/speak?text=${encodeURIComponent(text.normalize('NFC').trim())}&voice=austrian`

/** Pause between the two readings of a new sentence. */
export const REPEAT_GAP_MS = 1000

export interface Voice {
  /**
   * Reads German aloud, `times` times with a short pause between. Anything already
   * playing stops, and so does a repeat still waiting to start.
   */
  speak: (text: string, times?: number) => void
  /** The text being read aloud, or null. */
  playing: string | null
  /**
   * The last reading that played to its end, with a count so the same text heard again can be told apart.
   * A reading the browser blocked or could not play does not count.
   */
  heard: { text: string; count: number } | null
  /** Stops whatever is playing, and any repeat still waiting. */
  stop: () => void
}

/** One voice for the whole app, so only one sentence plays at a time. */
export const VoiceContext = createContext<Voice | null>(null)

/** The app's voice, or null when nothing can speak. */
export const useVoice = () => use(VoiceContext)

/**
 * Returns the voice, or null when nothing can speak.
 * It uses the ElevenLabs voice from /api/speak and falls back to the browser's
 * German voice when that is not available (offline, not set up, out of credits).
 */
export function useGermanVoice(): Voice | null {
  const [browserVoice, setBrowserVoice] = useState(findGermanVoice)
  // Until a request fails, assume the natural voice is there.
  const [serverAvailable, setServerAvailable] = useState(true)
  const [playing, setPlaying] = useState<string | null>(null)
  const [heard, setHeard] = useState<{ text: string; count: number } | null>(null)
  const heardCount = useRef(0)
  // The text of the current request, for `heard`.
  const textRef = useRef<string | null>(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  // Counts requests, so events from an earlier one are ignored.
  const requestRef = useRef(0)
  const repeatRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const hasSynth = 'speechSynthesis' in window
    const update = () => setBrowserVoice(findGermanVoice())
    if (hasSynth) window.speechSynthesis.addEventListener('voiceschanged', update)
    return () => {
      if (hasSynth) {
        window.speechSynthesis.removeEventListener('voiceschanged', update)
        window.speechSynthesis.cancel()
      }
      audioRef.current?.pause()
      if (repeatRef.current) clearTimeout(repeatRef.current)
    }
  }, [])

  // Called when a reading ends. Plays the next reading after a pause, or clears `playing`. `played` is false when
  // nothing could be heard (blocked or no voice).
  const finish = useCallback((request: number, again?: () => void, played = true) => {
    if (requestRef.current !== request) return
    if (!again) {
      setPlaying(null)
      if (played && textRef.current !== null) setHeard({ text: textRef.current, count: ++heardCount.current })
      return
    }
    repeatRef.current = setTimeout(() => {
      repeatRef.current = null
      if (requestRef.current === request) again()
    }, REPEAT_GAP_MS)
  }, [])

  const speakWithBrowser = useCallback(
    function readAloud(text: string, request: number, times: number) {
      if (!browserVoice) {
        finish(request, undefined, false)
        return
      }
      const again = times > 1 ? () => readAloud(text, request, times - 1) : undefined
      const utterance = new SpeechSynthesisUtterance(text)
      utterance.voice = browserVoice
      utterance.lang = 'de-DE'
      utterance.rate = 0.95
      utterance.addEventListener('end', () => finish(request, again))
      utterance.addEventListener('error', () => finish(request, undefined, false))
      window.speechSynthesis.speak(utterance)
    },
    [browserVoice, finish],
  )

  const play = useCallback(
    function playOnce(text: string, request: number, times: number) {
      // Peter's stored recording first, then the live voice, then the browser's.
      const clip = clipFor(text)
      if (!clip && !serverAvailable) {
        speakWithBrowser(text, request, times)
        return
      }
      const source = clip ? clipUrl(clip).catch(() => speechUrl(text)) : Promise.resolve(speechUrl(text))
      void source.then((src) => {
        if (requestRef.current !== request) return
        const audio = new Audio(src)
        audioRef.current = audio
        const fallBack = () => {
          if (requestRef.current !== request) return
          if (!clip) setServerAvailable(false)
          speakWithBrowser(text, request, times)
        }
        const again = times > 1 ? () => playOnce(text, request, times - 1) : undefined
        audio.addEventListener('ended', () => finish(request, again), { once: true })
        audio.addEventListener('error', fallBack, { once: true })
        audio.play().catch((error: unknown) => {
          // A blocked autoplay is not a missing voice. Anything else falls back.
          if (error instanceof DOMException && error.name === 'NotAllowedError') finish(request, undefined, false)
          else fallBack()
        })
      })
    },
    [serverAvailable, speakWithBrowser, finish],
  )

  const speak = useCallback(
    (text: string, times = 1) => {
      const request = ++requestRef.current
      if (repeatRef.current) clearTimeout(repeatRef.current)
      repeatRef.current = null
      audioRef.current?.pause()
      audioRef.current = null
      if ('speechSynthesis' in window) window.speechSynthesis.cancel()
      textRef.current = text
      setPlaying(text)
      play(text, request, Math.max(1, times))
    },
    [play],
  )

  const stop = useCallback(() => {
    requestRef.current++
    if (repeatRef.current) clearTimeout(repeatRef.current)
    repeatRef.current = null
    audioRef.current?.pause()
    audioRef.current = null
    if ('speechSynthesis' in window) window.speechSynthesis.cancel()
    setPlaying(null)
  }, [])

  const canSpeak = serverAvailable || browserVoice !== null
  return useMemo(() => (canSpeak ? { speak, playing, heard, stop } : null), [canSpeak, speak, playing, heard, stop])
}
