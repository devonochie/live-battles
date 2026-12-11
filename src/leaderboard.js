// Tonight's top gifters (by coins) and top tappers (by likes), for the two lists on the stage.
//
// One shared board for the whole app:
//  - queue.js adds every gift and every like to it (the names are already clean there).
//  - memory.js / rewards.js clear it when a new live starts (the same moment "Connect" is pressed),
//    so the lists stay on until the live ends and start empty the next time.
//  - stage.js (StageHub) listens for changes and sends the lists to the stage page.

const MAX_PEOPLE = 5000; // safety limit for a very long live

class Leaderboard {
  constructor() {
    this.listeners = new Set();
    this.reset();
  }

  // Empty lists (new live). Listeners are told so the stage clears at once.
  reset() {
    this.coins = new Map(); // name -> total coins gifted tonight
    this.taps = new Map();  // name -> total likes (taps) tonight
    this._changed();
  }

  gift(name, coins) {
    const n = Number(coins) || 0;
    if (!name || n <= 0) return;
    this._add(this.coins, name, n);
  }

  like(name, count) {
    const n = Number(count) || 0;
    if (!name || n <= 0) return;
    this._add(this.taps, name, n);
  }

  _add(map, name, n) {
    map.set(name, (map.get(name) || 0) + n);
    if (map.size > MAX_PEOPLE) { // forget the smallest entry
      let lowK = null, lowV = Infinity;
      for (const [k, v] of map) if (v < lowV) { lowK = k; lowV = v; }
      map.delete(lowK);
    }
    this._changed();
  }

  static _top(map, limit) {
    return [...map]
      .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
      .slice(0, limit)
      .map(([name, v]) => ({ name, v }));
  }

  // { gifters: [{ name, v }], tappers: [{ name, v }] }, best first
  snapshot(limit = 10) {
    return { gifters: Leaderboard._top(this.coins, limit), tappers: Leaderboard._top(this.taps, limit) };
  }

  onChange(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  _changed() {
    for (const fn of this.listeners) {
      try { fn(); } catch (e) { console.error('[leaderboard] listener failed:', e); }
    }
  }
}

// the one shared board
const board = new Leaderboard();

module.exports = { Leaderboard, board };
