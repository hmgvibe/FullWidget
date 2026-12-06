// 2.0 stage 2a–2b: themes made here. Done when: a theme saved from the global tweaks looks the same
// after switching away and back; exported as a .fwtheme and imported into another test profile,
// it looks the same there; one made from paper keeps the countdown's seal, one standing alone shows
// the plain look without errors. Also: the editor's changes reach the widgets at once, and so does
// theme.css saved by hand; layouts bring their theme; the theme shortcuts.
//   node tests/e2e/theme-studio.mjs        (the Debug build: dotnet build src/FullWidget)
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const until = async (what, fn, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(300); }
  throw new Error("timed out: " + what);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// how a widget looks: the theme it says, the variables that matter, a few drawn things
const LOOK = `(() => { const d = document.documentElement, cs = getComputedStyle(d), b = getComputedStyle(document.body);
  const v = (n) => cs.getPropertyValue(n).trim();
  const stamp = document.querySelector(".stamp"), check = document.querySelector(".w-check"), btn = document.querySelector(".w-btn");
  return { theme: d.dataset.theme, base: d.dataset.themeBase, id: d.dataset.themeId,
    bg: v("--w-bg"), fg: v("--w-fg"), accent: v("--w-accent"), radius: v("--w-radius"), padding: v("--w-padding"),
    muted: v("--w-fg-muted"), title: v("--w-font-title"), border: v("--w-border"), shadow: v("--w-shadow"),
    texture: b.backgroundImage.slice(0, 30), outline: b.outlineStyle,
    stamp: stamp ? getComputedStyle(stamp).display : null,
    check: check ? getComputedStyle(check).borderRadius : null, button: btn ? getComputedStyle(btn).borderRadius : null }; })()`;

const p = new Profile("studio").reset();
await p.start();
p.cmd("add fullwidget.countdown");
p.cmd("add fullwidget.todo");
const cc = await p.control("themes");
const countdown = await p.page(widgetHost("fullwidget.countdown"));
let todo = await p.page(widgetHost("fullwidget.todo"));
// an item, so there's a check box (the widget reads its items when it loads)
await todo.eval(`widget.storage.set("items", [{ id: "a", text: "x", done: false }]).then(() => true)`);
todo.close();
p.cmd("reload fullwidget.todo");
await sleep(1500);
todo = await p.page(widgetHost("fullwidget.todo"), { ready: "typeof widget === 'object' && !!document.querySelector('.w-check')" });
const callIn = (page, m, params) => page.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);
const look = (page = countdown) => page.eval(LOOK);
const themeIs = (id, page = countdown) => until(`the page in ${id}`, async () => { const x = await look(page); return x.id === id ? x : null; });

// ── save the tweaks as a theme of one's own ──
console.log("== saving as a new theme");
await cc.call("theme.global", { id: "paper" });
await cc.call("theme.override", { key: "accentColor", value: "#2a7fc0" });
await cc.call("theme.override", { key: "radius", value: 12 });
const tweaked = await until("the tweaks", async () => { const x = await look(); return x.accent === "#2a7fc0" && x.radius === "12px" ? x : null; });
await cc.eval(`document.querySelector('[data-action=themeSaveAs]').click(), true`);
await until("the sheet", () => cc.eval(`!!document.getElementById("new-name")`));
await cc.eval(`document.getElementById("new-name").value = "Sakura Test", document.querySelector('[data-action=sheetThemeSave]').click(), true`);
const mine = await until("the new theme", () => cc.eval(`S.themeId.startsWith("my.") && S.themeId`));
check(mine === "my.sakura-test", "另存成新主題 makes my.sakura-test and uses it", mine);
let cfg = await p.savedConfig();
check(Object.keys(cfg.theme).length === 0, "the tweaks are in the theme now, so they're cleared", cfg.theme);
const saved = await themeIs(mine);
check(same({ ...saved, id: 0 }, { ...tweaked, id: 0 }) && saved.theme === "paper" && saved.stamp === "block", "it looks just as before, still made from paper (the seal is there)", { saved, tweaked });
await cc.call("theme.global", { id: "instrument" });
await themeIs("instrument");
await cc.call("theme.global", { id: mine });
await themeIs(mine);
const back = await until("the same look again", async () => { const x = await look(); return same(x, saved) ? x : null; }, 8000).catch(async () => look());
check(same(back, saved), "switching away and back, it looks the same", { back, saved });
const json = JSON.parse(fs.readFileSync(path.join(p.dir, "themes", mine, "theme.json"), "utf8"));
check(json.base === "paper" && json.appearance.accentColor === "#2a7fc0" && json.appearance.radius === 12, "theme.json: made from paper, with the tweaks", json);

// ── the editor ──
console.log("== the theme editor");
await cc.eval(`document.querySelector('[data-action=themeEdit][data-id="${mine}"]').click(), true`);
check(await until("the editor", () => cc.eval(`!!document.querySelector('[data-key="te-body"]')`)), "編輯 opens the editor");
for (const [key, value] of [["muted", "#7a6a6e"], ["fontTitle", "Georgia"], ["border", "none"], ["shadowSize", "strong"], ["texture", "paper"], ["check", "square"], ["button", "pill"], ["background", "#fbeff2"]])
  await cc.call("theme.edit", { id: mine, key, value });
// one through the page itself: a segmented control
await cc.eval(`document.querySelector('[data-scope="tedit"][data-k="button"] [data-v="\\\\"square\\\\""]').click(), true`);
const edited = await until("the edits on the widgets", async () => { const x = await look(); return x.muted === "#7a6a6e" && x.bg.replace(/ /g, "").startsWith("rgba(251,239,242") ? x : null; });
const t2 = await look(todo);
check(edited.title.includes("Georgia") && edited.border === "transparent" && edited.shadow.includes("0.46"), "fonts, border and shadow reach the widgets at once", edited);
check(edited.texture.startsWith("url(\"data:image/svg"), "the paper texture too", edited.texture);
check(t2.check === "3px" && (await until("the button shape", async () => (await look(countdown)).button === "2px")), "and the shapes of check boxes and buttons", { check: t2.check });
check(await cc.eval(`!!document.querySelector('[data-key="row-te-muted"] .mark') && !document.querySelector('[data-key="row-te-fontNum"] .mark')`), "the editor marks what the theme sets itself");
await cc.call("theme.edit", { id: mine, key: "border", value: null });
check(await until("the border back", async () => (await look()).border !== "transparent"), "重設 goes back to the base's value");
const css = fs.readFileSync(path.join(p.dir, "themes", mine, "theme.css"), "utf8");
check(css.includes("主題編輯器") && css.includes("--w-fg-muted: #7a6a6e") && css.includes(".w-check { border-radius: 3px; }"), "the editor writes its part into theme.css");

// theme.css saved by hand shows at once, and the editor keeps it
fs.appendFileSync(path.join(p.dir, "themes", mine, "theme.css"), "\nbody { outline: 2px dashed red; }\n");
check(await until("the hand-written CSS", async () => (await look()).outline === "dashed", 10000), "theme.css saved in another editor shows at once");
await cc.call("theme.edit", { id: mine, key: "check", value: "round" });
check(fs.readFileSync(path.join(p.dir, "themes", mine, "theme.css"), "utf8").includes("outline: 2px dashed red"), "and the editor keeps what was written by hand");
await cc.call("theme.rename", { id: mine, name: "櫻花測試" });
check(await until("the name", () => cc.eval(`S.themes.find((t) => t.id === ${JSON.stringify(mine)}).name === "櫻花測試"`)), "renaming");
const final = await look();

// a font in the theme's folder, as a market theme would bring one: served to the pages, allowed by
// their content security policy (a Windows font under a made-up name, for this test only)
const font = ["comic.ttf", "georgia.ttf", "arial.ttf"].map((f) => path.join(process.env.WINDIR || "C:\\Windows", "Fonts", f)).find((f) => fs.existsSync(f));
if (font) {
  fs.mkdirSync(path.join(p.dir, "themes", mine, "fonts"), { recursive: true });
  fs.copyFileSync(font, path.join(p.dir, "themes", mine, "fonts", "test.ttf"));
  fs.appendFileSync(path.join(p.dir, "themes", mine, "theme.css"), `\n@font-face { font-family: "FW Test Font"; src: url("fonts/test.ttf"); }\n.title { font-family: "FW Test Font"; }\n`);
  const loaded = await until("the theme's font", () => countdown.eval(`document.fonts.load('16px "FW Test Font"').then((f) => f.length > 0 && [...document.fonts].some((x) => x.family.replace(/"/g, "") === "FW Test Font" && x.status === "loaded"))`), 10000).catch(() => false);
  check(loaded, "a font file in the theme loads in the widgets (relative url in theme.css)");
}

// ── export, and import into another profile ──
console.log("== export and import");
const file = path.join(p.dir, "sakura-test.fwtheme");
p.cmd(`theme-export ${mine} ${file}`);
await until("the export", async () => fs.existsSync(file));
const other = new Profile("studio-other", { port: 9334 }).reset();
await other.start();
other.cmd("add fullwidget.countdown");
other.cmd(`install-theme ${file}`);
const oc = await other.page("app.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
const sheet = await until("the install sheet", () => oc.eval(`(() => { const s = document.querySelector("#sheet.show"); return s && s.querySelector("[data-action=sheetThemeInstall]") ? s.querySelector("#sheet-title").textContent : null; })()`));
check(/櫻花測試/.test(sheet), "a .fwtheme opens a sheet that says what it is", sheet);
await oc.eval(`document.querySelector("[data-action=sheetThemeInstall]").click(), true`);
await until("installed", () => oc.eval(`S.themes.some((t) => t.id === ${JSON.stringify(mine)})`));
await callIn(oc, "theme.global", { id: mine });
const oCountdown = await other.page(widgetHost("fullwidget.countdown"));
const there = await until("the other profile in the theme", async () => { const x = await oCountdown.eval(LOOK); return x.id === mine ? x : null; });
check(same({ ...there, check: 0, button: 0 }, { ...final, check: 0, button: 0 }), "in another profile it looks the same", { there, final });
check(await oc.eval(`S.themes.find((t) => t.id === ${JSON.stringify(mine)}).mine`), "and it can be edited there too");
oc.close(); oCountdown.close();
await other.stop();

// ── one standing alone ──
console.log("== a theme of its own");
await cc.call("theme.global", { id: "paper" });
const alone = (await cc.call("theme.saveAs", { name: "Alone", inherit: false })).id;
const a = await themeIs(alone);
check(a.theme === alone && a.base === "" && a.stamp === "none", "standing alone: its own id, no base, no seal", a);
const fibre = await until("paper's CSS in it", async () => { const x = await look(); return x.texture.startsWith('url("data:image/svg') ? x.texture : null; }, 8000).catch(() => "none");
check(fibre !== "none", "but paper's own CSS came along (the fibre)", fibre);
check(!(await countdown.eval(`!!document.querySelector(".fw-error")`)), "and nothing goes wrong");

// ── layouts with a theme, and the shortcuts ──
console.log("== layouts and shortcuts");
const work = (await cc.call("layout.create", { name: "工作" })).id;
await cc.call("layout.theme", { id: work, theme: "instrument" });
await themeIs("instrument");
const games = (await cc.call("layout.create", { name: "遊戲" })).id;
await cc.call("layout.theme", { id: games, theme: mine });
await themeIs(mine);
p.cmd("layout 工作");
check((await themeIs("instrument")).id === "instrument", "switching to a layout brings its theme");
p.cmd("layout 遊戲");
check((await themeIs(mine)).id === mine, "and back");
p.cmd("shortcut theme:paper");
check((await themeIs("paper")).id === "paper", "a theme's shortcut switches to it");
p.cmd("shortcut nextTheme");
const next = await until("the next theme", async () => { const x = await look(); return x.id !== "paper" ? x.id : null; });
check(next === (await cc.eval(`S.themes[S.themes.findIndex((t) => t.id === "paper") + 1].id`)), "下一個主題 goes to the next one", next);
check(await cc.eval(`!!S.hotkeys["theme:" + ${JSON.stringify(mine)}] && !!S.hotkeys.nextTheme`), "each theme has a shortcut");
// they're set on the Themes page, under the themes; Settings only points there
await cc.eval(`document.querySelector('.nav [data-page=settings]').click(), true`);
await until("the settings page", () => cc.eval(`!!document.querySelector('[data-key="row-hk-all"]')`));
check(await cc.eval(`!document.querySelector('[data-hk^="theme:"], [data-hk=nextTheme]') && !!document.querySelector('[data-action=themeKeys]')`),
  "Settings has no theme shortcuts, only a way to them");
await cc.eval(`document.querySelector('[data-action=themeKeys]').click(), true`);
await until("the themes page", () => cc.eval(`!!document.querySelector('[data-key="theme-keys"]')`));
const keyRows = await cc.eval(`[...document.querySelectorAll('[data-key="theme-keys"] [data-hk]')].map((b) => b.dataset.hk)`);
check(same(keyRows, await cc.eval(`["nextTheme", ...S.themes.map((t) => "theme:" + t.id)]`)), "the Themes page has 下一個主題 and one per theme", keyRows);
await cc.eval(`document.querySelector('[data-key="theme-keys"] [data-hk="theme:paper"]').click(), true`);
await until("recording", () => cc.eval(`!!document.querySelector('[data-key="theme-keys"] .hotkey.rec')`), 5000);
await cc.eval(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "9", code: "Digit9", ctrlKey: true, altKey: true, bubbles: true })), true`);
await until("saved", async () => (await p.savedConfig()).hotkeys?.["theme:paper"] === "Ctrl+Alt+9", 5000);
const told = await cc.eval(`document.getElementById("toast").textContent`);
check(told.includes(await cc.eval(`themeName("paper")`)) && told.includes("Ctrl+Alt+9"), "set there, and the toast names the theme", told);
void work;

// ── removing one in use by a layout ──
await cc.call("theme.remove", { id: alone });
cfg = await p.savedConfig();
check(!cfg.layouts.some((l) => l.themeId === alone) && !(alone in (cfg.hotkeys || {})), "removing a theme takes it off layouts and shortcuts");

cc.close(); countdown.close(); todo.close();
await p.stop();
finish();
