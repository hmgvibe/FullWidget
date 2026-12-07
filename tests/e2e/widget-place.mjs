// A widget stays where the user put it (FullWidget's own fix for a report: after a monitor was
// turned off and on again, a locked widget stayed where Windows had moved it). Windows moves
// windows by itself when screens change, sometimes seconds later; here another process moves the
// widget windows the same way, and they have to come back, locked or not. A drag of the user's
// own (Windows' move loop) is a new place and stays.
//   node tests/e2e/widget-place.mjs        (the Debug build: dotnet build src/FullWidget)
// It moves only the windows of the copy it started (by their handles, from the copy itself).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, check, finish, sleep } from "./lib.mjs";

const p = new Profile("widget-place").reset();
const until = async (what, fn, timeout = 8000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(200); }
  throw new Error("timed out: " + what);
};
const windows = async () => {
  const out = path.join(p.dir, "windows.json");
  fs.rmSync(out, { force: true });
  p.cmd(`dump-windows ${out}`);
  return until("the windows", async () => fs.existsSync(out) && JSON.parse(fs.readFileSync(out, "utf8")));
};
const one = async (id) => (await windows()).find((w) => w.id === id);
const same = (a, b) => a && b && a.every((v, i) => v === b[i]);

// moves a window as another program (or Windows) would; drag: wrapped in a move loop's start and end
function moveWindow(hwnd, x, y, { drag = false } = {}) {
  const ps = `
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class M {
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
}
"@
[void][M]::SetThreadDpiAwarenessContext([IntPtr](-4))
$h = [IntPtr]${hwnd}
${drag ? "[void][M]::SendMessage($h, 0x0231, [IntPtr]::Zero, [IntPtr]::Zero)" : ""}
[void][M]::SetWindowPos($h, [IntPtr]::Zero, ${x}, ${y}, 0, 0, 0x0015)
${drag ? "[void][M]::SendMessage($h, 0x0232, [IntPtr]::Zero, [IntPtr]::Zero)" : ""}`;
  execFileSync("powershell", ["-NoProfile", "-Command", ps]);
}

await p.start();
p.cmd("add fullwidget.clock");
p.cmd("add fullwidget.notes");
const ids = await until("two widgets", async () => {
  const ws = await windows();
  return ws.length >= 2 && ws.slice(-2).every((w) => w.shown && w.rect) && ws.slice(-2).map((w) => w.id);
});
const [locked, free] = ids;
p.cmd(`lock ${locked} on`);
await until("locked", async () => (await one(locked)).locked);

for (const [id, what] of [[locked, "a locked widget"], [free, "a widget that isn't locked"]]) {
  console.log(`== ${what}`);
  const before = await one(id);
  moveWindow(before.hwnd, before.rect[0] + 160, before.rect[1] + 90);
  const moved = await one(id);
  check(!same(moved.rect, before.rect), "moved by another program", moved.rect);
  const back = await until("back", async () => { const w = await one(id); return same(w.rect, before.rect) && w; }, 5000).catch(() => null);
  check(back, "comes back to its place by itself", back?.rect ?? (await one(id)).rect);
  check(same((await one(id)).card, before.card), "its saved place didn't change");
  // and again, the way a monitor waking up can move windows twice
  moveWindow(before.hwnd, before.rect[0] - 120, before.rect[1] + 40);
  check(await until("back again", async () => same((await one(id)).rect, before.rect), 5000).catch(() => false), "and again the second time");
}

console.log("== the user's own drag");
const f0 = await one(free);
moveWindow(f0.hwnd, f0.rect[0] + 200, f0.rect[1] + 60, { drag: true });
await sleep(1800);
const f1 = await one(free);
check(f1.rect[0] === f0.rect[0] + 200 && f1.rect[1] === f0.rect[1] + 60, "stays where it was dragged", f1.rect);
check(f1.card[0] === f0.card[0] + 200 && f1.card[1] === f0.card[1] + 60, "and that's its place now", f1.card);
const saved = (await p.savedConfig()).instances.find((i) => i.id === free);
check(saved.x === f1.card[0] && saved.y === f1.card[1], "written to config.json");

// (from the same report) a widget made bigger in the control center went past the screen's edge,
// and 定位 didn't bring it back; a widget added from the control center could land under it
const inside = (r, wa) => r[0] >= wa[0] && r[1] >= wa[1] && r[0] + r[2] <= wa[0] + wa[2] && r[1] + r[3] <= wa[1] + wa[3];
const dragCardTo = async (id, x, y) => {
  const w = await one(id);
  moveWindow(w.hwnd, w.rect[0] + x - w.cardRect[0], w.rect[1] + y - w.cardRect[1], { drag: true });
  await sleep(800);
  return one(id);
};
const cc = await p.control("mine");

console.log("== made bigger than the screen");
let w = await one(free);
w = await dragCardTo(free, w.workArea[0] + w.workArea[2] - w.cardRect[2] - 8, w.workArea[1] + w.workArea[3] - w.cardRect[3] - 8);
check(inside(w.cardRect, w.workArea), "in the bottom-right corner", w.cardRect);
const small = w.cardRect;
await cc.call("instance.size", { id: free, width: 2000, height: 2000 }); // as big as it may be
await sleep(600);
w = await one(free);
check(w.cardRect[2] > small[2] && w.cardRect[3] > small[3], "bigger", w.cardRect);
const fits = w.cardRect[2] <= w.workArea[2] && w.cardRect[3] <= w.workArea[3];
check(fits ? inside(w.cardRect, w.workArea) : w.cardRect[0] >= w.workArea[0] && w.cardRect[1] >= w.workArea[1],
  "and moved back onto the screen", { card: w.cardRect, wa: w.workArea });
await cc.call("instance.size", { id: free, width: 1, height: 1 }); // the smallest it can be
await sleep(400);

console.log("== 定位");
w = await one(free);
w = await dragCardTo(free, w.workArea[0] + w.workArea[2] - Math.round(w.cardRect[2] / 2), w.cardRect[1]);
check(!inside(w.cardRect, w.workArea), "dragged half off the screen", w.cardRect);
await cc.call("instance.identify", { id: free });
await sleep(600);
w = await one(free);
check(inside(w.cardRect, w.workArea), "定位 brings it back", w.cardRect);

console.log("== added while the control center is open");
const ccFile = path.join(p.dir, "control.json");
fs.rmSync(ccFile, { force: true });
p.cmd(`dump-control ${ccFile}`);
const ccBounds = (await until("the control center", async () => fs.existsSync(ccFile) && JSON.parse(fs.readFileSync(ccFile, "utf8")))).bounds;
const before = (await windows()).map((x) => x.id);
p.cmd("add fullwidget.clock");
const added = await until("the new widget", async () => (await windows()).find((x) => !before.includes(x.id) && x.shown));
console.log(`   control center ${JSON.stringify(ccBounds)}, new widget ${JSON.stringify(added.cardRect)}`);
// where the control center leaves no room, it may cover the widget a little, never much
const covered = (a, b) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));
const share = ccBounds ? covered(added.cardRect, ccBounds) / (added.cardRect[2] * added.cardRect[3]) : 1;
check(ccBounds && share < 0.15, `it isn't under the control center (${Math.round(share * 100)}% covered)`);
cc.close();

await p.stop();
finish();
