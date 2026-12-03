/**
 * The daily conversation with an AI voice partner (ChatGPT or Claude voice mode), from day TALK_FROM_DAY on.
 * The app picks a topic and builds a prompt for the learner to paste; the conversation itself happens there.
 * Topics come in four stages of growing difficulty and repeat within a stage on purpose: talking about the same
 * topic again builds fluency.
 */

export const TALK_FROM_DAY = 30

/** [German, English] */
type Topic = readonly [de: string, en: string]

const STAGES: { from: number; minutes: number; level: string; style: string; topics: Topic[] }[] = [
  {
    from: TALK_FROM_DAY,
    minutes: 5,
    level: 'A2, a beginner who knows the most common words',
    style: 'Use short, simple sentences and very common words. Speak slowly and clearly.',
    topics: [
      ['Dein Morgen', 'Your morning'],
      ['Was du heute gegessen hast', 'What you ate today'],
      ['Deine Wohnung', 'Your flat'],
      ['Einkaufen beim Billa', 'Shopping at the Billa'],
      ['Das Wetter heute', "Today's weather"],
      ['Deine Familie', 'Your family'],
      ['Dein Wochenende', 'Your weekend'],
      ['Deine Arbeit', 'Your work'],
      ['Deine Hobbys', 'Your hobbies'],
      ['Linz', 'Linz'],
      ['Im Kaffeehaus', 'At the café'],
      ['Mit der Bim und dem Bus', 'By tram and bus'],
      ['Was du morgen machst', "What you're doing tomorrow"],
      ['Deine Lieblingskleidung', 'Your favourite clothes'],
      ['Im Restaurant bestellen', 'Ordering in a restaurant'],
      ['Sport', 'Sport'],
      ['Musik, die du magst', 'Music you like'],
      ['Dein Tag gestern', 'Your day yesterday'],
      ['Deine Freunde', 'Your friends'],
      ['Ein Geburtstag', 'A birthday'],
      ['Beim Bäcker', 'At the bakery'],
      ['Dein Lieblingsessen', 'Your favourite food'],
      ['Dein Zimmer', 'Your room'],
      ['Die Jahreszeiten', 'The seasons'],
      ['Ein Spaziergang an der Donau', 'A walk by the Danube'],
    ],
  },
  {
    from: 90,
    minutes: 10,
    level: 'B1, an intermediate learner',
    style: 'Speak naturally but a little slower than usual, and avoid rare words.',
    topics: [
      ['Dein letzter Urlaub', 'Your last holiday'],
      ['Ein Problem und wie du es gelöst hast', 'A problem and how you solved it'],
      ['Deine Pläne für den Sommer', 'Your plans for the summer'],
      ['Ein Film oder eine Serie, die du gesehen hast', 'A film or series you watched'],
      ['Dein Traumjob', 'Your dream job'],
      ['Ein Rezept erklären', 'Explaining a recipe'],
      ['Ein perfekter Tag in Linz', 'A perfect day in Linz'],
      ['Feiertage in Österreich', 'Holidays in Austria'],
      ['Gesund leben', 'Living healthily'],
      ['Ein Missverständnis', 'A misunderstanding'],
      ['Wohnen in der Stadt oder am Land', 'Living in the city or the countryside'],
      ['Deine Kindheit', 'Your childhood'],
      ['Beim Arzt', 'At the doctor'],
      ['Eine Reise, die du machen möchtest', "A trip you'd like to take"],
      ['Dein Heimatland und Österreich', 'Your home country and Austria'],
      ['Wie du Deutsch lernst', 'How you learn German'],
      ['Ein Fest oder eine Feier', 'A party or celebration'],
      ['Arbeit und Freizeit', 'Work and free time'],
      ['Rollenspiel: eine Wohnung besichtigen', 'Role play: viewing a flat'],
      ['Rollenspiel: ein Paket ist nicht angekommen', "Role play: a parcel didn't arrive"],
      ['Ein Mensch, den du bewunderst', 'Someone you admire'],
      ['Dein Handy und das Internet', 'Your phone and the internet'],
      ['Essen in Österreich', 'Food in Austria'],
      ['Ein schöner Ort in Oberösterreich', 'A beautiful place in Upper Austria'],
      ['Was dich glücklich macht', 'What makes you happy'],
    ],
  },
  {
    from: 180,
    minutes: 15,
    level: 'B2, an upper intermediate learner',
    style: 'Speak naturally, the way you would with a friend. Explain an unusual word if I ask.',
    topics: [
      ['Homeoffice: Vor- und Nachteile', 'Working from home: pros and cons'],
      ['Soziale Medien', 'Social media'],
      ['Klimaschutz im Alltag', 'Climate protection in daily life'],
      ['Tourismus in Österreich', 'Tourism in Austria'],
      ['Lernen mit Apps', 'Learning with apps'],
      ['Autos in der Innenstadt', 'Cars in the city centre'],
      ['Was macht einen guten Freund aus?', 'What makes a good friend?'],
      ['Stadtleben oder Landleben', 'City life or country life'],
      ['Rollenspiel: ein Bewerbungsgespräch', 'Role play: a job interview'],
      ['Rollenspiel: eine Beschwerde im Geschäft', 'Role play: a complaint in a shop'],
      ['Geld und Sparen', 'Money and saving'],
      ['Gesundheit und Stress', 'Health and stress'],
      ['Die Zukunft der Arbeit', 'The future of work'],
      ['Kultur in Linz: Ars Electronica, Lentos, Brucknerhaus', 'Culture in Linz'],
      ['Traditionen in Österreich', 'Traditions in Austria'],
      ['Eine schwierige Entscheidung', 'A difficult decision'],
      ['Nachrichten der Woche', "This week's news"],
      ['Ehrlichkeit: immer die Wahrheit sagen?', 'Honesty: always tell the truth?'],
      ['Rollenspiel: Probleme mit dem Vermieter', 'Role play: problems with the landlord'],
      ['Sport und Gesellschaft', 'Sport and society'],
      ['Reisen früher und heute', 'Travel then and now'],
      ['Freundschaften im Erwachsenenalter', 'Friendships as an adult'],
      ['Essen: regional oder billig?', 'Food: local or cheap?'],
      ['Was du in fünf Jahren machen willst', 'Where you want to be in five years'],
      ['Ein Buch oder Podcast, der dich beeindruckt hat', 'A book or podcast that impressed you'],
    ],
  },
  {
    from: 270,
    minutes: 15,
    level: 'C1, an advanced learner',
    style: 'Speak at a natural pace with natural expressions. Challenge my opinions and ask me to explain them.',
    topics: [
      ['Künstliche Intelligenz und Arbeit', 'Artificial intelligence and work'],
      ['Integration und Sprache', 'Integration and language'],
      ['Tradition und Moderne in Österreich', 'Tradition and modernity in Austria'],
      ['Sollen Städte autofrei werden?', 'Should cities become car-free?'],
      ['Rollenspiel: eine Gehaltsverhandlung', 'Role play: negotiating a salary'],
      ['Rollenspiel: beim Magistrat', 'Role play: at the city council office'],
      ['Medien und Wahrheit', 'Media and truth'],
      ['Bildung: was sollte die Schule lehren?', 'Education: what should school teach?'],
      ['Glück: was ist ein gutes Leben?', 'Happiness: what is a good life?'],
      ['Tourismus: Fluch oder Segen?', 'Tourism: curse or blessing?'],
      ['Die Rolle der Familie heute', 'The role of family today'],
      ['Rollenspiel: ein schwieriges Gespräch mit einem Kollegen', 'Role play: a difficult talk with a colleague'],
      ['Wissenschaft und Vertrauen', 'Science and trust'],
      ['Generationen: Jung und Alt', 'Generations: young and old'],
      ['Wohnen: Eigentum oder Miete?', 'Housing: own or rent?'],
      ['Humor in Österreich', 'Humour in Austria'],
      ['Eine Debatte: Social Media ab 16?', 'A debate: social media only from 16?'],
      ['Was du an Österreich ändern würdest', "What you'd change about Austria"],
      ['Rollenspiel: eine Präsentation halten', 'Role play: giving a presentation'],
      ['Freiheit und Verantwortung', 'Freedom and responsibility'],
    ],
  },
]

export interface TalkDay {
  topic: Topic
  minutes: number
  level: string
  style: string
}

/** Today's conversation for a challenge day, or null before TALK_FROM_DAY. */
export function talkFor(day: number): TalkDay | null {
  const stage = [...STAGES].reverse().find((s) => day >= s.from)
  if (!stage) return null
  const topic = stage.topics[(day - stage.from) % stage.topics.length]
  return { topic, minutes: stage.minutes, level: stage.level, style: stage.style }
}

/** The prompt to paste into ChatGPT or Claude voice mode. `words` are words learned recently, to bring in. */
export function talkPrompt(talk: TalkDay, words: string[]): string {
  const [de, en] = talk.topic
  return [
    'You are my German conversation partner. I live in Linz, Austria, and I am learning Austrian Standard German (not dialect).',
    `My level is about ${talk.level}.`,
    '',
    `Today's topic: ${de} (${en}).`,
    '',
    `Talk with me in German for about ${talk.minutes} minutes:`,
    '- Speak Austrian Standard German, the way people in Linz talk to someone who is learning. Use Austrian words where they fit, such as Jänner, Sackerl, Semmel, heuer and Paradeiser.',
    `- ${talk.style}`,
    '- Start with one easy question about the topic. Then keep the conversation going: ask follow-up questions, share a little about yourself, and react to what I say.',
    '- If I get stuck or say something in English, give me the German words and let me try again.',
    '- Do not correct me during the conversation.',
    '- When I say "Fertig", give me feedback in English: my 3 most useful corrections (what I said, the better German, and why, in one line each) and 3 useful expressions for this topic.',
    ...(words.length ? [`- Try to bring in some words I learned recently: ${words.join(', ')}.`] : []),
    '',
    'Start now, in German.',
  ].join('\n')
}
