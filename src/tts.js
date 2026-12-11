// Voice: turns a line of text into speech with Deepgram (Aura-2).
// If it fails for any reason, synth() returns null and the stage page uses the
// free browser voice for that line, so the show never goes silent.

const TIMEOUT_MS = 6000;
const BAD_KEY_PAUSE_MS = 10 * 60_000;
const MAX_CHARS = 1500; // Deepgram's limit is 2000 per request

// The voice reads this aloud: no emojis, "..." becomes a short pause, ends with punctuation.
function speechText(text) {
  let s = String(text)
    .replace(/[\p{Extended_Pictographic}️‍]/gu, '')
    .replace(/\.{2,}|…/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/,\s*,/g, ',')
    .replace(/,\s*([.!?])/g, '$1')
    .replace(/[,\s]+$/, '')
    .trim();
  if (s && !/[.!?]$/.test(s)) s += '.';
  return s;
}

class DeepgramTts {
  constructor({ apiKey, fetchImpl = fetch, now = Date.now }) {
    this.apiKey = apiKey;
    this.fetch = fetchImpl;
    this.now = now;
    this.pausedUntil = 0;
    this.chars = 0;
    this.log = [];            // { t, chars } for the last 24 hours
    this.lastError = '';
  }

  // For the control page: how much voice was made in the last 24 hours, and is it working.
  usage() {
    const cutoff = this.now() - 24 * 3600_000;
    this.log = this.log.filter(x => x.t > cutoff);
    return {
      chars: this.log.reduce((n, x) => n + x.chars, 0),
      requests: this.log.length,
      pausedSeconds: Math.max(0, Math.ceil((this.pausedUntil - this.now()) / 1000)),
      lastError: this.lastError
    };
  }

  async synth(text, voiceId) {
    const clean = speechText(text).slice(0, MAX_CHARS);
    if (!clean) return null;
    if (this.now() < this.pausedUntil) return null;

    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const res = await this.fetch(
          `https://api.deepgram.com/v1/speak?model=${encodeURIComponent(voiceId)}&encoding=mp3`,
          {
            method: 'POST',
            headers: { Authorization: `Token ${this.apiKey}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: clean }),
            signal: AbortSignal.timeout(TIMEOUT_MS)
          }
        );

        if (!res.ok) {
          this.lastError = `Deepgram HTTP ${res.status}`;
          console.error(`[voice] ${this.lastError}`);
          if (res.status === 401 || res.status === 402 || res.status === 403) {
            console.error('[voice] Deepgram key rejected or out of credit. Using the browser voice for 10 minutes.');
            this.pausedUntil = this.now() + BAD_KEY_PAUSE_MS;
            return null;
          }
          if ((res.status === 429 || res.status >= 500) && attempt === 1) {
            await new Promise(r => setTimeout(r, 400));
            continue;
          }
          return null;
        }

        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 1000) { this.lastError = 'audio too small'; return null; }

        this.chars += clean.length;
        this.log.push({ t: this.now(), chars: clean.length });
        this.lastError = '';
        return { mime: 'audio/mpeg', base64: buf.toString('base64') };
      } catch (err) {
        this.lastError = String(err?.message || err).slice(0, 120);
        console.error('[voice] request failed:', this.lastError);
        return null; // timeout or network problem: no retry, keep the show moving
      }
    }
    return null;
  }
}

module.exports = { DeepgramTts, speechText };
