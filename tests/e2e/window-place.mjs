// FullWidget's own windows open where they were last (Windows/WindowPlace.cs): the control center
// and the workbench each keep their own size and place, through closing the window, quitting with it
// open, and being maximized. Kept in local\windows.json.
//   node tests/e2e/window-place.mjs        (the Debug build: dotnet build src/FullWidget)
// It moves only the windows of the copy it started (found by its process and title).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, check, finish, sleep } from "./lib.mjs";

const p = new Profile("winplace").reset();
const saved = () => { try { return JSON.parse(fs.readFileSync(path.join(p.dir, "local", "windows.json"), "utf8")); } catch { return {}; } };
const until = async (what, fn, timeout = 8000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(250); }
  throw new Error("timed out: " + what);
};

// a window of this copy, by its title: where it is (in physical pixels), and moving, maximizing or closing it
const CC = "控制中心|Control Center", HAND = "人工工坊|Workbench";
function win(title, op = "rect", r = {}) {
  const dir = path.basename(p.dir);
  const ps = `
$ErrorActionPreference = "Stop"
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text; using System.Text.RegularExpressions;
public static class W {
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll")] static extern bool EnumWindows(P f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public struct RECT { public int L, T, R, B; }
  public static IntPtr Find(uint pid, string title) {
    SetThreadDpiAwarenessContext(new IntPtr(-4)); // per monitor: real pixels
    IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p);
      if (p == pid && IsWindowVisible(h)) { var s = new StringBuilder(256); GetWindowText(h, s, 256);
        if (Regex.IsMatch(s.ToString(), "^FullWidget.* (" + title + ")$")) { found = h; return false; } }
      return true; }, IntPtr.Zero);
    return found;
  }
  public static string Rect(IntPtr h) { RECT r; GetWindowRect(h, out r); return r.L + "," + r.T + "," + (r.R - r.L) + "," + (r.B - r.T) + "," + (IsZoomed(h) ? 1 : 0); }
}
"@
$proc = Get-CimInstance Win32_Process -Filter "Name='FullWidget.exe'" | Where-Object { $_.CommandLine -like '*${dir}*' } | Select-Object -First 1
$h = [W]::Find([uint32]$proc.ProcessId, '${title}')
if ($h -eq [IntPtr]::Zero) { "none"; exit }
switch ('${op}') {
  'move' { [void][W]::SetWindowPos($h, [IntPtr]::Zero, ${r.x | 0}, ${r.y | 0}, ${r.w | 0}, ${r.h | 0}, 0x14) }
  'max' { [void][W]::ShowWindow($h, 3) }
  'restore' { [void][W]::ShowWindow($h, 9) }
  'close' { [void][W]::PostMessage($h, 0x10, [IntPtr]::Zero, [IntPtr]::Zero) }
}
Start-Sleep -Milliseconds 150
[W]::Rect($h)`;
  const out = execFileSync("powershell", ["-NoProfile", "-Command", ps]).toString().trim();
  if (out === "none") return null;
  const [x, y, w, h, max] = out.split(",").map(Number);
  return { x, y, w, h, max: !!max };
}
const same = (a, b) => a && b && a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
const spot = (s) => s && { x: s.x, y: s.y, w: s.width, h: s.height, max: s.maximized };
const gone = (title) => until("the window to close", async () => win(title) === null);

await p.start();

// ── the first time: the usual place; then moved and resized, it's written down ──
console.log("== the control center");
let cc = await p.control("settings");
const first = await until("the window", async () => win(CC));
check(first.w > 800 && first.h > 500 && !first.max, "the first time it opens at its usual size", first);
const moved = { x: first.x + 30, y: first.y + 20, w: first.w - 100, h: first.h - 60 };
check(same(win(CC, "move", moved), moved), "moved and resized", win(CC));
await until("written down", async () => same(spot(saved().controlCenter), moved)).catch(() => null);
check(same(spot(saved().controlCenter), moved), "where it is now is written down", saved());

// ── closed and opened again: there ──
cc.close();
win(CC, "close");
await gone(CC);
cc = await p.control("settings");
let again = await until("the window", async () => win(CC));
check(same(again, moved) && !again.max, "opened again, it's where it was left, at that size", { again, moved });

// ── maximized: opens maximized, and goes back to that place ──
check(win(CC, "max").max, "maximized");
await until("maximized written down", async () => saved().controlCenter?.maximized === true).catch(() => null);
check(saved().controlCenter?.maximized === true && same(spot(saved().controlCenter), moved), "maximized is written down, with the place it goes back to", saved().controlCenter);
cc.close();
win(CC, "close");
await gone(CC);
cc = await p.control("settings");
again = await until("the window", async () => win(CC));
check(again.max, "opened again, it's maximized", again);
const back = win(CC, "restore");
check(same(back, moved) && !back.max, "and un-maximized, it goes back to where it was", { back, moved });

// ── the workbench keeps its own ──
console.log("== the workbench");
p.cmd("handshop");
const hand = await until("the workbench", async () => win(HAND), 20000);
const handTo = { x: hand.x + 50, y: hand.y + 40, w: hand.w - 120, h: hand.h - 80 };
win(HAND, "move", handTo);
await until("written down", async () => same(spot(saved().handshop), handTo)).catch(() => null);
check(same(spot(saved().handshop), handTo) && same(spot(saved().controlCenter), moved), "the workbench has its own place; the control center's stays", saved());
win(HAND, "close");
await gone(HAND);

// ── quitting from the tray with it open: still there next time ──
console.log("== quitting with the window open");
const last = { x: moved.x + 20, y: moved.y + 10, w: moved.w, h: moved.h };
win(CC, "move", last);
await sleep(1200);
cc.close();
await p.stop();
await p.start();
cc = await p.control("settings");
again = await until("the window", async () => win(CC));
check(same(again, last), "after quitting and starting again, it's where it was", { again, last });
p.cmd("handshop");
const hand2 = await until("the workbench", async () => win(HAND), 20000);
check(same(hand2, handTo), "and so is the workbench", { hand2, handTo });

cc.close();
await p.stop();
finish();
