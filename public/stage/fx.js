// Studio life: moving spotlight beams, the LED wall, glow and haze.
import { BIG_AT } from "./config.js";
import { createWallCard } from "./wallcard.js";

// colours of the cartoon comedy-club set (BLUE = teal, PURPLE = orange, the names are old)
const PINK = 0xff3d9a, YELLOW = 0xffd21f, BLUE = 0x1fd3e0, PURPLE = 0xff8a2b;
const SCREEN = { x: 112, y: 404, w: 928, h: 414 };          // the LED wall in the studio art
const LAMPS = [[91, 103, PINK], [398, 108, YELLOW], [754, 108, BLUE], [1046, 103, PINK]];
const SEAT_X = { hostA: 576, hostB: 576 }; // one host, in the middle

function canvasTex(w, h, draw) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  return PIXI.Texture.from(c);
}
const glowTex = canvasTex(256, 256, (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, w, w);
});
const vignetteTex = canvasTex(256, 456, (g, w, h) => {
  const r = g.createRadialGradient(w / 2, h / 2, h * 0.28, w / 2, h / 2, h * 0.62);
  r.addColorStop(0, "rgba(40,5,30,0)"); r.addColorStop(1, "rgba(40,5,30,0.6)");
  g.fillStyle = r; g.fillRect(0, 0, w, h);
});
const beamTex = canvasTex(256, 512, (g, w, h) => {
  const l = g.createLinearGradient(0, 0, 0, h);
  l.addColorStop(0, "rgba(255,255,255,.9)"); l.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = l;
  g.beginPath(); g.moveTo(w / 2 - 14, 0); g.lineTo(w / 2 + 14, 0); g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fill();
});

// soft vertical light band (used for the title sparkle sweep and the topic swipe)
const bandTex = canvasTex(128, 16, (g, w, h) => {
  const l = g.createLinearGradient(0, 0, w, 0);
  l.addColorStop(0, "rgba(255,255,255,0)"); l.addColorStop(0.5, "rgba(255,255,255,1)"); l.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = l; g.fillRect(0, 0, w, h);
});
// 4-point sparkle star
const starTex = canvasTex(128, 128, (g, w) => {
  const c = w / 2;
  g.fillStyle = "#fff";
  g.beginPath();
  g.moveTo(c, 0); g.quadraticCurveTo(c, c, w, c); g.quadraticCurveTo(c, c, c, w); g.quadraticCurveTo(c, c, 0, c); g.quadraticCurveTo(c, c, c, 0);
  g.fill();
});

export function createFx(app, world) {
  // ---- LED wall ----
  const led = new PIXI.Container();
  const ledMask = new PIXI.Graphics().rect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h).fill(0xffffff);
  led.mask = ledMask;
  led.addChild(new PIXI.Graphics().rect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h).fill(0x0c0a2e));
  const blobs = [PINK, PURPLE, BLUE].map((tint, i) => {
    const s = new PIXI.Sprite(glowTex);
    s.anchor.set(0.5); s.tint = tint; s.alpha = 0.55; s.scale.set(3.2); s.blendMode = "add";
    s.phase = i * 2.1;
    led.addChild(s);
    return s;
  });
  // ---- soft party-light bokeh drifting on the wall (no grid, no graphs) ----
  const wallDots = Array.from({ length: 18 }, (_, i) => {
    const s = new PIXI.Sprite(glowTex);
    s.anchor.set(0.5); s.blendMode = "add";
    s.tint = [PINK, YELLOW, BLUE, PURPLE, 0xffffff][i % 5];
    s.baseA = 0.16 + Math.random() * 0.22;
    s.scale.set(0.22 + Math.random() * 0.45);
    s.x0 = SCREEN.x + Math.random() * SCREEN.w; s.y0 = SCREEN.y + Math.random() * SCREEN.h;
    s.sx = 18 + Math.random() * 30; s.sy = 10 + Math.random() * 20; s.sp = 0.2 + Math.random() * 0.4; s.phase = Math.random() * 6;
    led.addChild(s);
    return s;
  });


  // The show name slides in one word at a time: KEMI -> & MARCUS -> SHOW, then loops.
  // Short texts such as "STARTING SOON" just stay in the middle.
  const titleStyle = { fontFamily: "Arial Black, Arial Rounded MT Bold, sans-serif", fontSize: 120, fontWeight: "900", fill: 0xffffff, letterSpacing: 4,
                       dropShadow: { color: PINK, blur: 18, distance: 0, alpha: 1 } };
  const title = new PIXI.Text({ text: "STARTING SOON", style: titleStyle });
  title.anchor.set(0.5);
  const titleBox = new PIXI.Container(); // scaled for the pop-in, centred on the wall
  // the show name sits high on the wall (small) while the supporter card is under it;
  // for "Starting soon" it is bigger, still in the top band (see setTitle)
  const TITLE_SMALL = { k: 0.36, y: SCREEN.y + 30, a: 0 }, TITLE_BIG = { k: 0.6, y: SCREEN.y + 52, a: 1 }; // "STARTING SOON": in the top band, the host fills the middle of the wall
  const titleLayout = { ...TITLE_BIG }; // in the live show the name card owns the top of the wall, so the title is hidden (a = 0)
  titleBox.position.set(SCREEN.x + SCREEN.w / 2, titleLayout.y);
  titleBox.addChild(title);
  led.addChild(titleBox);
  // sparkle sweep: a light band that runs across the letters every few seconds (clipped to the letters)
  const shine = new PIXI.Container();
  // an alpha mask needs a Sprite, so the letters are drawn to a small texture whenever the title changes
  const maskText = new PIXI.Text({ text: "STARTING SOON", style: { ...titleStyle, dropShadow: undefined }, resolution: 2 });
  maskText.anchor.set(0.5);
  const shineMask = new PIXI.Sprite(PIXI.Texture.EMPTY);
  shineMask.anchor.set(0.5);
  let maskFor = null;
  const band = new PIXI.Sprite(bandTex);
  band.anchor.set(0.5); band.width = 210; band.height = 360; band.skew.x = -0.45; band.tint = 0x59e6ff; band.alpha = 0.95;
  shine.addChild(band);
  shine.mask = shineMask;
  titleBox.addChild(shineMask, shine);
  const star = new PIXI.Sprite(starTex);
  star.anchor.set(0.5); star.blendMode = "add"; star.alpha = 0; star.tint = 0xffffff;
  titleBox.addChild(star);
  const sweep = gsap.timeline({ repeat: -1, repeatDelay: 4.5, delay: 3 });
  sweep.fromTo(band, { x: -SCREEN.w * 0.55 }, { x: SCREEN.w * 0.55, duration: 1.1, ease: "power1.inOut" })
       .add(() => {
         star.x = (Math.random() - 0.3) * 420; star.y = (Math.random() - 0.6) * 90;
         gsap.fromTo(star, { alpha: 1 }, { alpha: 0, duration: 0.7, ease: "power2.out" });
         gsap.fromTo(star.scale, { x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9, duration: 0.7, ease: "power2.out" });
         gsap.fromTo(star, { rotation: 0 }, { rotation: 1.2, duration: 0.7 });
       }, 0.75);

  const HOLD = 1.4; // seconds each slide stays on screen
  const SLIDE_FILLS = [0xffffff, YELLOW, 0xffffff];
  let titleRun = 0;
  function runTitle(text) {
    const id = ++titleRun;
    gsap.killTweensOf(title);
    title.text = text; title.x = 0; title.style.fill = 0xffffff;
    if (title.width <= SCREEN.w - 90) return; // fits: no sliding
    const words = text.trim().split(/\s+/), frames = [];
    let pre = "";
    for (const w of words) { if (/^[&+]$/.test(w)) { pre = w + " "; continue; } frames.push((pre + w).toUpperCase()); pre = ""; }
    if (pre) frames.push(pre.trim());
    let i = 0;
    const next = () => {
      if (id !== titleRun) return;
      title.text = frames[i % frames.length];
      title.style.fill = SLIDE_FILLS[i % SLIDE_FILLS.length];
      i++;
      gsap.fromTo(title, { x: SCREEN.w * 0.9 }, { x: 0, duration: 0.6, ease: "back.out(1.3)" });
      gsap.to(title, { x: -SCREEN.w * 0.9, duration: 0.45, ease: "power2.in", delay: 0.6 + HOLD, onComplete: next });
    };
    next();
  }
  runTitle("STARTING SOON");
  // messages (topic, milestone, big gift, boost) show in the top band of the wall, above the host's head
  const flashText = new PIXI.Text({
    text: "",
    style: { fontFamily: "Arial Black, sans-serif", fontSize: 44, fontWeight: "900", fill: YELLOW, align: "center" },
  });
  flashText.anchor.set(0.5);
  flashText.position.set(SCREEN.x + SCREEN.w / 2, SCREEN.y + 42);
  flashText.alpha = 0;
  led.addChild(flashText);
  const wall = createWallCard({ app, led, screen: SCREEN }); // supporter name card
  wall.setEnabled(false); // until the show starts the wall says STARTING SOON (entrance.js turns the card on)
  // topic change: a bright wipe and a quick white flash over the whole wall
  const wipe = new PIXI.Sprite(bandTex);
  wipe.anchor.set(0.5, 0); wipe.width = 380; wipe.height = SCREEN.h * 1.4; wipe.y = SCREEN.y - 40;
  wipe.skew.x = -0.45; wipe.blendMode = "add"; wipe.tint = PINK; wipe.visible = false;
  const whiteFlash = new PIXI.Graphics().rect(SCREEN.x, SCREEN.y, SCREEN.w, SCREEN.h).fill(0xffffff);
  whiteFlash.alpha = 0; whiteFlash.blendMode = "add";
  led.addChild(wipe, whiteFlash);

  // ---- beams from the ceiling lamps (behind the hosts) ----
  const beams = LAMPS.map(([x, y, tint], i) => {
    const b = new PIXI.Sprite(beamTex);
    b.anchor.set(0.5, 0); b.position.set(x, y); b.tint = tint; b.alpha = 0.16;
    b.scale.set(1.4, 2.2); b.blendMode = "add"; b.phase = i * 1.3; b.power = 1;
    return b;
  });

  // ---- soft light pool behind whoever is talking ----
  const pool = new PIXI.Sprite(glowTex);
  pool.anchor.set(0.5); pool.scale.set(2.6, 3); pool.blendMode = "add"; pool.alpha = 0; pool.y = 820;

  // ---- dust specks: tiny bright sparkles that float inside the light beams ----
  const BEAM_LEN = 512 * 2.2;
  const dust = new PIXI.Container();
  const motes = Array.from({ length: 44 }, (_, i) => {
    const m = new PIXI.Sprite(glowTex);
    m.anchor.set(0.5); m.blendMode = "add"; m.tint = i % 3 ? 0xffffff : LAMPS[i % LAMPS.length][2];
    m.beam = i % LAMPS.length;
    m.d = 60 + Math.random() * (BEAM_LEN - 120);   // distance down the beam
    m.u = (Math.random() * 2 - 1) * 0.85;          // across the beam, -1..1
    m.speed = 10 + Math.random() * 22;
    m.drift = (Math.random() - 0.5) * 0.04;
    m.base = 0.5 + Math.random() * 0.5; m.phase = Math.random() * 6;
    m.scale.set(0.022 + Math.random() * 0.04);
    dust.addChild(m);
    return m;
  });

  // ---- lens flare: bright core, a streak and a few ghosts ----
  function flare(x, y, tint = 0xffffff, power = 1) {
    const f = new PIXI.Container();
    f.position.set(x, y); f.alpha = 0;
    const part = (sx, sy, color, a, ox = 0, oy = 0) => {
      const sp = new PIXI.Sprite(glowTex);
      sp.anchor.set(0.5); sp.blendMode = "add"; sp.tint = color; sp.alpha = a; sp.scale.set(sx, sy); sp.position.set(ox, oy);
      f.addChild(sp);
    };
    part(2.2, 2.2, 0xffffff, 1);
    part(9, 0.14, tint, 1);
    part(1.2, 1.2, tint, 0.8);
    const dx = 576 - x, dy = 700 - y;
    [[0.3, 0.35, PINK], [0.55, 0.22, BLUE], [0.8, 0.5, YELLOW]].forEach(([k, sc, c]) => part(sc, sc, c, 0.55, dx * k, dy * k));
    world.addChild(f);
    gsap.timeline({ onComplete: () => f.destroy({ children: true }) })
      .to(f, { alpha: power, duration: 0.1 })
      .to(f, { alpha: 0, duration: 0.8, ease: "power2.out" })
      .fromTo(f.scale, { x: 0.6, y: 0.6 }, { x: 1.25, y: 1.25, duration: 0.9, ease: "power1.out" }, 0);
  }

  // ---- haze drifting over the set ----
  const haze = [0, 1, 2, 3].map((i) => {
    const h = new PIXI.Sprite(glowTex);
    h.anchor.set(0.5); h.tint = i % 2 ? PURPLE : BLUE; h.alpha = 0.07; h.scale.set(6); h.blendMode = "add";
    h.phase = i * 1.7;
    return h;
  });

  // ---- floating bokeh: soft glowing dots drifting up behind the hosts ----
  const PCOLORS = [PINK, BLUE, PURPLE, YELLOW, 0xffffff];
  const dots = new PIXI.Container();
  const specks = Array.from({ length: 30 }, (_, i) => {
    const sp = new PIXI.Sprite(glowTex);
    sp.anchor.set(0.5); sp.blendMode = "add";
    sp.tint = PCOLORS[i % PCOLORS.length];
    sp.baseAlpha = 0.12 + Math.random() * 0.25;
    sp.scale.set(0.12 + Math.random() * 0.3);
    sp.x = Math.random() * 1152; sp.y = 300 + Math.random() * 1300;
    sp.speed = 14 + Math.random() * 26; sp.phase = Math.random() * 6; sp.sway = 10 + Math.random() * 30;
    sp.x0 = sp.x;
    dots.addChild(sp);
    return sp;
  });

  // ---- glow on the floor under the desk, takes the colour of whoever talks ----
  const under = new PIXI.Sprite(glowTex);
  under.anchor.set(0.5); under.position.set(576, 1290); under.scale.set(8.5, 1.6);
  under.blendMode = "add"; under.tint = PURPLE; under.alpha = 0.3;
  const underTarget = { a: 0.3 };

  // ---- screen-wide vignette and colour tint (stays fixed on the screen, not in the studio) ----
  const vignette = new PIXI.Sprite(vignetteTex);
  const tint = new PIXI.Graphics().rect(0, 0, 10, 10).fill(0xff5a8a);
  tint.alpha = 0.05;
  app.stage.addChild(tint, vignette);

  // layer order: studio, LED, beams, pool, dust, bokeh, underglow, [hosts], desk, haze
  world.addChildAt(ledMask, 1);
  world.addChildAt(led, 2);
  beams.forEach((b, i) => world.addChildAt(b, 3 + i));
  world.addChildAt(pool, 3 + beams.length);
  world.addChildAt(dust, 4 + beams.length);
  world.addChildAt(dots, 5 + beams.length);
  world.addChildAt(under, 6 + beams.length);
  haze.forEach((h) => world.addChild(h));

  let t = 0, flashUntil = 0, boost = 0, talk = 0, talkIn = 0;
  const titleFx = { s: 1 };
  app.ticker.add((tk) => {
    t += tk.deltaMS / 1000;
    blobs.forEach((s) => {
      s.x = SCREEN.x + SCREEN.w * (0.5 + 0.4 * Math.sin(t * 0.35 + s.phase));
      s.y = SCREEN.y + SCREEN.h * (0.5 + 0.35 * Math.cos(t * 0.27 + s.phase));
    });
    // LED wall: the glow swells a little with the voice, bokeh drifts and twinkles
    talk += (talkIn - talk) * 0.25;
    blobs.forEach((s) => s.scale.set(3.2 + talk * 0.9));
    wallDots.forEach((d) => {
      d.x = d.x0 + Math.sin(t * d.sp + d.phase) * d.sx;
      d.y = d.y0 + Math.cos(t * d.sp * 0.8 + d.phase) * d.sy;
      d.alpha = d.baseA * (0.6 + 0.4 * Math.sin(t * 1.4 + d.phase)) * (1 + talk * 0.8);
    });
    // keep the sparkle-sweep letters identical to the title
    if (maskFor !== title.text) {
      maskFor = title.text; maskText.text = title.text;
      const old = shineMask.texture;
      shineMask.texture = app.renderer.generateTexture({ target: maskText, resolution: 2 });
      shineMask.scale.set(0.5);
      if (old !== PIXI.Texture.EMPTY) old.destroy(true);
    }
    shineMask.position.set(title.x, title.y);
    titleBox.scale.set(titleLayout.k * titleFx.s * (1 + Math.sin(t * 1.6) * 0.02));
    titleBox.y = titleLayout.y;
    title.y = Math.sin(t * 2.4) * 5; // gentle float
    const flashing = performance.now() < flashUntil;
    wall.setHidden(flashing);
    titleBox.alpha += ((flashing ? 0 : titleLayout.a) - titleBox.alpha) * 0.12;
    flashText.alpha += ((flashing ? 1 : 0) - flashText.alpha) * 0.12;
    boost *= 0.96;
    beams.forEach((b) => {
      b.rotation = Math.sin(t * 0.5 + b.phase) * 0.35;
      b.alpha = (0.14 + Math.sin(t * 0.9 + b.phase) * 0.04 + boost * 0.3) * b.power;
    });
    motes.forEach((m) => {
      const b = beams[m.beam], r = b.rotation;
      m.d += m.speed * tk.deltaMS / 1000;
      m.u += m.drift * tk.deltaMS / 1000;
      if (m.d > BEAM_LEN - 40 || Math.abs(m.u) > 0.95) { m.d = 40 + Math.random() * 120; m.u = (Math.random() * 2 - 1) * 0.85; }
      const hw = 19.6 + (179 - 19.6) * (m.d / BEAM_LEN);
      m.position.set(b.x - Math.sin(r) * m.d + Math.cos(r) * m.u * hw, b.y + Math.cos(r) * m.d + Math.sin(r) * m.u * hw);
      const fade = Math.min(1, m.d / 150, (BEAM_LEN - m.d) / 300);
      m.alpha = m.base * Math.max(0, fade) * b.power * (0.45 + 0.55 * Math.sin(t * 2.4 + m.phase) ** 2) * (1 + boost * 0.6);
    });
    specks.forEach((sp) => {
      sp.y -= sp.speed * tk.deltaMS / 1000;
      sp.x = sp.x0 + Math.sin(t * 0.4 + sp.phase) * sp.sway;
      if (sp.y < 250) { sp.y = 1500; sp.x0 = Math.random() * 1152; }
      // fade in near the bottom, fade out near the top
      const fade = Math.min(1, (1500 - sp.y) / 150, (sp.y - 250) / 250);
      sp.alpha = sp.baseAlpha * Math.max(0, fade) * (0.75 + 0.25 * Math.sin(t * 1.5 + sp.phase));
    });
    under.alpha += ((underTarget.a + Math.sin(t * 1.8) * 0.05) - under.alpha) * 0.1;
    vignette.width = tint.width = app.screen.width;
    vignette.height = tint.height = app.screen.height;
    haze.forEach((h) => {
      h.x = 576 + Math.sin(t * 0.05 + h.phase) * 420;
      h.y = 1100 + Math.cos(t * 0.04 + h.phase) * 500;
    });
  });

  const api = {
    // low quality: drop the haze and the LED colour blobs
    setLow(on) {
      haze.forEach((h) => (h.visible = !on));
      specks.forEach((sp, i) => (sp.visible = !on || i % 3 === 0));
      motes.forEach((m, i) => (m.visible = !on || i % 3 === 0));
      wallDots.forEach((d, i) => (d.visible = !on || i % 3 === 0));
      vignette.visible = tint.visible = !on;
      blobs.forEach((b, i) => (b.visible = !on || i === 0));
    },
    // LED wall main text (show name, "Starting soon"...)
    // big: the text sits big in the middle of the wall ("STARTING SOON", the show name at the opening).
    // not big: the title fades out and the supporter name card is shown instead.
    setTitle(text, { big = true } = {}) {
      runTitle(text);
      wall.setEnabled(!big);
      gsap.to(titleLayout, { ...(big ? TITLE_BIG : TITLE_SMALL), duration: 0.8, ease: "power2.inOut" });
    },
    wall,
    titlePop() { gsap.fromTo(titleFx, { s: 0.2 }, { s: 1, duration: 0.9, ease: "elastic.out(1, 0.45)" }); },
    // ceiling lamps on/off, one after another
    lights(on, stagger = 0.35) {
      beams.forEach((b, i) => gsap.to(b, { power: on ? 1 : 0, duration: 0.25, delay: on ? i * stagger : 0 }));
      // a flare pops as each lamp comes on (not for the silent "sit down now" case)
      if (on && stagger > 0) LAMPS.forEach(([x, y, c], i) => gsap.delayedCall(i * stagger + 0.05, () => flare(x, y + 20, c)));
    },
    flare,
    // loudness of the voice, 0..1, drives the equalizer bars
    setTalk(level) { talkIn = level || 0; },
    // light up whoever is talking (null = nobody)
    speaker(id) {
      gsap.killTweensOf(pool);
      if (!id) { underTarget.a = 0.3; under.tint = PURPLE; return gsap.to(pool, { alpha: 0, duration: 0.8 }); }
      pool.tint = id === "hostA" ? PINK : YELLOW;
      under.tint = pool.tint; underTarget.a = 0.55;
      pool.x = SEAT_X[id];
      gsap.to(pool, { alpha: 0.28, duration: 0.5 });
    },
    // put a message on the LED wall for a few seconds
    flash(text, color = YELLOW, ms = 3500) {
      flashText.text = String(text).replace(/\s*\n\s*/g, "  ");
      flashText.style.fill = color;
      let size = 44; // one line, shrunk to fit the width of the wall
      flashText.style.fontSize = size;
      while (flashText.width > SCREEN.w - 60 && size > 20) { size -= 2; flashText.style.fontSize = size; }
      flashUntil = performance.now() + ms;
    },
    // topic changed: wipe + flash on the wall, then the new topic text for a few seconds
    topicSwipe(text) {
      wipe.visible = true;
      gsap.fromTo(wipe, { x: SCREEN.x - 300 }, { x: SCREEN.x + SCREEN.w + 300, duration: 0.7, ease: "power2.inOut", onComplete: () => (wipe.visible = false) });
      gsap.fromTo(whiteFlash, { alpha: 0.55 }, { alpha: 0, duration: 0.5, ease: "power2.out" });
      if (text) gsap.delayedCall(0.3, () => api.flash("🔥 " + String(text).slice(0, 70), YELLOW, 3200));
    },
    // follower milestone: message on the wall, flares from every lamp, beams flare up
    milestone(text) {
      boost = 1;
      api.flash(text, PINK, 4500);
      LAMPS.forEach(([x, y, c], i) => gsap.delayedCall(i * 0.12, () => flare(x, y + 20, c)));
    },
    gift(g) {
      const big = (g.diamondValue || 0) >= BIG_AT;
      boost = big ? 1 : 0.5;
      if (big) {
        api.flash(`👑 ${g.username}\nsent ${g.giftName}!`, YELLOW, 4500);
        const [x, y, c] = LAMPS[Math.floor(Math.random() * LAMPS.length)];
        flare(x, y + 20, c);
      }
    },
  };
  return api;
}