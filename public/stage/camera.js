// The camera: moves the studio "world" like a TV camera, using GSAP.
// x, y = the point in the studio art the camera looks at. zoom 1 = whole studio.
// One host, so no cutting between people: the camera sits on the host and creeps in slowly while they talk.
const SHOTS = {
  far:   { x: 576, y: 1024, zoom: 1 },     // the whole studio (the "starting soon" shot)
  wide:  { x: 576, y: 1024, zoom: 1 },
  solo:  { x: 576, y: 819,  zoom: 1.25 },  // the host, centred. The studio top sits at the top of the screen.
  close: { x: 576, y: 860,  zoom: 1.7 },   // closer on the face
};

export function createCamera(app, world, W, H) {
  const cam = { ...SHOTS.solo };
  const shake = { x: 0, y: 0 };
  let t = 0;
  let manual = false; // true when you pick a shot on the control page
  let manualShot = "solo";
  const push = { z: 0 }; // slow push-in while the host talks (0 = none, 0.07 = 7% closer)

  function go(name, { cut = false, duration = 1.4, ease = "power2.inOut" } = {}) {
    const s = SHOTS[name];
    if (!s) return;
    gsap.killTweensOf(cam);
    if (cut) { gsap.set(cam, s); gsap.killTweensOf(push); push.z = 0; }
    else gsap.to(cam, { ...s, duration, ease });
  }

  // slow creep toward the picture while the host talks
  function startPush() {
    gsap.killTweensOf(push);
    gsap.to(push, { z: 0.07, duration: 9, ease: "sine.out" });
  }
  function endPush() {
    gsap.killTweensOf(push);
    gsap.to(push, { z: 0, duration: 2.5, ease: "power2.inOut" });
  }

  function onLine() { if (!manual) startPush(); }
  function onLineEnd() {}                       // no reaction shots any more
  function onQuiet() { endPush(); }

  // big gift: a short shake, no change of shot
  function bigGift() {
    gsap.killTweensOf(shake);
    gsap.fromTo(shake, { x: 18 }, { x: 0, duration: 0.6, ease: "elastic.out(1, 0.25)" });
    gsap.fromTo(shake, { y: -10 }, { y: 0, duration: 0.6, ease: "elastic.out(1, 0.25)" });
  }

  // every frame: place the world so the camera point is centred, with a very small drift
  app.ticker.add((tk) => {
    t += tk.deltaMS / 1000;
    const fit = Math.max(app.screen.width / W, app.screen.height / H);
    const k = fit * cam.zoom * (1 + push.z) * (1 + Math.sin(t * 0.3) * 0.004);
    const vw = app.screen.width / k, vh = app.screen.height / k;
    const x = Math.min(Math.max(cam.x + Math.sin(t * 0.21) * 4, vw / 2), W - vw / 2);
    const y = Math.min(Math.max(cam.y + Math.cos(t * 0.17) * 3, vh / 2), H - vh / 2);
    world.scale.set(k);
    world.position.set(app.screen.width / 2 - x * k + shake.x, app.screen.height / 2 - y * k + shake.y);
  });

  go("solo", { cut: true });
  // control page: "auto" = slow push-in on the host, anything else = hold that shot
  function setMode(shot) {
    manual = shot !== "auto";
    manualShot = manual && SHOTS[shot] ? shot : "solo";
    if (manual) endPush();
    go(manualShot, { duration: 1 });
  }

  return { go, onLine, onLineEnd, onQuiet, bigGift, setMode };
}
