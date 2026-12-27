// Drives a real FullWidget in a test profile (--data-dir), through the Chrome DevTools Protocol of
// its WebView2 pages. Node 22 or newer (global fetch and WebSocket). See tests/README.md.
//
//   const p = new Profile("smoke");          // .tools/qa/e2e-smoke, the Debug build
//   await p.start();                          // waits for "Started with N widget(s)"
//   const cc = await p.control();             // the control center (opens it)
//   await cc.call("theme.global", { id: "paper" });
//   const w = await p.page(widgetHost("fullwidget.clock"));
//   await w.eval("document.documentElement.dataset.themeBase");
//   await p.stop();
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const DEBUG_EXE = path.join(ROOT, "src/FullWidget/bin/Debug/net9.0-windows/FullWidget.exe");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── results ──
let fails = 0;
export function check(ok, what, detail) {
  console.log((ok ? "PASS " : "FAIL ") + what + (!ok && detail !== undefined ? `\n     got: ${JSON.stringify(detail)}` : ""));
  if (!ok) fails++;
  return ok;
}
// a script that stops on an error closes the copies it started, so the next run can start them
const started = new Set();
const lastOn = new Map(); // DevTools port → the profile this script last started on it
/** Something listens on this port of 127.0.0.1. */
const listening = (port) => new Promise((resolve) => {
  const s = net.connect(port, "127.0.0.1", () => { s.destroy(); resolve(true); });
  s.on("error", () => resolve(false));
});
const closeStarted = () => { for (const p of started) try { if (p.running()) p.cmd("exit"); } catch { /* gone */ } };
for (const ev of ["uncaughtException", "unhandledRejection"])
  process.on(ev, (e) => { console.error(e); closeStarted(); process.exit(1); });

/** Ends the script: exit code 1 when a check failed. */
export function finish() {
  console.log(fails ? `\n${fails} failed` : "\nall passed");
  process.exit(fails ? 1 : 0);
}

/** The page host of a widget: "fullwidget.clock" → "fullwidget-clock.widgets.local". */
export const widgetHost = (id) => id.replace(/\./g, "-") + ".widgets.local";

/** Builds the app (or a preview of it, with version) into out, for scripts that need another build. */
export function build(out, version) {
  const args = ["build", path.join(ROOT, "src/FullWidget/FullWidget.csproj"), "-c", "Debug", "-o", out, "--nologo", "-v", "q"];
  if (version) args.push(`-p:Version=${version}`);
  execFileSync("dotnet", args, { stdio: "inherit" });
  return path.join(out, "FullWidget.exe");
}

export class Profile {
  /**
   * name: the profile is .tools/qa/e2e-<name> (or dir, when given).
   * exe: which FullWidget.exe; port: its DevTools port (different ones to run two at once).
   * dataDir: false starts it without --data-dir (its real data folders: only for a preview, carefully).
   */
  constructor(name, { exe = DEBUG_EXE, port = 9333, dir, dataDir = true } = {}) {
    this.name = name;
    this.exe = exe;
    this.port = port;
    this.dir = dir || path.join(ROOT, ".tools/qa", "e2e-" + name);
    this.useDataDir = dataDir;
    this.logFile = path.join(this.dir, "local/logs/app.log");
  }

  /** Empties the profile folder. */
  reset() {
    if (this.running()) throw new Error(`${this.name} is running`);
    fs.mkdirSync(this.dir, { recursive: true });
    for (const f of fs.readdirSync(this.dir)) fs.rmSync(path.join(this.dir, f), { recursive: true, force: true, maxRetries: 5 });
    return this;
  }

  log() { return fs.existsSync(this.logFile) ? fs.readFileSync(this.logFile, "utf8") : ""; }
  config() { return JSON.parse(fs.readFileSync(path.join(this.dir, "config.json"), "utf8")); }
  /** config.json once the running copy has saved its last change (it saves 0.6 s after one). */
  async savedConfig() {
    const file = path.join(this.dir, "config.json");
    for (let i = 0; i < 25 && !fs.existsSync(file); i++) await sleep(200);
    await sleep(1200);
    return this.config();
  }
  get args() { return this.useDataDir ? ["--data-dir=" + this.dir] : []; }

  /** This profile's FullWidget is running (found by its exe and data folder). */
  running() {
    const exe = this.exe.replace(/'/g, "''");
    const dir = this.useDataDir ? path.basename(this.dir).replace(/'/g, "''") : "";
    const ps = `@(Get-CimInstance Win32_Process -Filter "Name='FullWidget.exe'" | Where-Object { $_.ExecutablePath -eq '${exe}' -and $_.CommandLine -like '*${dir}*' }).Count`;
    return Number(execFileSync("powershell", ["-NoProfile", "-Command", ps]).toString().trim()) > 0;
  }

  /** Starts it and waits until its widgets are up; returns the log written meanwhile. */
  async start(env = {}) {
    if (this.running()) throw new Error(`${this.name} is already running`);
    // WebView2's browser outlives the app by some 7 s and keeps the DevTools port meanwhile: another
    // profile started on it then has no DevTools at all ("no page …" for every page). The same
    // profile started again goes on with the same browser.
    if (lastOn.get(this.port) !== this.dir)
      for (let i = 0; await listening(this.port); i++) {
        if (i >= 80) throw new Error(`port ${this.port} is in use by another program (or a test copy still running)`);
        await sleep(250);
      }
    lastOn.set(this.port, this.dir);
    started.add(this);
    const mark = this.log().length;
    spawn(this.exe, this.args, {
      env: {
        ...process.env,
        WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${this.port} --process-per-site`,
        FULLWIDGET_DEV_ROOT: ROOT,
        ...env,
      },
      detached: true,
      stdio: "ignore",
    }).unref();
    return this.waitLog(/Started with \d+ widget/, mark, 40000);
  }

  /** Waits for a line in the log written after mark (a length of the log); returns what was written. */
  async waitLog(re, mark = 0, timeout = 20000) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const text = this.log().slice(mark);
      if (re.test(text)) return text;
      await sleep(400);
    }
    throw new Error(`${this.name}: no ${re} in the log`);
  }

  /** A test command for the running copy (App.Execute): "add fullwidget.clock", "theme paper"… */
  cmd(c) { execFileSync(this.exe, [...this.args, "--cmd=" + c]); }

  async stop() {
    if (!this.running()) return;
    this.cmd("exit");
    for (let i = 0; i < 60; i++) { await sleep(500); if (!this.running()) { await sleep(1500); return; } }
    throw new Error(`${this.name} did not exit`);
  }

  /** The first page whose address contains host, once the page and the SDK are loaded. */
  async page(host, { timeout = 20000, ready = "typeof widget === 'object'" } = {}) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      try {
        const list = await (await fetch(`http://127.0.0.1:${this.port}/json/list`)).json();
        const t = list.find((x) => x.type === "page" && x.url.includes(host));
        if (t) {
          const p = await connect(t.webSocketDebuggerUrl);
          if (await p.eval(`document.readyState === 'complete' && (${ready})`)) return p;
          p.close();
        }
      } catch { /* not up yet */ }
      await sleep(400);
    }
    throw new Error(`${this.name}: no page ${host}`);
  }

  /** The control center (opened on the given page), with call(m, p) for its API. */
  async control(page = "mine") {
    this.cmd("page " + page);
    const p = await this.page("app.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
    p.call = (m, params) => p.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
    p.state = () => p.eval("S");
    return p;
  }
}

/** A DevTools connection to one page: eval(expression) awaits promises and returns the value. */
export async function connect(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    const w = waiting.get(d.id);
    if (w) { waiting.delete(d.id); w(d); }
  };
  // a page that closes (a preview replaced, a window shut) answers what was waiting with an error
  let closed = false;
  ws.onclose = () => {
    closed = true;
    for (const w of waiting.values()) w({ error: { message: "the page closed" } });
    waiting.clear();
  };
  const send = (method, params) => new Promise((resolve) => {
    if (closed) return resolve({ error: { message: "the page closed" } });
    const n = ++id;
    waiting.set(n, resolve);
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  return {
    async eval(expression) {
      const d = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      const r = d.result;
      if (!r || r.exceptionDetails) throw new Error(r ? (r.exceptionDetails.exception?.description || r.exceptionDetails.text) : JSON.stringify(d.error));
      return r.result.value;
    },
    /** Types into the focused field the way an IME would (no lost spaces or Enter). */
    insertText: (text) => send("Input.insertText", { text }),
    send,
    close: () => ws.close(),
  };
}

/** The clipboard as it is now (text, a picture or copied files, or nothing), so a test that copies
    can put it back: `const restore = saveClipboard(); …; restore();`. A picture is kept in a file
    beside the test's profiles until it's put back. */
export function saveClipboard() {
  const pic = path.join(ROOT, ".tools", "qa", `clipboard-${process.pid}.png`);
  fs.mkdirSync(path.dirname(pic), { recursive: true });
  const ps = (script, input) => execFileSync("powershell", ["-NoProfile", "-STA", "-Command", "Add-Type -AssemblyName System.Windows.Forms, System.Drawing; " + script], { input }).toString().trim();
  const kind = ps(`$c = [Windows.Forms.Clipboard];
    if ($c::ContainsText()) { 'T' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($c::GetText())) }
    elseif ($c::ContainsImage()) { $c::GetImage().Save('${pic}', [Drawing.Imaging.ImageFormat]::Png); 'I' }
    elseif ($c::ContainsFileDropList()) { 'F' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes(($c::GetFileDropList() -join [char]10))) }
    else { 'E' }`);
  return () => {
    const k = kind[0], data = kind.slice(1);
    if (k === "T") ps("[Windows.Forms.Clipboard]::SetText([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())))", data);
    else if (k === "I") { ps(`$i = [Drawing.Image]::FromFile('${pic}'); [Windows.Forms.Clipboard]::SetImage($i); $i.Dispose()`); fs.rmSync(pic, { force: true }); }
    else if (k === "F") ps("$l = New-Object Collections.Specialized.StringCollection; [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim())).Split([char]10) | % { [void]$l.Add($_) }; [Windows.Forms.Clipboard]::SetFileDropList($l)", data);
    else ps("[Windows.Forms.Clipboard]::Clear()");
  };
}
