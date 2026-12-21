// 2.0 stage 7: context automation (App.Automation.cs, Core/Rules.cs) and 一瞥 (App.Glance.cs), in
// the real app. The situation the rules see comes from a file (FULLWIDGET_TEST_FACTS) the test
// rewrites, and what the rules want is done after 0.8 s instead of 3 (FULLWIDGET_TEST_SETTLE_MS).
//   node tests/e2e/automation.mjs        (the Debug build: dotnet build src/FullWidget)
// Covers: a layout switched and switched back; left alone when the user switched meanwhile; a theme
// with its tweaks; widgets shown only while a rule holds, and hidden while one does; the switch
// turning everything back; what's held surviving a restart; a deleted layout forgotten by the rules;
// the 自動切換 page (examples, chips, the editor beside them); and 一瞥 lifting every widget.
// 一瞥 dims the screens for a moment while it runs.
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep } from "./lib.mjs";

const p = new Profile("automation").reset();
const FACTS = path.join(p.dir, "facts.json");
const facts = (f) => fs.writeFileSync(FACTS, JSON.stringify({ app: "code.exe", now: "2026-12-07T10:00:00", screens: 1, ...f }));
const until = async (what, fn, timeout = 10000) => {
  const end = Date.now() + timeout;
  let last;
  while (Date.now() < end) { last = await fn().catch((e) => e); if (last && !(last instanceof Error)) return last; await sleep(200); }
  throw new Error("timed out: " + what + (last instanceof Error ? ` (${last.message})` : ""));
};
const windows = async () => {
  const out = path.join(p.dir, "windows.json");
  fs.rmSync(out, { force: true });
  p.cmd(`dump-windows ${out}`);
  return until("the windows", async () => fs.existsSync(out) && JSON.parse(fs.readFileSync(out, "utf8")));
};
const shown = async (id) => (await windows()).find((w) => w.id === id)?.shown;

facts({});
await p.start({ FULLWIDGET_TEST_FACTS: FACTS, FULLWIDGET_TEST_SETTLE_MS: "800", FULLWIDGET_TEST_CLIPBOARD: "0" });
for (const w of ["fullwidget.clock", "fullwidget.media", "fullwidget.sysinfo"]) p.cmd("add " + w);
p.cmd("layout-new work");
p.cmd("layout-new games");
p.cmd("layout-new calm");
p.cmd("layout work");

let cc = await p.control("auto");
// (a fresh profile starts with a few widgets of its own: the ones added here are the last of each)
const ours = (s) => s.layouts.filter((l) => ["work", "games", "calm"].includes(l.name));
let S = await until("the widgets and layouts", async () => { const s = await cc.state(); return ours(s).length === 3 && s.activeLayout === ours(s)[0].id && s; });
const L = Object.fromEntries(ours(S).map((l) => [l.name, l.id]));
const W = Object.fromEntries(["clock", "media", "sysinfo"].map((k) => [k, S.instances.findLast((i) => i.widget === "fullwidget." + k).id]));
const active = async () => (await cc.state()).activeLayout;

// ── the page with no rules: what it's for, and examples ──
console.log("== the page, empty");
check(await cc.eval(`document.querySelectorAll('.au-tpl').length`) === 6, "five examples and a blank rule to start from");
check(await cc.eval(`!document.querySelector('.au-now')`), "nothing about now while there are no rules");

// ── a layout while a program is in front ──
console.log("== a layout while a game is in front");
const game = await cc.call("rule.save", { rule: { id: "game", name: "Game", when: [{ kind: "app", apps: ["Steam"] }], then: { layout: L.games } } });
check(game.when[0].apps[0] === "steam.exe", "the program is kept as its file name", game.when[0].apps);
await sleep(1500);
check(await active() === L.work, "nothing changes while the game isn't in front");
facts({ app: "steam.exe" });
await sleep(300);
check(await active() === L.work, "not at once: it waits a moment");
await until("the games layout", async () => await active() === L.games);
S = await cc.state();
check(S.automation.matching.includes("game") && S.automation.held?.layout === L.games, "the rule holds, and the switch is remembered", S.automation);
check(await cc.eval(`!!document.querySelector('[data-key="rule-game"].holding .rule-state')`), "its card says it holds");
check(await cc.eval(`document.querySelector('.au-now dd')?.textContent`) === "steam", "現在 shows the program in front");
facts({ app: "code.exe" });
await until("back to work", async () => await active() === L.work);
check((await p.savedConfig()).autoHeld == null, "nothing held any more");

console.log("== switched by hand meanwhile: left alone");
facts({ app: "steam.exe" });
await until("the games layout", async () => await active() === L.games);
p.cmd("layout calm");
await until("calm", async () => await active() === L.calm);
facts({ app: "code.exe" });
await sleep(2500);
check(await active() === L.calm, "the layout the user picked stays when the rule lets go");
check((await cc.state()).automation.held == null, "and the rules forget what they switched from");
p.cmd("layout work");
await until("work", async () => await active() === L.work);

// ── a theme, with the tweaks on the one before ──
console.log("== a theme at night");
await cc.call("theme.override", { key: "accentColor", value: "#ff3366" });
await cc.call("rule.save", { rule: { id: "night", name: "Night", when: [{ kind: "time", from: "22:00", to: "06:00" }], then: { theme: "paper" } } });
facts({ now: "2026-12-07T23:30:00" });
S = await until("paper", async () => { const s = await cc.state(); return s.themeId === "paper" && s; });
check(Object.keys(S.themeOverrides).length === 0, "the tweaks are off with the other theme", S.themeOverrides);
facts({ now: "2026-12-08T03:00:00" }); // past midnight: still the night that began on Monday
await sleep(1500);
check((await cc.state()).themeId === "paper", "still night after midnight");
facts({ now: "2026-12-08T09:00:00" });
S = await until("the theme back", async () => { const s = await cc.state(); return s.themeId === "instrument" && s; });
check(S.themeOverrides.accentColor === "#ff3366", "the theme comes back with its tweaks", S.themeOverrides);

// ── widgets shown only while one rule holds, hidden while another does ──
console.log("== widgets shown and hidden");
await cc.call("rule.save", { rule: { id: "music", name: "Music", when: [{ kind: "media" }], then: { show: [W.media] } } });
await cc.call("rule.save", { rule: { id: "battery", name: "Battery", when: [{ kind: "power", value: "battery" }], then: { hide: [W.clock, W.sysinfo] } } });
await until("the player hidden", async () => (await shown(W.media)) === false);
check(await shown(W.clock) && await shown(W.sysinfo), "the others stay while nothing hides them");
S = await cc.state();
check(S.instances.find((i) => i.id === W.media).ruleHidden, "My widgets knows the rules hide it");
facts({ playing: true });
await until("the player shown", async () => (await shown(W.media)) === true);
facts({ playing: true, battery: true });
await until("the monitors hidden", async () => (await shown(W.clock)) === false && (await shown(W.sysinfo)) === false);
check(await shown(W.media), "the player still shows");
check(!fs.readFileSync(path.join(p.dir, "config.json"), "utf8").includes('"off":true'), "hiding isn't saved: nothing is turned off");

// ── the switch: everything back ──
console.log("== the switch");
facts({ app: "steam.exe", now: "2026-12-07T23:00:00", battery: true });
await until("all of it on", async () => { const s = await cc.state(); return s.activeLayout === L.games && s.themeId === "paper"; });
await cc.call("automation.on", { on: false });
S = await until("all of it back", async () => { const s = await cc.state(); return s.activeLayout === L.work && s.themeId === "instrument" && s; });
check(S.themeOverrides.accentColor === "#ff3366", "with the tweaks");
check(await shown(W.clock) && await shown(W.media), "the widgets back, the player too");
check(await cc.eval(`!!document.querySelector('.au-offnote') && !document.querySelector('.au-now')`), "the page says the rules are off");
await cc.call("automation.on", { on: true });
await until("on again at once", async () => await active() === L.games);

// ── held through a restart ──
console.log("== a restart");
cc.close();
await p.stop();
check(p.config().autoHeld?.layout === L.games && p.config().autoHeld?.baseLayout === L.work, "what's held is written down", p.config().autoHeld);
facts({});
await p.start({ FULLWIDGET_TEST_FACTS: FACTS, FULLWIDGET_TEST_SETTLE_MS: "800", FULLWIDGET_TEST_CLIPBOARD: "0" });
cc = await p.control("auto");
S = await until("back after the restart", async () => { const s = await cc.state(); return s.activeLayout === L.work && s.themeId === "instrument" && s; });
check(S.themeOverrides.accentColor === "#ff3366", "the theme's tweaks too");
await until("the clock back", async () => (await shown(W.clock)) === true);

// ── a layout deleted: the rules forget it ──
console.log("== a layout deleted");
// deleted in the list of layouts: its row goes at once, the others stay as they are
await cc.eval(`openSheet("layoutManage")`);
const rowsNow = () => cc.eval(`[...document.querySelectorAll('#sheet .lay-row')].map((r) => r.dataset.key.slice(4))`);
const rowsBefore = await rowsNow();
await cc.eval(`document.querySelector('#sheet .lay-name[data-id="${L.calm}"]').value = "being typed"`);
const del = `document.querySelector('#sheet [data-action="sheetLayoutDelete"][data-id="${L.games}"]')`;
await cc.eval(`${del}.focus(), ${del}.click()`);
check((await rowsNow()).length === rowsBefore.length, "one press only asks");
await cc.eval(`${del}.click()`);
await until("the row gone", async () => !(await rowsNow()).includes(L.games), 3000);
check((await rowsNow()).join() === rowsBefore.filter((x) => x !== L.games).join(), "a layout deleted leaves the open list at once, only it", await rowsNow());
check(await cc.eval(`document.querySelector('#sheet .lay-name[data-id="${L.calm}"]').value === "being typed" && document.getElementById("sheet").contains(document.activeElement)`), "a name being typed in another row stays, and so does the keyboard's place");
await cc.eval(`document.querySelector('#sheet .lay-name[data-id="${L.calm}"]').value = "calm", closeSheet()`);
S = await until("forgotten", async () => { const s = await cc.state(); return !s.automation.rules.find((r) => r.id === "game").then.layout && s; });
check(await cc.eval(`document.querySelector('[data-key="a-game-layout"]') == null`), "the rule shows no layout (deleted, not waiting to be picked)");
for (const r of S.automation.rules) await cc.call("rule.delete", { id: r.id });

// ── the page: an example, chips and the editor beside them ──
console.log("== the page");
const click = (sel) => cc.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
const text = (sel) => cc.eval(`document.querySelector(${JSON.stringify(sel)})?.textContent?.trim() ?? null`);
const rules = async () => (await cc.state()).automation.rules;
await until("the examples", async () => await cc.eval(`document.querySelectorAll('.au-tpl').length === 6`));
check(await click('.au-tpl[data-tpl="night"]'), "the night example");
let night = (await until("the rule", async () => (await rules()).length === 1 && await rules()))[0];
check(night.when[0].kind === "time" && !night.then.theme, "is a time, and a theme still to pick (the dark one is in use already)", night);
await until("the themes to pick from", async () => await cc.eval(`!!document.querySelector('.au-pop .opt[data-v="paper"]')`));
await click('.au-pop .opt[data-v="paper"]');
night = await until("the theme kept", async () => (await rules())[0].then.theme === "paper" && (await rules())[0]);
check(await cc.eval(`!document.querySelector('.au-pop.on')`), "picking one closes the editor");
check(await click(`[data-key="c-${night.id}-0"]`), "its time opens");
await until("the editor", async () => await cc.eval(`!!document.getElementById('au-from')`));
await cc.eval(`(() => { const f = document.getElementById('au-from'), t = document.getElementById('au-to');
  f.value = '21:30'; t.value = '6:00'; t.dispatchEvent(new Event('change', { bubbles: true })); })()`);
await click('.au-day[data-v="6"]');
await click('.au-day[data-v="7"]');
night = await until("the time kept", async () => { const r = (await rules())[0]; return r.when[0].from === "21:30" && r.when[0].to === "06:00" && r.when[0].days?.join() === "6,7" && r; });
check(/^(週末|周末|Weekends) 21:30–06:00$/.test(await text(`[data-key="c-${night.id}-0"]`)), "the chip reads 週末 21:30–06:00", await text(`[data-key="c-${night.id}-0"]`));
await cc.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
await until("closed", async () => await cc.eval(`!document.querySelector('.au-pop.on')`));

console.log("== an example with something to pick");
check(await click('[data-key="au-new"]'), "新增規則 opens the examples");
await until("the list", async () => await cc.eval(`!!document.querySelector('.au-pop .opt[data-tpl="game"]')`));
await click('.au-pop .opt[data-tpl="game"]');
const gameId = (await until("the game rule", async () => (await rules()).length === 2 && await rules()))[1].id;
await until("the program editor", async () => await cc.eval(`!!document.getElementById('au-app')`));
await cc.eval(`document.getElementById('au-app').value = 'C:\\\\Games\\\\Steam.EXE'`);
await click('[data-action="au:appAdd"]');
await until("the program kept", async () => (await rules())[1].when[0].apps?.[0] === "steam.exe");
check((await text(`[data-key="c-${gameId}-0"]`)).includes("steam"), "the chip names it", await text(`[data-key="c-${gameId}-0"]`));
check(await cc.eval(`document.querySelector('[data-key="a-${gameId}-layout"]').classList.contains('warn')`), "the layout is still to pick, and says so");
await click(`[data-key="a-${gameId}-layout"]`);
await until("the layouts", async () => await cc.eval(`document.querySelectorAll('.au-pop .opt[data-action="au:pick"]').length >= 2`));
await click(`.au-pop .opt[data-v="${L.calm}"]`);
await until("the layout kept", async () => (await rules())[1].then.layout === L.calm);
check(await cc.eval(`!document.querySelector('[data-key="a-${gameId}-layout"]').classList.contains('warn')`), "the chip is filled in");

console.log("== a second condition, and 或");
await click(`[data-key="ca-${gameId}"]`);
await until("the kinds", async () => await cc.eval(`!!document.querySelector('.au-pop .opt[data-kind="fullscreen"]')`));
await click('.au-pop .opt[data-kind="fullscreen"]');
await until("two conditions", async () => (await rules())[1].when.length === 2);
check(/^(且|and)$/.test(await text(`[data-key="rule-${gameId}"] .join`)), "joined by 且");
await click(`[data-key="rule-${gameId}"] .join`);
await until("或", async () => (await rules())[1].match === "any");
check(/^(或|or)$/.test(await text(`[data-key="rule-${gameId}"] .join`)), "and now by 或");

console.log("== order, the name, off and delete");
await click(`[data-key="rule-${gameId}"] [data-by="-1"]`);
await until("moved up", async () => (await rules())[0].id === gameId);
await cc.eval(`(() => { const n = document.querySelector('[data-key="rule-${gameId}"] .rule-name'); n.focus(); n.value = '打機'; n.dispatchEvent(new Event('input', { bubbles: true })); })()`);
await until("the name kept", async () => (await rules())[0].name === "打機");
await click(`[data-key="rule-${gameId}"] .rule-tools .switch`);
await until("off", async () => (await rules())[0].on === false);
check(await cc.eval(`document.querySelector('[data-key="rule-${gameId}"]').classList.contains('off')`), "the card looks off");
// A state the host sent before it got a change made here (the control center sends one 120 ms
// after the last change, so one can cross the switch pressed right then) doesn't show the rule as
// it was: while the switch's save is on its way, that rule stays as it is here.
const crossed = await cc.eval(`(() => {
  document.querySelector('[data-key="rule-${gameId}"] .rule-tools .switch').click();   // on, its save on the way
  const old = structuredClone(S); old.automation.rules[0].on = false;                // what the host had a moment ago
  auKeepUnsaved(old);
  return { kept: old.automation.rules[0].on, waiting: auUnsaved.has('${gameId}') };
})()`);
check(crossed.kept === true && crossed.waiting, "a state from before the switch keeps the rule on while its save is on its way", crossed);
await until("on, and kept", async () => (await rules())[0].on === true && await cc.eval(`!auUnsaved.size`));
check(await cc.eval(`!document.querySelector('[data-key="rule-${gameId}"]').classList.contains('off')`), "the card is on");
await click(`[data-key="rule-${gameId}"] .rule-tools .switch`);
await until("off again", async () => (await rules())[0].on === false);
await click(`[data-key="rule-${gameId}"] .au-del`);
check((await rules()).length === 2, "one click only asks");
await click(`[data-key="rule-${gameId}"] .au-del`);
await until("deleted", async () => (await rules()).length === 1);
const saved = await p.savedConfig();
check(saved.rules.length === 1 && saved.rules[0].when[0].days.join() === "6,7", "config.json has what's left", saved.rules);

// ── 一瞥 ──
console.log("== 一瞥");
p.cmd("hide-all");
await until("all hidden", async () => (await windows()).every((w) => !w.shown));
let mark = p.log().length;
p.cmd("shortcut glance");
await p.waitLog(/一瞥: \d+ widget\(s\) up/, mark);
let ws = await windows();
check(ws.length >= 3 && ws.every((w) => w.shown && w.topmost), "every widget up, above every window, hidden ones too", ws);
await until("the control center to know", async () => (await cc.state()).glancing);
mark = p.log().length;
p.cmd("shortcut glance");
await p.waitLog(/一瞥: over/, mark);
ws = await windows();
check(ws.every((w) => !w.shown && !w.topmost), "pressed again: back as they were", ws);
p.cmd("show-all");
await until("all shown", async () => (await windows()).every((w) => w.shown));
ws = await windows();
check(ws.every((w) => !w.topmost), "on the desktop layer again");

cc.close();
await p.stop();
finish();
