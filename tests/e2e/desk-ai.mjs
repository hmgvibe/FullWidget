// One sentence, a whole desk (2.0 stage 5), in the AI workshop, against a fake AI service on this
// PC (OpenAI's chat completions API, streamed) and a stand-in wallpaper with a face on it: open it
// from 桌面方案… (the workshop opens on 排整個桌面), say a sentence (the first answer has no plan in
// it, so it asks again), see the plan drawn over a picture of the screen with the face marked, look
// at the desk over the real screen and change it from there with another sentence, change it once
// more in free mode (copy the prompt, paste the answer), make a widget the AI wanted (it goes into
// the plan, not onto the desktop), and apply it: a new layout with the theme and its accent, every
// widget inside the screen, none on another or on the face; then switch back from the workshop's
// toast. Then what goes wrong: answers with nothing usable, a stopped answer, a bad key, the
// English page, and a new desk instead. Then a model that sees: it gets the screen with a grid on
// it (and not what FullWidget made of the wallpaper) and what makes a desk look good, and draws a
// box for each widget; every widget goes exactly in its box, even one on another or on the face,
// and another sentence sends the desk as it is now, numbered.
// The key is never in plain text anywhere.
// FULLWIDGET_TEST_CLIPBOARD=0 leaves out copying the prompt (the only step that uses the clipboard).
//
//   node tests/e2e/desk-ai.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, ROOT, check, finish, saveClipboard, sleep } from "./lib.mjs";

const KEY = "sk-fake-desk-ai-test-3b8e51"; // a made-up key for the fake service below
const MODEL = "fake-planner-1";
const SEER = "fake-seer-1"; // one that sees pictures, as the service's list of models says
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
    // its list of models (read when the key is set): not a question
    if (req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ object: "list", data: [{ id: MODEL }, { id: SEER, architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] } }] }));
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
// It's made the size of the main screen, with the face just below where the clock goes (the
// top-right corner of the work area), so the pomodoro has to move whatever the screen's size.
const PORTRAIT = "C:\\Windows\\SystemApps\\MicrosoftWindows.Client.Photon_cw5n1h2txyewy\\Public\\wsxpacks\\Account\\assets\\assets\\images\\portrait-lighting.png";
const p = new Profile("desk-ai").reset();
const wallPic = path.join(p.dir, "face-wall.jpg");
const withFace = fs.existsSync(PORTRAIT);
if (withFace) {
  execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -AssemblyName System.Drawing;
    $bg = [System.Drawing.Image]::FromFile('${path.join(ROOT, "build", "preview-photos", "3-green-hills.jpg")}');
    Add-Type -AssemblyName System.Windows.Forms; $s = [System.Windows.Forms.Screen]::PrimaryScreen; $b = $s.Bounds; $w = $s.WorkingArea;
    $c = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($c); $g.InterpolationMode = 'HighQualityBicubic';
    $g.DrawImage($bg, 0, 0, $b.Width, $b.Height); $f = [System.Drawing.Image]::FromFile('${PORTRAIT}');
    $g.DrawImage($f, $w.Right - $b.X - 370, $w.Top - $b.Y + 173, 420, 420);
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
const click = (pg, sel) => pg.eval(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`);
// a press of the mouse where the element is (what a user does), for the buttons that matter most
const mouse = async (pg, sel) => {
  const r = await pg.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "center" }); return e.getBoundingClientRect().toJSON(); })()`);
  if (!r) throw new Error("nothing to press: " + sel);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"])
    await pg.send("Input.dispatchMouseEvent", { type, x: r.x + r.width / 2, y: r.y + r.height / 2, button: "left", clickCount: 1 });
};

// ── from 桌面方案…: the AI workshop opens, on 排整個桌面 ──
check(await click(cc, '[data-action="deskStart"]'), "「桌面方案…」打開了");
check(await cc.eval(`!!document.querySelector('#sheet [data-action="deskAiOpen"]')`), "裏面第一個選擇是「用一句話排桌面」");
await mouse(cc, '#sheet [data-action="deskAiOpen"]');
const ws = await p.page("workshop.fullwidget.local", { ready: "typeof call === 'function' && !!S && !!document.querySelector('.start-card')" });
ws.call = (m, params) => ws.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
await sleep(400);
check(await cc.eval(`!sheet`), "控制中心的畫面收起來了");
check(await ws.eval(`!!document.querySelector('.start-card .seg.what button.on[data-v="desk"]') && !!document.getElementById('start-text')`), "工坊打開，在「排整個桌面」");
const desk = () => ws.eval(`D`);
const shown = () => ws.eval(`document.getElementById('main').innerText`);

// ── the first sentence: no plan in the first answer, so it asks again ──
await click(ws, '[data-a="mode"][data-v="api"]');
answers.push({ text: "我覺得你可以放一個時鐘，再放一個待辦清單。" });
answers.push({ text: json(PLAN), tokens: 1500, slow: 15 });
await click(ws, '.start-card [data-a="example"]');
check(await ws.eval(`document.getElementById('start-text').value`) === "寫論文用的桌面，暗色、簡潔", "點例句就填進框裏");
let mark = p.log().length;
await mouse(ws, '[data-a="desk"]');
check(await until("busy", async () => (await desk())?.busy || (await desk())?.plan), "按了「排桌面」，AI 在排");
check(await ws.eval(`!!document.querySelector('#screen.busy') && !!document.getElementById('writing')`), "排的時候螢幕上有掃過的光，對話裏說 AI 正在排");
let d = await until("the plan", async () => { const x = await desk(); return x && x.plan && !x.busy ? x : null; }, 30000);
check(d.ai.ready && d.ai.model === MODEL, "AI 服務設定好了", d.ai);
check(d.wall && !d.wall.none && d.wall.facesChecked, "桌布看過了，也找過人臉", d.wall);
const face = withFace ? d.wall.boxes[0] : null;
if (withFace) check(d.wall.boxes.length === 1 && d.wall.faces.some((f) => f === "top-right" || f === "right"), "找到右上的人臉", d.wall);
check(/Wallpaper look: face-wall\.jpg/.test(p.log().slice(mark)), "記錄裏寫了看桌布的結果");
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
check(d.plan.dropped.includes("someone.bilibili"), "不存在的組件拿掉了", d.plan.dropped);
check(d.plan.missing.length === 1 && d.plan.missing[0].what.startsWith("B 站粉絲數"), "缺的組件列出來", d.plan.missing);
check(d.plan.theme?.id === "instrument" && d.plan.look.accentColor === "#7aa2f7", "主題和強調色", { theme: d.plan.theme, look: d.plan.look });
check(d.tokens === 2300, "token 是兩次的總和", d.tokens);
check(/Desk AI: answer 1 has no plan/.test(p.log().slice(mark)) && /Desk AI: planned '論文模式'/.test(p.log().slice(mark)), "記錄裏寫了");
// what the workshop shows: the conversation, the screen drawn small with the plan on it, the plan beside it
let text = await shown();
check(text.includes("寫論文用的桌面，暗色、簡潔") && text.includes("暗色的儀表主題"), "對話裏有說的話和 AI 的說明");
check(text.includes("桌布：") && (!withFace || text.includes("有人臉，那裏不放組件")), "螢幕下面說桌布哪裏空、哪裏有人臉", text.slice(0, 300));
check(text.includes("在工坊做") && text.includes("someone.bilibili") && text.includes("強調色") && text.includes("桌布本身不會送出去"), "旁邊有組件、缺的組件、拿掉的、主題的微調，和送給 AI 的是什麼");
const mini = await until("the picture of the screen", () => ws.eval(`(() => { const w = document.getElementById('wall'); return w && !w.hidden && w.naturalWidth > 0 ? { cards: document.querySelectorAll('#cards .card').length, faces: document.querySelectorAll('#faces .face').length, src: w.src.slice(0, 22) } : null; })()`));
check(mini.cards === 5 && mini.src === "data:image/png;base64," && mini.faces === (withFace ? 1 : 0), "中間畫著這個螢幕：桌布、人臉的框、5 個組件", mini);
const miniOk = await ws.eval(`(() => { const s = document.getElementById('screen').getBoundingClientRect(); const cs = [...document.querySelectorAll('#cards .card')].map((c) => c.getBoundingClientRect());
  const fs = [...document.querySelectorAll('#faces .face')].map((c) => c.getBoundingClientRect());
  const inside = cs.every((c) => c.left >= s.left - 0.5 && c.top >= s.top - 0.5 && c.right <= s.right + 0.5 && c.bottom <= s.bottom + 0.5);
  const clear = cs.every((c) => fs.every((f) => c.right <= f.left || f.right <= c.left || c.bottom <= f.top || f.bottom <= c.top));
  return { inside, clear, ratio: Math.abs(s.width / s.height - D.area.w / D.area.h) < 0.02 }; })()`);
check(miniOk.inside && miniOk.clear && miniOk.ratio, "小螢幕的比例對，組件都在裏面，不蓋人臉", miniOk);
check(await ws.eval(`document.getElementById('b-install').textContent === "套用" && !document.getElementById('b-install').disabled && document.getElementById('b-submit').textContent === "在桌面上看看" && document.getElementById('b-undo').hidden`),
  "上方是「在桌面上看看」和「套用」，沒有復原");
// a widget on the screen and its row light up together
await ws.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...(await ws.eval(`(() => { const r = document.querySelector('#cards .card[data-i="2"]').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`)) });
await sleep(100);
check(await ws.eval(`document.querySelector('#pane .prow[data-i="2"]').classList.contains('hot')`), "滑鼠移到小螢幕上的組件，旁邊那一行也亮起來");

// ── over the screen ──
const work = await cc.eval(`({ w: screen.availWidth, h: screen.availHeight })`);
mark = p.log().length;
await mouse(ws, '#b-submit');
let over = await p.page("desk.fullwidget.local", { timeout: 20000, ready: "document.querySelectorAll('.card').length === 5 && !!document.getElementById('say')" });
check(/Workshop: out of the way/.test(p.log().slice(mark)), "工坊先讓開");
check(await over.eval(`document.querySelector('#bar [data-id=back]').textContent.includes('回到 AI 工坊')`), "上面的按鈕是「回到 AI 工坊」");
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
if (withFace) check(Math.abs(cards[1].y - cards[0].y) < 2 && cards[1].x + cards[1].w <= cards[0].x, "番茄鐘本來在時鐘下面，那裏有臉，改到時鐘旁邊", { clock: cards[0], pomodoro: cards[1], face });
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
const flip = cards[0], todo = cards[2];
check(flip.w > flipBefore.w * 1.2, "時鐘大了", { before: flipBefore.w, now: flip.w });
check(todo.x + todo.w / 2 > work.w / 2, "待辦到了右邊", todo);
layoutOk(cards, "改了以後");
await over.eval(`document.querySelector('#bar [data-id=back]').click(), true`);
await p.waitLog(/Workshop: back/, mark, 10000);
d = await until("the workshop again", async () => { const x = await desk(); return x && x.changes.length === 1 ? x : null; });
check(d.request === "寫論文用的桌面，暗色、簡潔" && d.changes[0] === "時鐘大一點，待辦放右邊", "工坊裏記著說過的兩句話", { request: d.request, changes: d.changes });
text = await shown();
check(text.includes("時鐘大一點，待辦放右邊"), "在螢幕上說的那句也在對話裏");
const todoMini = await ws.eval(`(() => { const s = document.getElementById('screen').getBoundingClientRect(), c = document.querySelector('#cards .card[data-i="2"]').getBoundingClientRect(); return (c.left + c.width / 2 - s.left) / s.width; })()`);
check(todoMini > 0.5, "小螢幕上的待辦也到了右邊", todoMini);

// ── free mode: copy the prompt (only when the clipboard may be used), paste the answer ──
const clip = process.env.FULLWIDGET_TEST_CLIPBOARD !== "0";
await click(ws, '[data-a="mode"][data-v="free"]');
await sleep(200);
check(await ws.eval(`!!document.querySelector('#composer [data-a="deskCopy"]') && !!document.querySelector('#composer [data-a="deskPaste"]')`), "免費模式：下面是「複製提示詞」和「貼上回覆…」");
if (clip) {
  await ws.eval(`document.getElementById('desk-ask').focus()`);
  await ws.insertText("右上加一個天氣，用華氏");
  const restoreClip = saveClipboard();
  await click(ws, '#composer [data-a="deskCopy"]');
  await sleep(600);
  const copied = execFileSync("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Clipboard -Raw"]).toString();
  restoreClip();
  check(copied.includes("WIDGETS") && copied.includes("The desktop so far") && copied.includes("右上加一個天氣，用華氏") && copied.includes('"fullwidget.todo"'),
    "免費模式複製的提示詞：規則、資料、現在的方案和要改的話（測完剪貼簿放回原樣）", copied.slice(0, 200));
  check(!copied.includes(KEY), "提示詞裏沒有 key");
  check((await shown()).includes("提示詞已複製"), "對話裏說提示詞複製了，等著貼回覆");
} else console.log("(skipped: copying the prompt, FULLWIDGET_TEST_CLIPBOARD=0)");
const withWeather = { ...PLAN, widgets: [...PLAN.widgets.filter((w) => w.id !== "someone.bilibili"), { id: "fullwidget.weather", region: "top-right", settings: { unit: "°F", city: "台北", nonsense: 1 } }] };
await click(ws, '#composer [data-a="deskPaste"]');
await sleep(300);
await ws.eval(`document.getElementById('paste-text').value = ${JSON.stringify(json(withWeather))}, true`);
await click(ws, '#sheet [data-s="paste"]');
d = await until("the pasted plan", async () => { const x = await desk(); return x && x.plan.widgets.length === 6 ? x : null; });
const weather = d.plan.widgets.find((w) => w.widget === "fullwidget.weather");
check(weather && weather.settings === 2 && d.changes.length === (clip ? 2 : 1), "貼回來的方案多了天氣（單位用選項的名字「°F」也認得，城市；不存在的設定拿掉）", { weather, changes: d.changes, dropped: d.plan.dropped });
check(await ws.eval(`document.querySelectorAll('#cards .card').length === 6 && !document.getElementById('sheet').classList.contains('show')`), "小螢幕上多了天氣，貼上的對話框關了");
await click(ws, '[data-a="mode"][data-v="api"]');

// ── the widget the AI wanted: made in the workshop, into the plan ──
await mouse(ws, '#pane [data-a="deskMake"]');
await until("the start page for it", () => ws.eval(`document.querySelector('.start-card textarea')?.value.startsWith('B 站粉絲數')`));
check(await ws.eval(`!!document.querySelector('.start-card .seg.what button.on[data-v="widget"]') && document.querySelector('.for-desk')?.textContent.includes('論文模式') && !!document.querySelector('.back-desk')`),
  "工坊換到「做一個組件」，AI 想要的組件的說明已經在框裏，說了做好後放進哪個方案，也能回去");
await ws.call("ws.new", { request: "B 站粉絲數：顯示我的 B 站粉絲有多少" });
const fence = (name, lang, body) => "```" + lang + " " + name + "\n" + body + "\n```\n";
await ws.call("ws.paste", { text: fence("widget.json", "json", `{ "id": "my.x", "name": "B 站粉絲", "version": "1.0.0", "entry": "index.html", "size": { "width": 220, "height": 120 } }`)
  + fence("index.html", "html", `<!doctype html><html><head><meta charset="utf-8"></head><body><div class="w-display">12,345</div></body></html>`) });
await click(ws, '#drafts-btn');
check(await ws.eval(`!!document.querySelector('#menu [data-a="deskBack"]') && !!document.querySelector('#menu [data-a="deskNew"]')`), "草稿選單裏有回到排桌面、排一個新的桌面");
await click(ws, '#drafts-btn');
mark = p.log().length;
await ws.eval("install(true), true"); // the page's own 放上桌面, after its dialog
await p.waitLog(/Workshop: draft \S+ installed as my\.\S+ .*into the desk '論文模式'/, mark, 15000);
check(await until("the workshop's word", () => ws.eval(`document.getElementById('toast').textContent.includes('放進了「論文模式」')`)), "工坊說放進了哪個方案");
const inst = { id: /installed as (my\.\S+) /.exec(p.log().slice(mark))[1] };
d = await until("the made widget in the plan", async () => { const x = await desk(); return x && x.plan.missing[0].state === "made" ? x : null; });
check(d.plan.widgets.length === 7 && d.plan.widgets.some((w) => w.widget === inst.id && w.asked === "bottom-right"), "做好的組件在方案裏 AI 安排的位置", d.plan.widgets.map((w) => [w.widget, w.asked]));
check(await until("back on the desk", () => ws.eval(`!S.draft && document.querySelectorAll('#cards .card').length === 7`)), "回到排桌面，小螢幕上有 7 個組件");
check((await cc.state()).instances.length === before.length, "現在的桌面上沒有多組件");

const myThemeLook = (id) => { try { return JSON.parse(fs.readFileSync(path.join(p.dir, "themes", id, "theme.json"), "utf8")).appearance.accentColor; } catch { return null; } };

// ── apply ──
mark = p.log().length;
await mouse(ws, '#b-install');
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
check(await ws.eval(`!D && document.getElementById('toast').textContent.includes('已套用「論文模式」') && !!document.querySelector('#toast .btn') && !!document.querySelector('.start-card .seg.what button.on[data-v="desk"]')`),
  "工坊說套用了，有「切回原來的」，回到排整個桌面");
mark = p.log().length;
await click(ws, '#toast .btn');
st = await until("switched back", async () => { const s = await cc.state(); return s.activeLayout === lay["原來的桌面"].id ? s : null; });
check(!!st, "按「切回原來的」就切回去了");

// ── what goes wrong ──
await ws.eval(`document.getElementById('start-text').value = "整理一下", true`);
// nothing usable, twice
answers.push({ text: json({ widgets: [{ id: "made.up" }] }) }, { text: "對不起，我不知道。" });
await mouse(ws, '[data-a="desk"]');
d = await until("the problem", async () => { const x = await desk(); return x && !x.busy && x.problem ? x : null; }, 20000);
check(d.problem.includes("AI 的回答裏沒有能用的桌面") && !d.plan, "兩次都沒有能用的方案：說清楚，沒有方案", d.problem);
check(await ws.eval(`document.getElementById('desk-ask').value === "整理一下" && document.getElementById('msgs').innerText.includes("AI 的回答裏沒有能用的桌面")`), "那句話放回框裏，對話裏說了為什麼");
// a stopped answer
answers.push({ text: json(PLAN) + "x".repeat(4000), slow: 60 });
await mouse(ws, '#composer [data-a="deskSend"]');
await until("streaming", async () => (await desk())?.chars > 0, 10000);
check(await until("the count", () => ws.eval(`/\\d+/.test(document.getElementById('writing')?.innerText || "")`)), "一邊收一邊說收到多少字");
await mouse(ws, '#composer [data-a="deskStop"]');
d = await until("stopped", async () => { const x = await desk(); return x && !x.busy && x.problem ? x : null; });
check(d.problem === "已停止。" && !d.plan, "停止了：沒有方案", d.problem);
// a bad key
answers.push({ status: 401, message: `Incorrect API key provided: ${KEY}` });
await click(ws, '#composer [data-a="deskSend"]');
d = await until("the key problem", async () => { const x = await desk(); return x && !x.busy && x.problem ? x : null; });
check(/key/i.test(d.problem) && !d.problem.includes(KEY) && d.problem.includes("••••••"), "key 錯時說清楚，訊息裏的 key 換成了 ••••••", d.problem);
// English
await cc.call("app.language", { lang: "en" });
await click(ws, '#drafts-btn');
await click(ws, '#menu [data-a="deskNew"]');
await sleep(400);
const cjkIn = async () => (await ws.eval(`document.querySelector('header').innerText + "\\n" + document.getElementById('main').innerText`)).match(/[㐀-鿿＀-￯]+/g);
check(!(await cjkIn()), "英文的「排整個桌面」沒有剩下中文", await cjkIn());
answers.push({ status: 401, message: "bad key" });
await ws.eval(`document.getElementById('start-text').value = "a desk for writing", true`);
await click(ws, '[data-a="desk"]');
await until("the English go", async () => { const x = await desk(); return x && !x.busy && x.problem ? x : null; });
await sleep(300);
check(!(await cjkIn()), "英文的排桌面畫面（對話、螢幕、方案）沒有剩下中文", await cjkIn());
await cc.call("app.language", { lang: "zh-TW" });
// a new desk from the menu: this go is gone, its folder too
const token = (await desk()).token;
await click(ws, '#drafts-btn');
await click(ws, '#menu [data-a="deskNew"]');
await sleep(500);
const gone = await ws.eval(`call("ws.deskScreen", { token: ${JSON.stringify(token)} }).then(() => "", (e) => e.message)`);
check(gone.length > 0 && !(await desk()), "「排一個新的桌面」後，上一次就沒了", gone);
check(!fs.readdirSync(path.join(p.dir, "widgets", ".install"), { withFileTypes: true }).some((e) => e.name.startsWith("deskai-")), "它的暫存資料夾也清掉了");

// ── a model that sees the screen places the widgets itself ──
const A = d.area;
const pc = (v, of) => Math.round(v / of * 1000) / 10;
const fx = face ? pc(face.x + face.w / 2, A.w) : 80, fy = face ? pc(face.y + face.h / 2, A.h) : 30;
const SEEN = {
  name: "看得見的桌面", theme: "instrument", note: "照著桌布的空處排。",
  widgets: [
    { id: "fullwidget.flipclock", box: [3, 4, 20, 15] },
    { id: "fullwidget.todo", box: [5, 12, 18, 30] }, // on the clock
    { id: "fullwidget.notes", box: [3, 70, 16, 22] },
    { id: "fullwidget.calendar", box: [Math.min(84, Math.max(0, fx - 8)), Math.min(76, Math.max(0, fy - 12)), 16, 24] }, // on the face
  ],
};
await cc.call("ai.set", { model: SEER, screenshots: true });
answers.push({ text: json(SEEN), tokens: 1200 });
await ws.eval(`document.getElementById('start-text').value = "簡潔的桌面", true`);
mark = p.log().length;
let n0 = asked.length;
await mouse(ws, '[data-a="desk"]');
d = await until("the plan it placed", async () => { const x = await desk(); return x && x.plan && !x.busy ? x : null; }, 30000);
const seen = asked[n0]?.body;
check(asked.length === n0 + 1 && seen.model === SEER, "用看得見圖的模型問了一次", { asked: asked.length - n0, model: seen?.model });
const partsOf = (m) => Array.isArray(m.content) ? m.content : [{ type: "text", text: m.content }];
const textOf = (m) => partsOf(m).filter((c) => c.type === "text").map((c) => c.text).join("\n");
const picOf = (m) => partsOf(m).some((c) => c.type === "image_url" && c.image_url.url.startsWith("data:image/png;base64,"));
check(picOf(seen.messages[1]), "附上了螢幕的樣子（桌布加上格線）");
check(seen.messages[0].content.includes('"box": [') && seen.messages[0].content.includes("grid on it (every 10%") && textOf(seen.messages[1]).includes('"pct":['),
  "請 AI 用螢幕的百分比畫出每個組件的框，也說了每個組件平常佔螢幕多少");
check(seen.messages[0].content.includes("What makes a desktop look good") && seen.messages[0].content.includes("changes nothing"), "告訴 AI 怎樣排才好看，也說了 FullWidget 照著放、不改動");
check(!textOf(seen.messages[1]).includes("WALLPAPER") && !seen.messages[0].content.includes('"avoid"'), "沒有告訴 AI FullWidget 對桌布的分析：它自己看圖");
check(d.ai.picture && d.plan.own && d.plan.widgets.every((w) => w.own), "這次的位置是 AI 自己排的", { ai: d.ai, own: d.plan.own });
const mid = (w) => [(w.x + w.w / 2) / A.w * 100, (w.y + w.h / 2) / A.h * 100];
const inBox = (w, b) => { const [cx, cy] = mid(w); return Math.abs(cx - (b[0] + b[2] / 2)) < 0.3 && Math.abs(cy - (b[1] + b[3] / 2)) < 0.3; };
const clear = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
let pw = d.plan.widgets;
check(pw.every((w, i) => inBox(w, SEEN.widgets[i].box)), "每個組件都在 AI 畫的框裏", pw.map((w) => [w.x, w.y, w.w, w.h]));
check(!clear(pw[0], pw[1]), "畫在時鐘上的待辦清單也照著放，FullWidget 不挪", [pw[0], pw[1]]);
if (face) check(!clear(pw[3], face), "畫在人臉上的日曆也照著放", { calendar: pw[3], face });
text = await shown();
check(text.includes("位置是 AI 看著螢幕自己排的，FullWidget 照著放，不改動") && !text.includes("挪開了"), "旁邊說位置是 AI 自己排的，FullWidget 不改動", text.slice(0, 400));
check(text.includes("會送給 AI：你說的話、可用的組件和主題、螢幕大小。") && text.includes("會附上一張縮小的桌布"), "旁邊說送了什麼：沒有桌布分析，有一張縮小的桌布");
check(/it saw the screen and placed 4 itself/.test(p.log().slice(mark)), "記錄裏寫了 AI 自己排了幾個");
// another sentence: the desk as it is now goes along, each widget's box numbered
const MOVED = JSON.parse(JSON.stringify(SEEN));
MOVED.widgets[0].box = [40, 4, 20, 15];
MOVED.widgets[1].box = [3, 4, 18, 30];
answers.push({ text: json(MOVED) });
await ws.eval(`document.getElementById('desk-ask').value = "時鐘放到上面中間", true`);
n0 = asked.length;
await mouse(ws, '#composer [data-a="deskSend"]');
d = await until("the change", async () => { const x = await desk(); return x && !x.busy && x.changes.at(-1) === "時鐘放到上面中間" ? x : null; }, 30000);
const again = asked[n0].body.messages;
check(again.length === 4 && again[2].content.includes('"box"') && picOf(again[3]) && textOf(again[3]).includes("numbered: 1 fullwidget.flipclock, 2 fullwidget.todo"),
  "再說一句：連同現在的樣子（每個組件的框，編了號）一起送", textOf(again[3]).slice(0, 200));
pw = d.plan.widgets;
check(inBox(pw[0], MOVED.widgets[0].box) && inBox(pw[1], MOVED.widgets[1].box), "時鐘到了上面中間，待辦清單到了左上", pw.map((w) => [w.x, w.y]));
// screenshots off: the model could place them itself, and the page says how
await cc.call("ai.set", { screenshots: false });
check(await until("the hint", async () => (await shown()).includes("打開「附上截圖」"), 5000), "關掉附上截圖：旁邊說打開它，AI 就能看著桌布自己排");

// ── the key is nowhere in plain text ──
await p.stop();
const leaks = files(p.dir).filter(hasKeyIn);
check(leaks.length === 0, "整個測試設定檔（設定、記錄、草稿）裏都找不到明文的 key", leaks);
server.close();
finish();
