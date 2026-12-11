import { NAMES, showName, PLAYBACK_RATE, DANCE_AT, BIG_AT, DEFAULT_HOST, SAFE_TOP, CAPTION_TOP, getWsUrl } from "./config.js";
import { AudioPlayer } from "./audio.js";
import { createStudio } from "./studio.js";
import { createSfx } from "./sfx.js";
import { createFlow } from "./entrance.js";
import { addChat, noteChat, setOverlay, showGift, showLowerThird, resetLowerThird, showToast, showBoost, setBoard } from "./overlay.js";

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wordCount = (t) => t.trim().split(/\s+/).filter(Boolean).length;

const PARAMS = new URLSearchParams(location.search);

// the zone under TikTok's battle bar: ?safe=18 moves it, ?cap=58 moves the captions
const num = (k, d) => { const v = parseFloat(PARAMS.get(k)); return Number.isFinite(v) ? v : d; };
document.documentElement.style.setProperty("--safe", num("safe", SAFE_TOP) + "cqh");
document.documentElement.style.setProperty("--cap", num("cap", CAPTION_TOP) + "cqh");
if (PARAMS.get("badge") !== "on") $("liveBadge").style.display = "none"; // TikTok has its own LIVE badge (?badge=on shows ours)

const CHAT_ON = PARAMS.get("chat") === "on";
if (CHAT_ON) $("chatFeed").style.display = "flex";

// ?bg=clear -> transparent background, ?bg=green -> green screen
const BG = (PARAMS.get("bg") || "").toLowerCase();
if (BG === "clear" || BG === "green") document.body.classList.add(BG);

// ?sound=off -> this page never plays sound (the host still talks with mouth and captions)
const SOUND_OFF = PARAMS.get("sound") === "off";

// the PixiJS studio: background, the host, desk (studio.js)
const studio = await createStudio($("stage"));
const avatars = studio.hosts;
if (PARAMS.get("quality") === "low") studio.setQuality("low"); // ?quality=low in the link
if (PARAMS.get("board") === "off") document.documentElement.classList.add("noboard"); // ?board=off hides the two lists
if (PARAMS.get("ticker") !== "on") $("ticker").style.display = "none"; // the news-style ticker is off unless you add ?ticker=on

// topic swipe and follower milestones come from overlay.js as events
window.addEventListener("stage:fx", (e) => {
  const d = e.detail || {};
  if (d.kind === "topic") studio.fx.topicSwipe(d.text);
  else if (d.kind === "milestone") studio.fx.milestone(d.text);
});
// a viewer wrote in chat: the host glances at the screen (only when not talking)
window.addEventListener("stage:chat", () => { studio.activeHost().glance(); });
const player = new AudioPlayer();
const sfx = createSfx(player.ctx, SOUND_OFF);
const flow = createFlow(studio, sfx);
const PITCH = { hostA: 1.2, hostB: 0.85 }; // only used by the browser-voice fallback

// Today's host: set by the control page (the server sends "host"), or ?host=hostB in the link
function setHost(id) {
  if (id !== "hostA" && id !== "hostB") return;
  const changed = studio.active !== id;
  studio.setActive(id);
  document.getElementById("stage").dataset.host = id; // the CSS colours follow the host
  if (changed) {
    resetLowerThird();
    if (flow.isLive()) studio.fx.setTitle(showName(id), { big: false });
  }
}
let ws;
let speaker = null; // the active host's id while talking, otherwise null
const ready = []; // { line, buffer | null } waiting to be played
let decodeChain = Promise.resolve();
let epoch = 0;            // bumps on "interrupt" so lines still being decoded are dropped
let cancelCurrent = null; // while a line plays, calling this cuts it short
let speakToken = 0;

// ---- face loop ----
let last = performance.now();
function frame(now) {
  const dt = now - last;
  last = now;
  const level = player.getLevel();
  studio.fx.setTalk(speaker ? level : 0);
  const id = studio.active;
  avatars[id].update(dt, speaker ? level : 0);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- speaker / captions ----
function setSpeaker(id) {
  speaker = id;
  studio.activeHost().setSpeaking(!!id);
}
// Long lines are cut into short pieces that show one after another, so the card stays small.
const SUB_MAX = 70; // characters per piece
let subTimers = [];
function chunkText(text) {
  const sentences = String(text || "").trim().split(/(?<=[.!?\u2026])\s+/).filter(Boolean);
  const pieces = [];
  for (const s of sentences) {
    if (s.length <= SUB_MAX) { pieces.push(s); continue; }
    let cur = "";
    for (const w of s.split(/\s+/)) {
      if (cur && (cur + " " + w).length > SUB_MAX) { pieces.push(cur); cur = w; }
      else cur = cur ? cur + " " + w : w;
    }
    if (cur) pieces.push(cur);
  }
  // glue tiny pieces to their neighbour while they still fit
  const out = [];
  for (const p of pieces) {
    if (out.length && (out[out.length - 1] + " " + p).length <= SUB_MAX) out[out.length - 1] += " " + p;
    else out.push(p);
  }
  return out.length ? out : [""];
}
function setSubText(text) {
  const el = $("subText");
  el.textContent = text;
  el.classList.remove("pop"); // restart the little pop animation
  void el.offsetWidth;
  el.classList.add("pop");
}
function showSubtitle(line, ms) {
  const box = $("subtitle");
  subTimers.forEach(clearTimeout);
  subTimers = [];
  box.dataset.speaker = line.speaker; // colours the card pink or blue
  $("subName").textContent = line.name || NAMES[line.speaker];
  const pieces = chunkText(line.text);
  setSubText(pieces[0]);
  box.classList.add("on");
  if (pieces.length > 1) {
    const total = pieces.reduce((n, p) => n + p.length, 0) || 1;
    const span = Math.max(1500, ms || wordCount(line.text) * 330);
    let at = 0;
    for (let i = 1; i < pieces.length; i++) {
      at += (pieces[i - 1].length / total) * span;
      subTimers.push(setTimeout(() => setSubText(pieces[i]), at));
    }
  }
}
function clearSubtitle() {
  subTimers.forEach(clearTimeout);
  subTimers = [];
  $("subtitle").classList.remove("on"); // fades out
}

// ---- network ----
function sendFinished(id) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "finished", id }));
}

// Decode in arrival order so lines never play out of order.
function handleLine(m) {
  const myEpoch = epoch;
  decodeChain = decodeChain
    .then(async () => {
      let buffer = null;
      if (m.audio && m.audio.base64) {
        try {
          buffer = await player.decode(m.audio.base64);
        } catch (err) {
          console.warn("[audio] decode failed, using browser voice:", err);
        }
      }
      if (myEpoch === epoch) ready.push({ line: m.line, buffer });
    })
    .catch(() => {});
}

// the two lists, and the #1 gifter on the LED wall
function applyBoard(m) {
  setBoard(m);
  const top = m && Array.isArray(m.gifters) && m.gifters[0];
  studio.fx.wall.setTop(top ? top.name : null);
}

function onGift(m) {
  showGift(m);
  studio.fx.gift(m);
  const coins = m.diamondValue || 0;
  studio.activeHost().react(coins >= DANCE_AT); // from DANCE_AT coins the host hops
  if (coins >= BIG_AT) { studio.camera.bigGift(); sfx.ding(); }
}

// ---- test tools: open the browser console (F12) on the stage page and type these ----
//   fake.gift(1)          small gift          fake.gift(5000)   big gift
//   fake.host("hostB")                   switch Today's host (hostA = Kemi, hostB = Marcus)
//   fake.emotion("surprised")            (neutral, happy, laughing, surprised, sarcastic, annoyed)
//   fake.gesture("shrug")                (wave, clap, cheer, facepalm, shrug, point, explain)
//   fake.say("Hello everyone!", "happy", "wave")   a line with captions + mouth movement
window.fake = {
  gift(diamondValue = 1, giftName = "Test Gift", username = "tester") {
    onGift({ type: "gift", username, giftName, diamondValue, giftCount: 1 });
  },
  // fake.phase("lobby") = show running, fake.phase("standby") = starting soon, fake.phase("opening") = welcome
  phase(p = "lobby") { setOverlay({ phase: p, topic: null }); flow.setPhase(p); },
  flash(text = "Test message on the wall") { studio.fx.flash(text); },
  // fake.board() fills both lists with pretend people; fake.board(false) empties them
  board(on = true) {
    const names = ["winnie", "mo_gamer", "sara.k", "bigtony99", "luna_dxb", "khalid", "noor", "jay_official", "fatima", "a_very_long_name_here"];
    applyBoard(on ? {
      gifters: names.map((name, i) => ({ name, v: Math.round(30000 / (i + 1) ** 1.3) })),
      tappers: names.slice().reverse().map((name, i) => ({ name, v: Math.round(4800 / (i + 1) ** 1.1) })),
    } : { gifters: [], tappers: [] });
  },
  boost(kind = "x2") { window.dispatchEvent(new CustomEvent("fakeboost", { detail: kind })); },
  host(id) { setHost(id); },
  emotion(e) { studio.activeHost().setEmotion(e); },
  gesture(g) { studio.activeHost().gesture(g); },
  // fake.wall("Bo") puts a name on the card; fake.wall("Bo", true) = gold (special gift)
  wall(name = "Tester", premium = false) { studio.fx.wall.setName(name, { premium }); },
  say(text = "This is a test line.", emotion = "neutral", gesture = null) {
    const host = studio.active;
    ready.push({ line: { id: "fake" + Date.now(), speaker: host, text, emotion, gesture, name: NAMES[host] }, buffer: null });
  },
};
// the same thing works with: window.dispatchEvent(new CustomEvent("fake", { detail: { gift: 5000 } }))
window.addEventListener("fakeboost", (e) => { const text = showBoost(e.detail); if (text) { studio.fx.flash(text, 0xffd21f, 3000); studio.camera.bigGift(); } });
// every hit of a boost (glove knock, number slam) gets a thump
window.addEventListener("stage:hit", (e) => { if (e.detail && e.detail.kind === "glove") sfx.punch(); });
window.addEventListener("fake", (e) => { if (e.detail && e.detail.gift != null) window.fake.gift(e.detail.gift); });

function connect() {
  ws = new WebSocket(getWsUrl());
  ws.onclose = () => setTimeout(connect, 2000);
  ws.onerror = () => {};
  ws.onmessage = (ev) => {
    let m;
    try { m = JSON.parse(ev.data); } catch { return; }

    switch (m.type) {
      case "line":
        handleLine(m);
        break;
      case "interrupt":
        interrupt();
        break;
      case "overlay":
        setOverlay(m);
        flow.setPhase(m.phase);
        break;
      case "camera":
        studio.camera.setMode(m.shot);
        break;
      case "quality":
        studio.setQuality(m.level);
        break;
      case "gift":
        onGift(m);
        break;
      case "wall":
        studio.fx.wall.setName(m.name, { silent: !!m.silent, premium: !!m.premium });
        break;
      case "host":
        setHost(m.host);
        break;
      case "boost": {
        const text = showBoost(m.kind);
        if (text) { studio.fx.flash(text, 0xffd21f, 3000); studio.camera.bigGift(); if (m.kind !== "glove") sfx.ding(); }
        break;
      }
      case "board":
        applyBoard(m);
        break;
      case "toast":
        showToast(m);
        break;
      case "chat":
        noteChat(m);
        if (CHAT_ON) addChat(m);
        break;
    }
  };
}

// ---- free browser voice, used when Deepgram gave no audio ----
function speakWithBrowser(line) {
  return new Promise((resolve) => {
    const words = wordCount(line.text);
    if (!("speechSynthesis" in window)) {
      setTimeout(resolve, words * 350 + 400);
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      player.fake = false;
      resolve();
    };
    const timer = setTimeout(() => {
      speechSynthesis.cancel();
      finish();
    }, Math.min(15000, words * 600 + 3000));

    const u = new SpeechSynthesisUtterance(line.text);
    u.pitch = PITCH[line.speaker] || 1;
    u.onend = finish;
    u.onerror = finish;
    player.fake = true;
    speechSynthesis.speak(u);
  });
}

// moves the mouth for a while without making any sound
async function pretendToSpeak(ms) {
  const mine = ++speakToken;
  player.fake = true;
  try { await sleep(ms); } finally { if (mine === speakToken) player.fake = false; }
}

// Pause pressed: stop talking right now, drop anything waiting.
function interrupt() {
  epoch++;
  ready.length = 0;
  if (cancelCurrent) cancelCurrent();
  try { player.stop(); } catch (e) {}
  try { speechSynthesis.cancel(); } catch (e) {}
  speakToken++;
  player.fake = false;
  setSpeaker(null);
  clearSubtitle();
}

// ---- play loop ----
async function playLoop() {
  for (;;) {
    const item = ready.shift();
    if (!item) {
      await sleep(50);
      continue;
    }
    await flow.ready(); // wait until the hosts are in their seats
    const { line, buffer } = item;
    line.speaker = studio.active; // there is only one host on stage: every line is theirs
    line.name = NAMES[line.speaker];

    setSpeaker(line.speaker);
    showLowerThird(line.speaker, line.name);
    studio.camera.onLine(line.speaker);
    studio.fx.speaker(line.speaker);
    avatars[line.speaker].setEmotion(line.emotion);
    if (line.gesture) {
      const av = avatars[line.speaker];
      // wait a moment so the gesture lands with the first words; skip if this host gestured very recently
      if (performance.now() - (av.lastGestureAt || 0) > 5000) {
        av.lastGestureAt = performance.now();
        setTimeout(() => av.gesture(line.gesture), 250);
      }
    }
    showSubtitle(line, buffer ? (buffer.duration / PLAYBACK_RATE) * 1000 : wordCount(line.text) * 330);

    try {
      const locked = SOUND_OFF || player.ctx.state !== "running"; // no sound on this page
      const cancelled = new Promise((r) => { cancelCurrent = r; });
      let work;
      if (buffer && !locked) {
        const ms = (buffer.duration / PLAYBACK_RATE) * 1000 + 3000;
        work = Promise.race([player.playBuffer(buffer), sleep(ms)]);
      } else if (buffer) {
        // silent, but keep the mouths, captions and pacing right
        work = pretendToSpeak((buffer.duration / PLAYBACK_RATE) * 1000 + 300);
      } else if (!locked) {
        // Some browsers (OBS, TikTok) have no voices and "finish" instantly,
        // so a line always lasts at least as long as speaking it would take.
        work = Promise.all([speakWithBrowser(line), sleep(wordCount(line.text) * 300 + 500)]);
      } else {
        work = pretendToSpeak(wordCount(line.text) * 350 + 400);
      }
      await Promise.race([work, cancelled]);
    } catch (err) {
      console.warn("[play] failed:", err);
      await sleep(wordCount(line.text) * 350 + 400);
    }
    cancelCurrent = null;

    sendFinished(line.id);

    if (ready.length === 0) {
      studio.camera.onQuiet();
      studio.fx.speaker(null);
      setSpeaker(null);
      clearSubtitle();
    }
  }
}

// ---- startup: starts by itself, no button needed ----
// Small "enable sound" hint, only shown when the browser blocks audio.
// (?hint=off hides it, e.g. for the stream itself.)
const chip = document.createElement("button");
chip.id = "soundChip";
chip.textContent = "\u{1F507} Click once to enable sound";
if (PARAMS.get("hint") !== "off" && !SOUND_OFF) document.body.appendChild(chip);

function refreshChip() {
  chip.style.display = player.ctx.state === "running" ? "none" : "block";
}
player.ctx.onstatechange = refreshChip;

async function unlockAudio() {
  if (player.ctx.state === "running") return;
  try { speechSynthesis.speak(new SpeechSynthesisUtterance("")); } catch {} // unlock browser voice
  try { await player.unlock(); } catch {}
  refreshChip();
}
// any click, tap or key press on the stage page unlocks sound
for (const ev of ["pointerdown", "keydown", "touchstart"]) {
  window.addEventListener(ev, unlockAudio, { passive: true });
}
chip.onclick = unlockAudio;
// the Control page can ask its hidden stage copy to unlock sound
window.addEventListener("message", (e) => {
  if (e.origin === location.origin && e.data && e.data.type === "unlock") unlockAudio();
});

setHost(PARAMS.get("host") === "hostB" ? "hostB" : DEFAULT_HOST);

let started = false;
function begin() {
  if (started) return;
  started = true;
  try { void player.unlock(); } catch {} // works by itself where the browser allows autoplay
  refreshChip();
  connect();
  void playLoop();
}

begin();