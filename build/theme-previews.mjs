// Draws a theme's preview picture: the clock and the countdown in that theme on a desktop, the way
// the built-in themes' pictures in the control center look (ui/control-center/img/theme-*.png).
// The FullWidget market's build runs it for every theme, so authors don't make pictures themselves.
//
//   node build/theme-previews.mjs --out <folder> <theme folder> [<theme folder> …]
//     writes <folder>/<theme id>/preview.<lang>.png (zh-TW, zh-CN, en), 1248 × 400 (624 × 200 at 2×)
//   options: --langs zh-TW,en   --browser <path to Chrome or Edge>
//
// It runs the real built-in widgets in a headless Chrome or Edge through site/widget-host.js (the
// same stand-in for the app the website uses), at a fixed time (3 Nov 2026, 09:41), offline. No
// packages: Node 22 or newer, and a Chrome, Chromium or Edge (on GitHub's ubuntu runners, the
// google-chrome that's there).
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const valued = new Set(["--out", "--langs", "--browser"]);
const folders = argv.filter((a, i) => !valued.has(a) && !valued.has(argv[i - 1])).map((f) => path.resolve(f));
const OUT = path.resolve(opt("--out") || "theme-previews");
const LANGS = (opt("--langs") || "zh-TW,zh-CN,en").split(",");
const W = 624, H = 200, SCALE = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!folders.length) { console.error("usage: node build/theme-previews.mjs --out <folder> <theme folder> …"); process.exit(2); }

const BROWSER = opt("--browser") || [
  process.env.CHROME_PATH,
  // Chrome for Testing in .tools/chrome (npx @puppeteer/browsers install chrome@stable --path .tools/chrome), newest first
  ...(fs.existsSync(path.join(ROOT, ".tools/chrome/chrome")) ? fs.readdirSync(path.join(ROOT, ".tools/chrome/chrome")).sort().reverse()
    .map((v) => path.join(ROOT, ".tools/chrome/chrome", v, "chrome-win64/chrome.exe")) : []),
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium", "/usr/bin/chromium-browser",
].find((p) => p && fs.existsSync(p));
if (!BROWSER) { console.error("no Chrome or Edge found (set --browser or CHROME_PATH)"); process.exit(2); }

// the themes, read like the app reads them
const themes = folders.map((dir) => {
  const j = JSON.parse(fs.readFileSync(path.join(dir, "theme.json"), "utf8").replace(/^﻿/, ""));
  return { dir, id: j.id, base: j.base || null, appearance: j.appearance || {}, css: fs.existsSync(path.join(dir, "theme.css")) };
});

// ── a small web server: FullWidget's files at /fw/, each theme's at /theme/<id>/, and the page ──
const MIME = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".otf": "font/otf" };
/** JSON to put inside a <script>: "</script>" in it would end the script. */
const js = (v) => JSON.stringify(v).replace(/</g, String.fromCharCode(92) + "u003c");
function page(id, lang) {
  const th = themes.find((x) => x.id === id);
  const theme = { id: th.id, base: th.base, appearance: th.appearance, href: th.css ? `/theme/${encodeURIComponent(th.id)}/theme.css` : "" };
  const countdown = { title: { "zh-TW": "新年", "zh-CN": "新年", en: "New Year" }[lang] || "New Year", date: "2027-01-01" };
  // the widgets see a fixed time: the same picture every build
  const FIXED = "new Date(2026, 10, 3, 9, 41, 0).getTime()";
  const clockHead = `<script>(function(){var T=${FIXED},R=Date;function D(){var a=[].slice.call(arguments);return a.length?new (Function.prototype.bind.apply(R,[null].concat(a)))():new R(T+(R.now()-S))}var S=R.now();D.prototype=R.prototype;D.now=function(){return T+(R.now()-S)};D.UTC=R.UTC;D.parse=R.parse;window.Date=D;})();<\/script>`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
    body{background:radial-gradient(90% 80% at 88% 100%,rgba(52,120,255,.55),transparent 65%),radial-gradient(70% 60% at 10% 0%,rgba(20,50,140,.5),transparent 70%),linear-gradient(150deg,#050a1a,#0b1d4d 55%,#15368c)}
    iframe{position:absolute;border:0;background:transparent;filter:drop-shadow(0 8px 18px rgba(0,0,0,.35))}
    #a{left:12px;top:12px;width:262px;height:174px}#b{left:327px;top:12px;width:285px;height:174px}
  </style></head><body><iframe id="a"></iframe><iframe id="b"></iframe>
  <script src="/fw/site/widget-host.js"></script><script>
    (async () => {
      const theme = ${js(theme)}, lang = ${js(lang)}, head = ${js(clockHead)};
      const common = { root: "/fw/", locale: lang, theme, head };
      window.__step = "clock";
      await FWHost.mount(document.getElementById("a"), { ...common, folder: "clock", size: { width: 262, height: 174 } });
      window.__step = "countdown";
      await FWHost.mount(document.getElementById("b"), { ...common, folder: "countdown", size: { width: 285, height: 174 },
        settings: ${js(countdown)}, storage: { start: "2026-10-01" } });
      // a frame whose colour scheme differs from its element's gets an opaque backdrop: match the theme's
      for (const f of document.querySelectorAll("iframe")) f.style.colorScheme = getComputedStyle(f.contentDocument.documentElement).colorScheme || "normal";
      window.__step = "fonts";
      await document.fonts.ready;
      for (const f of document.querySelectorAll("iframe")) await f.contentDocument.fonts.ready;
      window.__step = "settle";
      await new Promise((r) => setTimeout(r, 600)); // the widgets' first drawing
      window.__ready = true;
    })().catch((e) => { window.__error = String(e && e.stack || e); });
  <\/script></body></html>`;
}
function serve(req, res) {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/page") { res.setHeader("Content-Type", "text/html; charset=utf-8"); return res.end(page(u.searchParams.get("theme"), u.searchParams.get("lang"))); }
  let base, rel;
  if (u.pathname.startsWith("/fw/")) { base = ROOT; rel = u.pathname.slice(4); }
  else if (u.pathname.startsWith("/theme/")) {
    const [, , id, ...rest] = u.pathname.split("/");
    const th = themes.find((x) => x.id === decodeURIComponent(id));
    if (!th) { res.statusCode = 404; return res.end(); }
    base = th.dir; rel = rest.join("/");
  } else { res.statusCode = 404; return res.end(); }
  const file = path.resolve(base, decodeURIComponent(rel));
  if (!file.startsWith(path.resolve(base) + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
  res.setHeader("Content-Type", MIME[path.extname(file).toLowerCase()] || "application/octet-stream");
  res.end(fs.readFileSync(file));
}
const server = http.createServer(serve);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${server.address().port}`;

// ── one headless browser, driven over the DevTools protocol ──
const port = 9400 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fw-theme-previews-"));
const proc = spawn(BROWSER, [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  "--hide-scrollbars", "--force-color-profile=srgb", "--mute-audio", "--no-first-run", "--no-default-browser-check",
  // a tab in the background stops drawing and loading fonts: keep ours going
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
  "--disable-extensions", "--disable-component-extensions-with-background-pages", "--disable-default-apps", "--disable-sync",
  ...(process.platform === "linux" ? ["--no-sandbox", "--disable-gpu"] : []),
  "about:blank",
], { stdio: "ignore" });
let target;
for (let i = 0; i < 100 && !target; i++) {
  await sleep(150);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((x) => x.type === "page"); } catch { /* not up yet */ }
}
if (!target) { proc.kill(); throw new Error("the browser didn't start"); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let seq = 0;
const waiting = new Map();
ws.onmessage = (m) => { const msg = JSON.parse(m.data); if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); } };
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const n = ++seq;
  waiting.set(n, (msg) => (msg.error ? reject(new Error(`${method}: ${msg.error.message}`)) : resolve(msg.result)));
  ws.send(JSON.stringify({ id: n, method, params }));
});
const evaluate = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;
// only our tab, in front (an extension's welcome tab would push it back)
for (const t of (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((x) => x.type === "page" && x.id !== target.id))
  await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`).catch(() => {});
await send("Page.enable");
await send("Page.bringToFront");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Taipei" }).catch(() => {});

let failed = 0;
try {
  for (const th of themes) {
    fs.mkdirSync(path.join(OUT, th.id), { recursive: true });
    for (const lang of LANGS) {
      await send("Emulation.setLocaleOverride", { locale: lang }).catch(() => {});
      await send("Page.navigate", { url: `${site}/page?theme=${encodeURIComponent(th.id)}&lang=${encodeURIComponent(lang)}` });
      let state = null;
      for (let i = 0; i < 100 && !state; i++) { await sleep(150); state = await evaluate("window.__ready ? 'ready' : window.__error || null").catch(() => null); }
      if (state !== "ready") {
        const seen = await evaluate("JSON.stringify({ frames: [...document.querySelectorAll('iframe')].map((f) => f.contentDocument && f.contentDocument.readyState), host: typeof FWHost, step: window.__step, fonts: [document.fonts.status, ...[...document.querySelectorAll('iframe')].map((f) => f.contentDocument.fonts.status)] })").catch((e) => e.message);
        console.error(`✗ ${th.id} ${lang}: ${state || "timed out"} ${seen}`);
        failed++;
        continue;
      }
      const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
      const file = path.join(OUT, th.id, `preview.${lang}.png`);
      fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
      console.log(`✓ ${path.relative(process.cwd(), file)}`);
    }
  }
} finally {
  ws.close();
  proc.kill();
  server.close();
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* the browser may still hold it */ }
}
process.exit(failed ? 1 : 0);
