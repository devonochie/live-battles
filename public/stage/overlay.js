import { NAMES, ROLES, FOLLOW_MILESTONE, BIG_AT } from "./config.js";

const $ = (id) => document.getElementById(id);
const react = (kind, host) => window.dispatchEvent(new CustomEvent("stage:react", { detail: { kind, host } }));
// things main.js turns into LED wall effects (topic swipe, milestone flare)
const stageFx = (detail) => window.dispatchEvent(new CustomEvent("stage:fx", { detail }));

// Gift storms made the stage lag: every gift fired confetti, emojis, a screen shake and a new
// dance kick. Now the effects are rationed, so many gifts at once stay smooth.
const lastReact = {};
const calmReact = (kind, ms = 1200) => {
  const now = performance.now();
  if (now - (lastReact[kind] || -1e9) < ms) return;
  lastReact[kind] = now;
  react(kind);
};
let lastConfettiAt = -1e9;
let lastShakeAt = -1e9;

const PHASE_TEXT = {
  standby: "⏳ Starting soon",
  opening: "🎙️ Welcome to the show!",
  lobby: "", // nothing on screen until you add a topic on the control page
  closing: "👋 Thanks for watching!",
};

// ---- floating emoji effects ----
function hostPoint() {
  const stage = $("stage").getBoundingClientRect();
  const el = $("hostMark"); // the one host, in the middle
  if (!el) return { x: 50, y: 50 };
  const r = el.getBoundingClientRect();
  return {
    x: ((r.left + r.width / 2 - stage.left) / stage.width) * 100,
    y: ((r.top + r.height * 0.35 - stage.top) / stage.height) * 100,
  };
}

export function burst(emojis, { x = 50, y = 55, count = 8, spread = 18 } = {}) {
  const fx = $("fx");
  if (!fx) return;
  for (let i = 0; i < count; i++) {
    const el = document.createElement("span");
    el.className = "float";
    el.textContent = emojis[i % emojis.length];
    el.style.left = x + (Math.random() - 0.5) * spread + "%";
    el.style.top = y + (Math.random() - 0.5) * 6 + "%";
    el.style.setProperty("--dx", (Math.random() - 0.5) * 30 + "vmin");
    el.style.setProperty("--r", (Math.random() - 0.5) * 60 + "deg");
    el.style.setProperty("--s", 0.8 + Math.random() * 0.8);
    el.style.animationDelay = Math.random() * 0.4 + "s";
    fx.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }
  while (fx.children.length > 60) fx.removeChild(fx.firstChild);
}

function confetti(n = 60) {
  const fx = $("fx");
  if (!fx) return;
  const colors = ["#ff5fa8", "#ffe066", "#3be3c4", "#b48cff", "#ffb627", "#7fd3ff"];
  for (let i = 0; i < n; i++) {
    const el = document.createElement("i");
    el.className = "confetti";
    el.style.left = Math.random() * 100 + "%";
    el.style.background = colors[i % colors.length];
    el.style.setProperty("--dx", (Math.random() - 0.5) * 20 + "vmin");
    el.style.animationDuration = 2 + Math.random() * 1.5 + "s";
    el.style.animationDelay = Math.random() * 0.6 + "s";
    fx.appendChild(el);
    setTimeout(() => el.remove(), 4500);
  }
  while (fx.children.length > 110) fx.removeChild(fx.firstChild);
}

window.addEventListener("stage:burst", (e) => {
  const { emojis } = e.detail || {};
  burst(emojis || ["✨"], { ...hostPoint(), count: 6 });
});

// ---- lower-third name tag: slides in the first time the host talks (again after a host switch) ----
const seenHosts = new Set();
export function resetLowerThird() {
  seenHosts.clear();
  const el = $("lt");
  if (el) el.classList.remove("show");
}
export function showLowerThird(host, name) {
  if (seenHosts.has(host)) return;
  seenHosts.add(host);
  const el = $("lt");
  if (!el) return;
  el.dataset.host = host;
  el.querySelector("b").textContent = name || NAMES[host];
  el.querySelector("small").textContent = ROLES[host] || "";
  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => el.classList.remove("show"), 5000);
}

// ---- ticker along the bottom: topic, latest follower, latest gift, chat highlights ----
const ticker = { topic: "", follower: "", gift: "", chats: [] };
let tickerDirty = true;
const trackEl = () => $("tickerTrack");
function tickerText() {
  const parts = [];
  if (ticker.topic) parts.push("🔥 Topic: " + ticker.topic);
  if (ticker.follower) parts.push("💜 Latest follower: " + ticker.follower);
  if (ticker.gift) parts.push("🎁 Latest gift: " + ticker.gift);
  for (const c of ticker.chats) parts.push("💬 " + c);
  if (!parts.length) parts.push("💜 Welcome to the show! Follow so you don't miss the next one");
  return parts.join("      •      ");
}
let showingWelcome = true;
function rebuildTicker() {
  const tr = trackEl();
  if (!tr) return;
  const text = tickerText();
  showingWelcome = !(ticker.topic || ticker.follower || ticker.gift || ticker.chats.length);
  tr.textContent = text; // textContent only: chat text is never parsed as markup
  tr.style.animationDuration = Math.max(18, text.length * 0.22) + "s";
  tickerDirty = false;
}
if (trackEl()) {
  rebuildTicker();
  // new content only swaps in when a loop ends, so the text never jumps while it scrolls
  trackEl().addEventListener("animationiteration", () => { if (tickerDirty) rebuildTicker(); });
}
function tickerSet(patch) {
  Object.assign(ticker, patch);
  tickerDirty = true;
  if (showingWelcome) rebuildTicker(); // first real news replaces the welcome text straight away
}

// every chat message: ticker highlight + a host glances at the screen (works with the chat feed off too)
export function noteChat({ username, text }) {
  const clean = String(text || "").trim().slice(0, 70);
  if (clean) tickerSet({ chats: [...ticker.chats, `${username}: ${clean}`].slice(-3) });
  window.dispatchEvent(new CustomEvent("stage:chat"));
}

// ---- topic bar ----
let lastTopic = "";
export function setOverlay({ phase, topic }) {
  const bar = $("topicBar");
  tickerSet({ topic: phase === "discussion" ? topic || "" : "" });
  if (phase === "discussion" && topic && topic !== lastTopic) stageFx({ kind: "topic", text: topic });
  lastTopic = phase === "discussion" ? topic || "" : "";
  const text =
    phase === "discussion" ? "🔥 Today's topic: " + (topic || "...") : PHASE_TEXT[phase] || "";
  if (bar.textContent === text) return;
  bar.textContent = text; // textContent only, never innerHTML
  bar.classList.remove("pop");
  void bar.offsetWidth;
  bar.classList.add("pop");
  if (phase === "opening") react("jump");
}

// ---- gift banners, one at a time ----
const giftQueue = [];
let giftBusy = false;
let current = null;   // the gift on screen right now
let hideTimer = 0;

// no icon picture comes from TikTok, so a few well-known gifts get an emoji
const GIFT_ICONS = [
  [/rose/i, "🌹"], [/heart|love/i, "💖"], [/lion/i, "🦁"], [/universe|galaxy/i, "🌌"], [/rocket/i, "🚀"],
  [/ice ?cream/i, "🍦"], [/donut/i, "🍩"], [/panda/i, "🐼"], [/corgi|dog/i, "🐶"], [/swan/i, "🦢"],
  [/money|cash/i, "💸"], [/crown|queen|king/i, "👑"], [/diamond/i, "💎"], [/fire/i, "🔥"],
];
const giftIcon = (g, big) => (GIFT_ICONS.find(([re]) => re.test(g.giftName || "")) || [0, big ? "👑" : "🎁"])[1];

const sameGift = (a, b) => a && b && a.username === b.username && a.giftName === b.giftName;

function showCombo(g, pop) {
  const el = $("giftBanner").querySelector(".gCombo");
  el.textContent = (g.giftCount || 1) > 1 ? "x" + g.giftCount : "";
  if (pop) { el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop"); }
}

function holdMs(big) { return giftQueue.length ? (big ? 2500 : 1600) : (big ? 7000 : 4000); }

function scheduleHide(big) {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    $("giftBanner").classList.remove("show");
    current = null;
    setTimeout(pumpGifts, giftQueue.length ? 150 : 450);
  }, holdMs(big));
}

export function showGift(g) {
  tickerSet({ gift: `${g.username} sent ${g.giftName}${(g.giftCount || 1) > 1 ? " x" + g.giftCount : ""}` });
  // same person sends the same gift again while it is on screen: the combo counter goes up
  if (current && sameGift(current, g)) {
    current.giftCount = (current.giftCount || 1) + (g.giftCount || 1);
    current.diamondValue = (current.diamondValue || 0) + (g.diamondValue || 0);
    showCombo(current, true);
    scheduleHide(current.diamondValue >= BIG_AT);
    return;
  }
  const last = giftQueue[giftQueue.length - 1];
  if (sameGift(last, g)) {
    // same person, same gift, still waiting: one banner with the total
    last.giftCount = (last.giftCount || 1) + (g.giftCount || 1);
    last.diamondValue = (last.diamondValue || 0) + (g.diamondValue || 0);
  } else {
    giftQueue.push(g);
  }
  // a storm: keep only a few banners, the smallest gifts are dropped first
  while (giftQueue.length > 4) {
    let k = 0;
    giftQueue.forEach((x, i) => { if ((x.diamondValue || 0) < (giftQueue[k].diamondValue || 0)) k = i; });
    giftQueue.splice(k, 1);
  }
  if (!giftBusy) pumpGifts();
}

function pumpGifts() {
  const g = giftQueue.shift();
  if (!g) { giftBusy = false; return; }
  giftBusy = true;
  current = g;
  const hurry = giftQueue.length > 0; // more gifts are waiting: keep this one short and light

  const el = $("giftBanner");
  const big = g.diamondValue >= BIG_AT;
  const icon = el.querySelector(".gIcon");
  icon.textContent = giftIcon(g, big);
  icon.classList.remove("fly"); void icon.offsetWidth; icon.classList.add("fly"); // flies in from the left
  const gt = el.querySelector(".gText");
  gt.textContent = "";
  const who = document.createElement("b");
  who.textContent = g.username; // textContent only: viewer names are never parsed as markup
  gt.append(who, ` sent ${g.giftName}`);
  showCombo(g, (g.giftCount || 1) > 1);
  el.classList.toggle("big", big);
  requestAnimationFrame(() => el.classList.add("show"));

  const nowMs = performance.now();
  if (big) {
    calmReact("biggift");
    if (!hurry && nowMs - lastConfettiAt > 6000) { lastConfettiAt = nowMs; confetti(50); }
    burst(["💎", "👑", "🤩", "✨"], { x: 50, y: 50, count: hurry ? 5 : 10, spread: 60 });
    if (!hurry && nowMs - lastShakeAt > 10000) {
      lastShakeAt = nowMs;
      $("stage").classList.remove("shake"); void $("stage").offsetWidth; $("stage").classList.add("shake");
    }
  } else {
    calmReact("gift");
    if (!hurry) burst(["🎁", "💖", "✨"], { ...hostPoint(), count: 5 });
  }

  scheduleHide(big);
}

// ---- follower milestones: confetti, emoji burst and a message on the LED wall ----
let followCount = 0;
function milestone(n) {
  confetti(90);
  burst(["🎉", "💜", "🥳", "✨"], { x: 50, y: 50, count: 12, spread: 70 });
  stageFx({ kind: "milestone", text: `🎉 ${n} new followers!` });
  tickerSet({ chats: [...ticker.chats, `🎉 ${n} new followers tonight!`].slice(-3) });
}

// ---- join / follow toasts ----
export function showToast({ kind, username }) {
  const box = $("toasts");
  const el = document.createElement("div");
  const follow = kind === "follow";
  el.className = "toast" + (follow ? " follow" : "");
  const who = document.createElement("b");
  who.textContent = username; // textContent only
  el.append(`${follow ? "💜" : "👋"} `, who, ` ${follow ? "followed" : "joined"}`);
  box.appendChild(el);
  while (box.children.length > 2) box.removeChild(box.firstChild);

  requestAnimationFrame(() => el.classList.add("show"));
  setTimeout(() => el.classList.remove("show"), 2700);
  setTimeout(() => el.remove(), 3000);

  if (follow) {
    react("follow");
    burst(["💜", "💖", "🥰"], { x: 50, y: 60, count: 6, spread: 40 });
    tickerSet({ follower: username });
    followCount++;
    if (FOLLOW_MILESTONE > 0 && followCount % FOLLOW_MILESTONE === 0) milestone(followCount);
  } else react("join");
}

// ---- live chat feed (off unless ?chat=on) ----
const CHAT_FX = [
  [/(haha|lol|lmao|😂|🤣)/i, ["😂", "🤣"], "laugh"],
  [/(love|❤|💖|😍)/i, ["❤️", "💖"], "jump"],
  [/(fire|🔥|lit)/i, ["🔥"], "jump"],
  [/(wow|omg|😱)/i, ["😱", "🤯"], "jump"],
];

export function addChat({ username, text }) {
  const box = $("chatFeed");
  const el = document.createElement("div");
  el.className = "chatline";
  const name = document.createElement("b");
  name.textContent = username;
  const body = document.createElement("span");
  body.textContent = text; // textContent only, so viewer text can't inject markup
  el.append(name, body);
  box.appendChild(el);
  while (box.children.length > 6) box.removeChild(box.firstChild);
  setTimeout(() => el.remove(), 15000);

  // viewers' words make little things happen on stage
  for (const [re, emojis, kind] of CHAT_FX) {
    if (re.test(text || "")) {
      burst(emojis, { x: 20 + Math.random() * 60, y: 65, count: 3 });
      if (Math.random() < 0.35) react(kind);
      break;
    }
  }
}
// ---- BOOST SHOW: Glove / x2 / x3 / last 30 seconds ----
// x2 and x3: a huge glowing number slams in. Glove: two big red gloves fly in and knock together 3 times.
// "text" is the short message that also runs on the LED wall (main.js).
// "hits" = when things hit (ms from the start): the shake, flash, sparks and the thump sound. The glove hits
// match the glove animation in stage.css (14%, 33% and 52% of 3.2 s).
const BOOSTS = {
  glove: { text: "\u{1F94A} GLOVE!", word: "GLOVE!", sub: "", ms: 3200, hits: [450, 1055, 1665], colors: ["#ff2d55", "#ff8a1f", "#fff35c", "#ffffff"], emojis: ["\u{1F94A}", "\u{1F4A5}", "✨"] },
  x2: { text: "⚡ x2 BOOST!", word: "X2", sub: "BOOST!", ms: 3000, hits: [330], colors: ["#ffd21f", "#ff8a1f", "#ffffff", "#fff4b8"], emojis: ["⚡", "✨", "\u{1F4AB}"] },
  x3: { text: "\u{1F525} x3 BOOST!", word: "X3", sub: "BOOST!", ms: 3000, hits: [330], colors: ["#ff3b30", "#ff7a00", "#ffd21f", "#ffffff"], emojis: ["\u{1F525}", "⚡", "\u{1F680}"] },
  final: { text: "⏱ LAST 30 SECONDS!", word: "LAST 30", sub: "SECONDS!", ms: 3000, hits: [330], colors: ["#22e1e6", "#8a3dff", "#ffffff"], emojis: ["⏱", "\u{1F525}", "✨"] },
};
let boostTimers = [];
const retrigger = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };

function sparks(colors, n = 18) {
  const box = $("bfSparks");
  if (!box) return;
  for (let i = 0; i < n; i++) {
    const el = document.createElement("i");
    el.className = "spark";
    const a = Math.random() * Math.PI * 2, d = 18 + Math.random() * 34; // cqw
    el.style.setProperty("--dx", Math.cos(a) * d + "cqw");
    el.style.setProperty("--dy", Math.sin(a) * d * 0.8 + "cqw");
    el.style.setProperty("--c", colors[i % colors.length]);
    box.appendChild(el);
    setTimeout(() => el.remove(), 1000);
  }
  while (box.children.length > 60) box.removeChild(box.firstChild);
}

export function showBoost(kind) {
  const b = BOOSTS[kind];
  const el = $("boostBanner");
  if (!b || !el) return null;
  boostTimers.forEach(clearTimeout);
  boostTimers = [];
  $("bfWord").textContent = b.word;
  $("bfSub").textContent = b.sub;
  el.dataset.kind = kind;
  el.classList.remove("show"); void el.offsetWidth; // restart every animation
  el.classList.add("show");

  // every hit: flash, ring, sparks, a little screen shake, and a "stage:hit" event for the thump sound
  const hit = () => {
    retrigger($("bfFlash"), "hit");
    retrigger($("bfRing"), "hit");
    if (kind === "glove") retrigger($("bfPow"), "hit");
    sparks(b.colors, kind === "glove" ? 20 : 26);
    const st = $("stage");
    st.classList.remove("shake"); void st.offsetWidth; st.classList.add("shake");
    window.dispatchEvent(new CustomEvent("stage:hit", { detail: { kind } }));
  };
  b.hits.forEach((t) => boostTimers.push(setTimeout(hit, t)));
  boostTimers.push(setTimeout(() => el.classList.remove("show"), b.ms));
  burst(b.emojis, { x: 50, y: 40, count: 8, spread: 70 });
  return b.text;
}

// ---- top gifters (left) and top tappers (right) ----
// The server sends { type: "board", gifters: [{ name, v }], tappers: [...] } (best first, at most 10).
const BOARD_MAX = 10;
const boards = {};
function boardFor(kind) {
  if (!boards[kind]) {
    const root = $(kind === "gifters" ? "boardL" : "boardR");
    if (!root) return null;
    boards[kind] = { root, list: root.querySelector(".blist"), rows: new Map() };
  }
  return boards[kind];
}
const shortNum = (n) => {
  n = Math.round(Number(n) || 0);
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (n >= 1e4) return Math.round(n / 1e3) + "K";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + "K";
  return String(n);
};
function renderBoard(kind, items) {
  const b = boardFor(kind);
  if (!b) return;
  const list = (Array.isArray(items) ? items : []).filter((p) => p && p.name).slice(0, BOARD_MAX);
  b.root.classList.toggle("empty", list.length === 0);
  const keep = new Set();
  list.forEach((p, i) => {
    keep.add(p.name);
    let row = b.rows.get(p.name);
    if (!row) {
      row = document.createElement("div");
      row.className = "brow";
      row.style.transform = `translateY(${i * 100}%)`;
      const rk = document.createElement("span"); rk.className = "rk";
      const nm = document.createElement("span"); nm.className = "nm"; nm.textContent = p.name; // textContent only: names are never parsed as markup
      const vl = document.createElement("span"); vl.className = "vl";
      row.append(rk, nm, vl);
      row._rk = rk; row._vl = vl; row._v = null;
      b.list.appendChild(row);
      b.rows.set(p.name, row);
    }
    row.classList.remove("gone");
    row.dataset.rank = String(i + 1);
    row._rk.textContent = i === 0 ? "\u{1F451}" : String(i + 1);
    if (row._v !== p.v) {
      row._vl.textContent = shortNum(p.v);
      if (row._v !== null) retrigger(row, "bump");
      row._v = p.v;
    }
    row.style.transform = `translateY(${i * 100}%)`;
    // a long name shrinks to fit instead of being cut (down to 70%)
    requestAnimationFrame(() => {
      const nm = row.children[1];
      nm.style.fontSize = "";
      if (nm.scrollWidth > nm.clientWidth + 1) nm.style.fontSize = Math.max(0.7, nm.clientWidth / nm.scrollWidth) + "em";
    });
  });
  for (const [name, row] of b.rows) {
    if (keep.has(name)) continue;
    b.rows.delete(name);
    row.classList.add("gone");
    setTimeout(() => row.remove(), 450);
  }
}
export function setBoard(m) {
  renderBoard("gifters", m && m.gifters);
  renderBoard("tappers", m && m.tappers);
}