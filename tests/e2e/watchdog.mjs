// The UI watchdog (Shell/Watchdog.cs, issue #7): when the UI thread is stuck, app.log says for how
// long and what it was doing; while it isn't, the watchdog writes nothing.
//   node tests/e2e/watchdog.mjs          (the Debug build: dotnet build src/FullWidget)
//   node tests/e2e/watchdog.mjs --dump   also a stall long enough for the dump (writes ~100 MB, then deletes it)
// 1. a normal start and a widget's calls: no watchdog lines
// 2. the UI thread kept busy for 8 s: a warning after 5 s naming the work, and a line when it answers
// 3. (--dump) kept busy for 24 s: a dump of the process is written next to app.log
import fs from "node:fs";
import path from "node:path";
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const withDump = process.argv.includes("--dump");
const p = new Profile("watchdog").reset();
await p.start();
let mark = p.log().length;
p.cmd("add fullwidget.clock");
const w = await p.page(widgetHost("fullwidget.clock"));
await w.eval(`Promise.all(Array.from({ length: 20 }, () => widget.storage.get("x")))`);
await sleep(3000);
check(!/UI thread/.test(p.log().slice(mark)), "nothing from the watchdog while the UI thread answers");

mark = p.log().length;
p.cmd("test-hang 8");
const log = await p.waitLog(/answered again/, mark, 20000);
const warn = log.match(/\[WARN\] The UI thread hasn't answered for ([\d.]+) s[^\r\n]*/);
check(!!warn, "a warning while it is stuck", log);
check(warn && Number(warn[1]) >= 5 && Number(warn[1]) < 7, "after about 5 s", warn?.[1]);
check(/It is in test-hang, for [\d.]+ s/.test(warn?.[0] ?? ""), "naming the work it is in", warn?.[0]);
const back = log.match(/The UI thread answered again, after ([\d.]+) s/);
check(back && Number(back[1]) >= 6.5 && Number(back[1]) < 10, "and how long it was stuck when it answers", back?.[0]);
const answered = await w.eval(`new Promise((ok) => { widget.storage.get("x").then(() => ok(true), () => ok(true)); setTimeout(() => ok(false), 3000); })`);
check(answered, "the widget gets answers again afterwards");

if (withDump) {
  const dump = path.join(path.dirname(p.logFile), "hang.dmp");
  mark = p.log().length;
  p.cmd("test-hang 24");
  const text = await p.waitLog(/Dump written|Writing the dump failed|took over 2 minutes/, mark, 90000);
  check(/Dump written/.test(text), "a long stall writes a dump", text.match(/\[WARN\] (Dump|Writing)[^\r\n]*/g)?.join(" | "));
  check(fs.existsSync(dump) && fs.statSync(dump).size > 1e6, "the dump is next to app.log", dump);
  await p.waitLog(/answered again/, mark, 30000);
  fs.rmSync(dump, { force: true });
}

check(!/\[ERROR\]/.test(p.log()), "no errors in the log");
w.close();
await p.stop();
finish();
