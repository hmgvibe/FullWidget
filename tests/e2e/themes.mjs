// 2.0 stage 2c, the theme market: themes from a FullWidget market install, apply, update, go into
// backups and come out again, in the real app.
//   node tests/e2e/themes.mjs [market folder]
// The market is a checkout of the market repository with themes (default: market-test/, the
// private test copy, or market/); it's built with this source's build/theme-previews.mjs and served
// from this PC. Uses its two sample themes: hmgvibe.sakura (made from paper) and
// hmgvibe.midnight (stands alone). The Debug build is the app (dotnet build src/FullWidget).
// Removing a theme sends its folder to the Recycle Bin, as it does for the user.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { Profile, ROOT, check, finish, sleep, widgetHost } from "./lib.mjs";

const MARKET = path.resolve(process.argv[2] || [path.join(ROOT, "market-test"), path.join(ROOT, "market")].find((d) => fs.existsSync(path.join(d, "themes"))) || "");
if (!fs.existsSync(path.join(MARKET, "themes", "hmgvibe.sakura"))) { console.log(`needs a market with themes/hmgvibe.sakura (got ${MARKET})`); process.exit(2); }
const until = async (what, fn, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(300); }
  throw new Error("timed out: " + what);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

console.log("== building the market");
execFileSync(process.execPath, [path.join(MARKET, "scripts", "build.mjs"), "--fullwidget", ROOT], { cwd: MARKET, stdio: ["ignore", "ignore", "inherit"] });
const SITE = path.join(MARKET, "_site");
const index = JSON.parse(fs.readFileSync(path.join(SITE, "index.json"), "utf8"));
check(index.themes?.length === 2 && index.themes.every((t) => t.preview && t.preview.en), "the market lists both themes, with pictures", index.themes?.map((t) => t.id));

// a newer sakura, served once we say so: same theme, another accent colour
const { zip, sha256 } = await import(pathToFileURL(path.join(MARKET, "scripts", "lib.mjs")).href);
const sakuraDir = path.join(MARKET, "themes", "hmgvibe.sakura");
const newer = JSON.parse(fs.readFileSync(path.join(sakuraDir, "theme.json"), "utf8"));
Object.assign(newer, { version: "1.0.1" });
newer.appearance.accentColor = "#1f7a5c";
const newerPkg = zip([
  { rel: "theme.css", data: fs.readFileSync(path.join(sakuraDir, "theme.css")) },
  { rel: "theme.json", data: Buffer.from(JSON.stringify(newer, null, 2)) },
]);
let serveNewer = false;
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (u === "/index.json" && serveNewer) {
    const i = structuredClone(index);
    Object.assign(i.themes.find((t) => t.id === "hmgvibe.sakura"), { version: "1.0.1", package: "packages/sakura-newer.fwtheme", sha256: sha256(newerPkg), bytes: newerPkg.length });
    return res.end(JSON.stringify(i));
  }
  if (u === "/packages/sakura-newer.fwtheme") return res.end(newerPkg);
  const file = path.resolve(SITE, "." + u);
  if (!file.startsWith(SITE) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const env = { FULLWIDGET_MARKET: `http://127.0.0.1:${server.address().port}/index.json` };

const p = new Profile("themes").reset();
await p.start(env);
p.cmd("add fullwidget.countdown");
const themesDir = path.join(p.dir, "themes");

// ── the market's themes in the control center ──
console.log("== installing from the market");
let cc = await p.control("market");
await until("the market list", () => cc.eval("!!(market && market.themes)"));
await cc.eval(`document.querySelector('[data-action=mtab][data-tab=themes]').click(), true`);
const cards = await until("theme cards", () => cc.eval(`(() => { const c = [...document.querySelectorAll('[data-key^="mt-"]')]; return c.length === 2 && c.every((x) => x.querySelector('img') && x.querySelector('img').complete && x.querySelector('img').naturalWidth > 0) ? c.map((x) => x.dataset.key) : null; })()`));
check(same(cards.sort(), ["mt-hmgvibe.midnight", "mt-hmgvibe.sakura"]), "FullWidget 市場 → 主題 shows both, with their pictures", cards);
check(await cc.eval(`!document.querySelector('[data-key^="m-fullwidget"],[data-key^="m-hmgvibe"]')`), "and only themes in that tab");

await cc.eval(`document.querySelector('[data-action=mTheme][data-id="hmgvibe.sakura"]').click(), true`);
await until("sakura installed", () => cc.eval(`S.themes.some((t) => t.id === "hmgvibe.sakura")`));
check(["theme.json", "theme.css", "preview.png"].every((f) => fs.existsSync(path.join(themesDir, "hmgvibe.sakura", f))), "it's installed in themes/, with the market's picture");
check(await until("the card says installed", () => cc.eval(`!!document.querySelector('[data-key="mt-hmgvibe.sakura"] [data-action=mThemeUse]')`)), "the card now offers 使用");
await cc.eval(`document.querySelector('[data-action=mThemeUse][data-id="hmgvibe.sakura"]').click(), true`);
await until("the theme in use", () => cc.eval(`S.themeId === "hmgvibe.sakura"`));

// ── a theme made from paper: the widgets get paper's look and the theme's own ──
const look = (page) => page.eval(`(() => { const d = document.documentElement, cs = getComputedStyle(d);
  return { theme: d.dataset.theme, base: d.dataset.themeBase, id: d.dataset.themeId, sdk: widget.theme,
    link: new URL(document.getElementById("__fw_theme_link").href).pathname, link2: document.getElementById("__fw_theme_link2").getAttribute("href").replace(/^https?:\\/\\/[^/]+/, "").split("?")[0],
    bg: cs.getPropertyValue("--w-bg-solid").trim(), accent: cs.getPropertyValue("--w-accent").trim(),
    stamp: document.querySelector(".stamp") ? getComputedStyle(document.querySelector(".stamp")).display : null,
    petal: getComputedStyle(document.body, "::after").content }; })()`);
let countdown = await p.page(widgetHost("fullwidget.countdown"));
let c = await until("the countdown in sakura", async () => { const x = await look(countdown); return x.id === "hmgvibe.sakura" ? x : null; });
check(c.theme === "paper" && c.base === "paper" && c.sdk === "paper", "data-theme and widget.theme still say paper", c);
check(c.link === "/__fw/themes/paper/theme.css" && c.link2 === "/__fw/themes/hmgvibe.sakura/theme.css", "paper's theme.css loads, then the theme's own", c);
check(c.bg === "rgb(248,233,236)" && c.accent === "#c8375d", "the theme's colours on top of paper's", c);
check(c.stamp === "block", "the countdown keeps paper's seal (what widgets do for paper still applies)", c);
check(c.petal === '""', "the theme's own CSS is there too (the petal)", c);

// ── one that stands alone, on the clock only ──
await cc.eval(`document.querySelector('[data-action=mTheme][data-id="hmgvibe.midnight"]').click(), true`);
await until("midnight installed", () => cc.eval(`S.themes.some((t) => t.id === "hmgvibe.midnight")`));
const clockId = (await p.savedConfig()).instances.find((i) => i.widget === "fullwidget.clock").id;
await cc.call("instance.theme", { id: clockId, theme: "hmgvibe.midnight" });
const clock = await p.page(widgetHost("fullwidget.clock"));
const k = await until("the clock in midnight", async () => { const x = await look(clock); return x.id === "hmgvibe.midnight" ? x : null; });
check(k.theme === "hmgvibe.midnight" && k.base === "" && k.link === "/__fw/themes/hmgvibe.midnight/theme.css" && k.link2 === "data:text/css,", "a theme on its own: its own id, no base, only its CSS", k);
check(k.accent === "#38e1ff", "with its colours", k);
c = await look(countdown);
check(c.id === "hmgvibe.sakura" && c.stamp === "block", "the other widgets keep the global theme");

// ── the Themes page ──
await cc.eval(`document.querySelector('.nav [data-page=themes]').click(), true`);
const tiles = await until("theme tiles", () => cc.eval(`(() => { const t = ["hmgvibe.sakura", "hmgvibe.midnight"].map((id) => document.querySelector('[data-key="t-' + id + '"] img'));
  return t.every((i) => i && i.complete && i.naturalWidth > 0) ? t.map((i) => new URL(i.src).host) : null; })()`));
check(tiles.every((h) => h === "user-themes.fullwidget.local"), "主題 shows the installed themes with their pictures", tiles);
check(await cc.eval(`!!document.querySelector('[data-key="ts-hmgvibe.sakura"] .t-remove') && !document.querySelector('[data-key="ts-paper"] .t-remove')`), "the installed ones can be removed, the built-in ones not");

// ── a newer version ──
console.log("== an update");
serveNewer = true;
let mark = p.log().length;
p.cmd("widget-updates");
await p.waitLog(/Market: new versions of .*theme:hmgvibe\.sakura 1\.0\.1/, mark);
check(true, "the update check finds the newer theme (and tells from the tray)");
const told = (await p.savedConfig()).widgetUpdatesNotified;
check(told["theme:hmgvibe.sakura"] === "1.0.1", "once per version", told);
cc.close();
cc = await p.control("market");
await cc.eval(`loadMarket(true), true`);
await until("the update button", () => cc.eval(`!!document.querySelector('[data-action=mTheme][data-id="hmgvibe.sakura"]') && document.querySelector('[data-action=mTheme][data-id="hmgvibe.sakura"]').textContent.includes("1.0.1")`));
check(await cc.eval(`!!document.querySelector('.market-tabs [data-tab=themes] .badge') && document.getElementById('count-market').textContent === "1"`), "the 主題 tab and FullWidget 市場 in the sidebar count it");
await cc.eval(`document.querySelector('[data-action=mTheme][data-id="hmgvibe.sakura"]').click(), true`);
c = await until("the newer sakura in use", async () => { const x = await look(countdown); return x.accent === "#1f7a5c" ? x : null; });
check(JSON.parse(fs.readFileSync(path.join(themesDir, "hmgvibe.sakura", "theme.json"), "utf8")).version === "1.0.1", "the update replaced it, and the widgets changed at once", c);

// ── backups carry themes ──
const backup = path.join(p.dir, "with-themes.fwbackup");
p.cmd(`backup ${backup}`);
await until("the backup", async () => fs.existsSync(backup));
const entries = execFileSync("powershell", ["-NoProfile", "-Command", `Add-Type -A System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::OpenRead('${backup}').Entries | % FullName`]).toString();
check(/themes\/hmgvibe\.sakura\/theme\.json/.test(entries) && /themes\/hmgvibe\.midnight\/theme\.css/.test(entries), "a backup has the themes in it");

// ── removing ──
console.log("== removing");
await cc.call("theme.remove", { id: "hmgvibe.midnight" });
const k2 = await until("the clock back on the global theme", async () => { const x = await look(clock); return x.id === "hmgvibe.sakura" ? x : null; });
check(k2.theme === "paper" && !fs.existsSync(path.join(themesDir, "hmgvibe.midnight")), "removing a theme puts its widgets back on the global theme");
await cc.call("theme.remove", { id: "hmgvibe.sakura" });
c = await until("the default theme", async () => { const x = await look(countdown); return x.id === "instrument" ? x : null; });
const cfg = await p.savedConfig();
check(cfg.themeId === "instrument" && !cfg.instances.some((i) => i.themeId), "removing the global one goes back to the default", { theme: cfg.themeId });
check(c.stamp === "none" && c.link2 === "data:text/css,", "and the pages with it", c);

cc.close(); clock.close(); countdown.close();
await p.stop();
server.close();
finish();
