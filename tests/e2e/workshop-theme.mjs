// 設計主題 in both workshops: a theme made from scratch, not built on a built-in one. First the AI
// workshop against a fake AI service on this PC (its first answer is hard to read on purpose and
// brings a script, so the workshop leaves the script out and has the rest fixed), then the 樣式 tab,
// versions side by side, on the desktop and back; then the workshop by hand: the code editor, the
// 樣式 tab, adding it to the themes; and the market's check of both.
//
//   node tests/e2e/workshop-theme.mjs [--shots <folder>]
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { ROOT, Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const shotsAt = process.argv.indexOf("--shots");
const SHOTS = shotsAt > 0 ? process.argv[shotsAt + 1] : null;
const until = async (what, fn, timeout = 15000) => {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; last = v; } catch (e) { last = e.message; } await sleep(150); }
  throw new Error(`waited for ${what}: ${JSON.stringify(last)}`);
};

// ── the fake service ──
const KEY = "sk-fake-theme-test-51a0";
const asked = [], answers = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    if (req.method === "GET") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ data: [{ id: "fake" }] })); return; }
    asked.push(JSON.parse(body));
    const text = answers.shift() || "（沒有準備回答）";
    res.writeHead(200, { "content-type": "text/event-stream" });
    for (const c of text.match(/[\s\S]{1,200}/g)) { res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: c } }] })}\n\n`); await sleep(4); }
    res.end("data: [DONE]\n\n");
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/v1`;
const fence = (name, lang, body) => "```" + lang + " " + name + "\n" + body + "\n```\n";

// an old newspaper: a light card; the first answer leaves the dark card's lines and pale notes
const NEWS_JSON = `{
  "id": "my.whatever",
  "name": "舊報紙",
  "description": "米色的紙、襯線字、朱紅的重點",
  "version": "1.0.0",
  "author": "",
  "appearance": {
    "style": "transparent",
    "background": "#f3ead6",
    "backgroundOpacity": 1,
    "textColor": "#2b2419",
    "accentColor": "#b23a26",
    "fontFamily": "Georgia",
    "radius": 2,
    "padding": 16,
    "shadow": true
  }
}`;
const css = (lines, muted) => `:root {
  color-scheme: light;
  --w-fg-muted: ${muted};
  --w-fg-faint: #cfc2a6;
  --w-on-accent: #fff8ea;
  --w-warn: #8a5a00;
  --w-danger: #a3221a;
${lines}  --w-font-fallback: Georgia, "Microsoft JhengHei UI", "Microsoft YaHei UI", serif;
  --w-font-title: Georgia, "Microsoft JhengHei UI", serif;
  --w-font-num: Georgia, serif;
  --w-display-weight: 400;
  --w-shadow: 0 calc(1px / var(--w-size-scale)) calc(2px / var(--w-size-scale)) rgba(60, 40, 10, 0.2), 0 calc(3px / var(--w-size-scale)) calc(10px / var(--w-size-scale)) rgba(60, 40, 10, 0.2);
}
body { background: repeating-linear-gradient(0deg, rgba(120, 90, 40, 0.03) 0 1px, transparent 1px 3px), var(--w-bg); }
.w-check { border-radius: 2px; }
.w-btn { border-radius: 2px; }
.w-bar { height: 3px; border-radius: 0; }`;
const LINES = "  --w-border: rgba(43, 36, 25, 0.18);\n  --w-rule: rgba(43, 36, 25, 0.2);\n  --w-track: rgba(43, 36, 25, 0.14);\n  --w-control-bg: rgba(43, 36, 25, 0.05);\n  --w-hover: rgba(43, 36, 25, 0.07);\n";
const FIRST = "一張放舊了的報紙。\n\n" + fence("theme.json", "json", NEWS_JSON) + fence("theme.css", "css", css("", "#e0d5bd")) + fence("main.js", "js", "alert(1)");
const FIXED = "補上淺色卡片的線條，次要文字加深。\n\n" + fence("theme.css", "css", css(LINES, "#6d6150"));

// ── a test profile, with a photo of ours for its wallpaper ──
const p = new Profile("workshop-theme", { port: 9351 }).reset();
fs.mkdirSync(p.dir, { recursive: true });
const wallPic = path.join(p.dir, "wall.jpg"), wallState = path.join(p.dir, "wallpaper-state.json");
fs.copyFileSync(path.join(ROOT, "build", "preview-photos", "3-green-hills.jpg"), wallPic);
fs.writeFileSync(wallState, JSON.stringify({ screens: {}, fit: "fill" }));
await p.start({ FULLWIDGET_TEST_WALLPAPER: wallState });
const cc = await p.control("settings");
await cc.call("app.language", { lang: "zh-TW" });
const screens = await cc.eval(`call("desk.exportInfo", {}).then((r) => r.screens.map((s) => s.id))`);
fs.writeFileSync(wallState, JSON.stringify({ screens: Object.fromEntries(screens.map((s) => [s, wallPic])), fit: "fill" }));
await cc.call("ai.set", { provider: "custom" });
await cc.call("ai.set", { baseUrl: BASE, model: "fake" });
await until("the key field", () => cc.eval(`!!document.getElementById("ai-key")`));
await cc.eval(`document.getElementById("ai-key").focus()`);
await cc.insertText(KEY);
await cc.eval(`document.querySelector('[data-action="aiKeySave"]').click()`);
await until("the key saved", async () => (await cc.state()).ai.hasKey);

const call = (pg, m, params) => pg.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
const click = async (pg, sel) => {
  const a = await until("to press " + sel, () => pg.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e || e.disabled) return null; e.scrollIntoView({ block: "nearest" }); const b = e.getBoundingClientRect(); return b.width ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; })()`));
  for (const [type, buttons] of [["mouseMoved", 0], ["mousePressed", 1], ["mouseReleased", 0]])
    await pg.send("Input.dispatchMouseEvent", { type, x: a.x, y: a.y, button: type === "mouseMoved" ? "none" : "left", buttons, clickCount: type === "mouseMoved" ? 0 : 1 });
  await sleep(150);
};
/** Looks into the stage's frame. */
const stage = async (pg, expr) => {
  const tree = (await pg.send("Page.getFrameTree", {})).result.frameTree;
  const find = (n) => n.frame.url.startsWith("https://stage.fullwidget.local/themestage.html") ? n.frame : (n.childFrames || []).map(find).find(Boolean);
  const fr = find(tree);
  if (!fr) throw new Error("no stage");
  const w = await pg.send("Page.createIsolatedWorld", { frameId: fr.id, worldName: "test" });
  const d = await pg.send("Runtime.evaluate", { expression: expr, contextId: w.result.executionContextId, returnByValue: true, awaitPromise: true });
  if (!d.result || d.result.exceptionDetails) throw new Error(JSON.stringify(d.error || d.result.exceptionDetails.exception?.description));
  return d.result.result.value;
};
const STYLE = (id, sel, prop) => `(() => { const f = document.querySelector('.card[data-widget="${id}"] iframe'); const d = f && f.contentDocument, e = d && d.querySelector(${JSON.stringify(sel)}); return e ? f.contentWindow.getComputedStyle(e).getPropertyValue("${prop}").trim() : null; })()`;
const shot = async (pg, name) => {
  if (!SHOTS) return;
  await sleep(900);
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from((await pg.send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
};
const ready = "typeof call === 'function' && typeof renderStyleTab === 'function' && !!S && !!document.querySelector('.start-card')";

// ── the AI workshop ──
await click(cc, ".nav-ai");
let ws = await p.page("workshop.fullwidget.local", { ready });
await click(ws, '[data-a="mode"][data-v="api"]');
await click(ws, '[data-a="what"][data-v="theme"]');
check(await ws.eval(`document.querySelector('.start-card h1').textContent === '想要什麼樣的主題？' && document.querySelectorAll('.examples .chip').length === 5`), "AI 工坊有「設計主題」，有幾個例子可以點");
await shot(ws, "ai-start");
answers.push(FIRST, FIXED);
await ws.eval(`document.getElementById('start-text').focus()`);
await ws.eval(`document.getElementById('start-text').value = ''`);
await ws.insertText("老報紙：米色的紙、襯線字、朱紅的重點");
await click(ws, '[data-a="new"]');
let s = await until("both answers", async () => { const x = await ws.eval("S"); return x.draft && x.draft.versions.length === 3 && !x.problems.length ? x : null; }, 30000);
const aiId = s.draft.id, dir = path.join(p.dir, "workshop", aiId, "widget");
check(asked.length === 2, "AI 問了兩次：做一次、修一次", asked.length);
const sys = asked[0].messages[0].content, usr = asked[0].messages.at(-1).content;
check(sys.includes("stands alone") && sys.includes("--w-track") && !sys.includes("widget.storage") && !/widget\.json/.test(usr), "告訴 AI 的是主題的標準，不是組件的寫法");
const fix = asked[1].messages.at(-1).content;
check(fix.includes("--w-track") && fix.includes("--w-fg-muted"), "檢查抓到淺色卡片沒設線條、次要文字太淡，送回去請它修", fix.slice(0, 500));
check(fs.readdirSync(dir).sort().join() === "theme.css,theme.json", "回覆裏的程式沒有留下：主題只有 theme.json 和 theme.css", fs.readdirSync(dir));
const json = () => JSON.parse(fs.readFileSync(path.join(dir, "theme.json"), "utf8"));
check(json().id === s.draft.widgetId && s.draft.widgetId.startsWith("my.") && !("base" in json()), "主題有自己的 id，沒有 base：不基於內建主題", json());
check(s.draft.name === "舊報紙", "草稿跟著主題叫「舊報紙」", s.draft.name);
check(s.draft.versions.map((v) => v.kind).join() === "fix,ai,start", "版本：開始、AI、自動修正", s.draft.versions.map((v) => v.kind));

// the widgets in the middle wear it
const n = await until("the stage", async () => { const k = await stage(ws, `[...document.querySelectorAll('.card.in iframe')].filter((f) => f.contentDocument && f.contentDocument.body && f.contentDocument.body.childElementCount).length`); return k === s.draft.theme.widgets.length ? k : null; });
check(n >= 6, "中間是一整組真的組件", n);
await until("the theme on them", async () => (await stage(ws, STYLE("fullwidget.clock", "body", "border-top-left-radius"))) === "2px");
const worn = { base: await stage(ws, `document.querySelector('.card[data-widget="fullwidget.clock"] iframe').contentDocument.documentElement.dataset.themeBase`),
  rule: await stage(ws, STYLE("fullwidget.todo", "html", "--w-rule")), font: await stage(ws, STYLE("fullwidget.clock", "body", "font-family")),
  margin: await stage(ws, STYLE("fullwidget.clock", "html", "--w-margin")), scheme: await stage(ws, `document.querySelector('.card iframe').style.colorScheme`) };
check(worn.base === "" && worn.rule.includes("43, 36, 25") && worn.font.startsWith("Georgia") && worn.margin === "20px" && worn.scheme === "light", "它們穿的是這套主題：獨立的，有自己的線、字體和陰影", worn);
check(await stage(ws, `getComputedStyle(document.querySelector('.side')).backgroundImage.includes('workarea.png') && document.body.dataset.backdrop === 'wall'`), "後面是桌布");
check(await stage(ws, `(() => { const t = document.querySelector('.card[data-widget="fullwidget.todo"] iframe').contentDocument.body.innerText; return t.includes('買牛奶') || !!document.querySelector('.card[data-widget="fullwidget.todo"] iframe').contentDocument.querySelector('input'); })()`), "組件裏有示範的內容");
await shot(ws, "ai-theme");

// 樣式: values without code, each a version
const edit = async (key, kind, value) => {
  const before = await ws.eval("S.draft.current");
  await ws.eval(`(() => { const e = document.querySelector('[data-t="${key}"][data-k="${kind}"]'); e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  await until("a version for " + key, async () => (await ws.eval("S.draft.current")) > before);
};
check(await ws.eval(`document.querySelector('#tabs button.on').textContent === '樣式' && !document.querySelector('[data-a=pick]') && document.querySelector('[data-t="background"]').value === '#f3ead6'`), "右邊是「樣式」，顯示主題的顏色");
await edit("radius", "range", "14");
check(json().appearance.radius === 14, "拖圓角：寫進 theme.json", json().appearance);
await until("the corners on the widgets", async () => (await stage(ws, STYLE("fullwidget.clock", "body", "border-top-left-radius"))) === "14px");
check(true, "組件馬上變圓");
await edit("--w-rule", "color", "#3355aa");
check(/--w-rule: rgba\(51, 85, 170, 0\.2\)/.test(fs.readFileSync(path.join(dir, "theme.css"), "utf8")), "改分隔線的顏色：寫回 theme.css，透明度留著");
await edit("background", "color", "#15181c");
s = await until("checked", async () => { const x = await ws.eval("S"); return x.draft.theme.vars["--w-rule"] ? x : null; });
check(s.problems.some((x) => /textColor/.test(x)), "底色變深、字還是深的：馬上說看不清楚", s.problems);
await edit("textColor", "color", "#f2ede2");
await until("no problem left", async () => (await ws.eval("S.problems.length")) === 0);
s = await ws.eval("S");
check(s.draft.theme.vars["color-scheme"] === undefined && /color-scheme: dark/.test(fs.readFileSync(path.join(dir, "theme.css"), "utf8")) && /242, 237, 226/.test(s.draft.theme.vars["--w-border"]), "字也變淺：線條和次要文字跟著換成深色卡片的，沒有問題了", s.draft.theme.vars);
await shot(ws, "ai-dark");

// versions: side by side, and back
await click(ws, '[data-a="tab"][data-v="versions"]');
for (const v of [1, 3]) await click(ws, `[data-a="cmp"][data-n="${v}"]`);
await click(ws, '[data-a="compare"]');
await until("two sides", async () => (await stage(ws, `document.querySelectorAll('.half').length === 2 && document.querySelectorAll('.card.in').length === 8`)));
const two = await stage(ws, `[...document.querySelectorAll('.half')].map((h) => { const f = h.querySelector('iframe'); return [h.querySelector('.label').textContent, f.contentWindow.getComputedStyle(f.contentDocument.body).borderTopLeftRadius]; })`);
check(two[0][0] === "版本 1" && two[1][0] === "版本 3" && two[0][1] === "14px" && two[1][1] === "2px", "兩個版本並排，各穿各的", two);
await shot(ws, "ai-compare");
await click(ws, '[data-a="compareEnd"]');
await until("one side", async () => (await stage(ws, `document.querySelectorAll('.half').length === 1`)));
await click(ws, '[data-a="restore"][data-n="3"]');
await until("version 3 back", async () => json().appearance.background === "#f3ead6");
check(true, "回到版本 3");

// on the desktop, and back
const before = (await cc.state()).themeId;
await cc.call("theme.set", { key: "radius", value: 30 }).catch(() => {});
const buttons = (pg) => pg.eval(`["b-save", "b-install"].map((id) => { const b = document.getElementById(id); return b.hidden ? "" : b.textContent + (b.disabled ? "×" : ""); }).join()`);
check((await buttons(ws)) === "保存,套用主題", "「保存」和「套用主題」分開", await buttons(ws));
await shot(ws, "ai-save");
await click(ws, "#b-install");
check(await until("the sheet", () => ws.eval(`document.querySelector('#sheet.show h2')?.textContent`)) === "換上「舊報紙」？", "按「套用主題」先問");
await shot(ws, "ai-install");
await click(ws, '#sheet [data-s="use"]');
const themeId = s.draft.widgetId;
await until("in use", async () => (await p.savedConfig()).themeId === themeId, 20000);
const clock = await p.page(widgetHost("fullwidget.clock"));
check(await clock.eval(`document.documentElement.dataset.themeId === ${JSON.stringify(themeId)} && document.documentElement.dataset.themeBase === "" && getComputedStyle(document.body).borderTopLeftRadius === "2px"`), "桌面上的組件換上了它");
check(fs.existsSync(path.join(p.dir, "themes", themeId, "theme.css")), "它在自己的主題裏（控制中心的主題頁）");
check(await until("worn", async () => (await buttons(ws)) === "已保存×,使用中×"), "換上之後：已保存、使用中");
// worn and changed: 保存 updates the desktop too
await call(ws, "ws.themeEdit", { key: "radius", value: 6 });
await until("to save", async () => (await buttons(ws)) === "保存,使用中×");
check(await clock.eval(`getComputedStyle(document.body).borderTopLeftRadius === "2px"`), "改了還沒保存：桌面不變");
await click(ws, "#b-save");
check(await until("the desktop", () => clock.eval(`getComputedStyle(document.body).borderTopLeftRadius === "6px"`)) && await ws.eval(`document.getElementById('toast').textContent.includes('桌面也更新了')`), "按「保存」：桌面跟著更新");
await cc.call("theme.global", { id: before || "instrument" });
await until("not worn", async () => (await buttons(ws)) === "已保存×,套用主題");
check(true, "在控制中心換了別的主題，工坊的按鈕跟著變");
await click(ws, "#b-install");
await click(ws, '#sheet [data-s="use"]');
await until("worn again", async () => (await buttons(ws)) === "已保存×,使用中×");
await click(ws, "#toast .btn");
await until("back", async () => (await p.savedConfig()).themeId !== themeId, 20000);
check((await p.savedConfig()).themeId === (before || "instrument"), "「換回原來的」：回到之前的主題");
check(await until("saved", async () => (await buttons(ws)) === "已保存×,套用主題"), "還留在主題頁，隨時可以再套用");

// the market's check, the way the market does it
const m = await call(ws, "ws.marketCheck", { github: "Octocat" });
check(m.id === "octocat." + themeId.slice(3) && !m.refused.length, "照市場的規則檢查：可以投稿", m);

// free mode: the prompt for a theme
await click(ws, '[data-a="mode"][data-v="free"]');
check(await ws.eval(`!!document.querySelector('[data-a=copy]') && document.getElementById('ask').placeholder.includes('底色')`), "免費模式一樣可以用");

// an answer pasted back: a frosted card, with a script and a widget's manifest that have no place in a theme
await call(ws, "ws.new", { request: "深海", kind: "theme" });
await until("a new theme", () => ws.eval(`S.draft && S.draft.fresh && S.draft.kind === 'theme'`));
await call(ws, "ws.paste", { text: "深海。\n\n" + fence("theme.json", "json", JSON.stringify({ id: "my.sea", name: "深海", version: "1.0.0", appearance: { style: "frosted", background: "#0b2233", backgroundOpacity: 0.55, textColor: "#e6f2f7", accentColor: "#5cc8e6", radius: 20, padding: 18 } }, null, 2))
  + fence("theme.css", "css", ":root {\n  color-scheme: dark;\n  --w-fg-muted: #9dbccb;\n  --w-fg-faint: #4b6b7c;\n  --w-on-accent: #06202c;\n  --w-rule: rgba(160, 215, 235, 0.16);\n  --w-track: rgba(160, 215, 235, 0.18);\n  --w-font-num: Bahnschrift, sans-serif;\n}") + fence("widget.json", "json", "{}") });
s = await until("the pasted theme", async () => { const x = await ws.eval("S"); return x.draft.name === "深海" && !x.draft.fresh ? x : null; });
check(!s.problems.length && fs.readdirSync(path.join(p.dir, "workshop", s.draft.id, "widget")).sort().join() === "theme.css,theme.json", "免費模式：貼上回覆就換成那套主題，不屬於主題的檔案不要", s.problems);
await until("frosted", async () => (await stage(ws, STYLE("fullwidget.clock", "html", "--w-track"))).includes("215"));
check(!(await ws.eval(`!!document.querySelector('[data-key="shadowKind"]')`)), "毛玻璃沒有 CSS 的陰影，就不列陰影");
await shot(ws, "ai-frosted");
await call(ws, "ws.open", { id: aiId });
await until("the newspaper again", () => ws.eval(`S.draft.id === ${JSON.stringify(aiId)}`));

// ── the workshop by hand ──
await click(cc, ".nav-hand");
const hs = await p.page("workshop.fullwidget.local/index.html?hand=1", { ready: ready + " && HAND" });
await click(hs, '[data-a="what"][data-v="theme"]');
check(await hs.eval(`document.querySelector('.start-card h1').textContent === '設計一個主題' && [...document.querySelectorAll('.recent-row')].length === 2`), "手搓工坊也有「設計主題」，列著 AI 做的兩份草稿");
await shot(hs, "hand-start");
await hs.eval(`document.getElementById('hand-name').focus()`);
await hs.insertText("Moss");
await click(hs, '[data-a="h-new"]');
s = await until("the draft", async () => { const x = await hs.eval("S"); return x.draft ? x : null; });
const mdir = path.join(p.dir, "workshop", s.draft.id, "widget");
await until("the editor", () => hs.eval(`E.open === 'theme.css' && document.getElementById('code-ta').value.includes('--w-track')`));
check(s.draft.widgetId === "my.moss" && !s.problems.length && (await hs.eval(`[...document.querySelectorAll('#ftabs [data-a=h-file]')].map((x) => x.dataset.path).join()`)) === "theme.css,theme.json" && !(await hs.eval(`!!document.querySelector('#ftabs .x')`)),
  "從一套素色的底稿開始，左邊是 theme.css 和 theme.json", { id: s.draft.widgetId, problems: s.problems });
await until("the stage", async () => (await stage(hs, `document.querySelectorAll('.card.in').length`)) === s.draft.theme.widgets.length);
const type = async (from, to) => {
  await hs.eval(`(() => { const ta = document.getElementById('code-ta'), i = ta.value.indexOf(${JSON.stringify(from)}); if (i < 0) throw new Error('not there'); ta.focus(); ta.setSelectionRange(i, i + ${from.length}); })()`);
  await hs.insertText(to);
};
await type("--w-fg-muted: #a3adba", "--w-fg-muted: #9cbf8f");
await until("typed css on the widgets", async () => (await stage(hs, STYLE("fullwidget.clock", "html", "--w-fg-muted"))) === "#9cbf8f");
check(true, "左邊寫 CSS，組件馬上變");
await type("--w-fg-muted: #9cbf8f", "--w-fg-muted: #22331f");
await until("the check", () => hs.eval(`/1 個問題/.test(document.getElementById('stage-bar').textContent)`));
check(true, "寫成看不清的顏色：上面說有 1 個問題");
await type("--w-fg-muted: #22331f", "--w-fg-muted: #9cbf8f");
await until("fine again", () => hs.eval(`/沒有發現問題/.test(document.getElementById('stage-bar').textContent)`));

// theme.json half typed: the last look stays on
await click(hs, '[data-a="h-file"][data-path="theme.json"]');
await type(`"radius": 14,`, `"radius": `);
await until("the problem said", () => hs.eval(`S.draft.theme.ok === false && /theme\\.json/.test(document.getElementById('pane').textContent)`));
check((await stage(hs, STYLE("fullwidget.clock", "body", "border-top-left-radius"))) === "14px", "theme.json 打到一半：組件還穿著上一個樣子");
await type(`"radius": `, `"radius": 24,`);
await until("typed json on the widgets", async () => (await stage(hs, STYLE("fullwidget.clock", "body", "border-top-left-radius"))) === "24px");
check(fs.readFileSync(path.join(mdir, "theme.json"), "utf8").includes(`"id": "my.moss"`), "改 theme.json 也馬上看到，id 不變");

// the 樣式 tab writes into the files the editor shows; undo takes it back
await click(hs, '[data-a="themeSet"][data-key="shape.check"][data-v="0px"]');
await until("in the css", async () => /\.w-check \{ border-radius: 0px; \}/.test(fs.readFileSync(path.join(mdir, "theme.css"), "utf8")));
await click(hs, '[data-a="h-file"][data-path="theme.css"]');
await until("in the editor", () => hs.eval(`document.getElementById('code-ta').value.includes('.w-check { border-radius: 0px; }')`));
check(true, "樣式頁改的，編輯器裏跟著變");
await click(hs, "#b-undo");
await until("undone", () => hs.eval(`document.getElementById('code-ta').value.includes('.w-check { border-radius: 50%; }')`));
check(true, "可以復原");
// the switch's block slides from where it was to the new choice, though the bar is drawn anew; looked at every frame
const slideOf = (v) => hs.eval(`new Promise((done) => {
  const bar = () => document.querySelector('.seg.back'), box = (e) => { const b = e.getBoundingClientRect(), o = bar().getBoundingClientRect(); return [b.left - o.left, b.width].map((n) => Math.round(n * 10) / 10); };
  const from = box(bar().querySelector('button.on')), seen = [];
  bar().querySelector('[data-v="${v}"]').click();
  const look = () => { seen.push(box(bar().querySelector('.seg-mark'))); if (seen.length < 45) requestAnimationFrame(look); else done({ from, to: box(bar().querySelector('button.on')), seen }); };
  look();
})`);
const near = (a, b) => Math.abs(a[0] - b[0]) < 1.5 && Math.abs(a[1] - b[1]) < 1.5;
// with Windows' animation effects off (prefers-reduced-motion) it goes straight there, by design
const still = await hs.eval(`matchMedia("(prefers-reduced-motion: reduce)").matches`);
if (still) console.log("     (Windows' animation effects are off: the block doesn't slide)");
for (const v of ["light", "dark", "wall"]) {
  const m = await slideOf(v), dir = Math.sign(m.to[0] - m.from[0]);
  if (still) { check(m.seen.every((x) => near(x, m.to)), "背景切到「" + v + "」：動畫效果關著，色塊直接到新的位置", m.seen.slice(0, 4)); continue; }
  check(near(m.seen[0], m.from) && near(m.seen.at(-1), m.to) && m.seen.some((x) => !near(x, m.from) && !near(x, m.to)) && m.seen.every((x, i) => !i || (x[0] - m.seen[i - 1][0]) * dir >= -0.2),
    "背景切到「" + v + "」：色塊從原來的位置滑到新的，停在正中間", { from: m.from, to: m.to, seen: m.seen.slice(0, 12) });
}
await click(hs, '[data-a="backdrop"][data-v="light"]');
await until("the light backdrop", async () => (await stage(hs, `document.body.dataset.backdrop`)) === "light");
await shot(hs, "hand-theme");

// saved: among the themes, the desktop as it was, nothing asked
await click(hs, "#b-save");
await until("among the themes", async () => (await cc.state()).themes.some((x) => x.id === "my.moss" && x.name === "Moss"));
check((await p.savedConfig()).themeId !== "my.moss" && !(await hs.eval(`document.getElementById('sheet').classList.contains('show')`)) && await until("saved", async () => (await buttons(hs)) === "已保存×,套用主題"), "「保存」：在主題頁裏，桌面不變，不用再問");
await hs.eval(`(() => { const ta = document.getElementById('code-ta'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); })()`);
await hs.insertText("\n/* more */");
check(await until("typed", async () => (await buttons(hs)) === "保存,套用主題"), "再寫一點，又可以保存");
await click(hs, "#b-save");
check(await until("saved again", async () => (await buttons(hs)) === "已保存×,套用主題") && fs.readdirSync(path.join(p.dir, "themes", "my.moss")).some((f) => fs.readFileSync(path.join(p.dir, "themes", "my.moss", f), "utf8").includes("/* more */")), "存的是剛寫的");
check((await hs.eval(`call("ws.addFile", { path: "main.js" }).then(() => "added", (e) => e.message)`)).includes(".css"), "主題裏不能加程式檔");

// the AI's draft opens here too, and leaves the other workshop; a widget's draft is still a widget's
await click(hs, "#drafts-btn");
await click(hs, `#menu [data-a="open"][data-id="${aiId}"]`);
await until("the AI's theme by hand", () => hs.eval(`S.draft && S.draft.id === ${JSON.stringify(aiId)} && document.getElementById('code-ta').value.includes('repeating-linear-gradient')`));
check(await until("the other let it go", () => ws.eval(`!S.draft`)), "AI 做的主題可以在手搓工坊接著改");
await call(hs, "ws.newHand", { name: "Plain" });
await until("a widget", () => hs.eval(`S.draft && !S.draft.kind && !!document.querySelector('[data-a=pick]') && !document.getElementById('theme-frame') && document.querySelector('#tabs button.on').textContent === '屬性'`));
check(true, "之後寫組件，還是原來的樣子");

// the same in English: nothing left in Chinese
await cc.call("app.language", { lang: "en" });
await call(hs, "ws.open", { id: aiId });
await until("in English", () => hs.eval(`LANG === 'en' && S.draft.kind === 'theme' && document.querySelector('#tabs button.on').textContent === 'Style'`));
const han = await hs.eval(`[...document.querySelectorAll('header, #tabs, #pane, #stage-bar, #ed-status')].map((e) => e.innerText).join('\\n').split('\\n').filter((x) => /[\\u4e00-\\u9fff]/.test(x) && !x.includes('舊報紙') && !x.includes('米色'))`);
check(!han.length, "英文介面裏沒有漏翻的字", han);
await shot(hs, "hand-en");

// the smallest window, in English: the top bar holds them all, in the AI workshop too (it has its mode switch)
await call(ws, "ws.open", { id: aiId });
await until("the AI workshop in English", () => ws.eval(`LANG === 'en' && S.draft && S.draft.kind === 'theme' && document.getElementById('b-save').textContent.startsWith('Save')`));
await ws.send("Emulation.setDeviceMetricsOverride", { width: 964, height: 600, deviceScaleFactor: 1, mobile: false });
await sleep(400);
const bar = await ws.eval(`(() => { const bar = document.querySelector('header.bar'), r = [...bar.children].filter((e) => !e.hidden && !e.classList.contains('grow')).map((e) => { const b = e.getBoundingClientRect(); return { id: e.id, l: Math.round(b.left), r: Math.round(b.right), h: Math.round(b.height), cut: e.scrollWidth > e.clientWidth + 1 }; }); return { r, width: innerWidth, over: bar.scrollWidth > bar.clientWidth }; })()`);
check(!bar.over && bar.r.every((b, i) => b.r <= bar.width && !b.cut && b.h < 44 && (!i || bar.r[i - 1].r <= b.l)), "最小的視窗，英文：頂欄放得下", bar);
await ws.send("Emulation.clearDeviceMetricsOverride", {});

const bad = p.log().split("\n").filter((l) => /\b(ERROR|Error)\b/.test(l));
check(!bad.length, "記錄裏沒有錯誤", bad.slice(0, 5));
await p.stop();
server.close();
finish();
