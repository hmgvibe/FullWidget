// The widgets' health check (Shell/ChannelHealth.cs, ST-03), at its real pace (a ping every 30 s):
// when the channel to the widgets stops, FullWidget restarts by itself within a minute and the
// widgets answer again; when it stops again soon after, FullWidget doesn't restart a second time.
//   node tests/e2e/channel.mjs          (the Debug build: dotnet build src/FullWidget; takes ~2 min)
// "test-channel off" (Debug builds only) drops every widget's messages, as in issue #7.
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const p = new Profile("channel").reset();
await p.start();
p.cmd("add fullwidget.clock");
let clock = await p.page(widgetHost("fullwidget.clock"));
const answers = (pg) => pg.eval(`new Promise((ok) => { widget.storage.get("x").then(() => ok(true), () => ok(true)); setTimeout(() => ok(false), 3000); })`);
check(await answers(clock), "the widget answers to begin with");
await sleep(35000);
check(!/stopped answering|has stopped/.test(p.log()), "nothing in app.log while it answers (a ping went by)");

// 1. the channel stops
let mark = p.log().length;
const t0 = Date.now();
p.cmd("test-channel off");
check(!(await answers(clock)), "with the channel off, the widget doesn't answer");
let log = await p.waitLog(/Started again because the widgets had stopped answering/, mark, 75000);
const took = (Date.now() - t0) / 1000;
check(/the channel to the widgets has stopped \(issue #7\)\. Restarting FullWidget/.test(log), "app.log says the channel stopped and FullWidget restarts");
check(took < 60, "FullWidget is back within a minute", took.toFixed(1) + " s");
await p.waitLog(/Started with \d+ widget/, mark, 20000);
clock.close();
clock = await p.page(widgetHost("fullwidget.clock"));
check(await answers(clock), "after the restart the widget answers again");

// 2. it stops again right away: no second restart
mark = p.log().length;
p.cmd("test-channel off");
log = await p.waitLog(/not restarting again/, mark, 75000);
check(/again, \d+ min after FullWidget restarted for it: not restarting again/.test(log), "stopped again soon after: app.log says it won't restart again");
await sleep(10000);
check(!/Starting FullWidget/.test(p.log().slice(mark)), "and it doesn't restart");

p.cmd("test-channel on");
await p.waitLog(/Widgets answered again/, mark, 45000);
check(true, "back on: app.log notes the widgets answer again");
check(!/\[ERROR\]/.test(p.log()), "no errors in the log");
clock.close();
await p.stop();
finish();
