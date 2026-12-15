// The waiting room between TikTok and the hosts.
//
// Rules:
//  - Gifts are never dropped.
//  - Joins are batched into ONE greeting ("welcome A, B, C and 12 others").
//  - Chat is capped, spam is skipped, and old messages expire so the hosts
//    don't answer something from a minute ago.
//  - If the AI fails, putBack() returns everything so NOTHING is lost
//    (the old app threw it away, which is why it "stopped reading chat").
//
// Events must already have a clean `name` (see filter.js cleanName).

const JOIN_REPEAT_MS = 5 * 60_000;   // same person re-joining within 5 min is ignored
const JOIN_STALE_MS = 2 * 60_000;    // joins older than this are not worth greeting
const CHAT_REPEAT_MS = 10_000;       // same person, same text
const CHAT_PER_USER_MS = 4_000;      // one comment per person every 4 seconds
const CHAT_STALE_MS = 75_000;        // comments older than this expire. A turn takes 30s+ to speak, so 25s threw real comments away
const MAX_CHATS_KEPT = 40;
const MAX_JOINS_KEPT = 200;
const LIKE_STEP = 100;               // thank a viewer every 100 likes

const TAKE = { chats: 3, follows: 5, shares: 3, milestones: 3, joinNames: 6 };

class EventQueue {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.onUrgent = null; // set by the Show: called when a gift or a fresh comment arrives
    this.clear();
  }

  clear() {
    this.gifts = [];
    this.follows = [];
    this.shares = [];
    this.milestones = [];
    this.chats = [];
    this.joins = [];
    this.lastJoin = new Map();     // user -> time
    this.lastChat = new Map();     // user -> time
    this.lastChatText = new Map(); // user|text -> time
    this.seenFollow = new Set();
    this.seenShare = new Set();
    this.likeTotals = new Map();   // user -> likes so far
  }

  push(e) {
    const t = this.now();
    const user = e.user || e.name;

    switch (e.type) {
      case 'chat': {
        if (!e.comment) return;
        if (t - (this.lastChat.get(user) ?? -Infinity) < CHAT_PER_USER_MS) return;
        const key = user + '|' + e.comment;
        if (t - (this.lastChatText.get(key) ?? -Infinity) < CHAT_REPEAT_MS) return;
        this.lastChat.set(user, t);
        this.lastChatText.set(key, t);
        this.chats.push({ name: e.name, text: e.comment, time: t });
        while (this.chats.length > MAX_CHATS_KEPT) this.chats.shift();
        if (this.onUrgent) this.onUrgent('chat');
        break;
      }
      case 'join': {
        if (t - (this.lastJoin.get(user) ?? -Infinity) < JOIN_REPEAT_MS) return;
        this.lastJoin.set(user, t);
        this.joins.push({ name: e.name, time: t });
        while (this.joins.length > MAX_JOINS_KEPT) this.joins.shift();
        break;
      }
      case 'gift': {
        // Merge the same gift from the same person that is still waiting.
        const same = this.gifts.find(g => g.user === user && g.giftName === e.giftName);
        if (same) {
          same.count += e.count;
          same.diamonds += e.diamonds;
        } else {
          this.gifts.push({ user, name: e.name, giftName: e.giftName, count: e.count, diamonds: e.diamonds, time: t });
        }
        if (this.onUrgent) this.onUrgent('gift');
        break;
      }
      case 'follow': {
        if (this.seenFollow.has(user)) return;
        this.seenFollow.add(user);
        this.follows.push({ name: e.name, time: t });
        break;
      }
      case 'share': {
        if (this.seenShare.has(user)) return;
        this.seenShare.add(user);
        this.shares.push({ name: e.name, time: t });
        break;
      }
      case 'like': {
        const before = this.likeTotals.get(user) ?? 0;
        const after = before + (e.likeCount || 0);
        this.likeTotals.set(user, after);
        if (Math.floor(after / LIKE_STEP) > Math.floor(before / LIKE_STEP)) {
          this.milestones.push({ name: e.name, milestone: Math.floor(after / LIKE_STEP) * LIKE_STEP, time: t });
        }
        break;
      }
      default:
        break; // viewers, status and so on are not for the hosts
    }
  }

  // The "Clear queue" button: forget everything that is waiting, so the hosts
  // go straight to the NEWEST activity. (Spam/duplicate memory is kept.)
  flush() {
    const n = this.size;
    this.gifts = [];
    this.follows = [];
    this.shares = [];
    this.milestones = [];
    this.chats = [];
    this.joins = [];
    return n;
  }

  get size() {
    return this.gifts.length + this.follows.length + this.shares.length +
      this.milestones.length + this.chats.length + this.joins.length;
  }

  // Takes what the hosts should react to in their next turn.
  // only: optional list like ['gifts', 'chats']. Only those kinds are taken, the rest stays waiting
  // (the director modes use this, e.g. "Answer chat comments" must not eat the joiners).
  nextTurn({ only = null } = {}) {
    const t = this.now();
    this.chats = this.chats.filter(c => t - c.time <= CHAT_STALE_MS);
    this.joins = this.joins.filter(j => t - j.time <= JOIN_STALE_MS);
    const want = k => !only || only.includes(k);

    const taken = {
      gifts: want('gifts') ? this.gifts.splice(0) : [],
      follows: want('follows') ? this.follows.splice(0, TAKE.follows) : [],
      shares: want('shares') ? this.shares.splice(0, TAKE.shares) : [],
      milestones: want('milestones') ? this.milestones.splice(0, TAKE.milestones) : [],
      // NEWEST comments first: when many are waiting, the oldest ones wait and expire
      chats: want('chats') ? this.chats.splice(-TAKE.chats) : [],
      joins: want('joins') ? this.joins.splice(0) : []
    };

    const joinNames = taken.joins.map(j => j.name);
    const bundle = {
      gifts: taken.gifts,
      follows: taken.follows.map(f => f.name),
      shares: taken.shares.map(s => s.name),
      milestones: taken.milestones,
      chats: taken.chats.map(c => ({ name: c.name, text: c.text })),
      joins: {
        names: joinNames.slice(0, TAKE.joinNames),
        more: Math.max(0, joinNames.length - TAKE.joinNames)
      },
      _taken: taken
    };
    bundle.empty =
      !bundle.gifts.length && !bundle.follows.length && !bundle.shares.length &&
      !bundle.milestones.length && !bundle.chats.length && !joinNames.length;
    return bundle;
  }

  // Are there new joiners (not older than maxAgeMs) waiting?
  hasFreshJoins(maxAgeMs) {
    const t = this.now();
    return this.joins.some(j => t - j.time <= maxAgeMs);
  }

  // Takes up to n joiner names that are not older than maxAgeMs. Older ones are dropped.
  takeQuickJoins(n, maxAgeMs) {
    const t = this.now();
    const fresh = this.joins.filter(j => t - j.time <= maxAgeMs);
    const taken = fresh.slice(0, n);
    this.joins = fresh.slice(taken.length);
    return taken.map(j => j.name);
  }

  // The AI failed: give everything back, in the original order, so it is not lost.
  putBack(bundle) {
    const t = bundle && bundle._taken;
    if (!t) return;
    bundle._taken = null; // only once
    this.gifts.unshift(...t.gifts);
    this.follows.unshift(...t.follows);
    this.shares.unshift(...t.shares);
    this.milestones.unshift(...t.milestones);
    this.chats.push(...t.chats);
    this.chats.sort((a, b) => a.time - b.time); // keep them in time order
    this.joins.unshift(...t.joins);
  }
}

module.exports = { EventQueue };