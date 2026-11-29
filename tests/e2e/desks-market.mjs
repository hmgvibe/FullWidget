// 2.0 stage 3, desks on the FullWidget market: the market's check refuses what a desk on the market
// mustn't have, and a desk from the market comes into the app the way a file does, its widgets
// and theme from the market.
//   node tests/e2e/desks-market.mjs [market folder]
// The market is the private test copy (market-test/) with its sample desk hmgvibe.sakura-study,
// built and served from this PC. The wallpaper is a stand-in file (FULLWIDGET_TEST_WALLPAPER).
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Profile, ROOT, check, finish, sleep } from "./lib.mjs";

const MARKET = path.resolve(process.argv[2] || path.join(ROOT, "market-test"));
const SAMPLE = "hmgvibe.sakura-study";
if (!fs.existsSync(path.join(MARKET, "desks", SAMPLE, "desk.json"))) { console.log(`needs a market with desks/${SAMPLE} (got ${MARKET})`); process.exit(2); }
const until = async (what, fn, timeout = 30000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(300); }
  throw new Error("timed out: " + what);
};

// ── the market's check ──
const lib = await import(pathToFileURL(path.join(MARKET, "scripts", "lib.mjs")).href);
const good = lib.checkDesk(SAMPLE, { fullwidget: ROOT });
check(!good.errors.length && good.widgetIds.includes("hmgvibe.breathe"), "the sample desk passes the market's check", good.errors);
/** A copy of the sample with one thing changed, checked, then removed. */
function variant(name, change) {
  const id = `zz.test-${name}`, dir = path.join(lib.DESKS, id);
  fs.cpSync(path.join(lib.DESKS, SAMPLE), dir, { recursive: true });
  const d = JSON.parse(fs.readFileSync(path.join(dir, "desk.json"), "utf8"));
  d.id = id;
  change(d, dir);
  fs.writeFileSync(path.join(dir, "desk.json"), JSON.stringify(d, null, 2));
  try { return lib.checkDesk(id, { fullwidget: ROOT }).errors.join("\n"); }
  finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const weather = (d) => d.widgets.find((w) => w.widget === "fullwidget.weather");
check(/個人/.test(variant("private", (d) => { weather(d).settings = { city: "Taipei" }; })), "a value of a setting that's someone's own is refused");
check(!variant("unit", (d) => { weather(d).settings = { unit: "f" }; }), "other settings are fine");
check(/附帶組件/.test(variant("file", (d) => { d.widgets[0].from = "file"; })), "a desk carrying a widget is refused");
check(/市場裏沒有/.test(variant("unknown", (d) => { d.widgets.push({ widget: "someone.nothing", from: "market", width: 100, height: 100, place: {} }); })), "a widget not on the market is refused");
check(/主題/.test(variant("theme", (d) => { d.theme.id = "my.own"; })), "a theme not on the market is refused");
check(/授權/.test(variant("credit", (d) => { delete d.wallpaper.credit; })), "a wallpaper without its credit is refused");
check(/有權分享/.test(variant("shared", (d) => { d.wallpaper.shared = false; })), "a wallpaper without the say-so is refused");
check(/只放/.test(variant("extra", (d, dir) => { fs.mkdirSync(path.join(dir, "widgets")); fs.writeFileSync(path.join(dir, "widgets", "x.fwz"), "x"); })), "anything else in the folder is refused");
check(/20 MB/.test(variant("big", (d, dir) => { fs.writeFileSync(path.join(dir, "wallpaper.jpg"), Buffer.alloc(21 * 1024 * 1024)); })), "more than 20 MB is refused");

// ── the market, served from this PC ──
execFileSync(process.execPath, [path.join(MARKET, "scripts", "build.mjs"), "--fullwidget", ROOT], { cwd: MARKET, stdio: ["ignore", "ignore", "inherit"] });
const SITE = path.join(MARKET, "_site");
const index = JSON.parse(fs.readFileSync(path.join(SITE, "index.json"), "utf8"));
const entry = (index.desks || []).find((x) => x.id === SAMPLE);
check(entry && entry.preview && entry.package.endsWith(".fwdesk") && entry.wallpaper && entry.theme === "hmgvibe.sakura", "index.json lists the desk with its picture, theme and wallpaper", entry);
const server = http.createServer((req, res) => {
  const file = path.resolve(SITE, "." + decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(SITE) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const P = new Profile("desk-market").reset();
fs.mkdirSync(P.dir, { recursive: true });
const wall = path.join(P.dir, "wall.json");
const mine = path.join(P.dir, "mine.jpg");
fs.copyFileSync(path.join(ROOT, "build", "preview-photos", "6-snow-peak.jpg"), mine);
fs.writeFileSync(wall, JSON.stringify({ screens: {}, fit: "fill" }));
await P.start({ FULLWIDGET_MARKET: `http://127.0.0.1:${server.address().port}/index.json`, FULLWIDGET_TEST_WALLPAPER: wall });
const cc = await P.control("market");
await cc.call("app.language", { lang: "zh-TW" });
const screens = await cc.eval(`call("desk.exportInfo", {}).then((r) => r.screens.map((s) => s.id))`);
fs.writeFileSync(wall, JSON.stringify({ screens: Object.fromEntries(screens.map((s) => [s, mine])), fit: "fill" }));
const list = await cc.call("market.list", { refresh: true });
check(list.desks?.length === 1 && list.desks[0].widgets === 6 && list.desks[0].wallpaper, "the control center lists the market's desk", list.desks);

// look at it: it opens like a file, with what it needs from the market
await cc.call("market.installDesk", { id: SAMPLE });
let sheet = await until("the import sheet", () => cc.eval(`sheet && sheet.kind === "deskImport" ? sheet.data : null`));
const breathe = sheet.widgets.find((w) => w.widget === "hmgvibe.breathe");
check(sheet.market && breathe && !breathe.installed && breathe.can && breathe.from === "market", "from the market: its market widget to install", { market: sheet.market, breathe });
check(sheet.theme?.market && !sheet.theme.installed, "its theme comes from the market too", sheet.theme);
check((await cc.state()).instances.length === 3 && !(await cc.state()).catalog.some((m) => m.id === "hmgvibe.breathe"), "looking installs nothing");

// install what's missing, then apply with the wallpaper
await cc.eval(`document.querySelector('#sheet [data-action=sheetDeskInstall]').click(), true`);
sheet = await until("the widget installed", () => cc.eval(`sheet && sheet.kind === "deskImport" && sheet.data.widgets.every((w) => w.installed) ? sheet.data : null`), 30000);
check((await cc.state()).catalog.some((m) => m.id === "hmgvibe.breathe" && !m.pending.length), "the market widget is installed and allowed");
await cc.eval(`document.querySelector('#sheet [data-action=sheetDeskWallUse]').click(), true`);
const mark = P.log().length;
await cc.eval(`document.querySelector('#sheet [data-action=sheetDeskApply]').click(), true`);
await P.waitLog(/Desk: applied/, mark, 30000);
const st = await until("applied", async () => { const s = await cc.state(); return s.layouts.length === 2 ? s : null; });
check(st.themeId === "hmgvibe.sakura" && st.themes.some((t) => t.id === "hmgvibe.sakura" && !t.builtin), "its theme was installed from the market and is in use", st.themeId);
check(st.instances.filter((i) => !i.off).length === 6 && st.instances.some((i) => i.widget === "hmgvibe.breathe" && !i.off), "its 6 widgets are on the desktop", st.instances.map((i) => [i.widget, i.off]));
const now = JSON.parse(fs.readFileSync(wall, "utf8"));
check(Object.values(now.screens).every((f) => f.includes(path.join("desk-market", "wallpapers"))), "its wallpaper is up", now);
const cfg = await P.savedConfig();
check(cfg.layouts.find((l) => l.name === "原來的桌面")?.themeId === "instrument", "原來的桌面 keeps the theme there was", cfg.layouts.map((l) => [l.name, l.themeId]));
cc.close();
await P.stop();
server.close();
finish();
