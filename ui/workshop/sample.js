"use strict";
/* What widgets on a stage (stage.html, themestage.html) ask the app for, answered with calm made-up
   figures (as on the desk preview, ui/desk). */
window.FW_SAMPLE = (() => {
  const GB = 1024 ** 3;
  const SYSTEM = {
    cpu: { usage: 18.4, cores: 12 },
    memory: { usage: 54.2, total: 16 * GB, used: Math.round(8.67 * GB), available: Math.round(7.33 * GB) },
    network: { down: 1240000, up: 186000, totalDown: Math.round(2.1 * GB), totalUp: Math.round(0.7 * GB) },
  };
  return {
    "system.subscribe": () => SYSTEM,
    "system.unsubscribe": () => null,
    "system.history": () => {
      const now = Date.now(), points = [];
      for (let i = 299; i >= 0; i--) { const s = i / 9; points.push([now - i * 1000, 18 + 6 * Math.sin(s), 54 + Math.sin(s / 3), 1.2e6 * (0.6 + 0.4 * Math.sin(s / 2)), 1.8e5]); }
      return { now, points };
    },
    "media.get": () => ({ available: false }),
    "media.subscribe": () => ({ available: false }),
    "media.unsubscribe": () => null,
    "audio.get": () => ({ available: true, volume: 40, muted: false, device: "" }),
    "audio.subscribe": () => ({ available: true, volume: 40, muted: false, device: "" }),
    "audio.unsubscribe": () => null,
    "notify.show": () => null,
    "notify.cancel": () => null,
  };
})();
