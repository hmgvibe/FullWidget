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

await p.stop();
finish();
