// The show flow on stage: "Starting soon" screen, the opening, and the end.
// The host is already sitting at the desk. While the show is on standby the camera is far away and the set is dim;
// when the show starts the lights come on and the camera glides in close.
// Follows the show phase from the server: standby -> opening -> lobby / discussion -> closing.
import { showName, DEFAULT_HOST } from "./config.js";

export function createFlow(studio, sfx) {
  const { world, fx, camera } = studio;
  const host = () => studio.activeHost();
  const title = () => showName(studio.active || DEFAULT_HOST);

  // darkness over the whole set (used for the dim standby look and the lights-out moment)
  const dark = new PIXI.Graphics().rect(-200, -200, 1552, 2448).fill(0x000000);
  dark.alpha = 0;
  world.addChild(dark);

  let state = "unknown";
  let seated = true;
  let waiters = [];
  let opening = null;
  const setSeated = (v) => {
    seated = v;
    if (v) { waiters.forEach((r) => r()); waiters = []; }
  };

  // standby: the host sits quietly, far camera, dim lights
  function standby(first) {
    if (opening) { opening.kill(); opening = null; }
    setSeated(false);
    camera.go("far", first ? { cut: true } : { duration: 2.5 });
    fx.flash("", undefined, 0);
    fx.setTitle("STARTING SOON", { big: true });
    fx.lights(false);
    gsap.killTweensOf(dark);
    if (first) gsap.set(dark, { alpha: 0.35 });
    else gsap.to(dark, { alpha: 0.35, duration: 1.5 });
    host().setEmotion("neutral");
  }

  // the show starts: lights-out, title, lights up, camera comes in close, host greets
  function entrance() {
    if (opening) opening.kill();
    gsap.killTweensOf(dark);
    const tl = (opening = gsap.timeline());
    tl.add(() => { camera.go("far", { cut: true }); sfx.whoosh(); }, 0);
    tl.to(dark, { alpha: 0.9, duration: 0.3 }, 0);
    tl.add(() => { fx.setTitle(title(), { big: true }); fx.titlePop(); sfx.sting(); }, 0.5);
    tl.add(() => fx.lights(true, 0.3), 1.3);
    tl.to(dark, { alpha: 0, duration: 1.2 }, 1.4);
    // the camera glides in from far away to the host
    tl.add(() => camera.go("solo", { duration: 4.5, ease: "power2.inOut" }), 2.4);
    tl.add(() => fx.setTitle(title(), { big: false }), 4.4); // the title steps aside for the name card
    tl.add(() => { host().setEmotion("happy"); host().gesture("wave"); }, 5.6);
    tl.add(() => setSeated(true), 7.0); // lines start after the greeting
  }

  // page opened in the middle of a show: no entrance, camera already close
  function sitNow() {
    gsap.set(dark, { alpha: 0 });
    fx.setTitle(title(), { big: false });
    fx.lights(true, 0);
    camera.go("solo", { cut: true });
    setSeated(true);
  }

  return {
    setPhase(phase) {
      if (phase === "standby") { if (state !== "standby") standby(state === "unknown"); }
      else if (state === "standby") entrance();
      else if (state === "unknown") sitNow();
      state = phase === "standby" ? "standby" : "live";
    },
    isLive() { return state === "live"; },
    // lines wait for this, so nobody talks during the opening
    ready() { return seated ? Promise.resolve() : new Promise((r) => waiters.push(r)); },
  };
}
