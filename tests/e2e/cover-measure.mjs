// Measures whether "fully covered by a maximized normal window" needs our own pause.
//   node tests/e2e/cover-measure.mjs [rounds=3] [settleSec=15] [measureSec=60]
// Conditions per round: a visible, b covered by a maximized ordinary window, c full-screen window
// (the existing pause). Sums CPU time of FullWidget.exe and every descendant (by parent chain).
// Whatever is open on this screen would cover desktop-layer widgets already (and since ST-13 they'd
// stop drawing under it), so the widgets go on the top layer and the window in b is always on top.
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Profile, widgetHost, sleep } from "./lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROUNDS = Number(process.argv[2] || 3), SETTLE = Number(process.argv[3] || 15), MEASURE = Number(process.argv[4] || 60);
const WIDGETS = ["clock", "analogclock", "flipclock", "sysinfo", "netspeed", "pomodoro", "worldclock"].map((n) => "fullwidget." + n);
const p = new Profile("cover-measure", { port: 9355 }).reset();
fs.writeFileSync(path.join(p.dir, "config.json"), JSON.stringify({
  version: 2, firstRunDone: true, themeId: "instrument", autoUpdateCheck: false, widgetUpdateCheck: false,
  hotkeys: { toggleAll: "", glance: "", notes: "", todo: "" },
}));

function snapshot(rootPid) {
  const ps = `
$all = Get-CimInstance Win32_Process
$kids = @{}; foreach ($x in $all) { if (-not $kids.ContainsKey([int]$x.ParentProcessId)) { $kids[[int]$x.ParentProcessId] = @() }; $kids[[int]$x.ParentProcessId] += $x }
$out = @(); $q = New-Object System.Collections.Queue; $q.Enqueue([int]${rootPid})
$root = $all | ? { $_.ProcessId -eq ${rootPid} }; $out += [pscustomobject]@{ pid=$root.ProcessId; kind='host'; ms=($root.UserModeTime+$root.KernelModeTime)/10000 }
while ($q.Count) { $id = $q.Dequeue(); foreach ($c in @($kids[$id])) { if (-not $c) { continue }
  $cl = [string]$c.CommandLine; $kind = 'other'
  if ($cl -match '--type=gpu-process') { $kind = 'gpu' } elseif ($cl -match '--type=renderer') { $kind = 'renderer' } elseif ($cl -notmatch '--type=') { $kind = 'browser' } elseif ($cl -match '--type=utility') { $kind = 'utility' }
  $out += [pscustomobject]@{ pid=$c.ProcessId; kind=$kind; ms=($c.UserModeTime+$c.KernelModeTime)/10000 }; $q.Enqueue([int]$c.ProcessId) } }
$out | ConvertTo-Json -Compress`;
  const t = execFileSync("powershell", ["-NoProfile", "-Command", ps]).toString();
  const a = JSON.parse(t); return Array.isArray(a) ? a : [a];
}
function delta(s0, s1) {
  const m0 = new Map(s0.map((x) => [x.pid, x])); const r = { host: 0, browser: 0, renderer: 0, gpu: 0, utility: 0, other: 0 };
  for (const x of s1) { const o = m0.get(x.pid); if (o) r[x.kind] += x.ms - o.ms; }
  r.total = Object.values(r).reduce((a, b) => a + b, 0); return r;
}
const hostPid = () => Number(execFileSync("powershell", ["-NoProfile", "-Command",
  `(Get-CimInstance Win32_Process -Filter "Name='FullWidget.exe'" | ? { $_.CommandLine -like '*e2e-cover-measure*' } | select -First 1).ProcessId`]).toString().trim());
const fgInfo = () => execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class G { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n); }
"@
$s = New-Object Text.StringBuilder 100; [void][G]::GetWindowText([G]::GetForegroundWindow(), $s, 100); $s.ToString()`]).toString().trim();

// a paused page (c) doesn't answer, or closes its connection: that is its answer
const probe = (host) => probeOnce(host).catch((e) => ({ noAnswer: String(e.message || e) }));
const probeOnce = async (host) => {
  const page = await p.page(host, { timeout: 5000 });
  const run = page.eval(`new Promise((res) => { let raf = 0, tm = 0; const t0 = performance.now();
    let id = 0, on = true; const f = () => { raf++; if (on) id = requestAnimationFrame(f); }; id = requestAnimationFrame(f);
    const i = setInterval(() => tm++, 100);
    setTimeout(() => { on = false; cancelAnimationFrame(id); clearInterval(i); res({ vis: document.visibilityState, hidden: document.hidden, raf, timer100ms: tm, ms: Math.round(performance.now() - t0) }); }, 5000); })`);
  const r = await Promise.race([run, sleep(15000).then(() => ({ noAnswer: "no reply in 15 s (page suspended?)" }))]);
  try { page.close(); } catch {}
  return r;
};

await p.start();
for (const w of WIDGETS) p.cmd("add " + w);
await sleep(3000);
for (const w of WIDGETS) p.cmd(`layer ${w} top`);
await sleep(2000);
const winsFile = path.join(p.dir, "windows.json");
p.cmd(`dump-windows ${winsFile}`); await sleep(1500);
const wins = JSON.parse(fs.readFileSync(winsFile, "utf8"));
console.log("widgets:", wins.map((w) => `${w.id.replace("fullwidget.", "")}@${w.rect?.join(",")}${w.topmost ? " TOPMOST" : ""}${w.shown ? "" : " HIDDEN"}`).join("  "));
// pomodoro running
try { const pg = await p.page(widgetHost("fullwidget.pomodoro")); await pg.eval(`document.getElementById('main').click()`); console.log("pomodoro started:", await pg.eval(`document.getElementById('time').textContent`)); pg.close(); } catch (e) { console.log("pomodoro start failed", e.message); }
const pid = hostPid(); console.log("FullWidget pid", pid, "processes:", snapshot(pid).map((x) => x.kind).join(","));

const results = [];
let cover = null;
const stopCover = () => { if (cover) { try { execFileSync("taskkill", ["/PID", String(cover.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} cover = null; } };
try {
  for (let round = 1; round <= ROUNDS; round++) {
    for (const cond of ["a", "b", "c"]) {
      stopCover();
      if (cond !== "a") {
        const mark = p.log().length;
        cover = spawn("powershell", ["-NoProfile", "-STA", "-File", path.join(HERE, "cover-window.ps1"), cond === "b" ? "maxtop" : "full"], { stdio: "ignore", windowsHide: true });
        await sleep(4000);
        console.log(`  [${round}${cond}] foreground: "${fgInfo()}"`, cond === "c" ? "| log: " + (p.log().slice(mark).match(/Full-screen app.*/)?.[0] ?? "no full-screen line") : "");
      } else await sleep(4000);
      await sleep(SETTLE * 1000);
      const s0 = snapshot(pid); const t0 = Date.now(); await sleep(MEASURE * 1000); const s1 = snapshot(pid); const secs = (Date.now() - t0) / 1000;
      const d = delta(s0, s1); const r = { round, cond, secs, n: s1.length };
      for (const k of Object.keys(d)) r[k] = d[k] / 1000; // CPU seconds
      r.pct = (r.total / secs) * 100; // % of one core
      results.push(r);
      console.log(JSON.stringify(r));
    }
  }
  // probes last, so their own rAF/timers never touch the CPU rounds
  for (const cond of ["a", "b", "c"]) {
    stopCover();
    if (cond !== "a") { cover = spawn("powershell", ["-NoProfile", "-STA", "-File", path.join(HERE, "cover-window.ps1"), cond === "b" ? "maxtop" : "full"], { stdio: "ignore", windowsHide: true }); }
    await sleep(8000);
    console.log("PROBE", cond, JSON.stringify({ clock: await probe(widgetHost("fullwidget.clock")), flip: await probe(widgetHost("fullwidget.flipclock")) }));
  }
} finally {
  stopCover();
  await p.stop();
}
fs.writeFileSync(path.join(p.dir, "cover-results.json"), JSON.stringify(results, null, 1));
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
for (const c of ["a", "b", "c"]) { const rs = results.filter((r) => r.cond === c); console.log(c, "rounds %:", rs.map((r) => r.pct.toFixed(2)).join(" "), "median %:", med(rs.map((r) => r.pct)).toFixed(2), "gpu med s:", med(rs.map((r) => r.gpu)).toFixed(2)); }
