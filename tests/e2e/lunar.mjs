// The lunar calendar (sdk/lunar.js), which the calendar and countdown widgets use. The browser's own
// Chinese calendar (Intl) put the new year of 2027 on 7 Feb and of 2030 on 2 Feb; the Hong Kong
// Observatory has 6 Feb and 3 Feb (a report on preview.6).
//   node tests/e2e/lunar.mjs        (the Debug build: dotnet build src/FullWidget)
// 1. sdk/lunar.js on its own: dates checked against the Observatory's tables, and every day from
//    1901 to 2100 goes there and back the same
// 2. in the app: a countdown to the lunar new year, and the calendar's February 2027
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { Profile, ROOT, check, finish, sleep, widgetHost } from "./lib.mjs";

const box = { window: {}, Intl, Date, Math, Map, Object, parseInt };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "sdk/lunar.js"), "utf8"), box);
const lunar = box.window.lunar;
const ymd = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const text = (l) => l && `${l.year}-${l.month}${l.leap ? "L" : ""}-${l.day}`;

console.log("== sdk/lunar.js");
// from the Hong Kong Observatory's tables (hko.gov.hk, "公曆與農曆日期對照表")
const HKO = {
  "2027-02-06": "2027-1-1", "2027-02-05": "2026-12-29", "2027-03-07": "2027-1-30", // Intl: 7 Feb
  "2030-02-03": "2030-1-1", "2030-02-02": "2029-12-30", // Intl: 2 Feb
  "2057-09-28": "2057-9-1", "2057-10-27": "2057-9-30", "2057-10-28": "2057-10-1",
  "2026-02-17": "2026-1-1", "2025-01-29": "2025-1-1", "2028-01-26": "2028-1-1",
  "2025-07-25": "2025-6L-1", "2023-03-22": "2023-2L-1", "2033-12-22": "2033-11L-1",
  "1901-02-19": "1901-1-1", "2101-01-28": "2100-12-29",
};
for (const [day, want] of Object.entries(HKO)) check(text(lunar.of(ymd(day))) === want, `${day} is ${want}`, text(lunar.of(ymd(day))));
check(iso(lunar.toDate(2027, 1, 1)) === "2027-02-06", "the new year of 2027 falls on 6 Feb");
check(lunar.leapMonth(2025) === 6 && lunar.leapMonth(2033) === 11 && lunar.leapMonth(2026) === 0, "leap months");
check(lunar.toDate(2026, 6, 1, true) === null && lunar.monthDays(2026, 6, true) === 0, "no leap month where there isn't one");
let bad = 0, prev = null;
for (let d = ymd("1901-02-19"); d <= ymd("2101-01-28"); d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
  const l = lunar.of(d);
  const back = lunar.toDate(l.year, l.month, l.day, l.leap);
  const next = !prev || (l.day === prev.day + 1 && l.month === prev.month && l.leap === prev.leap)
    || (l.day === 1 && prev.day >= 29 && prev.day === lunar.monthDays(prev.year, prev.month, prev.leap));
  if (!back || back.getTime() !== d.getTime() || !next) bad++;
  prev = l;
}
check(bad === 0, "every day of 1901–2100 goes there and back, one day after another", bad);
check(lunar.of(ymd("2150-06-01"))?.year === 2150, "outside the table it falls back to Intl");

console.log("== in the app");
const p = new Profile("lunar").reset();
await p.start();
p.cmd("lang zh-TW");
p.cmd("add fullwidget.countdown"); // (alone first: typing goes to the window last added, which has the focus)
const cd = await p.page(widgetHost("fullwidget.countdown"), { ready: "typeof widget === 'object' && typeof lunar === 'object'" });
// the next lunar new year from today, by the table
const today = new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
const y = lunar.of(today).year;
const next = [lunar.toDate(y, 1, 1), lunar.toDate(y + 1, 1, 1)].find((d) => d >= today);
const days = Math.round((next - today) / 864e5);
// (the same report) the date typed as digits: the year is four of them, then the month and day
for (let i = 0; i < 25 && !(await cd.eval(`!document.getElementById("setup").hidden`)); i++) await sleep(200);
await cd.eval(`(() => { const f = document.getElementById("f-date"); f.value = ""; f.blur(); f.focus(); return true; })()`);
for (const ch of "20240229") {
  await cd.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, code: "Digit" + ch, text: ch, windowsVirtualKeyCode: ch.charCodeAt(0) });
  await cd.send("Input.dispatchKeyEvent", { type: "keyUp", key: ch, code: "Digit" + ch, windowsVirtualKeyCode: ch.charCodeAt(0) });
  await sleep(40);
}
check((await cd.eval(`document.getElementById("f-date").value`)) === "2024-02-29", "20240229 typed into the date is 2024-02-29", await cd.eval(`document.getElementById("f-date").value`));
await cd.eval(`(async () => {
  await widget.settings.set("title", "春節"); await widget.settings.set("lunar", true);
  await widget.settings.set("repeat", "yearly"); await widget.settings.set("date", "2026-02-17");
  return true; })()`);
const shown = await cd.eval(`new Promise((r) => setTimeout(() => r({ num: $("num").textContent, stamp: $("stamp").textContent, meta: $("meta").textContent }), 400))`);
console.log(`   next new year ${iso(next)}, ${days} days; the widget: ${JSON.stringify(shown)}`);
check(String(shown.num) === String(days) || (days === 0 && shown.num === "今天"), "the countdown counts to it", shown.num);
check(shown.stamp.startsWith(`${next.getMonth() + 1}.${String(next.getDate()).padStart(2, "0")}`), "and shows its date", shown.stamp);
check(/正月初一/.test(shown.meta), "on 正月初一", shown.meta);
cd.close();

p.cmd("add fullwidget.calendar");
const cal = await p.page(widgetHost("fullwidget.calendar"), { ready: "typeof widget === 'object' && typeof lunar === 'object'" });
const feb = await cal.eval(`(shown = new Date(2027, 1, 1), render(),
  [...document.querySelectorAll("#grid .c:not(.out)")].map((c) => c.querySelector("b").textContent + ":" + (c.querySelector("small")?.textContent || "")))`);
check(feb.includes("6:正月") && feb.includes("5:廿九") && feb.includes("7:初二"), "the calendar has 正月 from 6 Feb 2027", feb.slice(3, 8));
cal.close();

await p.stop();
finish();
