// Pages that don't load the first time (ST-14, Windows/PageLoad.cs and PageWatch.cs): a widget told to
// reload while its page was still on its way used to stay on about:blank for good, as when the
// language changes just after widgets were added.
//   node tests/e2e/page-load.mjs        (the Debug build: dotnet build src/FullWidget; takes ~1 min)
// "test-load <what>" (Debug builds only, Windows/LoadFault.cs) makes the first navigation of every
// page go wrong once. Three copies run side by side, on their own DevTools ports.
import path from "node:path";
import { Profile, DEBUG_EXE, check, finish, sleep, widgetHost } from "./lib.mjs";

const PORT = Number(process.env.E2E_PORT) || 9333;
const exe = process.env.FW_EXE ? path.resolve(process.env.FW_EXE) : DEBUG_EXE; // another build, to see that it fails there
const FIVE = ["fullwidget.calendar", "fullwidget.countdown", "fullwidget.notes", "fullwidget.todo", "fullwidget.rss"];
const until = async (fn, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { const v = await fn().catch(() => null); if (v) return v; await sleep(250); }
  return null;
};
const answers = (pg) => pg.eval(`new Promise((ok) => { widget.storage.get("x").then(() => ok(true), () => ok(false)); setTimeout(() => ok(false), 5000); })`);
/** Which of these widgets have a page that is there and gets answers from FullWidget (asked again
    when the page was just being reloaded), in this language when one is given. */
async function working(p, widgets, locale) {
  const ok = await Promise.all(widgets.map((w) => until(async () => {
    const pg = await p.page(widgetHost(w), { timeout: 3000 });
    try { return await answers(pg) && (!locale || await pg.eval("widget.locale") === locale) ? w : null; } finally { pg.close(); }
  })));
  return ok.filter(Boolean);
}

/** Widgets: each fault, and the real thing (the language changed while widgets load). */
async function widgets() {
  const p = new Profile("page-load", { port: PORT, exe }).reset();
  await p.start();
  const kinds = { early: "fullwidget.calculator", ask: "fullwidget.analogclock", reload: "fullwidget.stopwatch", stop: "fullwidget.quote" };
  const have = new Set((await (await p.control("mine")).state()).catalog?.map((m) => m.id) ?? []);
  const spare = [...have].filter((id) => /^fullwidget\./.test(id) && !FIVE.includes(id) && !/clock$|weather|sysinfo/.test(id));
  for (const k of Object.keys(kinds)) if (have.size && !have.has(kinds[k])) kinds[k] = spare.pop();
  let mark = p.log().length;
  for (const [kind, w] of Object.entries(kinds)) { p.cmd("test-load " + kind); p.cmd("add " + w); }
  p.cmd("test-load off");
  const up = await working(p, Object.values(kinds));
  for (const [kind, w] of Object.entries(kinds)) check(up.includes(w), `"${kind}": the widget's page is there and answers (${w})`);
  let log = p.log().slice(mark);
  check(new RegExp(`\\[${kinds.stop}\\] the page didn't load \\(\\w+\\); trying again \\(1/3\\)`).test(log) && log.includes(`[${kinds.stop}] the page loaded after 1 more try`),
    "app.log tells about the page that was tried again", log.split("\n").filter((l) => /didn't load|more tr/.test(l)));
  check(!log.includes(`[${kinds.ask}] blocked navigation`) && !log.includes(`[${kinds.ask}] the page didn't load`),
    "a reload asked for by FullWidget doesn't stop the page any more");

  // the real thing, as desks.mjs did it
  mark = p.log().length;
  const cc = await p.control("mine");
  const langs = ["en", "zh-TW", "zh-CN"];
  for (const w of FIVE) p.cmd("add " + w);
  for (const lang of langs) await cc.call("app.language", { lang });
  const all = [...FIVE, "fullwidget.clock", "fullwidget.weather", "fullwidget.sysinfo", ...Object.values(kinds)];
  const five = await working(p, all, "zh-CN");
  check(five.length === all.length, "five widgets added while the language changes three times: all widgets are there, in the last language", all.filter((w) => !five.includes(w)));
  log = p.log().slice(mark);
  check(!/\[ERROR\]|blocked navigation/.test(log), "no error and no blocked navigation in app.log", log.split("\n").filter((l) => /\[ERROR\]|blocked/.test(l)));

  // a widget still can't leave its own origin
  const notes = await p.page(widgetHost("fullwidget.notes"));
  for (const to of ["https://example.com/", "about:blank", `https://${widgetHost("fullwidget.todo")}/index.html`, "file:///C:/Windows/win.ini"]) {
    mark = p.log().length;
    await notes.eval(`void (location.href = ${JSON.stringify(to)})`).catch(() => {});
    const said = to.startsWith("file:") ? !(await sleep(700)) : !!await until(async () => p.log().slice(mark).includes("[fullwidget.notes] blocked navigation to " + to), 5000);
    const at = await notes.eval("location.href");
    check(at.startsWith(`https://${widgetHost("fullwidget.notes")}/`) && said, `a widget can't go to ${to}`, { at, said });
  }
  check(await answers(notes), "and goes on working");
  notes.close(); cc.close();
  await p.stop();
}

/** FullWidget's own pages, and the widgets there from the start, with the same fault for all of them. */
async function own(kind, port) {
  const p = new Profile("page-load-" + kind, { port, exe }).reset();
  await p.start({ FULLWIDGET_TEST_LOAD: kind });
  const up = await working(p, ["fullwidget.clock", "fullwidget.weather", "fullwidget.sysinfo"]);
  check(up.length === 3, `"${kind}" at the start: the first widgets are there`, up);
  p.cmd("guide");
  const cc = await p.control("mine").catch(() => null);
  check(!!cc, `"${kind}": the control center comes up`);
  cc?.close();
  const docs = await p.page("docs.fullwidget.local", { ready: "document.querySelectorAll('a[data-id]').length > 0" }).catch(() => null);
  check(!!docs, `"${kind}": the developer guide comes up`);
  // asked for again until it's seen open: it closes when another window takes the focus, such as the other copy's
  const menu = await until(async () => {
    p.cmd("menu tray 300 300");
    return p.page("menu.fullwidget.local", { timeout: 1500, ready: "document.querySelectorAll('button, [role^=menuitem]').length > 3" });
  });
  p.cmd("menu close");
  check(!!menu, `"${kind}": the tray menu opens`);
  menu?.close();
  p.cmd("workshop");
  const workshop = await p.page("workshop.fullwidget.local", { ready: "document.querySelectorAll('button').length > 3" }).catch(() => null);
  check(!!workshop, `"${kind}": the workshop comes up`);
  workshop?.close();
  // a page that is quick may be there before the fault; the ones it hit were asked for again
  const hit = ["Control center", "Docs", "Menu", "Workshop"].filter((n) => p.log().includes(`${n}: the page didn't load`));
  check(hit.length > 0 && await until(async () => hit.every((n) => p.log().includes(`${n}: the page started after 1 reload(s)`))),
    `"${kind}": the pages it stopped (${hit.join(", ")}) started on the second try`, p.log().split("\n").filter((l) => /reload\(|reloading|didn't load/.test(l)));
  if (docs) {
    // links within the guide aren't loads of the page: nothing reloads it
    const mark = p.log().length;
    await docs.eval(`window.__same = 1; document.querySelector('a[data-id]').click()`);
    await sleep(6500);
    check(await docs.eval("window.__same === 1") && !/Docs:/.test(p.log().slice(mark)), `"${kind}": a link within the guide doesn't reload it`);
    docs.close();
  }
  await p.stop();
}

await Promise.all([widgets(), own("reload", PORT + 1), own("stop", PORT + 2)]);
finish();
