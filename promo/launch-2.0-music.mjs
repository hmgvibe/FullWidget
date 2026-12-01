// The FullWidget 2.0 launch film's music (promo/launch-2.0.html): original, written as code like the
// other promo music, but electronic: 150 BPM in F major, half-time drums, a warm pad, plucked
// arpeggios, a bell hook, risers and impacts, and a sound for every click, key, pop and whoosh on
// the timeline (promo/launch-2.0-scenes.js). The shape follows docs/宣傳片風格參考.md: quiet while
// the hook is told, a drop when the name comes, a dip before the dark part, three hits, a bright end.
//
//   node promo/launch-2.0-music.mjs          -> promo/out/launch-2.0-music.wav
//   node promo/launch-2.0-music.mjs --mux    -> also promo/out/FullWidget-2.0-launch.music.mp4 (-14 LUFS)
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

// The film skips script time 32.0–36.8 (three bars; see launch-2.0-scenes.js). The score is written in
// script time, as before; voice() drops what starts inside the cut and moves what comes after it, so
// notes that ring across the cut ring on naturally.
const CUT_AT = 32.0, CUT = 4.8;
const filmT = (t) => (t < CUT_AT ? t : t < CUT_AT + CUT ? null : t - CUT);
const SR = 48000, DUR = 70.4 - CUT, N = Math.round(SR * DUR), TAU = 2 * Math.PI;
const BEAT = 0.4, BAR = 1.6, E8 = 0.2, S16 = 0.1; // 150 BPM
const out = path.join(import.meta.dirname, "out");
fs.mkdirSync(out, { recursive: true });

// ───────────────────────── tools ─────────────────────────
let seed = 0x2f6e2b1;
const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return ((seed >>> 0) / 4294967296) * 2 - 1; };
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** RBJ biquad: lp, hp, bp (constant peak gain) or peak (with a gain in dB). */
class Biquad {
  constructor(type, f, q = 0.707, db = 0) { this.type = type; this.db = db; this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set(f, q); }
  set(f, q = this.q) {
    this.q = q;
    const w = (TAU * clamp(f, 10, SR * 0.45)) / SR, c = Math.cos(w), a = Math.sin(w) / (2 * q);
    let b0, b1, b2, a0 = 1 + a, a1 = -2 * c, a2 = 1 - a;
    if (this.type === "lp") { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; }
    else if (this.type === "hp") { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; }
    else if (this.type === "bp") { b0 = a; b1 = 0; b2 = -a; }
    else { const A = 10 ** (this.db / 40); b0 = 1 + a * A; b1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a2 = 1 - a / A; }
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = a1 / a0; this.a2 = a2 / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}

// buses, mixed at the end; SEND feeds the room
const bus = () => [new Float32Array(N), new Float32Array(N)];
const DRUMS = bus(), BASS = bus(), PAD = bus(), ARP = bus(), LEAD = bus(), FX = bus(), UI = bus(), SEND = bus();
const BUSES = { drums: DRUMS, bass: BASS, pad: PAD, arp: ARP, lead: LEAD, fx: FX, ui: UI };
const kicks = []; // the music ducks a little under each kick

/** Adds a mono voice at time t: fn(k, i) gives sample i (k seconds since its start). */
function voice(target, ts, len, fn, { pan = 0, gain = 1, send = 0 } = {}) {
  const t = filmT(ts);
  if (t === null) return;
  const s0 = Math.round(t * SR), n = Math.round(len * SR);
  const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4), gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
  for (let i = 0; i < n; i++) {
    const j = s0 + i;
    if (j < 0) continue;
    if (j >= N) break;
    const v = fn(i / SR, i);
    target[0][j] += v * gl; target[1][j] += v * gr;
    if (send) { SEND[0][j] += v * gl * send; SEND[1][j] += v * gr * send; }
  }
}

/** A band-limited saw (polyBLEP), phase in [0, 1). */
function blep(t, dt) {
  if (t < dt) { t /= dt; return t + t - t * t - 1; }
  if (t > 1 - dt) { t = (t - 1) / dt; return t * t + t + t + 1; }
  return 0;
}
function sawOsc(f) { let ph = Math.random(); const dt = f / SR; return () => { const v = 2 * ph - 1 - blep(ph, dt); ph += dt; if (ph >= 1) ph -= 1; return v; }; }

// ───────────────────────── drums ─────────────────────────
function kick(t, g = 1) {
  if (filmT(t) !== null) kicks.push([filmT(t), g]);
  let ph = 0;
  voice(DRUMS, t, 0.5, (k) => {
    const f = 46 + 130 * Math.exp(-k * 32);
    ph += (TAU * f) / SR;
    const body = Math.sin(ph) * Math.exp(-k * 6.5);
    const click = k < 0.004 ? rnd() * (1 - k / 0.004) * 0.5 : 0;
    return Math.tanh((body * 1.3 + click) * 1.2) * 0.95 * g;
  });
}
function clap(t, g = 0.5, pan = 0) {
  const bp = new Biquad("bp", 1400, 1.1), hp = new Biquad("hp", 600);
  voice(DRUMS, t, 0.35, (k) => {
    let e = 0;
    for (const o of [0, 0.009, 0.018]) if (k >= o) e = Math.max(e, Math.exp(-(k - o) * 180));
    e = Math.max(e, 0.55 * Math.exp(-k * 14) * (k > 0.02 ? 1 : 0));
    return hp.run(bp.run(rnd())) * e * 2.2 * g;
  }, { pan, send: 0.25 });
}
function hat(t, g = 0.12, open = false, pan = 0.25) {
  const hp = new Biquad("hp", 7500), pk = new Biquad("peak", 10500, 1, 4);
  voice(DRUMS, t, open ? 0.35 : 0.08, (k) => pk.run(hp.run(rnd())) * Math.exp(-k * (open ? 9 : 55)) * g, { pan });
}
function snare(t, g = 0.4) { // for the build-up rolls
  const bp = new Biquad("bp", 2200, 0.8);
  let ph = 0;
  voice(DRUMS, t, 0.2, (k) => { ph += (TAU * 190) / SR; return (bp.run(rnd()) * 1.6 + Math.sin(ph) * 0.5) * Math.exp(-k * 28) * g; }, { send: 0.15 });
}

// ───────────────────────── tones ─────────────────────────
/** Sub and a filtered saw an octave up; ducked under the kicks in the mix. */
function bassNote(t, m, len, g = 0.42) {
  const f = mtof(m), saw = sawOsc(f * 2), lp = new Biquad("lp", 380, 0.9);
  let ph = 0;
  voice(BASS, t, len + 0.05, (k) => {
    ph += (TAU * f) / SR;
    const env = Math.min(1, k / 0.006) * (k > len - 0.03 ? Math.max(0, (len + 0.02 - k) / 0.05) : 1);
    lp.set(260 + 900 * Math.exp(-k * 18), 0.9);
    return (Math.sin(ph) * 0.85 + lp.run(saw()) * 0.35) * env * g;
  });
}
/** A warm pad chord: detuned saws through a soft low-pass, slow in and out. */
function pad(t, notes, len, g = 0.06, cut = 1700, att = 0.5) {
  notes.forEach((m, n) => {
    for (let d = 0; d < 3; d++) {
      const det = [-0.11, 0, 0.12][d], pan = clamp(-0.6 + (n * 3 + d) * 0.13, -0.7, 0.7);
      const saw = sawOsc(mtof(m + det)), lp = new Biquad("lp", cut, 0.6), lp2 = new Biquad("lp", cut * 1.4, 0.6);
      voice(PAD, t, len + 1.2, (k) => {
        const env = Math.min(1, k / att) * (k > len ? Math.exp(-(k - len) * 3.5) : 1);
        return lp2.run(lp.run(saw())) * env * g;
      }, { pan, send: 0.35 });
    }
  });
}
/** A plucked saw: the filter snaps shut, a dotted-eighth echo to the other side. */
function pluck(t, m, g = 0.09, pan = 0, bright = 1) {
  const saw = sawOsc(mtof(m)), lp = new Biquad("lp", 3000, 1.2);
  const f = (k) => { lp.set(500 + 4200 * bright * Math.exp(-k * 16), 1.2); return lp.run(saw()) * Math.exp(-k * 7) * Math.min(1, k / 0.002) * g; };
  voice(ARP, t, 0.7, f, { pan, send: 0.2 });
  const saw2 = sawOsc(mtof(m)), lp2 = new Biquad("lp", 1500, 1);
  voice(ARP, t + 0.3, 0.6, (k) => { lp2.set(400 + 2000 * bright * Math.exp(-k * 16), 1); return lp2.run(saw2()) * Math.exp(-k * 8) * g * 0.35; }, { pan: -pan || 0.4, send: 0.3 });
}
/** A bell (two-operator FM): the hook and the logo's four notes. */
function bell(t, m, g = 0.12, pan = 0, len = 2.2, target = LEAD) {
  const f = mtof(m);
  let pc = 0, pm = 0;
  voice(target, t, len, (k) => {
    pm += (TAU * f * 3.5) / SR;
    const idx = 2.6 * Math.exp(-k * 5);
    pc += (TAU * f) / SR;
    return Math.sin(pc + idx * Math.sin(pm)) * Math.exp(-k * 2.2) * Math.min(1, k / 0.003) * g;
  }, { pan, send: 0.35 });
}
/** A short chord stab for the hits. */
function stab(t, notes, g = 0.12) {
  for (const m of notes) {
    const saw = sawOsc(mtof(m)), saw2 = sawOsc(mtof(m + 0.1)), lp = new Biquad("lp", 2400, 0.8);
    voice(PAD, t, 1.4, (k) => { lp.set(600 + 3800 * Math.exp(-k * 5), 0.8); return lp.run(saw() + saw2()) * Math.exp(-k * 2.4) * g; }, { pan: (m % 5) / 5 - 0.4, send: 0.4 });
  }
}

// ───────────────────────── effects ─────────────────────────
function impact(t, g = 0.8) {
  let ph = 0;
  voice(FX, t, 2.2, (k) => { ph += (TAU * (40 + 60 * Math.exp(-k * 10))) / SR; return Math.sin(ph) * Math.exp(-k * 2.6) * g; });
  const hp = new Biquad("hp", 2500);
  voice(FX, t, 2.4, (k) => hp.run(rnd()) * Math.exp(-k * 2.2) * Math.min(1, k / 0.004) * g * 0.22, { send: 0.4 });
}
function riser(t0, t1, g = 0.18) { // noise swept up, and a tone rising, into t1
  const bp = new Biquad("bp", 400, 2.5);
  let ph = 0;
  voice(FX, t0, t1 - t0, (k) => {
    const p = k / (t1 - t0);
    bp.set(300 + 7000 * p * p, 2.5);
    ph += (TAU * (180 + 900 * p * p)) / SR;
    return (bp.run(rnd()) * 1.4 + Math.sin(ph) * 0.15 * p) * p * p * g;
  }, { send: 0.2 });
}
function swell(t, len = 1, g = 0.12) { // a reverse cymbal into t
  const hp = new Biquad("hp", 3000);
  voice(FX, t - len, len, (k) => hp.run(rnd()) * (k / len) ** 2.5 * g, { send: 0.3 });
}
function whoosh(t, len = 0.5, g = 0.12, up = true, pan = 0) {
  const bp = new Biquad("bp", 800, 1.4);
  voice(FX, t, len, (k) => { const p = k / len; bp.set(up ? 400 + 4200 * p : 4600 - 4200 * p, 1.4); return bp.run(rnd()) * Math.sin(Math.PI * p) * g; }, { pan, send: 0.2 });
}
// the interface
function key(t, g = 0.05, pan = 0) { // a keyboard key
  const bp = new Biquad("bp", 2600 + 1400 * Math.abs(rnd()), 2);
  let ph = 0;
  const f = 180 + 60 * Math.abs(rnd());
  voice(UI, t, 0.05, (k) => { ph += (TAU * f) / SR; return (bp.run(rnd()) * 1.4 + Math.sin(ph) * 0.4) * Math.exp(-k * 140) * g; }, { pan });
}
function typing(t0, text, cps, g = 0.05) { for (let i = 0; i < text; i++) key(t0 + i / cps + Math.abs(rnd()) * 0.012, g * (0.7 + 0.3 * Math.abs(rnd())), rnd() * 0.2); }
function uiClick(t, g = 0.16) {
  const bp = new Biquad("bp", 3200, 2);
  voice(UI, t, 0.04, (k) => bp.run(rnd()) * Math.exp(-k * 180) * g * 2);
  voice(UI, t + 0.055, 0.04, (k) => bp.run(rnd()) * Math.exp(-k * 200) * g * 1.3);
}
function pop(t, g = 0.12, f0 = 900, pan = 0) { // something lands: a soft tap (filtered noise) with a little low body, no pitch sweep
  const bp = new Biquad("bp", f0 * 1.6, 1.1), lp = new Biquad("lp", f0 * 0.5, 0.8);
  let ph = 0;
  voice(UI, t, 0.14, (k) => {
    ph += (TAU * f0 * 0.22) / SR;
    return (bp.run(rnd()) * 1.5 * Math.exp(-k * 75) + lp.run(Math.sin(ph)) * 0.9 * Math.exp(-k * 34)) * Math.min(1, k / 0.0015) * g;
  }, { pan, send: 0.12 });
}
function tick(t, g = 0.04, f = 3200) { const bp = new Biquad("bp", f, 3); voice(UI, t, 0.02, (k) => bp.run(rnd()) * Math.exp(-k * 300) * g * 3); }
function chime(t, g = 0.06) { bell(t, 96, g, 0.3, 1.2, UI); bell(t + 0.06, 100, g * 0.7, -0.3, 1.2, UI); }
function slide(t0, t1, g = 0.04) { // a slider dragged: a soft tone rising
  let ph = 0;
  voice(UI, t0, t1 - t0, (k) => { const p = k / (t1 - t0); ph += (TAU * (500 + 500 * p)) / SR; return Math.sin(ph) * Math.sin(Math.PI * p) * g; });
}

// ───────────────────────── the score ─────────────────────────
const C = {
  F: { pad: [53, 57, 60, 64], bass: 41, arp: [65, 69, 72, 76] },
  Am: { pad: [55, 57, 60, 64], bass: 45, arp: [64, 67, 69, 72] },
  Dm: { pad: [53, 57, 60, 62], bass: 38, arp: [62, 65, 69, 72] },
  Bb: { pad: [53, 58, 62, 65], bass: 34, arp: [62, 65, 69, 70] },
  C: { pad: [52, 55, 60, 64], bass: 36, arp: [60, 64, 67, 72] },
  Csus: { pad: [53, 55, 60, 65], bass: 36, arp: [60, 65, 67, 72] },
};
const LOOP = ["F", "Am", "Dm", "Bb"];
const DARK = ["Dm", "Bb", "F", "C"];
const at = (b, beat = 0) => b * BAR + beat * BEAT;

// which chord each bar plays, and how full the band is ("intro", "half", "light", "full", "dip", "dark", "hits", "end")
const BARS = [];
for (let b = 0; b < 44; b++) {
  let ch, mode;
  if (b < 4) { ch = LOOP[b]; mode = "intro"; }
  else if (b === 4) { ch = "Csus"; mode = "build"; }
  else if (b < 8) { ch = LOOP[(b - 5) % 4]; mode = "full"; }          // 8.0  the name
  else if (b < 15) { ch = LOOP[(b - 8) % 4]; mode = "light"; }        // 12.8 the workshop
  else if (b < 30) { ch = LOOP[(b - 15) % 4]; mode = b >= 16 ? "lead" : "full"; } // 24.0 the desk, 38.4 sharing
  else if (b === 30) { ch = "Csus"; mode = "dip"; }                   // 48.0 还不止这些
  else if (b < 33) { ch = DARK[(b - 31) % 4]; mode = "dark"; }        // 49.6 the market
  else if (b < 36) { ch = ["F", "C", "Csus"][b - 33]; mode = "hits"; } // 52.8 免费 开源 不收集任何数据
  else if (b < 38) { ch = LOOP[(b - 36) % 4]; mode = "lead"; }        // 57.6 轮到你了
  else if (b === 38) { ch = "Dm"; mode = "lead"; }
  else { ch = "F"; mode = "end"; }                                    // 61.6 the logo, 62.4 the name
  BARS.push([ch, mode]);
}
// the market's last bar before the hits keeps going into them
BARS[33] = ["F", "dark"];

const HOOK = [[0, 72, 2], [2, 77, 2], [4, 76, 1], [5, 74, 1], [6, 72, 2], [8, 76, 2], [10, 79, 2], [12, 76, 1], [13, 74, 1], [14, 72, 2],
  [16, 77, 2], [18, 74, 2], [20, 72, 1], [21, 69, 1], [22, 72, 2], [24, 74, 2], [26, 72, 2], [28, 70, 2], [30, 69, 2]];
const ARP_STEPS = [0, 1, 2, 3, 2, 1, 2, 3];

BARS.forEach(([name, mode], b) => {
  const t = at(b), c = C[name];
  // pad: always but in the hits' gaps
  if (mode !== "hits") pad(t, c.pad, BAR, mode === "intro" || mode === "dip" ? 0.05 : mode === "end" ? 0.06 : 0.045, mode === "dip" ? 700 : mode === "intro" ? 1100 : 1800, mode === "intro" ? 0.7 : 0.25);
  if (mode === "end") return;
  // arpeggio: eighths, the filter opening once the band is in
  const arpOn = mode !== "dip" && mode !== "hits";
  if (arpOn) for (let i = 0; i < 8; i++) {
    const m = c.arp[ARP_STEPS[i]] + (i >= 4 && mode !== "intro" ? 12 : 0);
    const g = mode === "intro" ? 0.08 : mode === "light" ? 0.1 : mode === "dark" ? 0.13 : 0.12;
    pluck(t + i * E8, m, g, i % 2 ? 0.35 : -0.35, mode === "intro" ? 0.35 : mode === "dark" ? 0.8 : 1);
  }
  // drums and bass
  if (mode === "full" || mode === "light" || mode === "lead") {
    kick(t, 1); kick(t + 1.5 * BEAT, 0.75);
    if (mode !== "light" || b >= 11) clap(t + 2 * BEAT, mode === "light" ? 0.35 : 0.5);
    for (let i = 0; i < 8; i++) hat(t + i * E8 + E8 * 0.5 * 0, i % 2 ? 0.1 : 0.05, i === 7, 0.25);
    if (b % 2 === 1) kick(t + 3.5 * BEAT, 0.55);
    for (let i = 0; i < 8; i++) if (i % 2 === 1 || i === 0) bassNote(t + i * E8, c.bass + (i === 0 ? 0 : 12 * (i === 5 ? 1 : 0)), E8 * 0.9, i === 0 ? 0.45 : 0.32);
  }
  if (mode === "dark") {
    for (let i = 0; i < 4; i++) kick(t + i * BEAT, i === 0 ? 1 : 0.85);
    clap(t + BEAT, 0.45); clap(t + 3 * BEAT, 0.5);
    for (let i = 0; i < 8; i++) hat(t + i * E8, i % 2 ? 0.11 : 0.05, i % 4 === 3, -0.2);
    for (let i = 0; i < 8; i++) bassNote(t + i * E8, c.bass + (i % 2 ? 12 : 0), E8 * 0.85, i % 2 ? 0.28 : 0.45);
  }
  if (mode === "intro" && b >= 2) for (let i = 0; i < 4; i++) hat(t + i * BEAT + E8, 0.035, false, 0.3);
  if (mode === "build") {
    for (let i = 0; i < 16; i++) snare(t + i * S16, 0.08 + 0.3 * (i / 16) ** 2);
    bassNote(t, c.bass, BAR - 0.05, 0.3);
  }
  // the hook: four bars, one for each chord of the loop, so it follows whichever chord the bar plays
  if (mode === "lead") {
    const phase = LOOP.indexOf(name);
    if (phase >= 0) for (const [e, m, l] of HOOK) if (Math.floor(e / 8) === phase) bell(t + (e % 8) * E8, m, 0.085, 0.15, Math.min(2.2, l * E8 + 0.9));
  }
});

// ── the big moments ──
riser(6.1, 8.0, 0.2); swell(8.0, 1.6, 0.12);
impact(8.0, 0.9); clap(8.0, 0.4);
[65, 69, 72, 77].forEach((m, i) => bell(10.0 + i * 0.2, m, 0.12, (i - 1.5) * 0.25, 2.4)); // the logo's four pieces
bell(11.2, 84, 0.1, 0, 2.5);                                                               // 2.0
swell(12.8, 0.8, 0.08);
// the dip and the dark
swell(49.6, 1.6, 0.16); riser(48.4, 49.6, 0.12); impact(49.6, 0.85);
// 免费 开源 不收集任何数据: three hits, quiet between
for (const [t, ch] of [[53.6, [53, 58, 62, 65, 70]], [54.4, [55, 60, 64, 67, 72]], [55.2, [50, 57, 62, 65, 69]]]) { impact(t, 0.75); kick(t, 1); stab(t, ch, 0.09); }
bassNote(53.6, 34, 0.7, 0.5); bassNote(54.4, 36, 0.7, 0.5); bassNote(55.2, 38, 0.75, 0.5);
riser(56.0, 57.6, 0.2); swell(57.6, 1.2, 0.14); impact(57.6, 0.7);
// the end: the logo's notes again, the name on a big chord that rings out
[65, 69, 72, 77].forEach((m, i) => bell(61.6 + i * 0.07, m, 0.1, (i - 1.5) * 0.25, 3)); // the logo bursts out
swell(62.4, 0.8, 0.12); impact(62.4, 0.6);
pad(62.4, [41, 53, 57, 60, 64, 67], 6.8, 0.055, 2200, 0.08);
bassNote(62.4, 29, 4.5, 0.5);
[77, 81, 84, 88, 91].forEach((m, i) => bell(62.4 + i * 0.4, m, 0.05, (i % 2 ? 0.4 : -0.4), 3));
whoosh(64.45, 0.8, 0.06, true); pop(65.25, 0.05, 900);                                      // the group photo, the address

// ── the interface and the moving letters, as the picture has it (launch-2.0-scenes.js) ──
const landed = (at, n = 1, gap = 0.035, f0 = 900, g = 0.03) => { for (let i = 0; i < n; i++) pop(at + 0.14 + i * gap, g * (0.8 + 0.2 * Math.abs(rnd())), f0 + 60 * i, rnd() * 0.4); };
// the hook
landed(0.4, 2, 0.035, 760); landed(0.6, 2, 0.035, 820); landed(0.8, 4, 0.035, 900); landed(1.2, 4, 0.035, 980);   // 想要一个只属于你的桌面？ drops in
for (let i = 0; i < 8; i++) pop(0.75 + ((i * 3) % 8) * 0.055 + 0.05, 0.035, 1300 + i * 90, ((i % 4) - 1.5) * 0.4); // the widgets pop up round it
whoosh(1.85, 0.5, 0.06, true); whoosh(2.0, 0.45, 0.07, true, 0.3);                        // they fly off; the letters blow apart
whoosh(2.05, 0.4, 0.05, false, -0.3); landed(2.25, 4, 0.04, 700, 0.025);                 // and come back as 以前，你得会写
whoosh(2.5, 0.35, 0.05, true, -0.5); whoosh(2.58, 0.35, 0.05, true, 0.5);                 // the braces
key(2.85, 0.05); key(3.05, 0.05); tick(3.05, 0.05, 5200); key(3.3, 0.06);                 // 代 # → 码
pop(3.66, 0.09, 320); tick(3.66, 0.05, 2400);                                             // the braces snap shut
whoosh(3.8, 0.6, 0.08, false);                                                           // and it all falls
pop(4.4, 0.08, 500); chime(4.4, 0.03);                                                    // 现在
landed(5.2, 2, 0.035, 820); landed(5.45, 3, 0.035, 940);                                  // 只要一句话
whoosh(6.0, 0.5, 0.06, true, -0.4); whoosh(6.05, 0.6, 0.08, true, 0.3);                   // the wave; the prompt swings in
pop(6.62, 0.06, 1100);                                                                    // the letters land in it
// FullWidget
for (let i = 0; i < 4; i++) pop(10.16 + i * 0.2, 0.05, 420 + i * 60, (i - 1.5) * 0.3);    // the logo's pieces land (with their bells)
whoosh(12.38, 0.5, 0.08, true); swell(12.85, 0.45, 0.06);                                 // blown apart, the iris closes
// the AI workshop
whoosh(13.1, 0.6, 0.05, false, 0.4);                                                      // the wishes swirl in
typing(14.25, 21, 20, 0.05); uiClick(16.0); whoosh(16.05, 0.7, 0.1, true);                // sent: the prompt grows into the window
pop(16.35, 0.05, 1100);
for (let i = 0; i < 14; i++) tick(17.1 + i * 0.07 * (1 + i / 10), 0.035, 2600 + i * 80);  // the odometer
pop(17.0, 0.05, 1200); pop(17.5, 0.05, 1300); pop(18.0, 0.05, 1400);                      // ✓ ✓ ✓
chime(18.25, 0.05); tick(18.25, 0.04, 3000);                                              // a new fan rolls on
landed(18.4, 3, 0.035, 860); landed(18.62, 2, 0.035, 980);                                // 指哪，改哪
whoosh(19.05, 0.45, 0.05, false);
uiClick(19.75); pop(19.78, 0.06, 1000); whoosh(19.85, 0.4, 0.06, true, 0.5);              // the frame snaps on, the panel swings in
uiClick(20.8); pop(20.82, 0.05, 1500); slide(21.2, 21.75); uiClick(22.4);
whoosh(22.45, 0.5, 0.08, true); pop(22.8, 0.07, 1100);                                    // the widget jumps out
whoosh(22.9, 0.9, 0.09, false, -0.3);                                                     // the window falls away
// one sentence, a whole desk
landed(24.0, 2, 0.035, 760); landed(24.2, 4, 0.035, 860);                                 // 不止一个组件
whoosh(24.55, 0.5, 0.09, true, 0.6); pop(24.55, 0.06, 600);                               // the widget's knocked away
whoosh(24.6, 0.45, 0.05, false, -0.3);                                                    // 而是一整套桌面
whoosh(25.55, 0.65, 0.1, true); swell(26.05, 0.5, 0.06);                                  // through 桌面 into the night desk
whoosh(26.15, 0.35, 0.04, true);
typing(26.4, 18, 24, 0.05); uiClick(27.4); whoosh(27.45, 0.35, 0.04, false);
whoosh(27.75, 0.65, 0.07, false);                                                         // the band of light runs down
for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) pop(27.75 + ((r * 360 + 260) / 1560) * 0.62 + c * 0.05, 0.045, ["2,0", "2,1", "2,2", "0,1"].includes(`${c},${r}`) ? 700 : 1300, (c - 1) * 0.5);
pop(27.95, 0.05, 900);                                                                    // 先看懂你的桌布
tick(28.85, 0.05, 4200); whoosh(29.0, 0.3, 0.04, false); pop(29.3, 0.06, 1500); chime(29.3, 0.04); // a colour off the moon
whoosh(29.9, 0.3, 0.04, false);
[30.0, 30.4, 30.8, 31.2].forEach((t, i) => { whoosh(t, 0.35, 0.05, true, (i % 2 ? 0.3 : -0.3)); pop(t + 0.35, 0.1, 600 + i * 150, (i % 2 ? 0.3 : -0.3)); }); // thrown in, landing
whoosh(37.1, 1.3, 0.08, false);                                                           // down into the wall
// desks to share, a theme of your own
for (let i = 0; i < 12; i++) pop(37.95 + 0.06 + i * 0.03, 0.03, 900 + (i % 4) * 150, ((i % 4) - 1.5) * 0.4);
whoosh(38.85, 0.6, 0.05, true); whoosh(40.0, 0.4, 0.05, true, 0.3);
[40.75, 40.95, 41.15].forEach((t, i) => whoosh(t, 0.42, 0.045, i % 2 === 0, (i - 1) * 0.5)); // cards turning over
pop(41.4, 0.04, 1200); uiClick(41.55); pop(41.65, 0.06, 1000); uiClick(42.35); whoosh(42.4, 0.9, 0.1, true); // taken
landed(43.25, 3, 0.035, 820); landed(43.45, 2, 0.035, 900); landed(43.62, 2, 0.035, 1000); // 一键，就是你的
whoosh(44.05, 0.4, 0.05, true); whoosh(44.62, 0.35, 0.04, true, 0.4);                    // → 主题，也自己做
whoosh(44.75, 0.45, 0.06, true, 0.6);                                                     // the theme editor
uiClick(45.55); whoosh(45.6, 1.1, 0.05, true, -0.4); uiClick(46.15); whoosh(46.2, 1.1, 0.05, true, -0.4); // the rings
slide(46.45, 46.95); uiClick(47.35); pop(47.55, 0.07, 1100);
whoosh(47.7, 0.4, 0.06, true);                                                            // a warm circle over everything
// and there's more
pop(48.24, 0.06, 700); pop(48.3, 0.05, 760); pop(48.36, 0.05, 820); landed(48.42, 2, 0.035, 980, 0.04); // 还不止这些
whoosh(49.1, 0.5, 0.08, true);                                                            // the page turns
for (let i = 0; i < 11; i++) whoosh(49.62 + i * 0.045, 0.3, 0.012, true, ((i % 5) - 2) * 0.3); // the cards fly out into the ring
[50.4, 50.6, 50.8, 51.0].forEach((t, i) => pop(t + 0.05, 0.04, 1000 + i * 120, (i - 1.5) * 0.3));
whoosh(53.0, 0.6, 0.08, true);                                                            // blown apart, the ring rushes past
[55.65, 55.8, 55.95].forEach((t, i) => pop(t + 0.05, 0.035, 1400 + i * 100));
whoosh(56.25, 1.0, 0.05, true, -0.5); whoosh(56.6, 1.0, 0.05, true, 0.5);                  // the words run round the ring
// your turn
landed(57.75, 3, 0.035, 760); [58.0, 58.05, 58.1, 58.15].forEach((t, i) => pop(t + 0.08, 0.04, 900 + i * 90));
whoosh(59.2, 0.45, 0.06, true);                                                           // → 你想要什么样的桌面？
whoosh(61.1, 0.5, 0.07, false); pop(61.6, 0.08, 500);                                     // drawn into a point, and the logo bursts out
landed(63.6, 3, 0.03, 900, 0.025); landed(63.75, 6, 0.03, 1000, 0.025);
for (let i = 0; i < 6; i++) { const side = i % 2 ? 0.6 : -0.6; whoosh(64.55 + i * 0.08 - 0.05, 0.3, 0.04 * (1 - i * 0.08), true, side); pop(64.75 + i * 0.08, 0.05 * (1 - i * 0.08), 700 + i * 60, side); } // the group photo
chime(65.2, 0.035);

// ───────────────────────── mixing ─────────────────────────
function chain(b, filters) { for (let c = 0; c < 2; c++) { const fl = filters(); for (let j = 0; j < N; j++) { let v = b[c][j]; for (const f of fl) v = f.run(v); b[c][j] = v; } } }
chain(BASS, () => [new Biquad("hp", 30), new Biquad("lp", 1800)]);
chain(PAD, () => [new Biquad("hp", 140), new Biquad("peak", 3000, 0.8, 1.5)]);
chain(ARP, () => [new Biquad("hp", 220)]);
chain(DRUMS, () => [new Biquad("peak", 60, 1, 2)]);

// how loud each part is, K-weighted like a loudness meter (BS.1770 at 48 kHz, ungated)
function loud(b, a, z) {
  let s = 0;
  for (let c = 0; c < 2; c++) {
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, u1 = 0, u2 = 0, w1 = 0, w2 = 0;
    for (let j = Math.round(a * SR); j < Math.round(z * SR); j++) {
      const x = b[c][j];
      const y = 1.53512485958697 * x - 2.69169618940638 * x1 + 1.19839281085285 * x2 + 1.69065929318241 * y1 - 0.73248077421585 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      const w = y - 2 * u1 + u2 + 1.99004745483398 * w1 - 0.99007225036621 * w2;
      u2 = u1; u1 = y; w2 = w1; w1 = w;
      s += w * w;
    }
  }
  return -0.691 + 10 * Math.log10(s / ((z - a) * SR) + 1e-12);
}
for (const [a, z] of [[0, 8], [8, 12.8], [12.8, 24], [24, 32], [33.6, 43.2], [43.2, 44.8], [44.8, 48.8], [52.8, 56.8], [57.6, 63.2]]) console.log(`${a}–${z} s: ` + Object.entries(BUSES).map(([k, b]) => `${k} ${loud(b, a, z).toFixed(1)}`).join(", "));

// the band ducks under each kick (sidechain), so the kicks punch and the bass breathes
const duck = new Float32Array(N).fill(1);
for (const [t, g] of kicks) { const s0 = Math.round(t * SR); for (let i = 0; i < SR * 0.3 && s0 + i < N; i++) duck[s0 + i] = Math.min(duck[s0 + i], 1 - 0.55 * g * Math.exp(-i / SR / 0.09)); }
const mix = [new Float32Array(N), new Float32Array(N)];
for (let c = 0; c < 2; c++) for (let j = 0; j < N; j++) mix[c][j] = DRUMS[c][j] * 0.75 + FX[c][j] + UI[c][j] * 1.6 + LEAD[c][j] + (BASS[c][j] + PAD[c][j] + ARP[c][j]) * duck[j];

// a room (Freeverb-style: combs into all-passes), fed without its lows so it stays clear
function reverb(x, offset) {
  const hp = new Biquad("hp", 260);
  const combs = [1557, 1617, 1491, 1422, 1277, 1356, 1188, 1116].map((d) => ({ buf: new Float32Array(d + offset), i: 0, f: 0 }));
  const alls = [556, 441, 341, 225].map((d) => ({ buf: new Float32Array(d + offset), i: 0 }));
  const y = new Float32Array(N), fb = 0.86, damp = 0.35;
  for (let j = 0; j < N; j++) {
    const xin = hp.run(x[j]);
    let s = 0;
    for (const c of combs) { const o = c.buf[c.i]; c.f = o * (1 - damp) + c.f * damp; c.buf[c.i] = xin + c.f * fb; c.i = (c.i + 1) % c.buf.length; s += o; }
    s *= 0.12;
    for (const a of alls) { const o = a.buf[a.i]; const v = -s + o; a.buf[a.i] = s + o * 0.5; a.i = (a.i + 1) % a.buf.length; s = v; }
    y[j] = s;
  }
  return y;
}
const rv = [reverb(SEND[0], 0), reverb(SEND[1], 23)];
for (let c = 0; c < 2; c++) for (let j = 0; j < N; j++) mix[c][j] += rv[c][j] * 0.75;

// the end: a fade under the last chord
for (let c = 0; c < 2; c++) for (let j = Math.round((DUR - 2.4) * SR); j < N; j++) mix[c][j] *= Math.max(0, (N - j) / (SR * 2.4));

// gain staging, then a gentle limiter: only the loudest transients reach the soft clip
let raw = 0;
for (let c = 0; c < 2; c++) for (let j = 0; j < N; j++) raw = Math.max(raw, Math.abs(mix[c][j]));
const pre = 1.2 / raw;
let peak = 0;
for (let c = 0; c < 2; c++) for (let j = 0; j < N; j++) { const v = Math.tanh(mix[c][j] * pre); mix[c][j] = v; peak = Math.max(peak, Math.abs(v)); }
const norm = 0.891 / peak;

// 24-bit stereo WAV
const data = Buffer.alloc(N * 2 * 3);
for (let j = 0, o = 0; j < N; j++) for (let c = 0; c < 2; c++, o += 3) data.writeIntLE(Math.round(clamp(mix[c][j] * norm, -1, 1) * 8388607), o, 3);
const head = Buffer.alloc(44);
head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVE", 8); head.write("fmt ", 12);
head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(SR, 24);
head.writeUInt32LE(SR * 6, 28); head.writeUInt16LE(6, 32); head.writeUInt16LE(24, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
const wav = path.join(out, "launch-2.0-music.wav");
fs.writeFileSync(wav, Buffer.concat([head, data]));
console.log(`${path.relative(process.cwd(), wav)}: ${DUR} s, ${kicks.length} kicks, raw peak ${raw.toFixed(2)}`);

if (process.argv.includes("--mux")) {
  const root = path.resolve(import.meta.dirname, "..");
  const ff = [path.join(root, ".tools", "ffmpeg", "bin", "ffmpeg.exe")].find((p) => fs.existsSync(p)) || "ffmpeg";
  const video = path.join(out, "FullWidget-2.0-launch.mp4");
  if (!fs.existsSync(video)) throw new Error("no video yet: node promo/render.mjs --page launch-2.0.html --lang zh-CN --to 70.4 --out promo/out/FullWidget-2.0-launch.mp4");
  const result = video.replace(/\.mp4$/, ".music.mp4");
  const r = spawnSync(ff, ["-y", "-loglevel", "error", "-i", video, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy",
    "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "48000", "-c:a", "aac", "-b:a", "256k", "-shortest", "-movflags", "+faststart", result], { stdio: "inherit" });
  if (r.status !== 0) throw new Error("ffmpeg failed");
  console.log(`${path.relative(process.cwd(), result)}: ${(fs.statSync(result).size / 1048576).toFixed(1)} MB`);
}
