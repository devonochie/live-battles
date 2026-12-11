// Studio sounds made in the browser (no sound files needed): intro sting, whoosh, gift ding.
export function createSfx(ctx, muted) {
  const ok = () => !muted && ctx.state === "running";
  const out = ctx.createGain();
  out.gain.value = 0.25;
  out.connect(ctx.destination);

  function note(freq, start, dur, type = "triangle", vol = 0.5) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    o.connect(g).connect(out);
    o.start(start); o.stop(start + dur + 0.05);
  }

  return {
    // short "ta-da!" for the show opening
    sting() {
      if (!ok()) return;
      const t = ctx.currentTime;
      [392, 523, 659].forEach((f, i) => note(f, t + i * 0.12, 0.3, "square", 0.25));
      [523, 659, 784, 1047].forEach((f) => note(f, t + 0.42, 1.4, "sawtooth", 0.18));
    },
    whoosh() {
      if (!ok()) return;
      const t = ctx.currentTime, len = 0.9;
      const buf = ctx.createBuffer(1, ctx.sampleRate * len, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), g = ctx.createGain();
      src.buffer = buf; bp.type = "bandpass"; bp.Q.value = 1.2;
      bp.frequency.setValueAtTime(300, t); bp.frequency.exponentialRampToValueAtTime(3000, t + len);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.6, t + len * 0.6); g.gain.linearRampToValueAtTime(0, t + len);
      src.connect(bp).connect(g).connect(out);
      src.start(t);
    },
    // a boxing-glove knock: low thump + a short slap of noise
    punch() {
      if (!ok()) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "sine";
      o.frequency.setValueAtTime(190, t);
      o.frequency.exponentialRampToValueAtTime(42, t + 0.2);
      g.gain.setValueAtTime(1, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      o.connect(g).connect(out);
      o.start(t); o.stop(t + 0.3);
      const len = 0.09;
      const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
      const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), ng = ctx.createGain();
      src.buffer = buf; lp.type = "lowpass"; lp.frequency.value = 2200; ng.gain.value = 0.7;
      src.connect(lp).connect(ng).connect(out);
      src.start(t);
    },
    ding() {
      if (!ok()) return;
      const t = ctx.currentTime;
      note(1319, t, 0.6, "sine", 0.4);
      note(1976, t + 0.1, 0.8, "sine", 0.3);
    },
  };
}