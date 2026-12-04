# Satz

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/desktop-review-dark.png">
    <img src="docs/desktop-review-light.png" alt="A listening review in Safari: after hearing Peter, the sentence and its English, with Didn't know and Knew it" width="820">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/desktop-home-dark.png">
    <img src="docs/desktop-home-light.png" alt="Home in Safari: day 50 of 365 and today's goal" width="405">
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/desktop-intro-dark.png">
    <img src="docs/desktop-intro-light.png" alt="A new sentence with its Austrian word underlined and its note" width="405">
  </picture>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/phones-dark.png">
    <img src="docs/phones-light.png" alt="Three iPhones: home, a speaking review, and the listening stories" width="820">
  </picture>
</p>

Satz teaches Austrian German one sentence at a time, on a one-year plan. Every sentence is written as it is written in Austria and read aloud by Peter, a speaker from Linz, so what you read is exactly what you hear. Each day has a goal: the reviews that are due and 40 new sentences.

Live at [satz-app.vercel.app](https://satz-app.vercel.app). Private: only the owner can sign in.

## How a day works

- **New sentences** come from a course of about 14,300, and each one brings exactly one word you have not met yet, the most common first, with Austrian words such as Jänner, Sackerl and Paradeiser. The new word is underlined, with a short dictionary note. Peter says it twice; you read it with its English and say it aloud twice.
- **Listening reviews:** Peter speaks first, with nothing on screen. You work out what it means; three seconds after he finishes the answer shows itself (or press Enter sooner). Mark it "Knew it" or "Didn't know", and say it once more.
- **Speaking reviews:** you see the English, say the German aloud, then hear Peter and compare. Reviews alternate between listening and speaking.
- **Keys:** Enter always moves on (Next, Show, Knew it), Space plays the sentence again, 1 is "Didn't know".
- **Repeats** follow the research on spaced retrieval: a new sentence is checked after about 1 minute, 10 minutes and the next day, never sooner than a minute after you last saw it, then scheduled by [FSRS](https://github.com/open-spaced-repetition/ts-fsrs) over weeks and months. After 200 answers, the official FSRS optimizer fits the timing to your own memory.
- **Listening stories:** short stories about Peter's life in Linz, written only with words you already know, unlock as the course goes on. Listen, read along, then repeat each sentence after him.
- **Talking:** from day 30, the home screen gives a daily topic and a prompt to paste into ChatGPT or Claude voice mode for a 5 to 15 minute conversation in German, with the three most useful corrections at the end.
- **A day ends when its goal is done**, not at midnight: finish at 1 am, and the next time you start, whenever that is, is the next day.
- **The day's goal** shrinks on heavy days so practice stays under about three hours. "Day 12 of 365" and the share of everyday spoken German you understand show on the home screen.

Progress is kept in your browser and synced to a private store on the server, with a daily backup. Export saves a copy of your own.

## Run it

```sh
npm install
npm run dev
```

## Test

```sh
npm test
npm run test:e2e
```

## Sentences

```sh
python3 scripts/build-sentences.py
```

Rebuilds `public/sentences/` from the latest [Tatoeba](https://tatoeba.org) exports. Then `python3 scripts/build-glosses.py` rebuilds the word notes.

## Screenshots

```sh
npm run screenshots
```

Needs Node 22 and [cutaway](https://github.com/half144/cutaway) in `~/.cutaway`.

## Credits

Sentences and translations are from [Tatoeba](https://tatoeba.org), licensed [CC BY 2.0 FR](https://creativecommons.org/licenses/by/2.0/fr/). Each sentence keeps its Tatoeba id and author in `public/sentences/`. Difficulty uses the [FrequencyWords](https://github.com/hermitdave/FrequencyWords) German list (CC BY-SA 4.0) at build time only. Word notes come from [Wiktionary](https://en.wiktionary.org) via [kaikki.org](https://kaikki.org), CC BY-SA 4.0. Scheduling uses [FSRS](https://github.com/open-spaced-repetition).

## License

Code: MIT. Sentence data: CC BY 2.0 FR. Word notes: CC BY-SA 4.0.
