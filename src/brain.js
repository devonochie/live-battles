// The brain: asks Groq (and Gemini as backup) to write the hosts' next lines.
//
// If a model fails, the next one is tried. If everything fails it returns null,
// and the show puts the chat/joins back in the queue (nothing is lost).

const { PERSONAS, EMOTIONS, GESTURES } = require('./personas');
const { buildSystemPrompt, buildTurnPrompt } = require('./prompt');
const { hasBlockedWord } = require('./filter');

const BAD_KEY_COOLDOWN_MS = 10 * 60_000;
const RATE_LIMIT_COOLDOWN_MS = 30_000;
const SERVER_COOLDOWN_MS = 5_000;
const ATTEMPTS_PER_MODEL = 2; // a 2nd try is only used for bad/invalid JSON
const MAX_LINES = 8;
const MAX_TEXT = 220;
const DAY_MS = 24 * 3600_000;

const ALIASES = {
  hosta: 'hostA',
  hostb: 'hostB',
  [PERSONAS.hostA.name.toLowerCase()]: 'hostA',
  [PERSONAS.hostB.name.toLowerCase()]: 'hostB'
};

// The voice reads the text aloud, so remove emojis and *stage directions*.
function cleanLineText(s) {
  return String(s)
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/[\p{Extended_Pictographic}️‍]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
}

// Lines must not start by calling someone by name ("Kemi, ..." / "Hey Marcus, ...").
// The prompt asks for this too; this is the safety net.
const HOST_NAMES = Object.values(PERSONAS).map(p => p.name).join('|');
const NAME_OPENER = new RegExp(`^(?:(?:hey|yo|oh|ok|okay|come on|wait|bro|girl)[ ,]+)?(?:${HOST_NAMES})\\s*[,:!.\\-–—]+\\s*`, 'i');
function stripNameOpener(text) {
  const rest = text.replace(NAME_OPENER, '');
  if (!rest || rest === text) return text;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

class BadAnswer extends Error {}

// Turns the AI's answer into clean lines. Throws BadAnswer if nothing usable is in it.
// The hosts kept joking about food and drinks. The prompt says not to; this is the safety net:
// such a line is dropped unless a viewer talked about food first (or it is the only line left).
const FOOD_RE = /\b(pizzas?|coffees?|lattes?|espressos?|cappuccinos?|teas?|breakfasts?|brunch|lunch|dinner|snacks?|burgers?|fries|sandwich(?:es)?|cereal|pancakes?|waffles?|donuts?|doughnuts?|toast|bagels?|noodles?|tacos?|sushi|chocolate|cookies?|biscuits?)\b/i;

function parseLines(raw, { allowFood = false, host = 'hostA' } = {}) {
  if (typeof raw !== 'string' || !raw.trim()) throw new BadAnswer('empty answer');
  const text = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  let data;
  try { data = JSON.parse(text); } catch (e) { throw new BadAnswer('answer is not valid JSON'); }
  const arr = Array.isArray(data) ? data : data && data.lines;
  if (!Array.isArray(arr)) throw new BadAnswer('answer has no "lines" list');

  const lines = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const speaker = host; // one host on stage: every line is theirs, whatever the AI wrote as "speaker"
    const lineText = stripNameOpener(cleanLineText(item.text ?? ''));
    if (!speaker || !lineText) continue;
    if (hasBlockedWord(lineText)) continue; // last safety net: the voice never says a blocked word
    const emotion = String(item.emotion ?? '').trim().toLowerCase();
        const gesture = String(item.gesture ?? '').trim();
    lines.push({
      speaker, text: lineText,
      emotion: EMOTIONS.includes(emotion) ? emotion : 'neutral',
      gesture: GESTURES.includes(gesture) ? gesture : null
    });
    if (lines.length >= MAX_LINES) break;
  }
  if (!lines.length) throw new BadAnswer('no valid lines in answer');
  if (!allowFood) {
    const clean = lines.filter(l => !FOOD_RE.test(l.text));
    if (clean.length) return clean; // never leave the hosts with nothing to say
  }
  return lines;
}

const errText = err => String(err?.message || err).slice(0, 200);

// What kind of failure is this?
function classify(err) {
  const s = err?.status;
  if (s === 401 || s === 403) return 'badKey';
  if (s === 404) return 'badModel';
  if (s === 429) return 'rateLimit';
  if (typeof s === 'number' && s >= 500) return 'server';
  if (typeof s === 'number') return 'badAnswer';   // e.g. 400 "JSON did not validate"
  if (err instanceof BadAnswer) return 'badAnswer';
  return 'server';                                  // timeouts and connection errors
}

class Brain {
  // Easy way:  { client, models }  (one client, several model names)
  // Full way:  { providers: [{ id, model, client, perMin, perDay, group, jsonMode }] }
  //   perMin / perDay = how many requests we allow ourselves (a little under the real limit).
  //   group = providers with the same group share one counter.
  //   jsonMode: false = do not ask the service to check the JSON (we read it ourselves).
  constructor({ client, models, providers, now = Date.now }) {
    this.providers = providers || models.map(m => ({ id: m, model: m, client }));
    this.now = now;
    this.cooldownUntil = new Map(); // id -> time
    this.strikes = new Map();       // id -> how many rate limits in a row
    this.used = new Map();          // group -> times of recent requests
    this.lastError = '';
    this.lastModel = '';            // the one that answered last
  }

  // For the control page: requests used in the last 24 hours / this minute, per provider group.
  usage() {
    const now = this.now();
    const groups = new Map();
    for (const p of this.providers) {
      const key = p.group || p.id;
      if (!groups.has(key)) {
        const list = this._recent(p);
        groups.set(key, {
          name: key,
          models: [],
          used: list.length,
          perDay: p.perDay || null,
          usedMinute: list.filter(t => t > now - 60_000).length,
          perMin: p.perMin || null,
          resting: []
        });
      }
      const g = groups.get(key);
      g.models.push(p.id);
      const secs = Math.ceil(((this.cooldownUntil.get(p.id) ?? 0) - now) / 1000);
      if (secs > 0) g.resting.push({ id: p.id, seconds: secs });
    }
    return [...groups.values()];
  }

  get models() { return this.providers.map(p => p.id); }

  _cool(id, ms) { this.cooldownUntil.set(id, this.now() + ms); }
  _isCool(id) { return (this.cooldownUntil.get(id) ?? 0) > this.now(); }

  _recent(p) {
    const key = p.group || p.id;
    const cutoff = this.now() - DAY_MS;
    const list = (this.used.get(key) || []).filter(t => t > cutoff);
    this.used.set(key, list);
    return list;
  }
  // Do we still have requests left (per minute and per day) for this one?
  _hasBudget(p) {
    const list = this._recent(p);
    if (p.perDay && list.length >= p.perDay) return false;
    if (p.perMin && list.filter(t => t > this.now() - 60_000).length >= p.perMin) return false;
    return true;
  }
  _record(p) { this._recent(p).push(this.now()); }

  async generate(input) {
    const system = buildSystemPrompt(input.host);
    const user = buildTurnPrompt(input);
    let tried = false;

    for (const p of this.providers) {
      if (this._isCool(p.id)) continue;
      if (!this._hasBudget(p)) continue;

      for (let attempt = 1; attempt <= ATTEMPTS_PER_MODEL; attempt++) {
        if (attempt > 1 && !this._hasBudget(p)) break;
        tried = true;
        try {
          this._record(p);
          const res = await p.client.chat.completions.create({
            model: p.model,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user }
            ],
            temperature: 0.9,
            max_tokens: input.mode === 'opponent' ? 600 : 1200,
            // Some models (Groq's gpt-oss) fail Groq's strict JSON check, so for those
            // we skip it and just read the JSON out of the answer ourselves.
            ...(p.jsonMode === false ? {} : { response_format: { type: 'json_object' } }),
            // gpt-oss "thinks" first, and that thinking used up max_tokens: the answer came back
            // empty or cut off ("unusable answer"). Low effort keeps the thinking short.
            ...(/gpt-oss/i.test(p.model) ? { reasoning_effort: 'low' } : {})
          });
          const viewerText = [...(input.bundle?.chats || []).map(c => c.text), input.opponent?.text || '', input.topic || ''].join(' ');
          const lines = parseLines(res?.choices?.[0]?.message?.content, { allowFood: FOOD_RE.test(viewerText), host: input.host || 'hostA' });
          this.lastError = '';
          this.lastModel = p.id;
          this.strikes.set(p.id, 0);
          return lines;
        } catch (err) {
          this.lastError = `${p.id}: ${errText(err)}`;
          const kind = classify(err);

          if (kind === 'badKey') {
            console.error(`[brain] ${p.id}: the API key was rejected. Check the key in your settings.`);
            for (const q of this.providers) if (q.client === p.client) this._cool(q.id, BAD_KEY_COOLDOWN_MS);
            break; // try the next provider (maybe another company)
          }
          if (kind === 'badModel') {
            console.error(`[brain] ${p.id}: this model name does not exist. Check the model name in your settings.`);
            this._cool(p.id, BAD_KEY_COOLDOWN_MS);
            break;
          }
          if (kind === 'rateLimit') {
            // 30s the first time, then longer if it keeps happening (daily limit used up)
            const n = this.strikes.get(p.id) || 0;
            const ms = Math.min(RATE_LIMIT_COOLDOWN_MS * 2 ** n, 60_000); // max 1 minute, so Groq (the better writer) comes back fast
            this.strikes.set(p.id, n + 1);
            console.error(`[brain] ${p.id} is rate limited, using the next one for ${Math.round(ms / 1000)}s`);
            this._cool(p.id, ms);
            break;
          }
          if (kind === 'server') {
            console.error(`[brain] ${p.id} unavailable: ${errText(err)}`);
            this._cool(p.id, SERVER_COOLDOWN_MS);
            break;
          }
          // Unusable answer: try this one once more, then the next one.
          console.error(`[brain] ${p.id} gave an unusable answer (try ${attempt}/${ATTEMPTS_PER_MODEL}): ${errText(err)}`);
        }
      }
    }
    if (!tried && !this.lastError) this.lastError = 'all models are cooling down or out of requests';
    return null;
  }
}

module.exports = { Brain, parseLines, BadAnswer, stripNameOpener };