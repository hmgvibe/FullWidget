// The control center with the keyboard: the arrow keys move focus within a group (the sidebar's
// pages, a grid of cards, the drawn list of models, a dialog's choices, segmented buttons), Home and
// End go to its ends, Tab goes from group to group, and what's typed into keeps its arrows. Real key
// presses (Input.dispatchKeyEvent), in Traditional Chinese, Simplified Chinese and English.
//   node tests/e2e/keyboard.mjs
// The Debug build is the app. OpenRouter's list of models is a file in the test profile
// (FULLWIDGET_TEST_AI_MODELS): nothing goes to openrouter.ai.
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep } from "./lib.mjs";

const until = async (what, fn, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(150); }
  throw new Error("timed out: " + what);
};

const p = new Profile("keyboard").reset();
const MODELS = path.join(p.dir, "openrouter-models.json");
fs.mkdirSync(p.dir, { recursive: true });
fs.writeFileSync(MODELS, JSON.stringify({ data: ["anthropic/claude-sonnet-5.5", "deepseek/deepseek-v4-flash", "google/gemma-4-31b-it:free"].map((id) => ({
  id, name: id, architecture: { input_modalities: ["text"], output_modalities: ["text"] }, pricing: { prompt: "0.000001", completion: "0.000001" },
})) }));
await p.start({ FULLWIDGET_TEST_AI_MODELS: MODELS });
for (const w of ["fullwidget.countdown", "fullwidget.notes"]) p.cmd(`add ${w}`);

const cc = await p.control("mine");
// the window may be behind others: the page still gets the keys, and acts as if it had focus
await cc.send("Emulation.setFocusEmulationEnabled", { enabled: true });
await cc.call("app.language", { lang: "zh-TW" });
await until("3 widgets in the list", () => cc.eval(`document.querySelectorAll(".list .item").length >= 3`));

// ── keys ──
const VK = { ArrowUp: 38, ArrowDown: 40, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35, Enter: 13, " ": 32, Tab: 9, Escape: 27 };
async function press(key, { shift = false } = {}) {
  const code = key === " " ? "Space" : key;
  const text = key === "Enter" ? "\r" : key === " " ? " " : undefined;
  const base = { key, code, windowsVirtualKeyCode: VK[key], nativeVirtualKeyCode: VK[key], modifiers: shift ? 8 : 0 };
  await cc.send("Input.dispatchKeyEvent", { ...base, type: text ? "keyDown" : "rawKeyDown", text, unmodifiedText: text });
  await cc.send("Input.dispatchKeyEvent", { ...base, type: "keyUp" });
  await sleep(90);
}
/** What has focus: enough to tell it apart. */
const focused = () => cc.eval(`(() => { const e = document.activeElement; return e && {
  tag: e.tagName, cls: e.className, page: e.dataset.page || null, action: e.dataset.action || null, key: e.dataset.key || null,
  id: e.id || null, v: e.dataset.v || null, model: e.dataset.model || null, text: e.textContent.trim().slice(0, 40) }; })()`);
const focus = (sel) => cc.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); return document.activeElement === e; })()`);
/** The focus ring as drawn: a solid outline in the theme's accent, or the card's accent border. */
const ring = () => cc.eval(`(() => { const e = document.activeElement, s = getComputedStyle(e), accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
  return { visible: e.matches(":focus-visible"), outline: s.outlineStyle, width: s.outlineWidth, color: s.outlineColor, accent }; })()`);
const accentRgb = "rgb(125, 226, 196)";

// ── the sidebar ──
console.log("== the sidebar");
check(await cc.eval(`[...document.querySelectorAll(".nav button")].filter((b) => b.tabIndex === 0).map((b) => b.dataset.page).join()`) === "mine",
  "the pages are one Tab stop: the open page");
await focus(".nav button.on");
await press("ArrowDown");
check((await focused()).page === "add", "↓ moves to 添加組件", await focused());
check(await cc.eval("ui.page") === "mine", "and only moves: the page stays");
const r = await ring();
check(r.visible && r.outline === "solid" && r.color === accentRgb, "the focus ring shows, in the accent colour", r);
await press("End");
check((await focused()).page === "settings", "End goes to 設定", await focused());
await press("ArrowDown");
check((await focused()).page === "mine", "↓ on the last goes round to the first", await focused());
await press("ArrowUp");
await press("ArrowUp");
check((await focused()).page === "auto", "↑ goes back", await focused());
await press("ArrowUp");
await press(" ");
await until("the themes page", () => cc.eval(`ui.page === "themes" && !!document.querySelector(".themes")`));
check(true, "Space opens it");
await press("Home");
await press("ArrowDown");
await press("Enter");
await until("the add page", () => cc.eval(`ui.page === "add" && !!document.querySelector(".gallery .card")`));
check((await focused()).page === "add", "Enter opens 添加組件, and focus stays in the sidebar");
check(await cc.eval(`document.querySelector(".nav button[data-page=add]").tabIndex === 0 && document.querySelector(".nav button[data-page=mine]").tabIndex === -1`),
  "the Tab stop follows");

// ── a grid of cards ──
console.log("== the widget library's cards");
const cards = () => cc.eval(`[...document.querySelectorAll(".gallery .card")].map((c) => { const b = c.getBoundingClientRect(); return { key: c.dataset.key, x: Math.round(b.left), y: Math.round(b.top) }; })`);
const all = await cards();
const cols = new Set(all.map((c) => c.x)).size;
check(all.length >= 6 && cols >= 2, "a grid of cards, more than one column", { n: all.length, cols });
await focus(`.gallery .card[data-key="${all[0].key}"] button`); // the AI workshop's card comes first
await press("ArrowRight");
check((await focused()).key === all[1].key, "→ from a card's button goes to the next card", await focused());
const rc = await ring();
check(rc.visible && rc.outline === "solid" && rc.color === accentRgb, "the card shows the focus ring", rc);
await press("ArrowLeft");
check((await focused()).key === all[0].key, "← back to the first card", await focused());
await press("ArrowDown");
const below = all.find((c) => c.y > all[0].y && c.x === all[0].x);
check((await focused()).key === below?.key, "↓ goes to the card under it, same column", { got: await focused(), want: below });
await press("ArrowUp");
check((await focused()).key === all[0].key, "↑ comes back up", await focused());
await press("End");
check((await focused()).key === all.at(-1).key, "End goes to the last card", await focused());
await press("Home");
check((await focused()).key === all[0].key, "Home to the first", await focused());
await press("Tab");
check(await cc.eval(`document.activeElement.closest(".card")?.dataset.key === ${JSON.stringify(all[0].key)} && document.activeElement.tagName === "BUTTON"`),
  "Tab from a card goes into its buttons");
const adds = await cc.eval(`document.querySelector(".gallery .card [data-action=add]").closest(".card").dataset.key`);
await focus(`.gallery .card[data-key="${adds}"]`);
const before = (await cc.state()).instances.length;
await press("Enter");
await until("one more widget", async () => (await cc.state()).instances.length === before + 1);
check(true, "Enter on a card presses its main button (放到桌面)");
// the search field keeps its arrows
await focus("#add-search");
await press("ArrowDown");
check((await focused()).id === "add-search", "↓ in the search field stays in it");

// ── the widget list and the editor's tabs ──
console.log("== my widgets");
await focus(".nav button[data-page=add]");
await press("ArrowUp");
await press("Enter");
await until("the mine page", () => cc.eval(`ui.page === "mine" && !!document.querySelector(".list .item")`));
const items = await cc.eval(`[...document.querySelectorAll(".list .item")].map((i) => i.dataset.key)`);
const sel = await cc.eval("ui.sel");
check(await cc.eval(`[...document.querySelectorAll(".list .item")].filter((i) => i.tabIndex === 0).map((i) => i.dataset.key).join()`) === sel, "the list is one Tab stop: the chosen widget");
await focus(".list .item.on");
await press("ArrowDown");
const next = items[(items.indexOf(sel) + 1) % items.length];
check((await focused()).key === next, "↓ in the list moves to the next widget", await focused());
await press("Enter");
await until("it's chosen", () => cc.eval(`ui.sel === ${JSON.stringify(next)}`));
check(true, "Enter chooses it");
await focus(".tabs button.on");
await press("ArrowRight");
check((await focused()).action === "tab" && (await focused()).text === "外觀", "→ in the tabs moves to 外觀", await focused());
await press("End");
check((await focused()).text === "位置與行為", "End to the last tab", await focused());
await press("Enter");
await until("the behaviour tab", () => cc.eval(`ui.tab === "behavior" && !!document.querySelector('[data-k="width"]')`));

// segmented buttons: the arrows move, Space picks
console.log("== segmented buttons, and fields that keep their arrows");
const layer = await cc.eval(`S.instances.find((i) => i.id === ui.sel).layer`);
check(await cc.eval(`[...document.querySelectorAll('[data-k="layer"] button')].filter((b) => b.tabIndex === 0).length === 1`), "a segmented control is one Tab stop");
await focus('[data-k="layer"] button.on');
await press("Home");
const first = await focused();
check(first.v === JSON.stringify("top"), "Home goes to its first button", first);
check(await cc.eval(`S.instances.find((i) => i.id === ui.sel).layer`) === layer, "and only moves: nothing is picked yet");
const rs = await ring();
check(rs.visible && rs.outline === "solid", "a chosen segment shows its focus ring too", rs);
await press(" ");
await until("the layer picked", () => cc.eval(`S.instances.find((i) => i.id === ui.sel).layer === "top"`));
check((await focused()).v === JSON.stringify("top"), "Space picks it, focus stays");
await cc.call("instance.layer", { id: await cc.eval("ui.sel"), layer });

// a number keeps ↑/↓
await focus('[data-k="width"]');
const w0 = await cc.eval(`Number(document.activeElement.value)`);
await press("ArrowUp");
check((await focused()).tag === "INPUT" && (await cc.eval(`Number(document.activeElement.value)`)) === w0 + 1, "↑ in a number field counts up there", await cc.eval(`document.activeElement.value`));

// a text field keeps ←/→ and Home/End
await focus(".nav button[data-page=mine]");
await press("End");
await press("Enter");
await until("settings", () => cc.eval(`ui.page === "settings"`));
await cc.call("ai.set", { provider: "openrouter" });
await until("the models", () => cc.eval(`S.ai.models?.length === 3 && !!document.querySelector('[data-action=aiModelPick]')`));
await focus('[data-scope="ai"][data-k="model"]');
await cc.eval(`(() => { const e = document.activeElement; e.setSelectionRange(e.value.length, e.value.length); })()`);
const len = await cc.eval(`document.activeElement.value.length`);
await press("ArrowLeft");
await press("ArrowLeft");
check((await focused()).tag === "INPUT" && await cc.eval(`document.activeElement.selectionStart`) === len - 2, "← in a text field moves the caret", await cc.eval(`document.activeElement.selectionStart`));
await press("Home");
check(await cc.eval(`document.activeElement.selectionStart`) === 0, "Home in a text field goes to its start");

// a slider keeps its arrows
await focus(".nav button[data-page=auto]");
await press("ArrowUp");
await press("Enter");
await until("themes", () => cc.eval(`!!document.querySelector('input[type=range][data-scope=glook]')`));
await focus('input[type=range][data-scope=glook][data-k="radius"]');
const r0 = await cc.eval(`Number(document.activeElement.value)`);
await press("ArrowRight");
check((await focused()).tag === "INPUT" && await cc.eval(`Number(document.activeElement.value)`) === r0 + 1, "→ on a slider moves the slider", await cc.eval(`document.activeElement.value`));
await sleep(300);
await cc.call("theme.override", { key: "radius", value: null });
// a drop-down keeps its arrows (Chromium changes a closed one's value with ↓)
await focus(".nav button[data-page=themes]");
await press("Home");
await press("Enter");
await until("mine", () => cc.eval(`ui.page === "mine"`));
await cc.eval(`ui.tab = "look", render()`);
await until("the look tab", () => cc.eval(`!!document.querySelector('select[data-scope=inst][data-k="theme"]')`));
await focus('select[data-scope=inst][data-k="theme"]');
await press("ArrowDown");
check((await focused()).tag === "SELECT", "↓ on a drop-down stays on it");

// ── the drawn list of models ──
console.log("== the list of models");
await cc.eval(`ui.page = "settings", render()`);
await until("settings", () => cc.eval(`!!document.querySelector('[data-action=aiModelPick]')`));
await focus("[data-action=aiModelPick]");
await press("Enter");
await until("the list open", () => cc.eval(`!!document.querySelector(".model-pick.on") && document.activeElement.matches(".model-pick input")`));
check(true, "Enter on 選擇 opens it, with focus in its search line");
await press("ArrowDown");
check((await focused()).tag === "INPUT" && await cc.eval(`document.querySelectorAll(".pick-row.hi").length === 1`), "↓ in the search line marks a row and leaves the typing where it is");
await press("Tab");
const rows = await cc.eval(`[...document.querySelectorAll(".pick-row")].map((b) => b.dataset.model)`);
check((await focused()).model === rows[0], "Tab goes to the rows", await focused());
await press("ArrowDown");
check((await focused()).model === rows[1], "↓ to the next model", await focused());
const rp = await ring();
check(rp.visible && rp.outline === "solid", "the row shows the focus ring", rp);
await press("End");
check((await focused()).model === rows.at(-1), "End to the last", await focused());
await press("Home");
check((await focused()).model === rows[0], "Home to the first", await focused());
await press("ArrowDown");
await press("Enter");
await until("the model chosen", () => cc.eval(`S.ai.model === ${JSON.stringify(rows[1])}`));
check(await cc.eval(`!document.querySelector(".model-pick.on")`), "Enter on a row chooses it and closes the list");
await focus("[data-action=aiModelPick]");
await press("Enter");
await until("open again", () => cc.eval(`!!document.querySelector(".model-pick.on")`));
await press("Tab");
await press("ArrowDown");
await press("Escape");
await until("closed", () => cc.eval(`!document.querySelector(".model-pick.on")`));
check((await focused()).action === "aiModelPick", "Esc from a row closes it, back on 選擇", await focused());

// ── a dialog ──
console.log("== a dialog");
await cc.eval(`ui.page = "mine", render()`);
await until("mine", () => cc.eval(`!!document.querySelector("[data-action=deskStart]")`));
await focus("[data-action=deskStart]");
await press("Enter");
await until("the sheet", () => cc.eval(`document.querySelector("#sheet").classList.contains("show")`));
check((await focused()).action === "deskAiOpen", "it opens with focus on its first choice", await focused());
await press("ArrowDown");
check((await focused()).action === "sheetDeskExportOpen", "↓ to the choice under it", await focused());
await press("ArrowRight");
check((await focused()).action === "sheetDeskImportPick", "→ to the one beside it", await focused());
await press("ArrowUp");
check((await focused()).action === "deskAiOpen", "↑ back to the wide one on top", await focused());
const rd = await ring();
check(rd.visible && rd.outline === "solid" && rd.color === accentRgb, "the choice shows the focus ring", rd);
await press("Tab", { shift: true });
await press("Tab");
check((await focused()).action === "deskAiOpen", "Tab stays inside the dialog");
await press("ArrowDown");
check((await focused()).action === "sheetDeskExportOpen", "↓ from the wide one goes to the left one under it", await focused());
await press("Enter");
await until("the export sheet", () => cc.eval(`document.querySelector("#sheet").dataset.kind === "deskExport"`));
check((await focused()).action === "sheetDeskExport", "Enter opens the export dialog, focus on 匯出…", await focused());
await focus('[data-key="dx-wall"] button.on');
check(await cc.eval(`[...document.querySelectorAll('[data-key="dx-wall"] button')].filter((b) => b.tabIndex === 0).length === 1`), "its segmented buttons are one Tab stop");
await press("ArrowRight");
check((await focused()).v === "file" && await cc.eval(`sheet.data.choice.wallpaper`) === "none", "→ moves along them, nothing picked", await focused());
await press(" ");
await until("the wallpaper choice", () => cc.eval(`sheet.data.choice.wallpaper === "file"`));
check((await focused()).v === "file", "Space picks it; the dialog is drawn again and focus stays on it", await focused());
await focus('#sheet .sheet-foot .btn.primary');
await press("ArrowLeft");
check((await focused()).action === "sheetCancel", "← in the buttons at the bottom goes to 取消", await focused());
await press("Escape");
await until("closed", () => cc.eval(`!document.querySelector("#sheet").classList.contains("show")`));
check((await focused()).action === "deskStart", "Esc closes it; focus goes back to what opened it", await focused());

// ── the other languages ──
for (const [lang, pages] of [["zh-CN", "页面"], ["en", "Pages"]]) {
  console.log(`== ${lang}`);
  await cc.call("app.language", { lang });
  await until(lang, () => cc.eval(`LANG === ${JSON.stringify(lang)}`));
  check(await cc.eval(`document.querySelector(".nav").getAttribute("aria-label")`) === pages, `the sidebar is named in ${lang}`);
  await focus(".nav button.on");
  await press("ArrowDown");
  check((await focused()).page === "add", `↓ in the sidebar works in ${lang}`, await focused());
  await press("Enter");
  await until("add", () => cc.eval(`ui.page === "add" && !!document.querySelector(".gallery .card")`));
  const g = await cards();
  await focus(`.gallery .card[data-key="${g[0].key}"]`);
  await press("ArrowRight");
  check((await focused()).key === g[1].key, `→ in the cards works in ${lang}`, await focused());
  await cc.eval(`ui.page = "mine", render()`);
}
await cc.call("app.language", { lang: "zh-TW" });

await p.stop();
finish();
