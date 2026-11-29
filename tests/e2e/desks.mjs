// 2.0 stage 3, desks (.fwdesk): a desktop exported in one test profile and imported in another,
// in the real app. Done when:
//   - imported, every widget is on the screen and none overlap (the other screens of the plan are
//     covered by tests/FullWidget.Tests/DeskLayoutTests.cs; here, a desk made on 2560 × 1600 at
//     150% goes onto this PC's screen);
//   - importing leaves the layouts there were alone, and switching back brings the widgets, the
//     theme and the wallpaper back;
//   - the file holds nothing the notes and to-do kept, nor the settings left unticked.
//   node tests/e2e/desks.mjs
// The wallpaper is never the real one: FULLWIDGET_TEST_WALLPAPER points both copies at a file
// that stands in for the desktop (Shell/Wallpaper.cs). The Debug build is the app.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { Profile, ROOT, check, finish, sleep, widgetHost } from "./lib.mjs";

const until = async (what, fn, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(300); }
  throw new Error("timed out: " + what);
};
// Windows' own tar reads and writes zip files (Git's, earlier on PATH in some shells, does not)
const TAR = path.join(process.env.SystemRoot || "C:\Windows", "System32", "tar.exe");
const PHOTOS = path.join(ROOT, "build", "preview-photos");
const unzip = (file, to) => { fs.rmSync(to, { recursive: true, force: true }); fs.mkdirSync(to, { recursive: true }); execFileSync(TAR, ["-xf", file, "-C", to]); return to; };
const allText = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f).toString("latin1") + fs.readFileSync(f).toString("utf8")).join("\n");
const pngSize = (file) => { const b = fs.readFileSync(file); return b.toString("ascii", 1, 4) === "PNG" ? { w: b.readUInt32BE(16), h: b.readUInt32BE(20) } : null; };

/** The test stand-in for the desktop's wallpaper (Shell/Wallpaper.cs). */
function fakeWallpaper(p, picture) {
  const file = path.join(p.dir, "wallpaper-state.json");
  const pic = path.join(p.dir, path.basename(picture));
  fs.copyFileSync(picture, pic);
  fs.writeFileSync(file, JSON.stringify({ screens: {}, fit: "fill", start: pic }));
  return { file, pic, read: () => JSON.parse(fs.readFileSync(file, "utf8")) };
}

// ── A: a desktop to share ──
const A = new Profile("desk-a").reset();
const wallA = fakeWallpaper(A, path.join(PHOTOS, "1-mountain-dusk.jpg"));
await A.start({ FULLWIDGET_TEST_WALLPAPER: wallA.file });
for (const w of ["fullwidget.calendar", "fullwidget.countdown", "fullwidget.notes", "fullwidget.todo", "fullwidget.rss"]) A.cmd(`add ${w}`);
let cc = await A.control("mine");
await cc.call("app.language", { lang: "zh-TW" });
await until("5 more widgets", async () => (await cc.state()).instances.length === 8);
// the stand-in desktop shows its picture on every screen
const screens = await cc.eval(`call("desk.exportInfo", {}).then((r) => r.screens.map((s) => s.id))`);
fs.writeFileSync(wallA.file, JSON.stringify({ screens: Object.fromEntries(screens.map((s) => [s, wallA.pic])), fit: "fill" }));

const ids = Object.fromEntries((await cc.state()).instances.map((i) => [i.widget, i.id]));
// someone's own: a city, a countdown, a feed; and what the notes and to-do keep
await cc.call("instance.setting", { id: ids["fullwidget.weather"], key: "city", value: "SECRET-CITY-Taipei" });
await cc.call("instance.setting", { id: ids["fullwidget.weather"], key: "unit", value: "f" });
await cc.call("instance.setting", { id: ids["fullwidget.countdown"], key: "title", value: "SECRET-BIRTHDAY" });
await cc.call("instance.setting", { id: ids["fullwidget.rss"], key: "url", value: "https://secret.example.com/feed" });
await cc.call("instance.setting", { id: ids["fullwidget.clock"], key: "use24h", value: false });
const notes = await A.page(widgetHost("fullwidget.notes"));
await notes.eval(`widget.storage.set("text", "SECRET-NOTE-123")`);
const todo = await A.page(widgetHost("fullwidget.todo"));
await todo.eval(`widget.storage.set("items", [{ id: "a", text: "SECRET-TODO-456", done: false }])`);
notes.close(); todo.close();
// a theme of the user's, with a tweak on the widget's own look too
await cc.call("theme.global", { id: "paper" });
await cc.call("theme.override", { key: "accentColor", value: "#2a7fc0" });
const studyTheme = (await cc.call("theme.saveAs", { name: "Study", inherit: true })).id;
await cc.call("instance.appearance", { id: ids["fullwidget.clock"], key: "radius", value: 3 });

const info = await cc.call("desk.exportInfo", { source: "" });
const weatherRow = info.widgets.find((w) => w.widget === "fullwidget.weather");
check(info.widgets.length === 8 && weatherRow.settings.find((s) => s.key === "city")?.private === true && weatherRow.settings.find((s) => s.key === "unit")?.private === false,
  "the export sheet lists the 8 widgets, the city marked as someone's own", weatherRow?.settings);
check(info.wallpaper && info.theme.id === studyTheme && !info.theme.builtin, "it knows the wallpaper and the user's theme", { wallpaper: info.wallpaper, theme: info.theme });
cc.close();

// what the export sheet would send: the personal ones left unticked, one non-personal one ticked
const out = path.join(A.dir, "study.fwdesk");
const request = path.join(A.dir, "export.json");
fs.writeFileSync(request, JSON.stringify({
  file: out, source: "", screen: info.screen, name: "Study desk", author: "Tester", description: "For a test",
  settings: { [ids["fullwidget.weather"]]: ["unit"], [ids["fullwidget.clock"]]: ["use24h"] },
  wallpaper: "file", shared: true, wallSource: "https://example.com/mountain", wallCredit: "CC0",
}));
let mark = A.log().length;
A.cmd(`desk-export ${request}`);
await A.waitLog(/Desk: wrote|Desk export \(test\) failed/, mark, 60000);
check(fs.existsSync(out), "exported to a .fwdesk", A.log().slice(mark).split("\n").filter((l) => /Desk/.test(l)));
const inside = unzip(out, path.join(A.dir, "unzipped"));
const desk = JSON.parse(fs.readFileSync(path.join(inside, "desk.json"), "utf8"));
const entries = fs.readdirSync(inside, { recursive: true }).map((f) => f.replace(/\\/g, "/")).sort();
check(entries.includes("preview.png") && entries.includes("wallpaper.jpg") && entries.includes(`themes/${studyTheme}.fwtheme`),
  "it holds its picture, the wallpaper and the theme", entries);
const pic = pngSize(path.join(inside, "preview.png"));
check(pic && Math.abs(pic.w - 1280) <= 2 && pic.h > 400, "the picture is drawn 1280 pixels across", pic);
const text = allText(inside);
check(!/SECRET-NOTE|SECRET-TODO/.test(text), "nothing the notes and to-do kept is in the file");
check(!/SECRET-CITY|SECRET-BIRTHDAY|secret\.example/.test(text), "the settings left unticked aren't in the file");
const dw = (id) => desk.widgets.find((w) => w.widget === id);
check(dw("fullwidget.weather")?.settings?.unit === "f" && dw("fullwidget.clock")?.settings?.use24h === false && dw("fullwidget.clock")?.appearance?.radius === 3,
  "the ticked settings and a widget's own look are in it", { weather: dw("fullwidget.weather")?.settings, clock: dw("fullwidget.clock") });
check(desk.widgets.length === 8 && desk.widgets.every((w) => w.from === "builtin" && w.place && ["left", "center", "right"].includes(w.place.h)),
  "each widget has its anchor", desk.widgets.map((w) => w.place));
check(desk.theme.id === studyTheme && desk.wallpaper.shared && /^https:\/\/example\.com\/mountain\/?$/.test(desk.wallpaper.source),
  "the theme and the wallpaper's say-so and source", { theme: desk.theme, wallpaper: desk.wallpaper });
await A.stop();

// the same desk as if made on 2560 × 1600 at 150%: its widgets placed as there, in the corners and middle
const big = JSON.parse(JSON.stringify(desk));
Object.assign(big.screen, { width: 1706.7, height: 1018.7, scale: 1.5, pixelWidth: 2560, pixelHeight: 1600 });
const corners = [["left", 24, "top", 24], ["left", 24, "top", 170], ["right", 24, "top", 24], ["right", 24, "bottom", 24], ["left", 24, "bottom", 24], ["center", 0, "top", 40], ["center", 0, "bottom", 24], ["left", 360, "bottom", 24]];
big.widgets.forEach((w, i) => { const [h, x, v, y] = corners[i]; Object.assign(w.place, { h, x, v, y }); });
const bigDir = path.join(A.dir, "big");
unzip(out, bigDir);
fs.writeFileSync(path.join(bigDir, "desk.json"), JSON.stringify(big, null, 2));
const bigFile = path.join(A.dir, "big.fwdesk");
fs.rmSync(bigFile, { force: true });
execFileSync(TAR, ["-a", "-c", "-f", bigFile.replace(/\.fwdesk$/, ".zip"), "-C", bigDir, ...fs.readdirSync(bigDir)]);
fs.renameSync(bigFile.replace(/\.fwdesk$/, ".zip"), bigFile);

// ── B: someone else's PC, with a desktop of its own ──
const B = new Profile("desk-b").reset();
const wallB = fakeWallpaper(B, path.join(PHOTOS, "4-night-sea.jpg"));
fs.writeFileSync(wallB.file, JSON.stringify({ screens: Object.fromEntries(screens.map((s) => [s, wallB.pic])), fit: "fit" }));
await B.start({ FULLWIDGET_TEST_WALLPAPER: wallB.file });
B.cmd("remove fullwidget.weather");
cc = await B.control("mine");
await cc.call("app.language", { lang: "zh-TW" });
await cc.call("theme.global", { id: "type" });
const before = (await cc.state()).instances.map((i) => i.id);
check(before.length === 2 && !(await cc.state()).layouts.length, "B starts with 2 widgets and no layout");

mark = B.log().length;
B.cmd(`install-desk ${bigFile}`);
const sheet = await until("the import sheet", () => cc.eval(`sheet && sheet.kind === "deskImport" ? sheet.data : null`));
check(sheet.total === 8 && sheet.widgets.every((w) => w.installed) && sheet.theme?.carried && !sheet.theme.installed && sheet.wallpaper?.file && sheet.preview?.startsWith("data:image/png"),
  "the sheet shows the desk: its widgets, its theme to install, its wallpaper and picture",
  { total: sheet.total, theme: sheet.theme, wallpaper: sheet.wallpaper, preview: !!sheet.preview });
check(sheet.made.width === 2560 && sheet.made.scale === 150 && sheet.before === "原來的桌面", "made on 2560 × 1600 at 150%; the desktop now stays as 原來的桌面", sheet.made);

// a look over the screen, the control center out of the way
await cc.eval(`document.querySelector('#sheet [data-action=sheetDeskWallUse]').click(), true`);
await cc.eval(`document.querySelector('#sheet [data-action=sheetDeskLook]').click(), true`);
const over = await B.page("desk.fullwidget.local", { timeout: 20000, ready: "document.querySelectorAll('.card').length === 8" });
const seen = await until("the widgets in the look", () => over.eval(`(() => { const f = [...document.querySelectorAll('.card iframe')];
  return f.length === 8 && f.every((x) => x.contentDocument && x.contentDocument.readyState === 'complete' && x.contentWindow.widget) ? { frames: f.length, walled: document.body.classList.contains('walled'), bar: !!document.getElementById('bar') } : null; })()`), 30000);
check(seen.walled && seen.bar, "over the screen: the 8 widgets running, on the desk's wallpaper, with the buttons", seen);
check(/Control center: out of the way/.test(B.log().slice(mark)), "the control center stepped aside meanwhile");
const lookWall = wallB.read();
check(Object.values(lookWall.screens).every((f) => f === wallB.pic), "looking changes nothing yet: the wallpaper is as it was");
check((await cc.state()).instances.length === 2, "and no widgets were added");
// apply from there
await over.eval(`document.querySelector('#bar [data-id=apply]').click(), true`);
over.close();
await B.waitLog(/Desk: applied/, mark, 20000);
await B.waitLog(/Control center: back/, mark, 10000);
let st = await until("the new layout in the state", async () => { const s = await cc.state(); return s.layouts.length === 2 && s.activeLayout ? s : null; });
const lay = Object.fromEntries(st.layouts.map((l) => [l.name, l]));
check(lay["原來的桌面"] && lay["Study desk"] && st.activeLayout === lay["Study desk"].id, "applied as a new layout, the desktop as it was kept as 原來的桌面", st.layouts);
const added = st.instances.filter((i) => !before.includes(i.id));
check(added.length === 8 && added.every((i) => !i.off) && st.instances.filter((i) => before.includes(i.id)).every((i) => i.off),
  "its 8 widgets are on, B's own 2 off in it", st.instances.map((i) => [i.widget, i.off]));
const themeNow = st.themeId;
check(st.themes.some((t) => t.id === studyTheme) && themeNow === studyTheme, "its theme is installed and in use", themeNow);
check(added.find((i) => i.widget === "fullwidget.clock").overrides.radius === 3 && added.find((i) => i.widget === "fullwidget.weather").settings.unit === "f",
  "with the settings and look it was shared with");
check(!added.find((i) => i.widget === "fullwidget.weather").settings.city, "and nothing that was left out (the city is unset)");

// where they are: inside this screen's work area, none on top of another
const scr = await cc.eval(`({ dpr: devicePixelRatio, x: screen.availLeft, y: screen.availTop, w: screen.availWidth, h: screen.availHeight })`);
const cards = added.map((i) => ({ id: i.widget, x: (i.x / scr.dpr) - scr.x, y: (i.y / scr.dpr) - scr.y, w: i.width, h: i.height }));
const inside2 = cards.every((c) => c.x >= -1 && c.y >= -1 && c.x + c.w <= scr.w + 1 && c.y + c.h <= scr.h + 1);
const overlaps = cards.flatMap((a, i) => cards.slice(i + 1).filter((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h).map((b) => a.id + "/" + b.id));
check(inside2 && overlaps.length === 0, `a desk from 2560 × 1600 @150% on this ${scr.w} × ${scr.h} DIP screen: all inside, none overlap`, { cards, overlaps });
const order = (a, b) => cards.find((c) => c.id === a).x + cards.find((c) => c.id === a).w / 2 < cards.find((c) => c.id === b).x + cards.find((c) => c.id === b).w / 2;
check(order(desk.widgets[0].widget, desk.widgets[2].widget) && order(desk.widgets[4].widget, desk.widgets[3].widget), "left stays left of right");

// the wallpaper: the desk's now; 原來的桌面 keeps the one there was
let wb = wallB.read();
const deskWall = Object.values(wb.screens)[0];
check(deskWall.includes(path.join("desk-b", "wallpapers")) && fs.readFileSync(deskWall).equals(fs.readFileSync(path.join(PHOTOS, "1-mountain-dusk.jpg"))), "the desk's wallpaper is up", deskWall);
const cfg = await B.savedConfig();
const beforeLayout = cfg.layouts.find((l) => l.name === "原來的桌面");
check(beforeLayout.wallpaper && fs.readFileSync(path.join(B.dir, "wallpapers", beforeLayout.wallpaper.file)).equals(fs.readFileSync(wallB.pic)) && beforeLayout.wallpaper.fit === "fit",
  "原來的桌面 keeps the wallpaper there was, and how it was shown", beforeLayout.wallpaper);
check(!fs.readdirSync(path.join(B.dir, "widgets", ".install")).length, "nothing left in the staging folder");

// back to the desktop as it was: widgets, theme and wallpaper
await cc.call("layout.switch", { id: lay["原來的桌面"].id });
st = await until("switched back", async () => { const s = await cc.state(); return s.activeLayout === lay["原來的桌面"].id ? s : null; });
await sleep(500);
st = await cc.state();
check(st.instances.filter((i) => before.includes(i.id)).every((i) => !i.off) && st.instances.filter((i) => !before.includes(i.id)).every((i) => i.off),
  "switching back: B's own 2 widgets on again, the desk's off", st.instances.map((i) => [i.widget, i.off]));
check(st.themeId === "type", "the theme is back", st.themeId);
wb = wallB.read();
check(fs.readFileSync(Object.values(wb.screens)[0]).equals(fs.readFileSync(wallB.pic)) && wb.fit === "fit", "and the wallpaper", wb);
// and to the desk again
await cc.call("layout.switch", { id: lay["Study desk"].id });
await until("the desk again", async () => (await cc.state()).themeId === studyTheme);
check(fs.readFileSync(Object.values(wallB.read().screens)[0]).equals(fs.readFileSync(path.join(PHOTOS, "1-mountain-dusk.jpg"))), "switching to the desk again brings its wallpaper");
const storage = path.join(B.dir, "storage");
check(!/SECRET/.test(fs.existsSync(storage) ? allText(storage) : ""), "B's widgets keep nothing of A's");

// a backup takes the wallpapers along
const backup = path.join(B.dir, "b.fwbackup");
B.cmd(`backup ${backup}`);
await until("the backup", async () => fs.existsSync(backup));
await sleep(500);
const bk = unzip(backup, path.join(B.dir, "backup-unzipped"));
check(fs.existsSync(path.join(bk, "wallpapers")) && fs.readdirSync(path.join(bk, "wallpapers")).length === 2, "a backup holds the layouts' wallpapers", fs.existsSync(path.join(bk, "wallpapers")) && fs.readdirSync(path.join(bk, "wallpapers")));

// a file that isn't a desk is refused, and nothing changes
fs.writeFileSync(path.join(B.dir, "bad.fwdesk"), "not a zip");
B.cmd(`install-desk ${path.join(B.dir, "bad.fwdesk")}`);
const err = await until("the error sheet", () => cc.eval(`sheet && sheet.kind === "error" ? sheet.data.message : null`));
check(/桌面方案/.test(err), "a broken .fwdesk is refused with a message", err);
cc.close();
await B.stop();
finish();
