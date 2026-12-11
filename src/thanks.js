// The "thank you for the gift" line a host says right before a dance clip plays.
// Pre-written (no AI, no extra cost). {name} is replaced with the sender's name.
// Add or change lines freely: keep {name} in them.

const THANKS = {
  hostA: [
    'Yaaay! Thank you so much {name} for the gift! Now you get a dance, get ready!',
    'Oh my gosh, {name}, thank you! You just unlocked a dance. Here we go!',
    '{name}! You are amazing, thank you for the gift! Dance time!',
    'Thank you {name}! That gift deserves a dance, so watch this!'
  ],
  hostB: [
    'Yooo, thank you {name} for the gift! You earned a moment, let us go!',
    'Big thanks {name}! Alright, you asked for it, here come the moves!',
    '{name}, you are a legend! Thank you! Watch this.',
    'Appreciate you {name}! Now you get the moves, here we go!'
  ]
};

const last = { hostA: -1, hostB: -1 };

// Makes a TikTok username easy to say: no emojis or symbols, underscores become spaces.
function speakableName(name) {
  const s = String(name || '')
    .replace(/[_.\-]+/g, ' ')
    .replace(/[^\p{L}\p{N} ]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
  return s || 'friend';
}

// Returns { text, emotion, gesture } for the host who owns the dance. Never the same line twice in a row.
function pickThanks(host, name) {
  const key = host === 'hostB' ? 'hostB' : 'hostA';
  const list = THANKS[key];
  let i = Math.floor(Math.random() * list.length);
  if (list.length > 1 && i === last[key]) i = (i + 1) % list.length;
  last[key] = i;
  return {
    text: list[i].replace('{name}', speakableName(name)),
    emotion: 'happy',
    gesture: 'cheer'
  };
}

module.exports = { pickThanks, speakableName, THANKS };
