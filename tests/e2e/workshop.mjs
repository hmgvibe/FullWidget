// The AI workshop (2.0 stage 4), against a fake AI service on this PC that speaks OpenAI's chat
// completions API (streamed): set the service up in the control center, make a widget in API
// mode (its first answer is broken on purpose, so the workshop fixes it itself), change it in
// free mode (copy the prompt, paste an answer back), change it in the property panel (it follows
// the theme and stays after reopening), undo and redo, stop an answer, a bad key, "用 AI 改" a
// built-in widget, the market check, put it on the desktop and update it there; and the key is
// never in plain text anywhere: settings, drafts, logs, a backup.
//
//   node tests/e2e/workshop.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, check, finish, saveClipboard, sleep, widgetHost } from "./lib.mjs";

const KEY = "sk-fake-workshop-test-7c1d9e"; // a made-up key for the fake service below
const MODEL = "fake-coder-1";

// ── the fake service: answers in order, records what it was asked ──
const asked = [];
const answers = [];
const listAsked = []; // its list of models (GET /models), asked with the key
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    if (req.method === "GET" && req.url === "/v1/models") {
      listAsked.push(req.headers.authorization);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: MODEL }, { id: "fake-pro" }, { id: "text-embedding-1" }] }));
      return;
    }
    let j = {};
    try { j = JSON.parse(body); } catch { }
    asked.push({ path: req.url, auth: req.headers.authorization, body: j });
    const a = answers.shift() || { text: "（沒有準備回答）" };
    if (a.status) {
      res.writeHead(a.status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: a.message || "nope" } }));
      return;
    }
    if (!j.stream) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: a.text } }], usage: { total_tokens: a.tokens || 50 } }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const chunks = a.text.match(/[\s\S]{1,48}/g) || [];
    for (const c of chunks) {
      if (res.destroyed) return;
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: c } }] })}\n\n`);
      await sleep(a.slow || 5);
    }
    if (j.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 900, completion_tokens: 300, total_tokens: a.tokens || 1200 } })}\n\n`);
    res.write("data: [DONE]\n\n");
    res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/v1`;
const fence = (name, lang, body) => "```" + lang + " " + name + "\n" + body + "\n```\n";

// the widget the "AI" writes: a drink-water counter; its first main.js calls a function it never wrote
const WATER = {
  "widget.json": `{
  "id": "my.whatever",
  "name": "喝水提醒",
  "version": "1.0.0",
  "entry": "index.html",
  "size": { "width": 220, "height": 160 },
  "permissions": ["notify"]
}`,
  "index.html": `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div class="w-label">今天喝了</div>
  <div class="count w-display" id="count">0 杯</div>
  <button class="w-btn" id="add">喝一杯</button>
  <script src="main.js"></script>
</body>
</html>`,
  "style.css": `body {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}

.count {
  font-size: 2.4rem;
}`,
  "main.js": `let cups = 0;
widget.storage.get("cups").then((n) => { cups = n || 0; show(); });
document.getElementById("add").addEventListener("click", () => { cups++; show(); widget.storage.set("cups", cups); });
function show() { document.getElementById("count").textContent = cups + " 杯"; }
remindEveryHour();`,
};
const FIRST = "好的，這是一個喝水提醒：\n\n" + Object.entries(WATER).map(([f, b]) => fence(f, f.split(".").pop(), b)).join("\n");
const FIX = `remindEveryHour 沒有定義，補上它：

main.js
<<<<<<< SEARCH
remindEveryHour();
=======
function remindEveryHour() { setInterval(() => widget.notify({ title: "喝水", body: "該喝水了" }).catch(() => {}), 3600000); }
remindEveryHour();
>>>>>>> REPLACE
`;

// ── a test profile ──
const p = new Profile("workshop").reset();
// OpenRouter's list of models: a file stands in for openrouter.ai
const MODELS = path.join(p.dir, "openrouter-models.json");
fs.mkdirSync(p.dir, { recursive: true });
fs.writeFileSync(MODELS, JSON.stringify({ data: [
  { id: "anthropic/claude-sonnet-5.5", name: "Anthropic: Claude Sonnet 5.5", architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, pricing: { prompt: "0.000002", completion: "0.00001" } },
  { id: "deepseek/deepseek-v4-flash", name: "DeepSeek: V4 Flash", architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: "0.00000009", completion: "0.00000018" } },
  { id: "google/gemma-4-31b-it:free", name: "Google: Gemma 4 31B (free)", architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] }, pricing: { prompt: "0", completion: "0" } },
] }));
await p.start({ FULLWIDGET_TEST_AI_MODELS: MODELS });
const files = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()) : [];
const hasKeyIn = (f) => { const b = fs.readFileSync(f); return b.includes(Buffer.from(KEY, "utf8")) || b.includes(Buffer.from(KEY, "utf16le")); };

// ── the service, in the control center ──
const cc = await p.control("settings");
let s = await cc.state();
check(s.ai && s.ai.providers.some((x) => x.id === "deepseek") && s.ai.providers.at(-1).id === "custom", "設定裏有 AI 服務的清單，「其他」在最後", s.ai?.providers?.map((x) => x.id));
check(await cc.eval(`!!document.querySelector('[data-key="row-ai-provider"] select')`), "設定頁有選 AI 服務的地方");

// a mouse in the page (DevTools input events, the same path as a real one): a click on what sel
// finds, or a drag from it to what dragTo finds
const mouse = async (page, sel, dragTo) => {
  const at = (q, end) => page.eval(`(() => { const e = document.querySelector(${JSON.stringify(q)}); e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return ${end ? "{ x: b.right - 2, y: b.bottom - 2 }" : dragTo ? "{ x: b.left + 2, y: b.top + 2 }" : "{ x: b.x + b.width / 2, y: b.y + b.height / 2 }"}; })()`);
  const a = await at(sel), b = dragTo ? await at(dragTo, true) : a;
  await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: a.x, y: a.y });
  await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: a.x, y: a.y, button: "left", clickCount: 1 });
  for (let i = 1; i <= 4 && dragTo; i++) { await sleep(30); await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: a.x + (b.x - a.x) * i / 4, y: a.y + (b.y - a.y) * i / 4, button: "left", buttons: 1 }); }
  await sleep(120);
  await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: b.x, y: b.y, button: "left", clickCount: 1 });
};

// OpenRouter: its models to pick from, which see pictures and which are free, model by model
const sh = (key) => cc.eval(`(() => { const r = document.querySelector('[data-key="row-${key}"]'); return r && { cls: r.className, text: r.querySelector('.lab small')?.textContent || "" }; })()`);
await cc.call("ai.set", { provider: "openrouter" });
for (let i = 0; i < 40 && !(s = await cc.state()).ai.models; i++) await sleep(150);
check(s.ai.provider === "openrouter" && s.ai.models?.length === 3 && s.ai.canSee === true && s.ai.modelFound === true, "選了 OpenRouter：讀到它的模型清單，預設的模型看得了圖", s.ai && { models: s.ai.models?.length, canSee: s.ai.canSee, found: s.ai.modelFound });
await sleep(300);
// a click on 選擇: a drawn list under the box (not the browser's own), each model saying what it can do
await mouse(cc, '[data-action="aiModelPick"]');
await sleep(400);
const pickRows = () => cc.eval(`[...document.querySelectorAll('.model-pick.on .pick-row')].map((r) => ({ id: r.dataset.model, text: r.textContent.replace(/\s+/g, " ").trim(), cur: r.classList.contains("cur") }))`);
let rows = await pickRows();
check(rows.length === 3 && /看得了[圖图]/.test(rows[0].text) && !/看得了[圖图]/.test(rows[1].text) && /免[費费]/.test(rows[2].text) && rows[0].cur, "點「選擇」列出它所有的模型，標著看不看得了圖、免不免費，現在用的那個標出來", rows);
check(await cc.eval(`document.activeElement === document.querySelector('.model-pick input')`), "列表打開時，搜尋框就能打字");
await cc.insertText("gemma");
await sleep(200);
rows = await pickRows();
check(rows.length === 1 && rows[0].id === "google/gemma-4-31b-it:free", "打幾個字就篩出來", rows);
await mouse(cc, '.model-pick .pick-row[data-model="google/gemma-4-31b-it:free"]');
await sleep(600);
s = await cc.state();
check(s.ai.model === "google/gemma-4-31b-it:free" && !(await cc.eval(`!!document.querySelector('.model-pick.on')`)) && (await cc.eval(`document.querySelector('[data-key="row-ai-model"] input').value`)) === "google/gemma-4-31b-it:free", "點一下就換成那個模型，列表收起來", s.ai.model);
await mouse(cc, '[data-action="aiModelPick"]');
await sleep(300);
await cc.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await cc.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
await sleep(300);
check(!(await cc.eval(`!!document.querySelector('.model-pick.on')`)) && (await cc.state()).ai.model === "google/gemma-4-31b-it:free", "按 Esc 收起列表，模型不變");
check(/OpenRouter 有 3 [個个]模型/.test((await sh("ai-model")).text) && !(await sh("ai-shots")).cls.includes("off"), "說了有幾個模型，截圖可以打開");
await sleep(1200); // the settings are saved a moment after a change
check(fs.existsSync(path.join(p.dir, "local", "ai-model-lists.json")) && !fs.readFileSync(path.join(p.dir, "config.json"), "utf8").includes("deepseek-v4-flash"), "模型清單存在本機的暫存裏，不寫進設定檔（也就不進備份）");
await cc.call("ai.set", { model: "deepseek/deepseek-v4-flash" });
await sleep(400);
s = await cc.state();
let shots = await sh("ai-shots");
check(s.ai.canSee === false && shots.cls.includes("off") && /[這这][個个]模型看不了[圖图]/.test(shots.text), "換成看不了圖的模型：截圖關掉，說明要換哪種模型", { canSee: s.ai.canSee, shots });
await cc.call("ai.set", { model: "anthropic/claude-sonnet-5.5:nitro" });
await sleep(400);
check((await cc.state()).ai.canSee === true, "模型名稱後面帶「:nitro」這類寫法，也認得出是哪個模型");
await cc.call("ai.set", { model: "anthropic/claude-sonet-5.5" });
await sleep(400);
s = await cc.state();
const m = await sh("ai-model");
check(s.ai.modelFound === false && m.cls.includes("warn") && /[沒没]有[這这][個个]模型/.test(m.text), "打錯的模型名稱：提醒看看有沒有打錯", m);
check(p.log().includes("OpenRouter has 3 models"), "記錄裏寫了讀到幾個模型");

await cc.call("ai.set", { provider: "custom" });
await cc.call("ai.set", { baseUrl: BASE, model: MODEL });
await sleep(400);
// the key the way a person gives it: pasted into the field, then a mouse click on 保存 (the press
// takes the focus away from the field first, and the page draws itself again then)
await cc.eval(`document.getElementById("ai-key").focus()`);
await cc.insertText(KEY);
await mouse(cc, '[data-action="aiKeySave"]');
await sleep(600);
s = await cc.state();
check(s.ai.provider === "custom" && s.ai.baseUrl === BASE && s.ai.model === MODEL && s.ai.hasKey, "選了自己填地址的服務、模型，貼上 key 按「保存」存好了", s.ai);
check(!JSON.stringify(s).includes(KEY), "控制中心的狀態裏沒有 key");
check(await cc.eval(`!document.getElementById('ai-key') && !!document.querySelector('.have-key')`), "保存後只顯示「已保存」，不再顯示 key");
// with the key, the service's own list of its models (the other services want the key for it)
for (let i = 0; i < 40 && !(s = await cc.state()).ai.models; i++) await sleep(150);
check(listAsked[0] === "Bearer " + KEY && s.ai.models?.map((x) => x.id).join() === `${MODEL},fake-pro` && s.ai.modelFound === true, "存好 key 就向服務讀它的模型清單（帶著 key），不是寫字的模型不列", { asked: listAsked.length, models: s.ai.models?.map((x) => x.id) });
await sleep(300);
check(await cc.eval(`!!document.querySelector('[data-key="row-ai-model"] [data-action="aiModelPick"]')`) && /2 [個个]模型/.test((await sh("ai-model")).text), "自己填地址的服務也能點「選擇」挑模型");
check(!hasKeyIn(path.join(p.dir, "local", "ai-model-lists.json")), "模型清單的暫存裏沒有 key");
answers.push({ text: "OK", tokens: 7 });
const test = await cc.call("ai.test");
check(test.ok && test.model === MODEL, "測試連線成功", test);
check(asked[0]?.path === "/v1/chat/completions" && asked[0]?.auth === "Bearer " + KEY && asked[0]?.body.model === MODEL, "請求送到服務的 chat/completions，帶著 key 和模型", asked[0] && { path: asked[0].path, model: asked[0].body.model });

// ── the workshop ──
p.cmd("workshop 喝水提醒，每小時提醒一次，點一下記一杯，顯示今天喝了幾杯");
const ws = await p.page("workshop.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
ws.call = (m, params) => ws.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
await sleep(500);
check(await ws.eval(`document.querySelector('.start-card textarea')?.value.startsWith('喝水提醒')`), "從控制中心帶來的需求已經填在框裏");
check(await ws.eval("S.ai.ready && S.ai.provider === 'custom'"), "工坊知道 API 模式可以用");

const { id } = await ws.call("ws.new", { request: "喝水提醒，每小時提醒一次，點一下記一杯，顯示今天喝了幾杯" });
await sleep(800);
s = await ws.eval("S");
check(s.draft && s.draft.id === id && s.draft.name === "喝水提醒" && s.draft.widgetId.startsWith("my.") && s.draft.fresh, "新草稿從範本開始", s.draft && { name: s.draft.name, widgetId: s.draft.widgetId });
const widgetId = s.draft.widgetId;
const draftDir = path.join(p.dir, "workshop", id);
check(fs.existsSync(path.join(draftDir, "widget", "widget.json")) && fs.existsSync(path.join(draftDir, "history", "1.zip")), "草稿和第一個版本在資料夾裏");
const draftHost = `draft-${id}.widgets.local`;
let preview = await p.page(draftHost);
check(await preview.eval("!!document.getElementById('greeting')"), "預覽裏跑著範本");

// API mode: a broken first answer, fixed by the workshop itself
answers.push({ text: FIRST, tokens: 1500 }, { text: FIX, tokens: 600 });
await ws.eval("ui.mode = 'api'; render()");
const before = asked.length;
const r1 = await ws.call("ws.ask", { request: "喝水提醒，每小時提醒一次，點一下記一杯，顯示今天喝了幾杯" });
check(asked.length - before === 2, "第一個回答有錯，自動修正問了第二次", asked.length - before);
const sys = asked[before]?.body.messages?.[0];
check(sys?.role === "system" && /widget\.d\.ts|FullWidget/.test(sys.content), "系統提示裏有組件的寫法");
check(asked[before]?.body.stream === true && asked[before]?.body.stream_options?.include_usage === true, "用串流，要用量");
check(asked[before + 1]?.body.messages?.[1]?.content.includes("remindEveryHour"), "修正的請求帶著預覽裏的錯誤");
check(r1.problems.length === 0 && r1.tokens === 2100, "修正後沒有問題，token 算了兩次的總和", r1);
s = await ws.eval("S");
check(s.draft.versions.map((v) => v.kind).reverse().join() === "start,ai,fix", "版本：開始、AI、自動修正", s.draft.versions.map((v) => v.kind));
check(s.draft.chat.some((c) => c.role === "note" && c.text.includes("remindEveryHour")), "對話裏看得到自動修正和原因");
check(s.pending.includes("notify"), "組件要的通知權限等著用戶允許", s.pending);
preview = await p.page(draftHost, { ready: "!!document.getElementById('add')" });
check((await preview.eval("document.getElementById('count').textContent")) === "0 杯", "預覽裏是 AI 寫的組件");
check(fs.readFileSync(path.join(draftDir, "widget", "widget.json"), "utf8").includes(`"id": "${widgetId}"`), "AI 改了 id 也會換回草稿的 id");
await ws.call("ws.grant");
await sleep(600);
check((await ws.eval("S.draft.grants")).includes("notify"), "在預覽裏允許了通知");

// stopping an answer
answers.push({ text: "x".repeat(4000), slow: 40 });
await ws.eval(`window.__asking = call("ws.ask", { request: "加一個設定，可以改每天要喝幾杯" }), true`);
for (let i = 0; i < 40 && !(await ws.eval("!!writing && writing.text.length > 0")); i++) await sleep(100);
check(await ws.eval("!!writing && writing.text.length > 0"), "回答一邊寫一邊顯示");
await ws.call("ws.stop");
check((await ws.eval("window.__asking"))?.stopped === true, "停止了回答");
check((await ws.eval("S.draft.versions.length")) === 3, "停下來的回答不算版本");

// a bad key
answers.push({ status: 401, message: "Incorrect API key provided" });
const bad = await ws.eval(`call("ws.ask", { request: "字大一點" }).then(() => "", (e) => e.message)`);
check(bad.includes("key") && bad.includes("401"), "key 不對時說清楚", bad);
check(!bad.includes(KEY), "錯誤訊息裏沒有 key");

// free mode: the prompt to copy (only when the clipboard may be used: FULLWIDGET_TEST_CLIPBOARD=0
// leaves it out), an answer pasted back
await ws.eval("ui.mode = 'free'; render()");
if (process.env.FULLWIDGET_TEST_CLIPBOARD !== "0") {
  const restoreClip = saveClipboard();
  const pr = await ws.call("ws.prompt", { request: "按鈕的字改成再喝一杯" });
  const copied = execFileSync("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Clipboard -Raw"]).toString();
  restoreClip();
  check(pr.chars > 2000 && copied.includes("按鈕的字改成再喝一杯") && copied.includes("main.js") && copied.includes("widget.d.ts"), "提示詞複製好了：需求、組件的檔案和寫法", { chars: pr.chars, has: copied.slice(0, 80) });
} else console.log("(skipped: copying the prompt, FULLWIDGET_TEST_CLIPBOARD=0)");
const pasted = await ws.call("ws.paste", { text: `好的：

index.html
<<<<<<< SEARCH
  <button class="w-btn" id="add">喝一杯</button>
=======
  <button class="w-btn" id="add">再喝一杯</button>
>>>>>>> REPLACE
` });
check(pasted.written.join() === "index.html" && pasted.problems.length === 0, "貼回來的修改套用了", pasted);
preview = await p.page(draftHost, { ready: "document.getElementById('add')?.textContent === '再喝一杯'" });
check(true, "預覽換成了貼上的版本");
const nothing = await ws.eval(`call("ws.paste", { text: "我不太懂你的意思" }).then(() => "", (e) => e.message)`);
check(nothing.length > 0, "沒有檔案的回覆說明怎麼貼", nothing);

// picking with the mouse, as a person does: a click picks what's under it (the widget's own
// button isn't pressed), a drag picks what holds the whole box
await ws.call("ws.pick", { on: true });
await sleep(400);
const cups = await preview.eval("document.getElementById('count').textContent");
const pickedNow = async (test) => { for (let i = 0; i < 30; i++) { const x = await ws.eval("picked"); if (x && test(x)) return x; await sleep(100); } return await ws.eval("picked"); };
await ws.eval("picked = null");
await mouse(preview, "#add");
const pb = await pickedNow((x) => /add/.test(x.selector));
check(pb && /add/.test(pb.selector) && (await preview.eval("document.getElementById('count').textContent")) === cups, "選取時用滑鼠點組件的按鈕：選中它，不會按下去", { picked: pb?.selector, cups });
await ws.eval("picked = null");
await mouse(preview, "#count", "#add");
const holdsBoth = (sel) => preview.eval(`(() => { try { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.contains(document.getElementById("count")) && e.contains(document.getElementById("add")); } catch { return false; } })()`);
const pd = await pickedNow((x) => x.selector && !/count|add/.test(x.selector));
check(pd && await holdsBoth(pd.selector), "用滑鼠拉一個框：選中包住整個框的那一塊", pd?.selector);
await ws.eval("picked = null");
// the property panel: a colour that follows the theme, kept after reopening
await mouse(preview, "#count");
const pk = await pickedNow((x) => x.selector === ".count");
check(pk && pk.selector === ".count" && pk.rules.some((r) => r.file === "style.css" && r.line === 9), "點了數字：用組件自己的 .count，知道它在 style.css 第 9 行", pk && { selector: pk.selector, rules: pk.rules.map((r) => r.file + ":" + r.line) });
check(await ws.eval(`!!document.querySelector('#pane [data-prop="color"]')`), "右邊出現它的屬性");
await ws.call("ws.style", { selector: pk.selector, prop: "color", value: "var(--w-accent)" });
await sleep(2000); // the preview reloads after the call returns
const css = fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8");
check(/\.count \{\s*font-size: 2\.4rem;\s*color: var\(--w-accent\);\s*\}/.test(css) && !css.includes("工坊的調整"), "顏色寫進了組件自己的 .count 規則", css.slice(-120));
await ws.call("ws.style", { selector: "body", prop: "padding", value: "18px" });
await ws.call("ws.undo");
await ws.call("ws.style", { selector: ".w-label", prop: "letter-spacing", value: "0.1em" });
const css2 = fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8");
check(css2.includes("工坊的調整") && /\.w-label \{\s*letter-spacing: 0\.1em;\s*\}/.test(css2) && !css2.includes("padding: 18px"), "沒有自己規則的寫到檔尾的「工坊的調整」裏；復原後再改，那一版就不要了", css2.slice(-160));
await ws.call("ws.undo");
const sameColour = `(() => { const c = document.getElementById('count'); const probe = document.createElement('i'); probe.style.color = 'var(--w-accent)'; document.body.append(probe); const want = getComputedStyle(probe).color; probe.remove(); return getComputedStyle(c).color === want ? want : getComputedStyle(c).color + ' ≠ ' + want; })()`;
preview = await p.page(draftHost, { ready: "!!document.getElementById('count')" });
const c1 = await preview.eval(sameColour);
check(!c1.includes("≠"), "數字是主題的強調色", c1);
const themes = await ws.eval("S.themes.map((x) => x.id)");
const other = themes.find((x) => x !== (s.theme || "instrument")) || "paper";
await ws.call("ws.theme", { id: other });
await sleep(1200);
const c2 = await preview.eval(sameColour);
check(!c2.includes("≠") && c2 !== c1, `換成主題 ${other}，數字跟著換色`, { c1, c2 });
await ws.call("ws.closeDraft");
await ws.call("ws.open", { id });
preview = await p.page(draftHost, { ready: "!!document.getElementById('count')" });
check(!(await preview.eval(sameColour)).includes("≠"), "關掉草稿再打開，改的顏色還在");

// versions: undo and redo
s = await ws.eval("S");
const n = s.draft.current;
check(s.draft.versions.map((v) => v.kind).reverse().join() === "start,ai,fix,paste,edit,edit" && s.draft.canRedo, "版本：開始、AI、修正、貼上、屬性面板兩次（最後一次復原了）", s.draft.versions.map((v) => v.kind));
await ws.call("ws.undo");
await sleep(500);
check((await ws.eval("S.draft.current")) === n - 1 && !fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8").includes("var(--w-accent)"), "復原：顏色沒了");
await ws.call("ws.redo");
await sleep(500);
check((await ws.eval("S.draft.current")) === n && fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8").includes("var(--w-accent)"), "重做：顏色回來了");

// two versions side by side
await ws.call("ws.compare", { a: 2, b: n });
const left = await p.page(`draft-${id}-a.widgets.local`, { ready: "!!document.getElementById('add')" });
const right = await p.page(`draft-${id}-b.widgets.local`, { ready: "!!document.getElementById('add')" });
check((await left.eval("document.getElementById('add').textContent")) === "喝一杯" && (await right.eval("document.getElementById('add').textContent")) === "再喝一杯", "並排比較：左邊是 AI 寫的第 2 版，右邊是現在的");
check(await ws.eval("!!comparing && document.querySelectorAll('#stage .half').length === 2"), "預覽分成兩半");
await ws.call("ws.compareEnd");
await sleep(800);
check(await ws.eval("!comparing && !document.querySelector('#stage .half')"), "結束比較，回到一個預覽");
preview = await p.page(draftHost, { ready: "!!document.getElementById('count')" });

// the market's rules
const mc = await ws.call("ws.marketCheck", { github: "Tester" });
check(mc.id === "tester." + widgetId.slice(3) && mc.refused.length === 0, "照市場的規則檢查：沒有會被退的地方", mc);

// on the desktop
const ask = await ws.call("ws.install", {});
check(ask.ask && ask.permissions.join() === "notify" && !ask.update, "放上桌面前先看它要的權限", ask);
const inst = await ws.call("ws.install", { confirmed: true });
check(inst.id === widgetId && inst.instanceId && !inst.update, "放上桌面了", inst);
const onDesk = await p.page(widgetHost(widgetId), { ready: "document.getElementById('add')?.textContent === '再喝一杯'" });
check(!!onDesk, "桌面上跑著它");
let cfg = await p.savedConfig();
check(cfg.ownWidgets?.includes(widgetId) && cfg.instances.some((x) => x.widget === widgetId), "它算用戶自己的組件", cfg.ownWidgets);
check(cfg.grants?.[widgetId]?.includes("notify"), "放上桌面時允許了剛看過的權限", cfg.grants);
await ws.call("ws.style", { selector: pk.selector, prop: "font-size", value: "3rem" });
const up = await ws.call("ws.install", {});
check(up.update === true && !up.ask, "權限沒變：直接更新桌面上的", up);
const onDesk2 = await p.page(widgetHost(widgetId), { ready: "getComputedStyle(document.getElementById('count')).fontSize !== '' && document.styleSheets.length > 0" });
await sleep(800);
check((await onDesk2.eval("document.querySelector('link[href=\"style.css\"]') ? fetch('style.css').then((r) => r.text()) : ''")).includes("3rem"), "桌面上的換成了新的");
check((await ws.eval("S.draft.installed")), "草稿知道自己在桌面上");

// "用 AI 改" a built-in widget: a copy
await cc.call("workshop.edit", { widget: "fullwidget.clock" });
for (let i = 0; i < 30 && (await ws.eval("S.draft?.from")) !== "fullwidget.clock"; i++) await sleep(200);
s = await ws.eval("S");
check(s.draft?.from === "fullwidget.clock" && s.draft.widgetId === "my.clock" && !s.draft.fresh, "「用 AI 改」內建的時鐘：在工坊裏改它的副本", s.draft && { from: s.draft.from, widgetId: s.draft.widgetId });
check(await ws.eval(`document.querySelector('#msgs .hello')?.textContent.includes('副本') ?? false`), "說清楚這是副本");
await ws.call("ws.delete", { id: s.draft.id });
check(!fs.existsSync(path.join(p.dir, "workshop", s.draft.id)), "刪掉了副本的草稿");

// the key: never in plain text, never in a backup
const backup = path.join(p.dir, "backup-test.zip");
p.cmd(`backup "${backup}"`);
for (let i = 0; i < 30 && !fs.existsSync(backup); i++) await sleep(300);
await sleep(600);
const out = path.join(p.dir, "backup-open");
fs.mkdirSync(out, { recursive: true });
execFileSync("C:\\Windows\\System32\\tar.exe", ["-xf", backup, "-C", out]);
check(fs.existsSync(path.join(out, "workshop", id, "widget", "main.js")), "備份裏有工坊的草稿");
check(!files(out).some((f) => path.basename(f) === "ai-keys.json"), "備份裏沒有 key 的檔案");

// deleting the key by its button: the first click asks, the second deletes, a redraw in between changes nothing
await cc.eval(`go("settings"), 0`).catch(() => 0);
await sleep(500);
await mouse(cc, '[data-action="aiKeyDelete"]');
await sleep(300);
const asks = await cc.eval(`document.querySelector('[data-action="aiKeyDelete"]').classList.contains("confirm")`);
await cc.eval("render(), 0");
await mouse(cc, '[data-action="aiKeyDelete"]');
await sleep(800);
check(asks && (await cc.state()).ai.hasKey === false, "按「刪除」問一次，再按一次就刪掉 key（中間重畫也一樣）");
await cc.call("ai.key", { key: KEY }); // back, for the checks of the key's file below
await p.stop();
const leaks = files(p.dir).filter(hasKeyIn).map((f) => path.relative(p.dir, f));
check(leaks.length === 0, "設定、草稿、記錄和備份裏都找不到明文的 key", leaks);
const keyFile = path.join(p.dir, "local", "ai-keys.json");
check(fs.existsSync(keyFile) && JSON.parse(fs.readFileSync(keyFile, "utf8")).custom?.length > 40, "key 加密存在 local/ai-keys.json");
check(!p.log().includes(KEY), "記錄裏沒有 key");

server.close();
finish();
