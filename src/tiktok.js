// TikTok source: connects to a LIVE and turns the library's raw events into
// small, clean events that the rest of the app understands.
//
//   { type: 'chat',   user, nickname, comment }
//   { type: 'join',   user, nickname }
//   { type: 'gift',   user, nickname, giftName, count, diamonds }
//   { type: 'like',   user, nickname, likeCount, total }
//   { type: 'follow', user, nickname }
//   { type: 'share',  user, nickname }
//   { type: 'viewers', viewers }
//   { type: 'status', message }

const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require('tiktok-live-connector');

const BASE_DELAY_MS = 5000;
const MAX_DELAY_MS = 60000;
const STREAK_FLUSH_MS = 4000; // a gift streak with no news for this long is reported as it is

// TikTok connections can die WITHOUT any "disconnected" event: the page stays connected but
// nothing arrives any more (no chat, no joins), so the hosts only talk to each other.
// If a connected live sends nothing at all for this long, we reconnect by ourselves.
const SILENCE_MS = Number(process.env.TIKTOK_SILENCE_MS) || 120_000;

// Works with the v2 shape (d.user.uniqueId) and the old flat shape (d.uniqueId)
const who = d => ({
  user: d?.user?.uniqueId ?? d?.uniqueId ?? d?.user?.displayId ?? 'unknown',
  nickname: d?.user?.nickname ?? d?.nickname ?? ''
});

// Finds the chat text no matter which field name this version uses
function chatText(d) {
  const direct = d?.comment ?? d?.content ?? d?.text ?? d?.message ?? d?.msg;
  if (typeof direct === 'string' && direct) return direct;
  const rtf = d?.rtfContent?.defaultFormat?.defaultPattern
    ?? d?.contentV2 ?? d?.eventDetails?.displayText?.defaultPattern;
  if (typeof rtf === 'string' && rtf) return rtf;
  return '';
}

class TikTokSource {
  constructor(username, { signApiKey, onEvent }) {
    this.username = username.replace('@', '').trim();
    this.signApiKey = signApiKey || undefined;
    this.onEvent = onEvent;
    this.connection = null;
    this.stopped = false;
    this.attempt = 0;
    this.timer = null;
    this.watchdog = null;
    this.connected = false;
    this.lastEventAt = Date.now();
    this.streaks = new Map(); // running gift streaks
  }

  // Checks now and then that events are still arriving. Silence = a dead connection.
  _startWatchdog() {
    clearInterval(this.watchdog);
    this.lastEventAt = Date.now();
    this.watchdog = setInterval(() => {
      if (this.stopped || !this.connected || this.timer) return;
      const quiet = Date.now() - this.lastEventAt;
      if (quiet < SILENCE_MS) return;
      this.connected = false;
      this._emit({ type: 'status', message: `No events from TikTok for ${Math.round(quiet / 1000)}s: reconnecting` });
      this._close();
      this.attempt = 0;
      this._retryLater();
    }, Math.max(100, Math.min(15_000, SILENCE_MS / 4)));
    if (this.watchdog.unref) this.watchdog.unref();
  }

  start() {
    this.stopped = false;
    this._connect();
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    clearInterval(this.watchdog);
    this.connected = false;
    this._close();
  }

  _emit(e) {
    try { this.onEvent({ ...e, time: Date.now() }); }
    catch (err) { console.error('[tiktok] event handler crashed:', err); }
  }

  async _connect() {
    if (this.stopped) return;

    // Same options as your working test app, plus the optional sign key.
    const options = this.signApiKey ? { signApiKey: this.signApiKey } : {};
    const conn = new TikTokLiveConnection(this.username, options);
    this.connection = conn;

    // Ignore anything from a connection we already replaced.
    const live = fn => d => {
      if (this.connection !== conn) return;
      this.lastEventAt = Date.now(); // any event proves the connection is alive
      fn(d);
    };

    conn.on(WebcastEvent.CHAT, live(d => {
      const comment = chatText(d);
      if (comment) this._emit({ type: 'chat', ...who(d), comment });
    }));

    conn.on(WebcastEvent.MEMBER, live(d => {
      this._emit({ type: 'join', ...who(d) });
    }));

    // A streak (tap tap tap on a rose) sends one event per tap, and every event carries the
    // TOTAL so far (1, 2, 3...). Adding those up is what made a single rose become "x2".
    // So per streak we only remember the biggest total, and report each gift once:
    //   - when TikTok says the streak ended, or
    //   - when nothing new arrived for STREAK_FLUSH_MS (in case the "ended" event never comes).
    // Only what was NOT reported yet is sent, so nothing is counted twice.
    const isEnded = v => v === true || v === 1 || v === '1';
    const seenMsg = new Map(); // same TikTok message arriving twice
    conn.on(WebcastEvent.GIFT, live(d => {
      const gd = d.giftDetails || d.gift || {};
      const giftType = gd.giftType ?? d.giftType;
      const total = Number(d.repeatCount) || 1;
      const each = Number(gd.diamondCount ?? d.diamondCount ?? 0);
      const w = who(d);
      const giftName = gd.giftName ?? gd.name ?? d.giftName ?? `gift #${d.giftId}`;
      const send = n => {
        if (n > 0) this._emit({ type: 'gift', ...w, giftName, count: n, each, diamonds: each * n });
      };

      const msgId = d.msgId != null ? String(d.msgId) : '';
      if (msgId) {
        const now = Date.now();
        if (seenMsg.has(msgId)) return;
        seenMsg.set(msgId, now);
        if (seenMsg.size > 500) for (const [k, t] of seenMsg) if (now - t > 60_000) seenMsg.delete(k);
      }

      // Gifts that cannot streak: one event = one report.
      if (giftType != null && giftType !== 1) { send(total); return; }

      const key = `${w.user}|${d.giftId ?? gd.giftId ?? giftName}|${d.groupId ?? ''}`;
      const st = this.streaks.get(key) || { total: 0, sent: 0, timer: null };
      this.streaks.set(key, st);
      clearTimeout(st.timer);
      st.total = Math.max(st.total, total);

      if (isEnded(d.repeatEnd)) {
        send(st.total - st.sent);
        this.streaks.delete(key);
        return;
      }
      st.timer = setTimeout(() => {
        send(st.total - st.sent);
        st.sent = st.total;
        // keep it a little longer: a late "ended" event or more taps continue from this number
        st.timer = setTimeout(() => this.streaks.delete(key), 20_000);
        if (st.timer.unref) st.timer.unref();
      }, STREAK_FLUSH_MS);
      if (st.timer.unref) st.timer.unref();
    }));

    conn.on(WebcastEvent.LIKE, live(d => {
      this._emit({
        type: 'like',
        ...who(d),
        likeCount: Number(d.likeCount) || 0,
        total: Number(d.totalLikeCount ?? d.total ?? 0)
      });
    }));

    // Follows and shares (the library can fire more than one event per action)
    const recent = {};
    const social = (kind, d) => {
      const w = who(d);
      const key = kind + ':' + w.user;
      const now = Date.now();
      if (recent[key] && now - recent[key] < 5000) return;
      recent[key] = now;
      this._emit({ type: kind, ...w });
    };
    if (WebcastEvent.FOLLOW) conn.on(WebcastEvent.FOLLOW, live(d => social('follow', d)));
    if (WebcastEvent.SHARE) conn.on(WebcastEvent.SHARE, live(d => social('share', d)));

    conn.on(WebcastEvent.ROOM_USER, live(d => {
      this._emit({ type: 'viewers', viewers: Number(d.viewerCount ?? d.totalUser ?? 0) });
    }));

    conn.on(WebcastEvent.STREAM_END, live(() => {
      this.connected = false;
      this._emit({ type: 'status', message: 'Stream ended' });
      this._retryLater();
    }));
    if (ControlEvent?.DISCONNECTED) {
      conn.on(ControlEvent.DISCONNECTED, live(() => {
        this.connected = false;
        this._emit({ type: 'status', message: 'Disconnected from TikTok' });
        this._retryLater();
      }));
    }
    if (ControlEvent?.ERROR) {
      conn.on(ControlEvent.ERROR, err => console.error('[tiktok] error:', err?.info || err?.message || 'unknown'));
    }

    try {
      const state = await conn.connect();
      this.attempt = 0;
      this.connected = true;
      this._startWatchdog();
      this._emit({ type: 'status', message: `Connected to @${this.username} (room ${state.roomId})` });
    } catch (err) {
      // Also happens when the streamer is not live yet.
      const msg = String(err?.message || err);
      this._emit({ type: 'status', message: 'Could not connect: ' + msg });
      this._retryLater();
    }
  }

  _retryLater() {
    if (this.stopped || this.timer) return;
    const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** this.attempt);
    this.attempt++;
    this._emit({ type: 'status', message: `Retrying in ${Math.round(delay / 1000)}s...` });
    this.timer = setTimeout(() => {
      this.timer = null;
      this._close();
      this._connect();
    }, delay);
  }

  _close() {
    const conn = this.connection;
    this.connection = null; // old handlers now ignore further events
    for (const st of this.streaks.values()) clearTimeout(st.timer);
    this.streaks.clear();
    if (!conn) return;
    try { conn.disconnect(); } catch (e) { /* already closed */ }
  }
}

module.exports = { TikTokSource };