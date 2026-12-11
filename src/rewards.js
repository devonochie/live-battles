// Gift rewards: decides what a gift does to the name card on the LED wall.
//
//   exactly 100 coins          -> the sender's name goes on the Supporter Spotlight card
//   a special gift (below)     -> the sender's name goes on the card too, in gold ("SPECIAL GIFT")
//
// After a special gift the sender's name is protected for HOLD_MS, so a 100-coin gift
// cannot replace it right away. Change the gift names and prices below.
// (The dance clips of the old two-host show are gone.)
//
// A special gift only counts when BOTH the gift name and the price of ONE gift match.
// If TikTok calls a gift something slightly different, the console says so.

const { board } = require('./leaderboard');

const SPECIAL_GIFTS = [
  { id: 'gold1', coins: 199, gift: 'Sunglasses' },
  { id: 'gold2', coins: 299, gift: 'Music Mate' }
];

const WALL_COINS = 100;     // price of ONE gift that puts a name on the card
const HOLD_MS = 30_000;     // a special-gift name stays on the card at least this long

const same = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

class Rewards {
  constructor({ now = Date.now } = {}) {
    this.now = now;
    this.reset();
  }

  // Called when you press Connect: a new live starts with an empty card.
  reset() {
    this.wall = { name: null, lockedUntil: 0 };
    board.reset(); // the lists on the stage start empty in a new live
  }

  // Returns null, or { kind: 'wall', name, premium }
  handle(e) {
    if (!e || e.type !== 'gift') return null;
    const unit = Number(e.each) || 0; // price of one gift (the total is e.diamonds)
    const name = e.name;
    if (!name) return null;

    const match = SPECIAL_GIFTS.find(r => r.coins === unit && same(r.gift, e.giftName));
    if (match) {
      this.wall.name = name;
      this.wall.lockedUntil = this.now() + HOLD_MS;
      return { kind: 'wall', name, premium: true };
    }

    const sameCoins = SPECIAL_GIFTS.find(r => r.coins === unit);
    if (sameCoins) {
      console.log(`[reward] "${e.giftName}" costs ${unit} coins like "${sameCoins.gift}", but the name is different, so no gold card. Change the gift name in src/rewards.js if TikTok calls it "${e.giftName}".`);
    }

    if (unit === WALL_COINS) {
      if (this.now() < this.wall.lockedUntil) return null; // a special-gift name is still protected
      this.wall.name = name;
      return { kind: 'wall', name, premium: false };
    }
    return null;
  }
}

module.exports = { Rewards, SPECIAL_GIFTS, WALL_COINS, HOLD_MS };