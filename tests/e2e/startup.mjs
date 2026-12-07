// Starting up, the way a real PC does it (no test facts): a report on preview.6 found that with
// the automation on and one rule, FullWidget no longer started (reading the networks threw), and
// that the failed start left a process with no windows that nothing could end.
//   node tests/e2e/startup.mjs        (the Debug build: dotnet build src/FullWidget)
// 1. automation on, rules that hold, the real networks: it starts, the rules work, nothing fails
// 2. WebView2 can't be found: the error box, and once it's closed the process is gone
// Network names are never printed, only how many there are.
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { Profile, ROOT, check, finish, sleep } from "./lib.mjs";

const p = new Profile("startup").reset();
fs.writeFileSync(path.join(p.dir, "config.json"), JSON.stringify({
  version: 2, firstRunDone: true, themeId: "instrument", autoUpdateCheck: false, widgetUpdateCheck: false,
  hotkeys: { toggleAll: "", glance: "", notes: "", todo: "" },
  automationOn: true,
  rules: [
    // holds unless a full-screen app is in front, and asks for the networks
    { id: "always", name: "always", on: true, match: "all", when: [{ kind: "fullscreen", not: true }, { kind: "network", networks: ["no such network 9f1c"], not: true }], then: { theme: "paper" } },
  ],
}));

console.log("== automation on, the real situation");
const startLog = await p.start({ FULLWIDGET_TEST_FACTS: "", FULLWIDGET_TEST_SETTLE_MS: "" });
check(!/Startup failed|Startup: .* failed/.test(startLog), "started without a failure");
const cc = await p.control("auto");
const S = await cc.state();
check(S.automation.on && S.automation.matching.includes("always"), "the rule holds", S.automation.matching);
check(S.themeId === "paper", "and switched the theme", S.themeId);
const nets = await cc.call("automation.networks");
const online = Number(execFileSync("powershell", ["-NoProfile", "-Command", "@(Get-NetConnectionProfile -ErrorAction SilentlyContinue).Count"]).toString().trim()) || 0;
console.log(`   ${online} network(s) connected, ${Array.isArray(nets) ? nets.length : "?"} read`);
check(Array.isArray(nets) && (online === 0 || nets.length >= 1), "the networks connected now are read");
check((S.automation.facts.networks || []).length === nets.length, "and the rules see them too");
const mark = p.log().length;
await sleep(3500);
check(!/\[ERROR\]/.test(p.log().slice(mark)), "a few seconds of looks, no errors in the log");
cc.close();
await p.stop();
check(!p.running(), "exits");

console.log("== WebView2 can't be found");
const q = new Profile("startup-fail").reset();
spawn(q.exe, q.args, {
  env: { ...process.env, FULLWIDGET_DEV_ROOT: ROOT, WEBVIEW2_BROWSER_EXECUTABLE_FOLDER: path.join(q.dir, "no-such-webview") },
  detached: true, stdio: "ignore",
}).unref();
await q.waitLog(/Startup failed/, 0, 30000);
await sleep(800);
// presses OK on the error box of this copy (found by its process: the copy with this data folder)
const ok = execFileSync("powershell", ["-NoProfile", "-Command", `
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class Box {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static bool Ok(uint want) { IntPtr found = IntPtr.Zero;
    EnumWindows((h, l) => { uint pid; GetWindowThreadProcessId(h, out pid); var c = new StringBuilder(64); GetClassName(h, c, 64);
      if (pid == want && c.ToString() == "#32770" && IsWindowVisible(h)) { found = h; return false; } return true; }, IntPtr.Zero);
    if (found == IntPtr.Zero) return false;
    var b = GetDlgItem(found, 2); if (b == IntPtr.Zero) b = GetDlgItem(found, 1);
    SendMessage(b, 0x00F5, IntPtr.Zero, IntPtr.Zero); return true; }
}
"@
$p = Get-CimInstance Win32_Process -Filter "Name='FullWidget.exe'" | Where-Object { $_.CommandLine -like '*e2e-startup-fail*' } | Select-Object -First 1
if ($p) { [Box]::Ok([uint32]$p.ProcessId) } else { $false }`]).toString().trim();
check(ok === "True", "the error box is up");
let gone = false;
for (let i = 0; i < 16 && !gone; i++) { await sleep(500); gone = !q.running(); }
check(gone, "and once it's closed, the process is gone");
check(!/Still running 10 s after exiting/.test(q.log()), "on its own, not by the watchdog");

finish();
