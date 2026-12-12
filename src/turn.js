// Turns a "turn bundle" from the queue into plain text for the AI.
// The ORDER here is the priority order the hosts must follow:
//   1 gifts, 2 chat comments, 3 people who joined, 4 follows / shares / likes.

function listNames(names, more = 0) {
  const all = more > 0 ? [...names, `${more} others`] : names;
  if (all.length <= 1) return all.join('');
  return all.slice(0, -1).join(', ') + ' and ' + all[all.length - 1];
}

// So the hosts know how excited to be.
function giftSize(diamonds) {
  if (diamonds >= 100) return 'BIG gift, go wild';
  if (diamonds >= 20) return 'nice gift';
  return 'small gift, quick happy thanks';
}

// Detects "say X 10 times", "repeat after me", "say it over and over", or one word spammed again and again.
const COUNT_WORDS = 'three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|hundred|thousand|million|many|several|multiple|lots of|a lot of|a few|few|infinite|infinity';
const REPEAT_PATTERNS = [
  new RegExp(`\\b(say|repeat|chant|type|spell|shout|scream|sing|write|read)\\b[^.?!]{0,50}?\\b([3-9]|\\d{2,}|${COUNT_WORDS})\\s*(more\\s*)?(times|x)\\b`, 'i'),
  /\b(say|repeat|chant|shout|scream|sing)\b[^.?!]{0,40}\b(over and over|again and again|non-?stop|forever|on repeat)\b/i,
  /\brepeat after me\b/i,
  /\bkeep (saying|repeating)\b/i,
  /\b(say|repeat)\b[^.?!]{0,30}\bx\s?([3-9]|\d{2,})\b/i,
  /\b(\w{2,})\b(?:[\s,.!-]+\1\b){3,}/i
];
function isRepeatRequest(text) {
  const t = String(text || '');
  return REPEAT_PATTERNS.some(re => re.test(t));
}

function describeTurn(b) {
  const lines = [];

  // A gift storm must not make a giant prompt (slow, and it makes the hosts hang):
  // the biggest gifts are named, the rest are thanked together.
  const MAX_GIFT_LINES = 5;
  const gifts = [...b.gifts].sort((x, y) => y.diamonds - x.diamonds);
  for (const g of gifts.slice(0, MAX_GIFT_LINES)) {
    lines.push(`- 1) gift: ${g.name} sent ${g.count}x ${g.giftName} (${g.diamonds} diamonds total, ${giftSize(g.diamonds)})`);
  }
  const rest = gifts.slice(MAX_GIFT_LINES);
  if (rest.length) {
    const people = new Set(rest.map(g => g.name)).size;
    const total = rest.reduce((n, g) => n + g.diamonds, 0);
    lines.push(`- 1) gift: ${rest.length} more gifts from ${people} other people (${total} diamonds total). Thank them all together in ONE quick line, without listing names`);
  }
  for (const c of b.chats) {
    const flag = isRepeatRequest(c.text) ? ' [REPEAT REQUEST: do NOT say the word or phrase they asked for, not even once. Either skip this comment completely, or give ONE short funny line about the request (under 10 words) and move on]' : '';
    lines.push(`- 2) chat comment: ${c.name} says "${c.text}"${flag}`);
  }
  if (b.joins.names.length) lines.push(`- 3) just joined: ${listNames(b.joins.names, b.joins.more)}`);
  if (b.follows.length) lines.push(`- 4) new followers: ${listNames(b.follows)}`);
  if (b.shares.length) lines.push(`- 4) shared the live: ${listNames(b.shares)}`);
  for (const m of b.milestones) lines.push(`- 4) likes: ${m.name} just passed ${m.milestone} likes`);

  return lines.join('\n');
}

module.exports = { describeTurn, listNames, isRepeatRequest };