// 2.0 stage 2, done when: the market's widgets that style themselves per theme
// (html[data-theme="…"] in their CSS) look right in custom themes. A custom theme made from a
// built-in one must get exactly the theme-specific rules the built-in one gets.
//   node tests/e2e/theme-widgets.mjs [market folder]
// Installs every market widget with such rules from the test market (market-test/, served on this
// PC), makes a theme from each built-in theme (theme.saveAs), and compares, widget by widget, how
// many of its theme-specific rules apply under the built-in theme and under the one made from it.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, ROOT, check, finish, sleep, widgetHost } from "./lib.mjs";

const MARKET = path.resolve(process.argv[2] || path.join(ROOT, "market-test"));
const until = async (what, fn, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(300); }
  throw new Error("timed out: " + what);
};

// the market's widgets that have rules for a theme, and for which themes
const styled = {};
for (const w of fs.readdirSync(path.join(MARKET, "widgets"))) {
  const dir = path.join(MARKET, "widgets", w);
  const text = fs.readdirSync(dir, { recursive: true }).filter((f) => /\.(css|html|js)$/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), "utf8")).join("\n");
  const themes = [...new Set([...text.matchAll(/data-theme=["']?(instrument|type|paper)/g)].map((m) => m[1]))];
  if (themes.length) styled[w] = themes;
}
console.log(`== ${Object.keys(styled).length} market widgets style themselves per theme:`, styled);
check(Object.keys(styled).length === 7, "the 7 market widgets that use data-theme", Object.keys(styled));

execFileSync(process.execPath, [path.join(MARKET, "scripts", "build.mjs")], { cwd: MARKET, stdio: "ignore" });
const SITE = path.join(MARKET, "_site");
const server = http.createServer((req, res) => {
  const file = path.resolve(SITE, "." + decodeURIComponent(new URL(req.url, "http://x").pathname));
  if (!file.startsWith(SITE) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; return res.end(); }
  res.end(fs.readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const p = new Profile("theme-widgets").reset();
await p.start({ FULLWIDGET_MARKET: `http://127.0.0.1:${server.address().port}/index.json` });
const cc = await p.control("market");
const callIn = (m, params) => cc.eval(`call(${JSON.stringify(m)}, ${JSON.stringify(params ?? null)})`);

// install each from the market, through the install sheet, and put it on the desktop
for (const id of Object.keys(styled)) {
  await callIn("market.install", { id });
  await until(`the install sheet for ${id}`, () => cc.eval(`!!document.querySelector('#sheet.show [data-action=sheetInstall]')`));
  await cc.eval(`document.querySelector('#sheet.show [data-action=sheetInstall]').click(), true`);
  await until(`${id} installed`, () => cc.eval(`S.catalog.some((m) => m.id === ${JSON.stringify(id)})`));
  p.cmd(`add ${id}`);
}
check(true, `installed and added all ${Object.keys(styled).length}`);

// a theme made from each built-in one
const made = {};
for (const base of ["instrument", "type", "paper"]) {
  await callIn("theme.global", { id: base });
  made[base] = (await callIn("theme.saveAs", { name: `From ${base}`, inherit: true })).id;
}

// how many of a page's theme-specific rules apply now, and whether anything went wrong
const MEASURE = `(() => { let n = 0;
  for (const sh of document.styleSheets) { let rules; try { rules = sh.cssRules; } catch { continue; }
    for (const r of rules) if (r.selectorText && /data-theme/.test(r.selectorText)) { try { if (document.querySelector(r.selectorText)) n++; } catch { } } }
  return { theme: document.documentElement.dataset.theme, id: document.documentElement.dataset.themeId, n, error: !!document.querySelector(".fw-error") }; })()`;
const pages = {};
for (const id of Object.keys(styled)) pages[id] = await p.page(widgetHost(id), { timeout: 30000 });
async function measureAll(themeId) {
  await callIn("theme.global", { id: themeId });
  const out = {};
  for (const [id, page] of Object.entries(pages))
    out[id] = await until(`${id} in ${themeId}`, async () => { const x = await page.eval(MEASURE); return x.id === themeId ? (await sleep(400), page.eval(MEASURE)) : null; });
  return out;
}
for (const base of ["instrument", "type", "paper"]) {
  const builtin = await measureAll(base), custom = await measureAll(made[base]);
  for (const [id, themes] of Object.entries(styled)) {
    if (!themes.includes(base)) continue;
    const a = builtin[id], b = custom[id];
    check(a.n > 0 && a.n === b.n && b.theme === base && !b.error,
      `${id}: in a theme made from ${base}, its ${a.n} ${base} rule(s) that apply still apply`, { builtin: a, custom: b });
  }
}

for (const page of Object.values(pages)) page.close();
cc.close();
await p.stop();
server.close();
finish();
