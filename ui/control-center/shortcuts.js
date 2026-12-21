"use strict";

// ───────────────────────── shortcuts ─────────────────────────

let recording = null;    // which shortcut is waiting for keys
let recordHint = "";     // why the last key press wasn't taken

const KEY_LABEL = { Up: "↑", Down: "↓", Left: "←", Right: "→", Win: "Win" };

function hotkeyCtl(action) {
  const h = (S.hotkeys || {})[action] || { keys: "", ok: true };
  const rec = recording === action;
  const keys = h.keys
    ? h.keys.split("+").map((k) => `<kbd>${esc(KEY_LABEL[k] || k)}</kbd>`).join("")
    : `<span class="none">${t("未設定")}</span>`;
  const note = rec
    ? `<small class="hk-note">${esc(recordHint || t("按下新的組合，Esc 取消，Backspace 清除"))}</small>`
    : !h.ok ? `<small class="hk-note warn">${t("已被其他程式佔用，換一個組合吧")}</small>` : "";
  return `<div class="hotkey${rec ? " rec" : ""}${h.ok ? "" : " bad"}">
      <button class="keys" data-action="hotkeyRecord" data-hk="${action}" aria-label="${esc(t("更改快捷鍵"))}">${rec ? `<span class="wait">${t("請按鍵…")}</span>` : keys}</button>
      ${h.keys && !rec ? `<button class="link" data-action="hotkeyClear" data-hk="${action}">${t("清除")}</button>` : ""}
    </div>${note}`;
}

/** KeyboardEvent.code → the name the host understands ("A", "5", "F7", "Num3", "Up", "`"…). */
function keyName(code) {
  let m;
  if ((m = code.match(/^Key([A-Z])$/))) return m[1];
  if ((m = code.match(/^Digit(\d)$/))) return m[1];
  if ((m = code.match(/^Numpad(\d)$/))) return "Num" + m[1];
  if (/^F([1-9]|1\d|2[0-4])$/.test(code)) return code;
  if ((m = code.match(/^Arrow(Up|Down|Left|Right)$/))) return m[1];
  const named = {
    Space: "Space", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown", Insert: "Insert", Delete: "Delete",
    Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
    Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  };
  return named[code] || null;
}

function startRecording(action) {
  recording = action;
  recordHint = "";
  api("app.hotkeysPause", { on: true }).catch(() => {});
  render();
  document.querySelector(".hotkey.rec .keys")?.focus();
}

function stopRecording() {
  if (!recording) return;
  recording = null;
  recordHint = "";
  api("app.hotkeysPause", { on: false }).catch(() => {});
  render();
}

function hotkeyName(action) {
  if (action.startsWith("layout:")) {
    const l = (S.layouts || []).find((x) => "layout:" + x.id === action);
    return t("切換到「{name}」", { name: l ? l.name : "" });
  }
  if (action.startsWith("theme:")) return t("換成主題「{name}」", { name: themeName(action.slice(6)) });
  return t({ notes: "叫出便籤", todo: "叫出待辦清單", nextLayout: "切換到下一個佈局方案", nextTheme: "切換到下一個主題", glance: "一瞥" }[action] || "顯示／隱藏全部組件");
}

function saveHotkey(action, keys) {
  const name = hotkeyName(action);
  api("app.hotkey", { action, keys })
    .then(() => toast(keys ? t("「{name}」改成 {keys}", { name, keys }) : t("已關閉「{name}」", { name })))
    .catch(() => {})
    .finally(stopRecording);
}

document.addEventListener("keydown", (e) => {
  if (!recording) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.repeat || ["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(e.key)) return;
  const mods = [e.ctrlKey && "Ctrl", e.altKey && "Alt", e.shiftKey && "Shift", e.metaKey && "Win"].filter(Boolean);
  if (!mods.length && e.key === "Escape") return stopRecording();
  if (!mods.length && (e.key === "Backspace" || e.key === "Delete")) return saveHotkey(recording, "");
  const key = keyName(e.code);
  if (!key) { recordHint = t("這個鍵不能用，換一個吧"); return render(); }
  if (!mods.length && !/^F\d+$/.test(key)) { recordHint = t("要加上 Ctrl、Alt、Shift 或 Win"); return render(); }
  saveHotkey(recording, [...mods, key].join("+"));
}, true);

// clicking anywhere else, or leaving the window, cancels
document.addEventListener("mousedown", (e) => { if (recording && !e.target.closest(".hotkey.rec")) stopRecording(); }, true);
window.addEventListener("blur", stopRecording);
