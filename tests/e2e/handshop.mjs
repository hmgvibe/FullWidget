// The workshop by hand (人工工坊, 2.0): opened from the control center's sidebar; a widget written
// in the code editor (each pause goes into the folder and the preview loads it again, a longer one
// or Ctrl+S keeps a version), the property panel and the 組件 tab writing into the same files, files
// added and taken away, put on the desktop, a draft taken by the AI workshop, "手工改" on a built-in;
// then a desk arranged on the picture of the screen without the desktop changing (clicked and dragged
// in from the library, dragged, resized and lined up on the stage, the keyboard, the side panel),
// looked at over the screen, applied as a new layout and switched back, and one started from the
// desktop as it is.
//
//   node tests/e2e/handshop.mjs
import fs from "node:fs";
import path from "node:path";
import { Profile, ROOT, check, connect, finish, sleep, widgetHost } from "./lib.mjs";

const until = async (what, fn, timeout = 15000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(200); }
  throw new Error("timed out: " + what);
};

// ── a test profile, its wallpaper a photo of ours (not the PC's) ──
const p = new Profile("handshop", { port: 9343 }).reset();
fs.mkdirSync(p.dir, { recursive: true });
const wallPic = path.join(p.dir, "wall.jpg");
fs.copyFileSync(path.join(ROOT, "build", "preview-photos", "3-green-hills.jpg"), wallPic);
const wallState = path.join(p.dir, "wallpaper-state.json");
fs.writeFileSync(wallState, JSON.stringify({ screens: {}, fit: "fill" }));
await p.start({ FULLWIDGET_TEST_WALLPAPER: wallState });

const cc = await p.control("mine");
await cc.call("app.language", { lang: "zh-TW" });
const screens = await cc.eval(`call("desk.exportInfo", {}).then((r) => r.screens.map((s) => s.id))`);
fs.writeFileSync(wallState, JSON.stringify({ screens: Object.fromEntries(screens.map((s) => [s, wallPic])), fit: "fill" }));
await sleep(400);
const before = (await cc.state()).instances.filter((i) => !i.off);

// a press of the mouse where the element is (DevTools input events, the way a real one goes)
const at = (pg, sel) => pg.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "nearest" }); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
const press = async (pg, x, y) => {
  await pg.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
  await pg.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: 1 });
  await sleep(40);
  await pg.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: 1 });
};
const mouse = async (pg, sel) => {
  const a = await at(pg, sel);
  if (!a) throw new Error("nothing to press: " + sel);
  await press(pg, a.x, a.y);
};
/** A drag from a to b in steps; before() runs while the button is still down. */
const drag = async (pg, a, b, { steps = 6, modifiers = 0, whileDown } = {}) => {
  await pg.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: a.x, y: a.y });
  await pg.send("Input.dispatchMouseEvent", { type: "mousePressed", x: a.x, y: a.y, button: "left", buttons: 1, clickCount: 1, modifiers });
  for (let i = 1; i <= steps; i++) {
    await sleep(35);
    await pg.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: a.x + (b.x - a.x) * i / steps, y: a.y + (b.y - a.y) * i / steps, button: "left", buttons: 1, modifiers });
  }
  await sleep(120);
  const seen = whileDown ? await whileDown() : null;
  await pg.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: b.x, y: b.y, button: "left", buttons: 0, clickCount: 1, modifiers });
  await sleep(150);
  return seen;
};
const key = async (pg, k, code, vk, modifiers = 0) => {
  await pg.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers });
  await pg.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers });
};
const enter = async (pg) => {
  await pg.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r", unmodifiedText: "\r" });
  await pg.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
};

// ── the sidebar: 人工工坊 under AI 工坊 ──
check(await cc.eval(`(() => { const ai = document.querySelector('.nav-ai'), h = document.querySelector('.nav-hand'); return !!ai && !!h && !!(ai.compareDocumentPosition(h) & Node.DOCUMENT_POSITION_FOLLOWING) && h.innerText.includes('人工工坊'); })()`),
  "側欄 AI 工坊下面有「人工工坊」");
await mouse(cc, ".nav-hand");
const HAND = "workshop.fullwidget.local/index.html?hand=1";
let ws = await p.page(HAND, { ready: "typeof call === 'function' && !!S && HAND && !!document.querySelector('.start-card')" });
const call = (pg, m, params) => pg.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
await sleep(300);
check(await ws.eval(`document.getElementById('mode').hidden && !!document.getElementById('hand-name') && document.querySelector('.start-card h1').textContent === '寫一個組件'`),
  "打開的是人工工坊：寫一個組件，沒有 AI 的模式");

// ── a widget, written by hand ──
await ws.eval(`document.getElementById('hand-name').focus()`);
await ws.insertText("Water Log");
await mouse(ws, '[data-a="h-new"]');
let s = await until("the draft", async () => { const x = await ws.eval("S"); return x.draft && x.draft.widgetId ? x : null; });
const id = s.draft.id, widgetId = s.draft.widgetId, dir = path.join(p.dir, "workshop", id, "widget");
check(widgetId === "my.water-log" && s.draft.name === "Water Log", "新的組件：名字和 id", { widgetId, name: s.draft.name });
await until("the editor", () => ws.eval(`!!document.getElementById('code-ta') && E.open === 'index.html' && document.getElementById('code-ta').value.includes('<body>')`));
const tabs = await ws.eval(`[...document.querySelectorAll('#ftabs .ftab')].map((t) => ({ p: t.querySelector('[data-a=h-file]').dataset.path, x: !!t.querySelector('.x') }))`);
check(tabs.slice(0, 4).map((t) => t.p).join() === "index.html,style.css,main.js,widget.json", "檔案照寫的順序：頁面、樣式、程式、widget.json", tabs.map((t) => t.p));
check(!tabs.find((t) => t.p === "index.html").x && !tabs.find((t) => t.p === "widget.json").x && tabs.find((t) => t.p === "style.css").x, "頁面和 widget.json 刪不了，其他的可以");
check(await ws.eval(`document.querySelectorAll('#hl .t-t').length > 5 && document.querySelectorAll('#hl .t-a').length > 0 && document.getElementById('gutter').textContent.split('\\n').length === document.getElementById('code-ta').value.split('\\n').length`),
  "HTML 上了顏色，旁邊有行號");
const draftHost = `draft-${id}.widgets.local`;
await p.page(draftHost, { ready: "!!document.getElementById('time')" });

// typed into style.css: in the folder after a pause, the preview loads it again
await mouse(ws, '[data-a="h-file"][data-path="style.css"]');
await ws.eval(`(() => { const ta = document.getElementById('code-ta'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); })()`);
await ws.insertText("\n.time {\n  color: rgb(255, 0, 128);\n}\n");
check(await ws.eval(`E.dirty.has('style.css') && document.querySelector('.ftab.on').classList.contains('dirty') && /寫入中/.test(document.getElementById('ed-status').textContent)`),
  "打字時：分頁標著沒寫入，下面說寫入中");
check(await ws.eval(`[...document.querySelectorAll('#hl .t-p')].some((e) => e.textContent === 'color') && [...document.querySelectorAll('#hl .t-l')].some((e) => e.textContent.trim() === '.time')`), "CSS 也上了顏色");
await until("written", async () => fs.readFileSync(path.join(dir, "style.css"), "utf8").includes("rgb(255, 0, 128)"), 5000);
check(true, "停一下就寫進資料夾");
let preview = await p.page(draftHost, { ready: "getComputedStyle(document.getElementById('time')).color === 'rgb(255, 0, 128)'" });
check(!!preview, "預覽馬上換成新的樣子");
check((await ws.eval("S.draft.versions.length")) === 1, "還沒存成版本");
s = await until("a version", async () => { const x = await ws.eval("S"); return x.draft.versions.length === 2 ? x : null; }, 8000);
check(s.draft.versions[0].kind === "hand" && s.draft.versions[0].note === "style.css", "再停久一點就存成一個「手寫」的版本，記著改了哪個檔案", s.draft.versions[0]);
check(await ws.eval(`/已存成版本 2/.test(document.getElementById('ed-status').textContent) && !!document.querySelector('#tabs [data-a=tab][data-v=widget]')`), "下面說存成了版本 2；右邊有「組件」分頁", await ws.eval(`document.getElementById('ed-status').textContent`));

// the property panel writes into the same file, and the editor shows it
await call(ws, "ws.style", { selector: ".time", prop: "font-size", value: "3.2rem" });
await until("the editor follows", () => ws.eval(`E.open === 'style.css' && document.getElementById('code-ta').value.includes('3.2rem') && document.getElementById('code-ta').value.includes('rgb(255, 0, 128)')`));
check(true, "在屬性面板改的，編輯器裏跟著變");
await mouse(ws, "#b-undo");
await until("undone", () => ws.eval(`!document.getElementById('code-ta').value.includes('3.2rem') && document.getElementById('code-ta').value.includes('rgb(255, 0, 128)')`));
check(!fs.readFileSync(path.join(dir, "style.css"), "utf8").includes("3.2rem"), "復原回到手寫的那一版，編輯器也是");

// what's typed and not yet a version goes in first when the panel changes something
await ws.eval(`(() => { const ta = document.getElementById('code-ta'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); })()`);
await ws.insertText(".foot { opacity: 0.9; }\n");
await ws.eval(`picked = { selector: "body", file: "style.css" }; setStyle("padding", "20px")`);
s = await until("both", async () => { const x = await ws.eval("S"); return x.draft.versions.some((v) => v.kind === "edit" && v.note.startsWith("body")) ? x : null; });
const css = fs.readFileSync(path.join(dir, "style.css"), "utf8");
check(css.includes("opacity: 0.9") && css.includes("20px"), "沒停就去改屬性：打的字也留著", css.slice(-120));

// the 組件 tab: widget.json without writing JSON, its comments kept
await mouse(ws, '#tabs [data-a=tab][data-v=widget]');
await until("the tab", () => ws.eval(`!!document.querySelector('[data-h=width]')`));
const setH = (k, v) => ws.eval(`(() => { const e = document.querySelector('[data-h=${k}]'); e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('change', { bubbles: true })); e.blur(); return true; })()`);
await setH("width", "300");
await until("width", async () => (await ws.eval("S.draft.widget.width")) === 300);
await setH("name", "喝水紀錄");
await until("name", async () => (await ws.eval("S.draft.name")) === "喝水紀錄");
await mouse(ws, '[data-a="h-resizable"][data-v="no"]');
await until("fixed size", async () => (await ws.eval("S.draft.widget.resizable")) === false);
let manifest = fs.readFileSync(path.join(dir, "widget.json"), "utf8");
check(/"name": "喝水紀錄"/.test(manifest) && /"width": 300, "height": 150/.test(manifest) && /"resizable": false/.test(manifest) && manifest.includes("// 組件的說明檔") && manifest.includes('"settings": ['),
  "名字、寬度、不能調大小寫進了 widget.json，註解和其他的照舊", manifest.slice(0, 400));
check(await ws.eval(`!document.querySelector('[data-h=minWidth]') && document.querySelector('[data-a=h-resizable].on').dataset.v === 'no'`), "不能調大小：最小、最大不用填");
await p.page(draftHost, { ready: "innerWidth >= 290" });
check(true, "預覽照新的寬度");

// a file of its own: added, typed in with the editor's Enter, kept with Ctrl+S, deleted
await mouse(ws, '[data-a="h-addfile"]');
await until("the sheet", () => ws.eval(`document.activeElement && document.activeElement.id === 'new-file'`));
await ws.insertText("extra.js");
await mouse(ws, '#sheet [data-s="add"]');
await until("the new file", () => ws.eval(`E.open === 'extra.js' && document.getElementById('code-ta').value === '' && document.activeElement.id === 'code-ta'`));
check(fs.existsSync(path.join(dir, "extra.js")) && (await ws.eval("S.draft.versions[0].note")) === "＋ extra.js", "新檔案：在資料夾裏，算一個版本");
await ws.insertText("function go() {}");
await ws.eval(`(() => { const ta = document.getElementById('code-ta'); ta.setSelectionRange(ta.value.length - 1, ta.value.length - 1); })()`);
await enter(ws);
await ws.insertText("return 1;");
check((await ws.eval(`document.getElementById('code-ta').value`)) === "function go() {\n  return 1;\n}", "在 { 和 } 中間按 Enter：縮排好，} 到下一行", await ws.eval(`document.getElementById('code-ta').value`));
check(await ws.eval(`[...document.querySelectorAll('#hl .t-k')].some((e) => e.textContent === 'function') && [...document.querySelectorAll('#hl .t-k')].some((e) => e.textContent === 'return')`), "JavaScript 的關鍵字上了顏色");

// Ctrl+Z takes back a run of typing, not one character (the colours are drawn at every key, and
// Chromium's own undo then went a character at a time: a report on preview.6)
const taValue = () => ws.eval(`document.getElementById('code-ta').value`);
const typeKeys = async (text) => {
  for (const ch of text) {
    await ws.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, text: ch, windowsVirtualKeyCode: ch === " " ? 32 : ch.toUpperCase().charCodeAt(0) });
    await ws.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch, windowsVirtualKeyCode: ch === " " ? 32 : ch.toUpperCase().charCodeAt(0) });
    await sleep(50);
  }
};
await ws.eval(`(() => { const ta = document.getElementById('code-ta'); ta.setSelectionRange(ta.value.length, ta.value.length); })()`);
const typedFrom = await taValue();
await typeKeys("abc def");
check((await taValue()) === typedFrom + "abc def", "打了 abc def", await taValue());
await key(ws, "z", "KeyZ", 90, 2);
check((await taValue()) === typedFrom + "abc ", "Ctrl+Z 一次拿掉 def 整個字", JSON.stringify((await taValue()).slice(typedFrom.length)));
await key(ws, "z", "KeyZ", 90, 2);
await key(ws, "z", "KeyZ", 90, 2);
check((await taValue()) === typedFrom, "再兩次回到打字之前", JSON.stringify((await taValue()).slice(typedFrom.length)));
await key(ws, "y", "KeyY", 89, 2);
check((await taValue()) === typedFrom + "abc", "Ctrl+Y 做回來", JSON.stringify((await taValue()).slice(typedFrom.length)));
await key(ws, "z", "KeyZ", 90, 2);
check((await taValue()) === typedFrom, "（再拿掉）");
await until("written", async () => fs.readFileSync(path.join(dir, "extra.js"), "utf8") === typedFrom, 5000);
let n0 = await ws.eval("S.draft.versions.length");
await key(ws, "s", "KeyS", 83, 2);
await until("saved", () => ws.eval(`S.draft.versions.length === ${n0 + 1} && /已存成版本/.test(document.getElementById('toast').textContent)`), 5000);
check(fs.readFileSync(path.join(dir, "extra.js"), "utf8").includes("return 1;") && (await ws.eval("S.draft.versions[0].note")) === "extra.js", "Ctrl+S：馬上存成版本，說一聲");
await mouse(ws, '[data-a="h-rmfile"][data-path="extra.js"]');
await mouse(ws, '#sheet [data-s="del"]');
await until("deleted", () => ws.eval(`!('extra.js' in E.files) && !document.querySelector('[data-path="extra.js"]') && !!E.open`));
check(!fs.existsSync(path.join(dir, "extra.js")) && (await ws.eval("S.draft.versions[0].note")) === "－ extra.js", "刪掉檔案：從資料夾拿掉，算一個版本");
check(await ws.eval(`call("ws.removeFile", { path: "widget.json" }).then(() => false, () => true)`), "widget.json 不能刪");

// on the desktop
await mouse(ws, "#b-install");
await until("the sheet", () => ws.eval(`!!document.querySelector('#sheet [data-s=ok]')`));
await mouse(ws, "#sheet [data-s=ok]");
const onDesk = await p.page(widgetHost(widgetId), { ready: "getComputedStyle(document.getElementById('time')).color === 'rgb(255, 0, 128)'" });
check(!!onDesk && (await ws.eval(`/放上桌面了/.test(document.getElementById('toast').textContent)`)), "放上桌面：跑的是手寫的這個");
const cfg = await p.savedConfig();
check(cfg.instances.some((x) => x.widget === widgetId) && cfg.ownWidgets?.includes(widgetId), "它算用戶自己的組件");

// the AI workshop opens the same draft: it leaves this one
p.cmd("workshop");
const aiPage = await until("the AI workshop", async () => {
  const list = await (await fetch(`http://127.0.0.1:${p.port}/json/list`)).json();
  const t = list.find((x) => x.type === "page" && x.url.includes("workshop.fullwidget.local") && !x.url.includes("hand=1"));
  if (!t) return null;
  const pg = await connect(t.webSocketDebuggerUrl);
  if (await pg.eval("typeof call === 'function' && !!S")) return pg;
  pg.close();
  return null;
}, 20000);
await call(aiPage, "ws.open", { id });
await until("taken", () => ws.eval(`!S.draft && /另一個工坊/.test(document.getElementById('toast').textContent)`));
check((await aiPage.eval("S.draft && S.draft.id")) === id, "AI 工坊打開了這個草稿：人工工坊這邊放下它，說一聲");
await call(aiPage, "ws.closeDraft");
aiPage.close();

// 手工改 a built-in: a copy, in the editor
await cc.call("workshop.handEdit", { widget: "fullwidget.clock" });
s = await until("the copy", async () => { const x = await ws.eval("S"); return x.draft && x.draft.from === "fullwidget.clock" ? x : null; });
await until("its files", () => ws.eval(`'widget.json' in E.files && !!document.getElementById('code-ta').value`));
check(s.draft.widgetId === "my.clock", "「手工改」內建的時鐘：改的是它的副本", s.draft.widgetId);
await call(ws, "ws.delete", { id: s.draft.id });
await until("the start", () => ws.eval(`!S.draft && !!document.querySelector('.start-card')`));

// ── a desk, arranged by hand ──
await mouse(ws, '.start-card [data-a="what"][data-v="desk"]');
await until("the choices", () => ws.eval(`!!document.querySelector('[data-a="h-blank"]') && !!document.querySelector('[data-a="h-from"][data-v=""]')`));
check(await ws.eval(`document.querySelector('.start-card h1').textContent === '排一個桌面' && !document.querySelector('[data-a="h-continue"]')`), "排一個桌面：從空白開始，或從現在的桌面開始");
await mouse(ws, '[data-a="h-blank"]');
await until("the desk", () => ws.eval(`built === 'hdesk' && !!LIB && stageReady && !!A`), 20000);
const area = await ws.eval("A.area");
const libN = await ws.eval(`document.querySelectorAll('#lib-list .lib-item').length`);
check(libN >= 30 && (await ws.eval(`LIB.length`)) === libN, "左邊是裝好的組件", libN);
check(await ws.eval(`/^https:\\/\\/stage\\.fullwidget\\.local\\/workarea\\.png/.test(A.picture) && document.getElementById('b-submit').disabled && document.getElementById('b-install').disabled`), "螢幕的縮圖帶著桌布；還沒有組件時，看看和套用按不了");

// the stage is a frame of its own: looked into with an isolated world
const stage = async (expr) => {
  const tree = (await ws.send("Page.getFrameTree", {})).result.frameTree;
  const find = (n) => n.frame.url.startsWith("https://stage.fullwidget.local/") ? n.frame : (n.childFrames || []).map(find).find(Boolean);
  const fr = find(tree);
  if (!fr) throw new Error("no stage frame");
  const w = await ws.send("Page.createIsolatedWorld", { frameId: fr.id, worldName: "test" });
  const d = await ws.send("Runtime.evaluate", { expression: expr, contextId: w.result.executionContextId, returnByValue: true, awaitPromise: true });
  if (d.result.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || d.result.exceptionDetails.text);
  return d.result.result.value;
};
check(await stage(`getComputedStyle(document.getElementById('screen')).backgroundImage.includes('workarea.png') && !document.getElementById('empty').hidden`), "小螢幕上是桌布，說從左邊拖進來");

// clicked in: each to a free place along the right edge
for (const w of ["fullwidget.clock", "fullwidget.weather", "fullwidget.todo"]) { await mouse(ws, `.lib-item[data-w="${w}"]`); await sleep(150); }
let H = await ws.eval("H");
const apart = (cs) => cs.every((a, i) => cs.slice(i + 1).every((b) => a.x + a.w + 12 <= b.x + 0.5 || b.x + b.w + 12 <= a.x + 0.5 || a.y + a.h + 12 <= b.y + 0.5 || b.y + b.h + 12 <= a.y + 0.5));
const inside = (cs) => cs.every((c) => c.x >= 0 && c.y >= 0 && c.x + c.w <= area.w + 0.5 && c.y + c.h <= area.h + 0.5);
check(H.cards.length === 3 && apart(H.cards) && inside(H.cards) && H.cards.every((c) => Math.abs(c.x + c.w - (area.w - 12)) < 1), "點三下：三個組件排在右邊，彼此隔開", H.cards.map((c) => [c.widget, c.x, c.y, c.w, c.h]));
check(H.sel === H.cards[2].key && (await ws.eval(`!document.getElementById('b-submit').disabled && document.querySelectorAll('#pane .prow').length === 3 && document.querySelector('#pane .prow.hot').dataset.key === H.sel`)), "最後放的那個選中了，旁邊列著三個");
await until("running on the stage", () => stage(`document.querySelectorAll('#cards .card').length === 3 && [...document.querySelectorAll('#cards .card iframe')].length === 3 && document.getElementById('empty').hidden`));
await sleep(1500);
check(await stage(`[...document.querySelectorAll('#cards .card iframe')].every((f) => f.getBoundingClientRect().width > 20)`), "它們在小螢幕上跑起來了");
// what they read comes from FullWidget, as for the installed widget: the weather wasn't empty
// (a report: widgets that get information were blank here). It reads open-meteo.com: needs the internet.
const weatherText = () => stage(`(() => { const c = [...document.querySelectorAll('#cards .card')].find((e) => e.querySelector('.tag b').textContent.match(/天氣|天气|Weather/));
  const d = c && c.querySelector('iframe').contentDocument; return d && d.body ? d.body.innerText : ""; })()`);
check(await until("the weather", async () => /\d+\s*°/.test(await weatherText()), 20000).catch(() => false), "天氣在小螢幕上也有天氣", await weatherText());
const pc = await ws.eval(`call("ws.stageCall", { widget: "fullwidget.pcinfo", m: "system.info" }).then((r) => !!r && typeof r === "object", (e) => e.message)`);
check(pc === true, "電腦資訊讀得到這台電腦的", pc);
const refused = await ws.eval(`Promise.all([
  call("ws.stageCall", { widget: "fullwidget.clock", m: "system.info" }).then(() => "ok", (e) => e.message),
  call("ws.stageCall", { widget: "fullwidget.clock", m: "net.fetch", req: { url: "https://example.com/" } }).then(() => "ok", (e) => e.message),
  call("ws.stageCall", { widget: "fullwidget.launcher", m: "shell.run", req: {} }).then(() => "ok", (e) => e.message)])`);
check(refused.every((x) => x !== "ok"), "組件沒有的權限、只能在桌面上做的事，小螢幕上也不行", refused);

// where a point of the screen is on the page
const fr = await ws.eval(`document.getElementById('stage-frame').getBoundingClientRect().toJSON()`);
const fit = await ws.eval("fitInfo");
const onPage = (x, y) => ({ x: fr.x + fit.ox + x * fit.k, y: fr.y + fit.oy + y * fit.k });

// dragged near the left edge: it goes to one gap in, a line shows where
let todo = H.cards[2];
let a = onPage(todo.x + todo.w / 2, todo.y + todo.h / 2);
let b = onPage(18 + todo.w / 2, todo.y + todo.h / 2 + 40);
const lines = await drag(ws, a, b, { whileDown: () => stage(`document.querySelectorAll('#guides i.gx').length`) });
H = await ws.eval("H");
todo = H.cards.find((c) => c.key === todo.key);
check(todo.x === 12 && lines > 0, "拖到左邊附近：自動對齊到離邊一個間距，拖的時候有對齊線", { x: todo.x, lines });
check(await ws.eval(`document.querySelector('#pane [data-f=x]').value === '12' && H.sel === ${JSON.stringify(todo.key)}`), "旁邊的數字跟著變");
// with Ctrl: where it's let go
a = onPage(todo.x + todo.w / 2, todo.y + todo.h / 2);
b = onPage(todo.x + 12 + todo.w / 2, todo.y + todo.h / 2);
await drag(ws, a, b, { modifiers: 2 });
H = await ws.eval("H");
const ctrlX = H.cards.find((c) => c.key === todo.key).x;
check(Math.abs(ctrlX - 24) < 1.5, "按住 Ctrl 拖：放在哪就是哪，不對齊", ctrlX);

// 設定 → 組件間距: lined up that far apart instead (the settings page, saved, and the stage)
await cc.eval(`ui.page = "settings", render(), true`);
await until("the gap slider", () => cc.eval(`!!document.querySelector('input[data-k=snapGap]')`));
check(await cc.eval(`(() => { const r = document.querySelector('input[data-k=snapGap]'); return r.value === '12' && r.min === '0' && r.max === '40' && !document.querySelector('[data-act=reset][data-k=snapGap]') && r.closest('.row').innerText.includes('組件間距'); })()`),
  "設定頁有「組件間距」，預設 12，沒改過就沒有重設");
await cc.call("app.snapGap", { gap: 24 });
await until("saved", async () => p.config().snapGap === 24, 5000);
check((await cc.state()).snapGap === 24, "改成 24：存進設定");
await ws.eval(`loadScreen().then(() => { showOnStage(); return true; })`);
check(await ws.eval("A.gap") === 24, "人工工坊拿到新的間距");
H = await ws.eval("H");
todo = H.cards.find((c) => c.key === todo.key);
a = onPage(todo.x + todo.w / 2, todo.y + todo.h / 2);
b = onPage(34 + todo.w / 2, todo.y + todo.h / 2);
await drag(ws, a, b);
H = await ws.eval("H");
check(H.cards.find((c) => c.key === todo.key).x === 24, "拖到左邊附近：對齊到離邊 24", H.cards.find((c) => c.key === todo.key).x);
await until("the settings page again", () => cc.eval(`render(), !!document.querySelector('[data-act=reset][data-k=snapGap]')`));
check(await cc.eval(`document.querySelector('input[data-k=snapGap]').value === '24'`), "設定頁顯示 24，旁邊有重設");
await mouse(cc, "[data-act=reset][data-k=snapGap]");
await until("back to 12", async () => (await cc.state()).snapGap === 12, 5000);
check(true, "按重設：回到 12");
await ws.eval(`loadScreen().then(() => { showOnStage(); return true; })`);

// a corner pulled: bigger, as far as its widget lets it
let clock = H.cards[0];
await press(ws, ...Object.values(onPage(clock.x + clock.w / 2, clock.y + clock.h / 2)));
await until("picked", () => ws.eval(`H.sel === ${JSON.stringify(clock.key)}`));
await sleep(200);
a = onPage(clock.x + clock.w, clock.y + clock.h);
const w0 = clock.w;
await drag(ws, a, { x: a.x - 120 * fit.k, y: a.y + 60 * fit.k });
H = await ws.eval("H");
clock = H.cards.find((c) => c.key === clock.key);
check(Math.abs(clock.w - (w0 - 120)) < 3 && clock.h > 150 + 50, "拉右下角：變小變高", { w: clock.w, h: clock.h });
await drag(ws, onPage(clock.x + clock.w, clock.y + clock.h), onPage(clock.x + 2000, clock.y + clock.h));
H = await ws.eval("H");
clock = H.cards.find((c) => c.key === clock.key);
check(clock.w <= 900 && clock.x + clock.w <= area.w + 0.5, "拉不過組件的最大寬度和螢幕", clock.w);
await mouse(ws, '[data-a="h-size0"]');
H = await ws.eval("H");
clock = H.cards.find((c) => c.key === clock.key);
check(clock.w === 300 && clock.h === 150, "「回到預設」：組件原本的大小", [clock.w, clock.h]);

// dragged in from the library: where it's let go
const libAt = await at(ws, '.lib-item[data-w="fullwidget.notes"]');
const mid = onPage(area.w / 2, area.h / 2);
await drag(ws, libAt, mid, { steps: 10, whileDown: () => ws.eval(`!!document.querySelector('.drag-ghost.over')`) }).then((ghost) => check(ghost, "從組件庫拖出來：跟著游標一個組件大小的影子"));
H = await ws.eval("H");
const notes = H.cards.find((c) => c.widget === "fullwidget.notes");
check(notes && Math.abs(notes.x + notes.w / 2 - area.w / 2) < 3 && Math.abs(notes.y + notes.h / 2 - area.h / 2) < 3 && H.sel === notes.key, "放開的地方就是它的中間", notes);

// the keyboard on the stage
await press(ws, ...Object.values(onPage(notes.x + notes.w / 2, notes.y + notes.h / 2)));
await sleep(200);
await key(ws, "ArrowRight", "ArrowRight", 39, 8);
await key(ws, "ArrowUp", "ArrowUp", 38);
await sleep(250); // the stage tells the page by message
H = await ws.eval("H");
let n2 = H.cards.find((c) => c.key === notes.key);
check(n2.x === notes.x + 10 && n2.y === notes.y - 1, "方向鍵微調（Shift 一次 10）", [notes.x, notes.y, n2.x, n2.y]);
await key(ws, "Delete", "Delete", 46);
await until("removed", () => ws.eval(`H.cards.length === 3 && /移除了/.test(document.getElementById('toast').textContent)`));
await mouse(ws, "#toast .btn");
await until("back", () => ws.eval(`H.cards.length === 4 && H.sel === ${JSON.stringify(notes.key)}`));
check(true, "Delete 移除，「復原」拿回來");

// the side panel: numbers and lining up
const setF = (k, v) => ws.eval(`(() => { const e = document.querySelector('#pane [data-f=${k}]'); e.value = ${JSON.stringify(String(v))}; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
await setF("y", 40);
await mouse(ws, '[data-a="h-align"][data-v="right"]');
H = await ws.eval("H");
n2 = H.cards.find((c) => c.key === notes.key);
check(n2.y === 40 && Math.abs(n2.x - (area.w - 12 - n2.w)) < 0.2, "填 Y、按靠右", [n2.x, n2.y]);
await setF("x", -500);
H = await ws.eval("H");
check(H.cards.find((c) => c.key === notes.key).x === 0, "填到螢幕外：留在螢幕裏");
await mouse(ws, '[data-a="h-align"][data-v="hcenter"]');
await until("moved on the stage", async () => {
  const c = (await ws.eval("H")).cards.find((x) => x.key === notes.key);
  return stage(`(() => { const e = document.querySelector('#cards .card[data-key=${JSON.stringify(notes.key)}]'); return Math.abs(parseFloat(e.style.left) - ${c.x}) < 0.5 && e.classList.contains('sel'); })()`);
});
check(true, "改了數字，小螢幕上跟著動");

// its name and theme
await ws.eval(`(() => { const e = document.getElementById('hd-name'); e.focus(); e.select(); return true; })()`);
await ws.insertText("手排的桌面");
await key(ws, "Enter", "Enter", 13);
const themes = await ws.eval(`THEMES.map((t) => t.id)`);
const now = await ws.eval("H.theme.id");
const other = themes.find((t) => t !== now);
await ws.eval(`(() => { const e = document.getElementById('hd-theme'); e.value = ${JSON.stringify(other)}; e.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
H = await ws.eval("H");
check(H.name === "手排的桌面" && H.theme.id === other && (await ws.eval(`document.getElementById('d-name').textContent`)) === "手排的桌面", "名稱和主題", { name: H.name, theme: H.theme.id });
check((await cc.state()).instances.filter((i) => !i.off).length === before.length + 1, "排了這麼多，桌面上什麼都沒動");

// kept when the page loads again
await sleep(600);
const kept = JSON.stringify((await ws.eval("H")).cards.map((c) => [c.widget, c.x, c.y, c.w, c.h]));
await ws.eval("location.reload(), true");
ws.close();
ws = await p.page(HAND, { ready: "typeof call === 'function' && !!S && !!document.querySelector('.start-card')" });
await until("continue", () => ws.eval(`!!document.querySelector('[data-a="h-continue"]')`));
check(await ws.eval(`document.querySelector('[data-a="h-continue"]').textContent.includes('手排的桌面') && JSON.stringify(H.cards.map((c) => [c.widget, c.x, c.y, c.w, c.h])) === ${JSON.stringify(kept)}`), "關掉再開：「接著排」，組件都在原來的地方");
await mouse(ws, '[data-a="h-continue"]');
await until("the desk again", () => ws.eval(`built === 'hdesk' && stageReady && !!LIB`), 20000);
H = await ws.eval("H");

// ── looked at over the screen ──
let mark = p.log().length;
await mouse(ws, "#b-submit");
const over = await p.page("desk.fullwidget.local", { timeout: 20000, ready: `document.querySelectorAll('.card').length === ${H.cards.length} && !!document.querySelector('#bar [data-id=back]')` });
await p.waitLog(/Workshop: out of the way/, mark, 5000);
check(await over.eval(`document.querySelector('#bar [data-id=back]').textContent.includes('回到人工工坊')`), "蓋在螢幕上看：工坊讓開，上面是「回到人工工坊」");
await sleep(500);
const shown = await over.eval(`[...document.querySelectorAll('.card')].map((c) => [c.offsetLeft, c.offsetTop, c.offsetWidth, c.offsetHeight])`);
const want = H.cards.map((c) => [c.x, c.y, c.w, c.h]);
const same = (a1, b1) => a1.length === b1.length && a1.every((r) => b1.some((q) => r.every((v, i) => Math.abs(v - q[i]) <= 1.5)));
check(same(shown, want), "螢幕上的位置和大小，就是排的那樣", { shown, want });
if (H.cards.some((c) => c.widget === "fullwidget.weather")) {
  const texts = () => over.eval(`[...document.querySelectorAll('.card iframe')].map((f) => f.contentDocument && f.contentDocument.body ? f.contentDocument.body.innerText : "")`);
  check(await until("the weather", async () => (await texts()).some((x) => /\d+\s*°/.test(x)), 20000).catch(() => false), "蓋在螢幕上看時，天氣也有天氣", await texts());
}
await over.eval(`document.querySelector('#bar [data-id=back]').click(), true`);
await p.waitLog(/Workshop: back/, mark, 10000);
check(await ws.eval(`built === 'hdesk' && H.cards.length === ${H.cards.length}`), "回到人工工坊，接著排");

// ── applied: a new layout, the desktop as it was kept ──
const layoutsBefore = (await cc.state()).layouts.length;
mark = p.log().length;
await mouse(ws, "#b-install");
await p.waitLog(/Desk: applied '手排的桌面'/, mark, 20000);
let st = await until("the new layout", async () => { const x = await cc.state(); return x.layouts.length === Math.max(2, layoutsBefore + 1) && x.activeLayout ? x : null; });
const mine = st.layouts.find((l) => l.name === "手排的桌面");
const was = st.layouts.find((l) => l.id !== mine?.id);
check(mine && st.activeLayout === mine.id && was, "套用成新的佈局方案「手排的桌面」，原來的留著", st.layouts.map((l) => l.name));
const added = st.instances.filter((i) => !before.some((b0) => b0.id === i.id) && !i.off && i.widget !== widgetId);
check(added.length === H.cards.length && st.instances.filter((i) => before.some((b0) => b0.id === i.id)).every((i) => i.off), "排的組件都在，原來的關掉了", added.map((i) => i.widget));
const scr = await cc.eval(`({ dpr: devicePixelRatio, x: screen.availLeft, y: screen.availTop })`);
const real = added.map((i) => [i.x / scr.dpr - scr.x, i.y / scr.dpr - scr.y, i.width, i.height]);
check(same(real, want), "桌面上的位置和大小，就是排的那樣", { real, want });
check(st.themeId === other, "主題也換了", st.themeId);
check(await ws.eval(`/已套用「手排的桌面」/.test(document.getElementById('toast').textContent) && !!document.querySelector('#toast .btn') && !H.cards.length && !!document.querySelector('[data-a="h-blank"]')`),
  "工坊說套用了，有「切回原來的」；排好的清掉，回到開始");
await mouse(ws, "#toast .btn");
st = await until("switched back", async () => { const x = await cc.state(); return x.activeLayout === was.id ? x : null; });
check(!!st, "按「切回原來的」就切回去了");

// ── from the desktop as it is ──
await until("the layouts", () => ws.eval(`!!document.querySelector('[data-a="h-from"][data-v=${JSON.stringify(mine.id)}]')`));
check(true, "剛套用的方案也能拿來改");
await mouse(ws, '[data-a="h-from"][data-v=""]');
await until("from the desktop", () => ws.eval(`built === 'hdesk' && stageReady && H.cards.length > 0`), 20000);
H = await ws.eval("H");
const onNow = st.instances.filter((i) => !i.off).map((i) => i.widget).sort();
check(JSON.stringify(H.cards.map((c) => c.widget).sort()) === JSON.stringify(onNow) && /新排法/.test(H.name), "從現在的桌面開始：同樣的組件，名字是「…（新排法）」", { H: H.cards.map((c) => c.widget), onNow, name: H.name });
const realNow = st.instances.filter((i) => !i.off).map((i) => [i.x / scr.dpr - scr.x, i.y / scr.dpr - scr.y, i.width, i.height]);
check(same(H.cards.map((c) => [c.x, c.y, c.w, c.h]), realNow), "位置和大小照桌面上的", { H: H.cards.map((c) => [c.x, c.y, c.w, c.h]), realNow });
await until("on the stage", () => stage(`document.querySelectorAll('#cards .card').length === ${H.cards.length}`));
check(true, "小螢幕上是現在桌面的樣子");
// starting again asks first
await ws.eval(`view = "start"; built = null; ui.what = "desk"; render(), true`);
await mouse(ws, '[data-a="h-blank"]');
check(await ws.eval(`!!document.querySelector('#sheet [data-s=go]') && built === 'start'`), "排到一半再從空白開始：先問一聲");
await mouse(ws, "#sheet [data-a=sheetClose]");

// nothing left behind
await sleep(500);
const staging = path.join(p.dir, "widgets", ".install");
check(!fs.existsSync(staging) || !fs.readdirSync(staging).some((n) => n.startsWith("handdesk-")), "暫存的資料夾清掉了");
check(!/Exception|failed/i.test(p.log().split("\n").filter((l) => /Workshop|Desk|Hand/.test(l)).join("\n")), "記錄裏沒有錯誤", p.log().split("\n").filter((l) => /Workshop|Desk|Hand/.test(l) && /Exception|failed/i.test(l)).slice(0, 5));

ws.close();
cc.close();
await p.stop();
finish();
