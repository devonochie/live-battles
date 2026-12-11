// The battle: score gap, who is ahead, the timer you start yourself, the reply style and the boosts.
// It only keeps the state and decides WHEN a pre-written call is due (countdowns, gift asks).
// The Show speaks what comes out of here (see show.js), the control page changes it (see server.js).

const L = require('./lines');

const FINAL_MS = 30_000;
const ASK_MIN_GAP_MS = 20_000;        // at least this long between two gift asks
const ASK_MIN_GAP_FINAL_MS = 15_000;  // a little faster in the last 30 seconds
const ASK_MAX_PER_MIN = 3;            // "a few times a minute", never more
const ASK_AFTER_CALL_MS = 6_000;      // no ask right after a countdown or boost call
const STYLES = ['roast', 'calm', 'charming'];
const LEADS = ['winning', 'losing', 'tied'];
const BOOSTS = ['glove', 'x2', 'x3'];

class Battle {
  // onChange(snapshot): state changed. onSay(lines, kind): an urgent pre-written call is due now.
  // onBoost(kind): a boost button was pressed (the stage shows a banner for 2 seconds).
  constructor({ now = Date.now, onChange, onSay, onBoost, onFinal } = {}) {
    this.now = now;
    this.onChange = onChange || (() => {});
    this.onSay = onSay || (() => {});
    this.onBoost = onBoost || (() => {});
    this.onFinal = onFinal || (() => {});
    this.style = 'roast';
    this._reset();
    this.timer = setInterval(() => this.tick(), 500);
    if (this.timer.unref) this.timer.unref();
  }

  _reset() {
    this.active = false;
    this.endsAt = 0;
    this.gap = 0;            // score gap: +120 = we are 120 ahead, -120 = we are 120 behind
    this.lead = 'tied';      // winning | losing | tied
    this.final = false;      // the last 30 seconds
    this.fired = new Set();  // countdown calls already spoken
    this.askTimes = [];
    this.lastCallAt = 0;
    this.lastBoost = null;   // { kind, at }
  }

  remainingMs() { return this.active && this.endsAt ? Math.max(0, this.endsAt - this.now()) : 0; }

  snapshot() {
    return {
      type: 'battle', active: this.active, endsAt: this.endsAt, remainingMs: this.remainingMs(),
      gap: this.gap, lead: this.lead, final: this.final, style: this.style,
      lastBoost: this.lastBoost, serverNow: this.now()
    };
  }
  _changed() { this.onChange(this.snapshot()); }

  // You press "Start battle": the timer runs from now.
  start(seconds = 300) {
    const s = Math.min(Math.max(Math.round(Number(seconds) || 300), 10), 3600);
    this._reset();
    this.active = true;
    this.endsAt = this.now() + s * 1000;
    this.lastCallAt = this.now();
    // the opening countdown is only spoken for a fresh battle
    this.fired.add('start');
    if (s <= 60) this.fired.add('min1');
    if (s <= 30) { this.fired.add('sec30'); this.final = true; }
    if (s <= 10) this.fired.add('sec10');
    if (s <= 5) this.fired.add('sec5');
    this.onSay(L.countdown.start(), 'start');
    this._changed();
    return true;
  }

  // You press "End battle" (or the timer reaches zero).
  stop({ silent = false } = {}) {
    if (!this.active) return false;
    const lead = this.lead;
    this.active = false;
    this.endsAt = 0;
    this.final = false;
    if (!silent) this.onSay(L.countdown.end(lead), 'end');
    this._changed();
    return true;
  }

  // Typing a gap also sets who is ahead (+ winning, - losing, 0 tied). The state buttons can still override it.
  setGap(n) {
    const g = Math.max(-1e9, Math.min(1e9, Math.round(Number(n) || 0)));
    this.gap = g;
    this.lead = g > 0 ? 'winning' : g < 0 ? 'losing' : 'tied';
    this._changed();
    return g;
  }

  setLead(lead) {
    if (!LEADS.includes(lead)) return false;
    this.lead = lead;
    // keep the gap's sign in line with the button (the number itself is kept)
    if (lead === 'tied') this.gap = 0;
    else if (lead === 'winning' && this.gap < 0) this.gap = Math.abs(this.gap);
    else if (lead === 'losing' && this.gap > 0) this.gap = -Math.abs(this.gap);
    this._changed();
    return true;
  }

  // "Last 30 seconds" button (the timer sets it by itself too)
  setFinal(on = true) {
    const was = this.final;
    this.final = !!on;
    if (this.final && !was) {
      this.fired.add('sec30');
      this.lastCallAt = this.now();
      this.onSay(L.countdown.sec30(this.lead), 'sec30');
      this.onFinal();
    }
    this._changed();
    return true;
  }

  setStyle(style) {
    if (!STYLES.includes(style)) return false;
    this.style = style;
    this._changed();
    return true;
  }

  // Glove / x2 / x3 pressed: the stage shows a banner for 2 seconds and the host tells the viewers to use it now.
  boost(kind) {
    if (!BOOSTS.includes(kind)) return false;
    this.lastBoost = { kind, at: this.now() };
    this.lastCallAt = this.now();
    this.onBoost(kind);
    this.onSay(L.boostCall(kind), 'boost');
    this._changed();
    return true;
  }

  // Called every half second: the timed calls.
  tick() {
    if (!this.active || !this.endsAt) return;
    const left = this.remainingMs();
    const due = (key, atMs, fn) => {
      if (left <= atMs && !this.fired.has(key)) {
        this.fired.add(key);
        this.lastCallAt = this.now();
        fn();
      }
    };
    due('min1', 60_000, () => this.onSay(L.countdown.min1(), 'min1'));
    due('sec30', FINAL_MS, () => { this.final = true; this.onSay(L.countdown.sec30(this.lead), 'sec30'); this.onFinal(); this._changed(); });
    due('sec10', 10_000, () => this.onSay(L.countdown.sec10(), 'sec10'));
    due('sec5', 5_000, () => this.onSay(L.countdown.sec5(), 'sec5'));
    if (left <= 0) this.stop();
  }

  // Asked by the Show in a quiet moment. Returns a pre-written line, or null when we should not ask now.
  // Only when we are LOSING, never more than ASK_MAX_PER_MIN a minute, never right after another call.
  nextAsk() {
    if (!this.active || this.lead !== 'losing') return null;
    const t = this.now();
    this.askTimes = this.askTimes.filter(x => t - x < 60_000);
    if (this.askTimes.length >= ASK_MAX_PER_MIN) return null;
    const last = this.askTimes[this.askTimes.length - 1] || 0;
    if (t - last < (this.final ? ASK_MIN_GAP_FINAL_MS : ASK_MIN_GAP_MS)) return null;
    if (t - this.lastCallAt < ASK_AFTER_CALL_MS) return null;
    this.askTimes.push(t);
    return L.giftAsk(this.style, this.final);
  }

  // What the AI should know (see prompt.js)
  mood() {
    return {
      active: this.active, lead: this.lead, final: this.final, style: this.style,
      gap: this.gap, leftSeconds: Math.round(this.remainingMs() / 1000)
    };
  }

  close() { clearInterval(this.timer); }
}

module.exports = { Battle, STYLES, LEADS, BOOSTS };
