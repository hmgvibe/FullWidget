// The Recycle Bin widget reads only the local fixed drives (issue #7: with it on, every page in the
// app stopped getting answers on one PC). It only reads; nothing is emptied.
//   node tests/e2e/recyclebin.mjs        (the Debug build: dotnet build src/FullWidget)
// 1. the widget shows a count, the first read is in the log with the drives it asked
// 2. ten widgets asking at once still get their answers, and the page still hears from the app
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const p = new Profile("recyclebin").reset();
await p.start();
const mark = p.log().length;
p.cmd("add fullwidget.recyclebin");
const w = await p.page(widgetHost("fullwidget.recyclebin"));
let shown = "—";
for (let i = 0; i < 40 && shown === "—"; i++) { await sleep(250); shown = await w.eval(`document.getElementById("count").textContent`); }
check(shown !== "—", "the widget shows how many items there are");
const log = p.log().slice(mark);
const drives = log.match(/Recycle Bin: reading (.*)/)?.[1] ?? "";
check(/^([A-Z]:\\ ?)+$/.test(drives.trim()), "the first read is logged with the fixed drives it asks", drives);
check(/Recycle Bin: read in \d+ ms/.test(log), "and how long it took");

const answers = await w.eval(`Promise.all(Array.from({ length: 10 }, () => widget.recycleBin.query())).then((r) => r.length)`);
check(answers === 10, "ten askers at once all get an answer", answers);
const answered = await w.eval(`new Promise((ok) => { widget.storage.get("x").then(() => ok(true), () => ok(true)); setTimeout(() => ok(false), 3000); })`);
check(answered, "the page still gets answers from the app afterwards");
check(!/\[ERROR\]|still reading/.test(p.log().slice(mark)), "no errors or slow reads in the log");

w.close();
await p.stop();
finish();
