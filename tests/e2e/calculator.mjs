// The calculator widget, typed into the way people type (a report on preview.6): an input method's
// full-width signs（２＋３）×４, a character it doesn't know, and typing after a click on the
// history or a key, when the box doesn't have the focus.
//   node tests/e2e/calculator.mjs        (the Debug build: dotnet build src/FullWidget)
import { Profile, check, finish, sleep, widgetHost } from "./lib.mjs";

const p = new Profile("calculator").reset();
await p.start();
p.cmd("lang zh-TW");
p.cmd("add fullwidget.calculator");
const c = await p.page(widgetHost("fullwidget.calculator"));
const state = () => c.eval(`({ expr: $("expr").value, result: $("result").textContent, focus: document.activeElement?.id || document.activeElement?.tagName })`);
const typeInto = (text) => c.eval(`(() => { const b = $("expr"); b.focus(); b.value = ${JSON.stringify(text)}; b.dispatchEvent(new InputEvent("input", { bubbles: true })); return true; })()`);
const key = async (k, text = k.length === 1 ? k : undefined) => {
  const code = { Enter: 13, Backspace: 8, Escape: 27, "*": 106 }[k] ?? k.toUpperCase().charCodeAt(0);
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, text, windowsVirtualKeyCode: code });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, windowsVirtualKeyCode: code });
  await sleep(60);
};

console.log("== full width");
await typeInto("（２＋３）＊４");
let s = await state();
check(s.expr === "(2+3)×4", "shown as plain signs", s.expr);
check(s.result === "= 20", "and worked out", s.result);
await key("Enter");
s = await state();
check(s.expr === "20", "Enter gives 20", s.expr);
await typeInto("１．５×２");
await key("Enter");
check((await state()).expr === "3", "a full-width point too");
await typeInto("2。5+1");
check((await state()).result === "= 3.5", "and 。 as a point", (await state()).result);

console.log("== a character it doesn't know");
await typeInto("2+a");
await key("Enter");
s = await state();
check(/不認得「a」/.test(s.result), "says which character", s.result);

console.log("== typing without the box focused");
await key("Escape");
await c.eval(`document.querySelector("#history button")?.focus() ?? document.querySelector("#keys button").focus(), true`);
check((await state()).focus !== "expr", "the focus is elsewhere", (await state()).focus);
for (const k of ["7", "*", "6"]) await key(k);
s = await state();
check(s.expr === "7×6" && s.focus === "expr", "the keys land in the box", s);
await c.eval(`document.querySelector('#keys button[data-k="7"]').focus(), true`);
await key("Enter");
s = await state();
check(s.expr === "42", "Enter on a focused key works it out (doesn't press the key)", s.expr);
await c.eval(`document.querySelector('#keys button[data-k="7"]').focus(), true`);
await key("Backspace");
check((await state()).expr === "4", "Backspace too", (await state()).expr);

c.close();
await p.stop();
finish();
