// Takes the pictures of FullWidget's own windows for the Microsoft Store screenshots: the AI
// workshop with a widget it has just made, the theme editor and the automation page, in each
// language. build/store-shots.mjs then puts them on a sample desktop.
//
//   dotnet build src/FullWidget          (the Debug build is used)
//   node build/store-app-shots.mjs --out <folder> [--langs zh-TW,zh-CN,en]
//     writes <folder>/<lang>/{workshop,workshop-preview,themes,auto}.png and <folder>/<lang>/meta.json
//
// It runs FullWidget with a test profile (.tools/qa/e2e-store-app, through --data-dir), never your
// own settings. The AI is a fake service on this PC that answers with a widget written here, so
// no AI service, key or network is used; what the automation page sees is a test file too
// (FULLWIDGET_TEST_FACTS). Windows open on the screen while it runs: don't use the mouse.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Profile, sleep } from "../tests/e2e/lib.mjs";

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const OUT = path.resolve(opt("--out") || "store-app-shots");
const LANGS = (opt("--langs") || "zh-TW,zh-CN,en").split(",");
// the windows' pages, in CSS pixels, drawn at 1.25× (what build/store-shots.mjs lays them out at)
const CC = { width: 1120, height: 700 }, WS = { width: 1220, height: 740 }, SCALE = 1.25;

const T = (o, lang) => o[lang] ?? o.en;
const WORDS = {
  request: { "zh-TW": "喝水提醒：一天 8 杯，點一下記一杯，顯示今天喝了幾杯", "zh-CN": "喝水提醒：一天 8 杯，点一下记一杯，显示今天喝了几杯", en: "A water tracker: 8 glasses a day, click to count one, show how many I've had today" },
  reply: { "zh-TW": "好的，這是一個喝水提醒：今天的 8 杯排成一排，喝一杯就點一下，到了 8 杯會恭喜你。", "zh-CN": "好的，这是一个喝水提醒：今天的 8 杯排成一排，喝一杯就点一下，到了 8 杯会恭喜你。", en: "Here's a water tracker: today's 8 glasses in a row, click once for each glass, and it cheers when you reach 8." },
  name: { "zh-TW": "喝水提醒", "zh-CN": "喝水提醒", en: "Water tracker" },
  today: { "zh-TW": "今天喝了", "zh-CN": "今天喝了", en: "Today" },
  unit: { "zh-TW": "杯", "zh-CN": "杯", en: "glasses" },
  add: { "zh-TW": "喝一杯", "zh-CN": "喝一杯", en: "Had one" },
  done: { "zh-TW": "今天喝夠了", "zh-CN": "今天喝够了", en: "That's all 8" },
  work: { "zh-TW": "工作", "zh-CN": "工作", en: "Work" },
  game: { "zh-TW": "遊戲", "zh-CN": "游戏", en: "Gaming" },
  rGame: { "zh-TW": "打遊戲", "zh-CN": "打游戏", en: "Gaming" },
  rNight: { "zh-TW": "晚上", "zh-CN": "晚上", en: "Night" },
  rMusic: { "zh-TW": "聽歌", "zh-CN": "听歌", en: "Music" },
  rOffice: { "zh-TW": "公司", "zh-CN": "公司", en: "Office" },
  dusk: { "zh-TW": "黃昏", "zh-CN": "黄昏", en: "Dusk" },
};

/** The widget the "AI" writes, in a language. */
function widget(lang) {
  const files = {
    "widget.json": JSON.stringify({ id: "my.water", name: T(WORDS.name, lang), version: "1.0.0", entry: "index.html", size: { width: 300, height: 190 }, permissions: [] }, null, 2),
    "index.html": `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div class="top"><span class="w-label">${T(WORDS.today, lang)}</span><span class="w-num count"><b id="n">0</b> / 8 ${T(WORDS.unit, lang)}</span></div>
  <div class="cups" id="cups"></div>
  <button class="w-btn is-primary" id="add">${T(WORDS.add, lang)}</button>
  <script src="main.js"></script>
</body>
</html>`,
    "style.css": `body { display: flex; flex-direction: column; justify-content: space-between; }
.top { display: flex; align-items: baseline; justify-content: space-between; }
.count { font-size: 1.1rem; color: var(--w-fg-muted); }
.count b { font-size: 2.4rem; color: var(--w-fg); font-weight: 600; }
.cups { display: grid; grid-template-columns: repeat(8, 1fr); gap: 6px; }
.cup { height: 34px; border-radius: 6px 6px 10px 10px; background: var(--w-track); position: relative; overflow: hidden; }
.cup.full::after { content: ""; position: absolute; inset: 30% 0 0; background: var(--w-accent); border-radius: 4px 4px 10px 10px; }
#add { align-self: flex-start; }`,
    "main.js": `let cups = 0;
const day = () => new Date().toDateString();
function show() {
  document.getElementById("n").textContent = cups;
  document.getElementById("cups").innerHTML = Array.from({ length: 8 }, (_, i) => \`<i class="cup\${i < cups ? " full" : ""}"></i>\`).join("");
  document.getElementById("add").textContent = cups >= 8 ? ${JSON.stringify(T(WORDS.done, lang))} : ${JSON.stringify(T(WORDS.add, lang))};
}
widget.storage.get("cups").then((v) => { cups = v && v.day === day() ? v.n : 0; show(); });
document.getElementById("add").addEventListener("click", () => {
  if (cups >= 8) return;
  cups++;
  show();
  widget.storage.set("cups", { day: day(), n: cups });
});`,
  };
  const fence = (name, body) => "```" + name.split(".").pop() + " " + name + "\n" + body + "\n```\n";
  return T(WORDS.reply, lang) + "\n\n" + Object.entries(files).map(([f, b]) => fence(f, b)).join("\n");
}

// ── the fake AI service ──
const answers = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    if (req.method === "GET") { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ object: "list", data: [{ id: "fake-coder" }] })); }
    let j = {};
    try { j = JSON.parse(body); } catch { /* not JSON */ }
    const text = answers.shift() || "OK";
    if (!j.stream) { res.writeHead(200, { "content-type": "application/json" }); return res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: text } }], usage: { total_tokens: 40 } })); }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    for (const c of text.match(/[\s\S]{1,64}/g) || []) { res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: c } }] })}\n\n`); await sleep(3); }
    if (j.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 2100, completion_tokens: 900, total_tokens: 3000 } })}\n\n`);
    res.write("data: [DONE]\n\n");
    res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/v1`;

// ── the test profile ──
const p = new Profile("store-app").reset();
const FACTS = path.join(p.dir, "facts.json");
fs.writeFileSync(FACTS, JSON.stringify({ app: "steam.exe", now: "2026-12-07T23:10:00", screens: 2, playing: true, networks: ["Home WiFi"] }));
await p.start({ FULLWIDGET_TEST_FACTS: FACTS, FULLWIDGET_TEST_SETTLE_MS: "300", FULLWIDGET_TEST_CLIPBOARD: "0" });
p.cmd("add fullwidget.media");
await sleep(1500);

const shoot = async (page, size, file, clip) => {
  await page.send("Emulation.setDeviceMetricsOverride", { width: size.width, height: size.height, deviceScaleFactor: SCALE, mobile: false });
  await sleep(900);
  const r = await page.send("Page.captureScreenshot", { format: "png", ...(clip ? { clip } : {}) });
  fs.writeFileSync(file, Buffer.from(r.result.data, "base64"));
};
const reset = (page) => page.send("Emulation.clearDeviceMetricsOverride", {}).catch(() => {});

let cc = await p.control("settings");
// the AI service: the fake one (its address and a made-up key, only in this test profile)
await cc.call("ai.set", { provider: "custom" });
await cc.call("ai.set", { baseUrl: BASE, model: "deepseek-chat" });
for (let i = 0; i < 40 && !(await cc.eval(`!!document.getElementById("ai-key")`)); i++) await sleep(200);
await cc.eval(`document.getElementById("ai-key").focus()`);
await cc.insertText("sk-store-shots-fake");
await cc.eval(`document.querySelector('[data-action="aiKeySave"]').click(), true`);
await sleep(800);
// two layouts and a theme of one's own
const work = (await cc.call("layout.create", { name: "Work" })).id;
const game = (await cc.call("layout.create", { name: "Gaming" })).id;
await cc.call("theme.global", { id: "instrument" });
await cc.call("theme.override", { key: "accentColor", value: "#f4a261" });
await cc.call("theme.override", { key: "radius", value: 18 });
const dusk = (await cc.call("theme.saveAs", { name: "Dusk", inherit: true })).id;
await cc.call("theme.edit", { id: dusk, key: "background", value: "#2a1f2d" });
await cc.call("theme.global", { id: "instrument" });
const S0 = await cc.state();
const media = S0.instances.findLast((i) => i.widget === "fullwidget.media").id;
cc.close();

for (const lang of LANGS) {
  const dir = path.join(OUT, lang);
  fs.mkdirSync(dir, { recursive: true });
  p.cmd(`lang ${lang}`);
  await sleep(1200);
  cc = await p.control("auto");
  await cc.call("layout.rename", { id: work, name: T(WORDS.work, lang) });
  await cc.call("layout.rename", { id: game, name: T(WORDS.game, lang) });
  await cc.call("theme.rename", { id: dusk, name: T(WORDS.dusk, lang) });

  // ── the automation page: four rules, the first holding now ──
  for (const r of (await cc.state()).automation.rules) await cc.call("rule.delete", { id: r.id });
  await cc.call("rule.save", { rule: { id: "game", name: T(WORDS.rGame, lang), when: [{ kind: "app", apps: ["steam.exe", "epicgameslauncher.exe"] }, { kind: "fullscreen" }], match: "any", then: { layout: game } } });
  await cc.call("rule.save", { rule: { id: "night", name: T(WORDS.rNight, lang), when: [{ kind: "time", from: "22:00", to: "07:00" }], then: { theme: dusk } } });
  await cc.call("rule.save", { rule: { id: "music", name: T(WORDS.rMusic, lang), when: [{ kind: "media" }], then: { show: [media] } } });
  await cc.call("rule.save", { rule: { id: "office", name: T(WORDS.rOffice, lang), when: [{ kind: "network", networks: ["Office-5G"] }, { kind: "screens", value: "more" }], then: { layout: work } } });
  await cc.call("automation.on", { on: true });
  await sleep(1500);
  await shoot(cc, CC, path.join(dir, "auto.png"));
  await cc.call("automation.on", { on: false });
  await sleep(600);

  // ── the theme editor, on the theme of one's own ──
  await reset(cc);
  await cc.eval(`go("themes"), true`).catch(() => {});
  p.cmd("page themes");
  await sleep(1200);
  await cc.eval(`ui.themeEdit = null, render(), true`); // the editor from the language before
  await sleep(400);
  await cc.eval(`document.querySelector('[data-action=themeEdit][data-id="${dusk}"]').click(), true`);
  await sleep(1200);
  await shoot(cc, CC, path.join(dir, "themes.png"));
  await reset(cc);
  cc.close();

  // ── the AI workshop: asked for a widget, the answer in, the widget running beside it ──
  p.cmd("workshop");
  const ws = await p.page("workshop.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
  ws.call = (m, params) => ws.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
  await sleep(500);
  const { id } = await ws.call("ws.new", { request: T(WORDS.request, lang) });
  await sleep(600);
  answers.push(widget(lang));
  await ws.eval("ui.mode = 'api'; render()");
  await ws.call("ws.ask", { request: T(WORDS.request, lang) });
  await ws.call("ws.grant").catch(() => {});
  const preview = await p.page(`draft-${id}.widgets.local`, { ready: "!!document.getElementById('add')" });
  // five glasses so far today
  await preview.eval(`cups = 5, show(), true`);
  await ws.send("Emulation.setDeviceMetricsOverride", { width: WS.width, height: WS.height, deviceScaleFactor: SCALE, mobile: false });
  // the check after the answer, and the note of what it took, gone
  for (let i = 0; i < 40 && (await ws.eval(`/檢查中|检查中|Checking/.test(document.body.innerText)`)); i++) await sleep(250);
  await sleep(4500);
  const stage = await ws.eval(`(() => { const r = document.getElementById("stage").getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; })()`);
  await shoot(ws, WS, path.join(dir, "workshop.png"));
  await reset(ws);
  // the widget's card on its own, see-through around it
  const card = await preview.eval(`(() => { const b = document.body.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; })()`);
  await preview.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } });
  const dpr = await preview.eval("devicePixelRatio");
  const shot = await preview.send("Page.captureScreenshot", { format: "png", fromSurface: true, clip: { ...card, scale: SCALE / dpr } });
  fs.writeFileSync(path.join(dir, "workshop-preview.png"), Buffer.from(shot.result.data, "base64"));
  fs.writeFileSync(path.join(dir, "meta.json"), JSON.stringify({ stage, card: { width: card.width, height: card.height },
    titles: { workshop: await ws.eval("document.title"), cc: (await p.control("mine").then(async (c) => { const t = await c.eval("document.title"); c.close(); return t; })) } }, null, 2));
  preview.close();
  await ws.call("ws.closeDraft").catch(() => {});
  ws.close();
  console.log(`✓ ${lang}`);
}

await p.stop();
server.close();
