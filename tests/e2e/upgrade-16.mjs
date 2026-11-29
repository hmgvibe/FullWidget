// 2.0 stage 1, done when: settings and a backup made by FullWidget 1.6 open in the 2.0 build as
// they were, with a backup of the old settings made first; and 1.6 still opens what 2.0 wrote.
//   node tests/e2e/upgrade-16.mjs
// Needs FullWidget 1.6.0 (dist/FullWidget-1.6.0-win-x64, from build/publish.ps1 on v1.6.0; or set
// FW16 to its FullWidget.exe) and the Debug build of this source (dotnet build src/FullWidget).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, ROOT, check, finish, widgetHost } from "./lib.mjs";

const OLD = process.env.FW16 || path.join(ROOT, "dist/FullWidget-1.6.0-win-x64/FullWidget/FullWidget.exe");
if (!fs.existsSync(OLD)) { console.log(`needs FullWidget 1.6.0 at ${OLD} (or FW16=…)`); process.exit(2); }
const OLD_ENV = { FULLWIDGET_DEV_ROOT: "" }; // 1.6 with its own sdk/ and widgets/, not this tree's

const old = new Profile("upgrade", { exe: OLD }).reset();
const now = new Profile("upgrade"); // the same folder, this build
const backupOf16 = path.join(old.dir, "made-by-1.6.fwbackup");

/** A file inside a zip, read with .NET (no zip library needed). */
function unzipText(zip, entry) {
  const ps = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -A System.IO.Compression.FileSystem; $z=[IO.Compression.ZipFile]::OpenRead('${zip.replace(/'/g, "''")}'); try { (New-Object IO.StreamReader($z.GetEntry('${entry}').Open())).ReadToEnd() } finally { $z.Dispose() }`;
  return execFileSync("powershell", ["-NoProfile", "-Command", ps]).toString("utf8");
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keep = (c) => ({ themeId: c.themeId, theme: c.theme, instances: c.instances, layouts: c.layouts, activeLayout: c.activeLayout });

// ── 1.6 makes a desktop: its first-run widgets, a note, the paper theme with a tweak, a frosted
//    clock, one widget turned off, a layout, a saved note; and a backup of it all ──
console.log("== FullWidget 1.6");
await old.start(OLD_ENV);
old.cmd("add fullwidget.notes");
old.cmd("theme paper");
old.cmd("style fullwidget.clock frosted");
let cc = await old.control("settings");
await cc.call("theme.override", { key: "radius", value: 6 });
const sysinfo = (await old.savedConfig()).instances.find((i) => i.widget === "fullwidget.sysinfo");
if (sysinfo) await cc.call("instance.off", { id: sysinfo.id, on: true });
cc.close();
old.cmd("layout-new 工作");
let notes = await old.page(widgetHost("fullwidget.notes"));
await notes.eval(`widget.storage.set("e2e", "買牛奶").then(() => true)`);
notes.close();
old.cmd(`backup ${backupOf16}`);
await old.stop();
const before = old.config();
const beforeText = fs.readFileSync(path.join(old.dir, "config.json"), "utf8");
check(before.version === 1, "1.6 writes format 1", before.version);
check(fs.existsSync(backupOf16), "1.6 made a backup");

// ── this build opens it ──
console.log("== this build");
const started = await now.start();
let after = now.config();
check(after.version === 2, "settings are format 2 now", after.version);
check(/Config: format 1 → 2/.test(started), "the log says so");
check(same(keep(after), keep(before)), "widgets, places, looks, layouts and theme are as they were", keep(after));
const backups = fs.readdirSync(path.join(now.dir, "local/backups")).filter((f) => f.startsWith("before-") && !f.startsWith("before-restore-"));
check(backups.length === 1, "one backup made before the upgrade", backups);
if (backups.length) {
  const inside = unzipText(path.join(now.dir, "local/backups", backups[0]), "config.json");
  const plain = (s) => s.replace(/\r/g, "").trimEnd(); // PowerShell adds a line break
  check(plain(inside) === plain(beforeText), "the backup holds the 1.6 settings as they were");
}
notes = await now.page(widgetHost("fullwidget.notes"));
check(await notes.eval(`widget.storage.get("e2e")`) === "買牛奶", "what the note saved is still there");
notes.close();

// the new page attributes (SDK), on a widget in the paper theme
const clock = await now.page(widgetHost("fullwidget.clock"));
const attrs = await clock.eval(`(({ theme, themeBase, themeId, widget: id }) => ({ theme, themeBase, themeId, id, sdkBase: widget.themeBase, sdkId: widget.themeId }))(document.documentElement.dataset)`);
check(same(attrs, { theme: "paper", themeBase: "paper", themeId: "paper", id: "fullwidget.clock", sdkBase: "paper", sdkId: "paper" }), "pages carry data-theme-base, data-theme-id, data-widget", attrs);
clock.close();

// ── the backup 1.6 made restores here too, and is brought up to date the same way ──
now.cmd("theme type");
const mark = now.log().length;
now.cmd(`restore ${backupOf16}`);
await now.waitLog(/Started with \d+ widget/, mark, 60000);
after = now.config();
check(after.version === 2 && same(keep(after), keep(before)), "the 1.6 backup restores as it was, in format 2", keep(after));
check(fs.readdirSync(path.join(now.dir, "local/backups")).some((f) => f.startsWith("before-restore-")), "what was there before the restore was kept");
await now.stop();

// ── and 1.6 still opens what this build wrote (someone going back) ──
console.log("== FullWidget 1.6 again");
const back = await old.start(OLD_ENV);
check(/Started with \d+ widget/.test(back) && !/ERROR\] Config|unreadable/.test(back), "1.6 starts on the upgraded settings without errors");
check(same(keep(old.config()), keep(before)), "and sees the same desktop");
await old.stop();

finish();
