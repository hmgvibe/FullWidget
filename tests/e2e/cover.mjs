// Widgets under another app's window stop drawing, and draw again the moment it goes (ST-13,
// Shell/CoverWatch.cs). A maximized window (tests/e2e/cover-window.ps1) goes over the widgets.
// Whatever is open on this screen would cover desktop-layer widgets already, so the widgets are
// on the top layer, out of reach of ordinary windows, and the window over them is always on top too:
//  - after about 3 s their pages are hidden (not drawing); not before, so passing windows don't flicker them
//  - their timers keep going (the pomodoro counts down)
//  - minimized, closed, or the setting turned off: they draw again at once, not at the next check
import path from "node:path";
import fs from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const IDS = ["fullwidget.clock", "fullwidget.flipclock", "fullwidget.pomodoro"];
const p = new Profile("cover", { port: 9357 }).reset();
fs.writeFileSync(path.join(p.dir, "config.json"), JSON.stringify({
  version: 2, firstRunDone: true, themeId: "instrument", autoUpdateCheck: false, widgetUpdateCheck: false,
  hotkeys: { toggleAll: "", glance: "", notes: "", todo: "" },
}));

/** Does something to the cover window (its program's main window) and says when it was done. */
function coverWin(action) {
  const ps = `Add-Type @"
using System; using System.Runtime.InteropServices;
public static class W { [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); }
"@
$h = (Get-Process -Id ${cover.pid}).MainWindowHandle
if ($h -eq [IntPtr]::Zero) { throw "no cover window" }
${action === "minimize" ? "[void][W]::ShowWindow($h, 6)" : "[void][W]::ShowWindow($h, 3); [void][W]::SetForegroundWindow($h)"}
[DateTimeOffset]::Now.ToUnixTimeMilliseconds()`;
  const out = execFileSync("powershell", ["-NoProfile", "-Command", ps]).toString().trim();
  return Number(out.split(/\s+/).pop());
}

let cover = null;
const openCover = () => { cover = spawn("powershell", ["-NoProfile", "-STA", "-File", path.join(HERE, "cover-window.ps1"), "maxtop"], { stdio: "ignore", windowsHide: true }); };
const closeCover = () => {
  if (!cover) return 0;
  execFileSync("taskkill", ["/PID", String(cover.pid), "/T", "/F"], { stdio: "ignore" });
  cover = null;
  return Date.now();
};

const pages = {};
const state = async () => Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await pages[id].eval("document.visibilityState")])));
const all = (s, v) => Object.values(s).every((x) => x === v);
/** Waits until every widget page is `want`; the time it took, or null. */
async function until(want, ms, from = Date.now()) {
  while (Date.now() - from < ms) {
    if (all(await state(), want)) return Date.now() - from;
    await sleep(40);
  }
  return null;
}

try {
  await p.start();
  for (const id of IDS) p.cmd("add " + id);
  await sleep(3000);
  for (const id of IDS) p.cmd(`layer ${id} top`);
  await sleep(2000);
  for (const id of IDS) pages[id] = await p.page(widgetHost(id));
  await pages["fullwidget.pomodoro"].eval(`document.getElementById('main').click()`); // start it
  check(all(await state(), "visible"), "the widgets draw to begin with", await state());

  // ── covered ──
  let mark = p.log().length;
  openCover();
  await sleep(1300);
  check(all(await state(), "visible"), "a window that has just come over them doesn't stop them yet", await state());
  const took = await until("hidden", 8000);
  check(took !== null, "under a maximized window they stop drawing after a few seconds", { took, state: await state() });
  check(/Covered: 3 widget\(s\) under WindowsForms[^ ]* \(powershell\)/.test(p.log().slice(mark)), "the log says so, naming the window's program", p.log().slice(mark).match(/Covered.*/)?.[0]);
  const t0 = await pages["fullwidget.pomodoro"].eval(`document.getElementById('time').textContent`);
  await sleep(4000);
  const t1 = await pages["fullwidget.pomodoro"].eval(`document.getElementById('time').textContent`);
  check(t0 !== t1, "the pomodoro keeps counting down while covered", [t0, t1]);

  // ── minimized: back at once ──
  const minAt = coverWin("minimize");
  const back = await until("visible", 3000, minAt);
  check(back !== null && back < 700, "minimizing the window brings them back at once (not at the next 1.5 s check)", back);

  // ── maximized again, then closed ──
  coverWin("maximize");
  check(await until("hidden", 8000) !== null, "covered again once the window is back over them");
  const closedAt = closeCover();
  const back2 = await until("visible", 3000, closedAt);
  check(back2 !== null && back2 < 700, "closing the window brings them back at once", back2);

  // ── the setting ──
  const cc = await p.control("settings");
  await cc.call("app.pauseCovered", { on: false });
  openCover();
  await sleep(6000);
  check(all(await state(), "visible"), "with the setting off, covered widgets go on drawing", await state());
  await cc.call("app.pauseCovered", { on: true });
  check(await until("hidden", 8000) !== null, "turned on again, they stop under the window");
  const offAt = Date.now();
  await cc.call("app.pauseCovered", { on: false });
  const back3 = await until("visible", 3000, offAt);
  check(back3 !== null && back3 < 700, "turning the setting off brings them back at once", back3);
  check((await p.savedConfig()).pauseWhenCovered === false, "the setting is saved");
  cc.close();

  check(!/ERROR/.test(p.log()), "no errors in the log", p.log().match(/ERROR.*/g)?.slice(0, 3));
} finally {
  closeCover();
  for (const pg of Object.values(pages)) try { pg.close(); } catch { /* gone */ }
  await p.stop();
}
finish();
