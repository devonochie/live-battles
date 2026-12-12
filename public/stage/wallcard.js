// The Supporter Spotlight card, drawn on the LED wall. fx.js creates this.
// Same look as the co-host show (ribbon, marquee bulbs, corner stars, big name, small line under it),
// made a little smaller so it stays above the big host's head and the two lists.
//
// What the card shows (best first):
//   1. the "thank you" name of the last gift (for a short while, THANK_MS / SPECIAL_MS)
//   2. the TOP GIFTER of the live, in gold
//   3. "YOUR NAME HERE / send a 100 coin gift" while nobody has gifted yet

const PINK = 0xff3d9a, YELLOW = 0xffd21f, BLUE = 0x1fd3e0;
const FONT = "Arial Black, Arial Rounded MT Bold, sans-serif";

export function createWallCard({ app, led, screen }) {
  const cx = screen.x + screen.w / 2;

  // ================= the name card =================
  const CW = 580, CH = 70;
  const RIBBON_H = 28, RIBBON_OVER = 12;          // the ribbon sticks out above the card
  const NAME_SIZE = 34;
  const card = new PIXI.Container();
  card.position.set(cx, screen.y + 4 + RIBBON_OVER + CH / 2);

  card.addChild(new PIXI.Graphics().roundRect(-CW / 2 - 10, -CH / 2 - 10, CW + 20, CH + 20, 30).fill({ color: PINK, alpha: 0.22 }));
  card.addChild(new PIXI.Graphics().roundRect(-CW / 2, -CH / 2, CW, CH, 24).fill(0x1a0b45).stroke({ width: 5, color: YELLOW }));
  card.addChild(new PIXI.Graphics().roundRect(-CW / 2 + 12, -CH / 2 + 12, CW - 24, CH - 24, 16).fill(0x2b1270).stroke({ width: 2, color: PINK, alpha: 0.8 }));

  // little marquee bulbs around the edge
  const bulbs = [];
  const addBulb = (x, y) => {
    const b = new PIXI.Graphics().circle(0, 0, 3.5).fill(YELLOW);
    b.position.set(x, y);
    card.addChild(b);
    bulbs.push(b);
  };
  const nx = 12;
  for (let i = 0; i <= nx; i++) {
    const x = -CW / 2 + 26 + ((CW - 52) * i) / nx;
    addBulb(x, -CH / 2 + 5);
    addBulb(x, CH / 2 - 5);
  }
  addBulb(-CW / 2 + 5, 0);
  addBulb(CW / 2 - 5, 0);

  // corner stars
  const stars = new PIXI.Graphics();
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    stars.star(sx * (CW / 2 - 26), sy * (CH / 2 - 20), 4, 8, 3).fill(YELLOW);
  }
  card.addChild(stars);

  // ribbon on top
  const RW = 330;
  card.addChild(new PIXI.Graphics().roundRect(-RW / 2, -CH / 2 - RIBBON_OVER, RW, RIBBON_H, RIBBON_H / 2).fill(PINK).stroke({ width: 3, color: 0xffffff }));
  const ribbonText = new PIXI.Text({
    text: "★  SUPPORTER SPOTLIGHT  ★",
    style: { fontFamily: FONT, fontSize: 16, fontWeight: "900", fill: 0xffffff, letterSpacing: 2 },
  });
  ribbonText.anchor.set(0.5);
  ribbonText.position.set(0, -CH / 2 - RIBBON_OVER + RIBBON_H / 2);
  card.addChild(ribbonText);

  const nameText = new PIXI.Text({
    text: "YOUR NAME HERE",
    style: { fontFamily: FONT, fontSize: NAME_SIZE, fontWeight: "900", fill: 0x8f86c9, align: "center",
             dropShadow: { color: PINK, blur: 12, distance: 0, alpha: 1 } },
  });
  nameText.anchor.set(0.5);
  nameText.position.set(0, -3);
  card.addChild(nameText);

  const subText = new PIXI.Text({
    text: "send a 100 coin gift",
    style: { fontFamily: FONT, fontSize: 12, fontWeight: "900", fill: BLUE, letterSpacing: 1 },
  });
  subText.anchor.set(0.5);
  subText.position.set(0, CH / 2 - 14);
  card.addChild(subText);

  led.addChild(card);

  // fit the name inside the card
  function fitName(size) {
    nameText.style.fontSize = size;
    while (nameText.width > CW - 90 && size > 18) {
      size -= 2;
      nameText.style.fontSize = size;
    }
  }

  // sparkles + ring that fly out of the card when a new name lands
  function burst(premium) {
    const n = premium ? 24 : 12;
    const color = premium ? YELLOW : PINK;
    for (let i = 0; i < n; i++) {
      const s = new PIXI.Graphics().star(0, 0, 4, 10, 3).fill(i % 3 ? color : 0xffffff);
      s.position.set((Math.random() - 0.5) * 200, (Math.random() - 0.5) * 40);
      s.rotation = Math.random() * 3;
      card.addChild(s);
      const a = Math.random() * Math.PI * 2, d = 100 + Math.random() * (premium ? 170 : 110);
      gsap.to(s, { x: s.x + Math.cos(a) * d, y: s.y + Math.sin(a) * d * 0.5, rotation: s.rotation + 3, alpha: 0,
                   duration: 0.9 + Math.random() * 0.6, ease: "power2.out", onComplete: () => s.destroy() });
      gsap.fromTo(s.scale, { x: 0.3, y: 0.3 }, { x: 1.2, y: 1.2, duration: 0.35, ease: "back.out(2)" });
    }
    const ring = new PIXI.Graphics().roundRect(-CW / 2, -CH / 2, CW, CH, 24).stroke({ width: 7, color });
    card.addChild(ring);
    gsap.fromTo(ring.scale, { x: 1, y: 1 }, { x: 1.14, y: 1.5, duration: 0.8, ease: "power2.out" });
    gsap.to(ring, { alpha: 0, duration: 0.8, ease: "power2.out", onComplete: () => ring.destroy() });
  }

  const THANK_MS = 12000, SPECIAL_MS = 30000;
  let thanks = null;   // { name, premium }
  let top = null;      // name of the #1 gifter, from the server's board
  let thanksTimer = 0;

  function render() {
    if (thanks) {
      nameText.text = thanks.name;
      nameText.style.fill = thanks.premium ? YELLOW : 0xffffff;
      subText.text = thanks.premium ? "★  SPECIAL GIFT  ★" : "THANK YOU!";
    } else if (top) {
      nameText.text = top;
      nameText.style.fill = YELLOW;
      subText.text = "★  TOP GIFTER  ★";
    } else {
      nameText.text = "YOUR NAME HERE";
      nameText.style.fill = 0x8f86c9;
      subText.text = "send a 100 coin gift";
    }
    fitName(NAME_SIZE);
  }
  const pop = (premium) => {
    gsap.killTweensOf(card.scale);
    gsap.fromTo(card.scale, { x: 0.85, y: 0.85 }, { x: 1, y: 1, duration: 0.9, ease: "elastic.out(1, 0.45)" });
    burst(premium);
  };

  // name = null puts the card back to the top gifter (or the "your name here" placeholder)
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