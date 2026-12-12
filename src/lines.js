// Everything the host says WITHOUT the AI: thank-yous, join greetings, countdowns, boost calls,
// gift asks, excuses for "where is Marcus/Kemi?", the opening, the goodbye and quiet-moment lines.
// They are free (no AI request) and instant. Edit, add or remove lines freely.
//
// Rules for the lines: short, clear, simple sentences. Never shame or pressure anybody.
// Placeholders: {name} {names} {gift} {n} {host} {other}. Keep the ones that are already in a line.

const { speakableName } = require('./thanks');

// ---- picks a line without repeating the same one twice in a row, and rotates through all of them ----
const bags = new Map();
function pick(key, list) {
  if (!list.length) return '';
  let bag = bags.get(key);
  if (!bag || !bag.items.length) {
    const items = list.map((_, i) => i);
    for (let i = items.length - 1; i > 0; i--) { // shuffle
      const j = Math.floor(Math.random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    if (bag && items.length > 1 && items[items.length - 1] === bag.last) items.unshift(items.pop()); // never the same one twice in a row
    bag = { items, last: bag ? bag.last : -1 };
    bags.set(key, bag);
  }
  const i = bag.items.pop();
  bag.last = i;
  return list[i];
}
const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
const say = (text, emotion = 'happy', gesture = null) => ({ text, emotion, gesture });

// "A, B and C"
function joinNames(names) {
  const n = names.map(speakableName);
  if (n.length <= 1) return n.join('');
  return n.slice(0, -1).join(', ') + ' and ' + n[n.length - 1];
}

// ======================= opening and goodbye =======================
const OPENING = [
  'Hi everyone, welcome in! I am {host}. Get comfortable, because this is going to be fun.',
  'Hello hello! I am {host}, and I am so happy you are here. Say hi in the chat!',
  'Welcome to my live, everyone! I am {host}. Let us have a great time together.'
];
function opening(hostName) {
  return [say(fill(pick('opening', OPENING), { host: hostName }), 'happy', 'wave')];
}

const GOODBYE = [
  'Thank you all so much for being here. Follow me, so you do not miss the next live. Goodnight!',
  'That is the end of the live. You made it special, thank you! Follow me, and see you next time!'
];
function goodbye(topGifters = []) {
  const out = [];
  if (topGifters.length) {
    out.push(say(`A special thank you to ${joinNames(topGifters.slice(0, 3))} for the gifts tonight. You are wonderful.`, 'happy', 'heartHands'));
  }
  out.push(say(pick('goodbye', GOODBYE), 'happy', 'wave'));
  return out;
}

// ======================= gifts =======================
const THANK_SMALL = [
  'Thank you {name} for the {gift}!',
  '{name}, thank you so much for the {gift}!',
  'Yay, the {gift} from {name}! Thank you!',
  'A big thank you to {name} for the {gift}!'
];
const THANK_NICE = [
  'Wow, thank you {name} for the {gift}! That is really kind.',
  '{name} just sent the {gift}! Thank you so much.',
  'Thank you {name}, the {gift} made me smile!',
  '{name}, the {gift}! You are too kind, thank you!'
];
const THANK_BIG = [
  'Oh wow! {name} sent the {gift}! Thank you so much!',
  'Look at that! The {gift} from {name}! I am so thankful.',
  '{name}, the {gift}! I cannot thank you enough!'
];
const THANK_HUGE = [
  'Oh my goodness! {name} sent the {gift}! Thank you, thank you, thank you!',
  'Wow, wow, wow! The {gift} from {name}! I am speechless, thank you!'
];
const COMPLIMENT = [
  'You are so generous.',
  'You have a heart of gold.',
  'You bring such good energy to this room.',
  'You make this live better.',
  'You are a true supporter, and I see you.',
  'You are one of the good ones.',
  'That was a really kind thing to do.',
  'You make this room feel warm.'
];
const COMPLIMENT_BIG = [
  'You are a legend.',
  'You are a real hero, and everyone here can see it.',
  'This helps so much, you are amazing.',
  'You are incredible, thank you for believing in me.'
];
const COMPLIMENT_TOP = [
  'You are our top supporter tonight, and I see you.',
  'You are the number one supporter in this room tonight!'
];
const GIFT_LOSING = ['That helps us a lot.', 'That moves the score!'];

// gifts = [{ name, giftName, count, diamonds }], top = name of the top gifter tonight (or null)
// lead = 'winning' | 'losing' | 'tied' | null (null = no battle)
function thanksForGifts(gifts, { top = null, lead = null } = {}) {
  const list = [...gifts].sort((a, b) => b.diamonds - a.diamonds);
  const named = list.slice(0, list.length > 3 ? 2 : 3);
  const rest = list.slice(named.length);
  const out = [];
  for (const g of named) {
    const d = g.diamonds || 0;
    const tier = d >= 1000 ? 'huge' : d >= 100 ? 'big' : d >= 20 ? 'nice' : 'small';
    const opener = pick('thank_' + tier, { small: THANK_SMALL, nice: THANK_NICE, big: THANK_BIG, huge: THANK_HUGE }[tier]);
    let compliment = g.name === top && tier !== 'small'
      ? pick('compliment_top', COMPLIMENT_TOP)
      : pick(tier === 'small' || tier === 'nice' ? 'compliment' : 'compliment_big', tier === 'small' || tier === 'nice' ? COMPLIMENT : COMPLIMENT_BIG);
    let text = fill(opener, { name: speakableName(g.name), gift: g.giftName }) + ' ' + compliment;
    if (lead === 'losing' && tier !== 'small') text += ' ' + pick('gift_losing', GIFT_LOSING);
    out.push(say(text, 'happy', tier === 'huge' || tier === 'big' ? 'cheer' : 'clap'));
  }
  if (rest.length) {
    out.push(say(pick('thank_rest', [
      'And a big thank you to everyone else who sent gifts. You are all amazing!',
      'Thank you to everyone else who sent a gift. I see every single one!'
    ]), 'happy', 'clap'));
  }
  return out;
}

// ======================= joins, follows, shares, likes =======================
const JOIN_ONE = [
  'Welcome {names}! So glad you are here.',
  'Hey {names}, welcome in!',
  '{names} just joined. Welcome, make yourself at home!'
];
const JOIN_FEW = [
  'Welcome {names}! So happy to see you.',
  'Hello {names}, welcome to the live!'
];
const JOIN_MANY = [
  'Welcome {names} and {n} others! Thank you for joining.',
  'Hello {names} and {n} others! Glad you are all here.'
];
function greetJoins(names, more = 0) {
  if (!names.length) return [];
  const total = names.length + more;
  const vars = { names: joinNames(names.slice(0, 3)), n: Math.max(0, total - Math.min(3, names.length)) };
  const text = total === 1 ? pick('join1', JOIN_ONE) : more > 0 || names.length > 3 ? pick('joinN', JOIN_MANY) : pick('joinF', JOIN_FEW);
  return [say(fill(text, vars), 'happy', 'wave')];
}

function thanksFollows(names) {
  if (!names.length) return [];
  const n = joinNames(names.slice(0, 3));
  return [say(fill(pick('follow', [
    'Thank you {names} for following! Welcome to the family.',
    'New followers! {names}, thank you, you are the best.',
    '{names}, thank you for the follow! I really appreciate you.'
  ]), { names: n }), 'happy', 'heartHands')];
}
function thanksShares(names) {
  if (!names.length) return [];
  return [say(fill(pick('share', [
    '{names} shared the live, thank you so much! That really helps.',
    'Thank you {names} for sharing! You are a star.'
  ]), { names: joinNames(names.slice(0, 3)) }), 'happy', 'clap')];
}
function thanksLikes(milestones) {
  if (!milestones.length) return [];
  const m = milestones[0];
  return [say(fill(pick('likes', [
    '{name}, over {n} likes! Thank you, that is so supportive.',
    '{name} keeps tapping the screen! Thank you for the likes.'
  ]), { name: speakableName(m.name), n: m.milestone }), 'happy', 'clap')];
}

// ======================= battle: countdowns =======================
const START = [
  'Three, two, one. Battle time! Let us go!',
  'Here we go! Three, two, one, battle!'
];
const MIN1 = ['One minute left! Stay with me!', 'One minute to go! Keep the energy up!'];
const SEC30 = {
  winning: ['Thirty seconds left! We are ahead, so let us protect it!'],
  losing: ['Thirty seconds left! Stay with me, your support means so much.', 'Thirty seconds left! This is our moment, and I am so happy you are here with me!'],
  tied: ['Thirty seconds left, and it is so close! Your support means the world to me.']
};
const SEC10 = ['Ten seconds! Thank you for being here with me!', 'Ten seconds left! Stay with me, we are almost there!'];
const SEC5 = ['Five, four, three, two, one!'];
const END = {
  winning: ['Time is up! I think we did it! Thank you all so much!'],
  losing: ['Time is up! Whatever the score says, you were amazing. Thank you!'],
  tied: ['Time is up! What a close one. Thank you all, you were great!']
};
const lead3 = l => (l === 'winning' || l === 'losing' ? l : 'tied');
const countdown = {
  start: () => [say(pick('start', START), 'surprised', 'cheer')],
  min1: () => [say(pick('min1', MIN1), 'happy', 'point')],
  sec30: lead => [say(pick('sec30' + lead3(lead), SEC30[lead3(lead)]), 'surprised', 'point')],
  sec10: () => [say(pick('sec10', SEC10), 'surprised', 'cheer')],
  sec5: () => [say(pick('sec5', SEC5), 'surprised', 'clap')],
  end: lead => [say(pick('end' + lead3(lead), END[lead3(lead)]), 'happy', 'cheer')]
};

// ======================= battle: boosts =======================
const BOOST = {
  glove: ['The glove is on! If you would like to help, now is a lovely time.', 'Glove time! If you have one, now is a great moment to use it. Thank you!', 'The glove is live! A little support right now would mean so much.'],
  x2: ['The x2 boost is on! Any support you send now counts double. Thank you so much!', 'Boost x2 is live! If you would like to support me, now is a lovely time.', 'x2 is on! Every little gift counts double right now. Thank you, you are the best!'],
  x3: ['Triple boost, x3! Whatever you send now counts three times. Thank you so much!', 'The x3 boost is live! If you would like to help, a small gift now goes a long way.', 'Boost x3! This is a big moment. Thank you to everyone who supports me!']
};
function boostCall(kind) {
  const list = BOOST[kind];
  return list ? [say(pick('boost_' + kind, list), 'surprised', kind === 'glove' ? 'point' : 'cheer')] : [];
}

// ======================= battle: asking for gifts when we are behind =======================
// Nice, a little sarcastic, never shaming. The tone follows the reply style (roast / calm / charming).
const ASK = {
  roast: [
    'We are a little behind, but I feel so supported by you. A small rose would make my day.',
    'Thank you for staying with me tonight. If you would like to support me, a rose would mean a lot.',
    'If you can, a little gift would make my day. If you can not, a like or a share means just as much.',
    'You make this live so warm. A tiny rose from you would make me very happy.',
    'We are behind, but I am happy you are here. If you would like to help, a rose would be so sweet.',
    'Every one of you matters to me. If you want to support me, even a small gift means so much.'
  ],
  calm: [
    'We are a little behind. If you can, a rose or a gift would really help.',
    'Every gift moves the score. Thank you to everyone who has helped so far.',
    'If you would like to support me, now is a great time to send a gift.',
    'We can still turn this around. A rose from you makes a real difference.'
  ],
  charming: [
    'You have been so lovely tonight. If you want to help us catch up, a rose would make my day.',
    'I believe in this room. Let us catch up together, one rose at a time.',
    'A little gift from you would mean the world right now. Thank you for being here.',
    'If you have a rose in your heart, I would be so happy to see it. I will say thank you very loudly.'
  ]
};
const ASK_FINAL = {
  roast: ['Last seconds! If you would like to support me, a small rose now would mean so much. Thank you!'],
  calm: ['We are almost out of time. If you would like to support me, anything you can send means a lot. Thank you!'],
  charming: ['Final stretch, my friends. If you would like to help, I will remember every one of you. Thank you.']
};
function giftAsk(style, final) {
  const s = ASK[style] ? style : 'roast';
  const list = final ? ASK_FINAL[s] : ASK[s];
  return say(pick('ask_' + (final ? 'f_' : '') + s, list), s === 'roast' ? 'sarcastic' : 'happy', 'point');
}

// ======================= quiet moments =======================
const IDLE = {
  none: [
    'Say hi in the chat, I read every comment.',
    'Drop a comment, I love hearing from you.',
    'Tap the screen for me, friends!',
    'Follow me, so you do not miss the next live.',
    'Tell me where you are watching from!'
  ],
  winning: [
    'We are doing great. Keep the energy up, chat!',
    'I feel good about this. Stay with me.',
    'Nice and steady, that is how you win a battle.',
    'Chat, who is ready for the last stretch?'
  ],
  tied: [
    'It is neck and neck. Every little thing counts now.',
    'This is so close. Stay with me, everyone!',
    'Tied up! Whoever pushes now, wins.'
  ],
  losing: [
    'We are behind, but I am not worried. Keep the energy up, chat!',
    'Stay with me, everyone. This is not over.',
    'I like a comeback story. Let us write one.',
    'Keep tapping the screen, it all helps!'
  ]
};
function idleLine(lead) {
  const key = lead && IDLE[lead] ? lead : 'none';
  return say(pick('idle_' + key, IDLE[key]), 'happy', null);
}

// ======================= "where is Marcus / Kemi?" =======================
// The host that is NOT on stage today. The host on stage answers with a funny excuse. {other} = that host's name.
const EXCUSES = {
  // Kemi is on stage, so Marcus is missing
  hostB: [
    '{other} is stuck in the elevator again. Honestly, I think he likes it in there.',
    '{other} is on a very important break. Do not ask me from what, he never does anything.',
    '{other} said he needs a day off from being handsome. I told him good luck.',
    'I sent {other} to get you more gifts. He got lost on the way, as usual.',
    '{other} is practicing his silent mode. Honestly, I love it.',
    '{other} is somewhere fixing his mic. It is the same mic since last Tuesday.'
  ],
  // Marcus is on stage, so Kemi is missing
  hostA: [
    '{other} is picking an outfit. She started yesterday.',
    '{other} is in a meeting with her mirror. It is going very well.',
    '{other} is saving her energy for a bigger battle. I respect that.',
    '{other} is stuck in traffic. In her own house, somehow.',
    'I sent {other} to get more roses for you. She will be back when the roses are delivered.',
    '{other} is on a very important call. I think it is with her hair.'
  ]
};
// Does this comment ask where the OTHER host is? (otherId = the host who is not on stage)
function asksForOtherHost(text, otherId, otherName) {
  const t = String(text || '').toLowerCase();
  const n = otherName.toLowerCase();
  const re = [
    new RegExp(`\\b(where|wher|whr|wheres)\\b[^.?!]{0,25}\\b${n}\\b`),
    new RegExp(`\\b${n}\\b[^.?!]{0,20}\\b(where|gone|left|missing|not here|absent|come back|coming back|come on|never came)\\b`),
    new RegExp(`\\b(is|iz|r)\\s+${n}\\s+(here|there|coming|back|live|ok|okay|alive|joining)\\b`),
    new RegExp(`\\b(bring|call|get|want|need|miss(ing)?)\\s+${n}\\b`),
    /\bwhere('?s| is| are)?\s+(the\s+)?(other|your)\s+(host|partner|co-?host|friend|guy|girl)\b/
  ];
  return re.some(r => r.test(t));
}
function excuse(otherId, otherName) {
  const list = EXCUSES[otherId] || EXCUSES.hostB;
  return say(fill(pick('excuse_' + otherId, list), { other: otherName }), 'sarcastic', 'shrug');
}

// ======================= opponent: emergency replies when the AI cannot answer =======================
const OPP_FALLBACK = {
  greeting: ['Hey, welcome! Let us make this a good one.', 'Hello, hello! Good luck, you will need it.'],
  insult: ['Cute. Do you have more, or was that the whole plan?', 'Oh no, that really hurt. Just kidding, try again.'],
  question: ['Good question. I will answer it right after I win this battle.', 'Ask me again when I am winning, I will be in a better mood.'],
  challenge: ['Challenge accepted! Chat, let us show them how it is done.', 'You want a challenge? You got one. Chat, I need you!'],
  other: ['Interesting. Chat, did you hear that?', 'Okay, I heard you. Chat, did you hear that too?']
};
function opponentFallback(kind) {
  const list = OPP_FALLBACK[kind] || OPP_FALLBACK.other;
  return [say(pick('opp_' + kind, list), 'sarcastic', null)];
}

module.exports = {
  opening, goodbye, thanksForGifts, greetJoins, thanksFollows, thanksShares, thanksLikes,
  countdown, boostCall, giftAsk, idleLine, asksForOtherHost, excuse, opponentFallback,
  joinNames, pick, say
};