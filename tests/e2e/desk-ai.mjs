// One sentence, a whole desk (2.0 stage 5), against a fake AI service on this PC (OpenAI's chat
// completions API, streamed) and a stand-in wallpaper with a face on it: open it from 桌面方案…,
// see what FullWidget found in the wallpaper, say a sentence (the first answer has no plan in it,
// so it asks again), look at the desk over the screen and change it from there with another
// sentence, change it once more in free mode (copy the prompt, paste the answer), make a widget
// the AI wanted in the AI workshop (it goes into the plan, not onto the desktop), and apply it:
// a new layout with the theme and its accent, every widget inside the screen, none on another or
// on the face. Then what goes wrong: answers with nothing usable, a stopped answer, a bad key,
// the English page, and closing the sheet. The key is never in plain text anywhere.
//
//   node tests/e2e/desk-ai.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, ROOT, check, finish, sleep } from "./lib.mjs";

const KEY = "sk-fake-desk-ai-test-3b8e51"; // a made-up key for the fake service below
const MODEL = "fake-planner-1";
const until = async (what, fn, timeout = 15000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(200); }
  throw new Error("timed out: " + what);
};

// ── the fake service: answers in order, records what it was asked ──
const asked = [];
const answers = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    let j = {};
    try { j = JSON.parse(body); } catch { }
    asked.push({ path: req.url, auth: req.headers.authorization, body: j });
    const a = answers.shift() || { text: "（沒有準備回答）" };
    if (a.status) {
      res.writeHead(a.status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: { message: a.message || "nope" } }));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
    const chunks = a.text.match(/[\s\S]{1,40}/g) || [];
    for (const c of chunks) {
      if (res.destroyed) return;
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: c } }] })}\n\n`);
      await sleep(a.slow || 4);
    }
    if (j.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ choices: [], usage: { total_tokens: a.tokens || 800 } })}\n\n`);
    res.write("data: [DONE]\n\n");
    res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/v1`;
const json = (o) => "好的，這樣排：\n```json\n" + JSON.stringify(o, null, 2) + "\n```\n";

// what the "AI" plans: a thesis desk; the clock and the pomodoro in the top-right, where the face is
const PLAN = {
  name: "論文模式",
  theme: "instrument",
  look: { accentColor: "#7aa2f7" },
  widgets: [
    { id: "fullwidget.flipclock", region: "top-right", settings: { use24h: true } },
    { id: "fullwidget.pomodoro", region: "top-right", settings: { focus: 50 } },
    { id: "fullwidget.todo", region: "left", settings: { title: "論文進度" } },
    { id: "fullwidget.notes", region: "bottom-left" },
    { id: "fullwidget.calendar", region: "right", size: "s" },
    { id: "someone.bilibili", region: "bottom-right" },
  ],
  missing: [{ what: "B 站粉絲數：顯示我的 B 站粉絲有多少", region: "bottom-right", size: "s" }],
  note: "暗色的儀表主題：右上是時鐘和番茄鐘，左邊放待辦。",
};

// ── the stand-in wallpaper: a landscape with a portrait Windows ships with (Settings' account page) ──
const PORTRAIT = "C:\\Windows\\SystemApps\\MicrosoftWindows.Client.Photon_cw5n1h2txyewy\\Public\\wsxpacks\\Account\\assets\\assets\\images\\portrait-lighting.png";
const p = new Profile("desk-ai").reset();
const wallPic = path.join(p.dir, "face-wall.jpg");
const withFace = fs.existsSync(PORTRAIT);
if (withFace) {
  execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Drawing;
    $bg = [System.Drawing.Image]::FromFile('${path.join(ROOT, "build", "preview-photos", "3-green-hills.jpg")}');
    $c = New-Object System.Drawing.Bitmap 1920, 1080; $g = [System.Drawing.Graphics]::FromImage($c); $g.InterpolationMode = 'HighQualityBicubic';
    $g.DrawImage($bg, 0, 0, 1920, 1080); $f = [System.Drawing.Image]::FromFile('${PORTRAIT}'); $g.DrawImage($f, 1340, 260, 420, 420);
    $g.Dispose(); $c.Save('${wallPic}', [System.Drawing.Imaging.ImageFormat]::Jpeg); $c.Dispose(); $bg.Dispose(); $f.Dispose()`]);
} else fs.copyFileSync(path.join(ROOT, "build", "preview-photos", "3-green-hills.jpg"), wallPic);
const wallState = path.join(p.dir, "wallpaper-state.json");
fs.writeFileSync(wallState, JSON.stringify({ screens: {}, fit: "fill" }));
await p.start({ FULLWIDGET_TEST_WALLPAPER: wallState });
const files = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()) : [];
const hasKeyIn = (f) => { const b = fs.readFileSync(f); return b.includes(Buffer.from(KEY, "utf8")) || b.includes(Buffer.from(KEY, "utf16le")); };

let cc = await p.control("mine");
await cc.call("app.language", { lang: "zh-TW" });
const screens = await cc.eval(`call("desk.exportInfo", {}).then((r) => r.screens.map((s) => s.id))`);
fs.writeFileSync(wallState, JSON.stringify({ screens: Object.fromEntries(screens.map((s) => [s, wallPic])), fit: "fill" }));
await cc.call("ai.set", { provider: "custom" });
await cc.call("ai.set", { baseUrl: BASE, model: MODEL });
await cc.call("ai.key", { key: KEY });
const before = (await cc.state()).instances.map((i) => i.id);
const sheet = () => cc.eval(`sheet && sheet.kind === "deskAi" ? sheet.data : null`);
const click = (sel) => cc.eval(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`);
const sheetText = () => cc.eval(`document.querySelector('#sheet .sheet')?.innerText || ""`);

// ── from 桌面方案…: the wallpaper looked at ──
check(await click('[data-action="deskStart"]'), "「桌面方案…」打開了");
check(await cc.eval(`!!document.querySelector('#sheet [data-action="deskAiOpen"]')`), "裏面第一個選擇是「用一句話排桌面」");
let mark = p.log().length;
await click('#sheet [data-action="deskAiOpen"]');
let d = await until("the sheet, with the wallpaper looked at", async () => { const x = await sheet(); return x && x.token ? x : null; });
check(d.ai.ready && d.mode === "api" && d.ai.model === MODEL, "AI 服務設定好了：預設用 API", d.ai);
check(d.wall && !d.wall.none && d.wall.facesChecked, "桌布看過了，也找過人臉", d.wall);
const face = withFace ? d.wall.boxes[0] : null;
if (withFace) check(d.wall.boxes.length === 1 && d.wall.faces.some((f) => f === "top-right" || f === "right"), "找到右上的人臉", d.wall);
check(/Wallpaper look: face-wall\.jpg/.test(p.log().slice(mark)), "記錄裏寫了看桌布的結果");
let text = await sheetText();
check(text.includes("桌布：") && (!withFace || text.includes("有人臉，那裏不放組件")), "畫面上說桌布哪裏空、哪裏有人臉", text.slice(0, 300));
check(text.includes("桌布本身不會送出去"), "說了送給 AI 的是什麼，桌布本身不送");

// ── the first sentence: no plan in the first answer, so it asks again ──
answers.push({ text: "我覺得你可以放一個時鐘，再放一個待辦清單。" });
answers.push({ text: json(PLAN), tokens: 1500 });
await click('#sheet [data-action="daiExample"]');
check((await sheet()).text === "寫論文用的桌面，暗色、簡潔", "點例句就填進框裏");
mark = p.log().length;
await click('#sheet [data-action="daiAsk"]');
check(await until("busy", async () => (await sheet())?.busy || (await sheet())?.plan), "按了「排桌面」，AI 在排");
d = await until("the plan", async () => { const x = await sheet(); return x && x.plan && !x.busy ? x : null; }, 30000);
check(asked.length === 2, "第一個回答裏沒有方案，自動再問了一次", asked.length);
const first = asked[0].body;
const sys = first.messages[0].content, user = first.messages[1].content;
check(asked[0].auth === "Bearer " + KEY && first.model === MODEL && first.stream === true, "請求帶著 key 和模型，用串流");
check(sys.includes("```json") && sys.includes("top-left, top, top-right") && sys.includes("Traditional Chinese"), "告訴 AI 回覆的格式和區域");
check(user.includes('"id":"fullwidget.flipclock"') && user.includes('"use24h":"toggle') && user.includes("WALLPAPER:") && user.endsWith("寫論文用的桌面，暗色、簡潔"),
  "附上可用的組件、設定項、桌布分析和用戶的話", user.slice(-300));
if (withFace) check(/"faces":\["(top-right|right)"\]/.test(user), "告訴 AI 人臉在哪個區域");
check(!JSON.stringify(first).includes("data:image"), "模型看不了圖：沒有附桌布");
check(asked[1].body.messages.at(-1).content.includes("FullWidget can't use that answer"), "再問時說了上一個回答哪裏不能用");
check(d.plan.name === "論文模式" && d.plan.widgets.length === 5 && d.plan.widgets.every((w) => w.installed), "方案：5 個內建組件", d.plan.widgets.map((w) => w.widget));
check(d.plan.dropped.includes("someone.bilibili"), "不存在的組件拿掉了，畫面上說了", d.plan.dropped);
check(d.plan.missing.length === 1 && d.plan.missing[0].what.startsWith("B 站粉絲數"), "缺的組件列出來", d.plan.missing);
check(d.plan.theme?.id === "instrument" && d.plan.look.accentColor === "#7aa2f7", "主題和強調色", { theme: d.plan.theme, look: d.plan.look });
check(d.tokens === 2300, "token 是兩次的總和", d.tokens);
check(/Desk AI: answer 1 has no plan/.test(p.log().slice(mark)) && /Desk AI: planned '論文模式'/.test(p.log().slice(mark)), "記錄裏寫了");
text = await sheetText();
check(text.includes("論文模式") && text.includes("交給 AI 工坊做") && text.includes("someone.bilibili") && text.includes("強調色"), "畫面上有方案、缺的組件、拿掉的、主題的微調");

// ── over the screen ──
const work = await cc.eval(`({ w: screen.availWidth, h: screen.availHeight })`);
mark = p.log().length;
await click('#sheet [data-action="daiLook"]');
let over = await p.page("desk.fullwidget.local", { timeout: 20000, ready: "document.querySelectorAll('.card').length === 5 && !!document.getElementById('say')" });
const cut = await over.eval(`[...document.querySelectorAll('#bar .what b, #bar .what small')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent)`);
check(cut.length === 0 && (await over.eval(`document.getElementById('say').getBoundingClientRect().width >= 150`)), "上方的說明整句看得到，輸入框也夠寬", cut);
const cardsOn = () => over.eval(`[...document.querySelectorAll('.card')].map((c) => ({ x: c.offsetLeft, y: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight, name: c.innerText }))`);
const layoutOk = (cards, what) => {
  const gap = 15.5;
  const out = cards.filter((c) => c.x < gap || c.y < gap || c.x + c.w > work.w - gap || c.y + c.h > work.h - gap);
  const close = cards.flatMap((a, i) => cards.slice(i + 1).filter((b) => a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap).map((b) => [a, b]));
  const onFace = face ? cards.filter((c) => c.x < face.x + face.w && face.x < c.x + c.w && c.y < face.y + face.h && face.y < c.y + c.h) : [];
  check(!out.length && !close.length && !onFace.length, what + `：都在 ${work.w} × ${work.h} 的螢幕內，相隔 16，不擋臉`, { out, close, onFace, face });
};
let cards = await cardsOn();
layoutOk(cards, "蓋在螢幕上的 5 個組件");
// the clock in the corner; the pomodoro would go under it, but that's where the face is: beside it instead
if (withFace) check(Math.abs(cards[1].y - cards[0].y) < 2 && cards[1].x + cards[1].w <= cards[0].x, "番茄鐘本來在時鐘下面，那裏有臉，改到時鐘旁邊", { clock: cards[0], pomodoro: cards[1], face });
check(await over.eval(`!!document.querySelector('#bar [data-id=apply]') && document.getElementById('say').placeholder.includes('時鐘大一點')`), "上面一條有「再說一句」的框和「套用」");
check(/Control center: out of the way/.test(p.log().slice(mark)), "控制中心先讓開");
const flipBefore = cards[0];

// another sentence, typed over the screen
answers.push({ text: json({ ...PLAN, widgets: PLAN.widgets.map((w) => w.id === "fullwidget.flipclock" ? { ...w, size: "l" } : w.id === "fullwidget.todo" ? { ...w, region: "right" } : w) }), tokens: 600 });
mark = p.log().length;
await over.eval(`document.getElementById('say').value = '時鐘大一點，待辦放右邊'; document.getElementById('say-form').requestSubmit(), true`);
await p.waitLog(/Desk AI: changed '論文模式'/, mark, 20000);
const change = asked.at(-1).body.messages;
check(change.length === 4 && change[2].role === "assistant" && change[2].content.includes('"fullwidget.todo"') && change[3].content.includes("時鐘大一點，待辦放右邊"),
  "再說一句：帶著現在的方案和要改的話問", change.map((m) => m.role));
over = await p.page("desk.fullwidget.local", { timeout: 20000, ready: "document.querySelectorAll('.card').length === 5 && !document.getElementById('bar').classList.contains('busy')" });
await sleep(400);
cards = await cardsOn();
const flip = cards[0], todo = cards.find((c, i) => i === 2);
check(flip.w > flipBefore.w * 1.2, "時鐘大了", { before: flipBefore.w, now: flip.w });
check(todo.x + todo.w / 2 > work.w / 2, "待辦到了右邊", todo);
layoutOk(cards, "改了以後");
await over.eval(`document.querySelector('#bar [data-id=back]').click(), true`);
await p.waitLog(/Control center: back/, mark, 10000);
d = await until("the sheet again", async () => { const x = await sheet(); return x && x.changes.length === 1 ? x : null; });
check(d.request === "寫論文用的桌面，暗色、簡潔" && d.changes[0] === "時鐘大一點，待辦放右邊", "控制中心裏記著說過的兩句話", { request: d.request, changes: d.changes });

// ── free mode: copy the prompt, paste the answer ──
await click('#sheet [data-action="daiMode"][data-v="free"]');
await cc.eval(`(() => { const i = document.querySelector('#sheet [data-dai="say"]'); i.value = "右上加一個天氣，用華氏"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
const clip = (() => { try { return execFileSync("powershell", ["-NoProfile", "-Command", "Get-Clipboard -Raw"]).toString(); } catch { return null; } })();
await click('#sheet [data-action="daiCopy"]');
await sleep(600);
const copied = execFileSync("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Clipboard -Raw"]).toString();
if (clip != null) execFileSync("powershell", ["-NoProfile", "-Command", "Set-Clipboard -Value $input"], { input: clip });
check(copied.includes("WIDGETS") && copied.includes("The desktop so far") && copied.includes("右上加一個天氣，用華氏") && copied.includes('"fullwidget.todo"'),
  "免費模式複製的提示詞：規則、資料、現在的方案和要改的話（測完剪貼簿放回原樣）", copied.slice(0, 200));
check(!copied.includes(KEY), "提示詞裏沒有 key");
const withWeather = { ...PLAN, widgets: [...PLAN.widgets.filter((w) => w.id !== "someone.bilibili"), { id: "fullwidget.weather", region: "top-right", settings: { unit: "°F", city: "台北", nonsense: 1 } }] };
await cc.eval(`(() => { const t = document.querySelector('#sheet [data-dai="paste"]'); t.value = ${JSON.stringify(json(withWeather))}; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
await click('#sheet [data-action="daiPaste"]');
d = await until("the pasted plan", async () => { const x = await sheet(); return x && x.plan.widgets.length === 6 ? x : null; });
const weather = d.plan.widgets.find((w) => w.widget === "fullwidget.weather");
check(weather && weather.settings === 2 && d.changes.length === 2, "貼回來的方案多了天氣（單位用選項的名字「°F」也認得，城市；不存在的設定拿掉）", { weather, changes: d.changes, dropped: d.plan.dropped });
await click('#sheet [data-action="daiMode"][data-v="api"]');

// ── the widget the AI wanted: made in the workshop, into the plan ──
await click('#sheet [data-action="daiMake"]');
const ws = await p.page("workshop.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
ws.call = (m, params) => ws.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
await sleep(500);
check(await ws.eval(`document.querySelector('.start-card textarea')?.value.startsWith('B 站粉絲數')`), "工坊打開，AI 想要的組件的說明已經在框裏");
await ws.call("ws.new", { request: "B 站粉絲數：顯示我的 B 站粉絲有多少" });
const fence = (name, lang, body) => "```" + lang + " " + name + "\n" + body + "\n```\n";
await ws.call("ws.paste", { text: fence("widget.json", "json", `{ "id": "my.x", "name": "B 站粉絲", "version": "1.0.0", "entry": "index.html", "size": { "width": 220, "height": 120 } }`)
  + fence("index.html", "html", `<!doctype html><html><head><meta charset="utf-8"></head><body><div class="w-display">12,345</div></body></html>`) });
mark = p.log().length;
await ws.eval("install(true), true"); // the page's own 放上桌面, after its dialog
await p.waitLog(/Workshop: draft \S+ installed as my\.\S+ .*into the desk '論文模式'/, mark, 15000);
check(await until("the workshop's word", () => ws.eval(`document.getElementById('toast').textContent.includes('放進了「論文模式」')`)), "工坊說放進了哪個方案");
const inst = { id: /installed as (my\.\S+) /.exec(p.log().slice(mark))[1] };
d = await until("the made widget in the plan", async () => { const x = await sheet(); return x && x.plan.missing[0].state === "made" ? x : null; });
check(d.plan.widgets.length === 7 && d.plan.widgets.some((w) => w.widget === inst.id && w.asked === "bottom-right"), "做好的組件在方案裏 AI 安排的位置", d.plan.widgets.map((w) => [w.widget, w.asked]));
check((await cc.state()).instances.length === before.length, "現在的桌面上沒有多組件");

const myThemeLook = (id) => { try { return JSON.parse(fs.readFileSync(path.join(p.dir, "themes", id, "theme.json"), "utf8")).appearance.accentColor; } catch { return null; } };

// ── apply ──
mark = p.log().length;
await click('#sheet [data-action="daiApply"]');
await p.waitLog(/Desk: applied '論文模式'/, mark, 20000);
let st = await until("the new layout", async () => { const s = await cc.state(); return s.layouts.length === 2 && s.activeLayout ? s : null; });
const lay = Object.fromEntries(st.layouts.map((l) => [l.name, l]));
check(lay["論文模式"] && st.activeLayout === lay["論文模式"].id && lay["原來的桌面"], "套用成新的佈局方案「論文模式」，原來的桌面留著", st.layouts.map((l) => l.name));
const added = st.instances.filter((i) => !before.includes(i.id));
check(added.length === 7 && added.every((i) => !i.off) && st.instances.filter((i) => before.includes(i.id)).every((i) => i.off), "7 個組件都在，原來的關掉了", added.map((i) => i.widget));
check(/^my\./.test(st.themeId) && myThemeLook(st.themeId) === "#7aa2f7", "主題加上強調色存成了你的一個主題", st.themeId);
const myTheme = st.themes.find((t) => t.id === st.themeId);
check(myTheme && myTheme.name === "論文模式", "主題的名字是方案的名字", myTheme);
const set = (w) => added.find((i) => i.widget === w).settings;
check(set("fullwidget.flipclock").use24h === true && set("fullwidget.pomodoro").focus === 50 && set("fullwidget.todo").title === "論文進度" && set("fullwidget.weather").unit === "fahrenheit",
  "AI 給的設定都在", { flip: set("fullwidget.flipclock"), weather: set("fullwidget.weather") });
const scr = await cc.eval(`({ dpr: devicePixelRatio, x: screen.availLeft, y: screen.availTop })`);
cards = added.map((i) => ({ name: i.widget, x: Math.round(i.x / scr.dpr - scr.x), y: Math.round(i.y / scr.dpr - scr.y), w: i.width, h: i.height }));
layoutOk(cards, "套用後桌面上的 7 個組件");
check(!fs.readdirSync(path.join(p.dir, "widgets", ".install"), { withFileTypes: true }).some((e) => e.name.startsWith("deskai-")), "暫存的資料夾清掉了");

// ── what goes wrong ──
await cc.call("layout.switch", { id: lay["原來的桌面"].id });
await click('[data-action="deskStart"]');
await click('#sheet [data-action="deskAiOpen"]');
d = await until("a new go", async () => { const x = await sheet(); return x && x.token && !x.plan ? x : null; });
await cc.eval(`(() => { const t = document.querySelector('#sheet [data-dai="text"]'); t.value = "整理一下"; t.dispatchEvent(new Event("input", { bubbles: true })); })()`);
// nothing usable, twice
answers.push({ text: json({ widgets: [{ id: "made.up" }] }) }, { text: "對不起，我不知道。" });
await click('#sheet [data-action="daiAsk"]');
d = await until("the problem", async () => { const x = await sheet(); return x && !x.busy && x.problem ? x : null; }, 20000);
check(d.problem.includes("AI 的回答裏沒有能用的桌面") && !d.plan, "兩次都沒有能用的方案：說清楚，沒有方案", d.problem);
// a stopped answer
answers.push({ text: json(PLAN) + "x".repeat(4000), slow: 60 });
await click('#sheet [data-action="daiAsk"]');
await until("streaming", async () => (await sheet())?.chars > 0, 10000);
check(await cc.eval(`document.getElementById('dai-chars')?.textContent.includes('已收到')`), "一邊收一邊說收到多少字");
await click('#sheet [data-action="daiStop"]');
d = await until("stopped", async () => { const x = await sheet(); return x && !x.busy && x.problem ? x : null; });
check(d.problem === "已停止。" && !d.plan, "停止了：沒有方案", d.problem);
// a bad key
answers.push({ status: 401, message: `Incorrect API key provided: ${KEY}` });
await click('#sheet [data-action="daiAsk"]');
d = await until("the key problem", async () => { const x = await sheet(); return x && !x.busy && x.problem ? x : null; });
check(/key/i.test(d.problem) && !d.problem.includes(KEY) && d.problem.includes("••••••"), "key 錯時說清楚，訊息裏的 key 換成了 ••••••", d.problem);
// English
await cc.call("app.language", { lang: "en" });
await cc.eval(`closeSheet(), true`);
await sleep(300);
await click('[data-action="deskStart"]');
await click('#sheet [data-action="deskAiOpen"]');
await until("again, in English", async () => { const x = await sheet(); return x && x.token && !x.loading ? x : null; });
await sleep(300);
text = await sheetText();
const cjk = text.match(/[\u3400-\u9fff\uff00-\uffef]+/g);
check(!cjk, "英文的畫面沒有剩下中文", cjk);
await cc.call("app.language", { lang: "zh-TW" });
// closing the sheet: the go is gone, its folder too
const token = (await sheet()).token;
await cc.eval(`closeSheet(), true`);
await sleep(500);
const gone = await cc.eval(`call("deskAi.screen", { token: ${JSON.stringify(token)} }).then(() => "", (e) => e.message)`);
check(gone.length > 0, "關掉畫面後這一次就沒了", gone);
check(!fs.readdirSync(path.join(p.dir, "widgets", ".install"), { withFileTypes: true }).some((e) => e.name.startsWith("deskai-")), "它的暫存資料夾也清掉了");

// ── the key is nowhere in plain text ──
await p.stop();
const leaks = files(p.dir).filter(hasKeyIn);
check(leaks.length === 0, "整個測試設定檔（設定、記錄、草稿）裏都找不到明文的 key", leaks);
server.close();
finish();
