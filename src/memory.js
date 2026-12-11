// What the hosts remember about people.
//  - TONIGHT (resets on Connect): who came back, regulars, top gifters, what people just said.
//  - ACROSS LIVES (saved on disk, survives Connect and restarts): how many lives a person came to,
//    when they were last here, what they said last time, how much they gifted in the past.
// Gives the AI short "notes" so it can say things like "Sam is back again" or
// "Ann, you were here two days ago and said ...".
// The file is data/viewer-memory.json (set VIEWER_MEMORY_FILE to move it). Delete it to wipe everyone.

const fs = require('node:fs');
const path = require('node:path');
const { board } = require('./leaderboard');

const REJOIN_MS = 3 * 60_000;   // a join event this long after the last one counts as "came back"
const REGULAR_CHATS = 4;        // this many comments = a regular tonight
const MAX_USERS = 3000;
const MAX_NOTES = 10;
const KEEP_SAID = 4;            // comments remembered per person
const KEEP_ROOM = 14;           // comments remembered for the whole live
const QUOTE_MAX = 90;           // characters of a comment shown to the hosts
const ROOM_MEMORY_MS = 20 * 60_000;
const KEEP_PAST = 6;            // comments remembered per person across lives
const MAX_PEOPLE = 3000;        // people kept on disk
const FORGET_AFTER_MS = 90 * 24 * 3600_000; // someone not seen for 90 days is forgotten
const SAVE_EVERY_MS = 20_000;

// A comment, cut short and safe to put between quotes in the prompt.
function quote(s) {
  return String(s ?? '').replace(/["<>]/g, "'").replace(/\s+/g, ' ').trim().slice(0, QUOTE_MAX);
}
const minsAgo = (now, t) => Math.max(1, Math.round((now - t) / 60_000));
function agoText(now, t) {
  const h = (now - t) / 3600_000;
  if (h < 1) return 'less than an hour ago';
  if (h < 24) return `${Math.round(h)} hours ago`;
  const d = Math.round(h / 24);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}
const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 >> 3) ^ 1 && n % 10 < 4 ? n % 10 : 0]);

class SessionMemory {
  // file: where the long-term memory is saved. Leave it out for the default, or pass null for no saving.
  constructor({ now = Date.now, file } = {}) {
    this.now = now;
    const inTests = !!process.env.NODE_TEST_CONTEXT;
    this.file = file === undefined
      ? (inTests ? null : (process.env.VIEWER_MEMORY_FILE || path.join(process.cwd(), 'data', 'viewer-memory.json')))
      : file;
    this.people = new Map();   // name -> long-term facts (survives reset)
    this.dirty = false;
    this.timer = null;
    this._load();
    if (this.file) process.once('exit', () => this.flush());
    this.reset();
  }

  // Called when a new live starts: tonight's numbers start fresh, long-term memory stays.
  reset() {
    this.flush();
    this.sessionStart = this.now();
    board.reset(); // top gifters / top tappers start empty in a new live
    this.users = new Map();
    this.room = [];
    this.notedReturn = new Set();
  }

  // ---- long-term memory (on disk) ----
  _load() {
    if (!this.file) return;
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [name, p] of Object.entries(data.people || {})) {
        if (p && typeof p === 'object') this.people.set(name, { said: [], ...p });
      }
    } catch (e) {
      if (e.code !== 'ENOENT') console.error('[memory] could not read', this.file, '-', e.message);
    }
  }

  _scheduleSave() {
    this.dirty = true;
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.flush(); }, SAVE_EVERY_MS);
    if (this.timer.unref) this.timer.unref();
  }

  flush() {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.file || !this.dirty) return;
    try {
      const cutoff = this.now() - FORGET_AFTER_MS;
      for (const [name, p] of this.people) if (p.last < cutoff) this.people.delete(name);
      if (this.people.size > MAX_PEOPLE) {
        const keep = [...this.people].sort((a, b) => b[1].last - a[1].last).slice(0, MAX_PEOPLE);
        this.people = new Map(keep);
      }
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ version: 1, people: Object.fromEntries(this.people) }));
      fs.renameSync(tmp, this.file);
      this.dirty = false;
    } catch (e) {
      console.error('[memory] could not save', this.file, '-', e.message);
    }
  }

  // Makes the hosts forget one person completely (tonight and long-term).
  forget(name) {
    this.people.delete(name);
    this.users.delete(name);
    this._scheduleSave();
  }

  _person(name, t) {
    let p = this.people.get(name);
    if (!p) {
      p = { first: t, last: t, prevSeen: null, lives: 0, lastSession: 0, chats: 0, diamonds: 0, gifts: 0, said: [] };
      this.people.set(name, p);
    }
    if (p.lastSession !== this.sessionStart) { // first time we see them in THIS live
      p.prevSeen = p.lives > 0 ? p.last : null;
      p.lives++;
      p.lastSession = this.sessionStart;
    }
    p.last = t;
    return p;
  }

  _user(name) {
    let u = this.users.get(name);
    if (!u) {
      u = { name, chats: 0, joins: 0, lastJoinAt: -Infinity, diamonds: 0, gifts: 0, said: [] };
      this.users.set(name, u);
      if (this.users.size > MAX_USERS) this.users.delete(this.users.keys().next().value);
    }
    return u;
  }

  // Call this for every clean event (the name must already be cleaned).
  observe(e) {
    const name = e && e.name;
    if (!name) return;
    const t = this.now();
    if (e.type === 'chat' || e.type === 'join' || e.type === 'gift') {
      const p = this._person(name, t);
      if (e.type === 'chat') {
        p.chats++;
        const q = quote(e.comment ?? e.text);
        if (q) { p.said.push({ text: q, t }); if (p.said.length > KEEP_PAST) p.said.shift(); }
      } else if (e.type === 'gift') {
        p.diamonds += e.diamonds || 0;
        p.gifts += e.count || 1;
      }
      this._scheduleSave();
    }
    if (e.type === 'chat') {
      const u = this._user(name);
      u.chats++;
      const text = quote(e.comment ?? e.text);
      if (text) {
        u.said.push({ text, t });
        if (u.said.length > KEEP_SAID) u.said.shift();
        this.room.push({ name, text, t });
        if (this.room.length > KEEP_ROOM) this.room.shift();
      }
    } else if (e.type === 'join') {
      const u = this._user(name);
      if (t - u.lastJoinAt > REJOIN_MS) u.joins++;
      u.lastJoinAt = t;
    } else if (e.type === 'gift') {
      const u = this._user(name);
      u.diamonds += e.diamonds || 0;
      u.gifts += e.count || 1;
    }
  }

  leaderboard() {
    return [...this.users.values()].filter(u => u.diamonds > 0).sort((a, b) => b.diamonds - a.diamonds);
  }

  // A person who came to an EARLIER live: when, what they said, what they gifted. Told once per live.
  _returningNote(name) {
    const p = this.people.get(name);
    if (!p || p.lives < 2 || !p.prevSeen || this.notedReturn.has(name)) return null;
    this.notedReturn.add(name);
    const now = this.now();
    const u = this.users.get(name);
    const past = p.said.filter(x => x.t < this.sessionStart).slice(-2);
    let n = `note: ${name} is a RETURNING viewer (this is their ${ordinal(p.lives)} live, last here ${agoText(now, p.prevSeen)})`;
    if (past.length) n += `. Last time they said ${past.map(x => `"${x.text}"`).join(' and ')}`;
    const before = p.diamonds - (u ? u.diamonds : 0);
    if (before > 0) n += `. They gifted ${before} diamonds in earlier lives, a loyal supporter`;
    return n;
  }

  // Short facts about the people in this turn. The AI uses one or two, only if they fit.
  notesFor(bundle, { closing = false } = {}) {
    const notes = [];
    const board = this.leaderboard();

    // people from earlier lives first: this is the "you remember me" moment
    const names = [...(bundle.joins ? bundle.joins.names : []), ...(bundle.chats || []).map(c => c.name), ...(bundle.gifts || []).map(g => g.name)];
    for (const name of new Set(names)) {
      const r = this._returningNote(name);
      if (r) notes.push(r);
    }

    for (const name of (bundle.joins ? bundle.joins.names : [])) {
      const u = this.users.get(name);
      if (u && u.joins >= 2) notes.push(`note: ${name} is back again tonight (joined ${u.joins} times)`);
    }

    const now = this.now();
    const seen = new Set();
    for (const c of bundle.chats || []) {
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      const u = this.users.get(c.name);
      if (!u) continue;
      // what this person said BEFORE the comment the hosts are answering now (for callbacks)
      const current = quote(c.text);
      const earlier = u.said.filter(x => x.text !== current);
      if (earlier.length) {
        const last = earlier[earlier.length - 1];
        const before = earlier.length > 1 ? earlier[earlier.length - 2] : null;
        let n = `note: ${c.name} already talked to you tonight. ${minsAgo(now, last.t)} min ago they said "${last.text}"`;
        if (before) n += `, and before that "${before.text}"`;
        notes.push(n);
      }
      if (u.chats >= REGULAR_CHATS) notes.push(`note: ${c.name} is a regular tonight (${u.chats} comments so far)`);
    }

    // what OTHER people said recently, so the hosts can compare chatters or tie comments together
    const answeringNow = new Set(seen);
    const others = this.room
      .filter(x => !answeringNow.has(x.name) && now - x.t <= ROOM_MEMORY_MS)
      .slice(-3);
    if (others.length) {
      notes.push('note: other chatters said earlier (use for callbacks and comparisons): ' +
        others.map(x => `${x.name}: "${x.text}"`).join(' | '));
    }

    for (const g of bundle.gifts || []) {
      const u = this.users.get(g.name);
      if (!u) continue;
      const rank = board.findIndex(x => x.name === g.name) + 1;
      if (rank === 1) {
        notes.push(board.length > 1
          ? `note: ${g.name} is now the TOP GIFTER tonight (${u.diamonds} diamonds in total)`
          : `note: ${g.name} is the top gifter so far tonight (${u.diamonds} diamonds in total)`);
      } else if (rank > 1) {
        notes.push(`note: ${g.name} has given ${u.diamonds} diamonds tonight in total, #${rank} behind ${board[0].name}`);
      }
      if (u.gifts > 1) notes.push(`note: ${g.name} has sent gifts ${u.gifts} times tonight`);
    }

    if (closing) {
      if (board.length) {
        notes.push('note: top gifters tonight: ' + board.slice(0, 3).map(u => `${u.name} (${u.diamonds})`).join(', '));
      }
      const chatty = [...this.users.values()].filter(u => u.chats > 0).sort((a, b) => b.chats - a.chats)[0];
      if (chatty && chatty.chats >= 3) notes.push(`note: most active in chat tonight: ${chatty.name} (${chatty.chats} comments)`);
    }
    return [...new Set(notes)].slice(0, MAX_NOTES);
  }
}

module.exports = { SessionMemory };