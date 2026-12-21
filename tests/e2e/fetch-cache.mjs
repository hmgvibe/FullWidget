// widget.fetch sharing: the weather, forecast and air quality widgets, started together, send
// one request per distinct url (the same place is looked up by all three).
//   node tests/e2e/fetch-cache.mjs        (the Debug build: dotnet build src/FullWidget)
// Runs twice on the same widgets: with sharing off (FULLWIDGET_NO_FETCH_SHARE) to count what was
// sent before, then with it on. Uses port 9341, so it can run beside another copy on 9333.
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep } from "./lib.mjs";

const IDS = ["fullwidget.weather", "fullwidget.forecast", "fullwidget.airquality"];

async function run(name, env) {
  const p = new Profile(name, { port: 9341 }).reset();
  fs.writeFileSync(path.join(p.dir, "config.json"), JSON.stringify({
    version: 2, firstRunDone: true, themeId: "instrument", autoUpdateCheck: false, widgetUpdateCheck: false,
    hotkeys: { toggleAll: "", glance: "", notes: "", todo: "" },
  }));
  await p.start({ FULLWIDGET_LOG_FETCH: "1", ...env });
  const mark = p.log().length;
  for (const id of IDS) p.cmd("add " + id);
  // each widget has drawn its data: the weather text appears once its last request is answered
  const end = Date.now() + 40000;
  let urls = [];
  while (Date.now() < end) {
    await sleep(1000);
    urls = [...p.log().slice(mark).matchAll(/fetch: GET (\S+)/g)].map((m) => m[1]);
    if (urls.some((u) => u.includes("air-quality-api")) && urls.some((u) => /api\.open-meteo\.com\/v1\/forecast.*forecast_days=7/.test(u))
      && urls.some((u) => /forecast_days=2/.test(u))) break;
  }
  await sleep(4000); // anything still to come
  urls = [...p.log().slice(mark).matchAll(/fetch: GET (\S+)/g)].map((m) => m[1]);
  const shown = {};
  for (const id of IDS) {
    const page = await p.page(id.replace(/\./g, "-") + ".widgets.local");
    shown[id] = await page.eval("document.body.innerText.replace(/\\s+/g,' ').trim().slice(0, 80)");
    page.close();
  }
  await p.stop();
  return { urls, shown };
}

const host = (u) => new URL(u).host + new URL(u).pathname;
const before = await run("fetch-cache-off", { FULLWIDGET_NO_FETCH_SHARE: "1" });
const after = await run("fetch-cache", {});
for (const [label, r] of [["before (sharing off)", before], ["after (sharing on)", after]]) {
  console.log(`== ${label}: ${r.urls.length} request(s), ${new Set(r.urls).size} distinct`);
  const count = {};
  for (const u of r.urls) count[host(u)] = (count[host(u)] || 0) + 1;
  for (const [k, n] of Object.entries(count)) console.log(`   ${n} x ${k}`);
  for (const [id, t] of Object.entries(r.shown)) console.log(`   ${id}: ${t}`);
}
check(before.urls.length > new Set(before.urls).size, "without sharing, some url is requested more than once");
check(after.urls.length === new Set(after.urls).size, "with sharing, each distinct url is requested once", after.urls.length);
check(after.urls.length < before.urls.length, "and fewer requests than before", [before.urls.length, after.urls.length]);
check(Object.values(after.shown).every((t) => t.length > 0 && !/unavailable|暫時取不到|暂时取不到/i.test(t)), "every widget still shows its data", after.shown);
finish();
