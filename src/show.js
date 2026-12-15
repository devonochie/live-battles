// The show: one host, one loop.
//
// What the host says, in this order of importance (the loop checks them top to bottom, every time):
//   1. urgent pre-written calls      countdowns, boost calls, battle start / end        (no AI)
//   2. a reply to the opponent       from the control page                              (AI, with a pre-written fallback)
//   3. the opening                   once, when the show starts                         (no AI)
//   3b. director jobs                "Say my exact words" / "Answer this one comment" from the control page
//   3c. new joiners                  only when the "Greet new joiners" switch is ON (any mode)
//   4. viewer activity               gifts, "where is Marcus?", chat, joins, follows... (chat comments use the AI,
//                                    everything else is pre-written)
//   5. quiet moments                 a gift ask when we are losing, or a short hype line (no AI)
//
// DIRECTOR MODES (control page: "keep doing this until I change it"). The default is 'auto' = everything above,
// exactly like before. The other modes narrow it down:
//   greet     greet the room (and new joiners) every few minutes, or when you press the button
//   chat      answer chat comments only
//   talk      keep talking about the subject you typed
//   free      keep talking to the viewers (funny stories, teasing)
//   opponent  focus on the opponent: only replies to what you send with the opponent buttons
//   quiet     say nothing (gifts are still thanked, countdowns are still spoken)
// Commands arrive through the normal "topic" route as text starting with "!cmd " (see direct()).
//
// Rules that keep the old app's good behaviour:
//  - If the AI fails, the chat comments go back in the queue (nothing is lost).
//  - Lines are only spoken one after another; the next one waits until the last is finished.
//  - Pause cuts the voice at once.

const { randomUUID } = require('node:crypto');
const { PERSONAS } = require('./personas');
const { describeTurn } = require('./turn');
const { clockText } = require('./clock');
const { cleanComment, isSafeComment, isOffLimits } = require('./filter');
const L = require('./lines');

const TURN_GAP_MS = 500;           // quiet moment between turns
const RETRY_AFTER_FAIL_MS = 3000;
const IDLE_POLL_MS = 400;
const IDLE_GAP_MS = 20_000;        // quiet talk without a battle
const IDLE_GAP_BATTLE_MS = 13_000; // quiet talk during a battle
const TOPIC_GAP_MS = 25_000;       // an AI thought about the topic (only when you set a topic)
const GREET_GAP_MS = 20_000;       // join greetings, at most this often
const GREET_GAP_BATTLE_MS = 45_000;
const CLOSING_TRIES = 2;
const GIFT_CUT_GAP_MS = 8_000;     // a gift cuts into a chat answer after the current line, at most this often
const HISTORY_KEEP = 30;
const MAX_WAITING_OPPONENT = 3;
const OPPONENT_LOG_KEEP = 4;          // how many earlier opponent messages the host remembers
const OPPONENT_LOG_MAX_AGE_MS = 20 * 60_000;
const PREFIX = '!cmd ';
const MODES = ['auto', 'greet', 'chat', 'talk', 'free', 'opponent', 'quiet'];
const JOIN_GAP_MS = 12_000;        // "Greet new joiners" switch: at most one welcome every 12 seconds
const TALK_GAP_MS = 3_000;         // talk / free modes: a short rest between two AI turns
const ASKING = /\b(say hi|type\s+\w+|in the chat|tell us|let us know|drop (a|your)|what do you (think|say|guys)|who is (right|wrong)|agree or disagree|vote)\b/i;
const HELLOS = [
  'Hi everyone! Welcome to the live. So happy you are here.',
  'Hello hello! Come in and relax, we are going to have fun.',
  'Hey everyone! Good to see you. Stay with me.'
];

const sleepReal = ms => new Promise(r => setTimeout(r, ms));

class Show {
  constructor({ queue, brain, sink, memory = null, battle = null, now = Date.now, sleep = sleepReal, onState, onTurn }) {
    this.queue = queue;
    this.brain = brain;   // may be null (no AI key): the pre-written lines still work
    this.sink = sink;
    this.memory = memory;
    this.battle = battle;
    this.now = now;
    this.sleep = sleep;
    this.onState = onState || (() => {});
    this.onTurn = onTurn || (() => {});

    this.running = false;
    this.paused = false;
    this.closing = false;
    this.opening = false;
    this.topic = null;
    this.history = [];
    this.lastSpokeAt = 0;
    this.lastGreetAt = 0;
    this.lastTopicAt = 0;
    this.rev = 0;            // bumps when pause/topic/stop/host change make a half-written turn out of date
    this.loop = null;
    this.holds = 0;          // > 0 while something owns the stage and the host must stay quiet (see hold())
    this.host = 'hostA';     // Today's host: the one character on stage (hostA = Kemi, hostB = Marcus)

    this.scripted = [];      // urgent pre-written calls: { lines, kind }
    this.opponentQ = [];     // replies to the opponent being written / waiting to be spoken
    this.opponentLog = [];   // what the opponent said earlier and how we answered: { text, kind, reply, at }

    this.cut = false;        // stop after the line being spoken
    this.speaking = false;
    this.turnHasChat = false;
    this.lastCutAt = 0;
    this.queue.onUrgent = kind => this._urgent(kind);

    // director
    this.mode = 'auto';
    this.modeText = '';
    this.questions = true;   // false = the host never asks the chat anything
    this.once = null;        // one-time job: { kind: 'say' | 'reply', text, name, ref, id, tries }
    this.onceId = 0;
    this.fresh = false;      // a button was just pressed: act now
    this.joinSwitch = false; // greet new joiners by name, whatever else the host is doing
    this.lastJoinAt = 0;
    this.joinCount = 0;
    this.greetMin = 3;       // greet mode: greet every N minutes (0 = only when you press Greet)
    this.lastModeGreetAt = 0;
    this.helloCount = 0;
  }

  get hostName() { return PERSONAS[this.host].name; }
  get otherId() { return this.host === 'hostA' ? 'hostB' : 'hostA'; }

  // A gift arrived while the host answers chat: cut in after the current line, so the thank-you comes fast.
  _urgent(kind) {
    if (!this.running || this.paused || this.closing || this.holds > 0) return;
    if (kind !== 'gift') return;
    if (this.now() - this.lastCutAt < GIFT_CUT_GAP_MS) return;
    if (this.speaking && this.turnHasChat) { this.lastCutAt = this.now(); this.cut = true; }
  }

  // ---- controls ----
  start() {
    if (this.running) return false;
    this.running = true;
    this.paused = false;
    this.closing = false;
    this.opening = true;
    this.topic = null;
    this.history = [];
    this.scripted = [];
    this.opponentQ = [];
    this.opponentLog = [];
    this.mode = 'auto';
    this.modeText = '';
    this.once = null;
    this.onceId++;
    this.fresh = false;
    this.lastSpokeAt = this.now();
    this.rev++;
    this.loop = this._run();
    this._state();
    return true;
  }

  // Ends the show politely: the host says goodbye, then stops.
  stop() {
    if (!this.running || this.closing) return false;
    this.closing = true;
    this.paused = false;
    this.scripted = [];
    this.opponentQ = [];
    this.rev++;
    this._state();
    return true;
  }

  // Pause cuts the voice immediately (if the sink can), it does not wait for the sentence to end.
  pause() {
    if (!this.running) return;
    this.paused = true;
    this.scripted = [];
    this.opponentQ = [];
    this.rev++;
    if (this.sink.interrupt) this.sink.interrupt();
    this._state();
  }
  resume() { if (this.running) { this.paused = false; this._state(); } }

  // Today's host: swaps the avatar, the voice and the personality. A turn that is being written
  // or spoken belongs to the old host, so it is dropped (like Pause) and the next turn is the new host's.
  setHost(id) {
    if (!PERSONAS[id] || id === this.host) return false;
    this.host = id;
    this.scripted = [];
    this.opponentQ = [];
    this.rev++;
    if (this.running && this.sink.interrupt) this.sink.interrupt();
    this._state();
    return true;
  }

  // Something is about to take over the stage: cut the voice now and keep the host quiet
  // until the returned function is called. Gifts and chat wait in the queue.
  hold() {
    this.holds++;
    this.rev++;
    if (this.sink.interrupt) this.sink.interrupt();
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.holds = Math.max(0, this.holds - 1);
    };
  }

  // Optional: a topic the host says short thoughts about when it is quiet (this is the only quiet-time AI use).
  setTopic(text) {
    const raw = String(text ?? '');
    if (raw.startsWith(PREFIX)) {       // a director command from the control page
      try { return this.direct(JSON.parse(raw.slice(PREFIX.length))); } catch (e) { return false; }
    }
    const t = raw.trim().slice(0, 200);
    if (!this.running || this.closing || !t) return false;
    this.topic = t;
    this.lastTopicAt = 0;
    this.rev++;
    this._state();
    return true;
  }

  clearQueue() {
    const n = this.queue.flush();
    this.rev++; // a turn being written right now is based on old activity
    this._state();
    return n;
  }

  clearTopic() {
    if (!this.running || this.closing || !this.topic) return false;
    this.topic = null;
    this.rev++;
    this._state();
    return true;
  }

  // ---- director ----
  // Short keys, so the whole command fits in the topic text:
  //   { k: 'mode', m: 'chat' | 'greet' | 'talk' | 'free' | 'opponent' | 'quiet' | 'auto', t: 'subject for talk' }
  //   { k: 'say' | 'reply', t: 'words / comment', n: 'viewer name', r: 'start of the comment' }
  //   { k: 'questions', on: true | false }   { k: 'joiners', on: true | false }   { k: 'greetEvery', min: 0 | 1 | 3 | 5 | 10 }
  direct(c) {
    if (!c || typeof c !== 'object' || !this.running || this.closing) return false;
    const clean = (v, n) => String(v ?? '').trim().slice(0, n);
    const kind = c.k ?? c.kind;
    const text = clean(c.t ?? c.text, 120);

    if (kind === 'questions') { this.questions = !!c.on; this._changed(false); return true; }
    if (kind === 'joiners') {
      this.joinSwitch = !!c.on;
      this.queue.takeQuickJoins(200, 10 * 60_000); // only people who join from now on
      this._state();
      return true;
    }
    if (kind === 'greetEvery') {
      const m = Number(c.min ?? c.minutes);
      if (![0, 1, 3, 5, 10].includes(m)) return false;
      this.greetMin = m;
      this._state();
      return true;
    }
    if (kind === 'mode') {
      const mode = c.m ?? c.mode;
      if (!MODES.includes(mode)) return false;
      if (mode === 'talk' && !text) return false;
      this.mode = mode;
      this.modeText = mode === 'talk' ? text : '';
      this.once = null;
      this.onceId++;
      this._changed(true);
      if (mode === 'quiet' && this.sink.interrupt) this.sink.interrupt();
      return true;
    }
    if ((kind === 'say' || kind === 'reply') && text) {
      this.once = { kind, text, name: clean(c.n ?? c.name, 30), ref: clean(c.r ?? c.ref, 60), id: ++this.onceId, tries: 0 };
      this._changed(true);
      return true;
    }
    return false;
  }

  // A button was pressed: whatever is being written is out of date, and the new thing starts now.
  _changed(fresh = true) {
    if (fresh) this.fresh = true;
    this.rev++;
    this._state();
  }

  // Removes the viewer's comment from the waiting queue, so the AI does not answer it a second time
  // after you answered it yourself. Matches on NAME + the start of the comment; without a name it uses the text alone.
  _dropComment(name, ref) {
    const norm = s => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const n = norm(name);
    const r = norm(ref);
    const chats = this.queue.chats;
    let idx = -1;
    if (n) {
      for (let i = chats.length - 1; i >= 0; i--) {
        if (norm(chats[i].name) !== n) continue;
        if (!r || norm(chats[i].text).startsWith(r)) { idx = i; break; }
      }
    }
    if (idx < 0 && r.length >= 6) {
      for (let i = chats.length - 1; i >= 0; i--) {
        if (norm(chats[i].text).startsWith(r)) { idx = i; break; }
      }
    }
    if (idx < 0) return false;
    chats.splice(idx, 1);
    return true;
  }

  // An urgent pre-written call (countdown, boost call, battle start / end). Spoken as soon as the current line is over.
  say(lines, { kind = 'call' } = {}) {
    if (!this.running || this.closing || !lines || !lines.length) return false;
    this.scripted.push({ lines, kind });
    if (this.speaking) this.cut = true;
    return true;
  }

  // What the opponent said (control page). The AI starts writing the reply right away, in parallel,
  // so it is ready as soon as the host has finished the current line. If the AI fails, a pre-written reply is used.
  opponent({ text = '', kind = 'other' } = {}) {
    if (!this.running || this.closing) return false;
    let t = cleanComment(String(text || '')).slice(0, 220);
    let k = ['greeting', 'insult', 'question', 'challenge'].includes(kind) ? kind : 'other';
    if (t && !isSafeComment(t)) { t = ''; k = 'insult'; }       // a bad word: the words are never repeated, only answered
    else if (t && isOffLimits(t)) { t = ''; k = 'other'; }      // race / religion bait: the host does not go there
    // what the host already knows about this opponent (not including this message)
    const now = this.now();
    this.opponentLog = this.opponentLog.filter(e => now - e.at <= OPPONENT_LOG_MAX_AGE_MS);
    const earlier = this.opponentLog.slice(-OPPONENT_LOG_KEEP).map(e => ({ ...e }));
    const entry = { text: t, kind: k, reply: '', at: now };
    this.opponentLog.push(entry);
    while (this.opponentLog.length > OPPONENT_LOG_KEEP * 2) this.opponentLog.shift();
    const item = { text: t, kind: k, host: this.host, promise: null, entry };
    item.promise = this._generate({
      mode: 'opponent', opponent: { text: t, kind: k }, opponentHistory: earlier, lineCount: 2
    });
    this.opponentQ.push(item);
    while (this.opponentQ.length > MAX_WAITING_OPPONENT) this.opponentQ.shift();
    if (this.speaking) this.cut = true;
    return true;
  }

  // standby | opening | lobby | discussion | closing  (the stage page shows this on screen)
  phase() {
    if (!this.running) return 'standby';
    if (this.closing) return 'closing';
    if (this.opening) return 'opening';
    return this.topic ? 'discussion' : 'lobby';
  }

  state() {
    return {
      host: this.host,
      phase: this.phase(),
      running: this.running,
      paused: this.paused,
      closing: this.closing,
      topic: this.topic,
      mode: this.mode,
      modeText: this.modeText,
      greetMin: this.greetMin,
      joinSwitch: this.joinSwitch,
      questions: this.questions,
      waiting: this.queue.size,
      problem: (this.brain && this.brain.lastError) || ''
    };
  }

  _state() { this.onState(this.state()); }

  // ---- the AI (only for opponent replies, chat comments and the optional topic) ----
  async _generate(extra) {
    if (!this.brain) return null;
    try {
      const m = this.battle ? this.battle.mood() : null;
      const lines = await this.brain.generate({
        host: this.host,
        history: this.history.slice(-6),
        clock: clockText(this.now()),
        battle: m,
        style: this.battle ? this.battle.style : 'roast', // the prompt only uses it for opponent replies
        noQuestions: !this.questions,
        ...extra
      });
      if (!Array.isArray(lines) || !lines.length) return null;
      if (!this.questions) {
        const kept = lines.filter(l => !ASKING.test(l.text));
        if (kept.length) return kept;
      }
      return lines;
    } catch (err) {
      console.error('[show] brain crashed:', err);
      return null;
    }
  }

  // ---- the loop ----
  async _run() {
    let closingFails = 0;
    try {
      while (this.running) {
        if (this.paused || this.holds > 0) { await this.sleep(300); continue; }
        const rev = this.rev;

        // the goodbye
        if (this.closing) {
          const board = this.memory ? this.memory.leaderboard().slice(0, 3).map(u => u.name) : [];
          const spoken = await this._speak(L.goodbye(board), rev);
          if (spoken > 0 || ++closingFails >= CLOSING_TRIES) break;
          await this.sleep(RETRY_AFTER_FAIL_MS);
          continue;
        }

        // 1. urgent pre-written calls
        if (this.scripted.length) {
          const item = this.scripted.shift();
          await this._speak(item.lines, rev);
          continue;
        }

        // 2. a reply to the opponent
        if (this.opponentQ.length) {
          const item = this.opponentQ.shift();
          let lines = await item.promise;
          if (item.host !== this.host) continue;                       // the host was switched meanwhile
          if (!lines) lines = L.opponentFallback(item.kind);
          this.onTurn({ instruction: 'opponent', activity: `OPPONENT (${item.kind}): ${item.text || '(no words)'}` });
          const spokenN = await this._speak(lines.slice(0, 2), rev);
          if (item.entry) item.entry.reply = lines.slice(0, Math.max(1, spokenN)).map(l => l.text).join(' ').slice(0, 200);
          continue;
        }

        // 3. the opening
        if (this.opening) {
          const spoken = await this._speak(L.opening(this.hostName), rev);
          if (spoken > 0) { this.opening = false; this._state(); }
          await this.sleep(TURN_GAP_MS);
          continue;
        }

        // 3b. a one-time director job (say my words / answer this comment)
        if (this.once) {
          await this._runOnce(rev);
          await this.sleep(TURN_GAP_MS);
          continue;
        }

        // 3c. new joiners, when your "Greet new joiners" switch is ON (gifts first)
        if (this.joinSwitch && !this.queue.gifts.length && this._joinDue()) {
          await this._speak(this._joinLines(), rev);
          continue;
        }

        // director modes: the host keeps doing the one thing you picked
        if (this.mode !== 'auto') {
          await this._directed(rev);
          await this.sleep(IDLE_POLL_MS);
          continue;
        }

        // 4. viewer activity
        const bundle = this.queue.nextTurn();
        if (!bundle.empty) {
          await this._viewerTurn(bundle, rev);
          await this.sleep(TURN_GAP_MS);
          continue;
        }

        // 5. quiet moment
        await this._idle(rev);
        await this.sleep(IDLE_POLL_MS);
      }
    } catch (err) {
      console.error('[show] stopped by an error:', err);
    } finally {
      this.speaking = false;
      this.running = false;
      this.paused = false;
      this.closing = false;
      this.topic = null;
      this.scripted = [];
      this.opponentQ = [];
      this.mode = 'auto';
      this.modeText = '';
      this.once = null;
      this._state();
    }
  }

  // ---- director jobs ----
  _joinDue() {
    return this.now() - this.lastJoinAt >= JOIN_GAP_MS && this.queue.hasFreshJoins(60_000);
  }

  _joinLines() {
    this.lastJoinAt = this.now();
    return L.greetJoins(this.queue.takeQuickJoins(3, 60_000), 0);
  }

  _hello() {
    const text = HELLOS[this.helloCount++ % HELLOS.length];
    return [{ text, emotion: 'happy', gesture: 'wave' }];
  }

  // "Say my exact words" and "Answer this one comment".
  async _runOnce(rev) {
    const o = this.once;
    this.once = null;
    if (!o) return;
    this._dropComment(o.name, o.ref || (o.kind === 'reply' ? o.text : ''));

    if (o.kind === 'say') {
      this.onTurn({ instruction: 'director', activity: `DIRECTOR says: ${o.text}` });
      await this._speak([{ text: o.text, emotion: 'happy', gesture: 'explain' }], rev);
      return;
    }

    const name = o.name || 'friend';
    const bundle = {
      gifts: [], follows: [], shares: [], milestones: [],
      chats: [{ name, text: o.text }], joins: { names: [], more: 0 }, empty: false
    };
    this.onTurn({ instruction: 'director', activity: `DIRECTOR: answer ${name}: ${o.text}` });
    const lines = await this._generate({ mode: 'chat', bundle, notes: [], lineCount: 2 });
    if (rev !== this.rev) return; // you pressed something newer
    if (lines) { await this._speak(lines.slice(0, 3), rev); return; }
    // the AI failed: try again, unless you pressed something newer
    if (o.id === this.onceId && !this.once && o.tries < 2) { o.tries++; this.once = o; }
    await this.sleep(RETRY_AFTER_FAIL_MS);
  }

  // One step of a director mode (everything except 'auto').
  async _directed(rev) {
    const m = this.mode;
    const b = this.battle;

    // gifts are always thanked, and in chat mode the comments are answered
    const bundle = this.queue.nextTurn({ only: m === 'chat' ? ['gifts', 'chats'] : ['gifts'] });
    if (!bundle.empty) {
      await this._viewerTurn(bundle, rev);
      await this.sleep(TURN_GAP_MS);
      return;
    }

    if (m === 'greet') {
      const t = this.now();
      const due = this.fresh || (this.greetMin > 0 && t - this.lastModeGreetAt >= this.greetMin * 60_000);
      if (due) {
        this.fresh = false;
        this.lastModeGreetAt = t;
        const names = this.queue.takeQuickJoins(6, 120_000);
        await this._speak([...this._hello(), ...L.greetJoins(names, 0)], rev);
        return;
      }
    } else if (m === 'talk' || m === 'free') {
      const justPressed = this.fresh;
      this.fresh = false;
      if (!justPressed && this.now() - this.lastSpokeAt < TALK_GAP_MS) return;
      const instruction = m === 'talk'
        ? `Talk ONLY about this: "${this.modeText}". Continue from what you already said and add something new. Do not greet anyone and do not talk about the chat.`
        : 'Just talk to your viewers: a new short funny story or friendly teasing. Do not greet anyone and do not talk about the chat or the opponent.';
      const lines = await this._generate({ mode: 'directed', instruction, topic: m === 'talk' ? this.modeText : '', lineCount: 3 });
      if (rev !== this.rev) return;
      if (lines) await this._speak(lines.slice(0, 3), rev);
      else await this.sleep(RETRY_AFTER_FAIL_MS);
      return;
    }

    // idle in greet / chat / opponent: a gift ask when we are losing (rare). Quiet stays quiet.
    this.fresh = false;
    if (m !== 'quiet' && b && b.active) {
      const ask = b.nextAsk();
      if (ask) await this._speak([ask], rev);
    }
  }

  // Gifts, "where is Marcus?", chat, joins, follows, shares and likes.
  async _viewerTurn(bundle, rev) {
    const inBattle = !!(this.battle && this.battle.active);
    const lead = inBattle ? this.battle.lead : null;
    const board = this.memory ? this.memory.leaderboard() : [];
    const top = board.length > 1 ? board[0].name : null;
    const otherName = PERSONAS[this.otherId].name;

    // chat comments: "where is the other host?" gets a pre-written excuse, the rest goes to the AI
    let excuseLine = null;
    const aiChats = [];
    for (const c of bundle.chats) {
      if (L.asksForOtherHost(c.text, this.otherId, otherName)) {
        if (!excuseLine) excuseLine = L.excuse(this.otherId, otherName);
      } else aiChats.push(c);
    }

    this.onTurn({ instruction: 'viewers', activity: describeTurn(bundle) });

    // start the AI right away for the chat comments, and thank the gifters while it writes
    let aiPromise = null;
    if (aiChats.length) {
      const aiBundle = { gifts: [], chats: aiChats, joins: { names: [], more: 0 }, follows: [], shares: [], milestones: [], empty: false };
      const notes = this.memory ? this.memory.notesFor({ ...aiBundle, gifts: bundle.gifts }) : [];
      aiPromise = this._generate({
        mode: 'chat', bundle: aiBundle, notes,
        lineCount: Math.min(6, Math.max(2, aiChats.length * 2))
      });
    }

    const pre = [
      ...L.thanksForGifts(bundle.gifts, { top, lead }),
      ...(excuseLine ? [excuseLine] : [])
    ];
    if (pre.length) {
      this.turnHasChat = false;
      await this._speak(pre, rev);
    }

    if (aiPromise) {
      const lines = await aiPromise;
      if (rev !== this.rev) { this._putBackChats(bundle, aiChats); return; }
      if (lines) {
        this.turnHasChat = true;
        const spoken = await this._speak(lines, rev);
        this.turnHasChat = false;
        if (spoken === 0) this._putBackChats(bundle, aiChats);
      } else {
        this._putBackChats(bundle, aiChats);
        await this.sleep(RETRY_AFTER_FAIL_MS);
        return;
      }
    }

    // joins (not too often), follows, shares, likes: all pre-written
    const post = [];
    const gap = inBattle ? GREET_GAP_BATTLE_MS : GREET_GAP_MS;
    if (bundle.joins.names.length && this.now() - this.lastGreetAt >= gap) {
      post.push(...L.greetJoins(bundle.joins.names, bundle.joins.more));
      this.lastGreetAt = this.now();
    }
    post.push(...L.thanksFollows(bundle.follows));
    post.push(...L.thanksShares(bundle.shares));
    post.push(...L.thanksLikes(bundle.milestones));
    if (post.length) await this._speak(post.slice(0, 3), rev);
  }

  // The AI failed (or nothing was said): give the chat comments back so they are not lost.
  _putBackChats(bundle, aiChats) {
    const t = bundle._taken;
    if (!t) return;
    const mine = t.chats.filter(c => aiChats.some(a => a.name === c.name && a.text === c.text));
    this.queue.putBack({ _taken: { gifts: [], follows: [], shares: [], milestones: [], chats: mine, joins: [] } });
  }

  // Nothing is waiting: ask for gifts if we are losing (rarely), or say a short line, or (if you set a topic) a thought.
  async _idle(rev) {
    const b = this.battle;
    const inBattle = !!(b && b.active);
    if (inBattle) {
      const ask = b.nextAsk();
      if (ask) { await this._speak([ask], rev); return; }
    }
    const t = this.now();
    if (this.topic && !inBattle && t - this.lastTopicAt >= TOPIC_GAP_MS && t - this.lastSpokeAt >= 6000) {
      this.lastTopicAt = t;
      const lines = await this._generate({ mode: 'topic', topic: this.topic, lineCount: 2 });
      if (lines && rev === this.rev) await this._speak(lines.slice(0, 2), rev);
      return;
    }
    if (t - this.lastSpokeAt < (inBattle ? IDLE_GAP_BATTLE_MS : IDLE_GAP_MS)) return;
    await this._speak([L.idleLine(inBattle ? b.lead : null)], rev);
  }

  // There is one host on stage: every line is theirs, with their name and their voice.
  _decorate(line) {
    const p = PERSONAS[this.host];
    return { ...line, speaker: this.host, id: randomUUID(), name: p.name, voiceId: p.voiceId };
  }

  async _speak(lines, rev) {
    const decorated = lines.map(l => this._decorate(l));
    let spoken = 0;
    this.speaking = true;
    try {
      spoken = await this.sink.play(decorated, {
        shouldStop: () => this.paused || this.holds > 0 || this.cut || (rev !== this.rev && !this.closing)
      });
    } catch (err) {
      console.error('[show] speaking failed:', err);
      await this.sleep(1000);
    }
    this.speaking = false;
    this.cut = false;
    if (spoken > 0) {
      this.history.push(...decorated.slice(0, spoken));
      if (this.history.length > HISTORY_KEEP) this.history = this.history.slice(-HISTORY_KEEP);
      this.lastSpokeAt = this.now();
    }
    return spoken;
  }
}

module.exports = { Show };