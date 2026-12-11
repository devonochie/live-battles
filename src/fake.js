// A pretend TikTok LIVE, for testing without being live.
// It is only used when you start with:  npm run fake
// Same event shapes as the real source (see tiktok.js).

const NAMES = ['mo_gamer', 'sara.k', 'bigtony99', 'luna_dxb', 'khalid', 'noor', 'jay_official', 'fatima'];
const CHATS = [
  'hello everyone!', 'first time here', 'lol that was funny', 'where are you from?',
  'where is Marcus?', 'where is Kemi', 'play some music', 'can you say hi to me',
  'what is the topic today', 'love this show'
];
const GIFTS = [['Rose', 1], ['Heart', 5], ['Finger Heart', 5], ['Hand Heart', 100], ['Sunglasses', 199], ['Music Mate', 299], ['Galaxy', 1000], ['Lion', 29999]];

const pick = a => a[Math.floor(Math.random() * a.length)];

class FakeSource {
  constructor({ onEvent }) {
    this.onEvent = onEvent;
    this.timer = null;
    this.likes = 0;
  }

  start() {
    this.onEvent({ type: 'status', message: 'FAKE MODE: these are pretend viewers, not TikTok', time: Date.now() });
    this.timer = setInterval(() => this._tick(), 1500);
  }

  stop() { clearInterval(this.timer); }

  _tick() {
    const user = pick(NAMES);
    const who = { user, nickname: user };
    const r = Math.random();
    let e;
    if (r < 0.40) e = { type: 'chat', ...who, comment: pick(CHATS) };
    else if (r < 0.65) e = { type: 'join', ...who };
    else if (r < 0.75) {
      const [giftName, each] = pick(GIFTS);
      const count = 1 + Math.floor(Math.random() * 3);
      e = { type: 'gift', ...who, giftName, count, each, diamonds: each * count };
    } else if (r < 0.85) e = { type: 'follow', ...who };
    else if (r < 0.90) e = { type: 'share', ...who };
    else {
      const taps = 1 + Math.floor(Math.random() * 15);
      this.likes += taps;
      e = { type: 'like', ...who, likeCount: taps, total: this.likes };
    }
    this.onEvent({ ...e, time: Date.now() });
  }
}

module.exports = { FakeSource };


// A pretend battle, to try everything without going live (only with `npm run fake`).
// It starts a 90 second battle, moves the score up and down, makes the "opponent" talk and presses the boosts.
const OPPONENT_SAYS = [
  ['hello everyone, ready to lose?', 'greeting'],
  ['your stream is boring', 'insult'],
  ['why do you talk so much?', 'question'],
  ['I bet you cannot win one round', 'challenge'],
  ['you are not even funny', 'insult'],
  ['what is your favourite thing to do on a Sunday?', 'question']
];

class FakeBattle {
  constructor({ battle, show }) {
    this.battle = battle;
    this.show = show;
    this.timers = [];
  }

  get running() { return this.timers.length > 0; }

  start(seconds = 90) {
    this.stop();
    const b = this.battle;
    b.start(seconds);
    b.setGap(-60);
    const every = (ms, fn) => this.timers.push(setInterval(fn, ms));
    every(4000, () => { // the score drifts
      if (!b.active) return this.stop();
      b.setGap(b.gap + Math.round((Math.random() - 0.55) * 90));
    });
    let i = 0;
    this.timers.push(setTimeout(() => this.show.opponent({ text: OPPONENT_SAYS[0][0], kind: OPPONENT_SAYS[0][1] }), 3000));
    every(18000, () => { // the opponent talks
      i = (i + 1) % OPPONENT_SAYS.length;
      const [text, kind] = OPPONENT_SAYS[i];
      this.show.opponent({ text, kind });
    });
    every(27000, () => b.boost(['glove', 'x2', 'x3'][Math.floor(Math.random() * 3)])); // a boost now and then
    return true;
  }

  stop() {
    this.timers.forEach(t => { clearInterval(t); clearTimeout(t); });
    this.timers = [];
  }
}

module.exports.FakeBattle = FakeBattle;
