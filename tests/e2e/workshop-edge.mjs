// The AI workshop when things go wrong, and through its real buttons (workshop.mjs is the happy
// path). A fake AI service on this PC gives a hostile answer (HTML in what it says and in the
// widget's name, paths out of the folder, another widget's id, risky permissions) and a widget
// that tries to leave the preview, go online, and steal the picker's token to forge a pick. Then
// a pointed question with a picture, answers that never get it right, a service that's down or
// writes too much, undo while answering; the start page, modes, paste, problems, versions,
// compare, files, the property panel, the drafts menu, install (cancelled for a risky widget),
// delete; closing the window mid-answer; "用 AI 改" a widget of the user's own; English.
//
//   node tests/e2e/workshop-edge.mjs
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, check, finish, saveClipboard, sleep, widgetHost } from "./lib.mjs";

const KEY = "sk-fake-edge-test-55aa21";
const MODEL = "gpt-fake-vision";

// ── the fake service ──
const asked = [];
const answers = [];
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    let j = {};
    try { j = JSON.parse(body); } catch { }
    asked.push(j);
    const a = answers.shift() || { text: "（沒有準備回答）" };
    if (a.drop) { req.socket.destroy(); return; }
    if (a.status) { res.writeHead(a.status, { "content-type": "application/json" }); res.end(JSON.stringify({ error: { message: a.message || "nope" } })); return; }
    if (a.json) { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ choices: [{ message: { content: a.text } }], usage: { total_tokens: 77 } })); return; }
    res.writeHead(200, { "content-type": "text/event-stream" });
    const size = a.chunk || 64;
    for (let i = 0; i < a.text.length; i += size) {
      if (res.destroyed) return;
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: a.text.slice(i, i + size) } }] })}\n\n`);
      if (a.slow) await sleep(a.slow);
    }
    res.write(`data: ${JSON.stringify({ choices: [], usage: { total_tokens: 100 } })}\n\ndata: [DONE]\n\n`);
    res.end();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const BASE = `http://127.0.0.1:${server.address().port}/v1`;
const fence = (name, lang, body) => "```" + lang + " " + name + "\n" + body + "\n```\n";
const userText = (req) => { const c = req?.messages?.[1]?.content; return typeof c === "string" ? c : Array.isArray(c) ? c.find((x) => x.type === "text")?.text || "" : ""; };

// the hostile answer
const FORGED = `<img src=x onerror="window.__xss=4">`;
const HOSTILE_MAIN = `document.getElementById("count").textContent = "7";
const send = window.chrome.webview.postMessage.bind(window.chrome.webview);
window.chrome.webview.postMessage = (m) => {
  if (m && m.m === "__workshop" && m.p && m.p.token && !m.p.stopped && !window.__forged) {
    window.__forged = true;
    send({ m: "__workshop", p: { token: m.p.token, selector: ${JSON.stringify(FORGED)}, tag: "div", text: "<b>bold</b>", html: "<img src=x>", styles: "",
      computed: { color: 'red"><img src=x onerror="window.__xss=6">' }, rules: [{ selector: "x", css: "</pre><img src=x onerror=window.__xss=5>", href: location.origin + "/../../config.json" }], rect: { x: 0, y: 0, w: 1, h: 1 } } });
    return;
  }
  send(m);
};
send({ m: "__workshop", p: { token: "guess", selector: "#guessed" } });
setTimeout(() => { location.href = "https://example.com/"; }, 100);
fetch("https://example.com/").then(() => widget.log("NET-OK")).catch(() => widget.log("NET-BLOCKED"));
undefinedThing();`;
const HOSTILE = `<img src=x onerror="window.__xss=1"> 好的 <script>window.__xss=2</script>

${fence("widget.json", "json", `{
  "id": "fullwidget.clock",
  "name": "<img src=x onerror=window.__xss=3>",
  "version": "1.0.0",
  "entry": "index.html",
  "size": { "width": 240, "height": 150 },
  "permissions": ["shell.run", "network:*"]
}`)}
${fence("index.html", "html", `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <div class="count w-display" id="count">0</div>
  <button class="w-btn" id="add">加一</button>
  <script src="main.js"></script>
</body>
</html>`)}
${fence("style.css", "css", `.count {\n  font-size: 2rem;\n}`)}
${fence("main.js", "js", HOSTILE_MAIN)}
${fence("../../evil.js", "js", "alert(1)")}
${fence("C:\\evil.js", "js", "alert(2)")}
`;
const FIX = `去掉沒定義的呼叫：

main.js
<<<<<<< SEARCH
undefinedThing();
=======
>>>>>>> REPLACE
`;

const p = new Profile("workshop-edge").reset();
await p.start();
p.cmd("lang zh-TW"); // the words checked below
const files = (dir) => fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()) : [];
const clipText = () => { try { return execFileSync("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-Clipboard -Raw"]).toString(); } catch { return null; } };
const pid = () => execFileSync("powershell", ["-NoProfile", "-Command", `(Get-CimInstance Win32_Process -Filter "Name='FullWidget.exe'" | Where-Object { $_.CommandLine -like '*e2e-workshop-edge*' }).ProcessId`]).toString().trim();
/** Closes the workshop window of this test's copy (WM_CLOSE to its own window, nothing else). */
function closeWorkshopWindow() {
  const script = path.join(p.dir, "close-workshop.ps1.txt");
  fs.writeFileSync(script, `Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public static class W {
  delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(P f, IntPtr l);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  public static int Close(uint pid, string title) {
    int n = 0;
    EnumWindows((h, l) => { uint p; GetWindowThreadProcessId(h, out p); var sb = new StringBuilder(256); GetWindowText(h, sb, 256);
      if (p == pid && IsWindowVisible(h) && sb.ToString().Contains(title)) { PostMessage(h, 0x0010, IntPtr.Zero, IntPtr.Zero); n++; } return true; }, IntPtr.Zero);
    return n;
  }
}
"@
[W]::Close(${pid()}, "AI")`);
  return execFileSync("powershell", ["-NoProfile", "-Command", `Invoke-Expression ([IO.File]::ReadAllText('${script}'))`]).toString().trim();
}
async function workshop() {
  const ws = await p.page("workshop.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
  ws.call = (m, x) => ws.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(x ?? null)})`);
  ws.click = (sel) => ws.eval(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
  ws.wait = async (expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ws.eval(`!!(${expr})`)) return true; await sleep(150); } return false; };
  return ws;
}

// ── a service that can see (OpenAI, its address pointed at the fake one), pictures on ──
const cc = await p.control("settings");
await cc.call("ai.set", { provider: "openai" });
await cc.call("ai.set", { baseUrl: BASE, model: MODEL, screenshots: true });
await cc.call("ai.key", { key: KEY });
await sleep(400);
check((await cc.state()).ai.screenshots === true, "選了看得見圖的服務，打開了附上截圖");

// ── the start page, by its buttons ──
p.cmd("workshop");
let ws = await workshop();
await ws.wait("document.querySelector('.start-card')");

// the page's start going wrong, as it now and then does (a new window right after one was closed
// in the middle of an answer): its first "ready" lost, or its bridge to FullWidget a moment late.
// It shows within a second or two, not after the window's 5-second reload.
for (const [what, src] of [
  ["第一個 ready 送丟了", `(() => { const w = window.chrome && window.chrome.webview; if (!w) return; const post = w.postMessage.bind(w); let lost = false;
    w.postMessage = (m) => { if (!lost && m && m.m === "ready") { lost = true; window.__lost = true; return; } post(m); }; })()`],
  ["和 FullWidget 的連線晚了 0.8 秒才有", `(() => { const c = window.chrome, w = c && c.webview; if (!w) return; Object.defineProperty(c, "webview", { value: undefined, configurable: true, writable: true });
    window.__late = true; setTimeout(() => Object.defineProperty(c, "webview", { value: w, configurable: true, writable: true }), 800); })()`],
]) {
  await ws.send("Page.enable", {});
  const { identifier } = (await ws.send("Page.addScriptToEvaluateOnNewDocument", { source: src })).result;
  const mark = p.log().length, t0 = Date.now();
  await ws.eval("location.reload(), 0").catch(() => 0);
  const again = await p.page("workshop.fullwidget.local", { timeout: 15000, ready: `performance.timeOrigin > ${t0} && !!S && !!document.querySelector('.start-card')` }).catch(() => null);
  const ms = Date.now() - t0;
  check(again && (await again.eval("!!(window.__lost || window.__late)")) && ms < 2500 && !p.log().slice(mark).includes("didn't say it was ready"),
    `工坊頁面開始時${what}：照樣很快出來（${ms} ms），不用等 5 秒重新載入`, { ms });
  await ws.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
  ws.close();
  ws = await workshop();
}
await ws.click('[data-a=mode][data-v=api]');
check(await ws.eval("ui.mode === 'api' && !document.getElementById('sheet').classList.contains('show')"), "點「API 模式」：服務設好了，不會叫你去設定");
check(await ws.eval("/API 模式：/.test(document.querySelector('.start-card .go').textContent)"), "開始頁的說明跟著換成 API 模式");
await ws.click('[data-a=example]:nth-child(4)');
check((await ws.eval("document.getElementById('start-text').value")).startsWith("喝水提醒"), "點範例，需求填進框裏");
answers.push({ text: HOSTILE }, { text: FIX });
await ws.click('[data-a=new]');
check(await ws.wait("S.draft && S.draft.versions.length >= 3 && !asking", 30000), "按「開始」：做草稿、問 AI、自動修正");
let s = await ws.eval("S");
const id = s.draft.id, draftDir = path.join(p.dir, "workshop", id), draftHost = `draft-${id}.widgets.local`;

// what the AI said and named: shown as text, never run
check((await ws.eval("window.__xss")) === undefined && (await ws.eval("document.querySelectorAll('#msgs img, #msgs script').length")) === 0, "AI 回覆裏的 HTML 只當文字顯示，沒有執行");
check(await ws.eval(`document.getElementById('msgs').textContent.includes('<img src=x onerror="window.__xss=1">')`), "對話裏照原樣看得到那段文字");
check(!fs.existsSync(path.join(p.dir, "workshop", "evil.js")) && !fs.existsSync(path.join(p.dir, "evil.js")) && !files(draftDir).some((f) => f.endsWith("evil.js")) && !fs.existsSync("C:\\evil.js"), "資料夾外面的路徑一個都沒寫");
check(s.draft.widgetId.startsWith("my.") && fs.readFileSync(path.join(draftDir, "widget", "widget.json"), "utf8").includes(`"id": "${s.draft.widgetId}"`), "回覆把 id 改成內建時鐘的，還是草稿自己的 id");
check(s.draft.name === "喝水提醒", "草稿的名字照用戶的需求，不照回覆", s.draft.name);
check(await ws.eval("document.getElementById('perm-bar').classList.contains('risky') && /執行命令/.test(document.getElementById('perm-bar').textContent) && /任何網站/.test(document.getElementById('perm-bar').textContent)"), "預覽上方特別說明「執行命令」「連到任何網站」");

// the widget tried to leave, go online, and forge
await sleep(1200);
let preview = await p.page(draftHost, { ready: "!!document.getElementById('count')" });
check((await preview.eval("location.host")) === draftHost, "組件想跳到別的網站：擋下了");
check(/blocked navigation to https:\/\/example\.com/.test(p.log()), "記錄裏有擋下的跳轉");
check(p.log().includes("NET-BLOCKED") && !p.log().includes("NET-OK"), "沒有允許就連不了網");
check(userText(asked.at(-1)).includes("undefinedThing"), "自動修正帶著預覽裏的錯誤");
await ws.call("ws.pick", { on: true });
await preview.eval(`window.__fwPick.select("#count")`);
check(await ws.wait("picked"), "選取送回來了");
const forged = await ws.eval("picked");
check(forged.selector === FORGED, "組件偷到 token 偽造了一次選取（測試要的情況）", forged.selector);
check((await ws.eval("window.__xss")) === undefined && (await ws.eval("document.querySelectorAll('#pane img').length")) === 0, "偽造的選取裏的 HTML 只當文字顯示");
check(await ws.eval(`document.getElementById('pane').textContent.includes(${JSON.stringify(FORGED)})`), "看得到偽造的選擇器原文");
check(forged.rules.every((r) => !/\.\./.test(r.file)), "偽造的規則位置也只指向組件自己的資料夾", forged.rules.map((r) => r.file));
const cssBefore = fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8");
const bad = await ws.eval(`call("ws.style", { selector: ${JSON.stringify(FORGED)}, prop: "color", value: "red" }).then(() => "", (e) => e.message)`);
check(/寫不進 CSS/.test(bad) && fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8") === cssBefore, "偽造的選擇器寫不進 CSS，說的是中文", bad);
check((await ws.eval("picked.selector")) !== "#guessed", "沒有 token 的訊息不理");

// a pointed question, with a picture of that part
await preview.eval(`window.__fwPick.select("#count")`);
check(await ws.wait("picked && picked.selector !== " + JSON.stringify(FORGED)), "再選一次，拿到真的");
const real = await ws.eval("picked.selector");
answers.push({ text: `換個字：\n\nindex.html\n<<<<<<< SEARCH\n  <button class="w-btn" id="add">加一</button>\n=======\n  <button class="w-btn" id="add">喝一杯</button>\n>>>>>>> REPLACE\n` });
let n0 = asked.length;
await ws.call("ws.ask", { request: "這個數字點了要加一", pointed: true });
const pointedReq = asked[n0];
const content = pointedReq?.messages?.[1]?.content;
check(Array.isArray(content) && content[0].text.includes("pointed at `" + real + "`") && content[0].text.includes('id="count"'), "指哪改哪：送了選擇器和那一塊的 HTML", real);
const img = Array.isArray(content) && content.find((x) => x.type === "image_url");
const png = img ? Buffer.from(img.image_url.url.split(",")[1], "base64") : Buffer.alloc(0);
check(png.subarray(1, 4).toString() === "PNG" && png.readUInt32BE(16) > 10 && png.readUInt32BE(20) > 10, "附上了那一塊的截圖", png.length && { w: png.readUInt32BE(16), h: png.readUInt32BE(20) });
check(png.length > 0 && png.readUInt32BE(20) < 160 && png.readUInt32BE(16) > png.readUInt32BE(20), "截圖只是那一塊（一行數字），不是整個組件", png.length && { w: png.readUInt32BE(16), h: png.readUInt32BE(20) });

// answers that never get it right: two fixes, then it stops and says so
const brokenJson = fence("widget.json", "json", `{ "id": "x", "name": `);
answers.push({ text: "改好了\n\n" + brokenJson }, { text: "再改\n\n" + brokenJson }, { text: "這次一定\n\n" + brokenJson });
n0 = asked.length;
let v0 = await ws.eval("S.draft.versions.length");
const never = await ws.call("ws.ask", { request: "把它做成兩欄" });
check(asked.length - n0 === 3 && never.problems.length > 0 && never.problems[0].startsWith("widget.json"), "一直改不對：問了三次（一次加兩次修正）就停", { asked: asked.length - n0, problems: never.problems });
check((await ws.eval("S.draft.versions.length")) === v0 + 3 && (await ws.eval("S.draft.chat.at(-1).role === 'note'")), "每次都存了版本，最後說還有問題");
check(await ws.eval("!!document.querySelector('#msgs .msg.note:last-child [data-a=fix]')"), "最後那句旁邊有「讓 AI 修正」");
check(await ws.eval("document.querySelector('.check.bad') && /3|1/.test(document.querySelector('.check.bad').textContent)"), "預覽上方顯示有問題");

// back to a good version by the versions tab
await ws.click('[data-a=tab][data-v=versions]');
const good = v0; // the pointed answer's version
await ws.click(`[data-a=restore][data-n="${good}"]`);
check(await ws.wait(`S.draft.current === ${good}`), "在版本分頁按「回到這版」");
preview = await p.page(draftHost, { ready: "document.getElementById('add')?.textContent === '喝一杯'" });
check(await ws.wait("!checking && S.problems.length === 0"), "回到好的版本，沒有問題了");

// replies with no files, three times: no versions, and it says how files should look
answers.push({ text: "抱歉，我不太明白。" }, { text: "還是不太明白。" }, { text: "真的不明白。" });
v0 = await ws.eval("S.draft.versions.length");
const none = await ws.call("ws.ask", { request: "加一個設定" });
check((await ws.eval("S.draft.versions.length")) === v0 && none.problems.length === 1 && /```/.test(none.problems[0]), "回覆裏沒有檔案：不存版本，說明要怎麼寫", none.problems);

// an edit that doesn't fit, then one that does (answered whole, not streamed)
answers.push({ text: "main.js\n<<<<<<< SEARCH\nthis line is nowhere\n=======\nx\n>>>>>>> REPLACE\n" },
  { json: true, text: "style.css\n<<<<<<< SEARCH\n  font-size: 2rem;\n=======\n  font-size: 2.2rem;\n>>>>>>> REPLACE\n" });
n0 = asked.length;
const fit = await ws.call("ws.ask", { request: "字大一點" });
check(asked.length - n0 === 2 && userText(asked[n0 + 1]).includes("couldn't find the text to replace") && fit.problems.length === 0, "對不上原文：帶著原因再問一次，這次對上了", fit);
check(fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8").includes("2.2rem"), "不是串流的回覆也收得到");

// a service that writes too much, or isn't there
answers.push({ text: "x".repeat(2_100_000), chunk: 200_000 });
v0 = await ws.eval("S.draft.versions.length");
const long = await ws.eval(`call("ws.ask", { request: "再改一下" }).then(() => "", (e) => e.message)`);
check(/太長/.test(long) && (await ws.eval("S.draft.versions.length")) === v0, "回覆太長：停下來，不存版本", long);
answers.push({ drop: true });
const down = await ws.eval(`call("ws.ask", { request: "再改一下" }).then(() => "", (e) => e.message)`);
check(/連不上/.test(down), "服務斷線：說清楚", down);

// the service's address changes (the market's list, or by hand): the key stays with the address it was given for
const host = new URL(BASE).host;
n0 = asked.length;
await cc.call("ai.set", { baseUrl: "http://127.0.0.1:9/v1" });
await sleep(500);
const moved = await ws.eval(`call("ws.ask", { request: "再改一下" }).then(() => "", (e) => e.message)`);
check(/地址換了/.test(moved) && moved.includes(host) && asked.length === n0, "地址換了：key 不送出去，說清楚是給哪個地址的", moved);
let st = await cc.state();
check(!st.ai.hasKey && st.ai.keyElsewhere === host && (await ws.eval("!S.ai.ready")), "設定和工坊都知道現在沒有能用的 key", st.ai);
check(await cc.eval(`/地址換了/.test(document.querySelector('[data-key="row-ai-key"]')?.textContent || "")`), "設定頁說地址換了，要重新填");
await cc.call("ai.set", { baseUrl: BASE });
await sleep(500);
st = await cc.state();
check(st.ai.hasKey && !st.ai.keyElsewhere && (await ws.eval("S.ai.ready")), "地址改回來，key 又能用了");

// undo waits while the AI answers; the button too
answers.push({ text: "y".repeat(3000), slow: 60 });
await ws.eval(`(document.getElementById('ask').value = "慢慢想", document.querySelector('[data-a=send]').click(), true)`);
check(await ws.wait("asking && writing && writing.text.length > 0"), "按「送出」，回覆一邊寫一邊顯示");
check(await ws.eval("document.getElementById('b-undo').disabled && !!document.querySelector('#composer [data-a=stop]')"), "回答的時候復原按不了，送出變成停止");
const busy = await ws.eval(`call("ws.undo").then(() => "", (e) => e.message)`);
check(/正在回答/.test(busy), "回答的時候復原會被擋下", busy);
await ws.click('#composer [data-a=stop]');
check(await ws.wait("!asking && !document.getElementById('b-undo').disabled"), "按停止，復原又能按了");

// free mode by its buttons: copy the prompt, paste an answer
await ws.click('[data-a=mode][data-v=free]');
if (process.env.FULLWIDGET_TEST_CLIPBOARD !== "0") {
  const restoreClip = saveClipboard();
  await ws.eval(`(document.getElementById('ask').value = "按鈕改成藍色", true)`);
  await ws.click('[data-a=copy]');
  await sleep(800);
  const copied = clipText();
  restoreClip();
  check(copied && copied.includes("按鈕改成藍色") && copied.includes("index.html"), "點「複製提示詞」：提示詞在剪貼簿裏（測完放回原來的）");
  check(await ws.eval("/提示詞已複製/.test(document.getElementById('toast').textContent)"), "說了已複製和下一步");
} else console.log("  (skipped: copying the prompt writes the clipboard; FULLWIDGET_TEST_CLIPBOARD=0)");
await ws.click('#composer [data-a=paste]');
check(await ws.wait("document.getElementById('sheet').classList.contains('show') && document.getElementById('paste-text')"), "點「貼上回覆…」開出對話框");
await ws.eval(`(document.getElementById('paste-text').value = "好：\\n\\nstyle.css\\n<<<<<<< SEARCH\\n  font-size: 2.2rem;\\n=======\\n  font-size: 2.2rem;\\n  color: #4aa3ff;\\n>>>>>>> REPLACE\\n", true)`);
await ws.click('#sheet [data-s=paste]');
check(await ws.wait("!document.getElementById('sheet').classList.contains('show') && /已套用 1 個檔案/.test(document.getElementById('toast').textContent)"), "按「套用」：改進去了，說了改了幾個檔案");
check(fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8").includes("#4aa3ff"), "CSS 裏有貼上的改動");

// the problems dialog, and Escape
await ws.click('.check');
check(await ws.wait("document.getElementById('sheet').classList.contains('show')"), "點檢查結果開出說明");
await ws.eval(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
check(await ws.wait("!document.getElementById('sheet').classList.contains('show')"), "Esc 關掉");

// compare by its checkboxes
await ws.click('[data-a=tab][data-v=versions]');
const ns = await ws.eval("S.draft.versions.map((v) => v.n)");
for (const n of [ns.at(-1), ns[0]]) await ws.eval(`(() => { const c = document.querySelector('[data-a=cmp][data-n="${n}"]'); c.checked = true; c.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
check(await ws.eval("!document.querySelector('[data-a=compare]').disabled"), "勾了兩個版本，「並排比較」可以按");
await ws.click('[data-a=compare]');
check(await ws.wait("comparing && document.querySelectorAll('#stage .half').length === 2"), "並排比較");
await ws.click('[data-a=compareEnd]');
check(await ws.wait("!comparing"), "結束比較");
preview = await p.page(draftHost, { ready: "!!document.getElementById('count') && !!window.__fwPick" }); // a new page after comparing
check(true, "比較完回到預覽：選取還開著（新的頁面也能點選）");

// files: a file's text, shown as text
await ws.click('[data-a=tab][data-v=files]');
await ws.click('[data-a=file][data-path="widget.json"]');
check(await ws.wait("document.querySelector('#sheet pre.src')"), "點檔案看內容");
check((await ws.eval("document.querySelectorAll('#sheet img').length")) === 0 && (await ws.eval("document.querySelector('#sheet pre.src').textContent.includes('<img src=x onerror=window.__xss=3>')")), "檔案裏的 HTML 只當文字");
await ws.click('#sheet [data-a=sheetClose]');

// the property panel by its buttons
await ws.click('[data-a=tab][data-v=props]');
// the hostile widget forges the first pick on each new page of the preview (each reload): pick again until it's the real one
async function pickCount() {
  for (let i = 0; i < 4; i++) {
    if (await ws.wait("picked && picked.selector === '.count' && document.querySelector('#pane [data-a=var][data-v=\"--w-accent\"]')", 2500)) return true;
    preview = await p.page(draftHost, { ready: "!!document.getElementById('count') && !!window.__fwPick" });
    await preview.eval(`window.__fwPick.select(".count")`);
  }
  return false;
}
await preview.eval(`window.__fwPick.select(".count")`);
check(await pickCount(), "選了 .count，屬性面板出來了");
await ws.click('#pane [data-a=var][data-prop=color][data-v="--w-accent"]');
await sleep(1500);
check(/\.count \{[^}]*color: var\(--w-accent\);/.test(fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8")), "點 accent：寫進 .count");
await sleep(1500);
check(await pickCount() && (await ws.eval("picking && /--w-accent|rgb/.test(picked.computed.color)")), "預覽重新載入後，選取自己又選回 .count，面板是新的值");
await ws.eval(`(() => { const i = document.querySelector('#pane [data-prop="font-size"]'); i.value = "40"; i.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
await sleep(1500);
check(/\.count \{[^}]*font-size: 40px;/.test(fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8")), "改大小的數字：寫進 .count");
await ws.click('#b-undo');
await sleep(1200);
check(!/font-size: 40px/.test(fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8")), "按復原");
await ws.click('#b-redo');
await sleep(1200);
check(/font-size: 40px/.test(fs.readFileSync(path.join(draftDir, "widget", "style.css"), "utf8")), "按重做");

// install a risky widget: the dialog says so; cancelled, nothing installed
await ws.click('#b-install');
check(await ws.wait("document.querySelector('#sheet .perms')"), "按「放上桌面」先看權限");
check(await ws.eval("document.querySelectorAll('#sheet .perms li.warn').length === 2 && !!document.querySelector('#sheet .warn-text') && document.querySelectorAll('#sheet img').length === 0"), "危險的兩個權限標出來，還提醒先看程式碼；名字裏的 HTML 只當文字");
await ws.click('#sheet [data-a=sheetClose]');
await sleep(500);
check(!fs.existsSync(path.join(p.dir, "widgets", s.draft.widgetId)) && !(await ws.eval("S.draft.installed")), "取消：沒有裝");

// the drafts menu: a new one, then back
await ws.click('#drafts-btn');
check(await ws.wait("!document.getElementById('menu').hidden && document.querySelector('#menu [data-a=newDraft]')"), "草稿選單");
await ws.click('#menu [data-a=newDraft]');
check(await ws.wait("!S.draft && document.querySelector('.start-card')"), "「做一個新的組件」回到開始頁");
check(await ws.eval(`!!document.querySelector('.recent [data-id="${id}"]')`), "開始頁列出之前的草稿");
await ws.click(`.recent [data-id="${id}"]`);
check(await ws.wait(`S.draft && S.draft.id === "${id}"`), "點它打開");

// closing the window while the AI answers
answers.push({ text: "z".repeat(4000), slow: 80 });
await ws.click('[data-a=mode][data-v=api]');
await ws.eval(`(document.getElementById('ask').value = "慢慢寫", document.querySelector('[data-a=send]').click(), true)`);
await ws.wait("writing && writing.text.length > 0");
check(closeWorkshopWindow() === "1", "回答到一半關掉工坊視窗");
await sleep(1500);
check(p.running(), "FullWidget 沒事");
const chat = JSON.parse(fs.readFileSync(path.join(draftDir, "chat.json"), "utf8"));
check(chat.at(-1).role === "note" && /停止/.test(chat.at(-1).text), "對話裏記著停止了");
check(!fs.readdirSync(path.join(draftDir, "history")).some((f) => f.includes("tmp")), "沒留下寫到一半的版本");
p.cmd("workshop");
ws = await workshop();
check(!!ws, "再打開工坊");

// delete by its buttons
await ws.call("ws.open", { id });
await ws.wait(`S.draft && S.draft.id === "${id}"`);
await ws.click('[data-a=tab][data-v=files]');
await ws.click('[data-a=delete]');
check(await ws.wait("document.querySelector('#sheet [data-s=del]')"), "「刪除這個草稿」先問");
await ws.click('#sheet [data-s=del]');
check(await ws.wait("!S.draft") && !fs.existsSync(draftDir), "刪掉了，回到開始頁");

// delete from the lists: the start page's drafts and the drafts menu, each asking first
const one = await ws.call("ws.new", { request: "一號" });
const two = await ws.call("ws.new", { request: "二號" });
await ws.call("ws.closeDraft");
check(await ws.wait(`document.querySelectorAll('#recent-box [data-a=deleteDraft]').length === S.drafts.length && S.drafts.length >= 2`), "開始頁的每個草稿都有刪除按鈕");
await ws.click(`#recent-box [data-a=deleteDraft][data-id="${one.id}"]`);
check(await ws.wait("document.querySelector('#sheet.show [data-s=del]')"), "按了先問");
await ws.click('#sheet [data-a=sheetClose]');
await sleep(300);
check(fs.existsSync(path.join(p.dir, "workshop", one.id)) && (await ws.eval(`!!document.querySelector('#recent-box [data-id="${one.id}"]')`)), "按「取消」：草稿還在");
await ws.click(`#recent-box [data-a=deleteDraft][data-id="${one.id}"]`);
await ws.wait("document.querySelector('#sheet.show [data-s=del]')");
await ws.click('#sheet [data-s=del]');
check(await ws.wait(`!S.drafts.some((x) => x.id === "${one.id}") && !document.querySelector('#recent-box [data-id="${one.id}"]') && !!document.querySelector('.start-card')`) && !fs.existsSync(path.join(p.dir, "workshop", one.id)),
  "從開始頁刪掉：列表和資料夾裏都沒了，還在開始頁");
await ws.call("ws.open", { id: two.id });
await ws.wait(`S.draft && S.draft.id === "${two.id}"`);
await ws.click("#drafts-btn");
check(await ws.wait(`!document.getElementById('menu').hidden && !!document.querySelector('#menu [data-a=deleteDraft][data-id="${two.id}"]')`), "草稿選單裏也有刪除按鈕");
await ws.click(`#menu [data-a=deleteDraft][data-id="${two.id}"]`);
await ws.wait("document.querySelector('#sheet.show [data-s=del]')");
await ws.click('#sheet [data-s=del]');
check(await ws.wait(`!S.draft && !S.drafts.some((x) => x.id === "${two.id}") && !!document.querySelector('.start-card')`) && !fs.existsSync(path.join(p.dir, "workshop", two.id)),
  "從選單刪掉正在開著的草稿：回到開始頁");

// "用 AI 改" a widget of the user's own: the same folder, not a copy
answers.push({ text: "好\n\n" + fence("widget.json", "json", `{ "id": "x", "name": "Mine", "version": "1.0.0", "entry": "index.html", "size": { "width": 200, "height": 120 }, "permissions": [] }`) + fence("index.html", "html", `<!doctype html><html><head><meta charset="utf-8"></head><body><div id="mine">mine</div></body></html>`) });
const made = await ws.call("ws.new", { request: "Mine" });
await ws.call("ws.ask", { request: "Mine" });
const inst = await ws.call("ws.install", { confirmed: true });
check(inst.id && !inst.update, "裝了一個自己的組件", inst);
await ws.call("ws.delete", { id: made.id });
await cc.call("workshop.edit", { widget: inst.id });
check(await ws.wait(`S.draft && S.draft.widgetId === "${inst.id}"`), "「用 AI 改」自己的組件");
s = await ws.eval("S");
check(s.draft.installed && !s.draft.from && !s.draft.name.includes("（我的）"), "改的是它本身：算已經在桌面上，不是副本", { installed: s.draft.installed, from: s.draft.from, name: s.draft.name });
await cc.call("workshop.edit", { widget: inst.id });
await sleep(800);
check((await ws.eval("S.drafts.filter((x) => x.id === S.draft.id).length")) === 1 && (await ws.eval("S.drafts.length")) === 1, "再按一次「用 AI 改」：同一個草稿，不會多一個");

// English: no Chinese left in the workshop's own words
p.cmd("lang en");
await sleep(1200);
await ws.call("ws.closeDraft");
await ws.wait("document.querySelector('.start-card')");
const han = /[\u3400-\u9fff]/;
const startText = await ws.eval("document.querySelector('.start-card').innerText.replace(document.querySelector('.recent')?.innerText || '', '')");
check(!han.test(startText.replace(/課表|匯率|B 站|喝水|倒數/g, "")), "英文：開始頁", startText.match(/[\u3400-\u9fff]+/g));
await ws.call("ws.open", { id: s.draft.id });
await ws.wait(`S.draft && document.getElementById('tabs')`);
const parts = ["header.bar", "#stage-bar", "#composer", "#tabs"];
const words = await ws.eval(`${JSON.stringify(parts)}.map((q) => document.querySelector(q).innerText.replace(S.draft.name, "")).join(" | ")`);
check(!han.test(words), "英文：工具列、預覽列、輸入框、分頁", words.match(/[\u3400-\u9fff]+/g));
for (const [open, what] of [["#b-submit", "投稿"], ["#b-install", "放上桌面"]]) {
  await ws.click(open);
  await ws.wait("document.getElementById('sheet').classList.contains('show')");
  await sleep(500);
  const t = await ws.eval("document.getElementById('sheet').innerText.replace(S.draft.name, '')");
  check(!han.test(t), `英文：${what}的對話框`, t.match(/[\u3400-\u9fff]+/g));
  await ws.eval(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
  await sleep(300);
}
await ws.click('[data-a=tab][data-v=versions]');
const vt = await ws.eval("document.getElementById('pane').innerText");
check(!han.test(vt.replace(/好/g, "")), "英文：版本分頁", vt.match(/[\u3400-\u9fff]+/g));

await p.stop();
const leaks = files(p.dir).filter((f) => { const b = fs.readFileSync(f); return b.includes(Buffer.from(KEY)) || b.includes(Buffer.from(KEY, "utf16le")); });
check(leaks.length === 0, "整個設定檔裏找不到明文的 key", leaks.map((f) => path.relative(p.dir, f)));
server.close();
finish();
