// Keeps links, phone numbers and bad words off the screen and out of the hosts' mouths.
// Names are checked more gently than comments, so a normal name like "john.shop"
// or "user12345678" is NOT turned into "friend" (that was a bug in the old app).
//
// The bad-word check is built to be hard to trick. It still catches a word when someone:
//   - stretches it:            peeeenis, boooobs
//   - swaps letters/symbols:   b00bs, sh1t, $hit
//   - uses fancy fonts:        𝐩𝐞𝐧𝐢𝐬, ｐｅｎｉｓ  or accents: pénis
//   - hides invisible letters: pe​nis
//   - splits it up:            pen is, p e n i s, p.e.n.i.s
//   - sticks words together:   gabehorn, ga be horn
// (A word that only SOUNDS bad can't be caught here: add its spelling to blocklist.js.)

const { BLOCKED_WORDS, BLOCKED_ANYWHERE = [] } = require('./blocklist');

const LOOKALIKES = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's' };

const URL_RE = /(https?:\/\/|www\.)|\b[\p{L}\p{N}-]+\.(com|net|org|io|gg|tv|xyz|info|app|link|shop|store|site|online)\b/iu;
const EMAIL_RE = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const PHONE_RE = /(?:\d[\s\-.()]*){7,}/;

// invisible characters people use to break up a word
const INVISIBLE_RE = /[​-‏‪-‮⁠-⁯﻿­ᅟᅠㅤ឴឵]/g;

// fancy fonts -> normal letters, accents removed, lowercase, apostrophes removed ("who's" -> "whos")
const plain = s => String(s ?? '')
  .normalize('NFKD')
  .replace(/\p{M}/gu, '')
  .replace(INVISIBLE_RE, '')
  .toLowerCase()
  .replace(/['’`]/g, '');
const lookalikes = s => plain(s).replace(/[013457@$]/g, c => LOOKALIKES[c] ?? c);
const toSpaced = s => lookalikes(s).replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
const toSqueezed = s => lookalikes(s).replace(/[^\p{L}\p{N}]/gu, '');
const escapeRegex = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const COMPILED = BLOCKED_WORDS.map(w => {
  const spaced = toSpaced(w);
  const squeezed = toSqueezed(w);
  return {
    squeezed,
    // Whole word only (so "class" is fine even though it contains "ass").
    wholeWord: new RegExp(`(^| )${escapeRegex(spaced)}(s|es|ed|er|ers|ing)?( |$)`, 'u')
  };
}).filter(c => c.squeezed.length > 0);

const ANYWHERE = BLOCKED_ANYWHERE.map(toSqueezed).filter(Boolean);

// The text in a few shapes: as typed, stretched letters cut to 2 ("boooobs" -> "boobs")
// and cut to 1 ("peeenis" -> "penis").
function shapes(text) {
  const base = toSpaced(text);
  return [...new Set([base, base.replace(/(.)\1{2,}/gu, '$1$1'), base.replace(/(.)\1{2,}/gu, '$1')])];
}

// Is `target` (a blocked word without spaces) spelled by whole words stuck together,
// like "pen is" or "ga be horn"? Short words (under 4 letters) only count when spelled
// one letter at a time ("s e x"), so "boyfriend's ex" is safe.
function splitMatch(words, target) {
  for (let i = 0; i < words.length; i++) {
    let acc = '';
    let allSingle = true;
    for (let j = i; j < words.length && j < i + 12; j++) {
      acc += words[j];
      if (words[j].length > 1) allSingle = false;
      if (acc === target) return target.length >= 4 || allSingle;
      if (acc.length >= target.length || !target.startsWith(acc)) break;
    }
  }
  return false;
}

function hasBlockedWord(text) {
  for (const spaced of shapes(text)) {
    const squeezed = spaced.replace(/ /g, '');
    const words = spaced.split(' ').filter(Boolean);
    for (const c of COMPILED) {
      if (c.wholeWord.test(spaced)) return true;
      // Long words are also caught when sneaky spacing is used: "b a d w o r d"
      if (c.squeezed.length >= 6 && squeezed.includes(c.squeezed)) return true;
      if (splitMatch(words, c.squeezed)) return true;
    }
    for (const a of ANYWHERE) {
      if (words.some(w => w.includes(a))) return true;
    }
  }
  return false;
}

// Bait about the hosts' skin colour, race or religion ("why are you black", "are you muslim",
// "<religion> is fake"). The hosts never see these, so they cannot answer them, even as a joke.
const IDENTITY = 'black|white|brown|dark|light skinned|arab|arabs|asian|indian|african|latino|mexican|chinese|muslim|christian|jewish|jew|hindu|atheist|gay|lesbian|trans|straight';
const RELIGION = 'islam|muslims?|christians?|christianity|jews?|jewish|judaism|hindus?|hinduism|quran|koran|bible|allah|jesus|prophet';
const OFF_LIMITS = [
  new RegExp(`\\b(why|how come|wat|what)\\s+(are|r|is|was)\\s+(you|u|ya|ur|your|kemi|marcus)\\s+(so\\s+|a\\s+)?(${IDENTITY})\\b`),
  new RegExp(`\\b(are|r|is)\\s+(you|u|ya|kemi|marcus)\\s+(a\\s+|an\\s+|really\\s+|actually\\s+)?(${IDENTITY})\\b`),
  /\b(your|ur|kemis|marcuss)\s+(skin|race|religion|colou?r|complexion)\b/,
  /\b(skin colou?r|skin tone|your race|ur race|what race|which race|what religion|which religion)\b/,
  new RegExp(`\\b(${RELIGION})\\b.{0,40}\\b(is|are|was)\\b.{0,25}\\b(fake|bad|evil|stupid|wrong|better|worse|terroris\\w*|false|lies?|trash|cult|dumb)\\b`),
  new RegExp(`\\b(fake|bad|evil|stupid|wrong|better|worse|terroris\\w*|false|trash|cult|dumb)\\b.{0,25}\\b(${RELIGION})\\b`)
];
function isOffLimits(text) {
  return shapes(text).some(sp => OFF_LIMITS.some(re => re.test(sp)));
}

// Comments: no links, emails, phone numbers or bad words.
function isSafeComment(text) {
  if (URL_RE.test(text) || EMAIL_RE.test(text) || PHONE_RE.test(text)) return false;
  return !hasBlockedWord(text);
}

function cleanComment(text) {
  return String(text ?? '')
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, '')
    .trim()
    .slice(0, 200);
}

// Display name: no emojis or symbols, 20 characters max.
function cleanName(nickname, user) {
  const clean = s => String(s ?? '')
    .replace(/[^\p{L}\p{N} _.]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20)
    .trim();
  const name = clean(nickname) || clean(user) || 'friend';
  return hasBlockedWord(name) ? 'friend' : name;
}

module.exports = { isSafeComment, isOffLimits, cleanComment, cleanName, hasBlockedWord };