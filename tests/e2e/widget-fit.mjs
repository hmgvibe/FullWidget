// Every built-in widget, fresh (as "one sentence, a whole desk" puts it on the screen), at its
// minimum, at the size "s" gives it and at its own size: no text or control is cut off. Something
// that only shows after scrolling (a list, a form at the minimum) is fine; something past the
// card's edge, or above the top of a box that centres what overflows it, is not (ST-10).
//   node tests/e2e/widget-fit.mjs [widget ids...]      (the Debug build: dotnet build src/FullWidget)
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

// cut on purpose
const allowed = {
  "fullwidget.flipclock": "each flap shows half a digit",
};
const ROOT = path.resolve(import.meta.dirname, "../..");
const only = process.argv.slice(2);
const ids = fs.readdirSync(path.join(ROOT, "widgets"))
  .map((d) => path.join(ROOT, "widgets", d, "widget.json"))
  .filter((f) => fs.existsSync(f))
  .map((f) => JSON.parse(fs.readFileSync(f, "utf8")))
  .filter((m) => !only.length || only.includes(m.id) || only.includes(m.id.split(".")[1]));

// PlanLayout.SizeOf for "s" on a 1920×1032 work area: 80%, within min/max, half the width, 60% of the height
const sizeS = (s) => {
  const W = 1920, H = 1032;
  const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
  if (s.resizable === false) return [s.width, s.height];
  return [Math.round(clamp(s.width * 0.8, s.minWidth ?? 80, Math.min(s.maxWidth ?? 4000, W / 2))),
          Math.round(clamp(s.height * 0.8, s.minHeight ?? 48, Math.min(s.maxHeight ?? 4000, H * 0.6)))];
};

const probe = `(() => {
  const W = innerWidth, H = innerHeight, out = { cut: [], scroll: [] };
  const label = (e) => (e.id ? "#" + e.id : e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\\s+/)[0] : e.tagName.toLowerCase()) + (e.textContent.trim() ? " “" + e.textContent.trim().slice(0, 18) + "”" : "");
  const visible = (e) => { const cs = getComputedStyle(e); return cs.visibility !== "hidden" && cs.display !== "none" && e.getClientRects().length > 0 && parseFloat(cs.opacity) > 0.05; };
  const leaves = [...document.body.querySelectorAll("*")].filter((e) =>
    visible(e) && !e.closest("[hidden]") &&
    (/^(INPUT|SELECT|BUTTON|TEXTAREA)$/.test(e.tagName) || ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !/^(SCRIPT|STYLE|OPTION)$/.test(e.tagName))));
  for (const e of leaves) {
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    // the nearest box that clips it
    let clip = null;
    for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a);
      if (/(auto|scroll|hidden|clip)/.test(cs.overflowX + cs.overflowY)) { clip = a; break; }
    }
    const scroller = clip && /(auto|scroll)/.test(getComputedStyle(clip).overflowY + getComputedStyle(clip).overflowX);
    const box = clip ? clip.getBoundingClientRect() : { top: 0, left: 0, right: W, bottom: H };
    const past = r.bottom > Math.min(H, box.bottom) + 2 || r.right > Math.min(W, box.right) + 2;
    const above = r.top < Math.max(0, box.top) - 2 || r.left < Math.max(0, box.left) - 2;
    if (!past && !above) continue;
    // clipped by a box that is itself inside the card, on purpose (an ellipsis, a list that scrolls)
    if (clip && !scroller && box.bottom <= H + 2 && box.right <= W + 2 && !above) continue;
    if (scroller && !above && box.bottom <= H + 2 && box.right <= W + 2) { out.scroll.push(label(e)); continue; }
    if (scroller && above && clip.scrollTop === 0 && clip.scrollLeft === 0) { out.cut.push(label(e) + " (above, can't scroll to)"); continue; }
    if (scroller && above) continue;
    out.cut.push(label(e));
  }
  return out;
})()`;

const p = new Profile("widget-fit").reset();
await p.start();
for (const m of ids) {
  const s = m.size ?? {};
  try {
    p.cmd("add " + m.id);
    const w = await p.page(widgetHost(m.id), { timeout: 15000 });
    await sleep(1500);
    const sizes = s.resizable === false ? [["own", s.width, s.height]] : [["min", s.minWidth, s.minHeight], ["s", ...sizeS(s)], ["own", s.width, s.height]];
    const res = [];
    for (const [name, sw, sh] of sizes) {
      p.cmd(`size ${m.id} ${sw} ${sh}`);
      await sleep(700);
      const r = await w.eval(probe);
      res.push({ name, w: sw, h: sh, ...r });
    }
    for (const r of res)
      if (!allowed[m.id]) check(!r.cut.length, `${m.id} at ${r.name} (${r.w}×${r.h}) shows everything`, r.cut.slice(0, 4).join(", "));
    w.close();
    p.cmd("remove " + m.id);
    await sleep(300);
  } catch (e) {
    check(false, `${m.id} opens`, e.message);
  }
}
await p.stop();
finish();
