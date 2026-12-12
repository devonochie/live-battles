# TikTok LIVE Battle Host

One AI host (Kemi or Marcus, you pick "Today's host") that runs your TikTok LIVE battles.
She talks to your viewers, answers your opponent when you tell her what they said, counts down the
timer, calls for boosts, and thanks every gift. Most of what she says is pre-written, so the AI is only
used for chat comments, opponent replies and an optional topic.

## The two pages

| Page | Address | What it is |
|---|---|---|
| Control page | `http://localhost:3000/test.html` | Your buttons. Password-protected on Render. |
| Stage page | `http://localhost:3000/stage/index.html` | The picture you put into TikTok LIVE Studio. Open to everyone (no password). |

Practice without going live: start with `npm run fake` (pretend viewers, a pretend battle, canned lines).

## Setup (.env file, or Render > Environment)

| Name | What for |
|---|---|
| `GROQ_API_KEY` | The AI (main). |
| `GEMINI_API_KEY` | The AI (backup, used when Groq is at its limit). |
| `DEEPGRAM_API_KEY` | The voice. Without it the stage page uses the free browser voice. |
| `TIKTOK_USERNAME` | Your TikTok name (or type it on the control page). |
| `TIKTOK_SIGN_API_KEY` | Only if your TikTok connection needs it. |
| `CONTROL_PASSWORD` | Password for the control page. Required on Render. |
| `PUBLIC_HOST` | Your Render address, if it is not detected by itself. |

Optional: `GROQ_MODEL`, `GROQ_MODEL_BACKUP`, `GEMINI_MODEL`, `GEMINI_MODEL_BACKUP`, `VIEWER_MEMORY_FILE`.

Groq limits: the code uses 25 a minute and 900 a day until Dec 14 2026, then switches by itself to
9 a minute and 95 a day. Keep `GEMINI_API_KEY` set as the backup.

## Going live

1. Open the control page. Press **Connect** (type your TikTok name if needed).
2. Open the stage page and click it once (so the sound is allowed).
3. Press **Start show**. She opens with a greeting.
4. Pick **Today's host** (Kemi or Marcus) and a **Reply style** (Calm, Charming or Playful roast, which now means playful sarcasm). **Pause** and **Resume** stop and restart her voice at once.

Stage link options (add to the end of the address, like `?safe=18`):
`host=hostB`, `safe=18` (top area kept empty for TikTok's battle bar), `cap=58` (where captions start),
`quality=low`, `board=off` (hide the two lists), `chat=on`, `sound=off`, `bg=clear`, `ticker=on`, `badge=on`.

## Running a battle

| Control | What it does |
|---|---|
| **Battle timer** + **Start battle** | Type the minutes, press Start. She says "Three, two, one, battle!" and the timer runs. |
| Timed calls (automatic) | One minute left, 30 seconds (the "final" mode), 10 seconds, 5 seconds, then the end. |
| **Score and state** | Type the score gap (like `-120`) and press Set gap, or use **-50 / +50**. A minus number means you are behind. Or press Winning / Losing / Tied. She changes her mood to match. |
| **Last 30 seconds** | Starts the final mode by hand. |
| **Boosts** (Glove, x2, x3) | Press when TikTok sends one. The stage shows a banner and she tells viewers to send now. |
| **What the opponent said** | Press a quick button (Greeting, Insult, Question about me, Challenge) or type their words and press Send as is. She replies in one or two lines. She never roasts or insults back. |
| **End battle** | Stops the timer. She thanks everyone, with a different line for winning, losing or tied. |
| **Topic for quiet moments** | Optional. She adds a short thought about your topic. This uses the AI. |

When you are **losing**, she asks for gifts in quiet moments: at most 3 times a minute, never right after a
countdown or boost call, and never pressuring anyone.

## Gifts, the name card and the two lists

- **Name card on the wall** ("SUPPORTER SPOTLIGHT"): a gift of exactly **100 coins** puts the sender's name on it with
  "THANK YOU!" for 12 seconds. A **special gift** (Sunglasses 199 coins, Music Mate 299 coins) shows the name in gold
  with "SPECIAL GIFT" for 30 seconds, and a 100-coin gift cannot replace it during that time.
  After the thank-you, the card shows the **top gifter** of the live in gold ("TOP GIFTER").
- **Top Gifters** and **Top Tappers** lists on both sides of the stage. They start empty for each new live.
- **If a gift is not recognised:** use "Name card on the wall (if a gift does not work)" on the control page.
- Gift names and prices are in `src/rewards.js` (`SPECIAL_GIFTS`, `WALL_COINS`).

## What she says, and what costs AI requests

| Always pre-written (no AI, instant) | Uses the AI |
|---|---|
| Opening and goodbye, countdowns, boost calls, gift thank-yous, join and follow greetings, share and like thank-yous, gift asks, quiet-moment lines, "where is Marcus?" excuses | Chat comments, replies to the opponent, the optional topic |

If the AI is down or at its limit, chat comments wait in the queue and the pre-written lines keep going.
Opponent replies fall back to a pre-written line.

Order of importance: countdown and boost calls, opponent reply, opening, viewer activity (gifts, chat, joins),
then quiet moments.

## What each file is for

| File | What to edit it for |
|---|---|
| `src/prompt.js` | The AI's instructions: tone, simple English, greetings, what she must never do. |
| `src/personas.js` | Kemi's and Marcus's personality, speaking style and voice (`voiceId`). |
| `src/lines.js` | Every pre-written line. Safe to edit, add or remove. Keep the `{name}`-style placeholders. |
| `src/battle.js` | Timer, countdown times, gift-ask limits. |
| `src/show.js` | The main loop: what happens in which order. |
| `src/rewards.js` | Which gifts put a name on the card. |
| `src/leaderboard.js` | Top gifters and top tappers. |
| `src/filter.js`, `src/blocklist.js` | Hidden bad words, and race or religion bait the host never answers. |
| `src/memory.js` | What she remembers about people (saved in `data/viewer-memory.json`). |
| `src/brain.js`, `src/gemini.js`, `src/tts.js` | The AI and the voice connections. |
| `public/test.html` | The control page. |
| `public/stage/` | The stage page: avatar, wall, name card (`wallcard.js`), lists, effects. |

## Good to know

- **Memory:** she remembers who came back and what people said. It is saved in `data/viewer-memory.json`.
  On Render, files are wiped on restart unless you add a Render Disk. Delete the file to wipe everyone.
- **Safety:** bad words and race or religion bait never reach her. She never answers which AI she is, and she
  admits being AI with a short joke if someone asks.
- **Voice:** Deepgram voices are `aura-2-thalia-en` (Kemi) and `aura-2-aries-en` (Marcus). Change them in `src/personas.js`.
- **The "Playful roast" button** now means playful sarcasm. The host does not roast viewers or the opponent.