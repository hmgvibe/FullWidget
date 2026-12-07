"use strict";
/* The screen a desk is arranged on in the workshop by hand (hand.js), in a frame of its own host
   (Windows/WorkshopWindow.cs): the work area drawn as big as the frame allows, with its wallpaper,
   and the desk's widgets running at their places with the website's widget host (site/widget-host.js),
   with nothing they saved. Here they're picked, dragged and resized, lined up with the screen's edges
   and each other; the workshop is told, and sends the desk again ("show") when it changes. */
(() => {
  const PARENT = "https://workshop.fullwidget.local";
  const screen = document.getElementById("screen"), box = document.getElementById("cards"), guides = document.getElementById("guides"), empty = document.getElementById("empty");
  const note = document.createElement("div");
  note.id = "note";
  screen.append(note);

  let D = null;           // what was shown last
  let k = 1, ox = 0, oy = 0;
  const cards = new Map(); // key → { el, it, sig, theme, handle, n }
  let sel = null;
  let act = null;          // a drag going on
  const post = (m) => parent.postMessage(m, PARENT);
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // what widgets ask the app for, answered with calm made-up figures (as on the desk preview, ui/desk)
  const GB = 1024 ** 3;
  const SYSTEM = {
    cpu: { usage: 18.4, cores: 12 },
    memory: { usage: 54.2, total: 16 * GB, used: Math.round(8.67 * GB), available: Math.round(7.33 * GB) },
    network: { down: 1240000, up: 186000, totalDown: Math.round(2.1 * GB), totalUp: Math.round(0.7 * GB) },
  };
  const SAMPLE = {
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

  // what a widget reads from the internet or the PC goes through the workshop to FullWidget, which
  // answers as for the installed widget on the desktop (what it declared and the user allowed): the
  // weather shows the weather here, the PC its own figures, not an empty card
  const FROM_APP = ["net.fetch", "system.info", "system.adapters", "shell.info", "recycle.query"];
  const asked = new Map();
  let askN = 0;
  const askApp = (widget, method) => (p) => new Promise((resolve, reject) => {
    const id = ++askN;
    asked.set(id, { resolve, reject });
    post({ m: "call", id, widget, method, p });
    setTimeout(() => { if (asked.delete(id)) reject(new Error("timed out")); }, 30000);
  });

  window.addEventListener("message", (e) => {
    if (e.origin !== PARENT || e.source !== parent) return;
    const m = e.data || {};
    if (m.ev === "show" && m.d) show(m.d);
    else if (m.ev === "fetched" && asked.has(m.id)) {
      const a = asked.get(m.id);
      asked.delete(m.id);
      if (m.e) a.reject(new Error(m.e)); else a.resolve(m.r);
    }
  });

  /** The work area as big as the frame lets it be, in the middle; handles and labels stay their size. */
  function fit() {
    if (!D) return;
    const pad = 28, W = D.area.w, H = D.area.h;
    k = Math.max(0.05, Math.min((innerWidth - pad * 2) / W, (innerHeight - pad * 2) / H));
    ox = Math.round((innerWidth - W * k) / 2);
    oy = Math.round((innerHeight - H * k) / 2);
    Object.assign(screen.style, { width: W + "px", height: H + "px", transform: `translate(${ox}px, ${oy}px) scale(${k})` });
    screen.style.setProperty("--inv", String(1 / k));
    for (const c of cards.values()) c.el.classList.toggle("below", c.it.y < 34 / k);
    post({ m: "fit", k, ox, oy });
  }
  addEventListener("resize", fit);

  function show(d) {
    const resized = !D || D.area.w !== d.area.w || D.area.h !== d.area.h;
    D = d;
    document.documentElement.lang = d.locale || "zh-TW";
    screen.style.backgroundImage = d.picture ? `url("${d.picture}")` : "";
    screen.classList.toggle("bare", !d.picture);
    note.textContent = d.picture ? "" : d.words.bare;
    if (resized) fit();
    const keys = new Set(d.cards.map((c) => c.key));
    for (const [key, c] of cards) if (!keys.has(key)) { c.el.remove(); cards.delete(key); }
    d.cards.forEach((it, i) => {
      let c = cards.get(it.key);
      if (!c) c = add(it);
      // the one being dragged stays where the pointer has it
      if (act && act.c === c) return;
      update(c, it, i);
    });
    empty.hidden = d.cards.length > 0;
    empty.textContent = d.words.empty;
    select(d.sel, false);
  }

  function add(it) {
    const el = document.createElement("div");
    el.className = "card";
    el.dataset.key = it.key;
    el.innerHTML = `<div class="body"></div><div class="hit"></div><div class="tag"><b></b><span class="num"></span></div>` +
      ["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((h) => `<i class="h ${h}" data-h="${h}"></i>`).join("");
    box.append(el);
    const c = { el, it, sig: null, theme: null, handle: null, n: 0 };
    cards.set(it.key, c);
    return c;
  }

  function update(c, it, i) {
    c.it = it;
    place(c, it);
    c.el.style.zIndex = String(i + 1);
    c.el.classList.toggle("fixed", !it.resizable);
    c.el.querySelector(".tag b").textContent = it.name;
    const theme = it.theme || D.theme;
    const sig = JSON.stringify([it.folder, it.settings, it.look, it.css]);
    if (sig !== c.sig) { c.sig = sig; mount(c, it, theme); }
    else if (c.handle && JSON.stringify(theme) !== c.theme) { c.theme = JSON.stringify(theme); c.handle.setTheme(theme); }
  }

  function place(c, r) {
    Object.assign(c.el.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px" });
    c.el.querySelector(".tag span").textContent = `${Math.round(r.w)} × ${Math.round(r.h)}`;
    c.el.classList.toggle("below", r.y < 34 / k);
  }

  /** The widget in its card: installed, it runs; not, its name stands in for it. */
  async function mount(c, it, theme) {
    const n = ++c.n;
    const body = c.el.querySelector(".body");
    body.innerHTML = "";
    c.handle = null;
    c.theme = JSON.stringify(theme);
    if (!it.folder) { body.innerHTML = `<div class="ghost"><b>${esc(it.name)}</b><small>${esc(D.words.missing)}</small></div>`; return; }
    const frame = document.createElement("iframe");
    frame.setAttribute("allowtransparency", "true");
    frame.tabIndex = -1;
    body.append(frame);
    try {
      const handle = await window.FWHost.mount(frame, {
        folder: it.folder, root: location.origin + "/", locale: D.locale, theme, settings: it.settings || {},
        size: { width: it.w, height: it.h }, storage: {}, look: it.look || {}, css: it.css || "", calls: { ...SAMPLE, ...Object.fromEntries(FROM_APP.map((x) => [x, askApp(it.folder, x)])) },
      });
      if (n !== c.n) return;
      c.handle = handle;
      // the theme changed while it started
      const now = c.it.theme || D.theme;
      if (JSON.stringify(now) !== c.theme) { c.theme = JSON.stringify(now); handle.setTheme(now); }
    } catch (e) {
      console.warn("stage: " + it.folder + ": " + e.message);
      if (n === c.n) body.innerHTML = `<div class="ghost"><b>${esc(it.name)}</b></div>`;
    }
  }

  function select(key, tell) {
    key = key && cards.has(key) ? key : null;
    sel = key;
    for (const [kk, c] of cards) c.el.classList.toggle("sel", kk === key);
    if (tell) post({ m: "select", key });
  }

  // ── dragging and resizing, lined up as arrange mode does it (Ctrl: not lined up) ──

  screen.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !D) return;
    const el = e.target.closest(".card");
    if (!el) { select(null, true); return; }
    const c = cards.get(el.dataset.key);
    if (!c) return;
    e.preventDefault();
    window.focus(); // for the arrow keys and Delete (the default that would have focused it is stopped)
    select(el.dataset.key, true);
    const mode = e.target.dataset.h || "move";
    if (mode !== "move" && !c.it.resizable) return;
    act = { c, mode, sx: e.clientX, sy: e.clientY, r0: { x: c.it.x, y: c.it.y, w: c.it.w, h: c.it.h }, r: null, moved: false, sent: 0 };
    el.setPointerCapture(e.pointerId);
    el.classList.add("active");
    document.body.classList.add(mode === "move" ? "moving" : "sizing-" + mode);
  });

  addEventListener("pointermove", (e) => {
    if (!act) return;
    if (!act.moved && Math.hypot(e.clientX - act.sx, e.clientY - act.sy) < 3) return;
    act.moved = true;
    const dx = (e.clientX - act.sx) / k, dy = (e.clientY - act.sy) / k;
    const it = act.c.it, W = D.area.w, H = D.area.h, m = act.mode, r0 = act.r0;
    const r = { ...r0 };
    if (m === "move") {
      r.x = clamp(r0.x + dx, 0, W - r.w);
      r.y = clamp(r0.y + dy, 0, H - r.h);
    } else {
      if (m.includes("e")) r.w = clamp(r0.w + dx, it.min[0], Math.min(it.max[0], W - r0.x));
      if (m.includes("s")) r.h = clamp(r0.h + dy, it.min[1], Math.min(it.max[1], H - r0.y));
      if (m.includes("w")) { const w = clamp(r0.w - dx, it.min[0], Math.min(it.max[0], r0.x + r0.w)); r.x = r0.x + r0.w - w; r.w = w; }
      if (m.includes("n")) { const h = clamp(r0.h - dy, it.min[1], Math.min(it.max[1], r0.y + r0.h)); r.y = r0.y + r0.h - h; r.h = h; }
    }
    drawGuides(e.ctrlKey ? [] : snap(r, m, it));
    act.r = r;
    place(act.c, r);
    // the workshop's numbers follow, a few times a second
    const now = performance.now();
    if (now - act.sent > 60) { act.sent = now; post({ m: "move", key: it.key, r, done: false }); }
  });

  function end() {
    if (!act) return;
    const a = act;
    act = null;
    a.c.el.classList.remove("active");
    document.body.className = "";
    drawGuides([]);
    if (a.moved && a.r) {
      a.c.it = { ...a.c.it, ...a.r };
      post({ m: "move", key: a.c.it.key, r: a.r, done: true });
    }
  }
  addEventListener("pointerup", end);
  addEventListener("pointercancel", end);

  /** Pulls r onto a line nearby: the screen's edges one gap in and its middle, the other widgets'
      edges and middles, and one gap from them. Only the edges being dragged, when resizing.
      Returns the lines it went to, to draw. */
  function snap(r, mode, it) {
    const reach = 7 / k, W = D.area.w, H = D.area.h, GAP = Number.isFinite(D.gap) ? D.gap : 12; // 設定 → 組件間距
    const others = [...cards.values()].map((c) => c.it).filter((o) => o.key !== it.key);
    const axis = (lo, size, full, hx, mid) => {
      // where each side of r may go: [its start, its end, its middle]
      const starts = [GAP], ends = [full - GAP], mids = [full / 2];
      for (const o of others) {
        const os = hx ? o.x : o.y, oz = hx ? o.w : o.h;
        starts.push(os, os + oz + GAP, os + oz);
        ends.push(os + oz, os - GAP, os);
        mids.push(os + oz / 2);
      }
      return { starts, ends, mids };
    };
    const best = (list, at) => list.reduce((b, v) => Math.abs(v - at) < Math.abs(b - at) ? v : b, Infinity);
    const lines = [];
    for (const hx of [true, false]) {
      const pos = hx ? "x" : "y", len = hx ? "w" : "h";
      const { starts, ends, mids } = axis(r[pos], r[len], hx ? W : H, hx, null);
      const lo = hx ? "w" : "n", hi = hx ? "e" : "s";
      const min = it.min[hx ? 0 : 1], max = it.max[hx ? 0 : 1];
      if (mode === "move") {
        const cand = [[best(starts, r[pos]), r[pos], 0], [best(ends, r[pos] + r[len]), r[pos] + r[len], 1], [best(mids, r[pos] + r[len] / 2), r[pos] + r[len] / 2, 2]]
          .filter(([v, at]) => Math.abs(v - at) < reach).sort((a, b) => Math.abs(a[0] - a[1]) - Math.abs(b[0] - b[1]));
        if (cand.length) {
          const [v, at] = cand[0];
          r[pos] = clamp(r[pos] + v - at, 0, (hx ? W : H) - r[len]);
          lines.push({ hx, v });
        }
      } else {
        if (mode.includes(hi)) {
          const v = best(ends, r[pos] + r[len]);
          if (Math.abs(v - (r[pos] + r[len])) < reach && v - r[pos] >= min && v - r[pos] <= max) { r[len] = v - r[pos]; lines.push({ hx, v }); }
        }
        if (mode.includes(lo)) {
          const v = best(starts, r[pos]), end = r[pos] + r[len];
          if (Math.abs(v - r[pos]) < reach && end - v >= min && end - v <= max && v >= 0) { r[pos] = v; r[len] = end - v; lines.push({ hx, v }); }
        }
      }
    }
    return lines;
  }

  function drawGuides(lines) {
    guides.innerHTML = lines.map((l) => `<i class="${l.hx ? "gx" : "gy"}" style="${l.hx ? "left" : "top"}:${l.v}px"></i>`).join("");
  }

  // the keyboard: arrows nudge the one picked (Shift: ten at a time), Delete takes it away
  addEventListener("keydown", (e) => {
    if (!sel || !D || act) return;
    const c = cards.get(sel);
    if (!c) return;
    const step = e.shiftKey ? 10 : 1;
    const mv = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (mv) {
      e.preventDefault();
      const r = { x: clamp(c.it.x + mv[0], 0, D.area.w - c.it.w), y: clamp(c.it.y + mv[1], 0, D.area.h - c.it.h), w: c.it.w, h: c.it.h };
      c.it = { ...c.it, ...r };
      place(c, r);
      post({ m: "move", key: sel, r, done: true });
    } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); post({ m: "remove", key: sel }); }
    else if (e.key === "Escape") select(null, true);
  });

  post({ m: "ready" });
})();
