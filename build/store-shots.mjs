// Draws the Microsoft Store screenshots of the desktop: the real built-in widgets, running on the
// sample wallpapers (build/preview-photos) in each built-in theme, never anyone's own desktop.
//
//   node build/store-shots.mjs --out <folder> [--app <folder>] [--langs zh-TW,zh-CN,en] [--scenes night,paper,…]
//     writes <folder>/<lang>/<n>-<scene>.png, 1920 × 1080
//   --app: the pictures of FullWidget's own windows from build/store-app-shots.mjs; with them, the
//     scenes with the AI workshop, the theme editor and the automation page are drawn too
//   options: --browser <path to Chrome or Edge>
//
// Like build/theme-previews.mjs: the widgets run in a headless Chrome or Edge through
// site/widget-host.js, with the sample content of build/previews.json and made-up system figures.
// The weather widgets read open-meteo.com for the sample cities (Taipei, Shanghai, London), so
// they need the internet. The clocks show the time they're drawn at, which the weather's hours start
// from too (in the sample city's time zone).
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const OUT = path.resolve(opt("--out") || "store-shots");
const APP = opt("--app") ? path.resolve(opt("--app")) : null;
const LANGS = (opt("--langs") || "zh-TW,zh-CN,en").split(",");
// the page is laid out at 1536 × 864 and drawn at 1.25×: 1920 × 1080, everything a bit bigger
const W = 1536, H = 864, SCALE = 1.25;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const BROWSER = opt("--browser") || [
  process.env.CHROME_PATH,
  // Chrome for Testing in .tools/chrome (npx @puppeteer/browsers install chrome@stable --path .tools/chrome), newest first
  ...(fs.existsSync(path.join(ROOT, ".tools/chrome/chrome")) ? fs.readdirSync(path.join(ROOT, ".tools/chrome/chrome")).sort().reverse()
    .map((v) => path.join(ROOT, ".tools/chrome/chrome", v, "chrome-win64/chrome.exe")) : []),
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe", "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
].find((p) => p && fs.existsSync(p));
if (!BROWSER) { console.error("no Chrome or Edge found (set --browser or CHROME_PATH)"); process.exit(2); }

const SAMPLES = JSON.parse(fs.readFileSync(path.join(ROOT, "build/previews.json"), "utf8"));
const pick = (v, lang) => (v && typeof v === "object" && !Array.isArray(v) && ("zh-TW" in v || "en" in v) ? v[lang] ?? v.en : v);
const now = new Date();
const today = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
const fill = (v) => JSON.parse(JSON.stringify(v).replaceAll('"{today}"', JSON.stringify(today)));

// ── the scenes: a wallpaper, a theme, and where each widget goes (x, y, width, height at 1536 × 864) ──
const SCENES = {
  // the moon over the sea stays clear, top right
  night: { wall: "4-night-sea.jpg", theme: "instrument", widgets: [
    ["clock", 56, 184, 440, 210],
    ["weather", 56, 412, 440, 260],
    ["calendar", 516, 184, 320, 320],
    ["sysinfo", 516, 522, 320, 224],
    ["todo", 1176, 440, 300, 360],
    ["netspeed", 856, 610, 300, 170],
  ] },
  // paper cards on the green hills, the sun left alone
  paper: { wall: "3-green-hills.jpg", theme: "paper", widgets: [
    ["analogclock", 64, 184, 250, 250],
    ["calendar", 334, 184, 320, 320],
    ["countdown", 64, 454, 250, 190],
    ["weather", 674, 184, 360, 225],
    ["notes", 674, 429, 360, 260],
    ["todo", 334, 524, 320, 316],
  ] },
  // just the type, over the dusk sky; the sun behind the hills stays clear
  dusk: { wall: "1-mountain-dusk.jpg", theme: "type", widgets: [
    ["clock", 896, 170, 580, 290],
    ["forecast", 900, 480, 560, 300],
    ["pomodoro", 64, 200, 340, 190],
    ["netspeed", 64, 410, 320, 180],
  ] },
};
// a theme of one's own, the one the theme editor shows (build/store-app-shots.mjs makes it the same)
const DUSK = { id: "my.dusk", base: "instrument", appearance: { accentColor: "#f4a261", radius: 18, background: "#2a1f2d" }, href: "" };
// FullWidget's windows on a desktop: the window's page (from --app) under a title bar like Windows
// draws it, at (x, y); the AI workshop's widget is a window of its own, over the workshop's stage
Object.assign(SCENES, {
  workshop: { wall: "2-dawn-lake.jpg", theme: "instrument", window: { page: "workshop", x: 246, y: 184, w: 1220, h: 740, scale: 0.855 }, widgets: [] },
  themes: { wall: "5-desert.jpg", theme: DUSK, window: { page: "themes", x: 544, y: 190, w: 1120, h: 700, scale: 0.85 }, widgets: [
    ["clock", 56, 190, 320, 160],
    ["weather", 56, 370, 320, 200],
    ["countdown", 56, 590, 320, 200],
  ] },
  auto: { wall: "6-snow-peak.jpg", theme: "instrument", window: { page: "auto", x: 56, y: 190, w: 1120, h: 700, scale: 0.85 }, widgets: [
    ["clock", 1080, 190, 320, 160],
    ["sysinfo", 1080, 370, 320, 224],
    ["netspeed", 1080, 614, 320, 180],
  ] },
});
// each picture's headline, top left, like the 1.x pictures: [headline, the line under it]
const HEADLINES = {
  night: { "zh-TW": ["時間、天氣、電腦狀態，一眼看完。", "內建 38 個組件，打開就有，全部免費。"],
           "zh-CN": ["时间、天气、电脑状态，一眼看完。", "内置 38 个组件，打开就有，全部免费。"],
           en: ["Time, weather and your PC, at a glance.", "38 built-in widgets, ready to go, all free."] },
  paper: { "zh-TW": ["換一套主題，像換了一張桌子。", "三套內建主題一鍵切換，也能做自己的。"],
           "zh-CN": ["换一套主题，像换了一张桌子。", "三套内置主题一键切换，也能做自己的。"],
           en: ["A new theme, a whole new desk.", "Three built-in themes, one click apart. Or make your own."] },
  dusk: { "zh-TW": ["字，直接寫在桌布上。", "顏色、圓角、透明度，都能調。"],
          "zh-CN": ["字，直接写在壁纸上。", "颜色、圆角、透明度，都能调。"],
          en: ["Just the words, on your wallpaper.", "Colors, corners and opacity are yours to set."] },
  workshop: { "zh-TW": ["說一句話，AI 做出組件。", "旁邊馬上跑起來；點一下想改的地方，再說一句只改那裏。"],
              "zh-CN": ["说一句话，AI 做出组件。", "旁边马上跑起来；点一下想改的地方，再说一句只改那里。"],
              en: ["Say it, and AI builds the widget.", "It runs beside you as it's made. Point at a part to change just that."] },
  themes: { "zh-TW": ["做一套自己的主題。", "顏色、字型、形狀、紋理，改了桌面上的組件馬上跟著變。"],
            "zh-CN": ["做一套自己的主题。", "颜色、字体、形状、纹理，改了桌面上的组件马上跟着变。"],
            en: ["Make a theme of your own.", "Colors, fonts, shapes and textures. Your widgets follow as you go."] },
  auto: { "zh-TW": ["桌面自己會換。", "打開遊戲換遊戲方案、晚上換暗色主題，全在這台電腦上。"],
          "zh-CN": ["桌面自己会换。", "打开游戏换游戏方案、晚上换暗色主题，全在这台电脑上。"],
          en: ["A desktop that changes by itself.", "A gaming layout while you play, a dark theme at night. All on your PC."] },
};
// dark letters where the wallpaper behind the headline is light
const INK = { paper: "#16283a", workshop: "#3b221b", themes: "#3b221b", auto: "#16283a" };
const FONTS = { "zh-TW": "'Microsoft JhengHei UI','Microsoft JhengHei'", "zh-CN": "'Microsoft YaHei UI','Microsoft YaHei'", en: "'Segoe UI Variable Display','Segoe UI'" };
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const ORDER = (opt("--scenes") || Object.keys(SCENES).filter((k) => APP || !SCENES[k].window).join(",")).split(",");

/** JSON to put inside a <script>: "</script>" in it would end the script. */
const js = (v) => JSON.stringify(v).replace(/</g, String.fromCharCode(92) + "u003c");
function page(name, lang) {
  const sc = SCENES[name];
  const items = sc.widgets.map(([folder, x, y, w, h]) => {
    const s = SAMPLES[`fullwidget.${folder}`] || {};
    const settings = Object.fromEntries(Object.entries(s.settings || {}).map(([k, v]) => [k, pick(v, lang)]));
    const storage = Object.fromEntries(Object.entries(s.storage || {}).map(([k, v]) => [k, fill(pick(v, lang))]));
    return { folder, x, y, w, h, settings, storage, script: s.script ? pick(s.script, lang) : null, network: !!s.network };
  });
  const head = "";
  const win = sc.window && APP ? (() => {
    const meta = JSON.parse(fs.readFileSync(path.join(APP, lang, "meta.json"), "utf8"));
    const title = sc.window.page === "workshop" ? meta.titles.workshop : meta.titles.cc;
    const { x, y, w, h, scale = 1 } = sc.window;
    let inner = `<img class="page" src="/app/${lang}/${sc.window.page}.png" style="position:absolute;left:0;top:32px;width:${w}px;height:${h}px">`;
    if (sc.window.page === "workshop") {
      const st = meta.stage, c = meta.card;
      inner += `<img class="card" src="/app/${lang}/workshop-preview.png" style="left:${st.x + (st.w - c.width) / 2}px;top:${32 + st.y + (st.h - c.height) / 2}px;width:${c.width}px;height:${c.height}px">`;
    }
    return `<div class="win" style="left:${x}px;top:${y}px;width:${w}px;height:${h + 32}px;transform:scale(${scale});transform-origin:0 0">
      <div class="bar"><img src="/fw/build/logo/logo-32.png"><span>${title.replace(/</g, "&lt;")}</span><i>&#xE921;</i><i>&#xE922;</i><i>&#xE8BB;</i></div>${inner}</div>`;
  })() : "";
  const hl = HEADLINES[name]?.[lang];
  const headline = hl ? `<div class="hl${INK[name] ? " ink" : ""}" style="font-family:${FONTS[lang] || FONTS.en},sans-serif${INK[name] ? ";color:" + INK[name] : ""}"><h1>${esc(hl[0])}</h1><p>${esc(hl[1])}</p></div>` : "";
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
    body{background:#000 url("/fw/build/preview-photos/${sc.wall}") center/cover no-repeat}
    iframe{position:absolute;border:0;background:transparent}
    .win{position:absolute;border-radius:8px;overflow:hidden;background:rgb(14,16,19);box-shadow:0 0 0 1px rgba(255,255,255,.10),0 30px 80px rgba(0,0,0,.55),0 8px 24px rgba(0,0,0,.35)}
    .win .bar{height:32px;display:flex;align-items:center;gap:10px;padding-left:12px;color:#e8e8ea;font:12px "Segoe UI Variable Text","Segoe UI","Microsoft JhengHei UI","Microsoft YaHei UI",sans-serif}
    .win .bar img{width:16px;height:16px}
    .win .bar span{flex:1}
    .win .bar i{width:46px;text-align:center;font:normal 10px "Segoe Fluent Icons","Segoe MDL2 Assets";color:#e8e8ea}
    .win .page{display:block}
    .win .card{position:absolute;filter:drop-shadow(0 6px 16px rgba(0,0,0,.45))}
    .hl{position:absolute;left:56px;top:40px;right:56px;color:#fff;text-shadow:0 2px 18px rgba(0,0,0,.35)}
    .hl h1{margin:0;font-size:54px;font-weight:700;letter-spacing:.02em;line-height:1.2}
    .hl.ink{text-shadow:0 1px 14px rgba(255,255,255,.35)}
    .hl p{margin:14px 0 0;font-size:20px;font-weight:400;opacity:.88}
  </style></head><body>${headline}${win}
  <script src="/fw/site/widget-host.js"></script><script>
    (async () => {
      const items = ${js(items)}, lang = ${js(lang)}, head = ${js(head)}, theme = ${js(sc.theme)};
      const winEl = document.querySelector(".win");
      const GB = 1024 ** 3;
      const SYSTEM = { cpu: { usage: 18.4, cores: 12 }, memory: { usage: 54.2, total: 16 * GB, used: Math.round(8.67 * GB), available: Math.round(7.33 * GB) },
        network: { down: 1240000, up: 186000, totalDown: Math.round(2.1 * GB), totalUp: Math.round(0.7 * GB) },
        disk: [{ name: "C:", label: "", type: "fixed", total: 476 * GB, free: 128 * GB, usage: 73.1 }] };
      const calls = {
        "system.subscribe": () => SYSTEM, "system.unsubscribe": () => null,
        "system.history": () => { const n = Date.now(), points = []; for (let i = 299; i >= 0; i--) { const s = i / 9; points.push([n - i * 1000, 18 + 6 * Math.sin(s), 54 + Math.sin(s / 3), 1.2e6 * (0.6 + 0.4 * Math.sin(s / 2)), 1.8e5]); } return { now: n, points }; },
        "media.get": () => ({ available: false }), "media.subscribe": () => ({ available: false }), "media.unsubscribe": () => null,
        "notify.show": () => null, "notify.cancel": () => null,
        // the weather's own requests, made here (open-meteo answers any page)
        "net.fetch": async (p) => { const r = await fetch(p.url); return { url: r.url, status: r.status, statusText: r.statusText, ok: r.ok, headers: {}, body: await r.text(), encoding: "text" }; },
      };
      const frames = [];
      for (const it of items) {
        const f = document.createElement("iframe");
        Object.assign(f.style, { left: it.x + "px", top: it.y + "px", width: it.w + "px", height: it.h + "px" });
        document.body.insertBefore(f, winEl); // under the window
        window.__step = it.folder;
        await FWHost.mount(f, { root: "/fw/", folder: it.folder, locale: lang, theme, head, settings: it.settings, storage: it.storage, size: { width: it.w, height: it.h }, calls });
        frames.push([f, it]);
      }
      for (const [f, it] of frames) {
        f.style.colorScheme = getComputedStyle(f.contentDocument.documentElement).colorScheme || "normal";
        if (it.script) f.contentWindow.eval(it.script);
      }
      window.__step = "fonts";
      await document.fonts.ready;
      for (const [f] of frames) await f.contentDocument.fonts.ready;
      for (const img of document.images) if (!img.complete) await new Promise((r) => { img.onload = img.onerror = r; });
      // the weather: until its message is gone (the data is in), at most 15 s
      window.__step = "network";
      for (let i = 0; i < 60; i++) {
        if (frames.every(([f, it]) => { if (!it.network) return true; const m = f.contentDocument.getElementById("msg"); return !m || m.hidden; })) break;
        await new Promise((r) => setTimeout(r, 250));
      }
      await new Promise((r) => setTimeout(r, 1200)); // transitions and the first tick
      window.__ready = true;
    })().catch((e) => { window.__error = String(e && e.stack || e); });
  <\/script></body></html>`;
}

const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2", ".ttf": "font/ttf" };
function serve(req, res) {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/page") { res.setHeader("Content-Type", "text/html; charset=utf-8"); return res.end(page(u.searchParams.get("scene"), u.searchParams.get("lang"))); }
  const [base, rel] = u.pathname.startsWith("/fw/") ? [ROOT, u.pathname.slice(4)] : u.pathname.startsWith("/app/") && APP ? [APP, u.pathname.slice(5)] : [null, null];
  if (!base) { res.statusCode = 404; return res.end(); }
  const file = path.resolve(base, decodeURIComponent(rel));
  if (!file.startsWith(base + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
  res.setHeader("Content-Type", MIME[path.extname(file).toLowerCase()] || "application/octet-stream");
  res.end(fs.readFileSync(file));
}
const server = http.createServer(serve);
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const site = `http://127.0.0.1:${server.address().port}`;

const port = 9400 + Math.floor(Math.random() * 500);
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "fw-store-shots-"));
const proc = spawn(BROWSER, [
  "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, `--window-size=${W},${H}`,
  "--hide-scrollbars", "--force-color-profile=srgb", "--mute-audio", "--no-first-run", "--no-default-browser-check",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
  "--disable-extensions", "--disable-component-extensions-with-background-pages", "--disable-default-apps", "--disable-sync",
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
await send("Page.enable");
await send("Page.bringToFront");
await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: SCALE, mobile: false });
await send("Emulation.setTimezoneOverride", { timezoneId: "Asia/Taipei" }).catch(() => {});

let failed = 0;
try {
  for (const lang of LANGS) {
    fs.mkdirSync(path.join(OUT, lang), { recursive: true });
    await send("Emulation.setLocaleOverride", { locale: lang }).catch(() => {});
    // the sample city's time: the weather's hours start where the clock is
    await send("Emulation.setTimezoneOverride", { timezoneId: { "zh-TW": "Asia/Taipei", "zh-CN": "Asia/Shanghai", en: "Europe/London" }[lang] || "Asia/Taipei" }).catch(() => {});
    for (const [i, name] of ORDER.entries()) {
      await send("Page.navigate", { url: `${site}/page?scene=${encodeURIComponent(name)}&lang=${encodeURIComponent(lang)}` });
      let state = null;
      for (let k = 0; k < 200 && !state; k++) { await sleep(150); state = await evaluate("window.__ready ? 'ready' : window.__error || null").catch(() => null); }
      if (state !== "ready") { console.error(`✗ ${name} ${lang}: ${state || "timed out at " + (await evaluate("window.__step").catch(() => "?"))}`); failed++; continue; }
      const shot = await send("Page.captureScreenshot", { format: "png", clip: { x: 0, y: 0, width: W, height: H, scale: 1 } });
      const file = path.join(OUT, lang, `${i + 1}-${name}.png`);
      fs.writeFileSync(file, Buffer.from(shot.data, "base64"));
      console.log(`✓ ${file}`);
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
