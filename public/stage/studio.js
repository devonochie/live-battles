// The studio, drawn with PixiJS: background, the host, desk in front.
// Both characters are loaded, but only the one chosen as "Today's host" is shown, in the middle of the desk.
import { createCamera } from "./camera.js";
import { createFx } from "./fx.js";
import { Host } from "./host.js";

// World size = the studio art (1152 x 2048, 9:16). The "world" container is the camera.
const W = 1152, H = 2048;
const DESK_Y = 963;       // where desk.png starts in the studio art
const MIC_BASE_Y = 995;   // where the mic stands sit on the desk top

// Where the host sits: x = centre of the desk, bottom = where the arms rest on the desk top, s = size.
// s = size (the old two-host show used 0.42). A bigger host starts to cover the supporter name card at the top of
// the LED wall: if you raise s, raise "bottom" by about the same amount so the head stays under the card.
const SEAT = { x: 576, bottom: 1012, s: 0.54 };
const MIC_SCALE = SEAT.s / 0.42; // the mic art was drawn for a host of size 0.42

export async function createStudio(el) {
  const app = new PIXI.Application();
  await app.init({
    resizeTo: el,
    background: "#101040",
    antialias: true,
    autoDensity: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
  });
  el.prepend(app.canvas);
  app.ticker.maxFPS = 30; // smooth enough for TikTok, easier on the laptop

  PIXI.Assets.addBundle("studio", {
    studio: "art/studio.png",
    desk: "art/desk.png", mic_a: "art/mic_a.png", mic_b: "art/mic_b.png",
    kemi_body: "art/kemi_body.webp", kemi_head: "art/kemi_head.webp",
    marcus_body: "art/marcus_body.webp", marcus_head: "art/marcus_head.webp",
  });
  const tex = await PIXI.Assets.loadBundle("studio");

  const world = new PIXI.Container(); // the camera moves this
  app.stage.addChild(world);

  world.addChild(new PIXI.Sprite(tex.studio));
  // the host sits BEHIND the desk: hosts first, then the desk and the mic in front of them
  const hosts = {};
  for (const id of ["hostA", "hostB"]) {
    hosts[id] = new Host(id, tex, SEAT);
    hosts[id].sprite.visible = false;
    world.addChild(hosts[id].sprite);
  }
  const desk = new PIXI.Sprite(tex.desk);
  desk.y = DESK_Y;
  world.addChild(desk);
  // a mic on the desk in front of the host (cut out of the studio art)
  const mics = {};
  for (const [id, key] of [["hostA", "mic_a"], ["hostB", "mic_b"]]) {
    const mic = new PIXI.Sprite(tex[key]);
    mic.anchor.set(0.5, 1);
    mic.scale.set(MIC_SCALE);
    mic.position.set(SEAT.x, MIC_BASE_Y);
    mic.visible = false;
    mics[id] = mic;
    world.addChild(mic);
  }

  const fx = createFx(app, world);
  const camera = createCamera(app, world, W, H);

  // Today's host: show one character and hide the other one
  let active = null;
  function setActive(id, { instant = false } = {}) {
    if (!hosts[id] || id === active) return;
    active = id;
    for (const k of Object.keys(hosts)) {
      hosts[k].sprite.visible = k === id;
      mics[k].visible = k === id;
      hosts[k].setSpeaking(false);
    }
    const h = hosts[id];
    if (!instant) { // a quick fade-in so the swap does not just pop
      gsap.fromTo([h.sprite, mics[id]], { alpha: 0 }, { alpha: 1, duration: 0.6, ease: "power2.out" });
    }
    fx.speaker(null);
  }
  setActive("hostA", { instant: true });

  function setQuality(level) {
    const low = level === "low";
    app.ticker.maxFPS = low ? 24 : 30;
    app.renderer.resolution = low ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    app.renderer.resize(app.screen.width, app.screen.height);
    fx.setLow(low);
  }

  return { app, world, hosts, camera, fx, setQuality, setActive, get active() { return active; }, activeHost: () => hosts[active] };
}
