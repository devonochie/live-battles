import { PLAYBACK_RATE } from "./config.js";

export class AudioPlayer {
  constructor() {
    this.ctx = new AudioContext();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.connect(this.ctx.destination);
    this.buf = new Uint8Array(this.analyser.fftSize);
    this.playing = false;
    this.fake = false; // true while the browser voice speaks (no real audio level)
    this.src = null;
  }

  // Cuts the current line short (used when you press Pause).
  stop() {
    try { if (this.src) this.src.stop(); } catch (e) { /* already finished */ }
  }

  unlock() {
    return this.ctx.resume();
  }

  async decode(base64) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return await this.ctx.decodeAudioData(bytes.buffer);
  }

  playBuffer(buffer) {
    return new Promise((resolve) => {
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = PLAYBACK_RATE;
      src.connect(this.analyser);
      this.src = src;
      src.onended = () => {
        this.playing = false;
        resolve();
      };
      this.playing = true;
      src.start();
    });
  }

  // 0 (silent) to 1 (loud), for mouth movement.
  getLevel() {
    if (this.fake) return 0.3 + 0.3 * Math.abs(Math.sin(performance.now() / 110));
    if (!this.playing) return 0;
    this.analyser.getByteTimeDomainData(this.buf);
    let sum = 0;
    for (let i = 0; i < this.buf.length; i++) {
      const v = (this.buf[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / this.buf.length);
    return Math.min(1, Math.max(0, (rms - 0.02) * 8));
  }
}