// How much memory FullWidget uses with 0, 5, 10 and 20 widgets, as Task Manager shows it: the
// private working set of FullWidget.exe plus every msedgewebview2.exe it started. Re-run it before a release:
//   node tests/e2e/memory.mjs [runs=3] [settleSeconds=20]     (the Debug build: dotnet build src/FullWidget)
// Each run uses a fresh profile (.tools/qa/e2e-memory-*), its own DevTools port, and stops only that copy.
// The WebView2 processes are found by their parent chain (FullWidget.exe is an ancestor of all of them).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, sleep } from "./lib.mjs";

const RUNS = Number(process.argv[2] || 3);
const SETTLE = Number(process.argv[3] || 20) * 1000;
const COUNTS = [0, 5, 10, 20];
// a mix of common widgets; ids repeat to reach 20 (the same widget can be added more than once)
const MIX = ["clock", "weather", "calendar", "todo", "sysinfo", "netspeed", "notes", "countdown", "battery", "media",
  "disks", "pomodoro", "forecast", "calculator", "network", "usage", "habits", "timer", "worldclock", "progress"].map((n) => "fullwidget." + n);

const ps = (script) => execFileSync("powershell", ["-NoProfile", "-Command", script], { maxBuffer: 1 << 26 }).toString().trim();

/** FullWidget.exe's pid for this profile, found by its exe and data folder. */
function mainPid(p) {
  const exe = p.exe.replace(/'/g, "''"), dir = path.basename(p.dir).replace(/'/g, "''");
  return Number(ps(`(Get-CimInstance Win32_Process -Filter "Name='FullWidget.exe'" | Where-Object { $_.ExecutablePath -eq '${exe}' -and $_.CommandLine -like '*${dir}*' } | Select-Object -First 1).ProcessId`));
}

/** Private working set (bytes) of the pid and all its descendants: { total, main, web, count }. */
function measure(pid) {
  const out = ps(`
    $all = Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId, Name
    $mine = @{ ${pid} = $true }
    do { $n = $mine.Count
      foreach ($q in $all) { if ($mine.ContainsKey([int]$q.ParentProcessId) -and -not $mine.ContainsKey([int]$q.ProcessId)) { $mine[[int]$q.ProcessId] = $true } }
    } while ($mine.Count -ne $n)
    $perf = Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $mine.ContainsKey([int]$_.IDProcess) }
    $main = ($perf | Where-Object { $_.IDProcess -eq ${pid} }).WorkingSetPrivate
    $web = [long]($perf | Where-Object { $_.IDProcess -ne ${pid} } | Measure-Object WorkingSetPrivate -Sum).Sum
    $cnt = ($perf | Where-Object { $_.IDProcess -ne ${pid} } | Measure-Object).Count
    "$main $web $cnt"`);
  const [main, web, count] = out.split(/\s+/).map(Number);
  return { main, web: web || 0, count, total: main + (web || 0) };
}

const mb = (b) => b / 1048576;
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const results = {};

for (const n of COUNTS) {
  results[n] = [];
  for (let run = 1; run <= RUNS; run++) {
    const p = new Profile(`memory-${n}-${run}`, { port: 9341 }).reset();
    fs.writeFileSync(path.join(p.dir, "config.json"), JSON.stringify({
      version: 2, firstRunDone: true, autoUpdateCheck: false, widgetUpdateCheck: false,
      hotkeys: { toggleAll: "", glance: "", notes: "", todo: "" },
    }));
    try {
      await p.start();
      for (let i = 0; i < n; i++) p.cmd("add " + MIX[i % MIX.length]);
      await sleep(SETTLE);
      const m = measure(mainPid(p));
      results[n].push(m);
      console.log(`${n} widgets, run ${run}: total ${mb(m.total).toFixed(0)} MB (FullWidget.exe ${mb(m.main).toFixed(0)} + ${m.count} WebView2 processes ${mb(m.web).toFixed(0)})`);
    } finally {
      await p.stop();
    }
  }
}

console.log("\n| Widgets | FullWidget.exe (MB) | WebView2 processes (MB) | Total (MB) | WebView2 processes |\n|---|---|---|---|---|");
for (const n of COUNTS) {
  const r = results[n], t = median(r.map((x) => x.total));
  const at = r.find((x) => x.total === t);
  console.log(`| ${n} | ${mb(at.main).toFixed(0)} | ${mb(at.web).toFixed(0)} | ${mb(t).toFixed(0)} | ${at.count} |`);
}
console.log("\nTotal = private working set (Task Manager's Memory column), median of " + RUNS + " runs, " + SETTLE / 1000 + " s after start.");
