// The link to the stage page (the page with the avatars), and the sink that
// makes the hosts speak there one line at a time.
//
// A line only counts as finished when the stage page says so, so the next line
// (and the next host) never starts while someone is still talking.

const { WebSocketServer, WebSocket } = require('ws');
const { board } = require('./leaderboard');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const wordCount = t => t.trim().split(/\s+/).filter(Boolean).length;

// How long to wait for "finished" before giving up on a line (page closed, audio stuck...).
const BOARD_EVERY_MS = 1200; // the lists are sent at most this often, so a gift storm stays light

const watchdogMs = text => wordCount(text) * 700 + 9000;

class StageHub {
  // allowedHosts: only pages opened from these addresses may connect.
  constructor(server, { allowedHosts }) {
    this.wss = new WebSocketServer({ noServer: true });
    this.clients = new Set();
    this.pending = new Map(); // line id -> { resolve, timer }
    this.lastOverlay = null;
    this.lastWall = null;   // the name on the wall card, replayed to a page that reconnects
    this.lastHost = null;   // Today's host (hostA or hostB), replayed to a page that reconnects
    this.lastBoard = null;  // top gifters / top tappers, replayed to a page that reconnects
    this._boardTimer = null;
    this._boardOff = board.onChange(() => this._scheduleBoard());

    server.on('upgrade', (req, socket, head) => {
      const reject = () => { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); };
      let url;
      try { url = new URL(req.url || '', 'http://localhost'); } catch (e) { return reject(); }
      if (url.pathname !== '/ws' || url.searchParams.get('role') !== 'stage') return reject();

      // Stops other websites from connecting to your show.
      const origin = req.headers.origin;
      if (origin) {
        let host;
        try { host = new URL(origin).host; } catch (e) { return reject(); }
        if (!allowedHosts.includes(host)) return reject();
      }
      this.wss.handleUpgrade(req, socket, head, ws => this._attach(ws));
    });
  }

  get stageCount() { return this.clients.size; }

  _attach(ws) {
    this.clients.add(ws);
    ws.on('error', () => {});
    ws.on('close', () => {
      this.clients.delete(ws);
      if (this.clients.size === 0) this._resolveAll(); // nobody is listening any more
    });
    ws.on('message', data => {
      try {
        const m = JSON.parse(data.toString());
        if (m && m.type === 'finished' && typeof m.id === 'string') this._finish(m.id);
      } catch (e) { /* ignore bad messages */ }
    });
    if (this.lastHost) ws.send(JSON.stringify(this.lastHost));
    if (this.lastOverlay) ws.send(JSON.stringify(this.lastOverlay));
    if (this.lastWall) ws.send(JSON.stringify({ ...this.lastWall, silent: true }));
    ws.send(JSON.stringify(this._boardMsg()));
  }

  _boardMsg() {
    return { type: 'board', ...board.snapshot(10) };
  }

  // Sends the two lists (soon, not on every single gift or tap).
  _scheduleBoard() {
    if (this._boardTimer) return;
    this._boardTimer = setTimeout(() => {
      this._boardTimer = null;
      this.lastBoard = this._boardMsg();
      this.send(this.lastBoard);
    }, BOARD_EVERY_MS);
    if (this._boardTimer.unref) this._boardTimer.unref();
  }

  send(msg) {
    const payload = JSON.stringify(msg);
    for (const ws of this.clients) if (ws.readyState === WebSocket.OPEN) ws.send(payload);
  }

  setOverlay(phase, topic) {
    const msg = { type: 'overlay', phase, topic: topic || null };
    const prev = this.lastOverlay;
    this.lastOverlay = msg;
    if (!prev || prev.phase !== phase || prev.topic !== msg.topic) this.send(msg);
  }

  // Today's host: the stage page shows that character (the voice and personality follow in show.js).
  setHost(host) {
    this.lastHost = { type: 'host', host };
    this.send(this.lastHost);
  }

  // The name on the wall card. premium = gold card (special gift).
  setWall(name, { premium = false } = {}) {
    this.lastWall = { type: 'wall', name: name || null, premium: !!(name && premium) };
    this.send(this.lastWall);
  }

  // Sends one line to the page. Resolves when the page says it finished speaking.
  sendLine(line, audio) {
    return new Promise(resolve => {
      const timer = setTimeout(() => this._finish(line.id), watchdogMs(line.text));
      this.pending.set(line.id, { resolve, timer });
      this.send({
        type: 'line',
                line: { id: line.id, speaker: line.speaker, name: line.name, text: line.text, emotion: line.emotion, gesture: line.gesture || null },
        audio: audio || undefined
      });
    });
  }

  _finish(id) {
    const p = this.pending.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    this.pending.delete(id);
    p.resolve();
  }

  _resolveAll() {
    for (const id of [...this.pending.keys()]) this._finish(id);
  }

  // Pause pressed: tell the page to go quiet at once, and free the waiting loop.
  interrupt() {
    this.send({ type: 'interrupt' });
    this._resolveAll();
  }

  close() {
    clearTimeout(this._boardTimer);
    this._boardOff();
    this._resolveAll();
    for (const ws of this.clients) ws.terminate();
    this.wss.close();
  }
}

class StageSink {
  // tts may be null (no Deepgram key): the page then uses the free browser voice.
  constructor({ hub, tts, onLine, wait = sleep, lineGapMs = 450, msPerWord = 350 }) {
    this.hub = hub;
    this.tts = tts;
    this.onLine = onLine || (() => {});
    this.wait = wait;
    this.lineGapMs = lineGapMs;
    this.msPerWord = msPerWord;
  }

  interrupt() { this.hub.interrupt(); }

  // Returns how many lines were really spoken.
  async play(lines, { shouldStop } = {}) {
    // Start making every voice right away (in parallel); play them strictly in order.
    const audio = lines.map(l =>
      this.tts ? this.tts.synth(l.text, l.voiceId).catch(() => null) : Promise.resolve(null));

    let spoken = 0;
    for (let i = 0; i < lines.length; i++) {
      if (shouldStop && shouldStop()) break;
      const line = lines[i];
      const voice = await audio[i];
      if (shouldStop && shouldStop()) break;

      this.onLine(line);
      if (this.hub.stageCount > 0) {
        await this.hub.sendLine(line, voice);
      } else {
        // No stage page open: pretend to speak so the show keeps its pace.
        await this.wait(wordCount(line.text) * this.msPerWord + 400);
      }
      spoken++;

      if (shouldStop && shouldStop()) break;
      await this.wait(this.lineGapMs); // the pause between speakers
    }
    return spoken;
  }
}

module.exports = { StageHub, StageSink };