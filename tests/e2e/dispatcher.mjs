// Widgets' slow calls run off the UI thread with a time limit (Bridge/BridgeDispatcher.cs, ST-02):
// a stuck call fails only for the widget that made it, and every other widget goes on answering.
//   node tests/e2e/dispatcher.mjs          (the Debug build: dotnet build src/FullWidget)
// 1. calls that now go through it still work: system info, a shell icon, a web request
// 2. a call stuck for 6 s with a 2 s limit: that widget gets an error after 2 s; meanwhile the
//    other widget's calls answer at once and the UI thread never stops; app.log says both
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const p = new Profile("dispatcher").reset();
await p.start();
for (const id of ["fullwidget.sysinfo", "fullwidget.launcher", "fullwidget.weather"]) p.cmd("add " + id);
const sys = await p.page(widgetHost("fullwidget.sysinfo"));
const launcher = await p.page(widgetHost("fullwidget.launcher"));
const weather = await p.page(widgetHost("fullwidget.weather"));

// 1. the calls still work
const info = await sys.eval(`widget.system.info().then((i) => i.cpu && i.os ? "ok" : JSON.stringify(i), (e) => "error: " + e.message)`);
check(info === "ok", "system.info answers", info);
const adapters = await sys.eval(`widget.system.adapters().then((a) => Array.isArray(a.adapters) ? "ok" : "bad", (e) => "error: " + e.message)`);
check(adapters === "ok", "system.adapters answers", adapters);
const icon = await launcher.eval(`widget.shell.info("C:\\\\Windows\\\\notepad.exe").then((i) => i.icon && i.icon.length > 100 ? "ok" : JSON.stringify(i).slice(0, 80), (e) => "error: " + e.message)`);
check(icon === "ok", "shell.info gives notepad's icon (on a shell thread)", icon);
const fetched = await weather.eval(`widget.fetch("https://api.open-meteo.com/v1/forecast?latitude=25&longitude=121&current=temperature_2m").then((r) => r.status, (e) => "error: " + e.message)`);
check(fetched === 200, "widget.fetch goes out and comes back", fetched);
const denied = await weather.eval(`widget.fetch("https://example.com/").then(() => "allowed", (e) => e.message)`);
check(/permission denied/.test(denied), "and a host it didn't declare is still refused", denied);

// 2. a stuck call
const mark = p.log().length;
await sys.eval(`window.__hang = new Promise((ok) => {
  const t0 = performance.now();
  chrome.webview.addEventListener("message", (e) => { if (e.data && e.data.id === 990001) ok({ ms: Math.round(performance.now() - t0), e: e.data.e, r: e.data.r }); });
  chrome.webview.postMessage({ id: 990001, m: "test.hang", p: { ms: 6000, limit: 2000 } });
}); true`);
const times = [];
for (let i = 0; i < 8; i++) {
  times.push(await launcher.eval(`(async () => { const t0 = performance.now(); await widget.storage.get("x"); return Math.round(performance.now() - t0); })()`));
  await sleep(250);
}
check(Math.max(...times) < 300, "meanwhile another widget's calls answer at once", times.join(", ") + " ms");
const hang = await sys.eval(`window.__hang`);
check(hang.e && /took longer than 2\.0 s/.test(hang.e), "the stuck call fails for its own widget", JSON.stringify(hang));
check(hang.ms >= 1900 && hang.ms < 3500, "after its 2 s limit", hang.ms + " ms");
const again = await sys.eval(`widget.system.info().then(() => "ok", (e) => "error: " + e.message)`);
check(again === "ok", "and that widget's other calls still answer", again);
const log = await p.waitLog(/test\.hang: ended after/, mark, 15000);
check(/fullwidget\.sysinfo calls test\.hang: no answer in 2\.0 s/.test(log), "app.log says it ran out of time");
check(/fullwidget\.sysinfo calls test\.hang: ended after 6\.\d s/.test(log), "and when it ended in the background");
check(!/UI thread hasn't answered/.test(log), "the UI thread never stopped");

check(!/\[ERROR\]/.test(p.log()), "no errors in the log");
for (const pg of [sys, launcher, weather]) pg.close();
await p.stop();
finish();
