// A seated puppet host built from one portrait: body layer, head layer (tilts on the neck),
// blinking eyelids, and a mouth that is drawn live and moves with the voice.
// All numbers are pixels in the 1024 x 1024 portrait art.
export const RIGS = {
  hostA: { // Kemi
    body: "kemi_body", head: "kemi_head",
    neck: [512, 610],
    eyes: [[426, 410], [595, 398]], eye: [51, 45], lidPad: 3, lid: 0xe68e4b, lash: 0x2a1030,
    mouth: [512, 487], mouthW: 75, mouthRot: 0, smile: 34, drop: 58, lip: 0x4a1620, inner: 0x3b0d14,
    side: 1, // she sits on the left, so "toward the other host" is +x
  },
  hostB: { // Marcus
    body: "marcus_body", head: "marcus_head",
    neck: [500, 610],
    eyes: [[413, 344], [580, 359]], eye: [43, 41], lidPad: 0, lid: 0xab551f, lash: 0x2b1206,
    mouth: [486, 458], mouthW: 82, mouthRot: 0.066, smile: 25, drop: 52, lip: 0x3a170a, inner: 0x35090f,
    side: -1,
  },
};

const BOTTOM = [512, 1000]; // the point of the portrait that sits on the desk

export class Host {
  // seat = { x, bottom, s }: x = centre on the desk, bottom = desk height where the arms rest, s = size
  constructor(id, tex, seat) {
    const r = (this.rig = RIGS[id]);
    this.id = id;

    this.root = new PIXI.Container();
    this.root.pivot.set(...BOTTOM);
    this.root.position.set(seat.x, seat.bottom);
    this.base = seat.s;
    this.home = { x: seat.x, y: seat.bottom };
    this.root.addChild(new PIXI.Sprite(tex[r.body]));

    this.head = new PIXI.Container();
    this.head.pivot.set(...r.neck);
    this.head.position.set(...r.neck);
    this.head.addChild(new PIXI.Sprite(tex[r.head]));
    this.lids = new PIXI.Graphics();
    this.head.addChild(this.lids);
    this.mouth = new PIXI.Graphics();
    this.mouth.position.set(...r.mouth);
    this.mouth.rotation = r.mouthRot;
    this.head.addChild(this.mouth);
    this.root.addChild(this.head);
    this.sprite = this.root; // studio.js adds this to the scene

    this.t = Math.random() * 6;
    this.level = 0;
    this.speaking = false;
    this.emotion = "neutral";
    this.blink = 0;
    this.nextBlink = 2 + Math.random() * 3;
    this.smileNow = 1;
    this.e = { tilt: 0 };                       // emotion pose
    this.g = { bob: 0, hop: 0, lean: 0, slide: 0, nod: 0, sway: 0, shrug: 0, peek: 0 }; // gesture offsets (GSAP animates these)
    this.lastProp = 0;
    this.listening = false; // set by main.js while the other host talks
    this.lis = 0;           // 0..1, eases in and out
    this.nextNod = 1.5;
    this.lastGlance = 0;
  }

  setSpeaking(on) {
    this.speaking = on;
    if (!on) {
      clearTimeout(this.calm);
      this.calm = setTimeout(() => this.setEmotion("neutral"), 2500);
    }
  }

  setEmotion(e) {
    clearTimeout(this.calm);
    this.emotion = e || "neutral";
    const t = this.e;
    gsap.killTweensOf(t);
    const tilt = { happy: -0.04, sarcastic: 0.07, annoyed: 0.03, surprised: 0, laughing: -0.05 }[this.emotion] || 0;
    gsap.to(t, { tilt, duration: 0.45, ease: "back.out(2)" });
    const g = this.g;
    if (this.emotion === "laughing") {
      gsap.fromTo(g, { bob: 0 }, { bob: -7, duration: 0.14, yoyo: true, repeat: 7, ease: "sine.inOut" });
    } else if (this.emotion === "surprised") {
      gsap.fromTo(g, { hop: -16 }, { hop: 0, duration: 0.7, ease: "elastic.out(1, 0.35)" });
    } else if (this.emotion === "annoyed") {
      gsap.fromTo(t, { tilt: 0 }, { tilt: 0.05, duration: 0.18, yoyo: true, repeat: 3, ease: "sine.inOut" });
    }
  }

  // Gestures from the AI. Seated hosts have no free arms, so the body and head act them out.
  gesture(name) {
    const g = this.g, side = this.rig.side;
    gsap.killTweensOf(g);
    Object.assign(g, { bob: 0, hop: 0, lean: 0, slide: 0, nod: 0, sway: 0, shrug: 0 });
    const tl = gsap.timeline();
    if (name === "facepalm") {
      // head drops forward, shoulders sag, then slowly comes back up
      tl.to(g, { nod: 46, lean: 6, shrug: -0.8, duration: 0.45, ease: "power2.out" })
        .to(g, { nod: 46, duration: 0.7 })
        .to(g, { nod: 0, lean: 0, shrug: 0, duration: 0.6, ease: "power2.inOut" });
    } else if (name === "shrug") {
      // shoulders up, head tilts, hold, drop
      tl.to(g, { shrug: 1, sway: 0.07 * side, hop: -6, duration: 0.25, ease: "power2.out" })
        .to(g, { shrug: 1, duration: 0.5 })
        .to(g, { shrug: 0, sway: 0, hop: 0, duration: 0.35, ease: "power2.inOut" });
    } else if (name === "point" || name === "pointOther") {
      // no other host to point at: lean toward the screen (the chat) and nod at it
      tl.to(g, { lean: 4 * side, sway: 0.05 * side, nod: 12, duration: 0.3, ease: "power2.out" })
        .to(g, { nod: 24, duration: 0.15, yoyo: true, repeat: 3 })
        .to(g, { lean: 0, sway: 0, nod: 0, duration: 0.45, ease: "power2.inOut" });
    } else if (name === "explain") {
      // little emphatic nods while the head sways
      tl.to(g, { sway: 0.04, nod: 18, duration: 0.2, yoyo: true, repeat: 5, ease: "sine.inOut" })
        .to(g, { sway: 0, nod: 0, duration: 0.3 });
    } else if (name === "clap" || name === "cheer") {
      // bouncing with a happy side-to-side sway
      tl.to(g, { bob: -14, sway: 0.06, duration: 0.17, yoyo: true, repeat: 5, ease: "sine.inOut" })
        .to(g, { bob: 0, sway: 0, duration: 0.25 });
    } else { // wave and anything else: a friendly bounce and a head tilt
      tl.to(g, { bob: -9, lean: 3 * side, sway: -0.05 * side, duration: 0.18, yoyo: true, repeat: 3, ease: "sine.inOut" })
        .to(g, { bob: 0, lean: 0, sway: 0, duration: 0.3 });
    }
  }

  // a viewer wrote in chat: a quick glance toward the screen with a little head tilt
  glance() {
    const now = performance.now();
    if (this.speaking || now - this.lastGlance < 2500) return;
    this.lastGlance = now;
    gsap.killTweensOf(this.g, "peek");
    gsap.timeline()
      .to(this.g, { peek: 1, duration: 0.18, ease: "power2.out" })
      .to(this.g, { peek: 0, duration: 0.5, delay: 0.5, ease: "power2.inOut" });
  }

  // gifts: hop, and a happy wiggle
  react(big) {
    const now = performance.now();
    if (now - this.lastProp < 2500) return;
    this.lastProp = now;
    const g = this.g;
    gsap.fromTo(g, { hop: big ? -26 : -12 }, { hop: 0, duration: big ? 0.9 : 0.6, ease: "elastic.out(1, 0.3)" });
    if (big) gsap.fromTo(g, { sway: -0.07 }, { sway: 0, duration: 1.1, ease: "elastic.out(1, 0.25)" });
  }

  update(dt, level) {
    const s = dt / 1000;
    this.t += s;
    const target = this.speaking ? level || 0 : 0;
    this.level += (target - this.level) * (target > this.level ? 0.5 : 0.2);

    // blinking
    this.nextBlink -= s;
    if (this.nextBlink <= 0) { this.blink = 1; this.nextBlink = 2.5 + Math.random() * 3.5; }
    this.blink = Math.max(0, this.blink - s * 8);

    // listening pose: lean a little toward the one talking and give small nods now and then
    this.lis += ((this.listening ? 1 : 0) - this.lis) * Math.min(1, s * 3);
    if (this.listening) {
      this.nextNod -= s;
      if (this.nextNod <= 0) {
        this.nextNod = 1.8 + Math.random() * 2.8;
        gsap.fromTo(this.g, { nod: 0 }, { nod: 12, duration: 0.22, yoyo: true, repeat: Math.random() < 0.4 ? 3 : 1, ease: "sine.inOut" });
      }
    }
    const side = this.rig.side;

    // body: breathing, gestures, tiny push when the voice is loud
    const g = this.g, lv = this.level;
    const breathe = Math.sin(this.t * 2.2) * 0.006;
    this.root.scale.set(this.base, this.base * (1 + breathe + g.shrug * 0.03));
    this.root.rotation = Math.sin(this.t * 0.9) * 0.004 + g.lean * 0.004;
    this.root.position.set(this.home.x + g.slide + this.lis * 7 * side, this.home.y + g.bob + g.hop - lv * 2 - g.peek * 5);

    // head: idle sway, nodding with the voice, emotion tilt, gesture sway
    const talk = this.speaking ? Math.sin(this.t * 6.5) * lv : 0;
    this.head.rotation = Math.sin(this.t * 0.7) * 0.015 + this.e.tilt + g.sway + talk * 0.025 + this.lis * 0.03 * side + g.peek * 0.045 * side;
    this.head.position.set(this.rig.neck[0], this.rig.neck[1] + g.nod + talk * 5 - g.shrug * 8);

    this.drawFace();
  }

  drawFace() {
    const r = this.rig, e = this.emotion;

    // ---- eyelids: blinks, plus a half-closed look for some moods ----
    const squint = e === "laughing" ? 0.6 : e === "annoyed" ? 0.42 : e === "sarcastic" ? 0.32 : 0;
    const shut = Math.max(this.blink, squint);
    const L = this.lids;
    L.clear();
    if (shut > 0.03) {
      const [rx, ry] = r.eye;
      for (const [x, y] of r.eyes) {
        const h = ry * 2 * shut + 2;
        L.ellipse(x, y - ry + h / 2, rx + r.lidPad, h / 2 + 1).fill(r.lid);
        L.moveTo(x - rx - r.lidPad, y - ry + h - 2)
          .quadraticCurveTo(x, y - ry + h + 7 + shut * 5, x + rx + r.lidPad, y - ry + h - 2)
          .stroke({ width: 7, color: r.lash, cap: "round" });
      }
    }

    // ---- mouth ----
    let open = Math.min(1, this.level * 1.25);
    if (e === "laughing") open = Math.max(open, 0.4 + Math.sin(this.t * 18) * 0.18);
    if (e === "surprised") open = Math.max(open, 0.6);
    const smileTarget = { happy: 1.25, laughing: 1.35, sarcastic: 0.75, annoyed: 0.1, surprised: 0.45 }[e] ?? 1;
    this.smileNow += (smileTarget - this.smileNow) * 0.15;

    const M = this.mouth;
    M.clear();
    const w0 = r.mouthW;
    const smile = r.smile * this.smileNow;
    if (open < 0.07) {
      // closed: a smile line
      M.moveTo(-w0, 0).quadraticCurveTo(0, smile * 2, w0, 0)
        .stroke({ width: 7, color: r.lip, cap: "round" });
      return;
    }
    const w = w0 * (e === "surprised" ? 0.62 : 1 - open * 0.22); // rounder as it opens
    const up = Math.max(0, smile * (1 - open * 0.5) - open * 8); // upper lip depth (matches the smile line when closed)
    const low = smile + open * r.drop;                            // jaw drops
    const shape = () => M.moveTo(-w, 0).quadraticCurveTo(0, up * 2, w, 0).quadraticCurveTo(0, low * 2, -w, 0);
    shape().fill(r.inner);
    if (open > 0.22) { // upper teeth along the top edge
      const wt = w * 0.78, yt = up * 0.39; // height of the upper lip curve at the teeth ends
      const th = Math.min(16, 6 + open * 14);
      M.moveTo(-wt, yt).quadraticCurveTo(0, up * 2, wt, yt).quadraticCurveTo(0, (up + th) * 2, -wt, yt).fill(0xffffff);
    }
    if (open > 0.4) M.ellipse(0, low * 0.82, w * 0.42, 5 + open * 7).fill(0xe0607a); // tongue
    shape().stroke({ width: 7, color: r.lip, cap: "round", join: "round" });
  }
}