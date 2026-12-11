// The Supporter Spotlight card, drawn on the LED wall. fx.js creates this.
// It is a slim strip along the TOP of the wall: the big host sits in front of the middle of the wall,
// and the strip stays above the head and well below TikTok's battle bar.

const PINK = 0xff3d9a, YELLOW = 0xffd21f, BLUE = 0x1fd3e0;
const FONT = "Arial Black, Arial Rounded MT Bold, sans-serif";

export function createWallCard({ app, led, screen }) {
  const cx = screen.x + screen.w / 2;

  // ================= the name card =================
  const CW = 700, CH = 66;
  const LABEL_W = 226;                 // pink label on the left ("THANK YOU", "TOP GIFTER")
  const NAME_W = CW - LABEL_W - 44;    // room for the name
  const NAME_X = -CW / 2 + LABEL_W + 24 + NAME_W / 2;
  const card = new PIXI.Container();
  card.position.set(cx, screen.y + CH / 2 + 7);

  card.addChild(new PIXI.Graphics().roundRect(-CW / 2 - 8, -CH / 2 - 8, CW + 16, CH + 16, 28).fill({ color: PINK, alpha: 0.22 }));
  card.addChild(new PIXI.Graphics().roundRect(-CW / 2, -CH / 2, CW, CH, 22).fill(0x1a0b45).stroke({ width: 5, color: YELLOW }));
  card.addChild(new PIXI.Graphics().roundRect(-CW / 2 + 10, -CH / 2 + 10, CW - 20, CH - 20, 14).fill(0x2b1270).stroke({ width: 2, color: PINK, alpha: 0.8 }));

  // little marquee bulbs along the top and bottom edge
  const bulbs = [];
  const nx = 17;
  for (let i = 0; i <= nx; i++) {
    const x = -CW / 2 + 26 + ((CW - 52) * i) / nx;
    for (const y of [-CH / 2 + 3.5, CH / 2 - 3.5]) {
      const b = new PIXI.Graphics().circle(0, 0, 3.4).fill(YELLOW);
      b.position.set(x, y);
      card.addChild(b);
      bulbs.push(b);
    }
  }

  // pink label on the left
  const label = new PIXI.Graphics().roundRect(-CW / 2 + 14, -CH / 2 + 12, LABEL_W, CH - 24, 17).fill(PINK).stroke({ width: 3, color: 0xffffff });
  card.addChild(label);
  const labelText = new PIXI.Text({
    text: "★ SUPPORTER ★",
    style: { fontFamily: FONT, fontSize: 21, fontWeight: "900", fill: 0xffffff, letterSpacing: 1 },
  });
  labelText.anchor.set(0.5);
  labelText.position.set(-CW / 2 + 14 + LABEL_W / 2, 0);
  card.addChild(labelText);

  const NAME_SIZE = 46;
  const nameText = new PIXI.Text({
    text: "YOUR NAME HERE",
    // bold and big: a stroke in the fill colour makes the letters even heavier (see setFill)
    style: { fontFamily: FONT, fontSize: NAME_SIZE, fontWeight: "900", fill: 0x8f86c9, align: "center",
             stroke: { color: 0x8f86c9, width: 3 },
             dropShadow: { color: PINK, blur: 10, distance: 0, alpha: 1 } },
  });
  nameText.anchor.set(0.5);
  nameText.position.set(NAME_X, 1);
  card.addChild(nameText);

  led.addChild(card);

  // fit the name inside the card
  function fitName(size) {
    nameText.style.fontSize = size;
    while (nameText.width > NAME_W && size > 18) {
      size -= 2;
      nameText.style.fontSize = size;
    }
  }

  // sparkles + ring that fly out of the card when a new name lands
  function burst(premium) {
    const n = premium ? 22 : 12;
    const color = premium ? YELLOW : PINK;
    for (let i = 0; i < n; i++) {
      const s = new PIXI.Graphics().star(0, 0, 4, 10, 3).fill(i % 3 ? color : 0xffffff);
      s.position.set(NAME_X + (Math.random() - 0.5) * 240, (Math.random() - 0.5) * 30);
      s.rotation = Math.random() * 3;
      card.addChild(s);
      const a = Math.random() * Math.PI * 2, d = 90 + Math.random() * (premium ? 150 : 100);
      gsap.to(s, { x: s.x + Math.cos(a) * d, y: s.y + Math.sin(a) * d * 0.5, rotation: s.rotation + 3, alpha: 0,
                   duration: 0.9 + Math.random() * 0.6, ease: "power2.out", onComplete: () => s.destroy() });
      gsap.fromTo(s.scale, { x: 0.3, y: 0.3 }, { x: 1.2, y: 1.2, duration: 0.35, ease: "back.out(2)" });
    }
    const ring = new PIXI.Graphics().roundRect(-CW / 2, -CH / 2, CW, CH, 22).stroke({ width: 7, color });
    card.addChild(ring);
    gsap.fromTo(ring.scale, { x: 1, y: 1 }, { x: 1.1, y: 1.6, duration: 0.8, ease: "power2.out" });
    gsap.to(ring, { alpha: 0, duration: 0.8, ease: "power2.out", onComplete: () => ring.destroy() });
  }

  const setFill = (c) => { nameText.style.fill = c; nameText.style.stroke = { color: c, width: 3 }; };

  // What the card shows (best first):
  //   1. the "thank you" name of the last gift (for a short while, THANK_MS / SPECIAL_MS)
  //   2. the TOP GIFTER of the live, in gold
  //   3. "SEND 100 COINS" while nobody has gifted yet
  const THANK_MS = 12000, SPECIAL_MS = 30000;
  let thanks = null;   // { name, premium }
  let top = null;      // name of the #1 gifter, from the server's board
  let thanksTimer = 0;

  function render() {
    if (thanks) {
      nameText.text = thanks.name;
      setFill(thanks.premium ? YELLOW : 0xffffff);
      labelText.text = thanks.premium ? "★ SPECIAL GIFT ★" : "★ THANK YOU ★";
    } else if (top) {
      nameText.text = top;
      setFill(YELLOW);
      labelText.text = "★ TOP GIFTER ★";
    } else {
      nameText.text = "SEND 100 COINS";
      setFill(0x8f86c9);
      labelText.text = "★ SUPPORTER ★";
    }
    fitName(NAME_SIZE);
  }
  const pop = (premium) => {
    gsap.killTweensOf(card.scale);
    gsap.fromTo(card.scale, { x: 0.85, y: 0.85 }, { x: 1, y: 1, duration: 0.9, ease: "elastic.out(1, 0.45)" });
    burst(premium);
  };

  // name = null puts the card back to the top gifter (or the "send coins" text)
  function setName(name, { premium = false, silent = false } = {}) {
    const clean = name ? String(name).slice(0, 28) : "";
    clearTimeout(thanksTimer);
    if (!clean) { thanks = null; render(); return; }
    if (silent && top) { thanks = null; render(); return; } // a page that reconnects: the top gifter is the better picture
    thanks = { name: clean, premium };
    render();
    if (silent) return;
    pop(premium);
    // after a while the card goes back to the top gifter
    thanksTimer = setTimeout(() => {
      thanks = null;
      if (!top) return; // nobody to go back to: the thank-you name simply stays on the card
      render();
      pop(false);
    }, premium ? SPECIAL_MS : THANK_MS);
  }

  // The server sends the #1 gifter whenever the list changes (null = empty list, a new live)
  function setTop(name) {
    const clean = name ? String(name).slice(0, 28) : null;
    if (clean === top) return;
    const first = top === null;
    top = clean;
    if (thanks) return; // a thank-you is on the card right now: it goes back to the top gifter by itself
    render();
    if (top && !first) pop(false); // a new #1 takes the card
  }
  render();

  let hidden = false;   // fx.js hides the card for a moment while a message flashes on the wall
  let enabled = true;   // off during "Starting soon"

  // ================= ticker: bulbs twinkle, card fades while a message is on the wall =================
  let t = 0;
  app.ticker.add((tk) => {
    t += tk.deltaMS / 1000;
    for (let i = 0; i < bulbs.length; i++) bulbs[i].alpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(t * 4 - i * 0.7));
    const show = enabled && !hidden;
    card.alpha += ((show ? 1 : 0) - card.alpha) * 0.15;
    card.visible = card.alpha > 0.02;
  });

  return {
    card,
    setName,
    setTop,
    setHidden(v) { hidden = !!v; },
    setEnabled(v) { enabled = !!v; },
  };
}