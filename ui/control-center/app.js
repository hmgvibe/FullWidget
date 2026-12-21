"use strict";
/* FullWidget control center. The host pushes the whole state on every change ("state");
   this page renders it and calls the host for each change the user makes.
   This file has what every part uses (the state, host calls, words, controls); each page and
   the rest have a script of their own, loaded in the order index.html lists them, and start.js,
   last, asks for the state once they all are there. */

const host = window.chrome && window.chrome.webview;

// Now and then a page starts without its bridge to FullWidget (window.chrome.webview); a reload
// brings it back. Twice at most: after that the failure screen below shows, with a retry.
const reloads = (() => { try { return Number(sessionStorage.getItem("fw-reload")) || 0; } catch { return 0; } })();
function reloadSoon() {
  try { sessionStorage.setItem("fw-reload", String(reloads + 1)); } catch { /* storage off: reload anyway */ }
  setTimeout(() => location.reload(), 300);
}
if (!host && reloads < 2) reloadSoon();

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const round = (n) => Math.round(Number(n) || 0);

let S = null; // latest state from the host
const PAGE_NAMES = ["mine", "add", "market", "themes", "auto", "settings"];
const ui = load() || { page: "mine", sel: null, tab: "content" };
// before the market had a page of its own it was "add" → "online"
if (ui.source === "online") { if (ui.page === "add") ui.page = "market"; delete ui.source; }
if (!PAGE_NAMES.includes(ui.page)) ui.page = "mine";
let fontsLoaded = false;

function load() {
  try { return JSON.parse(localStorage.getItem("ui")); } catch { return null; }
}
function remember() {
  try { localStorage.setItem("ui", JSON.stringify(ui)); } catch { /* private storage may be off */ }
}

// ───────────────────────── host calls ─────────────────────────

let seq = 0;
const pending = new Map();
function call(m, p) {
  return new Promise((resolve, reject) => {
    if (!host) return reject(new Error("no host"));
    const id = ++seq;
    pending.set(id, { resolve, reject });
    host.postMessage({ id, m, p });
  });
}
/** A host call; a failure is shown as a toast. */
function api(m, p) {
  return call(m, p).catch((e) => { toast(t("沒有成功：{msg}", { msg: e.message })); throw e; });
}

let loadTimer = 0;

/** The host couldn't send what the page shows, or it never came: say so, with a way to try
    again, rather than leave the page blank. */
function loadFailed() {
  if (!S && navigator.language.toLowerCase().startsWith("zh-cn")) LANG = "zh-CN";
  else if (!S && !navigator.language.toLowerCase().startsWith("zh")) LANG = "en";
  const main = document.getElementById("main");
  main.innerHTML = `<div class="empty"><h3>${t("控制中心沒有載入成功")}</h3>
    <div>${t("可以再試一次。如果一直這樣，請在問題回報附上資料夾 local › logs 裡的 app.log。")}</div>
    <div class="row-btns"><button class="btn primary" id="load-retry">${t("再試一次")}</button>
    <button class="btn" id="load-folder">${t("打開資料夾")}</button></div></div>`;
  document.getElementById("load-retry").onclick = () => {
    if (!host) { try { sessionStorage.removeItem("fw-reload"); } catch { /* fine */ } location.reload(); return; }
    main.innerHTML = "";
    loadTimer = setTimeout(loadFailed, 6000);
    host.postMessage({ m: "ready" });
  };
  const folder = document.getElementById("load-folder");
  if (host) folder.onclick = () => host.postMessage({ m: "app.openFolder", p: { which: "data" } });
  else folder.hidden = true;
}

// ───────────────────────── words ─────────────────────────

const LAYERS = [
  ["top", "置頂", "永遠在所有視窗上面。"],
  ["normal", "普通", "和一般視窗一樣，點到時會到前面。"],
  ["desktop", "桌面層", "在所有視窗下面，按 Win+D 回到桌面時仍然看得到。"],
];
const layerName = (l) => t((LAYERS.find((x) => x[0] === l) || LAYERS[2])[1]);
const themeName = (id) => (S.themes.find((th) => th.id === id) || {}).name || id;
const instThemeName = (i) => (i.themeId ? themeName(i.themeId) : t("跟隨全局"));

/** Appearance fields, shared by a widget's 外觀 tab and the global tweaks on the 主題 page. */
const LOOK = [
  { group: "風格" },
  { key: "style", label: "卡片", type: "seg", options: [["transparent", "透明"], ["frosted", "毛玻璃"], ["snapshot", "快照"]], desc: "毛玻璃會模糊後面的桌布。" },
  { key: "shadow", label: "陰影", type: "toggle", desc: "透明和快照卡片才有。", frosted: "毛玻璃卡片的陰影由系統決定。" },
  { group: "顏色" },
  { key: "background", label: "背景顏色", type: "color" },
  { key: "backgroundOpacity", label: "背景不透明度", type: "range", min: 0, max: 1, step: 0.01, pct: true },
  { key: "textColor", label: "文字顏色", type: "color" },
  { key: "accentColor", label: "強調色", type: "color", desc: "進度、圓環、選中的項目用這個顏色。" },
  { group: "文字" },
  { key: "fontFamily", label: "字體", type: "font" },
  { key: "fontScale", label: "字號", type: "range", min: 0.7, max: 1.6, step: 0.05, pct: true },
  { group: "形狀" },
  { key: "radius", label: "圓角", type: "range", min: 0, max: 32, step: 1, unit: "px", frosted: "毛玻璃卡片的圓角由系統決定。" },
  { key: "padding", label: "內距", type: "range", min: 0, max: 40, step: 1, unit: "px" },
  { key: "opacity", label: "整體不透明度", type: "range", min: 0.3, max: 1, step: 0.01, pct: true },
];

// ───────────────────────── controls ─────────────────────────

/** data-scope says where a value goes; data-key which key. */
const at = (scope, key) => `data-scope="${scope}" data-k="${esc(key)}"`;

function control(f, value, scope) {
  const a = at(scope, f.key);
  switch (f.type) {
    case "toggle":
      return `<button class="switch" role="switch" aria-checked="${!!value}" aria-label="${esc(t(f.label))}" data-act="toggle" ${a}></button>`;
    case "seg":
      return seg(f.options, value, a);
    case "select":
      return `<select class="select wide" ${a} data-value="${esc(JSON.stringify(value))}">${f.options.map(([v, l]) =>
        `<option value="${esc(JSON.stringify(v))}"${JSON.stringify(v) === JSON.stringify(value) ? " selected" : ""}>${esc(t(l))}</option>`).join("")}</select>`;
    case "range": {
      const v = Number(value ?? f.min);
      const p = ((v - f.min) / (f.max - f.min)) * 100;
      return `<div class="range"><input type="range" min="${f.min}" max="${f.max}" step="${f.step}" value="${v}" style="--p:${p}%" ${a}
        data-fmt="${f.pct ? "pct" : f.unit || ""}"><output>${fmtRange(v, f)}</output></div>`;
    }
    case "color": {
      const hex = toHex(value);
      return `<div class="color"><span class="swatch"><i style="background:${hex}"></i><input type="color" value="${hex}" ${a} data-act="color"></span>
        <input class="field" value="${hex}" ${a} data-act="hex" maxlength="7" spellcheck="false"></div>`;
    }
    case "font":
      return `<input class="field wide" list="fonts" value="${esc(value || "")}" placeholder="${esc(t("跟隨主題"))}" ${a} data-act="font" spellcheck="false">`;
    case "textarea":
      return `<textarea class="area${f.code ? " code" : ""}" ${a} spellcheck="false" placeholder="${esc(t(f.placeholder) || "")}">${esc(value ?? "")}</textarea>`;
    case "number":
      return `<input class="field short" type="number" value="${esc(value ?? "")}" ${f.min != null ? `min="${f.min}"` : ""} ${f.max != null ? `max="${f.max}"` : ""} ${f.step != null ? `step="${f.step}"` : ""} ${a}>`;
    case "date":
      return `<input class="field" type="date" min="1000-01-01" max="9999-12-31" value="${esc(value || "")}" ${a}>`; // both: a four-digit year, and typing 20240229 goes on to the month
    case "folder":
      return `<div class="folder"><span class="folder-path${value ? "" : " none"}" title="${esc(value || "")}">${esc(value ? shortPath(value) : t("還沒選擇資料夾"))}</span>
        <button class="btn small" data-action="pickFolder" data-k="${esc(f.key)}">${t("選擇…")}</button></div>`;
    default:
      return `<input class="field wide" value="${esc(value ?? "")}" placeholder="${esc(f.placeholder || "")}" ${a} spellcheck="false">`;
  }
}

/** "C:\Users\Ray\Pictures\Family" → "…\Pictures\Family" when it doesn't fit. */
function shortPath(p) {
  const parts = String(p).split("\\").filter(Boolean);
  return p.length <= 34 || parts.length <= 3 ? p : "…\\" + parts.slice(-2).join("\\");
}

function seg(options, value, attrs) {
  return `<div class="seg" ${attrs}><span class="seg-mark"></span>${options.map(([v, l]) =>
    `<button data-act="seg" data-v="${esc(JSON.stringify(v))}" class="${JSON.stringify(v) === JSON.stringify(value) ? "on" : ""}">${esc(t(l))}</button>`).join("")}</div>`;
}

const fmtRange = (v, f) => (f.pct ? `${Math.round(v * 100)}%` : `${v}${f.unit || ""}`);

function toHex(v) {
  const s = String(v || "").trim();
  if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(s)) return "#" + [...s.slice(1)].map((c) => c + c).join("").toLowerCase();
  return "#000000";
}

function row(label, desc, ctl, opts = {}) {
  return `<div class="row${opts.tall ? " tall" : ""}${opts.off ? " off" : ""}${opts.warn ? " warn" : ""}" data-key="row-${esc(opts.key || label)}">
    <div class="lab">${esc(t(label))}${opts.mark ? `<span class="mark" title="${esc(t("已自訂"))}"></span>` : ""}${desc ? `<small>${esc(t(desc))}</small>` : ""}</div>
    <div class="ctl${opts.stack ? " stack" : ""}"${opts.off ? " inert" : ""}>${ctl}${opts.reset ? `<button class="link" data-act="reset" ${opts.reset}>${t("重設")}</button>` : ""}</div>
  </div>`;
}

/** The appearance form; `scope` is "look" (one widget) or "glook" (global tweaks). */
function lookForm(look, overrides, scope) {
  let html = "";
  for (const f of LOOK) {
    if (f.group) { html += `<div class="group-title">${t(f.group)}</div>`; continue; }
    const set = Object.prototype.hasOwnProperty.call(overrides || {}, f.key);
    // on a frosted card Windows draws the corners and the shadow: these have nothing to change
    const off = !!f.frosted && look.style === "frosted";
    html += row(f.label, off ? f.frosted : f.desc, control(f, look[f.key], scope), {
      key: f.key, mark: set, reset: set ? at(scope, f.key) : "", tall: false, off,
    });
    if (f.key === "style" && look.style === "snapshot") {
      html += row("背景快照", "實驗功能：截一次組件後面的畫面，模糊後當作背景，不會自動更新。移動組件或換桌布後，再按一次「重新截取」。",
        `<button class="btn small" data-action="${scope === "look" ? "backdrop" : "backdropAll"}">${t("重新截取")}</button>`, { key: "backdrop" });
    }
  }
  return html;
}

function go(page) {
  ui.page = page;
  setSecId = null;
  remember();
  render();
  const main = document.querySelector(".main .scroll");
  if (main) main.scrollTop = 0;
}

document.querySelectorAll(".nav button").forEach((b) => b.addEventListener("click", () => go(b.dataset.page)));

let toastTimer = 0;
function toast(text, actionLabel, action) {
  const box = $("toast");
  box.innerHTML = `<span>${esc(text)}</span>${actionLabel ? `<button class="btn small primary">${esc(actionLabel)}</button>` : ""}`;
  if (actionLabel) box.querySelector("button").onclick = () => { box.classList.remove("show"); action(); };
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), actionLabel ? 4500 : 2400);
}

window.addEventListener("resize", () => placeMarks());
