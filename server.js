require('dotenv').config();
const crypto = require('node:crypto');
const express = require('express');
const http = require('http');
const path = require('path');
const { TikTokSource } = require('./src/tiktok');
const { FakeSource, FakeBattle } = require('./src/fake');
const { EventQueue } = require('./src/queue');
const { isSafeComment, isOffLimits, cleanComment, cleanName } = require('./src/filter');
const { Brain } = require('./src/brain');
const { MockBrain } = require('./src/mockBrain');
const { StageHub, StageSink } = require('./src/stage');
const { DeepgramTts } = require('./src/tts');
const { Show } = require('./src/show');
const { Battle } = require('./src/battle');
const { GeminiClient } = require('./src/gemini');
const { SessionMemory } = require('./src/memory');
const { Rewards } = require('./src/rewards');
const rewardsConfig = require('./src/rewards'); // SPECIAL_GIFTS and WALL_COINS: the gift names and prices for the manual buttons

const PORT = Number(process.env.PORT) || 3000;
const ON_RENDER = !!process.env.RENDER;
const PASSWORD = process.env.CONTROL_PASSWORD || '';
const PUBLIC_HOST = process.env.PUBLIC_HOST || process.env.RENDER_EXTERNAL_HOSTNAME || '';

// Fake events only when you ask for them: `npm run fake`. Never by accident.
const FAKE = process.argv.includes('--fake');

const app = express();
app.use(express.json());

// ---- password for the control page and its buttons (the stage page stays open) ----
function samePass(a, b) {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
}
const PROTECTED = ['/test.html', '/show', '/connect', '/events'];
app.use((req, res, next) => {
  if (!PROTECTED.some(p => req.path === p || req.path.startsWith(p + '/'))) return next();
  if (!PASSWORD) {
    if (ON_RENDER) return res.status(503).send('Set CONTROL_PASSWORD in Render > Environment, then redeploy.');
    return next(); // on your own computer no password is needed
  }
  const h = req.headers.authorization || '';
  if (h.startsWith('Basic ')) {
    const pass = Buffer.from(h.slice(6), 'base64').toString().split(':').slice(1).join(':');
    if (samePass(pass, PASSWORD)) return next();
  }
  res.set('WWW-Authenticate', 'Basic realm="Cohost control"').status(401).send('Password needed');
});

app.use(express.static(path.join(__dirname, 'public')));

const server = http.createServer(app);
const queue = new EventQueue();
const memory = new SessionMemory();
const rewards = new Rewards();

// ---- events -> browser pages (the test page listens here) ----
let clients = [];

app.get('/events', (req, res) => {
  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive'
  });
  res.flushHeaders();
  clients.push(res);
  res.write(`data: ${JSON.stringify(usageSnapshot())}\n\n`);
  res.write(`data: ${JSON.stringify({ type: 'host', host: activeHost })}\n\n`);
  res.write(`data: ${JSON.stringify(battle.snapshot())}\n\n`);
  req.on('close', () => { clients = clients.filter(c => c !== res); });
});

// What the control page shows in "AI and voice usage".
function usageSnapshot() {
  return {
    type: 'usage',
    ai: brain && brain.usage ? brain.usage() : [],
    active: (brain && brain.lastModel) || '',
    aiProblem: (brain && brain.lastError) || '',
    voice: tts ? tts.usage() : null
  };
}
setInterval(() => { if (clients.length) broadcast(usageSnapshot()); }, 3000).unref();

function broadcast(e) {
  const payload = `data: ${JSON.stringify(e)}\n\n`;
  clients.forEach(res => res.write(payload));
}

// ---- the brain (Groq, with Gemini as backup) ----
function makeBrain() {
  const providers = [];

  // Groq. Limits are set a little under the real ones: 30 a minute and 1000 a day until Dec 14 2026,
  // then 10 a minute and 100 a day. The switch happens by itself on that date.
  // All Groq models share one counter. If your limit is higher, raise the numbers.
  const LOW_LIMITS = Date.now() >= Date.UTC(2026, 11, 14);
  const GROQ_PER_MIN = LOW_LIMITS ? 9 : 25;
  const GROQ_PER_DAY = LOW_LIMITS ? 95 : 900;
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  if (groqKey) {
    const Groq = require('groq-sdk');
    const client = new Groq({ apiKey: groqKey, maxRetries: 0, timeout: 8000 });
    [process.env.GROQ_MODEL || 'openai/gpt-oss-120b',
     process.env.GROQ_MODEL_BACKUP || 'openai/gpt-oss-20b']
      .filter((m, i, a) => m && a.indexOf(m) === i)
      .forEach(m => providers.push({ id: 'groq:' + m, model: m, client, group: 'groq', perMin: GROQ_PER_MIN, perDay: GROQ_PER_DAY, jsonMode: !/gpt-oss/.test(m) }));
  }

  // Gemini backup (each model has its own counter).
  const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (geminiKey) {
    const client = new GeminiClient({ apiKey: geminiKey, timeoutMs: 8000 });
    [process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
     process.env.GEMINI_MODEL_BACKUP || 'gemini-3.1-flash-lite']
      .filter((m, i, a) => m && a.indexOf(m) === i)
      .forEach(m => providers.push({ id: 'gemini:' + m, model: m, client, perMin: 14, perDay: 480 }));
  }

  if (providers.length) {
    console.log('Brain:', providers.map(p => p.id).join(' -> '));
    return new Brain({ providers });
  }
  if (FAKE) {
    console.log('Brain: PRACTICE mode (no GROQ_API_KEY / GEMINI_API_KEY), canned lines only');
    return new MockBrain();
  }
  console.log('Brain: none. Add GROQ_API_KEY or GEMINI_API_KEY to .env to start the show.');
  return null;
}

const brain = makeBrain();

// ---- the stage page (avatars) and the voices ----
const allowedHosts = [`localhost:${PORT}`, `127.0.0.1:${PORT}`];
if (PUBLIC_HOST) allowedHosts.push(PUBLIC_HOST);
const hub = new StageHub(server, { allowedHosts });
hub.setOverlay('standby', null);
let activeHost = 'hostA'; // Today's host: hostA = Kemi, hostB = Marcus (the control page switch changes it)
hub.setHost(activeHost);

const deepgramKey = (process.env.DEEPGRAM_API_KEY || '').trim();
const tts = deepgramKey ? new DeepgramTts({ apiKey: deepgramKey }) : null;
console.log(tts
  ? 'Voice: Deepgram'
  : 'Voice: no DEEPGRAM_API_KEY, the stage page will use the free browser voice');

const sink = new StageSink({
  hub,
  tts,
  onLine: line => {
    console.log(`  ${line.name.toUpperCase().padEnd(7)} [${line.emotion}] ${line.text}`);
    broadcast({ type: 'line', speaker: line.speaker, name: line.name, text: line.text, emotion: line.emotion });
  }
});

// ---- the battle (score, timer, boosts) and the show ----
// show is created below; the battle talks to it through these small helpers
const battle = new Battle({
  onChange: snap => broadcast(snap),
  onSay: (lines, kind) => show.say(lines, { kind }),
  onBoost: kind => hub.send({ type: 'boost', kind }),     // the stage shows a banner for 2 seconds
  onFinal: () => hub.send({ type: 'boost', kind: 'final' })
});

// With no AI key the show still runs: the pre-written lines work, the AI parts fall back to pre-written replies.
const show = new Show({
  queue,
  brain,
  sink,
  memory,
  battle,
  onState: s => {
    broadcast({ type: 'showstate', ...s });
    hub.setOverlay(s.phase, s.topic);
  },
  onTurn: t => {
    const seen = t.activity ? t.activity.replace(/\n/g, '  |  ') : '(quiet)';
    console.log(`\n-- new turn. Hosts see: ${seen}`);
    broadcast({ type: 'turn', text: seen });
  }
});

// Buttons on the test page call these. The custom header stops other websites
// from pressing your buttons.
app.use('/show', (req, res, next) => {
  if (req.get('x-cohost') !== '1') return res.status(403).json({ ok: false, error: 'Forbidden' });
  next();
});
app.post('/show/start', (req, res) => res.json({ ok: show.start() }));
app.post('/show/stop', (req, res) => res.json({ ok: show.stop() }));
app.post('/show/pause', (req, res) => { show.pause(); res.json({ ok: true }); });
app.post('/show/resume', (req, res) => { show.resume(); res.json({ ok: true }); });
app.post('/show/topic', (req, res) => res.json({ ok: show.setTopic(req.body && req.body.text) }));
// Today's host: the avatar on stage, the voice and the personality.
app.post('/show/host', (req, res) => {
  const host = String((req.body && req.body.host) || '');
  if (host !== 'hostA' && host !== 'hostB') return res.status(400).json({ ok: false, error: 'Unknown host' });
  activeHost = host;
  show.setHost(host);
  hub.setHost(host);
  broadcast({ type: 'host', host });
  res.json({ ok: true, host });
});

// ---- battle controls (control page) ----
app.post('/show/battle/start', (req, res) => {
  if (!show.running) return res.status(400).json({ ok: false, error: 'Start the show first' });
  const minutes = Number(req.body && req.body.minutes);
  const seconds = Number(req.body && req.body.seconds) || (minutes > 0 ? minutes * 60 : 300);
  res.json({ ok: battle.start(seconds) });
});
app.post('/show/battle/stop', (req, res) => res.json({ ok: battle.stop() }));
app.post('/show/battle/gap', (req, res) => {
  const raw = String((req.body && req.body.gap) ?? '').trim();
  if (raw === '' || !Number.isFinite(Number(raw))) return res.status(400).json({ ok: false, error: 'Type a number, like -120' });
  res.json({ ok: true, gap: battle.setGap(Number(raw)) });
});
app.post('/show/battle/lead', (req, res) => res.json({ ok: battle.setLead(String((req.body && req.body.lead) || '')) }));
app.post('/show/battle/final', (req, res) => res.json({ ok: battle.setFinal(true) }));
app.post('/show/battle/style', (req, res) => {
  const ok = battle.setStyle(String((req.body && req.body.style) || ''));
  res.status(ok ? 200 : 400).json({ ok, error: ok ? undefined : 'Unknown style' });
});
app.post('/show/battle/boost', (req, res) => {
  const ok = battle.boost(String((req.body && req.body.kind) || ''));
  res.status(ok ? 200 : 400).json({ ok, error: ok ? undefined : 'Unknown boost' });
});
app.post('/show/battle/opponent', (req, res) => {
  const text = String((req.body && req.body.text) || '').trim();
  const kind = String((req.body && req.body.kind) || 'other');
  if (!show.running) return res.status(400).json({ ok: false, error: 'Start the show first' });
  if (!text && kind === 'other') return res.status(400).json({ ok: false, error: 'Type what the opponent said, or press a quick button' });
  res.json({ ok: show.opponent({ text, kind }) });
});

// Practice only (npm run fake): a pretend battle with a moving score, an opponent that talks and boosts.
let fakeBattle = null;
app.post('/show/fakebattle', (req, res) => {
  if (!FAKE) return res.status(400).json({ ok: false, error: 'Only in practice mode: start with npm run fake' });
  if (!show.running) return res.status(400).json({ ok: false, error: 'Start the show first' });
  if (!fakeBattle) fakeBattle = new FakeBattle({ battle, show });
  if (req.body && req.body.on === false) { fakeBattle.stop(); battle.stop({ silent: true }); return res.json({ ok: true, on: false }); }
  fakeBattle.start(90);
  res.json({ ok: true, on: true });
});
app.post('/show/clearqueue', (req, res) => res.json({ ok: true, cleared: show.clearQueue() }));
app.post('/show/cleartopic', (req, res) => res.json({ ok: show.clearTopic() }));
app.get('/show/state', (req, res) => res.json({ ok: true, ...show.state(), battle: battle.snapshot() }));

// Stage camera and picture quality (buttons on the control page).
const SHOTS = ['auto', 'wide', 'solo', 'close'];
app.post('/show/camera', (req, res) => {
  const shot = String((req.body && req.body.shot) || '');
  if (!SHOTS.includes(shot)) return res.status(400).json({ ok: false, error: 'Unknown camera shot' });
  hub.send({ type: 'camera', shot });
  res.json({ ok: true });
});
// Test buttons on the control page: pretend someone sent a reward gift.
const TEST_GIFTS = {
  wall: { giftName: 'Hand Heart', each: 100 },
  gold: { giftName: 'Sunglasses', each: 199 },
  big:  { giftName: 'Galaxy', each: 1000 }
};
let testCount = 0;
app.post('/show/testgift', (req, res) => {
  const g = TEST_GIFTS[String((req.body && req.body.kind) || '')];
  if (!g) return res.status(400).json({ ok: false, error: 'Unknown test gift' });
  testCount++;
  handleEvent({
    type: 'gift', user: 'testfan' + testCount, nickname: 'Test Fan ' + testCount,
    giftName: g.giftName, count: 1, each: g.each, diamonds: g.each, time: Date.now()
  });
  res.json({ ok: true });
});

// Manual rewards (control page): a backup for when a gift is not recognised. You type the viewer name and press a button.
// It goes through the same code as a real gift's card, but it is not counted as a
// gift: no stats, no gift banner, and the 30 second name protection is ignored (the button always wins).
app.post('/show/manualreward', (req, res) => {
  const kind = String((req.body && req.body.kind) || '');

  if (kind === 'clear') { // empty the name card
    rewards.reset();
    hub.setWall(null);
    return res.json({ ok: true });
  }
  if (kind !== 'wall' && kind !== 'gold') return res.status(400).json({ ok: false, error: 'Unknown reward' });

  const typed = String((req.body && req.body.name) || '').trim();
  if (!typed) return res.status(400).json({ ok: false, error: 'Type the viewer name first' });
  const name = cleanName(typed, ''); // same cleaning as real names (no symbols, 20 characters)

  rewards.reset();
  const special = (rewardsConfig.SPECIAL_GIFTS || [])[0];
  const coins = kind === 'gold' ? (special ? special.coins : 199) : (rewardsConfig.WALL_COINS || 100);
  const giftName = kind === 'gold' ? (special ? special.gift : 'Sunglasses') : 'Manual';
  const reward = rewards.handle({
    type: 'gift', user: name, nickname: name, name,
    giftName, count: 1, each: coins, diamonds: coins, time: Date.now()
  });
  if (!reward) return res.status(400).json({ ok: false, error: 'Not possible right now' });
  onReward(reward);
  res.json({ ok: true, name });
});

app.post('/show/quality', (req, res) => {
  const level = (req.body && req.body.level) === 'low' ? 'low' : 'high';
  hub.send({ type: 'quality', level });
  res.json({ ok: true });
});

// ---- every event from TikTok (or the fake source) lands here ----
function handleEvent(raw) {
  const e = { ...raw };

  if (e.type !== 'status' && e.type !== 'viewers') {
    e.name = cleanName(e.nickname, e.user);
  }

  if (e.type === 'chat') {
    e.comment = cleanComment(e.comment);
    if (!isSafeComment(e.comment)) {
      console.log('HIDDEN ', `${e.name}: ${e.comment}`);
      broadcast({ ...e, comment: '[hidden by filter]' });
      return; // never reaches the queue or the hosts
    }
    if (isOffLimits(e.comment)) {
      console.log('IGNORED ', `${e.name}: ${e.comment}  (race / religion bait: the hosts never see it)`);
      broadcast({ ...e, comment: '[ignored by filter]' });
      return; // the hosts do not answer it, not even as a joke
    }
  }

  const reward = rewards.handle(e);

  memory.observe(e);
  queue.push(e);
  broadcast(e);
  forwardToStage(e);
  onReward(reward);

  if (e.type !== 'like' && e.type !== 'viewers') {
    console.log(e.type.toUpperCase().padEnd(7), summary(e));
  }
}

// ---- gift rewards: the name card on the LED wall (see src/rewards.js) ----
function onReward(r) {
  if (!r) return;
  console.log('WALL    ', r.name + (r.premium ? '  (special gift)' : ''));
  hub.setWall(r.name, { premium: r.premium });
}

// Gifts, joins and chat also show on the stage page right away (banners, toasts).
let lastToastAt = 0;
function forwardToStage(e) {
  if (e.type === 'chat') {
    hub.send({ type: 'chat', username: e.name, text: e.comment });
  } else if (e.type === 'gift') {
    hub.send({ type: 'gift', username: e.name, giftName: e.giftName, giftCount: e.count, diamondValue: e.diamonds });
  } else if (e.type === 'join' || e.type === 'follow') {
    const now = Date.now();
    if (now - lastToastAt > 2000) {
      lastToastAt = now;
      hub.send({ type: 'toast', kind: e.type, username: e.name });
    }
  }
}

function summary(e) {
  switch (e.type) {
    case 'chat': return `${e.name}: ${e.comment}`;
    case 'gift': return `${e.name} sent ${e.count}x ${e.giftName} (${e.diamonds} diamonds)`;
    case 'status': return e.message;
    default: return e.name || '';
  }
}

// ---- connection ----
let source = null;

function stopSource() {
  if (source) { try { source.stop(); } catch (e) {} source = null; }
}

app.get('/connect', (req, res) => {
  const username = (req.query.user || process.env.TIKTOK_USERNAME || '').replace('@', '').trim();

  stopSource();
  memory.reset();
  rewards.reset();
  hub.setWall(null); // a new live starts with an empty name card
  queue.clear(); // old joins and comments shouldn't flood the first greeting

  if (FAKE) {
    source = new FakeSource({ onEvent: handleEvent });
    source.start();
    return res.json({ ok: true, fake: true });
  }

  if (!username) return res.status(400).json({ ok: false, error: 'Missing username' });

  source = new TikTokSource(username, {
    signApiKey: process.env.TIKTOK_SIGN_API_KEY,
    onEvent: handleEvent
  });
  source.start();
  res.json({ ok: true });
});

app.get('/health', (req, res) => res.send('ok'));

// On your computer: only you can open it. On Render: open to the internet (control page has a password).
server.listen(PORT, ON_RENDER ? '0.0.0.0' : '127.0.0.1', () => {
  console.log('');
  console.log(FAKE ? '*** FAKE MODE: pretend viewers, nothing from TikTok ***' : 'Real TikTok mode.');
  console.log(`Control page:  http://localhost:${PORT}/test.html`);
  console.log(`Stage page:    http://localhost:${PORT}/stage/index.html`);
  if (ON_RENDER && !PASSWORD) console.log('WARNING: set CONTROL_PASSWORD in Render > Environment');
  console.log('');
});

// Save what the hosts remember before stopping (Ctrl+C on your computer, or a restart on Render).
function shutDown() { stopSource(); battle.close(); memory.flush(); hub.close(); server.close(); process.exit(0); }
process.on('SIGINT', shutDown);
process.on('SIGTERM', shutDown);