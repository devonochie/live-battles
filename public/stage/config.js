// Names of the two characters. Only ONE of them is on stage at a time ("Today's host" on the control page).
export const NAMES = { hostA: "Kemi", hostB: "Marcus" };

// Which host is on stage until the control page says otherwise (?host=hostB in the link also works).
export const DEFAULT_HOST = "hostA";

// Text on the LED wall while the show is starting. Change it to the name of your live.
export const showName = (host) => (NAMES[host] || "Host").toUpperCase() + " LIVE";

// 1.0 = normal speed. Raise in small steps (1.05, 1.1) if the pace feels slow.
// Note: this also raises the pitch a little.
export const PLAYBACK_RATE = 1.0;

export function getWsUrl() {
  const proto = location.protocol === "https:" ? "wss://" : "ws://";
  return `${proto}${location.host}/ws?role=stage`;
}
// Lower-third name tag (slides in the first time the host speaks)
export const ROLES = { hostA: "Host", hostB: "Host" };

// Confetti + LED message every time this many new followers have joined (counted since this page opened)
export const FOLLOW_MILESTONE = 10;

// TikTok shows its battle bar (score, timer) at the top of the screen. Nothing of ours goes into this zone.
// Percent of the screen height. Change it in the link: stage/index.html?safe=18
export const SAFE_TOP = 15;
// Where the caption box starts, in percent of the screen height. Link: ?cap=58
export const CAPTION_TOP = 60.5;

// Gift sizes in coins (the total of the gift: price x count).
// DANCE_AT: from this size the host hops and wiggles.
// BIG_AT: from this size you get the big banner, confetti, camera shake and ding.
export const DANCE_AT = 10;
export const BIG_AT = 100;
