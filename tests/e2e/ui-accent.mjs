// 設定 → 一般 → 主題色: the colour of FullWidget's own windows. Changed with every window open (the
// control center, both workshops and the stage in one, the guide, the menu): all of them take it at
// once and again after a reload and a restart; the widgets, on the stage and the desktop, don't.
//
//   node tests/e2e/ui-accent.mjs [--shots <folder>]
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const at = process.argv.indexOf("--shots"), SHOTS = at > 0 ? process.argv[at + 1] : null;
const until = async (what, fn, timeout = 15000) => {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) { try { const v = await fn(); if (v) return v; last = v; } catch (e) { last = e.message; } await sleep(150); }
  throw new Error(`waited for ${what}: ${JSON.stringify(last)}`);
};
const shot = async (pg, name) => {
  if (!SHOTS) return;
  await sleep(700);
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, name + ".png"), Buffer.from((await pg.send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
};
const click = async (pg, sel) => {
  const r = await pg.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: "center" }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
  if (!r) throw new Error("no " + sel);
  for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await pg.send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
};
const VARS = `["--accent", "--accent-rgb", "--accent-ink"].map((v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()).join("|")`;
const MINT = "#7de2c4|125 226 196|#0b1512";

const p = new Profile("ui-accent").reset();
await p.start();
p.cmd("add fullwidget.clock");
let cc = await p.control("settings");
await until("the row", () => cc.eval(`!!document.querySelector('[data-key="row-accent"] .ac-dot')`));
check((await cc.eval(VARS)) === MINT && await cc.eval(`document.querySelector('.ac-dot.on').dataset.v === '#7de2c4' && S.uiAccent == null`), "原來的薄荷色，選中的是它");
await shot(cc, "settings-mint");

// every window open
p.cmd("workshop");
const ai = await p.page("workshop.fullwidget.local", { ready: "typeof call === 'function' && !!S && !HAND" });
p.cmd("handshop desk");
p.cmd("guide");
const hs = await p.page("workshop.fullwidget.local/index.html?hand=1", { ready: "typeof call === 'function' && !!S && HAND && built === 'hdesk' && stageReady && !!A" });
const docs = await p.page("docs.fullwidget.local", { ready: "true" });
p.cmd("menu tray 400 400"); // made the first time one is opened
await sleep(1200);
p.cmd("menu close");
const menu = await p.page("menu.fullwidget.local", { ready: "true" });
const clock = await p.page(widgetHost("fullwidget.clock"));
await click(hs, '.lib-item[data-w="fullwidget.clock"]');
const stage = async (expr) => {
  const tree = (await hs.send("Page.getFrameTree", {})).result.frameTree;
  const find = (n) => n.frame.url.startsWith("https://stage.fullwidget.local/") ? n.frame : (n.childFrames || []).map(find).find(Boolean);
  const w = await hs.send("Page.createIsolatedWorld", { frameId: find(tree).id, worldName: "test" });
  const d = await hs.send("Runtime.evaluate", { expression: expr, contextId: w.result.executionContextId, returnByValue: true, awaitPromise: true });
  if (!d.result || d.result.exceptionDetails) throw new Error(JSON.stringify(d.error || d.result.exceptionDetails.exception?.description));
  return d.result.result.value;
};
await until("a widget on the stage", () => stage(`document.querySelector('#cards .card iframe')?.contentDocument?.body?.childElementCount > 0`));
const ROOT_STYLE = `document.documentElement.style.getPropertyValue("--accent")`, W = `getComputedStyle(document.documentElement).getPropertyValue("--w-accent")`;
const widgetBefore = await clock.eval(W);

const everywhere = async (want, what) => {
  const all = { 控制中心: () => cc.eval(VARS), AI工坊: () => ai.eval(VARS), 手搓工坊: () => hs.eval(VARS), 小螢幕: () => stage(VARS), 開發文檔: () => docs.eval(VARS), 選單: () => menu.eval(VARS) };
  const got = {};
  for (const [k, f] of Object.entries(all)) got[k] = await until(`${k}: ${want}`, async () => { const v = await f(); return v.startsWith(want) && v; }, 4000).catch((e) => e.message);
  check(Object.values(got).every((v) => v.startsWith(want)) && new Set(Object.values(got)).size === 1, what, got);
};

await click(cc, '.ac-dot[data-v="#ff9fc6"]');
await everywhere("#ff9fc6|255 159 198|", "點櫻粉：六個地方馬上都變了");
check(await cc.eval(`document.querySelector('.ac-dot.on').dataset.v === '#ff9fc6' && !!document.querySelector('[data-key="row-accent"] .mark') && document.querySelector('[data-key="row-accent"] .field').value === '#ff9fc6'`), "選中的換成櫻粉，色碼也是");
check((await stage(`document.querySelector('#cards .card iframe').contentDocument.documentElement.style.getPropertyValue("--accent")`)) === "" && (await clock.eval(ROOT_STYLE)) === "" && (await clock.eval(W)) === widgetBefore, "組件不受影響：小螢幕上的和桌面上的");
await shot(cc, "settings-pink"); await shot(docs, "guide-pink");

// its own colour, typed; one too dark is made lighter, the one picked is what's kept
await cc.eval(`(() => { const f = document.querySelector('[data-key="row-accent"] .field'); f.focus(); f.select(); })()`);
await cc.insertText("#1a237e");
const dark = await until("the dark blue", async () => { const v = await cc.eval(VARS); return !v.startsWith("#ff9fc6") && v; });
await until("the colour kept", async () => (await cc.state()).uiAccent === "#1a237e");
check(!dark.startsWith("#1a237e"), "太暗的藍調亮了，記住的還是自己選的", dark);
await cc.eval("document.activeElement.blur()");
await shot(cc, "settings-dark-blue");
check(await cc.eval(`call("app.uiAccent", { color: "red;} body{" }).then(() => false, () => true)`) && (await cc.state()).uiAccent === "#1a237e", "不是顏色的不收");

// a reload, then a restart
await click(cc, '.ac-dot[data-v="#ffd071"]');
await everywhere("#ffd071|", "換成琥珀");
await docs.eval("location.reload()"); await hs.eval("location.reload()");
await sleep(1500);
await until("the guide again", () => docs.eval(`document.readyState === 'complete'`));
check((await docs.eval(VARS)).startsWith("#ffd071|") && (await hs.eval(VARS)).startsWith("#ffd071|"), "重新載入的頁面還是琥珀");
check((await p.savedConfig()).uiAccent === "#ffd071", "記在設定裏");
for (const x of [cc, ai, hs, docs, menu, clock]) x.close();
await p.stop();
await p.start();
cc = await p.control("settings");
check((await cc.eval(VARS)).startsWith("#ffd071|") && await cc.eval(`document.querySelector('.ac-dot.on').dataset.v === '#ffd071'`), "重新打開程式還是琥珀");

// Windows' own colour, the keyboard, and back
await click(cc, '.ac-more .chip');
await until("Windows' colour", async () => (await cc.state()).uiAccent === "system");
check(await cc.eval(`document.querySelector('.ac-more .chip').classList.contains('on') && !document.querySelector('.ac-dot.on')`), "跟隨 Windows", await cc.eval("[S.systemAccent, " + VARS + "]"));
await cc.eval(`document.querySelector('.ac-dot[data-v="#7cc7ff"]').focus()`);
await cc.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
check(await cc.eval(`document.activeElement.dataset.v === '#9db2ff'`), "方向鍵走到下一個顏色");
await click(cc, '.ac-dot[data-v="#7de2c4"]');
await until("mint again", async () => (await cc.eval(VARS)) === MINT);
check(await until("nothing kept", async () => (await cc.state()).uiAccent == null && !(await cc.eval(`!!document.querySelector('[data-key="row-accent"] .mark')`))), "換回薄荷：和原來一模一樣");
for (const lang of ["en", "zh-CN"]) {
  await cc.call("app.language", { lang });
  await until(lang, async () => (await cc.state()).lang === lang);
  await sleep(400);
  const r = await cc.eval(`(() => { const e = document.querySelector('[data-key="row-accent"]'); return { text: e.innerText, names: [...e.querySelectorAll('.ac-dot')].map((d) => d.title).join(), over: e.scrollWidth > e.clientWidth }; })()`);
  check(!r.over && (lang === "en" ? !/[一-鿿]/.test(r.text + r.names) : /主题色/.test(r.text) && /樱粉/.test(r.names)), `${lang}：文字都翻譯了，放得下`, r);
  await shot(cc, "settings-" + lang);
}
cc.close();
await p.stop();
const bad = p.log().split("\n").filter((l) => /\b(ERROR|WARN)\b/i.test(l) && !/is taken by another program/.test(l));
check(!bad.length, "記錄裏沒有錯誤", bad.slice(0, 5));
finish();
