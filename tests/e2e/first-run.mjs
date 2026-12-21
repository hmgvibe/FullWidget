// The first-start guide: a brand-new profile opens the control center by itself with a hint about
// keeping the tray icon on the taskbar; closing it is remembered; an existing config gets neither.
// Uses its own DevTools port so it can run beside another FullWidget.
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep, ROOT } from "./lib.mjs";

const PORT = 9333;
const SHOTS = path.join(ROOT, ".tools/first-run");
fs.mkdirSync(SHOTS, { recursive: true });

/** The control center's page if one is open, else null (waits a little for one to appear). */
async function openControl(p, wait = 12000) {
  try { return await p.page("app.fullwidget.local", { timeout: wait, ready: "typeof call === 'function' && !!S" }); }
  catch { return null; }
}
const hintShown = (cc) => cc.eval("!!document.querySelector('.hint')");
async function shot(cc, name) {
  const r = await cc.send("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(r.result.data, "base64"));
}

// ── 1. an empty profile: opens by itself, with the hint ──
const p = new Profile("first-run", { port: PORT }).reset();
await p.start();
let cc = await openControl(p);
check(cc !== null, "first start: the control center opens by itself");
if (cc) {
  await sleep(1200);
  check(await hintShown(cc), "first start: the hint shows");
  const text = await cc.eval("document.querySelector('.hint')?.innerText || ''");
  check(/[。.]\s*$/m.test(text) === false, "hint text has no full stop at a line end", text);
  await cc.eval(`call("app.language", { lang: "en" })`);
  await sleep(1500);
  await shot(cc, "hint-en.png");
  await cc.eval(`call("app.language", { lang: "zh-CN" })`);
  await sleep(1500);
  await shot(cc, "hint-zh-cn.png");
  await cc.eval(`call("app.language", { lang: "zh-TW" })`);
  await sleep(1500);
  await shot(cc, "hint-zh-tw.png");
  await cc.eval(`call("app.language", { lang: "auto" })`);
  await sleep(800);
  // ── 2. close it ──
  await cc.eval("document.querySelector('[data-action=hintDone]').click()");
  await sleep(500);
  check(!(await hintShown(cc)), "closing: the hint is gone");
  cc.close();
}
const cfg1 = await p.savedConfig();
check(cfg1.firstRunHint === false || cfg1.FirstRunHint === false, "closing: remembered in config.json", cfg1);
await p.stop();

await p.start();
cc = await openControl(p, 5000);
check(cc === null, "restart: the control center does not open by itself");
cc = await p.control("mine");
check(!(await hintShown(cc)), "restart: the hint does not show");
cc.close();
await p.stop();

// ── 3. a profile with a config from before ──
const q = new Profile("first-run-old", { port: PORT }).reset();
fs.writeFileSync(path.join(q.dir, "config.json"), JSON.stringify({ version: 2, firstRunDone: true, language: "auto", instances: [] }, null, 2));
await q.start();
cc = await openControl(q, 5000);
check(cc === null, "existing config: the control center does not open by itself");
cc = await q.control("mine");
check(!(await hintShown(cc)), "existing config: no hint");
cc.close();
await q.stop();

finish();
