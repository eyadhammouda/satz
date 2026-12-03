import { describe, expect, it } from 'vitest'
import { TALK_FROM_DAY, talkFor, talkPrompt } from './talk'

describe('the daily AI conversation', () => {
  it('starts on day 30 and grows from 5 to 15 minutes', () => {
    expect(talkFor(TALK_FROM_DAY - 1)).toBeNull()
    expect(talkFor(TALK_FROM_DAY)?.minutes).toBe(5)
    expect(talkFor(90)?.minutes).toBe(10)
    expect(talkFor(180)?.minutes).toBe(15)
    expect(talkFor(365)?.level).toMatch(/^C1/)
  })

  it('moves to a new topic each day and comes back to topics within a stage', () => {
    const topics = Array.from({ length: 25 }, (_, i) => talkFor(TALK_FROM_DAY + i)!.topic[0])
    expect(new Set(topics).size).toBe(25)
    expect(talkFor(TALK_FROM_DAY + 25)!.topic).toEqual(talkFor(TALK_FROM_DAY)!.topic)
  })

  it('builds a prompt with the topic, length, level, Austrian German and recent words', () => {
    const talk = talkFor(TALK_FROM_DAY)!
    const prompt = talkPrompt(talk, ['Semmel', 'heuer'])
    expect(prompt).toContain(talk.topic[0])
    expect(prompt).toContain('about 5 minutes')
    expect(prompt).toContain('Austrian Standard German')
    expect(prompt).toContain('Fertig')
    expect(prompt).toContain('Semmel, heuer')
    expect(talkPrompt(talk, [])).not.toContain('learned recently')
  })
})
