/* FullWidget 2.0, launched as a product (Simplified Chinese, 65.6 s). 150 BPM: beat 0.4 s, bar 1.6 s.
   Second cut, after "not lively enough". The motion now works the way Google's Gemini film does:
   letters are things (they drop and squash on the line, blow apart and come back as the next line,
   ride a wave, are drawn into a shape, fall away), everything arrives on a spring and goes a little
   too far before it settles, one picture turns into the next instead of fading out, and the camera
   is never quite still.
     0     hook: widgets circle 想要一个只属于你的桌面？ → the letters re-form: 以前，你得会写{代码} → the braces
           snap shut and it all falls → 现在 → 只要一句话 rides a wave into the prompt → into its light
     8.0   FullWidget slides past; the logo's pieces drop in and squash; FullWidget 2.0 holds a second
     12.8  wishes swirl into 说出你想要的 → the prompt → the prompt grows into the workshop; 指哪，改哪
     22.4  the widget jumps out of the window, the window falls: 不止一个组件 → 而是一整套桌面
     25.5  through 桌面 into the night desk: it reads the wallpaper, takes a colour off the moon, throws the widgets in
     37.1  the wall of desks, cards turning over; one taken; a theme of your own, rippling over live widgets
     48.0  还不止这些 — the page turns → dark: the market as a ring; 免费 开源 不收集任何数据 slam in
     56.3  the words run round the ring of light → 现在，轮到你了 → 你想要什么样的桌面？ → the logo bursts out of it
     64.5  a group photo: one thing from each part flies back in round the name; the address
   Times are script time: the film skips 32.0–36.8 of it (see CUT_AT), so from there on the film runs
   4.8 s earlier than the numbers here.
   Every picture is a function of t (engine.js); the desks' widgets are the real ones on a virtual
   clock (live.js), their themes switched for real. */
(function () {
  "use strict";
  const { W, H, clamp, lerp, ease, prog, keys, style, el, typed } = E;
  const stage = document.getElementById("stage");
  // "The night desk drags": the film skips script time 32.0–36.8, three bars at 150 BPM, so the music
  // (launch-2.0-music.mjs) makes the very same cut. Everything below is written in script time; render()
  // and sync() turn the film's time into it. Whatever is still on screen across the cut must look the
  // same on both sides of it (the desk uses filmOf() for its slow push, its widgets run on film time).
  const CUT_AT = 32.0, CUT = 4.8, SCRIPT_END = 70.4;
  const DURATION = SCRIPT_END - CUT;
  const scriptOf = (tf) => (tf < CUT_AT ? tf : tf + CUT);
  const filmOf = (ts) => (ts < CUT_AT ? ts : ts - CUT);
  const TAU = Math.PI * 2;
  const px = (v) => `${v.toFixed(2)}px`;
  const f4 = (v) => v.toFixed(4);
  const bump = (p) => Math.sin(Math.PI * clamp(p));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const COLORS = ["#4cc9f0", "#9b5de5", "#ffd166", "#06d6a0"];

  // ───────────────────────── motion ─────────────────────────
  /** A spring let go u seconds ago, from 0 towards 1: f its frequency (Hz), z its damping (0.3 bouncy … 0.7 calm). */
  function spring(u, f = 2, z = 0.45) {
    if (u <= 0) return 0;
    const w = TAU * f, wd = w * Math.sqrt(1 - z * z);
    return 1 - Math.exp(-z * w * u) * (Math.cos(wd * u) + ((z * w) / wd) * Math.sin(wd * u));
  }
  /** A knock that rings out: 0, a swing, smaller swings, still. */
  const knock = (u, f = 2.5, d = 5) => (u <= 0 ? 0 : Math.sin(TAU * f * u) * Math.exp(-d * u));
  function rng(seed) {
    let s = Math.imul(seed + 1, 2654435761) >>> 0 || 1;
    return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
  }

  // ───────────────────────── building blocks ─────────────────────────
  const box = (parent, cls, x, y, w, h) => {
    const d = el("div", cls, parent);
    style(d, { left: px(x), top: px(y), ...(w != null ? { width: px(w) } : {}), ...(h != null ? { height: px(h) } : {}) });
    return d;
  };
  const vis = (node, on) => style(node, { display: on ? "" : "none" });
  /** Where a point of a node is inside an ancestor (offsets only, so transforms in flight don't count). */
  function loc(node, anc, fx = 0.5, fy = 0.5) {
    let x = node.offsetWidth * fx, y = node.offsetHeight * fy;
    for (let n = node; n && n !== anc; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    return [x, y];
  }
  /** A node's box on the stage, in stage pixels. */
  function srect(node) {
    const sr = stage.getBoundingClientRect(), k = sr.width / W, r = node.getBoundingClientRect();
    return { left: (r.left - sr.left) / k, right: (r.right - sr.left) / k, top: (r.top - sr.top) / k, bottom: (r.bottom - sr.top) / k };
  }
  function during(node, t, a, b, d = 0.3) {
    const o = prog(t, a, d, ease.out) * (1 - prog(t, b - d, d, ease.in));
    style(node, { opacity: o.toFixed(4), display: o > 0.001 ? "" : "none" });
    return o;
  }
  /** A box dropped from above: it lands, squashes, bounces once, settles. */
  function jelly(node, u, { h = 420, f = 2.4, z = 0.3, rot = 0, base = "" } = {}) {
    if (u < 0) { style(node, { opacity: "0" }); return; }
    const p = spring(u, f, z);
    let y = -h * (1 - p), sx = 1, sy = 1;
    if (y > 0) { const q = Math.min(0.5, (y / h) * 3); sy = 1 - q * 0.5; sx = 1 + q * 0.35; y = 0; }
    else { const v = Math.abs(spring(u + 0.01, f, z) - p) * h * 100; sy = 1 + Math.min(0.25, v / 8000); sx = 1 - Math.min(0.12, v / 15000); }
    style(node, { opacity: f4(clamp(u / 0.05)), transformOrigin: "50% 100%", transform: `${base}translateY(${px(y)}) rotate(${(rot * (1 - p)).toFixed(2)}deg) scale(${f4(sx)}, ${f4(sy)})` });
  }

  // motion blur: an SVG Gaussian blur along one axis, one filter per thing that moves fast
  const NS = "http://www.w3.org/2000/svg";
  const defs = document.createElementNS(NS, "svg");
  defs.setAttribute("width", "0"); defs.setAttribute("height", "0");
  style(defs, { position: "absolute" });
  stage.append(defs);
  let mbSeq = 0;
  function motionBlur(node) {
    const id = `mb${++mbSeq}`;
    const f = document.createElementNS(NS, "filter");
    f.setAttribute("id", id); f.setAttribute("x", "-20%"); f.setAttribute("y", "-20%"); f.setAttribute("width", "140%"); f.setAttribute("height", "140%");
    const g = document.createElementNS(NS, "feGaussianBlur");
    g.setAttribute("stdDeviation", "0 0");
    f.append(g); defs.append(f);
    let last = "";
    return (bx, by = 0) => {
      const on = bx > 0.4 || by > 0.4;
      const v = on ? `${bx.toFixed(1)} ${by.toFixed(1)}` : "";
      if (v !== last) { last = v; if (on) g.setAttribute("stdDeviation", v); }
      style(node, { filter: on ? `url(#${id})` : "none" });
    };
  }

  // ───────────────────────── the backdrop ─────────────────────────
  const bg = el("div", "bg", stage);
  el("div", "base", bg);
  const vivid = el("div", "vivid", bg);
  const blobs = COLORS.concat(["#ff8fb1"]).map((c) => {
    const b = el("div", "blob", bg);
    style(b, { background: `radial-gradient(closest-side, ${c}, transparent)` });
    return b;
  });
  const dark = el("div", "dark", bg);
  const rim = el("div", "rim", bg);
  style(rim, { background: "radial-gradient(55% 45% at 50% 115%, rgba(155,93,229,0.55), transparent 70%), radial-gradient(40% 35% at 0% 0%, rgba(76,201,240,0.18), transparent 70%), radial-gradient(40% 35% at 100% 0%, rgba(255,143,177,0.14), transparent 70%)" });
  const BLOB = [[0.18, 0.2, 0.31, 0], [0.82, 0.25, 0.23, 1.3], [0.7, 0.85, 0.27, 2.1], [0.2, 0.82, 0.19, 3.7], [0.5, 0.5, 0.17, 5.1]];
  const bloom = el("div", "layer", bg);
  style(bloom, { background: "radial-gradient(72% 95% at 50% 105%, #ffd166 0%, #ff8fb1 24%, #9b5de5 50%, #4f7df2 72%, rgba(76,201,240,0.6) 86%, transparent 100%)" });

  function renderBg(t, tf) {
    const vOn = keys(t, [[7.7, 0], [8.0, 1]]) * (t < 12.86 ? 1 : 0);
    const bOn = keys(t, [[7.7, 0], [8.0, 1], [12.4, 1], [12.85, 0]]);
    // the blue world closes like an iris into the middle of the screen
    const iris = t < 12.38 ? -1 : lerp(1250, 0, ease.in(clamp((t - 12.38) / 0.45)));
    const dOn = (t >= 48.05 && t < 57.6) || t >= 61.6 ? 1 : 0;
    const bl = keys(t, [[57.6, 0], [57.75, 1], [61.55, 1], [61.6, 0]]);
    style(vivid, { opacity: vOn.toFixed(4), clipPath: iris < 0 ? "none" : `circle(${px(iris)} at 50% 50%)` });
    style(dark, { opacity: String(dOn) });
    style(rim, { opacity: (dOn * (t < 60 ? 1 : 0.7)).toFixed(4) });
    style(bloom, { opacity: bl.toFixed(4), transform: `translateY(${px(lerp(420, 0, ease.out(clamp((t - 57.6) / 1.6))))}) scale(${lerp(1.02, 1.15, clamp((t - 57.6) / 4)).toFixed(4)})` });
    BLOB.forEach(([x, y, sp, ph], i) => {
      const k = tf * sp + ph; // the light keeps drifting through the cut
      const cx = (x + 0.08 * Math.sin(k) + 0.04 * Math.sin(k * 2.3)) * W, cy = (y + 0.07 * Math.cos(k * 1.1)) * H;
      const op = lerp(0.2, 0.85, bOn) * (1 - dOn) * (i === 4 ? 0.7 : 1);
      style(blobs[i], { transform: `translate(${px(cx)}, ${px(cy)}) scale(${(0.9 + 0.12 * Math.sin(k * 1.7)).toFixed(4)})`, opacity: op.toFixed(4) });
    });
  }

  // ───────────────────────── the camera ─────────────────────────
  // everything but the backdrop sits in one world that drifts a little, all the time. The whole frame
  // takes a knock only three times in the film (the name, the three hits, the logo's burst): knocks
  // on every landing read as the picture shaking (video-shotcraft's rule R4); landings squash instead
  const world = el("div", "layer", stage);
  const KICKS = [];
  const kick = (t, z = 0.02, shake = 0) => KICKS.push([t, z, shake]);
  function renderCam(t, tf) {
    let s = 1.03 + 0.005 * Math.sin(tf * 0.31), x = 6 * Math.sin(tf * 0.37 + 1), y = 4 * Math.sin(tf * 0.45 + 2), r = 0;
    for (const [a, z, sh] of KICKS) {
      const u = t - a;
      if (u < 0 || u > 1.6) continue;
      s += z * knock(u, 2.2, 5);
      if (sh) { const e = Math.exp(-u * 9); x += sh * Math.sin(u * 97) * e; y += sh * Math.cos(u * 83) * e; r += sh * 0.03 * Math.sin(u * 71) * e; }
    }
    style(world, { transform: `translate(${px(x)}, ${px(y)}) rotate(${r.toFixed(3)}deg) scale(${f4(s)})` });
  }

  const shots = [];
  function shot(t0, t1, build) {
    const root = el("div", "layer", world);
    style(root, { display: "none" });
    const s = { t0, t1, root, render: () => {} };
    Object.assign(s, build(root, s) || {});
    shots.push(s);
    return s;
  }

  // ───────────────────────── letters ─────────────────────────
  /**
   * A line of letters, each one free to move. segs: [text, at, kind]: kind "g" (the drifting
   * gradient), "w" (a hop runs along it once it's in), "gw" (both), "" (ink). A line builds word by
   * word and stays centred as it grows; what each letter does is up to the effects it's drawn with.
   */
  const LINES = [];
  function kt(parent, cls, y, segs) {
    const d = box(parent, `say ${cls || ""}`, 0, y);
    const inner = el("span", "inner", d);
    const C = [];
    const r = rng(LINES.length * 131 + 7);
    const S = segs.map(([text, at, kind = ""], si) => {
      const seg = el("span", "seg", inner);
      const chars = Array.from(text).map((ch, k) => {
        // a letter in the gradient carries it on an inner span: the outer one moves, the inner one never
        // does (a gradient clipped to text that is itself moved can drop out of a frame)
        const s = el("span", `ch${ch === " " ? " sp" : ""}${kind.includes("g") ? " hasg" : ""}`, seg);
        const gi = kind.includes("g") ? el("span", "gi", s) : null;
        (gi || s).textContent = ch;
        const c = { el: s, gi, ch, k, si, i: C.length, at, kind, hx: 0, hy: 0, w: 0, h: 0, rnd: [r(), r(), r(), r(), r(), r()] };
        C.push(c);
        return c;
      });
      return { seg, chars, at, kind, w: 0 };
    });
    const L = { d, inner, S, C };
    LINES.push(L);
    return L;
  }
  function measureLines() {
    for (const L of LINES) {
      for (const s of L.S) s.w = s.seg.offsetWidth;
      for (const c of L.C) { const r = srect(c.el); c.hx = (r.left + r.right) / 2; c.hy = (r.top + r.bottom) / 2; c.w = r.right - r.left; c.h = r.bottom - r.top; }
    }
  }
  const PERSP = 1400;
  /** Draws a line at t: each letter through the effects in turn, the line sliding to stay centred. */
  function draw(L, t, effects, { build = true } = {}) {
    let shift = 0;
    if (build) for (const s of L.S) shift += (s.w / 2) * (1 - spring(t - s.at, 1.9, 0.62));
    style(L.inner, { transform: Math.abs(shift) > 0.05 ? `translateX(${px(shift)})` : "none" });
    for (const c of L.C) {
      const st = { x: 0, y: 0, z: 0, r: 0, rx: 0, ry: 0, s: 1, sx: 1, sy: 1, o: 1, b: 0, oy: 50 };
      for (const f of effects) if (f) f(c, st);
      paint(c, st);
    }
  }
  function paint(c, st) {
    if (st.o <= 0.002) { style(c.el, { opacity: "0" }); return; }
    let x = st.x, y = st.y, s = st.s;
    if (st.z) { // seen through a lens at the middle of the screen
      const k = PERSP / Math.max(80, PERSP - st.z);
      x = (c.hx + x - W / 2) * k + W / 2 - c.hx;
      y = (c.hy + y - H / 2) * k + H / 2 - c.hy;
      s *= k;
    }
    let tr = `translate(${px(x)}, ${px(y)})`;
    if (st.r) tr += ` rotate(${st.r.toFixed(2)}deg)`;
    if (st.rx || st.ry) tr += ` perspective(600px) rotateX(${st.rx.toFixed(2)}deg) rotateY(${st.ry.toFixed(2)}deg)`;
    const kx = s * st.sx, ky = s * st.sy;
    if (Math.abs(kx - 1) > 1e-4 || Math.abs(ky - 1) > 1e-4) tr += ` scale(${f4(kx)}, ${f4(ky)})`;
    style(c.el, { opacity: f4(clamp(st.o)), transform: tr, filter: st.b > 0.4 ? `blur(${st.b.toFixed(1)}px)` : "none", transformOrigin: `50% ${st.oy}%` });
  }
  /** After a "w" word is in, a hop runs along it. */
  function hop(c, st, t) {
    if (!c.kind.includes("w")) return;
    const u = t - (c.at + 0.3 + c.k * 0.07);
    if (u < 0 || u > 0.5) return;
    const p = u / 0.5;
    st.y -= c.h * 0.34 * Math.sin(Math.PI * p);
    st.r += 9 * Math.sin(TAU * p) * (c.k % 2 ? 1 : -1);
  }
  const startOf = (c, stagger) => c.at + c.k * stagger;
  const only = (si, f) => f && ((c, st) => { if (c.si === si) f(c, st); });
  const FX = {
    /** Dropped in from above: lands on the line, squashes, bounces once, settles. */
    drop: (t, { stagger = 0.035, h = 240, f = 2.3, z = 0.33 } = {}) => (c, st) => {
      const u = t - startOf(c, stagger);
      if (u < 0) { st.o = 0; return; }
      const p = spring(u, f, z), y = -h * (1 - p);
      if (y > 0) { const q = Math.min(0.42, y / h); st.sy *= 1 - q * 0.85; st.sx *= 1 + q * 0.5; st.y += y * 0.12; }
      else { st.y += y; const v = Math.abs(spring(u + 0.01, f, z) - p) * h * 100; st.sy *= 1 + Math.min(0.22, v / 9000); st.sx *= 1 - Math.min(0.1, v / 16000); }
      st.oy = 92;
      st.o *= clamp(u / 0.06);
      hop(c, st, t);
    },
    /** Out of nothing, a little too big, then right. */
    pop: (t, { stagger = 0.03, f = 2.6, z = 0.4, rot = 16 } = {}) => (c, st) => {
      const u = t - startOf(c, stagger);
      if (u < 0) { st.o = 0; return; }
      const p = spring(u, f, z);
      st.s *= Math.max(0, p);
      st.r += rot * (c.rnd[0] > 0.5 ? 1 : -1) * (1 - p);
      st.o *= clamp(u / 0.05);
      hop(c, st, t);
    },
    /** Out of focus and a little low, into focus: for the quieter lines. */
    rise: (t, { stagger = 0.022, dy = 46, blur = 18, f = 1.8, z = 0.6 } = {}) => (c, st) => {
      const u = t - startOf(c, stagger);
      if (u < 0) { st.o = 0; return; }
      st.y += dy * (1 - spring(u, f, z));
      st.b += blur * clamp(1 - u / 0.4);
      st.o *= clamp(u / 0.22);
      hop(c, st, t);
    },
    /** Punched in: big and blurred, past its size, back. */
    punch: (t, { stagger = 0.05, from = 1.7, f = 2.2, z = 0.55, blur = 26 } = {}) => (c, st) => {
      const u = t - startOf(c, stagger);
      if (u < 0) { st.o = 0; return; }
      st.s *= 1 + (from - 1) * (1 - spring(u, f, z));
      st.b += blur * clamp(1 - u / 0.22);
      st.o *= clamp(u / 0.07);
    },
    /** Comes back together from wherever c.from says (another line, a swirl, sparks). */
    fly: (t, at, { f = 2.0, z = 0.6 } = {}) => (c, st) => {
      const F = c.from;
      if (!F) return;
      const u = t - (at + F.delay);
      if (u < 0) { st.o = 0; return; }
      const p = spring(u, f, z), q = 1 - p;
      st.x += F.x * q; st.y += F.y * q - (F.arc || 0) * Math.sin(Math.PI * clamp(p)); st.z += (F.z || 0) * q; st.r += (F.r || 0) * q;
      if (F.s) st.s *= lerp(F.s, 1, clamp(p));
      const sp = (Math.hypot(F.x, F.y) * Math.abs(spring(u + 0.012, f, z) - p)) / 0.012;
      st.b += Math.min(12, sp / 450) + Math.max(0, ((F.z || 0) * q) / 90);
      st.o *= F.shared ? 1 : clamp(u / 0.18);
    },
    /** Blown apart: every letter off on its own line towards the camera, spinning, blurred by its speed. */
    scatter: (t, at, { stagger = 0.01, power = 1 } = {}) => (c, st) => {
      const u = t - (at + c.i * stagger);
      if (u <= 0) return;
      if (c.taken) { st.o = 0; return; }
      const R = c.rnd, p = u * 0.7 + u * u * 2.4;
      st.x += ((R[0] - 0.5) * 1500 + (c.hx - W / 2) * 0.9) * p * power;
      st.y += ((R[1] - 0.5) * 1000 + (c.hy - H / 2) * 0.6) * p * power;
      st.z += (250 + R[2] * 900) * p;
      st.r += (R[3] - 0.5) * 500 * p;
      st.rx += (R[4] - 0.5) * 220 * p;
      st.b += Math.min(18, 26 * p);
      st.o *= 1 - clamp((u - 0.12) / 0.3);
    },
    /** Let go: each letter falls under gravity, turning a little. */
    fall: (t, at, { stagger = 0.025, g = 5200 } = {}) => (c, st) => {
      const u = t - (at + c.i * stagger + c.rnd[0] * 0.06);
      if (u <= 0) return;
      st.y += 0.5 * g * u * u - 160 * u;
      st.x += (c.rnd[1] - 0.5) * 260 * u;
      st.r += (c.rnd[2] - 0.5) * 300 * u;
      st.o *= 1 - clamp((u - 0.3) / 0.2);
    },
    /** Drawn into a point, faster and faster, smaller. */
    suck: (t, at, [tx, ty], { stagger = 0.018, dur = 0.38 } = {}) => (c, st) => {
      const u = t - (at + c.i * stagger);
      if (u <= 0) return;
      const p = ease.in(clamp(u / dur));
      st.x += (tx - c.hx) * p; st.y += (ty - c.hy) * p - 120 * Math.sin(Math.PI * p) * (c.rnd[0] - 0.5);
      st.s *= 1 - 0.85 * p; st.r += (c.rnd[1] - 0.5) * 360 * p;
      st.b += 8 * p;
      st.o *= 1 - clamp((p - 0.85) / 0.15);
    },
    /** The quiet way out: lift, blur, fade. */
    lift: (t, at, { dur = 0.3 } = {}) => (c, st) => { const p = prog(t, at, dur, ease.in); st.y -= 22 * p; st.b += 6 * p; st.o *= 1 - p; },
  };
  /** B takes over from A: letters the two lines share travel straight across (on an arc), the rest
      of A is blown apart (scatter) and the rest of B comes in from all round (fly). */
  function pair(A, B, { seed = 1, spread = 1 } = {}) {
    const r = rng(seed);
    for (const c of B.C) {
      const m = c.ch.trim() ? A.C.find((a) => !a.taken && a.ch === c.ch) : null;
      if (m) { m.taken = true; c.from = { x: m.hx - c.hx, y: m.hy - c.hy, arc: 90 + r() * 80, s: m.h / c.h, delay: 0, shared: true }; }
      else c.from = { x: (r() - 0.5) * 1700 * spread, y: (r() - 0.5) * 900 * spread, z: 200 + r() * 700, r: (r() - 0.5) * 320, delay: 0.04 + r() * 0.18 };
    }
  }

  /** The gradient across each run of "g" letters, one gradient per run, drifting slowly. */
  const GRUNS = [];
  function fixGradients() {
    for (const L of LINES) {
      let run = [];
      const flush = () => {
        if (!run.length) return;
        const x0 = run[0].offsetLeft, x1 = run[run.length - 1].offsetLeft + run[run.length - 1].offsetWidth;
        GRUNS.push({ spans: run.map((s) => [s, s.offsetLeft - x0]), w: x1 - x0 });
        run = [];
      };
      for (const c of L.C) { if (c.gi) run.push(c.gi); else flush(); }
      flush();
    }
  }
  function renderGradients(t) {
    for (const r of GRUNS) {
      const drift = ((t * 0.18) % 1) * r.w;
      for (const [s, off] of r.spans) style(s, { backgroundImage: "var(--grad2)", backgroundSize: `${(r.w * 2).toFixed(1)}px 100%`, backgroundPosition: `${(-off - drift).toFixed(1)}px 0` });
    }
  }

  // ───────────────────────── the cursor ─────────────────────────
  const top = el("div", "layer", world);
  style(top, { zIndex: "50" });
  const grain = el("div", "grain", stage);
  style(grain, { zIndex: "60" });
  const cursor = el("div", "cursor", top, `<svg viewBox="0 0 24 24" width="46" height="46"><path d="M4 2.5v17.2l4.6-4.3 2.9 6.6 2.9-1.3-2.9-6.5h6.3z" fill="#fff" stroke="#111316" stroke-width="1.4" stroke-linejoin="round"/></svg>`);
  const ripple = el("div", "ripple", top);
  const CURSOR = [];
  const CLICKS = [];
  function path(points, clicks = [], { fadeIn = 0.2, fadeOut = 0.25, down = [] } = {}) {
    const t0 = points[0][0], t1 = points[points.length - 1][0];
    CURSOR.push([t0, t1 + fadeOut, (t) => ({
      p: keys(t, points.map(([a, p, e]) => [a, p, e || ease.inOut])),
      o: prog(t, t0, fadeIn, ease.out) * (1 - prog(t, t1, fadeOut, ease.in)),
      down: down.some(([a, b]) => t >= a && t < b),
    })]);
    CLICKS.push(...clicks);
  }
  function renderCursor(t) {
    let st = null;
    for (const [a, b, f] of CURSOR) if (t >= a && t < b) st = f(t);
    if (!st) { style(cursor, { opacity: "0" }); style(ripple, { opacity: "0" }); return; }
    let pr = 0;
    for (const c of CLICKS) pr = Math.max(pr, bump(prog(t, c - 0.05, 0.18, ease.linear)));
    style(cursor, { left: px(st.p[0]), top: px(st.p[1]), opacity: st.o.toFixed(4), transform: `scale(${(1 - 0.14 * Math.max(pr, st.down ? 1 : 0)).toFixed(4)})` });
    let rp = -1;
    for (const c of CLICKS) if (t >= c && t < c + 0.45) rp = (t - c) / 0.45;
    style(ripple, { left: px(st.p[0]), top: px(st.p[1]), opacity: rp < 0 ? "0" : (0.9 * (1 - rp) * st.o).toFixed(4), transform: `scale(${rp < 0 ? 0.3 : lerp(0.3, 1.2, ease.out(rp)).toFixed(4)})` });
  }
  /** A button pressed at `at`: in, and out a little too far. */
  const press = (t, at) => 1 - 0.08 * bump(prog(t, at - 0.04, 0.14, ease.linear)) + 0.04 * knock(t - at - 0.1, 3, 8);

  // ───────────────────────── the prompt ─────────────────────────
  const SEND = `<svg viewBox="0 0 24 24"><path d="M12 19V5M5.5 11.5L12 5l6.5 6.5" fill="none" stroke="#0c0d10" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  function prompt(parent, cx, cy, w, h, small) {
    const g = box(parent, "pillw", cx, cy);
    const aura = box(g, "aura", -w / 2 - 26, -h / 2 - 22, w + 52, h + 44);
    const pill = box(g, `pill${small ? " sm" : ""}`, -w / 2, -h / 2, w, h);
    const tx = el("div", "tx", pill);
    el("div", "go", pill, SEND);
    return {
      g, aura, pill, tx, w, h, cx, cy,
      text(t, ph, words, start, cps = 20) {
        const s = typed(words, t, start, cps);
        const blink = (t * 2.5) % 1 < 0.6;
        tx.innerHTML = s ? `${esc(s)}<span class="caret" style="opacity:${blink || s.length < words.length ? 1 : 0}"></span>` : `<span class="caret" style="opacity:${blink ? 1 : 0}"></span><span class="ph">${esc(ph)}</span>`;
      },
      glow(t, k) { style(aura, { opacity: k.toFixed(4), "--a": `${((t * 60) % 360).toFixed(1)}deg` }); },
      send: () => [cx + w / 2 - (small ? 42 : 68), cy],
    };
  }
  /** A prompt springing up from below, and flung away after it's sent. */
  function promptIn(P, t, a, z) {
    const u = t - a, p = spring(u, 1.7, 0.5), g = ease.in(clamp((t - z) / 0.35));
    const sq = knock(t - (z - 0.05), 3, 9);
    style(P.g, { display: u >= 0 && g < 1 ? "" : "none", opacity: f4(clamp(u / 0.1) * (1 - g)),
      transform: `translateY(${px(170 * (1 - p) + 260 * g)}) scale(${f4((1 + 0.03 * sq) * lerp(1, 0.85, g))}, ${f4((1 - 0.08 * sq) * lerp(1, 0.85, g))})` });
  }

  // ───────────────────────── widgets ─────────────────────────
  const LIVE = [];
  function live(parent, o, x, y, w, h, s = 1) {
    const wrap = box(parent, "lw", x, y, w * s, h * s);
    const d = box(wrap, "w", 0, 0, w, h);
    style(d, { transform: `scale(${s})`, transformOrigin: "0 0" });
    const frame = el("iframe", "", d);
    frame.setAttribute("scrolling", "no");
    const L = { o, el: wrap, box: d, frame, w: null, theme: null };
    LIVE.push(L);
    return L;
  }
  const pomo = (remaining) => ({ state: { phase: "focus", running: true, endsAt: Live.BASE + remaining, remaining, done: 2, day: "2026-11-03", count: 2 } });
  const NAT = { clock: [600, 300], flipclock: [640, 320], analogclock: [440, 440], weather: [640, 400], forecast: [720, 420], calendar: [600, 600], todo: [560, 600],
    notes: [520, 460], sysinfo: [600, 420], usage: [640, 360], media: [680, 272], countdown: [560, 360], pomodoro: [600, 340], netspeed: [600, 340], habits: [680, 380], progress: [600, 400], worldclock: [600, 400] };
  function wimg(parent, name, theme, x, y, w, cls = "wi") {
    const [nw, nh] = NAT[name];
    const i = el("img", cls, parent);
    // the clock at 9:41 (as in the other promo films) where there's a picture of it; the website's otherwise
    const at941 = name === "clock" && theme !== "type";
    i.src = at941 ? `assets/clock-0941.${theme}.zh-CN.png` : `../site/assets/widgets/${name}/${theme}.zh-CN.webp`;
    style(i, { left: px(x), top: px(y), width: px(w), height: px((w * nh) / nw), ...(at941 ? { borderRadius: px(w * 0.055) } : {}) });
    return i;
  }
  const WP = (n) => `../build/preview-photos/${n}.jpg`;
  const LOGO = [[4, 4, 18, 56, 7], [26, 4, 34, 18, 7], [26, 26, 20, 16, 7], [43, 43, 17, 17, 8.5]];
  function logo(parent, x, y) {
    const lg = box(parent, "lg", x, y);
    return LOGO.map(([a, b, w, h, r], i) => {
      const p = el("i", "", lg);
      style(p, { left: px(a * 3), top: px(b * 3), width: px(w * 3), height: px(h * 3), borderRadius: px(r * 3), background: COLORS[i] });
      return { p, cx: (a + w / 2) * 3, cy: (b + h / 2) * 3, lg };
    });
  }
  function burstRing(node, t, at, cx, cy, { from = 160, to = 1600, dur = 1.4, a = 0.9 } = {}) {
    const r = prog(t, at, dur, ease.out), rs = lerp(from, to, r);
    style(node, { display: t >= at && r < 1 ? "" : "none", left: px(cx - rs / 2), top: px(cy - rs / 2), width: px(rs), height: px(rs), opacity: f4((1 - r) * a) });
  }

  // ═════════════════════════ 0 – 8: the hook ═════════════════════════
  const ORBIT = [["weather", "paper", 250], ["clock", "instrument", 240], ["todo", "paper", 180], ["calendar", "instrument", 200], ["pomodoro", "type", 230], ["media", "paper", 270], ["notes", "instrument", 190], ["countdown", "paper", 220]];
  shot(0, 8.05, (root) => {
    // the widgets you could have, going round the question
    const icons = ORBIT.map(([n, th, w], i) => ({ im: wimg(root, n, th, 0, 0, w, "orb"), a0: (i / ORBIT.length) * TAU + 0.35, at: 0.75 + ((i * 3) % ORBIT.length) * 0.055 }));
    const A = kt(root, "", 470, [["想要", 0.4], ["一个", 0.6], ["只属于你", 0.8, "gw"], ["的桌面？", 1.2]]);
    style(A.d, { zIndex: "2" });
    const B = kt(root, "", 470, [["以前，", 2.0], ["你得会写", 2.0], ["代码", 2.0]]);
    // the braces move as a box; the gradient letter inside it doesn't (a gradient clipped to moving text can drop out of a frame)
    const bl = box(root, "bracew", 0, 372), br = box(root, "bracew", 0, 372);
    el("span", "brace", bl, "{"); el("span", "brace", br, "}");
    const caret = box(root, "kcaret", 0, 478);
    const C = kt(root, "xl", 280, [["现在", 4.4, "g"]]);
    const D = kt(root, "l", 540, [["只要", 5.2], ["一句话", 5.45, "g"]]);
    const P = prompt(root, W / 2, 610, 1180, 128);
    let bx = [0, 0], cx3 = [0, 0, 0];
    return {
      ready() {
        pair(A, B, { seed: 11 });
        for (const c of B.S[2].chars) c.from = null; // 代码 is typed, not carried over
        const a = srect(B.S[0].seg), b = srect(B.S[2].seg);
        bx = [a.left - 150, b.right + 30];
        style(bl, { left: px(bx[0]) }); style(br, { left: px(bx[1]) });
        const w = B.S[1].chars[3], d0 = B.S[2].chars[0], d1 = B.S[2].chars[1];
        cx3 = [w.hx + w.w / 2 + 4, d0.hx + d0.w / 2 + 4, d1.hx + d1.w / 2 + 4];
      },
      render(t) {
        icons.forEach((ic) => {
          const u = t - ic.at;
          const o = clamp(u / 0.08) * (1 - clamp((t - 2.12) / 0.22));
          if (u < 0 || o <= 0.001) { style(ic.im, { display: "none" }); return; }
          const th = ic.a0 + (t - 0.75) * 1.05;
          const go = ease.in(clamp((t - 1.85) / 0.5));            // and then off past the camera
          const ex = Math.cos(th) * 800 * (1 + 1.4 * go), ey = Math.sin(th) * 210 * (1 + 1.4 * go);
          const x = 960 + ex * 0.99 + ey * 0.14, y = 513 - ex * 0.14 + ey * 0.99;
          const d = (Math.sin(th) + 1) / 2;                       // 0 behind the words … 1 in front
          const k = lerp(0.5, 1.05, d) * Math.max(0, spring(u, 2.4, 0.42)) * (1 + 0.9 * go);
          style(ic.im, { display: "", zIndex: d > 0.5 ? "3" : "1", opacity: f4(o), transform: `translate(${px(x)}, ${px(y)}) translate(-50%, -50%) scale(${f4(k)})`,
            filter: `blur(${((1 - d) * 5 + go * 10).toFixed(1)}px) drop-shadow(0 18px 28px rgba(50, 40, 110, ${(0.1 + 0.18 * d).toFixed(2)}))` });
        });
        vis(A.d, t < 2.75);
        if (t < 2.75) draw(A, t, [FX.drop(t, { h: 200 }), t >= 2.0 && FX.scatter(t, 2.0)]);
        // 以前，你得会写{代码}: the letters re-form, 代码 is typed with one wrong key, the braces snap shut, it all falls
        vis(B.d, t >= 2.0 && t < 4.7);
        if (t >= 2.0 && t < 4.7) {
          const sq = t > 3.6 ? spring(t - 3.6, 2.8, 0.5) : 0;
          const glitch = t >= 3.05 && t < 3.3, m = B.S[2].chars[1];
          m.el.textContent = glitch ? "#" : "码"; m.el.classList.toggle("glitch", glitch);
          draw(B, t, [
            FX.fly(t, 2.0),
            (c, st) => { if (c.si !== 2) return; const u = t - (c.k ? 3.05 : 2.85); if (u < 0) st.o = 0; else st.s *= Math.max(0, spring(u, 3.2, 0.42)) * (1 + 0.25 * (c.k ? knock(t - 3.3, 4, 10) : 0)); },
            sq && ((c, st) => { st.x += (960 - c.hx) * 0.45 * sq; st.sx *= 1 - 0.35 * Math.min(1, sq); }),
            t >= 3.8 && FX.fall(t, 3.8, { stagger: 0.015 }),
          ], { build: false });
          const n = t < 2.85 ? 0 : t < 3.05 ? 1 : 2;
          const on = t >= 2.55 && t < 3.6 && ((t * 2.5) % 1 < 0.6 || (t > 2.8 && t < 3.35));
          style(caret, { display: on ? "" : "none", left: px(cx3[n]) });
        } else style(caret, { display: "none" });
        [bl, br].forEach((b, i) => {
          const u = t - (2.5 + i * 0.08);
          if (u < 0 || t > 4.7) { style(b, { display: "none" }); return; }
          const p = spring(u, 2.4, 0.42), sq = t > 3.6 ? spring(t - 3.6, 2.8, 0.5) : 0;
          const x = (960 - (bx[i] + 60)) * 0.42 * sq, uf = t - 3.8 - i * 0.05;
          let y = 0, r = (1 - p) * (i ? 35 : -35);
          if (uf > 0) { y = 0.5 * 5200 * uf * uf - 160 * uf; r += (i ? 1 : -1) * 140 * uf; }
          style(b, { display: "", opacity: f4(clamp(u / 0.08) * (1 - clamp((uf - 0.3) / 0.2))), transform: `translate(${px(x)}, ${px(y)}) rotate(${r.toFixed(2)}deg) scale(${f4(lerp(0.5, 1, p))})` });
        });
        // 现在, punched in; it makes room for 只要一句话, which rides a wave into the prompt
        vis(C.d, t >= 4.35 && t < 6.8);
        if (t >= 4.35 && t < 6.8) {
          const up = spring(t - 5.15, 1.8, 0.62);
          style(C.d, { transform: `translateY(${px(-70 * up)}) scale(${f4(lerp(1, 0.62, up))})` });
          draw(C, t, [FX.punch(t, { stagger: 0.09, from: 1.7 }), t >= 6.0 && FX.fall(t, 6.0, { stagger: 0.06 })], { build: false });
        }
        vis(D.d, t >= 5.15 && t < 6.9);
        if (t >= 5.15 && t < 6.9) {
          const wv = clamp((t - 6.0) / 0.22);
          draw(D, t, [FX.drop(t, { h: 220 }),
            t >= 6.0 && ((c, st) => { const ph = c.hx / 140 - (t - 6.0) * 11; st.y += 62 * wv * Math.sin(ph); st.r += 20 * wv * Math.cos(ph); st.ry += 35 * wv * Math.cos(ph * 0.7); }),
            t >= 6.22 && FX.suck(t, 6.22, [960, 610], { stagger: 0.035, dur: 0.3 })]);
        }
        // the prompt swings in from below, the letters land in it, and the camera flies into its light
        const pu = t - 6.05, pp = spring(pu, 1.5, 0.45);
        const zs = lerp(1, 16, ease.in(clamp((t - 7.35) / 0.65))), land = knock(t - 6.62, 3, 7);
        style(P.g, { display: pu >= 0 ? "" : "none", opacity: f4(clamp(pu / 0.1)),
          transform: `translate(${px(160 * (1 - pp))}, ${px(560 * (1 - pp))}) rotate(${((1 - pp) * -16).toFixed(2)}deg) scale(${f4(zs * (1 + 0.035 * land))}, ${f4(zs * (1 - 0.07 * land))})` });
        style(P.pill, { opacity: f4(1 - prog(t, 7.38, 0.24, ease.in)) });
        P.glow(t, lerp(0.5, 1, prog(t, 6.6, 0.7)));
        P.text(t, "说出你想要的桌面…", "", 99);
      },
    };
  });

  // ═════════════════════════ 8 – 12.8: FullWidget ═════════════════════════
  shot(7.95, 12.85, (root) => {
    const giant = box(root, "giant", 0, 150);
    const gch = Array.from("FullWidget").map((ch) => { const s = el("span", "gch", giant); s.textContent = ch; return s; });
    const mg = motionBlur(giant);
    const ringE = box(root, "ring", 0, 0, 0, 0);
    const pieces = logo(root, W / 2 - 96, 230);
    // the name is in by 11.45 and holds still for a second (the tagline is kept for the end: said once)
    const name = kt(root, "l light name", 480, [["FullWidget", 10.8], [" 2.0", 11.2]]);
    name.S[1].chars.forEach((c) => style(c.el, { textShadow: "0 0 34px rgba(255,255,255,0.85), 0 0 80px rgba(255,214,102,0.5)" }));
    let gw = 3600;
    return {
      ready() { gw = giant.offsetWidth; },
      render(t) {
        // the name, too big for the screen, rolls past like a wave
        const X = (u) => keys(u, [[8.0, 1980], [10.3, -gw - 80, ease.soft]]);
        const x = X(t), v = Math.abs(X(t + 1 / 60) - x);
        style(giant, { transform: `translateX(${px(x)})`, display: t < 10.35 ? "" : "none" });
        if (t < 10.35) gch.forEach((s, i) => style(s, { transform: `translateY(${px(36 * Math.sin(t * 5.5 - i * 0.75))}) rotate(${(4 * Math.cos(t * 5.5 - i * 0.75)).toFixed(2)}deg)` }));
        mg(Math.min(40, v * 0.55));
        // the logo, a piece at a time: each one drops, squashes, settles; at the end they're blown out of the middle
        pieces.forEach((pc, i) => {
          if (t >= 12.38) {
            const w = t - 12.38, p = w * 0.8 + w * w * 5;
            style(pc.p, { opacity: f4(1 - clamp((w - 0.18) / 0.2)), transformOrigin: "50% 50%",
              transform: `translate(${px((pc.cx - 96) * p * 6)}, ${px((pc.cy - 96) * p * 6)}) rotate(${((i % 2 ? 1 : -1) * 400 * p).toFixed(1)}deg) scale(${f4(1 + 2 * p)})` });
          } else jelly(pc.p, t - (10.0 + i * 0.2), { h: 380, rot: i % 2 ? 14 : -14 });
        });
        burstRing(ringE, t, 10.75, W / 2, 326);
        vis(name.d, t >= 10.75);
        if (t >= 10.75) draw(name, t, [only(0, FX.rise(t, { stagger: 0.035, dy: 70 })), only(1, FX.punch(t, { stagger: 0.05, from: 2.3 })), t >= 12.4 && FX.scatter(t, 12.4)]);
      },
    };
  });
  kick(8.0, 0.03, 8);

  // ═════════════════════════ 12.8 – 24: the AI workshop ═════════════════════════
  const REQ = "做一个 B 站粉丝数组件，涨粉的时候闪一下";
  const WIN = { x: 210, y: 120, w: 1500, h: 840 };
  // the camera on the window: tilted in 3D while the widget is made, straight while it's edited
  const winCam = (t) => ({
    s: keys(t, [[19.2, 1.0], [19.7, 1.32, ease.slide], [20.0, 1.32], [20.4, 1.18, ease.slide], [21.9, 1.18], [22.4, 1.0, ease.slide]]),
    tx: keys(t, [[19.2, 0], [19.7, 90, ease.slide], [20.0, 90], [20.4, -110, ease.slide], [21.9, -110], [22.4, 0, ease.slide]]),
    ty: keys(t, [[19.2, 0], [19.7, 60, ease.slide], [20.0, 60], [20.4, 40, ease.slide], [21.9, 40], [22.4, 0, ease.slide]]),
    ry: keys(t, [[16.6, 0], [17.5, -9, ease.slide], [18.7, -6, ease.linear], [19.45, 0, ease.slide]]),
    rx: keys(t, [[16.6, 0], [17.5, 5, ease.slide], [18.7, 3, ease.linear], [19.45, 0, ease.slide]]),
  });
  const winAt = (t, lx, ly) => { const c = winCam(t); return [WIN.x + WIN.w / 2 + (lx - WIN.w / 2) * c.s + c.tx, WIN.y + WIN.h / 2 + (ly - WIN.h / 2) * c.s + c.ty]; };
  const CARD = { x: 420 + (1080 - 560) / 2 - 150, y: 74 + (766 - 280) / 2 };
  const COUNT = { x: CARD.x + 34, y: CARD.y + 80, w: 440, h: 104 };
  const SIZE_END = 1 + (0.78 - 0.4) * 0.7; // how big the number is once it's been made bigger
  // the wishes people might have, drifting in depth before the line comes into focus
  const WISHES = [["课表：今天和明天的课", -620, -300, 0.9], ["汇率走势", 560, -330, 1.4], ["喝水提醒", -700, 230, 1.2], ["倒数日", 690, 260, 0.8],
    ["番茄钟", -260, -420, 1.8], ["今天的天气", 260, 400, 1.6], ["B 站粉丝数", 120, -200, 0.55], ["股票", -420, 420, 2.0], ["每日一句", 760, -60, 2.2], ["习惯打卡", -820, -40, 1.9]];
  const CARD_HTML = (count) => `<div class="hd"><i></i>B站粉丝</div><div class="count">${count}</div><div class="up">▲ 312 今天</div>
      <svg class="spark" viewBox="0 0 210 80"><defs><linearGradient id="sf${count ? 2 : 1}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7de2c4" stop-opacity=".35"/><stop offset="1" stop-color="#7de2c4" stop-opacity="0"/></linearGradient></defs>
      <path class="fill" d="M0 70 L30 62 L60 64 L90 50 L120 52 L150 34 L180 30 L210 12 L210 80 L0 80Z" fill="url(#sf${count ? 2 : 1})"/>
      <path class="ln" d="M0 70 L30 62 L60 64 L90 50 L120 52 L150 34 L180 30 L210 12" fill="none" stroke="#7de2c4" stroke-width="4" stroke-linejoin="round" stroke-linecap="round" pathLength="1" stroke-dasharray="1 1"/></svg>`;

  shot(12.8, 24.05, (root) => {
    const cloud = el("div", "layer", root);
    const wishes = WISHES.map(([s, x, y, z]) => { const d = box(cloud, "wish", 0, 0); d.textContent = s; return { d, x, y, z }; });
    const l1 = kt(root, "", 500, [["说出", 12.95], ["你想要的", 13.15, "g"]]);
    const P = prompt(root, W / 2, 540, 1320, 132);
    const persp = el("div", "persp", root);
    const rimw = box(persp, "rimw", WIN.x - 2, WIN.y - 2, WIN.w + 4, WIN.h + 4);
    const win = box(rimw, "win", 2, 2, WIN.w, WIN.h);
    const wc = el("div", "wc", win);
    wc.innerHTML = `
      <div class="top"><div class="dn"><i></i>B站粉丝数</div><div class="seg2"><b>免费模式</b><b class="on">API 模式</b></div><div class="grow"></div><div class="btn">投稿…</div><div class="btn pri">放上桌面</div></div>
      <div class="chat"><div class="me">${esc(REQ)}</div><div class="ai"></div></div>
      <div class="stagep"></div>
      <div class="side"><h4>文字</h4><div class="sel">.count</div>
        <div class="lab">颜色</div><div class="sw"><i style="background:#eef1f4"></i><i style="background:#7de2c4"></i><i style="background:#ff8fb1"></i><i style="background:#ffd166"></i><i style="background:#4cc9f0"></i></div>
        <div class="lab">字号 <span class="val">104 px</span></div><div class="slider"><u></u><b></b></div>
        <div class="lab">字重</div><div class="wt"><b>细</b><b class="on">常规</b><b>粗</b></div>
        <div class="lab">对齐</div><div class="wt"><b class="on">左</b><b>中</b><b>右</b></div>
      </div>`;
    const chat = win.querySelector(".chat"), me = win.querySelector(".me"), ai = win.querySelector(".ai"), side = win.querySelector(".side"), sws = [...side.querySelectorAll(".sw")[0].children];
    const val = side.querySelector(".val"), sl = side.querySelector(".slider"), slU = sl.querySelector("u"), slB = sl.querySelector("b"), putB = win.querySelector(".btn.pri");
    const AI = [["写好了 4 个文件", 17.0], ["检查过，没有错误", 17.5], ["粉丝变多时，数字会闪一下", 18.0]];
    const aiP = AI.map(([s]) => { const p = el("p", "", ai); p.innerHTML = `<b>✓</b><span>${esc(s)}</span>`; return p; });
    const card = box(wc, "bili", CARD.x, CARD.y);
    card.innerHTML = CARD_HTML("");
    const skel = [[34, 34, 160, 22], [34, 92, 380, 80], [34, 214, 200, 26], [330, 200, 196, 44]].map(([x, y, w, h]) => box(card, "skel", x, y, w, h));
    const count = card.querySelector(".count"), up = card.querySelector(".up"), sline = card.querySelector(".ln"), sfill = card.querySelector(".fill");
    // the number is an odometer: a column of digits per place, rolling
    count.innerHTML = Array.from("128,406").map((ch) => (ch === "," ? `<span class="cm">,</span>` : `<span class="dg"><span class="col">${"01234567890".split("").join("<br>")}</span></span>`)).join("");
    const cols = [...count.querySelectorAll(".col")], dgs = [...count.querySelectorAll(".dg")];
    const pick = box(wc, "pick", COUNT.x - 12, COUNT.y - 12, COUNT.w + 24, COUNT.h + 24);
    pick.innerHTML = "<span>.count</span>";
    const l2 = kt(root, "", 470, [["指哪，", 18.4], ["改哪", 18.62, "gw"]]);
    const fine = box(root, "fine", 64, 0);
    style(fine, { top: "auto" });
    fine.textContent = "演示画面：AI 用你自己选的服务，也可以免费复制给任何 AI；生成结果因模型而异";
    path([[15.3, [1500, 900]], [15.85, P.send(), ease.slide], [16.15, P.send()]], [16.0]);
    return {
      ready() {
        COUNT.w = count.offsetWidth; COUNT.h = count.offsetHeight;
        style(pick, { left: px(COUNT.x - 12), width: px(COUNT.w + 24) });
        const num = [COUNT.x + COUNT.w * 0.55, COUNT.y + COUNT.h * 0.55];
        const sw2 = loc(sws[2], win), put = loc(putB, win);
        const sl0 = loc(sl, win, 0.4, 0.5), sl1 = loc(sl, win, 0.78, 0.5);
        path([[19.25, [1450, 880]], [19.6, winAt(19.7, ...num), ease.slide], [20.05, winAt(20.05, ...num)],
          [20.55, winAt(20.6, ...sw2), ease.slide], [20.95, winAt(20.95, ...sw2)],
          [21.2, winAt(21.2, ...sl0), ease.slide], [21.75, winAt(21.75, ...sl1), ease.inOut],
          [22.2, winAt(22.3, ...put), ease.slide], [22.55, winAt(22.55, ...put)]],
        [19.75, 20.8, 22.4], { down: [[21.2, 21.75]] });
        // the wishes' swirl ends where 说出你想要的 begins: its letters come out of it
        const r = rng(5);
        for (const c of l1.C) { const a = r() * TAU, d = 260 + r() * 420; c.from = { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.6, z: -300 + r() * 900, r: (r() - 0.5) * 260, delay: c.i * 0.04 }; }
      },
      render(t) {
        // the wishes drift towards the camera out of focus, then swirl into the middle
        const co = prog(t, 12.8, 0.3) * (1 - prog(t, 13.55, 0.25, ease.in));
        style(cloud, { display: co > 0.001 ? "" : "none", opacity: co.toFixed(4) });
        if (co > 0.001) wishes.forEach((w, i) => {
          const z = w.z - (t - 12.8) * 0.9;
          const k = 1 / Math.max(0.35, z);
          const pull = ease.in(clamp((t - 13.1) / 0.55));
          const a = pull * 2.6 * (i % 2 ? 1 : -1) * 0.6 + pull * 1.6;
          const bx = w.x * k * 0.75 * (1 - pull), by = w.y * k * 0.75 * (1 - pull);
          const x = W / 2 + bx * Math.cos(a) - by * Math.sin(a), y = H / 2 + bx * Math.sin(a) + by * Math.cos(a) + 10 * Math.sin(t * 3 + i);
          style(w.d, { transform: `translate(${px(x)}, ${px(y)}) translate(-50%, -50%) rotate(${(6 * Math.sin(t * 2 + i) + a * 40).toFixed(2)}deg) scale(${(k * 0.8 * (1 - 0.6 * pull)).toFixed(4)})`, filter: `blur(${Math.min(18, Math.abs(z - 1) * 9 + pull * 8).toFixed(2)}px)`, opacity: clamp(1.4 - Math.abs(z - 1)).toFixed(4) });
        });
        // 说出你想要的 comes out of the swirl, then shrinks into the prompt as its placeholder
        vis(l1.d, t < 14.2);
        if (t < 14.2) {
          draw(l1, t, [FX.fly(t, 12.95, { f: 1.6, z: 0.62 })], { build: false });
          const m = prog(t, 13.65, 0.4, ease.inOut);
          style(l1.d, { transform: `translate(${px(-470 * m)}, ${px(-2 * m)}) scale(${lerp(1, 0.58, m).toFixed(4)})`, opacity: (1 - prog(t, 13.95, 0.2)).toFixed(4) });
        }
        const pin = spring(t - 13.7, 2.2, 0.5), press1 = press(t, 16.0);
        style(P.g, { display: t >= 13.65 && t < 16.2 ? "" : "none", opacity: f4(clamp((t - 13.7) / 0.15) * (1 - prog(t, 16.05, 0.12))), transform: `scale(${f4(lerp(0.6, 1, pin) * (2 - press1))}, ${f4(lerp(0.6, 1, pin) * press1)})` });
        P.glow(t, 0.85);
        P.text(t, "说出你想要的组件…", REQ, 14.25, 20);
        // sent: the prompt grows into the workshop's window, on a spring
        const mp = spring(t - 16.05, 1.45, 0.58);
        const ww = lerp(1320, WIN.w, mp), hh = lerp(132, WIN.h, mp), rr = lerp(66, 26, clamp(mp));
        const c = winCam(t);
        const fall = Math.max(0, t - 22.9);
        const wo = clamp((t - 16.0) / 0.08) * (1 - clamp((fall - 0.35) / 0.3));
        const dim = bump(prog(t, 18.35, 0.95, ease.linear));
        style(rimw, { display: t >= 16.0 && wo > 0.001 ? "" : "none", opacity: f4(wo * (1 - 0.8 * dim)), left: px(WIN.x + WIN.w / 2 - ww / 2 - 2), top: px(WIN.y + WIN.h / 2 - hh / 2 - 2), width: px(ww + 4), height: px(hh + 4), borderRadius: px(rr + 2),
          transform: `translate(${px(c.tx)}, ${px(c.ty + 0.5 * 4200 * fall * fall)}) rotate(${(7 * fall * fall * 4).toFixed(2)}deg) rotateY(${c.ry.toFixed(3)}deg) rotateX(${c.rx.toFixed(3)}deg) scale(${c.s.toFixed(4)})` });
        style(win, { width: px(ww), height: px(hh), borderRadius: px(rr) });
        style(wc, { left: px((ww - WIN.w) / 2), top: px((hh - WIN.h) / 2), opacity: f4(prog(t, 16.3, 0.3)) });
        style(win, { filter: dim > 0.01 ? `blur(${(dim * 14).toFixed(2)}px)` : "none" });
        // depth of field: while the number is edited the conversation goes soft
        const dof = prog(t, 19.4, 0.4) * (1 - prog(t, 22.0, 0.4));
        style(chat, { filter: dof > 0.01 ? `blur(${(dof * 5).toFixed(2)}px)` : "none", opacity: (1 - 0.35 * dof).toFixed(4) });
        // the conversation fills in, each line on a spring
        [me, ...aiP].forEach((n, i) => {
          const a = i === 0 ? 16.3 : AI[i - 1][1];
          const q = spring(t - a, 2.2, 0.5);
          style(n, { opacity: f4(clamp((t - a) / 0.15)), transform: `translateY(${px(26 * (1 - q))}) scale(${f4(lerp(0.9, 1, q))})`, transformOrigin: "0 50%" });
        });
        // the card draws itself; the number rolls up like an odometer
        const sk = prog(t, 16.5, 0.3) * (1 - prog(t, 17.0, 0.3));
        skel.forEach((s, i) => style(s, { opacity: (sk * (0.6 + 0.4 * Math.sin(t * 9 + i))).toFixed(4) }));
        const ci = prog(t, 16.9, 0.45, ease.out);
        [count, up, card.querySelector(".hd"), card.querySelector("svg")].forEach((n) => style(n, { opacity: ci.toFixed(4) }));
        const cp = spring(t - 16.45, 2.2, 0.5);
        const N = 128406 * ease.out(clamp((t - 17.1) / 1.0)), rate = (128406 * (ease.out(clamp((t - 17.1 + 0.01) / 1.0)) - ease.out(clamp((t - 17.1) / 1.0)))) / 0.01;
        const plus = t >= 18.25 ? spring(t - 18.25, 3, 0.42) : 0;
        cols.forEach((col, j) => {
          const p10 = 10 ** (5 - j);
          // a place only turns while the places below it roll over from 9 to 0, like a real odometer
          let v = (Math.floor(N / p10) % 10) + Math.max(0, ((N % p10) / p10) * 10 - 9);
          if (j === 5 && t >= 18.25) v = 6 + plus;
          style(col, { transform: `translateY(${(-v).toFixed(4)}em)`, filter: rate / p10 > 12 ? `blur(${Math.min(5, rate / p10 / 12).toFixed(1)}px)` : "none" });
          style(dgs[j], { opacity: j === 5 || N >= p10 ? "1" : "0" });
        });
        up.textContent = `▲ ${t >= 18.25 ? 313 : 312} 今天`;
        style(sline, { strokeDashoffset: (1 - ease.out(clamp((t - 17.2) / 0.9))).toFixed(4) });
        style(sfill, { opacity: prog(t, 17.6, 0.5).toFixed(4) });
        const fl = bump(prog(t, 18.25, 0.5, ease.linear));
        const pink = prog(t, 20.8, 0.2, ease.out);
        const size = keys(t, [[21.2, 0.4], [21.75, 0.78, ease.inOut]]) + 0.05 * knock(t - 21.75, 2.4, 5);
        const ps = 1 + (size - 0.4) * 0.7, popc = 1 + 0.16 * knock(t - 20.8, 2.8, 6);
        const col = [lerp(238, 255, pink), lerp(241, 143, pink), lerp(244, 177, pink)].map(Math.round);
        style(count, { color: `rgb(${col.join(",")})`, transform: `scale(${f4(ps * popc)})`, textShadow: fl > 0.01 ? `0 0 ${(30 * fl).toFixed(1)}px rgba(125,226,196,${(0.9 * fl).toFixed(3)})` : "none" });
        const hopc = knock(t - 18.25, 2.6, 6);
        style(card, { opacity: f4(clamp((t - 16.45) / 0.15) * (t >= 22.45 ? 0 : 1)), transform: `translateY(${px(-16 * hopc)}) scale(${f4(lerp(0.7, 1, cp))})` });
        // pick: the frame snaps onto the number; the panel swings in
        const pk = spring(t - 19.75, 2.6, 0.45);
        style(pick, { opacity: f4(clamp((t - 19.75) / 0.06) * (1 - prog(t, 22.3, 0.15))), width: px(COUNT.w * ps + 24), height: px(COUNT.h * ps + 24), top: px(COUNT.y - 12 - (COUNT.h * ps - COUNT.h) / 2),
          transform: `scale(${f4(lerp(1.25, 1, pk))})`, borderColor: pink > 0 && pink < 1 ? "#ff8fb1" : "" });
        const sd = spring(t - 19.85, 1.8, 0.55);
        style(side, { transform: `translateX(${px(420 * (1 - sd))})`, opacity: f4(clamp((t - 19.85) / 0.1)) });
        sws.forEach((s, i) => { s.classList.toggle("on", i === (t >= 20.8 ? 2 : 0)); style(s, { transform: i === 2 ? `scale(${f4(1 + 0.25 * knock(t - 20.8, 3, 7))})` : "none" }); });
        style(slU, { width: `${(size * 100).toFixed(2)}%` }); style(slB, { left: `${(size * 100).toFixed(2)}%` });
        val.textContent = `${Math.round(104 * ps)} px`;
        style(putB, { transform: `scale(${f4(press(t, 22.4))})` });
        // 指哪，改哪: over the window, which goes soft behind it
        vis(l2.d, t >= 18.35 && t < 19.7);
        if (t >= 18.35 && t < 19.7) draw(l2, t, [FX.drop(t, { h: 160 }), t >= 19.05 && FX.fall(t, 19.05, { stagger: 0.03 })]);
        during(fine, t, 13.9, 23.4);
      },
    };
  });

  // ═════════════════════════ 24 – 38.4: one sentence, a whole desk ═════════════════════════
  const BUSY = new Set(["2,0", "2,1", "2,2", "0,1"]);
  const NIGHT_LOOK = { accentColor: "#9db8ff" };
  const TILE = { w: 400, h: 225, gap: 28, x0: 118, y0: 175 };
  const tilePos = (i) => [TILE.x0 + (i % 4) * (TILE.w + TILE.gap), TILE.y0 + Math.floor(i / 4) * (TILE.h + TILE.gap)];
  const NIGHT_TILE = 1;
  const MOON = [1387, 252]; // in 4-night-sea, on the desk

  shot(24.0, 38.65, (root) => {
    const l1 = kt(root, "l", 600, [["不止", 24.0], ["一个组件", 24.2]]);
    const l2 = kt(root, "l", 430, [["而是", 24.55], ["一整套", 24.55], ["桌面", 24.55, "g"]]);
    const desk = box(root, "desk", 0, 0);
    const wp = el("img", "wp", desk); wp.src = WP("4-night-sea");
    const T = { id: "type", base: "type", appearance: NIGHT_LOOK };
    const clock = live(desk, { folder: "clock", t0: 31, film: true, settings: { showSeconds: false }, theme: T }, 0, 0, 300, 150, 1);
    const cal = live(desk, { folder: "calendar", t0: 31, film: true, theme: T }, 0, 0, 300, 300, 1);
    const todo = live(desk, { folder: "todo", t0: 31, film: true, settings: { title: "论文" }, theme: T,
      storage: { items: [{ id: "a", text: "整理文献综述", done: true }, { id: "b", text: "写第三章", done: false }, { id: "c", text: "跑一遍实验数据", done: false }, { id: "d", text: "约导师见面", done: false }] } }, 0, 0, 280, 300, 1);
    const pom = live(desk, { folder: "pomodoro", t0: 31, film: true, speed: 30, storage: pomo(1380000), theme: T }, 0, 0, 300, 170, 1);
    const PLACE = [[clock, 96, 70, 2.35, 30.0], [cal, 905, 60, 1.0, 30.4], [todo, 96, 650, 1.15, 30.8], [pom, 760, 700, 1.3, 31.2]];
    // reading the wallpaper: a band of light runs down it, drawing the grid as it goes
    const cells = el("div", "cells", desk);
    const scan = box(desk, "scan", 0, 0, 1920, 240);
    const lines = [[640, 0, 2, 1080], [1280, 0, 2, 1080], [0, 360, 1920, 2], [0, 720, 1920, 2]].map(([x, y, w, h]) => box(cells, "ln", x, y, w, h));
    const CELLS = [];
    const passAt = (y) => 27.75 + ((y + 240) / 1560) * 0.62;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const busy = BUSY.has(`${c},${r}`);
      const d = box(cells, "cell", c * 640, r * 360);
      const g = busy ? null : el("div", "glowc", d);
      const dots = busy ? el("div", "dots", d) : null;
      const ds = [];
      if (busy) for (let i = 0; i < 8; i++) for (let j = 0; j < 4; j++) { const dot = el("i", "", dots); style(dot, { left: px(96 + i * 64), top: px(104 + j * 64) }); ds.push([dot, passAt(r * 360 + 104 + j * 64) + i * 0.012]); }
      const tag = el("div", `tag ${busy ? "busy" : "calm"}`, d); tag.textContent = busy ? "热闹" : "空";
      CELLS.push({ g, ds, tag, at: passAt(r * 360 + 20) + c * 0.05, k: r * 3 + c });
    }
    const label = box(desk, "label", 0, 56);
    label.innerHTML = "<i></i>先看懂你的桌布";
    // the accent colour, taken off the moon
    const pickR = box(desk, "pickring", MOON[0], MOON[1]);
    const mdrop = box(desk, "mdrop", 0, 0);
    const acc = box(desk, "label", 0, 440);
    acc.innerHTML = `<i style="background:#9db8ff;box-shadow:0 0 0 3px rgba(255,255,255,0.85)"></i>强调色：取自月光`;
    const P = prompt(root, W / 2, 930, 1060, 104, true);
    path([[27.0, [1640, 1020]], [27.3, P.send(), ease.slide], [27.55, P.send()]], [27.4]);
    const [tx, ty] = tilePos(NIGHT_TILE);
    let zo = [W / 2, 500], sw = [0, 0];
    return {
      ready() {
        pair(l1, l2, { seed: 23 });
        // the camera goes through 桌面: its middle is where the zoom starts
        const r = srect(l2.S[2].seg);
        zo = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
        style(acc, { left: px(MOON[0] - acc.offsetWidth / 2) });
        sw = loc(acc.querySelector("i"), desk);
        style(label, { left: px(W / 2 - label.offsetWidth / 2) });
      },
      render(t) {
        vis(l1.d, t < 25.2);
        if (t < 25.2) draw(l1, t, [FX.drop(t, { h: 220 }), t >= 24.55 && FX.scatter(t, 24.55)]);
        // 而是一整套桌面, and the camera pushes through 桌面 into the desk
        vis(l2.d, t >= 24.55 && t < 26.3);
        if (t >= 24.55 && t < 26.3) {
          draw(l2, t, [FX.fly(t, 24.55)], { build: false });
          // fast and accelerating, so 桌面 fills the screen before the desk shows through it
          const z = clamp((t - 25.5) / 0.5);
          style(l2.d, { transformOrigin: `${px(zo[0])} ${px(zo[1] - 430)}`, transform: `scale(${(1 + 45 * z * z * z).toFixed(4)})`, opacity: (1 - prog(t, 25.86, 0.16)).toFixed(4), filter: z > 0.3 ? `blur(${((z - 0.3) * 12).toFixed(2)}px)` : "none" });
        }
        const din = prog(t, 25.86, 0.24, ease.out);
        const thru = lerp(1.4, 1, spring(t - 25.86, 1.1, 0.7));
        const push = lerp(1, 1.05, clamp((filmOf(t) - 26.6) / 5.7)) * thru; // continuous through the cut
        const shrink = prog(t, 37.1, 1.3, ease.inOut);
        const s = lerp(push, TILE.w / W, shrink);
        const ox = lerp((W - W * push) / 2, tx, shrink), oy = lerp((H - H * push) / 2, ty, shrink);
        style(desk, { display: t >= 25.75 ? "" : "none", opacity: din.toFixed(4), transform: `translate(${px(ox)}, ${px(oy)}) scale(${s.toFixed(5)})`, borderRadius: px(lerp(0, 18 / s, shrink)) });
        promptIn(P, t, 26.15, 27.45);
        P.glow(t, 0.8);
        P.text(t, "说出你想要的桌面…", "帮我排一套写论文用的桌面，暗色、简洁", 26.4, 24);
        // the scan: a band of light down the wallpaper; the grid draws behind it, the tags pop as it passes
        const by = lerp(-240, 1320, clamp((t - 27.75) / 0.62));
        style(scan, { display: t >= 27.75 && t < 28.4 ? "" : "none", transform: `translateY(${px(by)})` });
        const ana = t >= 27.75 && t < 30.5;
        style(cells, { display: ana ? "" : "none" });
        const gone = (d = 0) => ease.in(clamp((t - 29.9 - d) / 0.25));
        if (ana) {
          lines.forEach((ln, i) => {
            const k = i < 2 ? clamp((by + 240) / 1080) : spring(t - passAt(i === 2 ? 360 : 720), 2.4, 0.45);
            style(ln, { transform: i < 2 ? `scaleY(${f4(k * (1 - gone()))})` : `scaleX(${f4(k * (1 - gone()))})`, transformOrigin: i < 2 ? "50% 0" : "50% 50%" });
          });
          CELLS.forEach((c) => {
            const p = spring(t - c.at, 2.6, 0.4), g = gone(c.k * 0.02);
            style(c.tag, { opacity: f4(clamp((t - c.at) / 0.05) * (1 - g)), transform: `scale(${f4(Math.max(0, p) * (1 - g))}) rotate(${((1 - p) * (c.k % 2 ? 14 : -14)).toFixed(2)}deg)`, transformOrigin: "20% 50%" });
            if (c.g) style(c.g, { opacity: f4(prog(t, c.at, 0.35) * (1 - g)) });
            c.ds.forEach(([d, a]) => { const q = spring(t - a, 3, 0.4); style(d, { transform: `scale(${f4(Math.max(0, q) * (1 - g))})`, opacity: f4((0.35 + 0.55 * clamp(q)) * clamp((t - a) / 0.04)) }); });
          });
        }
        style(label, { display: t >= 27.75 && t < 30.3 ? "" : "none" });
        if (t >= 27.75) { jelly(label, t - 27.8, { h: 160, z: 0.38 }); if (t >= 29.9) style(label, { opacity: f4(1 - prog(t, 29.9, 0.3)) }); }
        // a ring on the moon picks its colour; a drop of it falls to the label
        const pr = prog(t, 28.85, 0.45, ease.out);
        style(pickR, { display: t >= 28.85 && pr < 1 ? "" : "none", opacity: f4((1 - pr) * 0.95), transform: `scale(${f4(lerp(0.5, 1.4, pr))})` });
        const du = t - 29.0, dp = spring(du, 1.6, 0.62);
        style(mdrop, { display: du >= 0 && t < 29.45 ? "" : "none", left: px(lerp(MOON[0], sw[0], dp)), top: px(lerp(MOON[1], sw[1], dp) - 110 * bump(clamp(dp))), transform: `scale(${f4(lerp(2.2, 0.5, clamp(dp)))})` });
        style(acc, { display: t >= 29.3 && t < 30.3 ? "" : "none" });
        if (t >= 29.3) { const p = spring(t - 29.3, 2.4, 0.45); style(acc, { transformOrigin: `${px(sw[0] - parseFloat(acc.style.left))} 50%`, transform: `scale(${f4(Math.max(0, p))})`, opacity: f4(1 - prog(t, 29.9, 0.3)) }); }
        // the widgets are thrown in from below, each on its beat, and land with a squash
        PLACE.forEach(([L, x, y, sc, at], i) => {
          const u = t - at;
          let k = sc, xx = x;
          const w = L.o.w0 * k, h = L.o.h0 * k;
          const p = spring(u, 1.25, 0.6), q = 1 - p;
          const dx = 960 - (xx + w / 2), dy = 1250 - (y + h / 2);
          const land = knock(u - 0.35, 2.6, 7), k2 = lerp(0.35, 1, clamp(p));
          style(L.el, { left: px(xx), top: px(y), width: px(w), height: px(h), opacity: f4(clamp(u / 0.08)),
            transform: `translate(${px(dx * q)}, ${px(dy * q - 380 * Math.sin(Math.PI * clamp(p)))}) rotate(${((i % 2 ? 18 : -18) * q).toFixed(2)}deg) scale(${f4(k2 * (1 + 0.05 * land))}, ${f4(k2 * (1 - 0.07 * land))})` });
          style(L.box, { transform: `scale(${k.toFixed(4)})` });
        });
      },
    };
  });

  // the widget the AI made, out of the window and on its own: 不止一个组件 → knocked away
  shot(22.4, 25.3, (root) => {
    const card = box(root, "bili hero", 0, 0);
    card.innerHTML = CARD_HTML("128,407");
    const count = card.querySelector(".count");
    style(count, { color: "#ff8fb1", transform: `scale(${SIZE_END.toFixed(4)})` });
    card.querySelector(".up").textContent = "▲ 313 今天";
    style(card.querySelector(".ln"), { strokeDashoffset: "0" });
    const toast = box(root, "toast", 0, 640);
    toast.innerHTML = "<i>✓</i>已放上桌面";
    const mb = motionBlur(card);
    return {
      render(t) {
        const u = t - 22.45, p = spring(u - 0.08, 1.15, 0.6);
        const lift = spring(u, 2.4, 0.5);
        const x0 = WIN.x + CARD.x, y0 = WIN.y + CARD.y, x1 = W / 2 - 280, y1 = keys(t, [[23.6, 250], [24.0, 160, ease.slide]]);
        const k = u < 0.6 ? lerp(1, 1.12, lift) : lerp(1.12, 1.0, prog(t, 23.6, 0.4, ease.slide));
        const ku = Math.max(0, t - 24.55);
        const kx = 2600 * ku * ku + 200 * ku, ky = -1500 * ku * ku - 200 * ku;
        style(card, { display: u >= 0 && ku < 0.55 ? "" : "none", left: px(lerp(x0, x1, p)), top: px(lerp(y0, y1, p) - 60 * bump(clamp(p))),
          transform: `translate(${px(kx)}, ${px(ky)}) rotate(${(4 * knock(u - 0.1, 1.6, 3) + 300 * ku).toFixed(2)}deg) scale(${f4(k * (1 - 0.5 * clamp(ku / 0.5)))})`,
          boxShadow: `0 ${px(24 + 40 * lift)} ${px(60 + 50 * lift)} rgba(20,14,50,${(0.35 + 0.1 * lift).toFixed(3)}), 0 0 0 1.5px rgba(155,93,229,${(0.6 * lift).toFixed(3)}), 0 0 50px rgba(155,93,229,${(0.25 * lift).toFixed(3)})` });
        mb(Math.min(30, ku * 120), Math.min(30, ku * 80));
        style(toast, { display: t >= 22.75 && t < 24.0 ? "" : "none", left: px(W / 2 - toast.offsetWidth / 2) });
        if (t >= 22.75) { const q = spring(t - 22.8, 2.4, 0.42), g = ease.in(clamp((t - 23.6) / 0.25)); style(toast, { opacity: f4(clamp((t - 22.8) / 0.06) * (1 - g)), transform: `translateY(${px(50 * (1 - q))}) scale(${f4(lerp(0.6, 1, q) * (1 - 0.5 * g))})` }); }
      },
    };
  });

  // ═════════════════════════ 37.7 – 48: desks to share, a theme of your own ═════════════════════════
  const WALL = [
    ["1-mountain-dusk", "type", [["flipclock", 22, 22, 150], ["todo", 300, 120, 80]], "3-green-hills"],
    ["4-night-sea", "type", [["clock", 20, 15, 147], ["calendar", 189, 13, 63], ["todo", 20, 135, 67], ["pomodoro", 158, 146, 81]]],
    ["3-green-hills", "paper", [["weather", 22, 22, 140], ["calendar", 300, 22, 78]]],
    ["5-desert", "instrument", [["sysinfo", 230, 20, 150], ["usage", 230, 125, 150]], "6-snow-peak"],
    ["6-snow-peak", "paper", [["clock", 22, 26, 150], ["notes", 300, 30, 80]]],
    ["2-dawn-lake", "instrument", [["media", 22, 160, 150], ["countdown", 296, 22, 84]]],
    ["2-dawn-lake", "instrument", [["clock", 23, 20, 103], ["todo", 23, 83, 76], ["calendar", 108, 83, 81], ["pomodoro", 133, 20, 81]]],
    ["4-night-sea", "type", [["analogclock", 26, 30, 110], ["forecast", 200, 140, 170]], "1-mountain-dusk"],
    ["5-desert", "type", [["flipclock", 120, 30, 160], ["habits", 120, 130, 160]]],
    ["3-green-hills", "instrument", [["pomodoro", 22, 22, 130], ["progress", 22, 110, 130]], "2-dawn-lake"],
    ["1-mountain-dusk", "paper", [["worldclock", 250, 20, 130], ["notes", 22, 120, 80]]],
    ["6-snow-peak", "type", [["clock", 120, 60, 160]]],
  ];
  const DAWN_TILE = 6;
  const RING_R = 2200, RING_T = 1.2; // the ring a theme change sends out: how far, how long
  const DUSK = (o) => ({ id: "my.dusk", base: "instrument", appearance: o });
  const duskAt = (t) => {
    if (t < 45.55) return "instrument";
    const r = Math.round(lerp(16, 30, prog(t, 46.45, 0.5, ease.inOut)));
    if (t < 46.15) return DUSK({ accentColor: "#ff8fb1" });
    return DUSK({ accentColor: "#ff8fb1", background: "#3b2350", backgroundOpacity: 0.74, ...(t >= 46.45 ? { radius: r } : {}) });
  };

  shot(37.7, 48.1, (root) => {
    const persp = el("div", "persp wallp", root);
    const wall = el("div", "layer wall3d", persp);
    const [nx, ny] = tilePos(NIGHT_TILE);
    const tiles = WALL.map(([wpn, th, ws, alt], i) => {
      const [x, y] = tilePos(i);
      const d = box(wall, "tile", x, y);
      const a = el("img", "wp", d); a.src = WP(wpn);
      const fa = el("div", "face", d);
      ws.forEach(([n, wx, wy, ww]) => wimg(fa, n, th, wx, wy, ww));
      let b = null;
      if (alt) { b = el("img", "wp", d); b.src = WP(alt); style(b, { opacity: "0" }); }
      return { d, b, fa, at: 37.95 + Math.hypot(x - nx, y - ny) * 0.00022, flip: 40.75 + (i % 3) * 0.2 };
    });
    const haze = el("div", "haze", root);
    const l1 = kt(root, "l", 440, [["看到", 38.9], ["喜欢的桌面", 39.12, "g"]]);
    const sheet = box(root, "sheetc", 0, 0);
    sheet.innerHTML = `<h5>黄昏工作台</h5><p>4 个组件 · 主题「量被画出来」· 附桌布</p><div class="row"><b>看看</b><b class="pri">套用</b></div>`;
    const useB = sheet.querySelector("b.pri");
    const [dx, dy] = tilePos(DAWN_TILE);
    style(sheet, { left: px(dx + TILE.w / 2 - 260), top: px(dy + TILE.h + 22) });
    const desk = box(root, "desk", 0, 0);
    const wp = el("img", "wp", desk); wp.src = WP("2-dawn-lake");
    const LW = [
      live(desk, { folder: "clock", t0: 42, settings: { showSeconds: false }, themeAt: duskAt }, 110, 96, 300, 150, 1.65),
      live(desk, { folder: "todo", t0: 42, themeAt: duskAt, storage: { items: [{ id: "a", text: "整理会议记录", done: true }, { id: "b", text: "回复客户邮件", done: false }, { id: "c", text: "交周报", done: false }] } }, 110, 400, 280, 300, 1.3),
      live(desk, { folder: "calendar", t0: 42, themeAt: duskAt }, 520, 400, 300, 300, 1.3),
      live(desk, { folder: "pomodoro", t0: 42, speed: 20, storage: pomo(1020000), themeAt: duskAt }, 640, 96, 300, 170, 1.3),
    ];
    const shade = el("div", "layer", root);
    style(shade, { background: "rgba(8,9,14,0.55)" });
    const l2 = kt(root, "l light", 440, [["一键，", 43.25], ["就是", 43.45], ["你的", 43.62, "gw"]]);
    const l3 = kt(root, "l light", 440, [["主题，", 44.05], ["也", 44.05], ["自己做", 44.05, "g"]]);
    const ted = box(root, "ted", 1400, 150);
    ted.innerHTML = `<h4><i></i>主题编辑器</h4>
      <div class="lab">强调色</div><div class="sw"><i style="background:#7de2c4"></i><i style="background:#ff8fb1"></i><i style="background:#ffd166"></i><i style="background:#4cc9f0"></i><i style="background:#9b5de5"></i></div>
      <div class="lab">底色</div><div class="sw"><i style="background:#101216"></i><i style="background:#3b2350"></i><i style="background:#1d3346"></i><i style="background:#f3ede2"></i></div>
      <div class="lab">圆角</div><div class="slider"><u></u><b></b></div>
      <div class="save"><b>预览</b><b class="pri">另存为新主题</b></div>`;
    const tsw = [...ted.querySelectorAll(".sw")].map((s) => [...s.children]);
    const tsl = ted.querySelector(".slider"), tslU = tsl.querySelector("u"), tslB = tsl.querySelector("b"), saveB = ted.querySelector(".save b.pri");
    const rings = [box(root, "tring", 0, 0), box(root, "tring", 0, 0)];
    style(rings[1], { borderColor: "#b67be8", boxShadow: "0 0 50px rgba(155,93,229,0.75), inset 0 0 40px rgba(155,93,229,0.45)" });
    const toast = box(root, "toast", 0, 930);
    toast.innerHTML = "<i>✓</i>已存为「黄昏」主题，可以分享到 FullWidget 市场";
    const wipe = el("div", "wipe", root);
    let src = [[0, 0], [0, 0]], saveAt = [W / 2, H / 2], wc = [];
    return {
      ready() {
        pair(l2, l3, { seed: 41 });
        const use = loc(useB, root);
        path([[40.75, [1500, 980]], [41.35, [dx + 200, dy + 110], ease.slide], [41.65, [dx + 200, dy + 110]], [42.05, use, ease.slide], [42.45, use]], [41.55, 42.35]);
        const acc = loc(tsw[0][1], root), bgs = loc(tsw[1][1], root), s0 = loc(tsl, root, 0.3, 0.5), s1 = loc(tsl, root, 0.8, 0.5), save = loc(saveB, root);
        path([[45.0, [1300, 980]], [45.4, acc, ease.slide], [45.75, acc], [46.05, bgs, ease.slide], [46.3, bgs], [46.45, s0, ease.slide], [46.95, s1, ease.inOut], [47.25, save, ease.slide], [47.5, save]],
          [45.55, 46.15, 47.35], { down: [[46.45, 46.95]] });
        src = [acc, bgs]; saveAt = save;
        wc = LW.map((L) => [parseFloat(L.el.style.left) + parseFloat(L.el.style.width) / 2, parseFloat(L.el.style.top) + parseFloat(L.el.style.height) / 2]);
      },
      render(t) {
        // the wall tilts back into depth while it's looked at, then faces the camera to be chosen from
        const tilt = keys(t, [[38.35, 0], [39.3, 1, ease.inOut], [40.25, 1], [40.85, 0, ease.inOut]]);
        const drift = (t - 38.4) * 14;
        const take = spring(t - 42.4, 1.0, 0.72);
        style(wall, { transform: tilt > 0.001 ? `translateY(${px(40 * tilt)}) rotateX(${(34 * tilt).toFixed(3)}deg) rotateZ(${(-10 * tilt).toFixed(3)}deg) translateX(${px(-drift * tilt)}) scale(${lerp(1, 1.18, tilt).toFixed(4)})` : "none", opacity: f4(1 - clamp(take * 1.4)) });
        tiles.forEach((tl, i) => {
          let tr = "";
          if (i === NIGHT_TILE) style(tl.d, { opacity: prog(t, 38.35, 0.25).toFixed(4) });
          else {
            const p = spring(t - tl.at, 2.3, 0.45);
            style(tl.d, { opacity: f4(clamp((t - tl.at) / 0.06)) });
            tr = `scale(${f4(Math.max(0, p))}) rotate(${((1 - p) * (i % 2 ? 8 : -8)).toFixed(2)}deg)`;
          }
          // a card turning over: another desk on its back
          if (tl.b) {
            const fp = ease.inOut(clamp((t - tl.flip) / 0.42));
            const a = fp < 0.5 ? 180 * fp : 180 * fp - 180;
            style(tl.b, { opacity: fp >= 0.5 ? "1" : "0" }); style(tl.fa, { opacity: fp >= 0.5 ? "0" : "1" });
            if (fp > 0 && fp < 1) tr += ` perspective(900px) rotateY(${a.toFixed(2)}deg) scale(${f4(1 + 0.08 * bump(fp))})`;
          }
          if (i === DAWN_TILE) tr += ` scale(${f4(lerp(1, 1.07, spring(t - 41.35, 2.4, 0.45)))})`;
          style(tl.d, { transform: tr || "none" });
          tl.d.classList.toggle("hl", i === DAWN_TILE && t >= 41.35 && t < 42.4);
        });
        vis(l1.d, t >= 38.8 && t < 40.6);
        if (t >= 38.8 && t < 40.6) draw(l1, t, [FX.rise(t, { stagger: 0.04, dy: 30, blur: 26 }), t >= 40.0 && FX.scatter(t, 40.0, { power: 0.7 })]);
        const hz = prog(t, 38.75, 0.4) * (1 - prog(t, 40.0, 0.4));
        style(haze, { opacity: hz.toFixed(4), display: hz > 0.001 ? "" : "none" });
        const sp = spring(t - 41.6, 2.2, 0.5), sg = ease.in(clamp((t - 42.38) / 0.15));
        style(sheet, { display: t >= 41.6 && sg < 1 ? "" : "none", opacity: f4(clamp((t - 41.6) / 0.08) * (1 - sg)), transformOrigin: "50% 0", transform: `translateY(${px(-24 * (1 - sp))}) scale(${f4(lerp(0.6, 1, sp) * (1 - 0.2 * sg))})` });
        style(useB, { transform: `scale(${f4(press(t, 42.35))})` });
        // 套用: the desk opens out of its tile to fill the screen, and settles
        const s = lerp(TILE.w / W, 1, take);
        style(desk, { display: t >= 42.35 ? "" : "none", transform: `translate(${px(lerp(dx, 0, take))}, ${px(lerp(dy, 0, take))}) scale(${s.toFixed(5)})`, borderRadius: px(Math.max(0, lerp(18 / s, 0, take))) });
        const sh = Math.max(bump(prog(t, 43.2, 0.9, ease.linear)), bump(prog(t, 44.0, 0.95, ease.linear)));
        style(shade, { opacity: sh.toFixed(4), display: sh > 0.001 ? "" : "none" });
        vis(l2.d, t >= 43.2 && t < 44.7);
        if (t >= 43.2 && t < 44.7) draw(l2, t, [FX.drop(t, { h: 200 }), t >= 44.05 && FX.scatter(t, 44.05, { power: 0.8 })]);
        vis(l3.d, t >= 44.05 && t < 45.2);
        if (t >= 44.05 && t < 45.2) draw(l3, t, [FX.fly(t, 44.05, { f: 1.9 }), t >= 44.62 && FX.scatter(t, 44.62, { power: 0.8 })], { build: false });
        const te = spring(t - 44.75, 1.6, 0.55);
        style(ted, { display: t >= 44.7 ? "" : "none", opacity: f4(clamp((t - 44.75) / 0.1)), transform: `translateX(${px(560 * (1 - te))}) rotate(${(8 * (1 - te)).toFixed(2)}deg)` });
        tsw[0].forEach((x, i) => { x.classList.toggle("on", i === (t >= 45.55 ? 1 : 0)); style(x, { transform: i === 1 ? `scale(${f4(1 + 0.3 * knock(t - 45.55, 3, 7))})` : "none" }); });
        tsw[1].forEach((x, i) => { x.classList.toggle("on", i === (t >= 46.15 ? 1 : 0)); style(x, { transform: i === 1 ? `scale(${f4(1 + 0.3 * knock(t - 46.15, 3, 7))})` : "none" }); });
        const rv = keys(t, [[46.45, 0.3], [46.95, 0.8, ease.inOut]]);
        style(tslU, { width: `${(rv * 100).toFixed(2)}%` }); style(tslB, { left: `${(rv * 100).toFixed(2)}%` });
        // each change runs out from the swatch as a ring; every widget it passes gives a little bounce
        [45.55, 46.15].forEach((a, j) => {
          const u = t - a, q = clamp(u / RING_T), R = RING_R * (1 - (1 - q) * (1 - q));
          style(rings[j], { display: u >= 0 && u < RING_T ? "" : "none", left: px(src[j][0] - R), top: px(src[j][1] - R), width: px(2 * R), height: px(2 * R), opacity: f4(1 - q * q) });
        });
        LW.forEach((L, i) => {
          let k = 1;
          for (const [a, j] of [[45.55, 0], [46.15, 1]]) {
            const d = Math.hypot(wc[i][0] - src[j][0], wc[i][1] - src[j][1]);
            const pass = a + RING_T * (1 - Math.sqrt(1 - Math.min(0.999, d / RING_R))); // when the ring reaches it
            k += 0.06 * knock(t - pass, 2.6, 6);
          }
          k += 0.04 * knock(t - 46.95, 2.4, 5);
          style(L.el, { transform: `scale(${f4(k)})` });
        });
        style(saveB, { transform: `scale(${f4(press(t, 47.35))})` });
        style(toast, { display: t >= 47.4 ? "" : "none" });
        if (t >= 47.4) { style(toast, { left: px(W / 2 - toast.offsetWidth / 2 - 200) }); jelly(toast, t - 47.42, { h: 120, z: 0.42 }); }
        // and a warm circle opens from the button over everything
        const wr = 2400 * ease.in(clamp((t - 47.7) / 0.38));
        style(wipe, { display: t >= 47.7 ? "" : "none", clipPath: `circle(${px(wr)} at ${px(saveAt[0])} ${px(saveAt[1])})` });
      },
    };
  });

  // ═════════════════════════ 48 – 57.6: and there's more ═════════════════════════
  // our own widgets on the market, as a ring of cards turning in the dark
  const MARKET = [["bili-fans", "B站粉丝数"], ["daynight", "日夜世界地图"], ["breathe", "呼吸练习"], ["github-graph", "GitHub 贡献墙"], ["perf-monitor", "性能监控"], ["holiday-cn", "放假倒数"],
    ["plant", "桌面小植物"], ["proverb", "每日一句"], ["eyebreak", "护眼提醒"], ["folder-box", "文件夹盒子"], ["decide", "抽签"]];
  shot(48.0, 57.65, (root) => {
    const stageR = el("div", "persp ringp", root);
    const ringR = el("div", "ring3d", stageR);
    const R = 1250;
    const cards = MARKET.map(([id, name], i) => {
      const c = el("div", "mcard", ringR);
      c.innerHTML = `<div class="pic"><img src="assets/market-2.0/${id}.webp" alt=""></div><div class="nm">${esc(name)}</div>`;
      return { c, a: (i / MARKET.length) * 360, at: 49.62 + i * 0.045 };
    });
    const vg = el("div", "vign2", root);
    const l2 = kt(root, "l light glow", 410, [["FullWidget ", 49.8], ["市场", 49.8, "g"]]);
    const l3 = kt(root, "s light", 585, [["组件", 50.4], [" · 插件", 50.6], [" · 桌面方案", 50.8], [" · 主题", 51.0]]);
    style(l3.d, { color: "rgba(255,255,255,0.72)" });
    const halo = box(root, "halo", W / 2, 470, 0, 0);
    const BIG = [["免费", 53.6], ["开源", 54.4], ["不收集任何数据", 55.2]];
    const bigs = BIG.map(([s, a], i) => kt(root, i < 2 ? "xl light" : "l light", i < 2 ? 340 : 410, [[s, a]]));
    const small = kt(root, "s light", 620, [["GPL-3.0 开源", 55.65], [" · 不用账号", 55.8], [" · 没有统计", 55.95]]);
    style(small.d, { color: "rgba(255,255,255,0.62)" });
    const flash = box(root, "flash", 0, 0);
    // 还不止这些, on a warm page that turns over to show the dark
    const pageP = el("div", "persp pagep", root);
    const page = el("div", "page", pageP);
    const l1 = kt(page, "l", 440, [["还不止", 48.1], ["这些", 48.42, "gw"]]);
    const pshade = el("div", "pshade", page);
    const ringN = bigs[2].C.length + small.C.length;
    const ringIdx = (L) => (c) => (L === bigs[2] ? c.i : bigs[2].C.length + c.i);
    const haloR = (t) => lerp(420, 980, prog(t, 53.55, 3, ease.out)) / 2;
    const close = (t) => 1 - ease.in(clamp((t - 57.0) / 0.5));
    /** The letters leave their line for the ring of light and run round it. */
    const toRing = (L) => (c, st) => {
      const j = ringIdx(L)(c), u = t0 - (56.25 + j * 0.022);
      if (u <= 0) return;
      const p = spring(u, 1.5, 0.62), th = -Math.PI / 2 + (j / ringN) * TAU + (t0 - 56.25) * 1.3;
      const rr = (haloR(t0) - 46) * close(t0);
      st.x += (W / 2 + rr * Math.cos(th) - c.hx) * p; st.y += (470 + rr * Math.sin(th) - c.hy) * p;
      st.r += ((th * 180) / Math.PI + 90) * clamp(p);
      st.s *= lerp(1, 46 / (c.h / 1.2), clamp(p));
      st.o *= 1 - clamp((t0 - 57.35) / 0.15);
    };
    let t0 = 0;
    return {
      render(t) {
        t0 = t;
        // the page: 还不止这些; it tips, then turns over like a page of a book
        const tip = spring(t - 48.95, 2, 0.5), turn = ease.in(clamp((t - 49.12) / 0.48));
        style(pageP, { display: turn < 1 ? "" : "none" });
        style(page, { transform: `rotateZ(${(-2.5 * tip).toFixed(3)}deg) rotateX(${(4 * tip).toFixed(3)}deg) rotateY(${(-105 * turn).toFixed(3)}deg) scale(${f4(1 - 0.03 * tip)})` });
        style(pshade, { opacity: f4(0.15 * tip + 0.7 * turn) });
        if (turn < 1) draw(l1, t, [only(0, FX.pop(t, { stagger: 0.06 })), only(1, FX.drop(t, { h: 200 }))]);
        // the market: the cards fly out of the middle into a ring that spins fast and slows
        const ro = clamp((t - 49.6) / 0.15) * (1 - prog(t, 53.35, 0.3));
        style(stageR, { display: ro > 0.001 ? "" : "none", opacity: ro.toFixed(4) });
        style(vg, { display: ro > 0.001 ? "" : "none", opacity: ro.toFixed(4) });
        if (ro > 0.001) {
          const u = t - 49.6, rush = ease.in(clamp((t - 53.0) / 0.55));
          const spin = -16 - 13 * u - 150 * (1 - Math.exp(-2.2 * u));
          style(ringR, { transform: `translateZ(${px(-R - 120 + 2200 * rush)}) rotateX(-9deg) rotateY(${spin.toFixed(3)}deg)` });
          cards.forEach(({ c, a, at }) => {
            const p = spring(t - at, 1.4, 0.55);
            const rel = ((a + spin) % 360 + 360) % 360, d = Math.min(rel, 360 - rel);
            style(c, { transform: `rotateY(${a.toFixed(3)}deg) translateZ(${px(R * Math.max(0.02, p))}) scale(${f4(lerp(0.3, 1, clamp(p)))})`, opacity: f4(clamp((t - at) / 0.1) * (d < 100 ? lerp(1, 0.25, d / 100) : 0.12)) });
          });
        }
        vis(l2.d, t >= 49.75 && t < 53.6);
        if (t >= 49.75 && t < 53.6) draw(l2, t, [FX.fly(t, 49.8, { f: 1.6 }), t >= 53.0 && FX.scatter(t, 53.0)], { build: false });
        vis(l3.d, t >= 50.35 && t < 53.6);
        if (t >= 50.35 && t < 53.6) draw(l3, t, [FX.pop(t, { stagger: 0.025 }), t >= 53.0 && FX.scatter(t, 53.0)]);
        // 免费 开源 不收集任何数据: each slams in on its beat; the one before is knocked towards the camera
        let hk = 0;
        bigs.forEach((b, i) => {
          const a = BIG[i][1], next = i < 2 ? BIG[i + 1][1] : 99;
          const on = t >= a - 0.02 && t < Math.min(next + 0.25, 57.5);
          vis(b.d, on);
          if (!on) return;
          const u = t - a, p = spring(u, 2.4, 0.6), out = ease.in(clamp((t - next + 0.02) / 0.22));
          style(b.d, { transform: `scale(${f4((1 + 1.6 * (1 - p)) * (1 + 3 * out))})`, opacity: f4(clamp(u / 0.05) * (1 - out)), filter: u < 0.2 ? `blur(${(22 * (1 - u / 0.2)).toFixed(1)}px)` : out > 0 ? `blur(${(14 * out).toFixed(1)}px)` : "none" });
          draw(b, t, [(c, st) => { st.y += 14 * knock(u - 0.05, 6, 9) * (c.k % 2 ? 1 : -1); st.r += 3 * knock(u - 0.05, 5, 9) * (c.k % 2 ? -1 : 1); }, i === 2 && t >= 56.25 && toRing(b)], { build: false });
          hk = Math.max(hk, clamp(u / 0.1));
        });
        const hs = haloR(t) * 2 * close(t), hp = spring(t - 53.6, 2.2, 0.45);
        const pulse = 1 + 0.05 * (knock(t - 53.6, 3, 6) + knock(t - 54.4, 3, 6) + knock(t - 55.2, 3, 6));
        style(halo, { display: t >= 53.6 && t < 57.6 ? "" : "none", left: px(W / 2 - hs / 2), top: px(470 - hs / 2), width: px(hs), height: px(hs), opacity: f4(hk * 0.95),
          transform: `rotate(${((t - 53.6) * 40).toFixed(2)}deg) scale(${f4(lerp(0.4, 1, hp) * pulse)})` });
        vis(small.d, t >= 55.6 && t < 57.5);
        if (t >= 55.6 && t < 57.5) draw(small, t, [FX.pop(t, { stagger: 0.02 }), t >= 56.25 && toRing(small)]);
        // the ring closes to a point of light, and the light opens into the end
        const fb = bump(prog(t, 57.25, 0.5, ease.linear)), fs = lerp(60, 1500, ease.out(clamp((t - 57.25) / 0.5)));
        style(flash, { display: fb > 0.01 ? "" : "none", left: px(W / 2 - fs / 2), top: px(470 - fs / 2), width: px(fs), height: px(fs), opacity: f4(fb) });
      },
    };
  });
  kick(53.6, 0.035, 12); kick(54.4, 0.035, 12); kick(55.2, 0.04, 14); // one set piece: the three hits

  // ═════════════════════════ 57.6 – 70.4: your turn ═════════════════════════
  shot(57.6, SCRIPT_END + 1, (root) => {
    const l1 = kt(root, "l", 430, [["现在，", 57.75], ["轮到你了", 58.0, "w"]]);
    const l2 = kt(root, "l light", 430, [["你想要", 59.2], ["什么样的", 59.2], ["桌面？", 59.2, "w"]]);
    style(l2.d, { textShadow: "0 4px 40px rgba(70,30,140,0.35)" });
    // the group photo at the end (after video-shotcraft's outro-group-photo-launch): the name, and one
    // thing from each part of the film flown back in round it; a stage light; dust in the air
    const photo = el("div", "layer", root);
    style(photo, { transformOrigin: "50% 40%" });
    const glow = box(photo, "stagelight", W / 2 - 800, 0, 1600, 900);
    const group = el("div", "layer", photo);
    const pieces = logo(group, W / 2 - 96, 210);
    const ringE = box(group, "ring", 0, 0, 0, 0);
    const name = kt(group, "l light name", 460, [["FullWidget", 62.4], [" 2.0", 62.75, "g"]]);
    const sub = kt(group, "s light", 650, [["桌面，", 63.6], ["从此由你来做", 63.75]]);
    style(sub.d, { color: "rgba(255,255,255,0.82)" });
    const url = box(group, "url2", 0, 790);
    url.innerHTML = `<b>2.0 预览版 · 免费下载</b><span>github.com/hmgvibe/FullWidget</span>`;
    const MAKE = {
      bili: (w) => {
        const c = box(w, "bili", -280, -140);
        c.innerHTML = CARD_HTML("128,407");
        style(c.querySelector(".count"), { color: "#ff8fb1", transform: `scale(${SIZE_END.toFixed(4)})` });
        c.querySelector(".up").textContent = "▲ 313 今天";
        style(c.querySelector(".ln"), { strokeDashoffset: "0" });
      },
      chip: (w) => { const c = el("div", "chipsw", w); c.innerHTML = `<small>主题</small>` + ["#7de2c4", "#ff8fb1", "#ffd166", "#4cc9f0", "#9b5de5"].map((x, i) => `<i style="background:${x}"${i === 1 ? ' class="on"' : ""}></i>`).join(""); },
      tile: (w) => { const d = box(w, "tile", -200, -112.5); const a = el("img", "wp", d); a.src = WP("2-dawn-lake"); WALL[6][2].forEach(([n, wx, wy, ww]) => wimg(d, n, "instrument", wx, wy, ww)); },
      card: (w) => { const c = el("div", "mcard", w); c.innerHTML = `<div class="pic"><img src="assets/market-2.0/plant.webp" alt=""></div><div class="nm">桌面小植物</div>`; },
      clock: (w) => { wimg(w, "clock", "instrument", -140, -70, 280, "cast-img"); },
      pill: (w) => { const c = box(w, "pill sm", -180, -36, 360, 72); c.innerHTML = `<div class="tx">做个粉丝数组件</div><div class="go">${SEND}</div>`; },
    };
    // [what, x, y, angle, from which side, scale]: the workshop's widget, a theme, a desk, the market, a live widget, the prompt
    const CAST = [["bili", 300, 545, 5, -1, 0.62], ["chip", 1630, 560, -5, 1, 1], ["tile", 330, 200, -8, -1, 0.7], ["card", 1600, 235, 7, 1, 0.62], ["clock", 235, 900, -4, -1, 1.05], ["pill", 1655, 905, 4, 1, 1.05]];
    const cast = CAST.map(([k, x, y, rot, side, sc], i) => { const w = box(photo, "castw", x, y, 0, 0); MAKE[k](w); return { w, rot, side, sc, at: 64.55 + i * 0.08, dy: ((i % 3) - 1) * 110 }; });
    const dust = [];
    { const r = rng(77); for (let i = 0; i < 22; i++) { const s0 = 2.4 + r() * 1.8, d = box(root, "dust", 0, 0, s0, s0); dust.push({ d, x: r() * W, y: 380 + r() * 760, v: 22 + r() * 40, ph: r() * TAU, o: 0.35 + r() * 0.35 }); } }
    return {
      ready() { pair(l1, l2, { seed: 61 }); },
      render(t) {
        vis(l1.d, t < 59.9);
        if (t < 59.9) draw(l1, t, [only(0, FX.drop(t, { h: 220 })), only(1, FX.pop(t, { stagger: 0.05 })), t >= 59.2 && FX.scatter(t, 59.2, { power: 0.8 })]);
        // 你想要什么样的桌面？, and its letters are drawn into one point, out of which the logo bursts
        vis(l2.d, t >= 59.2 && t < 61.75);
        if (t >= 59.2 && t < 61.75) draw(l2, t, [FX.fly(t, 59.2), t >= 61.1 && FX.suck(t, 61.1, [960, 306], { stagger: 0.02, dur: 0.32 })], { build: false });
        pieces.forEach((pc, i) => {
          const u = t - (61.6 + i * 0.07), p = spring(u, 2.0, 0.42);
          style(pc.p, { opacity: f4(clamp(u / 0.06)), transformOrigin: "50% 50%", transform: `translate(${px((96 - pc.cx) * (1 - p))}, ${px((96 - pc.cy) * (1 - p))}) rotate(${((1 - p) * (i % 2 ? 140 : -140)).toFixed(1)}deg) scale(${f4(Math.max(0, lerp(0.1, 1, p)))})` });
        });
        burstRing(ringE, t, 61.62, W / 2, 306, { to: 1500, dur: 1.2 });
        vis(name.d, t >= 62.35);
        if (t >= 62.35) draw(name, t, [only(0, FX.rise(t, { stagger: 0.035, dy: 70 })), only(1, FX.punch(t, { stagger: 0.05, from: 2.3 }))]);
        vis(sub.d, t >= 63.55);
        if (t >= 63.55) draw(sub, t, [FX.drop(t, { h: 120, stagger: 0.028 })]);
        // the address, once the group photo is in
        style(url, { display: t >= 65.15 ? "" : "none" });
        if (t >= 65.15) { const q = spring(t - 65.2, 2.2, 0.45); style(url, { opacity: f4(clamp((t - 65.2) / 0.08)), transform: `translateY(${px(40 * (1 - q))}) scale(${f4(lerp(0.7, 1, q))})` }); }
        // the cast flies in from both sides, turned and a little big, lands with a small press, then floats
        cast.forEach((c, i) => {
          const u = t - c.at;
          if (u < 0) { style(c.w, { display: "none" }); return; }
          const p = spring(u, 1.9, 0.5), q = 1 - p;
          const v = (Math.abs(spring(u + 0.012, 1.9, 0.5) - p) / 0.012) * 560;
          const bob = 5 * Math.sin((t - 64.5) * 1.3 + i * 1.7) * clamp(p);
          const land = knock(u - 0.2, 2.6, 7);
          style(c.w, { display: "", opacity: f4(clamp(u / 0.08) * 0.94),
            transform: `translate(${px(c.side * 560 * q)}, ${px(c.dy * q + bob)}) rotate(${(c.rot + c.side * 28 * q).toFixed(2)}deg) scale(${f4(c.sc * lerp(1.12, 1, clamp(p)) * (1 - 0.015 * land))})`,
            filter: v > 200 ? `blur(${Math.min(12, v / 300).toFixed(1)}px)` : "none" });
        });
        // a crane coming down on the group, then a slow push in; the stage light behind the name; dust
        const cr = bump(clamp((t - 64.4) / 1.4)), push = ease.inOut(clamp((t - 65.6) / 4.2));
        style(photo, { transform: t < 64.4 ? "none" : `perspective(1400px) rotateX(${(4 * cr).toFixed(3)}deg) scale(${f4(1 + 0.05 * cr + 0.035 * push)})` });
        style(glow, { opacity: f4(keys(t, [[64.6, 0], [65.0, 0.6], [65.7, 0.32]])) });
        const dO = clamp((t - 64.7) / 0.6);
        dust.forEach((d) => style(d.d, { display: dO > 0 ? "" : "none", transform: `translate(${px(d.x + 14 * Math.sin(t * 0.7 + d.ph))}, ${px(d.y - (t - 64.7) * d.v)})`, opacity: f4(dO * d.o * (0.65 + 0.35 * Math.sin(t * 3 + d.ph))) }));
        style(root, { opacity: (1 - prog(t, SCRIPT_END - 0.9, 0.9, ease.in)).toFixed(4) });
      },
    };
  });
  kick(61.6, 0.025, 6);

  // ───────────────────────── the frame ─────────────────────────
  function render(tf) {
    const t = scriptOf(tf);
    renderBg(t, tf);
    renderCam(t, tf);
    for (const s of shots) {
      const on = t >= s.t0 && t < s.t1;
      style(s.root, { display: on ? "block" : "none" });
      if (on) s.render(t, t - s.t0);
    }
    renderGradients(tf);
    renderCursor(t);
  }

  function makeGrain() {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d"), img = g.createImageData(256, 256);
    let s = 7;
    for (let i = 0; i < img.data.length; i += 4) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const v = (s >> 16) & 255;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    style(grain, { backgroundImage: `url(${c.toDataURL()})`, opacity: "0.22" });
  }

  async function ready() {
    makeGrain();
    for (const s of shots) style(s.root, { display: "block" });
    for (const L of LIVE) { L.o.w0 = parseFloat(L.box.style.width); L.o.h0 = parseFloat(L.box.style.height); }
    const imgs = [...stage.querySelectorAll("img")];
    await Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = r; })).then(() => i.decode().catch(() => {}))));
    for (const L of LIVE) L.w = await Live.mount(L.frame, L.o);
    await document.fonts.ready;
    measureLines();
    fixGradients();
    for (const s of shots) if (s.ready) s.ready();
  }

  async function sync(tf) {
    const t = scriptOf(tf);
    for (const L of LIVE) {
      if (!L.w) continue;
      if (L.o.themeAt) {
        const th = L.o.themeAt(t), key = JSON.stringify(th);
        if (key !== L.theme) {
          L.theme = key;
          await L.w.setTheme(th);
          const base = typeof th === "string" ? th : th.base;
          const link = L.frame.contentDocument && L.frame.contentDocument.getElementById("__fw_theme_link");
          for (let i = 0; i < 60 && link && !(link.sheet && link.href.includes(`/themes/${base}/`)); i++) await new Promise((r) => setTimeout(r, 16));
        }
      }
      L.w.sync(L.o.film ? tf : t); // the night desk's widgets tick on through the cut
    }
  }

  window.SCENES = {
    ready, render, sync, duration: DURATION,
    marks: [[0, "开场"], [8, "FullWidget"], [12.8, "工坊"], [18.4, "指哪改哪"], [24, "排桌面"], [37.7, "分享"], [44, "主题"], [48, "市场"], [57.6, "结尾"]].map(([a, n]) => [filmOf(a), n]),
  };
})();
