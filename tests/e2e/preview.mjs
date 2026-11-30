// 2.0 stage 1, done when: a preview and the stable FullWidget install and run side by side
// without touching each other's settings (src/FullWidget/Core/Channel.cs).
//   node tests/e2e/preview.mjs
// Builds a preview (2.0.0-preview.0) and a stable copy (1.6.0) of this source into .tools/qa/e2e-build
// (the source itself may say a preview version, as 2.0-dev does). Everything stays in test profiles.
//
// 1. A preview's first start next to a stable copy (both running): it asks to copy the stable
//    copy's settings and widgets, copies them, and the stable copy's files stay as they were.
// 2. A stable copy with "收到預覽版" on finds a preview in a release list (a local server standing
//    in for GitHub) and installs it into a "FullWidget Preview" folder beside its own; its own
//    files stay, and the preview starts with a test profile of its own.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { Profile, ROOT, build, check, finish, sleep, widgetHost } from "./lib.mjs";

const VERSION = "2.0.0-preview.0";
const STABLE = "1.6.0"; // what a stable user has
const productVersion = (file) => execFileSync("powershell", ["-NoProfile", "-Command",
  `(Get-Item '${file.replace(/'/g, "''")}').VersionInfo.ProductVersion`]).toString().trim().split("+")[0];
/** Every file under dir (but the log and WebView2's cache), with its text. */
function snapshot(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== "local") walk(f); }
      else out[path.relative(dir, f)] = fs.readFileSync(f, "utf8");
    }
  };
  walk(dir);
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
async function until(what, fn, timeout = 20000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn(); if (v) return v; await sleep(400); }
  throw new Error("timed out: " + what);
}

const previewDir = path.join(ROOT, ".tools/qa/e2e-build/preview/FullWidget");
console.log(`== building ${VERSION}`);
const PREVIEW_EXE = build(previewDir, VERSION);
check(productVersion(PREVIEW_EXE) === VERSION, `the preview build says ${VERSION}`);
console.log(`== building ${STABLE}`);
const STABLE_BUILD = build(path.join(ROOT, ".tools/qa/e2e-build/stable/FullWidget"), STABLE);
check(productVersion(STABLE_BUILD) === STABLE, `the stable build says ${STABLE}`);

// ───────── 1. copying from the stable copy, both running ─────────
console.log("== a preview next to a running stable copy");
const stable = new Profile("preview-stable", { exe: STABLE_BUILD }).reset();
const preview = new Profile("preview", { exe: PREVIEW_EXE, port: 9334 }).reset();

await stable.start();
stable.cmd("remove fullwidget.weather"); // it saves what it fetched, which would change the stable copy's files meanwhile
stable.cmd("add fullwidget.notes");
stable.cmd("theme type");
let notes = await stable.page(widgetHost("fullwidget.notes"));
await notes.eval(`widget.storage.set("e2e", "寫週報").then(() => true)`);
notes.close();
const stableConfig = await stable.savedConfig();
const stableBefore = snapshot(stable.dir);

const first = await preview.start({ FULLWIDGET_STABLE_DATA: stable.dir });
check(first.includes(`Starting FullWidget ${VERSION}`), "the preview starts as a preview");
check(stable.running() && preview.running(), "both run at once");

// it opens the control center by itself, asking
let cc = await preview.page("app.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
let S = await cc.eval("S");
check(S.update.channel === "preview" && S.preview?.stable === true && S.preview?.offer === true, "it knows it's a preview with a stable copy to copy from", { channel: S.update.channel, preview: S.preview });
const sheet = await until("the copy sheet", () => cc.eval(`(() => { const s = document.querySelector("#sheet.show"); return s && s.querySelector("[data-action=sheetCopyStable]") ? { facts: s.querySelectorAll(".facts li").length, cancel: s.querySelector("[data-action=sheetCancel]").textContent } : null; })()`));
check(sheet.facts >= 1, "it asks whether to copy the stable copy's settings and widgets, saying what's there", sheet);
const rows = await cc.eval(`({ preview: !!document.querySelector('[data-key="row-preview"]'), toggle: !!document.querySelector('[data-key="row-upd-pre"]') })`);
check(rows.preview && !rows.toggle, "Settings → About has the preview row, not the 收到預覽版 switch", rows);

let mark = preview.log().length;
await cc.eval(`document.querySelector("[data-action=sheetCopyStable]").click(), true`);
cc.close();
const restarted = await preview.waitLog(/Started with \d+ widget/, mark, 60000);
check(/Backup: restored <stable>/.test(restarted), "it copied and restarted");
const pc = await preview.savedConfig();
check(pc.themeId === "type" && same(pc.instances.map((i) => i.widget), stableConfig.instances.map((i) => i.widget)), "the preview has the stable copy's theme and widgets", { theme: pc.themeId, widgets: pc.instances.map((i) => i.widget) });
check(pc.copyFromStableAsked === true && pc.version === 2, "and doesn't ask again", { asked: pc.copyFromStableAsked, version: pc.version });
notes = await preview.page(widgetHost("fullwidget.notes"));
check(await notes.eval(`widget.storage.get("e2e")`) === "寫週報", "what the stable copy's note saved came along");
notes.close();
check(same(snapshot(stable.dir), stableBefore), "the stable copy's files are exactly as they were");
cc = await preview.control("settings");
check((await cc.eval("S.preview.offer")) === false, "the offer is gone; the button in Settings stays");
cc.close();
// what the preview saves stays its own
preview.cmd("theme paper");
await preview.savedConfig();
check(stable.config().themeId === "type", "a change in the preview doesn't reach the stable copy");
await preview.stop();
await stable.stop();

// ───────── 2. a stable copy installs a preview beside itself ─────────
console.log("== a stable copy finds a preview and installs it beside itself");
const upd = path.join(ROOT, ".tools/qa/e2e-update");
fs.rmSync(upd, { recursive: true, force: true, maxRetries: 5 });
const stableHome = path.join(upd, "FullWidget");
fs.cpSync(path.dirname(STABLE_BUILD), stableHome, { recursive: true }); // a copy from a zip, outside the source tree
const STABLE_EXE = path.join(stableHome, "FullWidget.exe");

// the preview as a GitHub release gives it: a zip with a FullWidget folder, its SHA-256 in the list
const srv = path.join(upd, "srv");
fs.mkdirSync(srv, { recursive: true });
const zipName = `FullWidget-${VERSION}-win-x64.zip`;
execFileSync("powershell", ["-NoProfile", "-Command", `Compress-Archive -Path '${previewDir}' -DestinationPath '${path.join(srv, zipName)}'`]);
const zip = fs.readFileSync(path.join(srv, zipName));
const sha = crypto.createHash("sha256").update(zip).digest("hex");
const server = http.createServer((req, res) => {
  const base = `http://127.0.0.1:${server.address().port}`;
  if (req.url === "/releases.json") {
    const asset = (v, name, digest, size) => ({ name, size, digest: "sha256:" + digest, browser_download_url: `${base}/${name}` });
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify([
      { tag_name: "v" + VERSION, prerelease: true, draft: false, html_url: "https://github.com/hmgvibe/FullWidget/releases", assets: [asset(VERSION, zipName, sha, zip.length)] },
      { tag_name: "v1.6.0", prerelease: false, draft: false, html_url: "https://github.com/hmgvibe/FullWidget/releases", assets: [asset("1.6.0", "FullWidget-1.6.0-win-x64.zip", "00", 1)] },
    ]));
  }
  if (req.url === "/" + zipName) { res.setHeader("Content-Length", zip.length); return res.end(zip); }
  res.statusCode = 404; res.end();
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const s = new Profile("update", { exe: STABLE_EXE, dir: path.join(upd, "data") }).reset();
const env = { FULLWIDGET_DEV_ROOT: "", FULLWIDGET_UPDATE_FEED: `http://127.0.0.1:${server.address().port}/releases.json`, FULLWIDGET_STABLE_DATA: s.dir };
await s.start(env);
cc = await s.control("settings");
// the state comes to the page after the call's answer: wait for what the check found
const checked = () => until("the update check", () => cc.eval(`!["idle", "checking"].includes(S.update.status) && S.update`));
await cc.call("app.updateCheck");
let u = await checked();
check(u.status === "latest" && !u.previews, "without the switch, the preview isn't offered", u);
check(await cc.eval(`!!document.querySelector('[data-key="row-upd-pre"]')`), "Settings → About has the 收到預覽版 switch");
await cc.call("app.updatePreviews", { on: true });
await until("the switch", () => cc.eval(`S.update.previews && S.update.status === "idle"`));
await cc.call("app.updateCheck");
u = await checked();
check(u.status === "available" && u.cross === "preview" && u.latest === VERSION, "with it, the preview is offered, to go beside this copy", u);
await sleep(300);
check(await cc.eval(`!!document.querySelector('[data-action=updateInstall]')`), "with an install button");
await cc.call("app.updateInstall");
cc.close();

const p = new Profile("update Preview", { exe: path.join(upd, "FullWidget Preview", "FullWidget.exe"), dir: s.dir + " Preview" });
await until("the stable copy to quit", () => !s.running(), 60000);
await until("the preview to start", () => fs.existsSync(p.logFile) && /Started with \d+ widget/.test(p.log()), 60000);
check(productVersion(p.exe) === VERSION, "the preview is in a FullWidget Preview folder beside the stable copy");
check(productVersion(STABLE_EXE) === STABLE, "the stable copy's own files are still the stable version");
check(p.log().includes(`data: ${p.dir}`), "the preview has a test profile of its own beside the stable one");
cc = await p.page("app.fullwidget.local", { ready: "typeof call === 'function' && !!S" });
check((await cc.eval("S.preview && S.preview.offer")) === true, "and offers to copy the stable copy's settings");
cc.close();
await p.stop();
server.close();

finish();
