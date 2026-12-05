"use strict";
/* FullWidget control center. The host pushes the whole state on every change ("state");
   this page renders it and calls the host for each change the user makes. */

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
const PAGE_NAMES = ["mine", "add", "market", "themes", "settings"];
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
if (host) {
  host.addEventListener("message", (e) => {
    const msg = e.data || {};
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.e !== undefined ? p.reject(new Error(msg.e)) : p.resolve(msg.r);
    } else if (msg.ev === "state") {
      clearTimeout(loadTimer);
      if (!S) try { sessionStorage.removeItem("fw-reload"); } catch { /* fine */ }
      S = msg.d;
      LANG = S.lang || "zh-TW";
      try { render(); } catch (err) { console.error(err); loadFailed(); }
      offerStable();
    } else if (msg.ev === "stateError") {
      if (S) toast(t("沒有成功：{msg}", { msg: msg.d })); else loadFailed();
    } else if (msg.ev === "select") {
      flushEdits();
      disarm();
      Object.assign(ui, { page: "mine", sel: msg.d });
      remember();
      render();
    } else if (msg.ev === "page") {
      flushEdits();
      disarm();
      const want = msg.d === "online" ? "market" : msg.d;
      ui.page = want === "create" ? "add" : PAGE_NAMES.includes(want) ? want : "mine";
      remember();
      render();
      if (ui.page === "market") { market = null; loadMarket(false); } // the host just read the list: show what it found
      if (msg.d === "create" && !sheet) openSheet("create", {});
    } else if (msg.ev === "deskAi") {
      // "排整個桌面" in the AI workshop: the sentence comes with it, and the AI is asked at once when it can be
      openDeskAi(null, String(msg.d?.text || ""), !!msg.d?.free);
    } else if (msg.ev === "install") {
      if (sheet && sheet.kind === "install" && sheet.data.token !== msg.d.token) api("package.cancel", { token: sheet.data.token });
      openSheet("install", msg.d);
    } else if (msg.ev === "themeInstall") {
      if (sheet && sheet.kind === "themeInstall" && sheet.data.token !== msg.d.token) call("theme.cancelPending", { token: sheet.data.token }).catch(() => {});
      openSheet("themeInstall", msg.d);
    } else if (msg.ev === "deskImport") {
      // a desk to look at (again, after a change): the wallpaper choice stays while it's the same one
      const was = sheet && sheet.kind === "deskImport" ? sheet.data : null;
      if (was && was.token !== msg.d.token) call("desk.cancel", { token: was.token }).catch(() => {});
      openSheet("deskImport", { ...msg.d, useWallpaper: was && was.token === msg.d.token ? was.useWallpaper : false });
    } else if (msg.ev === "deskAi") {
      takeDeskAi(msg.d);
    } else if (msg.ev === "deskAiProgress") {
      const d = sheet && sheet.kind === "deskAi" ? sheet.data : null;
      if (d && d.token === msg.d.token && d.busy) { d.chars = msg.d.chars; const el = $("dai-chars"); if (el) el.textContent = t("AI 正在排…已收到 {n} 字", { n: msg.d.chars }); }
    } else if (msg.ev === "deskAction") {
      // the buttons over the screen: apply from there, or just come back
      if (msg.d === "apply") { if (sheet && sheet.kind === "deskAi") applyDeskAi(); else applyDesk(); }
    } else if (msg.ev === "installError") {
      openSheet("error", msg.d);
    } else if (msg.ev === "consent") {
      openSheet("allow", msg.d);
    }
  });
  // ready, and again in case the first one was lost while the page was starting
  host.postMessage({ m: "ready" });
  for (const ms of [1500, 3500]) setTimeout(() => { if (!S) host.postMessage({ m: "ready" }); }, ms);
}
// if nothing has come in 6 seconds (bridge or not), say so with a way to try again
loadTimer = setTimeout(loadFailed, 6000);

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
      return `<input class="field" type="date" value="${esc(value || "")}" ${a}>`;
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

// ───────────────────────── pages ─────────────────────────

const PAGES = { mine: pageMine, add: pageAdd, market: pageMarket, themes: pageThemes, settings: pageSettings };

function names() {
  // "時鐘", or "時鐘 #2" when there are several of the same widget
  const count = {}, seen = {};
  for (const i of S.instances) count[i.widget] = (count[i.widget] || 0) + 1;
  const out = {};
  for (const i of S.instances) out[i.id] = count[i.widget] > 1 ? `${i.name} #${(seen[i.widget] = (seen[i.widget] || 0) + 1)}` : i.name;
  return out;
}

/** A widget's icon; without one, the first letter of its name. */
const tile = (i, big) => `<span class="tile${big ? " big" : ""}${i.missing ? " missing" : ""}">${i.icon ? `<img src="${i.icon}" alt="">`
  : i.missing ? "!" : `<span class="letter">${esc([...String(i.name || "?").trim()][0] || "?")}</span>`}</span>`;

function pageMine() {
  const list = S.instances;
  if (!list.length) {
    return `<div class="page-head" data-key="h-mine"><h1>${t("我的組件")}</h1></div>
      <div class="empty" data-key="empty"><h3>${t("桌面上還沒有組件")}</h3><div>${t("從組件庫挑一個放上桌面，或者套用別人分享的整套桌面。")}</div>
      <div class="row-btns"><button class="btn primary" data-action="goto" data-page="add">${t("去添加組件")}</button>
      <button class="btn" data-action="sheetDeskImportPick">${t("匯入桌面方案…")}</button></div></div>`;
  }
  if (!list.some((i) => i.id === ui.sel)) ui.sel = list[0].id;
  const nm = names();
  const inst = list.find((i) => i.id === ui.sel);
  const items = list.map((i) => {
    const flags = [i.locked ? `<span class="flag">${t("鎖定")}</span>` : "", i.clickThrough ? `<span class="flag warn">${t("穿透")}</span>` : ""].join("");
    return `<button class="item${i.id === ui.sel ? " on" : ""}${i.off ? " off" : ""}" data-action="select" data-id="${i.id}" data-key="${i.id}">
      ${tile(i)}
      <span style="min-width:0"><div class="name">${esc(nm[i.id])}${flags ? `<span class="flags">${flags}</span>` : ""}</div>
      <div class="meta">${i.missing ? t("組件已不存在") : i.off ? t("已關閉 · 設定都保留") : `${layerName(i.layer)} · ${esc(instThemeName(i))}`}</div></span>
      ${i.missing ? `<span class="size">${round(i.width)}×${round(i.height)}</span>`
        : `<span class="power" role="switch" aria-checked="${!i.off}" aria-label="${esc(t(i.off ? "開啟" : "關閉"))}" title="${esc(t(i.off ? "開啟" : "關閉"))}" data-action="power" data-id="${i.id}"></span>`}
    </button>`;
  }).join("");
  const off = list.filter((i) => i.off).length;
  const count = off ? t("桌面上有 {n} 個，{m} 個已關閉", { n: list.length - off, m: off }) : t("桌面上有 {n} 個", { n: list.length });
  return `<div class="page-head" data-key="h-mine"><h1>${t("我的組件")}<span class="sub">${count}</span></h1>
      ${layoutBar()}
      <button class="btn quiet" data-action="deskStart" title="${esc(t("匯出或匯入整套桌面（.fwdesk）"))}">${t("桌面方案…")}</button>
      <button class="btn" data-action="goto" data-page="add">${t("＋ 添加組件")}</button></div>
    <div class="mine stagger" data-key="mine">
      <div class="list scroll" style="--i:0"><div class="list-mark"></div>${items}</div>
      <section class="editor" style="--i:1">${editor(inst, nm[inst.id])}</section>
    </div>`;
}

// ───────────────────────── layouts (App.SwitchLayout) ─────────────────────────

/** The layouts as tabs above the list; before there are any, one button to start. */
function layoutBar() {
  const list = S.layouts || [];
  if (!list.length) {
    return `<button class="btn quiet layout-start" data-action="layoutNew" title="${esc(t("把現在的桌面存成一個方案，之後再建別的方案，一鍵或用快捷鍵切換。"))}">${t("存成佈局方案…")}</button>`;
  }
  return `<div class="layouts" role="tablist" aria-label="${esc(t("佈局方案"))}">
      ${list.map((l) => `<button class="lay${l.id === S.activeLayout ? " on" : ""}" role="tab" aria-selected="${l.id === S.activeLayout}" data-action="layoutSwitch" data-id="${l.id}" title="${esc(t("{n} 個組件", { n: l.on }))}">${esc(l.name)}</button>`).join("")}
      <button class="lay icon" data-action="layoutNew" aria-label="${esc(t("新佈局方案"))}" title="${esc(t("新佈局方案"))}">＋</button>
      <button class="lay icon" data-action="layoutManage" aria-label="${esc(t("管理佈局方案"))}" title="${esc(t("管理佈局方案"))}">⋯</button>
    </div>`;
}

function sheetLayoutNew() {
  const first = !(S.layouts || []).length;
  return `<div class="sheet-head"><div><h2 id="sheet-title">${first ? t("把現在的桌面存成佈局方案") : t("新佈局方案")}</h2></div></div>
    <div class="sheet-body">
      <label class="field-label" for="new-name">${t("名稱")}</label>
      <input class="field wide" id="new-name" maxlength="24" placeholder="${esc(first ? t("例如：工作") : t("例如：遊戲"))}" autocomplete="off" spellcheck="false" autofocus>
      <p class="fine">${first
        ? t("存好之後可以再建別的方案，例如玩遊戲時只留效能監控。在這裏、托盤選單或用快捷鍵切換。")
        : t("新方案從現在的桌面開始。之後在這個方案裏開關、移動、添加組件，都只記在這個方案裏；切回別的方案，就回到它的樣子。")}</p>
      <p class="sheet-error" id="new-error" hidden></p>
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetLayoutCreate">${t("建立")}</button></div>`;
}

function sheetLayoutManage() {
  const list = S.layouts || [];
  if (!list.length) return "";
  const rows = list.map((l) => `<div class="lay-row" data-key="lay-${l.id}">
      <input class="field lay-name" data-id="${l.id}" maxlength="24" value="${esc(l.name)}" aria-label="${esc(t("名稱"))}" autocomplete="off" spellcheck="false">
      <span class="lay-meta">${l.id === S.activeLayout ? t("使用中") + " · " : ""}${t("{n} 個組件", { n: l.on })}</span>
      ${control({ key: l.id, type: "select", options: [["", "不換主題"], ...S.themes.map((th) => [th.id, t("主題：{name}", { name: th.name })])] }, l.theme || "", "laytheme")}
      <button class="btn small quiet" data-action="sheetDeskExportOpen" data-id="${l.id === S.activeLayout ? "" : l.id}" title="${esc(t("存成 .fwdesk 檔案分享"))}">${t("匯出…")}</button>
      <button class="btn small quiet danger" data-action="sheetLayoutDelete" data-id="${l.id}">${t("刪除")}</button>
    </div>`).join("");
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("管理佈局方案")}</h2></div></div>
    <div class="sheet-body">
      <div class="lay-list">${rows}</div>
      <p class="sheet-error" id="new-error" hidden></p>
      <p class="fine">${t("選了主題的方案，切換過去時會一起換主題（全局微調會清空，想留著就先另存成新主題）。刪除方案不會動到桌面上的組件。每個方案的快捷鍵在「設定 → 快捷鍵」。")}</p>
      ${list.some((l) => l.wallpaper) ? `<p class="fine">${t("匯入時一起換了桌布的方案會帶著桌布，切換時跟著換。")}</p>` : ""}
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetDeskImportPick">${t("匯入桌面方案…")}</button>
      <button class="btn quiet" data-action="sheetShortcuts">${t("設定快捷鍵")}</button>
      <button class="btn primary" data-action="sheetCancel">${t("完成")}</button></div>`;
}

// ───────────────────────── desks (.fwdesk, App.Desks.cs) ─────────────────────────

/** Where to start: export this desktop, or import one. */
function sheetDeskStart() {
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("桌面方案")}</h2>
      <div class="meta">${t("把整個桌面存成一個 .fwdesk 檔案，別人一鍵就能套用")}</div></div></div>
    <div class="sheet-body">
      <div class="dx-start">
        <button class="dx-choice wide" data-action="deskAiOpen">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l1.6 4.4 4.4 1.6-4.4 1.6L12 15.5l-1.6-4.4L6 9.5l4.4-1.6zM18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8zM5.5 15l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/></svg>
          <b>${t("用一句話排桌面")}</b><small>${t("說想要什麼樣的桌面，AI 挑組件和主題，FullWidget 看著你的桌布排好，不擋人臉。先看看再套用。")}</small></button>
        <button class="dx-choice" data-action="sheetDeskExportOpen" data-id="">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m-4.5 4.5L12 4l4.5 4.5M5 19h14"/></svg>
          <b>${t("匯出這個桌面")}</b><small>${t("組件、位置、主題，可以附上桌布。便籤、待辦的內容不會帶出去。")}</small></button>
        <button class="dx-choice" data-action="sheetDeskImportPick">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14"/></svg>
          <b>${t("匯入 .fwdesk 檔案…")}</b><small>${t("先看看放在你螢幕上的樣子，套用時存成新的佈局方案，現在的桌面不會被蓋掉。")}</small></button>
      </div>
      <p class="fine">${t("也可以在「FullWidget 市場 → 桌面方案」找別人分享的，或者把 .fwdesk 檔案拖到這個視窗。")}</p>
    </div>
    <div class="sheet-foot"><span class="file"></span><button class="btn quiet" data-action="sheetCancel">${t("取消")}</button></div>`;
}

/** Opens the export sheet for a desktop ("" = the desktop now, or a layout's id). */
function openDeskExport(source, screen) {
  const keep = sheet && sheet.kind === "deskExport" ? sheet.data.choice : null;
  return call("desk.exportInfo", { source, screen }).then((info) => {
    const choice = {
      source: info.source, screen: info.screen,
      name: keep ? keep.name : info.name, author: keep ? keep.author : "", description: keep ? keep.description : "",
      wallpaper: keep ? keep.wallpaper : "none", shared: false, wallSource: keep ? keep.wallSource : "", wallCredit: keep ? keep.wallCredit : "",
      // what's someone's own stays unticked; widgets on the market come from there
      settings: Object.fromEntries(info.widgets.map((w) => [w.id, w.settings.filter((s) => !s.private).map((s) => s.key)])),
      from: Object.fromEntries(info.widgets.filter((w) => !w.builtin).map((w) => [w.widget, w.market && !w.own ? "market" : "file"])),
    };
    openSheet("deskExport", { info, choice });
  }).catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })));
}

function deskScreenSelect(list, value, key) {
  if (!list || list.length < 2) return "";
  return `<label class="dx-pick"><span>${t("螢幕")}</span><select class="select" data-desk="${key}">${list.map((s) =>
    `<option value="${esc(s.id)}"${s.id === value ? " selected" : ""}>${esc(s.name)} · ${s.width} × ${s.height}${s.scale !== 100 ? ` · ${s.scale}%` : ""}${s.widgets != null ? ` · ${t("{n} 個組件", { n: s.widgets })}` : ""}</option>`).join("")}</select></label>`;
}

function sheetDeskExport(d) {
  const { info, choice: c } = d;
  const widgets = info.widgets.map((w) => {
    const from = w.builtin ? `<span class="dx-src">${t("內建")}</span>`
      : w.own || !w.market ? `<span class="dx-src">${t("附在檔案裏")}</span>`
      : `<div class="seg mini" data-key="dxs-${esc(w.id)}"><span class="seg-mark"></span>${[["market", "從市場安裝"], ["file", "附在檔案裏"]].map(([v, l]) =>
        `<button data-action="sheetDeskFrom" data-widget="${esc(w.widget)}" data-v="${v}" class="${c.from[w.widget] === v ? "on" : ""}">${t(l)}</button>`).join("")}</div>`;
    const picked = c.settings[w.id] || [];
    const sets = w.settings.map((s) => `<label class="chk"><input type="checkbox" data-desk-set="${esc(w.id)}" value="${esc(s.key)}"${picked.includes(s.key) ? " checked" : ""}>
        <span><b>${esc(s.label)}</b>${esc(s.value) || `<i>${t("（空）")}</i>`}${s.private ? `<span class="tag own">${t("個人")}</span>` : ""}</span></label>`).join("");
    return `<li data-key="dxw-${esc(w.id)}"><div class="dx-row">${tile(w)}<div class="dx-name"><b>${esc(w.name)}</b>
        <small class="num">${round(w.width)} × ${round(w.height)}</small></div>${from}</div>${sets ? `<div class="dx-sets">${sets}</div>` : ""}</li>`;
  }).join("");
  const attached = info.widgets.filter((w) => !w.builtin && (w.own || !w.market || c.from[w.widget] === "file"));
  const th = info.theme;
  const themeLine = th.builtin
    ? t("內建主題「{name}」", { name: esc(th.name) }) + (th.tweaks ? t("，加上你的 {n} 項微調", { n: th.tweaks }) : "")
    : t("主題「{name}」會附在檔案裏", { name: esc(th.name) }) + (th.tweaks ? t("，加上你的 {n} 項微調", { n: th.tweaks }) : "");
  const wall = c.wallpaper;
  const wallSeg = `<div class="seg" data-key="dx-wall"><span class="seg-mark"></span>${[["none", "不附"], ["file", "附上圖片"], ["link", "只附來源連結"]].map(([v, l]) =>
    `<button data-action="sheetDeskWall" data-v="${v}" class="${wall === v ? "on" : ""}">${t(l)}</button>`).join("")}</div>`;
  let wallMore = "";
  if (wall === "file") {
    wallMore = !info.wallpaper ? `<p class="sheet-error">${t("讀不到這個螢幕的桌布：純色、幻燈片和 Windows 聚焦沒有圖片檔案。可以改成只附來源連結。")}</p>`
      : `<label class="chk"><input type="checkbox" data-desk="shared"${c.shared ? " checked" : ""}><span>${t("這張圖是我拍的、畫的，或者它的授權允許分享")}</span></label>
        <p class="fine dx-tight">${t("{name}，{size}。沒有權分享的圖（例如網上下載的壁紙）請改成只附來源連結。", { name: esc(info.wallpaper.name), size: kb(info.wallpaper.bytes) })}</p>`;
  }
  if (wall === "file" || wall === "link") {
    wallMore += `<div class="dx-two"><input class="field wide" data-desk="wallSource" value="${esc(c.wallSource)}" placeholder="${esc(t(wall === "link" ? "圖片的網頁（必填）" : "來源網址（可以不填）"))}" spellcheck="false">
      <input class="field wide" data-desk="wallCredit" value="${esc(c.wallCredit)}" placeholder="${esc(t("作者或授權，例如 CC BY 4.0"))}" spellcheck="false"></div>`;
  }
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("匯出桌面方案")}</h2>
      <div class="meta">${t("存成 .fwdesk 檔案，在別的電腦上一鍵套用")}</div></div></div>
    <div class="sheet-body dx">
      <div class="dx-picks">
        ${info.sources.length > 1 ? `<label class="dx-pick"><span>${t("桌面")}</span><select class="select" data-desk="source">${info.sources.map((s) =>
          `<option value="${esc(s.id)}"${s.id === c.source ? " selected" : ""}>${esc(s.id ? t("佈局方案：{name}", { name: s.name }) : t(s.name))}</option>`).join("")}</select></label>` : ""}
        ${deskScreenSelect(info.screens, c.screen, "screen")}
      </div>
      <label class="field-label" for="dx-name">${t("名稱")}</label>
      <input class="field wide" id="dx-name" data-desk="name" maxlength="60" value="${esc(c.name)}" autocomplete="off" spellcheck="false">
      <div class="dx-two">
        <input class="field wide" data-desk="author" maxlength="60" value="${esc(c.author)}" placeholder="${esc(t("作者（可以不填）"))}" autocomplete="off" spellcheck="false">
      </div>
      <textarea class="area dx-desc" data-desk="description" maxlength="600" placeholder="${esc(t("說明（可以不填）"))}">${esc(c.description)}</textarea>

      <div class="group-title">${t("組件")}<span class="num"> ${info.widgets.length}</span></div>
      ${info.widgets.length ? `<ul class="dx-list">${widgets}</ul>` : `<p class="fine">${t("這個螢幕上沒有組件。")}</p>`}
      <p class="fine">${t(info.widgets.some((w) => w.settings.length) ? "打勾的設定才會帶上，標了「個人」的預設不帶。便籤、待辦這些組件保存的內容一律不帶。"
        : "便籤、待辦這些組件保存的內容一律不帶。")}</p>
      ${info.widgets.some((w) => !w.builtin && !w.market && !w.own) && !info.marketKnown ? `<p class="fine">${t("連不上 FullWidget 市場，自己裝的組件都會附在檔案裏。")}</p>` : ""}

      <div class="group-title">${t("主題")}</div>
      <p class="dx-line">${themeLine}</p>

      <div class="group-title">${t("桌布")}</div>
      ${wallSeg}${wallMore}
      <p class="sheet-error" id="desk-error" hidden></p>
    </div>
    <div class="sheet-foot"><span class="file">${t("{n} 個組件", { n: info.widgets.length })}${attached.length ? " · " + t("{n} 個附在檔案裏", { n: attached.length }) : ""}</span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetDeskExport"${info.widgets.length ? "" : " disabled"}>${t("匯出…")}</button></div>`;
}

const DESK_FROM = { builtin: "內建", market: "市場", file: "附在檔案裏" };

function sheetDeskImport(d) {
  const made = d.made && d.made.width ? t("在 {w} × {h}（{s}%）的螢幕上做的", { w: d.made.width, h: d.made.height, s: d.made.scale }) : "";
  const meta = [d.author ? esc(d.author) : "", t("{n} 個組件", { n: d.total }), esc(made)].filter(Boolean).join(" · ");
  const missing = d.widgets.filter((w) => !w.installed);
  const can = missing.filter((w) => w.can);
  const rows = d.widgets.map((w) => {
    const state = w.installed ? `<span class="dx-state ok">${t("已安裝")}</span>`
      : w.can ? `<span class="dx-state">${t(DESK_FROM[w.from])}${w.version ? ` <span class="num">v${esc(w.version)}</span>` : ""}</span>`
      : `<span class="dx-state off">${t("找不到")}</span>`;
    const perms = !w.installed && w.can ? `<div class="dx-perms">${w.permissions.length ? t("需要：") + list(w.permissions.map((p) => `<span class="nb">${esc(permName(p))}</span>`)) : t("不需要任何權限")}</div>` : "";
    return `<li data-key="dxi-${esc(w.widget)}"><div class="dx-row">${tile(w)}<div class="dx-name"><b>${esc(w.name)}${w.count > 1 ? ` <span class="num">×${w.count}</span>` : ""}</b>
      ${perms}</div>${state}</div></li>`;
  }).join("");
  const th = d.theme;
  const themeLine = !th ? t("沒有指定主題，用你現在的主題")
    : th.builtin ? t("內建主題「{name}」", { name: esc(th.name) })
    : th.installed ? t("主題「{name}」（已安裝）", { name: esc(th.name) })
    : th.market ? t("主題「{name}」，套用時從 FullWidget 市場安裝", { name: esc(th.name) })
    : t("主題「{name}」附在檔案裏，套用時安裝", { name: esc(th.name) });
  const w = d.wallpaper;
  const wallPart = !w ? "" : `<div class="group-title">${t("桌布")}</div>
    ${w.file ? `<div class="row dx-toggle"><div class="lab">${t("一起換桌布")}<small>${t("切回原來的方案時，會換回你現在的桌布。")}</small></div>
      <div class="ctl"><button class="switch" role="switch" aria-checked="${!!d.useWallpaper}" aria-label="${esc(t("一起換桌布"))}" data-action="sheetDeskWallUse"></button></div></div>`
      : `<p class="dx-line">${t("桌布沒有附在檔案裏，只給了來源。")}</p>`}
    ${w.source || w.credit ? `<p class="fine dx-tight">${w.credit ? esc(w.credit) : ""}${w.source ? `${w.credit ? " · " : ""}<button class="link" data-action="sheetDeskLink">${t("打開來源網頁")}</button>` : ""}</p>` : ""}`;
  return `<div class="sheet-head"><div style="min-width:0"><h2 id="sheet-title">${t("匯入「{name}」", { name: esc(d.name) })}</h2>
      <div class="meta">${meta}</div></div></div>
    <div class="sheet-body dx">
      ${d.preview ? `<div class="sheet-art dx-art"><img src="${esc(d.preview)}" alt=""></div>` : ""}
      ${d.description ? `<p class="desc">${esc(d.description)}</p>` : ""}
      ${deskScreenSelect(d.screens, d.screen, "importScreen") ? `<div class="dx-picks">${deskScreenSelect(d.screens, d.screen, "importScreen")}</div>` : ""}
      <div class="group-title">${t("組件")}</div>
      <ul class="dx-list">${rows}</ul>
      ${can.length ? `<div class="dx-install"><button class="btn small primary" data-action="sheetDeskInstall"${d.busy ? " disabled" : ""}>${d.busy ? t("安裝中…") : t("安裝缺的 {n} 個組件", { n: can.length })}</button>
        <span>${t("照上面列出的權限安裝；不裝的話，套用時會略過它們。")}</span></div>`
        : missing.length ? `<p class="fine">${t("找不到的 {n} 個組件會略過。", { n: missing.length })}</p>` : ""}
      ${d.crowded ? `<p class="fine warn">${t("這個螢幕比較小，有 {n} 個組件放不下，會疊在一起，套用後可以在排列模式裏挪開。", { n: d.crowded })}</p>` : ""}
      <div class="group-title">${t("主題")}</div>
      <p class="dx-line">${themeLine}${th && th.tweaks ? t("，加上 {n} 項微調（存成你的一個新主題）", { n: th.tweaks }) : ""}</p>
      ${wallPart}
      <p class="fine">${t("套用會存成新的佈局方案並切過去；現在的桌面留在「{name}」，隨時可以切回來。", { name: esc(d.before) })}</p>
    </div>
    <div class="sheet-foot"><span class="file num" title="${esc(d.file)}">${esc(d.file)}</span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn" data-action="sheetDeskLook">${t("在桌面上看看")}</button>
      <button class="btn primary" data-action="sheetDeskApply">${t("套用")}</button></div>`;
}

function applyDesk() {
  const d = sheet && sheet.kind === "deskImport" ? sheet.data : null;
  if (!d) return;
  sheet = null; // answered: closing must not cancel it
  renderSheet();
  api("desk.apply", { token: d.token, screen: d.screen, wallpaper: !!d.useWallpaper }).then((r) => {
    const extra = r.skipped ? t("（{n} 個沒裝的組件略過了）", { n: r.skipped }) : "";
    toast(t("已套用「{name}」{extra}", { name: r.name, extra }), t("切回原來的"), () => api("layout.switch", { id: r.before }));
  }).catch(() => {});
}

// ───────────────────────── one sentence, a whole desk (App.DeskAi.cs) ─────────────────────────

const DAI_EXAMPLES = ["寫論文用的桌面，暗色、簡潔", "賽博朋克風的遊戲桌面", "給長輩用，字大、只要時間天氣"];
const REGION_NAMES = { "top-left": "左上", top: "上面中間", "top-right": "右上", left: "左邊中間", center: "正中間", right: "右邊中間",
  "bottom-left": "左下", bottom: "下面中間", "bottom-right": "右下" };
const regionName = (r) => t(REGION_NAMES[r] || r);
const LOOK_NAMES = { accentColor: "強調色", background: "卡片顏色", textColor: "文字顏色", backgroundOpacity: "卡片不透明度", fontScale: "字的大小",
  radius: "圓角", padding: "內距", style: "樣式", shadow: "陰影" };

/** Starts a go (or again): the host looks at the screen's wallpaper meanwhile. */
function openDeskAi(screen, said, free) {
  const was = sheet && sheet.kind === "deskAi" ? sheet.data : null;
  if (was && was.busy && said) return; // already asking: the answer on its way isn't thrown away
  const text = said || (was ? was.text : "");
  openSheet("deskAi", { loading: true, text });
  call("deskAi.start", { screen: screen || (was && was.screen) || null })
    .then((r) => {
      if (!(sheet && sheet.kind === "deskAi")) return;
      const mode = r.ai.ready && !free ? "api" : "free";
      openSheet("deskAi", { ...r, mode, text, say: "", paste: "" });
      if (said && mode === "api") deskAiAsk();
    })
    .catch((e) => { sheet = null; renderSheet(); toast(t("沒有成功：{msg}", { msg: e.message })); });
}

/** What the host says about the go (after each change): what the user typed here stays. */
function takeDeskAi(info) {
  const was = sheet && sheet.kind === "deskAi" ? sheet.data : null;
  if (!was || !was.token || was.token !== info.token) return;
  sheet.data = { ...info, mode: was.mode, text: was.text, say: was.say, paste: was.paste, problem: was.problem, installing: false };
  renderSheet();
}

/** The wallpaper in a sentence: where it's calm, where faces are. */
function deskAiWall(w) {
  if (!w || w.none) return t(w && w.file ? "讀不懂這張桌布，AI 照一般的習慣排。" : "桌布是純色、幻燈片或 Windows 聚焦，沒有圖片可看；AI 照一般的習慣排。");
  const parts = [];
  // most of it calm: said so, rather than listing six places
  if (w.calm.length >= 5) parts.push(t("大部分地方比較空"));
  else if (w.calm.length) parts.push(t("{list}比較空", { list: list(w.calm.map(regionName)) }));
  if (w.busy.length) parts.push(t("{list}比較熱鬧", { list: list(w.busy.map(regionName)) }));
  if (w.faces && w.faces.length) parts.push(t("{list}有人臉，那裏不放組件", { list: list(w.faces.map(regionName)) }));
  else if (w.facesChecked) parts.push(t("沒有人臉"));
  else parts.push(t("這台電腦不能找人臉"));
  return t("桌布：") + parts.join(t("；")) + t("。");
}

const swatch = (c) => `<span class="dai-swatch" style="background:${esc(c)}"></span><span class="num">${esc(c)}</span>`;

function sheetDeskAi(d) {
  if (d.loading) {
    return `<div class="sheet-head"><div><h2 id="sheet-title">${t("用一句話排桌面")}</h2><div class="meta">${t("正在看桌布…")}</div></div></div>
      <div class="sheet-body"><div class="dai-wait"><span class="dai-dot"></span></div></div>
      <div class="sheet-foot"><span class="file"></span><button class="btn quiet" data-action="sheetCancel">${t("取消")}</button></div>`;
  }
  const p = d.plan;
  const screens = deskScreenSelect(d.screens, d.screen, "daiScreen");
  const api = d.mode === "api";
  const provider = d.ai.provider ? [t(d.ai.provider), d.ai.model].filter(Boolean).join(" · ") : "";
  const modeSeg = `<div class="seg" data-key="dai-mode"><span class="seg-mark"></span>
      <button data-action="daiMode" data-v="api" class="${api ? "on" : ""}">${t("用 AI 服務")}</button>
      <button data-action="daiMode" data-v="free" class="${api ? "" : "on"}">${t("免費模式：複製給 AI")}</button></div>`;
  const status = d.busy ? `<div class="dai-busy"><span class="dai-dot"></span><span id="dai-chars">${d.chars ? t("AI 正在排…已收到 {n} 字", { n: d.chars }) : t("AI 正在排…")}</span>
      <button class="btn small quiet" data-action="daiStop">${t("停止")}</button></div>` : "";
  const problem = d.problem || (d.busy ? null : d.error);
  const err = problem ? `<p class="sheet-error">${esc(problem)}</p>` : "";
  // the API needs a service and a key; free mode works with any AI chat
  const apiHint = api && !d.ai.ready ? `<p class="fine warn">${t("還沒設定 AI 服務：到設定 → AI 工坊選服務、填 key，或者改用免費模式。")}
      <button class="link" data-action="daiSettings">${t("打開設定")}</button></p>` : "";
  const freeSteps = `<ol class="dai-steps">
      <li><span>${t("複製提示詞，貼到任何 AI 聊天（DeepSeek、通義、Kimi……）")}</span><button class="btn small" data-action="daiCopy"${d.busy ? " disabled" : ""}>${t("複製提示詞")}</button></li>
      <li><span>${t("把 AI 回覆的整段貼到這裏")}</span></li></ol>
    <textarea class="area dai-paste" data-dai="paste" placeholder="${esc(t("貼上 AI 的回覆（裏面有一段 JSON）"))}" spellcheck="false">${esc(d.paste || "")}</textarea>
    <div class="dai-row-end"><button class="btn small primary" data-action="daiPaste"${d.busy ? " disabled" : ""}>${t("讀取回覆")}</button></div>`;
  const sent = t("會送給 AI：你說的話、可用的組件和主題、螢幕大小、桌布分析的結果（哪裏空、哪裏有人臉）。");
  const pictureNote = api && d.ai.picture ? t("這個模型能看圖，也會附上一張縮小的桌布（設定 → AI 工坊可以關掉）。") : t("桌布本身不會送出去。");

  if (!p) {
    return `<div class="sheet-head"><div style="min-width:0"><h2 id="sheet-title">${t("用一句話排桌面")}</h2>
        <div class="meta">${t("說想要什麼樣的桌面，AI 挑組件和主題，FullWidget 看著你的桌布排好")}</div></div></div>
      <div class="sheet-body dx dai">
        ${screens ? `<div class="dx-picks">${screens}</div>` : ""}
        <textarea class="area dai-text" data-dai="text" maxlength="600" placeholder="${esc(t("例如：寫論文用的桌面，暗色、簡潔"))}" spellcheck="false" autofocus${d.busy ? " disabled" : ""}>${esc(d.text || "")}</textarea>
        <div class="dai-chips">${DAI_EXAMPLES.map((x) => `<button class="chip" data-action="daiExample" data-v="${esc(t(x))}"${d.busy ? " disabled" : ""}>${esc(t(x))}</button>`).join("")}</div>
        <p class="dx-line dai-wall">${esc(deskAiWall(d.wall))}${d.wall && d.wall.accent ? ` <span class="dai-accent">${t("建議的強調色")} ${swatch(d.wall.accent)}</span>` : ""}</p>
        <div class="group-title">${t("怎麼問 AI")}</div>
        ${modeSeg}
        ${api ? (provider ? `<p class="fine">${esc(provider)}</p>` : "") + apiHint : freeSteps}
        ${status}${err}
        <p class="fine">${sent}${pictureNote}</p>
      </div>
      <div class="sheet-foot"><span class="file"></span>
        <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
        ${api ? `<button class="btn primary" data-action="daiAsk"${d.busy || !d.ai.ready ? " disabled" : ""}>${t("排桌面")}</button>` : ""}</div>`;
  }

  // the plan: its widgets, the ones it wanted that don't exist, the theme, and another sentence
  const can = p.widgets.filter((w) => !w.installed && w.can);
  const rows = p.widgets.map((w, i) => {
    const state = w.installed ? `<span class="dx-state ok">${t("已安裝")}</span>`
      : w.can ? `<span class="dx-state">${t("市場")}</span>` : `<span class="dx-state off">${t("找不到")}</span>`;
    const perms = !w.installed && w.can ? `<div class="dx-perms">${w.permissions.length ? t("需要：") + list(w.permissions.map((q) => `<span class="nb">${esc(permName(q))}</span>`)) : t("不需要任何權限")}</div>` : "";
    const where = w.region === w.asked ? regionName(w.region) : t("{now}（{asked}放不下）", { now: regionName(w.region), asked: regionName(w.asked) });
    const size = w.size === "l" ? t("大") : w.size === "s" ? t("小") : "";
    return `<li data-key="dai-w-${i}"><div class="dx-row">${tile(w)}<div class="dx-name"><b>${esc(w.name)}</b>
        <small>${esc(where)}${size ? " · " + esc(size) : ""}${w.settings ? " · " + t("{n} 項設定", { n: w.settings }) : ""}</small>${perms}</div>${state}</div></li>`;
  }).join("");
  const missing = p.missing.map((m) => {
    const btn = m.state === "made" ? `<span class="dx-state ok">${t("做好了：{name}", { name: esc(m.made) })}</span>`
      : `<button class="btn small${m.state === "sent" ? " quiet" : ""}" data-action="daiMake" data-v="${esc(m.key)}">${t(m.state === "sent" ? "回到工坊" : "交給 AI 工坊做")}</button>`;
    return `<li data-key="dai-m-${esc(m.key)}"><div class="dx-row"><span class="tile"><span class="letter">＋</span></span><div class="dx-name dai-what"><b>${esc(m.what)}</b>
        ${m.region ? `<small>${esc(regionName(m.region))}</small>` : ""}</div>${btn}</div></li>`;
  }).join("");
  const look = Object.entries(p.look || {}).map(([k, v]) => {
    const name = t(LOOK_NAMES[k] || k);
    if (/color$/i.test(k) || k === "background") return `${name} ${swatch(v)}`;
    if (k === "fontScale" || k === "backgroundOpacity") return `${name} <span class="num">${Math.round(v * 100)}%</span>`;
    if (k === "style") return name + t(v === "frosted" ? "：毛玻璃" : "：透明");
    if (k === "shadow") return name + t(v ? "：開" : "：關");
    return `${name} <span class="num">${esc(v)}</span>`;
  });
  const th = p.theme;
  const themeLine = th ? (th.market ? t("主題「{name}」，套用時從 FullWidget 市場安裝", { name: esc(th.name) }) : t("主題「{name}」", { name: esc(th.name) })) : t("用你現在的主題");
  const asked = [d.request, ...(d.changes || [])].filter(Boolean);
  const meta = [t("{n} 個組件", { n: p.widgets.length }), d.tokens ? t("用了 {n} token", { n: d.tokens.toLocaleString() }) : ""].filter(Boolean).join(" · ");
  return `<div class="sheet-head"><div style="min-width:0"><h2 id="sheet-title">${esc(p.name)}</h2><div class="meta">${meta}</div></div></div>
    <div class="sheet-body dx dai">
      ${asked.length ? `<div class="dai-said">${asked.map((x) => `<span class="dai-quote">${esc(x)}</span>`).join("")}</div>` : ""}
      ${p.note ? `<p class="desc">${esc(p.note)}</p>` : ""}
      ${screens ? `<div class="dx-picks">${screens}</div>` : ""}
      <p class="fine dai-wall">${esc(deskAiWall(d.wall))}</p>
      <div class="group-title">${t("組件")}</div>
      <ul class="dx-list">${rows}</ul>
      ${can.length ? `<div class="dx-install"><button class="btn small primary" data-action="daiInstall"${d.installing ? " disabled" : ""}>${d.installing ? t("安裝中…") : t("安裝缺的 {n} 個組件", { n: can.length })}</button>
        <span>${t("照上面列出的權限安裝；不裝的話，套用時會略過它們。")}</span></div>` : ""}
      ${p.crowded ? `<p class="fine warn">${t("螢幕放不下全部，有 {n} 個組件疊在一起，套用後可以在排列模式裏挪開。", { n: p.crowded })}</p>` : ""}
      ${missing ? `<div class="group-title">${t("AI 想要、但還沒有的組件")}</div><ul class="dx-list">${missing}</ul>
        <p class="fine">${t("在 AI 工坊做好、按「放上桌面」後，它會放進這個方案裏 AI 安排的位置。")}</p>` : ""}
      ${p.dropped && p.dropped.length ? `<p class="fine">${t("AI 提到、但用不了的已經拿掉：{list}", { list: esc(list(p.dropped)) })}</p>` : ""}
      <div class="group-title">${t("主題")}</div>
      <p class="dx-line">${themeLine}${look.length ? `<span class="dai-look">${list(look)}</span>` : ""}</p>
      <div class="group-title">${t("再說一句來改")}</div>
      ${modeSeg}
      ${api ? `${apiHint}<div class="dai-say"><input class="field wide" data-dai="say" maxlength="300" value="${esc(d.say || "")}" placeholder="${esc(t("例如：時鐘大一點、待辦放左邊"))}" autocomplete="off" spellcheck="false"${d.busy ? " disabled" : ""}>
        <button class="btn" data-action="daiAsk"${d.busy || !d.ai.ready ? " disabled" : ""}>${t("改")}</button></div>`
        : `<input class="field wide dai-free-say" data-dai="say" maxlength="300" value="${esc(d.say || "")}" placeholder="${esc(t("例如：時鐘大一點、待辦放左邊"))}" autocomplete="off" spellcheck="false">${freeSteps}`}
      ${status}${err}
      <p class="fine">${t("套用會存成新的佈局方案並切過去；現在的桌面留在「{name}」，隨時可以切回來。", { name: esc(d.before) })}</p>
    </div>
    <div class="sheet-foot"><button class="btn quiet" data-action="daiRestart"${d.busy ? " disabled" : ""}>${t("重新開始")}</button><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn" data-action="daiLook"${d.busy ? " disabled" : ""}>${t("在桌面上看看")}</button>
      <button class="btn primary" data-action="daiApply"${d.busy || !p.widgets.some((w) => w.installed) ? " disabled" : ""}>${t("套用")}</button></div>`;
}

/** The AI service is asked (the first sentence, or a change): the plan comes back laid out. */
function deskAiAsk() {
  const d = sheet && sheet.kind === "deskAi" ? sheet.data : null;
  if (!d || d.busy || !d.token) return;
  const text = String((d.plan ? d.say : d.text) || "").trim();
  if (!text) { d.problem = t(d.plan ? "先說要改什麼" : "先說說想要什麼樣的桌面"); return renderSheet(); }
  Object.assign(d, { busy: true, chars: 0, problem: null, error: null });
  renderSheet();
  call("deskAi.ask", { token: d.token, text })
    .then((r) => { if (sheet && sheet.kind === "deskAi" && sheet.data.token === r.token) { sheet.data.say = ""; takeDeskAi(r); } })
    .catch((e) => { if (sheet && sheet.kind === "deskAi" && sheet.data.token === d.token) { Object.assign(sheet.data, { busy: false, problem: e.message }); renderSheet(); } });
}

function applyDeskAi() {
  const d = sheet && sheet.kind === "deskAi" ? sheet.data : null;
  if (!d || !d.plan) return;
  sheet = null; // answered: closing must not cancel it
  renderSheet();
  api("desk.apply", { token: d.token, screen: d.screen, wallpaper: false }).then((r) => {
    const extra = r.skipped ? t("（{n} 個沒裝的組件略過了）", { n: r.skipped }) : "";
    toast(t("已套用「{name}」{extra}", { name: r.name, extra }), t("切回原來的"), () => api("layout.switch", { id: r.before }));
  }).catch(() => {});
}

/** The sheet's own clicks; true when it was one of them. */
function deskAiAction(act, a) {
  if (act === "deskAiOpen") { openDeskAi(null); return true; }
  const d = sheet && sheet.kind === "deskAi" ? sheet.data : null;
  if (!d || !act.startsWith("dai")) return false;
  switch (act) {
    case "daiExample": {
      d.text = a.dataset.v;
      d.problem = null;
      renderSheet();
      const box = document.querySelector(".dai-text");
      if (box) box.focus();
      break;
    }
    case "daiMode": d.mode = a.dataset.v; d.problem = null; renderSheet(); break;
    case "daiSettings": closeSheet(); go("settings"); break;
    case "daiAsk": deskAiAsk(); break;
    case "daiStop": call("deskAi.stop", { token: d.token }).catch(() => {}); break;
    case "daiCopy": {
      const text = String((d.plan ? d.say : d.text) || "").trim();
      if (!text) { d.problem = t(d.plan ? "先說要改什麼" : "先說說想要什麼樣的桌面"); renderSheet(); break; }
      d.problem = null;
      call("deskAi.copy", { token: d.token, text })
        .then(() => { renderSheet(); toast(t("已複製提示詞，貼到 AI 聊天裏")); })
        .catch((e) => { d.problem = e.message; renderSheet(); });
      break;
    }
    case "daiPaste": {
      const text = String(d.paste || "").trim();
      if (!text) { d.problem = t("先把 AI 的回覆貼進來"); renderSheet(); break; }
      call("deskAi.paste", { token: d.token, text })
        .then((r) => { if (sheet && sheet.data === d) { d.paste = ""; d.say = ""; d.problem = null; takeDeskAi(r); } })
        .catch((e) => { d.problem = e.message; renderSheet(); });
      break;
    }
    case "daiInstall":
      d.installing = true;
      renderSheet();
      call("desk.installWidgets", { token: d.token, screen: d.screen })
        .then((r) => {
          if (r.failed.length) toast(t("沒裝上：{list}", { list: list(r.failed) }));
          else if (r.installed.length) toast(t("已安裝 {n} 個組件", { n: r.installed.length }));
        })
        .catch((e) => { toast(t("沒有成功：{msg}", { msg: e.message })); if (sheet && sheet.data === d) { d.installing = false; renderSheet(); } });
      break;
    case "daiMake": api("deskAi.make", { token: d.token, key: a.dataset.v }); break;
    case "daiLook": api("desk.look", { token: d.token, screen: d.screen, wallpaper: false }); break;
    case "daiApply": applyDeskAi(); break;
    case "daiRestart": openDeskAi(d.screen); break;
    default: return false;
  }
  return true;
}

/** Typing in the sheet is kept, so drawing it again doesn't lose it; another screen lays it out again. */
function onDeskAiField(e) {
  const d = sheet && sheet.kind === "deskAi" ? sheet.data : null;
  const el = e.target;
  if (!d || !el || !el.dataset) return;
  if (el.dataset.dai) {
    d[el.dataset.dai] = el.value;
    if (d.problem) { d.problem = null; const er = document.querySelector("#sheet .sheet-error"); if (er) er.remove(); }
    return;
  }
  if (el.dataset.desk === "daiScreen" && e.type === "change") {
    d.screen = el.value;
    call("deskAi.screen", { token: d.token, screen: el.value }).then(takeDeskAi).catch(() => {});
  }
}
$("sheet").addEventListener("input", onDeskAiField);
$("sheet").addEventListener("change", onDeskAiField);
$("sheet").addEventListener("keydown", (e) => {
  // Enter in the box for another sentence asks; Ctrl+Enter in the first one does
  if (!sheet || sheet.kind !== "deskAi" || sheet.data.mode !== "api" || e.key !== "Enter") return;
  if (e.target.dataset.dai === "say" || (e.ctrlKey && e.target.dataset.dai === "text")) { e.preventDefault(); deskAiAsk(); }
});

/** A desk on the market: its picture, what's in it, and a look before anything changes. */
function deskMarketCard(dk, n) {
  const busy = installing === "desk:" + dk.id;
  const facts = [t("{n} 個組件", { n: dk.widgets }), dk.theme ? t("主題「{name}」", { name: esc((marketThemes().find((x) => x.id === dk.theme) || {}).name || themeName(dk.theme)) }) : "", dk.wallpaper ? t("附桌布") : ""].filter(Boolean).join(" · ");
  return `<article class="card${dk.preview ? " has-thumb desk-thumb" : ""}" data-key="md-${esc(dk.id)}" style="--i:${n}">
    ${dk.preview ? `<div class="thumb"><img src="${esc(dk.preview)}" alt="" loading="lazy" draggable="false"></div>` : ""}
    <div class="card-top"><div style="min-width:0"><h3>${esc(dk.name)}</h3>
      <div class="by">${esc(dk.author || t("第三方"))} · <span class="num">v${esc(dk.version)}</span></div></div></div>
    <p>${esc(dk.description || "")}</p>
    <div class="perm quiet">${facts}</div>
    <div class="card-tools"><button class="link" data-action="mPage" data-url="${esc(dk.page)}">${t("在網站上看")}</button></div>
    <div class="card-foot"><span class="have"><span class="num">${esc(kb(dk.bytes))}</span></span>
      <button class="btn primary small" data-action="mDesk" data-id="${esc(dk.id)}"${busy ? " disabled" : ""}>${busy ? t("下載中…") : t("看看")}</button></div>
  </article>`;
}

function editor(i, name) {
  if (i.missing) {
    return `<div class="empty" data-key="missing-${i.id}"><h3>${t("「{name}」已不在組件資料夾裏", { name: esc(i.widget) })}</h3>
      <div>${t("可能被刪除或改名了。放回資料夾後到「添加組件」按「重新掃描」，它就會回來。")}</div>
      <button class="btn danger" data-action="remove">${t("移除這一項")}</button></div>`;
  }
  if (i.off) {
    return `<div class="ed-head" data-key="ed-head">
        ${tile(i, true)}
        <div class="ed-title"><h2>${esc(name)}</h2><div class="meta">${t("已關閉")}</div></div>
        <div class="ed-actions"><button class="btn quiet danger" data-action="remove">${t("移除")}</button></div>
      </div>
      <div class="empty" data-key="off-${i.id}"><h3>${t("這個組件已關閉")}</h3>
        <button class="btn primary" data-action="power" data-id="${i.id}">${t("開啟")}</button></div>`;
  }
  const tabs = [["content", "內容"], ["look", "外觀"], ["behavior", "位置與行為"]];
  const body = ui.tab === "look" ? tabLook(i) : ui.tab === "behavior" ? tabBehavior(i) : tabContent(i);
  const pending = i.pending && i.pending.length
    ? `<div class="notice ask" data-key="pending-${i.id}"><span>${t("它要求新的權限：{list}。允許之前，這部分功能用不了。", { list: list(i.pending.map(permName).map(esc)) })}</span>
        <button class="btn small" data-action="grant" data-widget="${esc(i.widget)}">${t("查看並允許")}</button></div>` : "";
  return `<div class="ed-head" data-key="ed-head">
      ${tile(i, true)}
      <div class="ed-title"><h2>${esc(name)}</h2>
        <div class="meta">${layerName(i.layer)} · ${esc(instThemeName(i))}</div></div>
      <div class="ed-actions">
        <button class="btn" data-action="identify" title="${esc(t("讓它在桌面上閃兩下"))}">${t("定位")}</button>
        <button class="btn quiet" data-action="reload">${t("重新載入")}</button>
        <button class="btn quiet" data-action="duplicate">${t("複製一份")}</button>
        <button class="btn quiet" data-action="aiEdit" title="${esc(t(i.builtin ? "在 AI 工坊裏複製一份來改" : "在 AI 工坊裏改它"))}">${t("用 AI 改")}</button>
        <button class="btn quiet" data-action="power" data-id="${i.id}" title="${esc(t("從桌面拿走，設定都保留"))}">${t("關閉")}</button>
        <button class="btn quiet danger" data-action="remove">${t("移除")}</button>
      </div>
    </div>
    ${pending}<div class="tabs" role="tablist" data-key="tabs"><div class="tabs-mark"></div>
      ${tabs.map(([k, l]) => `<button role="tab" data-action="tab" data-tab="${k}" class="${ui.tab === k ? "on" : ""}">${t(l)}</button>`).join("")}
    </div>
    <div class="ed-body scroll fade" data-key="${i.id}-${ui.tab}">${body}</div>`;
}

function tabContent(i) {
  if (!i.schema || !i.schema.length) return `<div class="empty-note">${t("這個組件沒有可以調整的內容。")}</div>`;
  return `<div class="form">${i.schema.map((s) => {
    const f = { ...s, options: (s.options || []).map((o) => [o.value, o.label]) };
    if (f.type === "select" && f.options.length <= 3 && f.options.every((o) => String(o[1]).length <= 6)) f.type = "seg";
    if (f.type === "slider") f.type = "range";
    const wide = f.type === "textarea";
    return row(s.label, s.description, control(f, i.settings[s.key], "setting"), { key: s.key, tall: wide, stack: wide });
  }).join("")}</div>`;
}

function tabLook(i) {
  const themeOpts = [[null, t("跟隨全局（{name}）", { name: themeName(S.themeId) })], ...S.themes.map((th) => [th.id, th.name])];
  return `<div class="form">
    ${row("主題", "只換這個組件，其他不受影響。", control({ key: "theme", type: "select", options: themeOpts }, i.themeId ?? null, "inst"), { key: "theme" })}
    ${lookForm(i.look, i.overrides, "look")}
    <div class="group-title">${t("進階")}</div>
    ${row("自訂 CSS", "寫給這個組件的樣式，離開輸入框時套用。例：body { letter-spacing: .05em }", control({ key: "css", type: "textarea", code: true, placeholder: "/* 例如 */\n.time { color: gold; }" }, i.customCss, "css"), { key: "css", tall: true, stack: true })}
  </div>`;
}

function tabBehavior(i) {
  const layer = LAYERS.find((x) => x[0] === i.layer) || LAYERS[2];
  const s = i.size || {};
  return `<div class="form">
    ${row("層級", layer[2], seg(LAYERS.map((x) => [x[0], x[1]]), i.layer, at("inst", "layer")), { key: "layer" })}
    ${row("鎖定位置", "鎖定後不能拖動或縮放。排列模式下會暫時解鎖。", control({ key: "locked", type: "toggle", label: "鎖定位置" }, i.locked, "inst"), { key: "locked" })}
    ${row("滑鼠穿透", "點擊會穿過組件落到後面。要關閉，回到這裏或用托盤選單。", control({ key: "clickThrough", type: "toggle", label: "滑鼠穿透" }, i.clickThrough, "inst"), { key: "ct" })}
    ${row("尺寸", t("寬 {w1}–{w2}，高 {h1}–{h2}。也可以在桌面上拖右下角。", { w1: round(s.minWidth), w2: round(s.maxWidth), h1: round(s.minHeight), h2: round(s.maxHeight) }),
      `${control({ key: "width", type: "number", min: s.minWidth, max: s.maxWidth, step: 1 }, round(i.width), "size")}<span class="num" style="color:var(--faint)">×</span>
       ${control({ key: "height", type: "number", min: s.minHeight, max: s.maxHeight, step: 1 }, round(i.height), "size")}`, { key: "size" })}
    ${row("位置", "直接在桌面上拖動組件來移動。", `<span class="num" style="color:var(--muted)">X ${i.x} · Y ${i.y}</span>`, { key: "pos" })}
    ${row("識別碼", "命令行和組件保存的資料用這個名字。", `<span class="num" style="color:var(--muted);user-select:text">${i.id}</span>`, { key: "id" })}
    ${S.developer ? `<div class="group-title">${t("開發者")}</div>
      ${row("開發者工具", "查看這個組件的頁面、日誌和錯誤。也可以在組件上按 F12。", `<button class="btn small" data-action="devtools">${t("打開")}</button>`, { key: "devtools" })}
      ${i.builtin ? "" : row("組件資料夾", "改裏面的檔案並存檔，這個組件就會重新載入。", `<button class="btn small" data-action="widgetFolder" data-widget="${esc(i.widget)}">${t("打開")}</button>`, { key: "wfolder" })}` : ""}
  </div>`;
}

const author = (m) => (m.builtin ? t("內建") : m.own ? t("自己寫的") : esc(m.author || t("第三方")));

/** Widget library groups, as sent by the host in each widget's "category". */
const CATS = [["time", "時間"], ["weather", "天氣"], ["system", "系統"], ["productivity", "效率"], ["info", "資訊"], ["media", "媒體與裝飾"], ["other", "其他"]];
let query = ""; // search text on the add page; not remembered

function card(m, n) {
  const perms = m.builtin || !m.permissions.length ? "" : `<div class="perm">${t("需要：")}${list(m.permissions.map((p) => `<span class="nb">${esc(permName(p))}</span>`))}</div>`;
  const tools = m.builtin ? "" : `<div class="card-tools">
      <button class="link" data-action="export" data-widget="${esc(m.id)}">${t("匯出 .fwz")}</button>
      <button class="link" data-action="widgetFolder" data-widget="${esc(m.id)}">${t("資料夾")}</button>
      <button class="link danger" data-action="uninstall" data-widget="${esc(m.id)}">${t("解除安裝")}</button></div>`;
  // with a preview picture the card leads with it; otherwise with the icon
  const thumb = m.preview ? `<div class="thumb"><img src="${esc(m.preview)}" alt="" loading="lazy" draggable="false"></div>` : "";
  return `<article class="card${m.preview ? " has-thumb" : ""}" data-key="c-${m.id}" style="--i:${n}">${thumb}
    <div class="card-top">${m.preview ? "" : tile(m, true)}<div style="min-width:0"><h3>${esc(m.name)}</h3>
      <div class="by">${author(m)} · <span class="num">v${esc(m.version)}</span></div></div></div>
    <p>${esc(m.description || "")}</p>${perms}${tools}
    <div class="card-foot"><span class="have">${m.count ? t("桌面上有 {n} 個", { n: m.count }) : t("還沒放上桌面")}</span>
      <button class="btn${m.count ? "" : " primary"} small" data-action="add" data-widget="${esc(m.id)}">${m.count ? t("再放一個") : t("放到桌面")}</button></div>
  </article>`;
}

// ── the online market (Core/Market.cs) ──
let market = null;      // { widgets, site, offline } from the host
let marketErr = "", marketBusy = false, installing = null;

function loadMarket(refresh) {
  if (marketBusy) return;
  marketBusy = true;
  marketErr = "";
  render();
  call("market.list", { refresh: !!refresh })
    .then((r) => { market = r; })
    .catch((e) => { marketErr = e.message; })
    .finally(() => { marketBusy = false; render(); });
}

/** "1.10.0" vs "1.9.2", by numbers. */
function cmpVer(a, b) {
  const p = (v) => String(v).split(/[-+]/)[0].split(".").map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return Math.sign(d); }
  return 0;
}
/** "new", "update", "installed" or "builtin" (a built-in widget has that id). */
function marketState(w) {
  const have = widgetOf(w.id);
  return !have ? "new" : have.builtin ? "builtin" : cmpVer(w.version, have.version) > 0 ? "update" : "installed";
}
const marketList = () => (market ? market.widgets.filter((w) => marketState(w) !== "builtin") : []);
const marketPlugins = () => (market && market.plugins) || [];
const pluginState = (p) => (!p.installed ? "new" : cmpVer(p.version, p.installed) > 0 ? "update" : "installed");
const marketThemes = () => (market && market.themes) || [];
const marketDesks = () => (market && market.desks) || [];
const updatesCount = () => marketList().filter((w) => marketState(w) === "update").length + marketPlugins().filter((p) => pluginState(p) === "update").length
  + marketThemes().filter((th) => pluginState(th) === "update").length;

/** A theme in the market: its picture, what it builds on, install, update or use. */
function themeMarketCard(th, n) {
  const st = pluginState(th);
  const busy = installing === "theme:" + th.id;
  const btn = st === "new" || st === "update"
    ? `<button class="btn primary small" data-action="mTheme" data-id="${esc(th.id)}"${busy ? " disabled" : ""}>${busy ? t("下載中…") : st === "update" ? t("更新到 v{v}", { v: esc(th.version) }) : t("安裝")}</button>`
    : th.id === S.themeId ? `<span class="have">${t("使用中")}</span>`
    : `<button class="btn small" data-action="mThemeUse" data-id="${esc(th.id)}">${t("使用")}</button>`;
  const left = st === "new" ? `<span class="num">${esc(kb(th.bytes))}</span>` : t("已安裝 v{v}", { v: esc(th.installed) });
  return `<article class="card${th.preview ? " has-thumb theme-thumb" : ""}" data-key="mt-${esc(th.id)}" style="--i:${n}">
    ${th.preview ? `<div class="thumb"><img src="${esc(th.preview)}" alt="" loading="lazy" draggable="false"></div>` : ""}
    <div class="card-top"><div style="min-width:0"><h3>${esc(th.name)}</h3>
      <div class="by">${esc(th.author || t("第三方"))} · <span class="num">v${esc(th.version)}</span></div></div></div>
    <p>${esc(th.description || "")}</p>
    <div class="perm quiet">${th.base ? t("基於「{name}」，組件為它做的專屬設計照樣有", { name: esc(themeName(th.base)) }) : t("獨立主題：組件顯示基本的樣子")}</div>
    <div class="card-tools"><button class="link" data-action="mPage" data-url="${esc(th.page)}">${t("在網站上看")}</button></div>
    <div class="card-foot"><span class="have">${left}</span>${btn}</div>
  </article>`;
}
const PLUG_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 17v4"/></svg>';

/** An official plugin in the market: what it is, what it runs, install or update. */
function pluginCard(p, n) {
  const st = pluginState(p);
  const busy = installing === "plugin:" + p.id;
  const btn = st === "installed" ? `<span class="have">${t("已安裝 v{v}", { v: esc(p.installed) })}</span>`
    : `<button class="btn primary small" data-action="mPlugin" data-id="${esc(p.id)}"${busy ? " disabled" : ""}>${busy ? t("下載中…") : st === "update" ? t("更新到 v{v}", { v: esc(p.version) }) : t("安裝")}</button>`;
  return `<article class="card plugin-card" data-key="mp-${esc(p.id)}" style="--i:${n}">
    <div class="card-top"><span class="tile big plug">${PLUG_ICON}</span><div style="min-width:0"><h3>${esc(p.name)}</h3>
      <div class="by"><span class="official">${t("官方")}</span> · <span class="num">v${esc(p.version)}</span></div></div></div>
    <p>${esc(p.description || "")}</p>
    <div class="perm">${t("在你的電腦上運行")}<code>${esc(p.run)}</code></div>
    <div class="card-tools"><button class="link" data-action="mPage" data-url="${esc(p.page)}">${t("看原始碼")}</button></div>
    <div class="card-foot"><span class="have">${st === "new" ? `<span class="num">${esc(kb(p.bytes))}</span>` : st === "update" ? t("已安裝 v{v}", { v: esc(p.installed) }) : ""}</span>${btn}</div>
  </article>`;
}
const kb = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** The widget's picture in the global theme and the app's language, falling back like the library does. */
function previewFor(w) {
  if (!w.preview) return null;
  if (!w.preview.includes("{")) return w.preview;
  const want = (th, l) => w.preview.replace("{theme}", th).replace("{lang}", l);
  const have = new Set(w.previews || []);
  const tries = [want(S.themeId, LANG), want(S.themeId, "en"), want(S.themeId, "zh-TW"), ...S.themes.map((th) => want(th.id, LANG))];
  return tries.find((u) => have.has(u)) || (w.previews && w.previews[0]) || null;
}

function marketCard(w, n) {
  const st = marketState(w), have = widgetOf(w.id);
  const perms = w.permissions.length ? `<div class="perm">${t("需要：")}${list(w.permissions.map((p) => `<span class="nb">${esc(permName(p))}</span>`))}</div>`
    : `<div class="perm quiet">${t("不需要任何權限")}</div>`;
  const img = previewFor(w);
  const thumb = img ? `<div class="thumb"><img src="${esc(img)}" alt="" loading="lazy" draggable="false"></div>` : "";
  const busy = installing === w.id;
  const label = busy ? t("下載中…") : st === "update" ? t("更新到 v{v}", { v: esc(w.version) }) : t("安裝");
  const btn = st === "new" || st === "update"
    ? `<button class="btn primary small" data-action="mInstall" data-widget="${esc(w.id)}"${busy ? " disabled" : ""}>${label}</button>`
    : `<button class="btn small" data-action="add" data-widget="${esc(w.id)}">${t("放到桌面")}</button>`;
  const left = st === "new" ? `<span class="num">${esc(kb(w.bytes))}</span>` : t("已安裝 v{v}", { v: esc(have.version) });
  return `<article class="card${img ? " has-thumb" : ""}" data-key="m-${w.id}" style="--i:${n}">${thumb}
    <div class="card-top">${img ? "" : w.icon ? `<span class="tile big"><img src="${esc(w.icon)}" alt=""></span>` : ""}<div style="min-width:0"><h3>${esc(w.name)}</h3>
      <div class="by">${esc(w.author || t("第三方"))} · <span class="num">v${esc(w.version)}</span></div></div></div>
    <p>${esc(w.description || "")}</p>${perms}
    <div class="card-tools"><button class="link" data-action="mPage" data-url="${esc(w.page)}">${t("在網站上看")}</button></div>
    <div class="card-foot"><span class="have">${left}</span>${btn}</div>
  </article>`;
}

/** The market's tabs: what each one lists, and how to search it. */
const MARKET_TABS = [
  ["widgets", "組件", "搜尋組件"],
  ["plugins", "插件", "搜尋插件"],
  ["desks", "桌面方案", "搜尋桌面方案"],
  ["themes", "主題", "搜尋主題"],
];
let mquery = ""; // search text in the market; not remembered

/** What can be updated, per tab. */
function marketUpdates() {
  return {
    widgets: marketList().filter((w) => marketState(w) === "update").length,
    plugins: marketPlugins().filter((p) => pluginState(p) === "update").length,
    desks: 0,
    themes: marketThemes().filter((th) => pluginState(th) === "update").length,
  };
}

/** A card that says how to put one's own on the market. */
function submitCard(title, text) {
  return `<article class="card dev" data-key="m-dev" style="--i:0">
      <div class="card-top"><div><h3>${t(title)}</h3><div class="by">GitHub</div></div></div>
      <p>${t(text)}</p>
      <div class="card-foot wrap"><button class="btn small" data-action="mSite">${t("怎樣投稿")}</button></div>
    </article>`;
}

/** The FullWidget market: widgets, plugins, desks and themes, a tab each. */
function pageMarket() {
  if (!market && !marketBusy && !marketErr) setTimeout(() => loadMarket(false));
  const tab = MARKET_TABS.some(([k]) => k === ui.mtab) ? ui.mtab : "widgets";
  const words = mquery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const has = (text) => words.every((x) => text.toLowerCase().includes(x));
  const counts = { widgets: marketList().length, plugins: marketPlugins().length, desks: marketDesks().length, themes: marketThemes().length };
  const ups = marketUpdates();
  const tabs = `<div class="tabs market-tabs" role="tablist" data-key="mtabs"><div class="tabs-mark"></div>${MARKET_TABS.map(([k, label]) =>
    `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-action="mtab" data-tab="${k}">${t(label)}${market ? `<span class="num">${counts[k]}</span>` : ""}${ups[k] ? `<span class="badge" title="${esc(t("{n} 個可以更新", { n: ups[k] }))}">${ups[k]}</span>` : ""}</button>`).join("")}</div>`;
  let chips = "", body;
  if (!market && (marketBusy || !marketErr)) body = `<div class="none" data-key="m-wait">${t("正在讀取 FullWidget 市場…")}</div>`;
  else if (!market) body = `<div class="none" data-key="m-err">${esc(marketErr)}<br><button class="btn small" data-action="mRefresh" style="margin-top:12px">${t("重試")}</button></div>`;
  else {
    const note = market.offline ? `<div class="market-note" data-key="m-off">${t("連不上 FullWidget 市場，顯示的是上次的清單。")}</div>` : "";
    const none = (kind) => `<div class="none" data-key="m-none-${tab}">${words.length ? t("沒有名稱或說明含「{q}」的{kind}", { q: esc(mquery.trim()), kind: t(kind) }) : t("市場裏還沒有{kind}。", { kind: t(kind) })}</div>`;
    let n = 1, cards = "";
    if (tab === "widgets") {
      const all = marketList();
      const cats = CATS.filter(([c]) => all.some((w) => w.category === c));
      if (ui.mcat && !cats.some(([c]) => c === ui.mcat)) ui.mcat = null;
      const found = all.filter((w) => (!ui.mcat || w.category === ui.mcat) && has(`${w.id} ${w.name} ${w.description} ${w.author}`));
      // updates first, then the newest
      const sorted = [...found.filter((w) => marketState(w) === "update"), ...found.filter((w) => marketState(w) !== "update").sort((a, b) => String(b.updated).localeCompare(String(a.updated)))];
      cards = sorted.map((w) => marketCard(w, n++)).join("") || none("組件");
      chips = all.length ? [[null, "全部", all.length], ...cats.map(([c, l]) => [c, l, all.filter((w) => w.category === c).length])]
        .map(([c, l, k]) => `<button class="chip${(ui.mcat || null) === c ? " on" : ""}" data-action="mcat" data-cat="${c || ""}">${t(l)}<span class="num">${k}</span></button>`).join("") : "";
      body = note + submitCard("把你的組件放上市場", "寫好的組件可以投稿到 FullWidget 市場，審核通過後大家都能在這裏安裝。") + cards;
    } else if (tab === "plugins") {
      cards = marketPlugins().filter((p) => has(`${p.id} ${p.name} ${p.description}`)).map((p) => pluginCard(p, n++)).join("") || none("插件");
      body = note + `<div class="gallery-head" data-key="mh-plugins"><span>${t("FullWidget 自己做的插件，讓組件拿到更多資料。只收官方的，原始碼都公開。")}</span></div>` + cards;
    } else if (tab === "desks") {
      cards = marketDesks().filter((dk) => has(`${dk.id} ${dk.name} ${dk.description} ${dk.author}`))
        .sort((a, b) => String(b.updated).localeCompare(String(a.updated))).map((dk) => deskMarketCard(dk, n++)).join("") || none("桌面方案");
      body = note + `<div class="gallery-head" data-key="mh-desks"><span>${t("整套桌面：組件、主題和桌布。先看看放在你螢幕上的樣子，套用時存成新的佈局方案。")}</span></div>`
        + submitCard("把你的桌面放上市場", "在「我的組件 → 桌面方案…」匯出，再投稿到 FullWidget 市場，審核通過後大家都能一鍵套用。") + cards;
    } else {
      // updates first, then the newest
      cards = marketThemes().filter((th) => has(`${th.id} ${th.name} ${th.description} ${th.author}`))
        .sort((a, b) => (pluginState(b) === "update") - (pluginState(a) === "update") || String(b.updated).localeCompare(String(a.updated)))
        .map((th) => themeMarketCard(th, n++)).join("") || none("主題");
      body = note + `<div class="gallery-head" data-key="mh-themes"><span>${t("換掉所有組件的外觀。裝好後在「主題」頁切換。")}</span></div>`
        + submitCard("把你的主題放上市場", "在「主題」頁另存、編輯好的主題，可以投稿到 FullWidget 市場，審核通過後大家都能安裝。") + cards;
    }
  }
  const placeholder = t((MARKET_TABS.find(([k]) => k === tab) || MARKET_TABS[0])[2]);
  return `<div class="page-head" data-key="h-market"><h1>${t("FullWidget 市場")}</h1>
      <div class="head-tools">
        <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>
          <input class="field" id="market-search" type="search" value="${esc(mquery)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" spellcheck="false" autocomplete="off"></label>
        <button class="btn quiet" data-action="mRefresh"${marketBusy ? " disabled" : ""}>${t("重新整理")}</button>
        <button class="btn" data-action="mSite">${t("在網站上看")}</button>
      </div></div>
    ${tabs}
    ${chips ? `<div class="cats" data-key="cats-m">${chips}</div>` : ""}
    <div class="gallery scroll stagger" data-key="gallery-m-${tab}">${body}</div>`;
}

function pageAdd() {
  // someone who has third-party widgets gets told about their updates
  if (!market && !marketBusy && !marketErr && S.catalog.some((m) => !m.builtin && !m.own)) setTimeout(() => loadMarket(false));
  const cats = CATS.filter(([c]) => S.catalog.some((m) => m.category === c));
  if (ui.cat && !cats.some(([c]) => c === ui.cat)) ui.cat = null;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? S.catalog.filter((m) => words.every((w) => m.search.includes(w))) : null;
  let n = 0;
  let body;
  if (found) {
    body = found.length ? found.map((m) => card(m, n++)).join("")
      : `<div class="none" data-key="none">${t("沒有名稱或說明含「{q}」的組件", { q: esc(query.trim()) })}</div>`;
  } else {
    body = cats.filter(([c]) => !ui.cat || c === ui.cat).map(([c, label]) => {
      const group = S.catalog.filter((m) => m.category === c);
      return `<h2 class="cat-head" data-key="cat-${c}">${t(label)}<span class="num">${group.length}</span></h2>` + group.map((m) => card(m, n++)).join("");
    }).join("");
  }
  const chips = [[null, "全部", S.catalog.length], ...cats.map(([c, l]) => [c, l, S.catalog.filter((m) => m.category === c).length])]
    .map(([c, l, k]) => `<button class="chip${!found && (ui.cat || null) === c ? " on" : ""}" data-action="cat" data-cat="${c || ""}">${t(l)}<span class="num">${k}</span></button>`).join("");
  const problems = !found && S.problems && S.problems.length ? `<section class="problems" data-key="problems">
      <div class="problems-head"><b>${t("{n} 個組件資料夾沒有載入", { n: S.problems.length })}</b>
        <button class="btn quiet small" data-action="openFolder" data-which="widgets">${t("打開組件目錄")}</button></div>
      ${S.problems.map((p) => `<div class="problem"><span class="num">${esc(p.folder)}</span><span>${esc(p.message)}</span></div>`).join("")}
    </section>` : "";
  const ai = found || (ui.cat && ui.cat !== "other") ? "" : `<article class="card dev ai-card" data-key="c-ai" style="--i:${n}">
      <div class="card-top"><div><h3>${t("用 AI 做一個")}</h3><div class="by">${t("AI 工坊")}</div></div></div>
      <p>${t("用一般的話描述想要的組件，AI 寫好在工坊裏跑起來，可以接著改，滿意了放上桌面。")}</p>
      <div class="card-foot wrap"><button class="btn primary small" data-action="workshop">${t("打開 AI 工坊")}</button></div>
    </article>`;
  const dev = found || (ui.cat && ui.cat !== "other") ? "" : `<article class="card dev" data-key="c-dev" style="--i:${n}">
      <div class="card-top"><div><h3>${t("自己寫一個組件")}</h3><div class="by">HTML / CSS / JS</div></div></div>
      <p>${t("從模板開始，十分鐘做出第一個。改了檔案存檔，桌面上就會更新。")}</p>
      <div class="card-foot wrap"><button class="btn primary small" data-action="create">${t("新建組件")}</button>
        <button class="btn small" data-action="guide">${t("開發文檔")}</button>
        ${S.developer ? "" : `<button class="btn quiet small" data-action="rescan" title="${esc(t("放進新的組件資料夾後按這裏"))}">${t("重新掃描")}</button>`}</div>
    </article>`;
  return `<div class="page-head" data-key="h-add"><h1>${t("添加組件")}</h1>
      <div class="head-tools">
        <button class="btn tool" data-action="goto" data-page="market" title="${esc(t("更多組件、插件、桌面方案和主題"))}" aria-label="${esc(t("FullWidget 市場"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5 6 4.5h12l1.5 5"/><path d="M4.5 9.5a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0"/><path d="M5.5 11.5v8h13v-8M10 19.5v-4.5h4v4.5"/></svg><span>${t("FullWidget 市場")}</span></button>
        <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>
          <input class="field" id="add-search" type="search" value="${esc(query)}" placeholder="${esc(t("搜尋組件"))}" aria-label="${esc(t("搜尋組件"))}" spellcheck="false" autocomplete="off"></label>
        <button class="btn tool" data-action="import" title="${esc(t("也可以把 .fwz 檔案拖到這個視窗"))}" aria-label="${esc(t("安裝 .fwz 檔案…"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14"/></svg><span>${t("安裝 .fwz 檔案…")}</span></button>
        <button class="btn tool" data-action="workshop" title="${esc(t("用一般的話描述，AI 寫好組件"))}" aria-label="${esc(t("用 AI 做…"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/></svg><span>${t("用 AI 做…")}</span></button>
        <button class="btn tool" data-action="create" title="${esc(t("用 HTML / CSS / JS 自己寫一個"))}" aria-label="${esc(t("新建組件…"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>${t("新建組件…")}</span></button>
      </div></div>
    <div class="cats" data-key="cats">${chips}</div>
    <div class="gallery scroll stagger" data-key="gallery">${problems}${body}${ai}${dev}</div>`;
}

function permName(p) {
  if (p === "system") return t("系統資訊");
  if (p === "shell.open") return t("打開網址");
  if (p === "notify") return t("通知");
  if (p === "audio") return t("音量");
  if (p === "media") return t("媒體播放");
  if (p === "shell.launch") return t("打開程式");
  if (p === "shell.run") return t("執行命令");
  if (p.startsWith("plugin:fullwidget.")) return t("官方插件 {name}", { name: pluginTitle(p.slice(7)) });
  if (p.startsWith("plugin:")) return t("插件 {name}", { name: p.slice(7) });
  if (p.startsWith("network:")) return p.slice(8) === "*" ? t("連到任何網站") : t("連網 {host}", { host: p.slice(8) });
  return p;
}

/** An official plugin's name, from the market list or the installed ones. */
function pluginTitle(id) {
  const m = marketPlugins().find((x) => x.id === id) || (S.plugins || []).find((x) => x.name === id);
  return m ? m.name || m.title : id;
}

/** What each permission lets a widget do, for the install and allow dialogs. */
function permInfo(p) {
  if (p === "system") return { icon: "chip", title: t("讀取系統資訊"), desc: t("處理器、記憶體、網速、磁碟和電池的使用情況。") };
  if (p === "shell.open") return { icon: "open", title: t("打開網址"), desc: t("用你的瀏覽器打開網頁或郵件連結。") };
  if (p === "notify") return { icon: "bell", title: t("顯示通知"), desc: t("在螢幕角落彈出 Windows 通知，例如時間到了。") };
  if (p === "shell.launch") return { icon: "open", title: t("打開程式和檔案"), desc: t("打開你電腦上的程式、資料夾和檔案，並讀取它們的名稱和圖標。只在你信任這個組件時允許。"), warn: true };
  if (p === "audio") return { icon: "speaker", title: t("調整音量"), desc: t("讀取和改變系統音量，也可以靜音。") };
  if (p === "media") return { icon: "note", title: t("讀取和控制正在播放的媒體"), desc: t("看到正在播放的歌名、歌手和封面，可以播放、暫停和切換曲目。") };
  if (p === "shell.run") return { icon: "open", title: t("在這台電腦上執行命令"), desc: t("運行 PowerShell 命令或其他程式，能做你能做的任何事。只有你自己寫的組件能有這個權限。"), warn: true };
  if (p.startsWith("plugin:fullwidget.")) return { icon: "chip", title: t("使用官方插件「{name}」", { name: pluginTitle(p.slice(7)) }), desc: t("讀取這個 FullWidget 官方插件提供的資料。插件要另外安裝，在「FullWidget 市場 → 插件」。") };
  if (p.startsWith("plugin:")) return { icon: "chip", title: t("使用插件「{name}」", { name: p.slice(7) }), desc: t("和你的插件交換資料；插件本身要另外在「設定 → 插件」裏允許。"), warn: true };
  const h = p.slice(8);
  if (h === "*") return { icon: "globe", title: t("連到任何網站"), desc: t("可以和任何網站收發資料。"), warn: true };
  if (h.startsWith("*.")) return { icon: "globe", title: t("連到 {host} 和它的子網域", { host: h.slice(2) }), desc: t("和這些網站收發資料。") };
  return { icon: "globe", title: t("連到 {host}", { host: h }), desc: t("和這個網站收發資料。") };
}

const PERM_ICONS = {
  speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z"/><path d="M10 20.5h4"/>',
  chip: '<path d="M6 6h12v12H6z"/><path d="M9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.6 5.2 3.6 8.5s-1 6.1-3.6 8.5c-2.6-2.4-3.6-5.2-3.6-8.5s1-6.1 3.6-8.5z"/>',
  open: '<path d="M13 4.5h6.5V11M19.5 4.5 11 13"/><path d="M10 6.5H4.5v13h13V14"/>',
  note: '<path d="M9.5 17.5V6l9-2v11.5"/><circle cx="7" cy="17.5" r="2.5"/><circle cx="16" cy="15.5" r="2.5"/>',
};

function permList(list, fresh = [], unknown = []) {
  if (!list.length && !unknown.length) {
    return `<div class="perm-none">${t("它不需要任何權限：只顯示自己的內容，不能連網，也讀不到你電腦上的資訊。")}</div>`;
  }
  const items = list.map((p) => {
    const x = permInfo(p);
    return `<li class="${x.warn ? "warn" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true">${PERM_ICONS[x.icon]}</svg>
      <div><b>${esc(x.title)}${fresh.includes(p) ? `<span class="tag">${t("新")}</span>` : ""}</b><small>${esc(x.desc)}</small></div></li>`;
  }).join("") + unknown.map((p) => `<li class="off"><svg viewBox="0 0 24 24" aria-hidden="true">${PERM_ICONS.chip}</svg>
      <div><b>${esc(p)}</b><small>${t("這個版本的 FullWidget 不認得，會被忽略。")}</small></div></li>`).join("");
  return `<div class="perm-title">${t("它可以：")}</div><ul class="perms">${items}</ul>`;
}

/** A theme's picture: the built-in ones ship with the app, the user's have one from the market,
    and one without a picture gets a card drawn in its colours. */
function themeArt(th) {
  if (th.builtin) return `<img src="img/theme-${esc(th.id)}.png" alt="">`;
  if (th.preview) return `<img src="${esc(th.preview)}" alt="">`;
  const l = th.look || {};
  const style = `--sw-bg:${esc(l.background || "#161822")};--sw-fg:${esc(l.textColor || "#fff")};--sw-ac:${esc(l.accentColor || "#4cc9f0")};--sw-r:${Number(l.radius) || 0}px`;
  return `<div class="t-swatch" style="${style}" aria-hidden="true"><div><b class="num">12:34</b><i></i><i></i></div><div><i></i><i></i><i></i></div></div>`;
}

/** Under a theme of the user's: what it builds on (or that it stands alone), version and author. */
function themeMeta(th) {
  if (th.builtin) return "";
  const kind = th.base ? t("基於「{name}」", { name: esc(themeName(th.base)) }) : t("獨立主題");
  return `<div class="t-meta">${kind}${th.version ? ` · <span class="num">v${esc(th.version)}</span>` : ""}${th.author ? ` · ${esc(th.author)}` : ""}</div>`;
}

/** The fields of the theme editor (Core/ThemeStudio.cs): the appearance values, then its own. */
const THEME_FIELDS = [
  { group: "顏色" },
  { key: "background", label: "底色", type: "color" },
  { key: "backgroundOpacity", label: "底色不透明度", type: "range", min: 0, max: 1, step: 0.01, pct: true },
  { key: "textColor", label: "文字色", type: "color" },
  { key: "muted", label: "次要文字色", type: "color", desc: "日期、單位、說明這些淡一點的字。", editor: true },
  { key: "accentColor", label: "強調色", type: "color", desc: "進度、圓環、選中的項目用這個顏色。" },
  { group: "字型" },
  { key: "fontFamily", label: "內文", type: "font" },
  { key: "fontTitle", label: "標題", type: "font", editor: true },
  { key: "fontNum", label: "數字", type: "font", editor: true },
  { key: "fontScale", label: "字號", type: "range", min: 0.7, max: 1.6, step: 0.05, pct: true },
  { group: "形狀" },
  { key: "style", label: "卡片", type: "seg", options: [["transparent", "透明"], ["frosted", "毛玻璃"], ["snapshot", "快照"]] },
  { key: "radius", label: "圓角", type: "range", min: 0, max: 32, step: 1, unit: "px" },
  { key: "padding", label: "內距", type: "range", min: 0, max: 40, step: 1, unit: "px" },
  { key: "border", label: "邊框顏色", type: "color", editor: true },
  { key: "shadow", label: "陰影", type: "toggle" },
  { key: "shadowSize", label: "陰影大小", type: "seg", options: [["soft", "柔和"], ["strong", "明顯"]], editor: true },
  { key: "opacity", label: "整體不透明度", type: "range", min: 0.3, max: 1, step: 0.01, pct: true },
  { group: "紋理" },
  { key: "texture", label: "卡片紋理", type: "seg", options: [["none", "無"], ["paper", "紙紋"], ["image", "圖片"]], editor: true },
  { group: "元件" },
  { key: "check", label: "勾選框", type: "seg", options: [["round", "圓"], ["square", "方"]], editor: true },
  { key: "button", label: "按鈕", type: "seg", options: [["rounded", "圓角"], ["pill", "膠囊"], ["square", "方角"]], editor: true },
];

/** Editing a theme of the user's: every change shows on the desktop at once. */
function themeEditor(th) {
  const own = th.own || {}, ed = th.editor || {}, look = th.look || {};
  const value = (f) => {
    if (!f.editor) return look[f.key];
    if (f.key in ed && !(f.type === "color" && !/^#/.test(ed[f.key]))) return ed[f.key];
    return f.type === "color" ? (f.key === "muted" ? look.textColor : "#ffffff") : f.type === "seg" ? null : "";
  };
  let form = row("名稱", "", `<input class="field wide" maxlength="32" value="${esc(th.name)}" ${at("tedit", "name")} autocomplete="off" spellcheck="false">`, { key: "te-name" })
    + row("基礎", th.base ? "組件為這套內建主題做的專屬設計照樣套用。" : "獨立主題：組件顯示基本的樣子。",
      control({ key: "base", type: "select", options: [["", "獨立（不基於內建主題）"], ...S.themes.filter((x) => x.builtin).map((x) => [x.id, x.name])] }, th.base || "", "tedit"), { key: "te-base" });
  for (const f of THEME_FIELDS) {
    if (f.group) { form += `<div class="group-title">${t(f.group)}</div>`; continue; }
    const set = f.editor ? f.key in ed : f.key in own;
    let ctl = control(f, value(f), "tedit");
    if (f.key === "accentColor") ctl += `<button class="btn small quiet" data-action="teSystemAccent">${t("跟著 Windows")}</button>`;
    if (f.key === "border") ctl += `<button class="btn small quiet" data-action="teNoBorder">${t("不要邊框")}</button>`;
    if (f.key === "texture" && ed.texture === "image") ctl += `<button class="btn small" data-action="teTexture">${t("換一張圖片…")}</button>`;
    const desc = f.key === "accentColor" && own.accentColor === "system" ? "跟著 Windows 的強調色。"
      : f.key === "border" && ed.border === "none" ? "沒有邊框。" : f.desc;
    form += row(f.label, desc, ctl, { key: "te-" + f.key, mark: set, reset: set ? at("tedit", f.key) : "" });
  }
  const size = th.bytes || 0, over = size > 10 * 1048576;
  return `<div class="page-head" data-key="h-themes"><h1><button class="btn quiet back" data-action="teDone" aria-label="${esc(t("返回"))}">‹</button>${esc(th.name)}<span class="sub">${t("編輯主題")}</span></h1>
      <div class="head-tools">
        ${th.id === S.themeId ? `<span class="tag">${t("使用中")}</span>` : `<button class="btn" data-action="theme" data-id="${esc(th.id)}">${t("用這個主題看效果")}</button>`}
        <button class="btn primary" data-action="teDone">${t("完成")}</button>
      </div></div>
    <div class="scroll stagger" data-key="te-body">
      <section class="panel" style="--i:0">
        <div class="panel-head"><div><h2>${t("外觀")}</h2><p>${th.id === S.themeId ? t("改的時候桌面上的組件跟著變。標了點的是這個主題自己設的，按「重設」就回到基礎主題的樣子。")
          : t("先按上面的「用這個主題看效果」，改的時候就能在桌面上看到。")}</p></div></div>
        <div class="form">${form}</div>
      </section>
      <section class="panel" style="--i:1">
        <div class="panel-head"><div><h2>${t("進階")}</h2><p>${t("theme.css 會放進每個組件頁面。存檔後桌面上的組件馬上跟著變。")}</p></div></div>
        <div class="form">
          ${row("theme.css", "編輯器改的值寫在它最前面那一段，你寫的放在後面。", `<button class="btn small" data-action="teCss">${t("用記事本打開")}</button><button class="btn small quiet" data-action="teFolder">${t("打開資料夾")}</button>`, { key: "te-css" })}
          ${row("只改一個組件", "", `<code class="te-code">:root[data-widget="fullwidget.clock"] .time { … }</code><button class="btn small quiet" data-action="teCopyCode">${t("複製")}</button>`, { key: "te-one" })}
          ${row("大小", over ? "超過 10 MB 了：主題最大 10 MB，匯出和上市場都不行。把太大的字體或圖片換掉吧。" : "主題最大 10 MB。",
            `<span class="num${over ? " over" : ""}">${esc(kb(size))}</span>`, { key: "te-size" })}
        </div>
      </section>
    </div>`;
}

function pageThemes() {
  const editing = ui.themeEdit && S.themes.find((x) => x.id === ui.themeEdit && x.mine);
  if (editing) return themeEditor(editing);
  ui.themeEdit = null;
  const cards = S.themes.map((th, n) => `<div class="theme-slot" data-key="ts-${esc(th.id)}" style="--i:${n}">
      <button class="theme${th.id === S.themeId ? " on" : ""}" data-action="theme" data-id="${esc(th.id)}" data-key="t-${esc(th.id)}">
        ${themeArt(th)}
        <div class="t-name">${esc(th.name)}${th.id === S.themeId ? `<span class="tag">${t("使用中")}</span>` : ""}</div>
        <div class="t-desc">${esc(th.description || "")}</div>${themeMeta(th)}
        ${!th.builtin && !th.base && th.id === S.themeId ? `<div class="t-note">${t("獨立主題不套用組件為內建主題做的專屬設計，組件顯示基本的樣子。")}</div>` : ""}
      </button>
      ${th.builtin ? "" : `<div class="t-actions">
        ${th.mine ? `<button class="btn small" data-action="themeEdit" data-id="${esc(th.id)}">${t("編輯")}</button>`
          : `<button class="btn small" data-action="themeCopy" data-id="${esc(th.id)}" title="${esc(t("市場上的主題更新時會蓋掉改動，複製一份再改"))}">${t("複製來改")}</button>`}
        ${th.mine ? `<button class="btn small quiet" data-action="themeCopy" data-id="${esc(th.id)}">${t("複製")}</button>` : ""}
        <button class="btn small quiet" data-action="themeExport" data-id="${esc(th.id)}">${t("匯出")}</button>
        <button class="btn small quiet" data-action="themeFolder" data-id="${esc(th.id)}">${t("資料夾")}</button>
        <button class="btn small quiet t-remove" data-action="themeRemove" data-id="${esc(th.id)}">${t("移除")}</button>
      </div>`}
    </div>`).join("");
  const n = Object.keys(S.themeOverrides || {}).length;
  return `<div class="page-head" data-key="h-themes"><h1>${t("主題")}<span class="sub">${t("所有組件預設的外觀")}</span></h1>
      <div class="head-tools">
        <button class="btn tool" data-action="themeImport" title="${esc(t("也可以把 .fwtheme 檔案拖到這個視窗"))}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14"/></svg><span>${t("安裝 .fwtheme 檔案…")}</span></button>
        <button class="btn tool" data-action="themeSaveAs"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>${t("另存成新主題…")}</span></button>
      </div></div>
    <div class="scroll stagger" data-key="themes-body">
      <div class="themes" style="--i:0">${cards}</div>
      <section class="panel" style="--i:1">
        <div class="panel-head"><div><h2>${t("全局微調")}</h2><p>${t("在「{name}」上調整，套用到所有組件；換主題時會清空。", { name: esc(themeName(S.themeId)) })}</p></div>
          <div class="panel-tools">${n ? `<button class="btn small" data-action="themeSaveAs">${t("存成新主題…")}</button><button class="btn small" data-action="resetTheme">${t("全部重設（{n}）", { n })}</button>` : ""}</div></div>
        <div class="form">${lookForm(S.globalLook, S.themeOverrides, "glook")}</div>
      </section>
    </div>`;
}

/** Saving the global theme, with the tweaks, as a new theme of the user's. */
function sheetThemeSaveAs() {
  const cur = S.themes.find((x) => x.id === S.themeId) || {};
  const base = cur.builtin ? cur.id : cur.base;
  const tweaks = Object.keys(S.themeOverrides || {}).length;
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("另存成新主題")}</h2>
      <div class="meta">${t("從「{name}」開始", { name: esc(cur.name || "") })}${tweaks ? t("，帶上 {n} 項全局微調", { n: tweaks }) : ""}</div></div></div>
    <div class="sheet-body">
      <label class="field-label" for="new-name">${t("名稱")}</label>
      <input class="field wide" id="new-name" maxlength="32" placeholder="${esc(t("例如：櫻花"))}" autocomplete="off" spellcheck="false" autofocus>
      ${base ? `<div class="choice" role="radiogroup">
        <label><input type="radio" name="inherit" value="1" checked><span><b>${t("在「{name}」的基礎上改", { name: esc(themeName(base)) })}</b><small>${t("組件為「{name}」做的專屬設計照樣有。", { name: esc(themeName(base)) })}</small></span></label>
        <label><input type="radio" name="inherit" value="0"><span><b>${t("做成獨立主題")}</b><small>${t("和內建主題完全分開，組件顯示基本的樣子，適合從頭做一套完全不一樣的。")}</small></span></label>
      </div>` : ""}
      <p class="fine">${t("存好後就用新主題。全局微調已經存進去，所以會清空；切走再切回來樣子不變。")}</p>
      <p class="sheet-error" id="new-error" hidden></p>
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetThemeSave">${t("另存")}</button></div>`;
}

/** A .fwtheme opened from a file: what it is, before it's installed. */
function sheetThemeInstall(d) {
  const up = d.update;
  const title = !up ? t("安裝主題「{name}」？", { name: esc(d.name) }) : up.kind === "newer" ? t("更新主題「{name}」？", { name: esc(d.name) })
    : up.kind === "same" ? t("重新安裝主題「{name}」？", { name: esc(d.name) }) : t("換回主題「{name}」的舊版本？", { name: esc(d.name) });
  const art = d.preview ? `<img class="sheet-pic" src="${esc(d.preview)}" alt="">` : themeArt({ look: d.look });
  return `<div class="sheet-head"><div style="min-width:0"><h2 id="sheet-title">${title}</h2>
      <div class="meta">${d.author ? `${esc(d.author)} · ` : ""}<span class="num">v${esc(d.version || "1.0.0")}</span>${up ? `<span class="was">　${t("目前是")} <span class="num">v${esc(up.from || "?")}</span></span>` : ""}</div></div></div>
    <div class="sheet-body">
      <div class="sheet-art">${art}</div>
      ${d.description ? `<p class="desc">${esc(d.description)}</p>` : ""}
      <p class="fine">${d.base ? t("基於「{name}」，組件為它做的專屬設計照樣有。", { name: esc(themeName(d.base)) }) : t("獨立主題：組件顯示基本的樣子。")}
        ${t("主題只改組件的外觀，不能連網，也讀不到你電腦上的資訊。")}${up ? t("現在的版本會移到資源回收筒。") : ""}</p>
    </div>
    <div class="sheet-foot"><span class="file num" title="${esc(d.file)}">${esc(d.file)}</span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetThemeInstall">${up ? (up.kind === "newer" ? t("更新") : up.kind === "same" ? t("重新安裝") : t("換成這個版本")) : t("安裝")}</button></div>`;
}

/** Settings → AI 工坊: the service, its key (kept encrypted, never shown again), the model. */
function aiRows() {
  const a = S.ai || { providers: [] };
  const p = a.providers.find((x) => x.id === a.provider);
  const name = (x) => x.id === "custom" ? t("其他（自己填地址）") : t(x.name); // the built-in names are written in Traditional Chinese
  let html = row("AI 服務", "API 模式用它：FullWidget 直接把你的需求和組件的檔案送過去，拿回改好的組件。用你自己的帳號和 key；不想填 key，工坊裏用免費模式就好。",
    `<select class="select wide" data-scope="ai" data-k="provider">${p ? "" : `<option value="null" selected>${esc(t("還沒選"))}</option>`}${a.providers.map((x) =>
      `<option value="${esc(JSON.stringify(x.id))}"${x.id === a.provider ? " selected" : ""}>${esc(name(x))}</option>`).join("")}</select>`, { key: "ai-provider" });
  if (!p) return html;
  if (p.id === "custom" || a.baseUrl)
    html += row("地址", "OpenAI 相容的接口地址，例如 https://api.example.com/v1。", `<input class="field wide" data-scope="ai" data-k="baseUrl" value="${esc(a.baseUrl || p.baseUrl || "")}" placeholder="https://…/v1" spellcheck="false">`, { key: "ai-url" });
  // the service's own list of its models (read with the key; OpenRouter's without): all of them to pick from
  const service = p.id === "custom" ? t("這個服務") : t(p.name);
  const hint = a.modelFound === false ? t("{service} 上沒有這個模型，點「選擇」從它的模型裏挑一個。", { service })
    : a.models?.length ? t("{service} 有 {n} 個模型，點「選擇」挑一個，也可以直接填名稱。", { service, n: a.models.length })
    : !a.hasKey && p.id !== "openrouter" ? t("存好 key 之後，這裏會列出 {service} 所有的模型。", { service }) + (p.models.length ? t("建議：{list}。", { list: p.models.join(t("、")) }) : "")
    : p.models.length ? t("建議：{list}。也可以填別的模型名稱。", { list: p.models.join(t("、")) }) : "";
  html += row("模型", hint, `<div class="model-field"><input class="field wide" data-scope="ai" data-k="model" value="${esc(a.model || p.model || "")}" spellcheck="false" autocomplete="off">${a.models?.length
      ? `<button class="btn small" data-action="aiModelPick" aria-haspopup="listbox">${t("選擇")}</button>` : ""}</div>`, { key: "ai-model", warn: a.modelFound === false });
  html += row("Key", a.hasKey ? "已經加密存在這台電腦上，只有 FullWidget 用它向這個服務發請求。不會出現在設定檔、備份和記錄裏。"
    : a.keyElsewhere ? t("地址換了：之前的 key 是給 {host} 填的，不會送到新的地址。要用的話在這裏重新填一次。", { host: a.keyElsewhere })
    : "key 會用 Windows 的加密存在這台電腦上，只有這個 Windows 帳號解得開。",
    a.hasKey ? `<span class="have-key">${t("已保存")} ••••••••</span><button class="btn small" data-action="aiKeyNew">${t("換一個")}</button><button class="btn small quiet danger" data-action="aiKeyDelete">${t("刪除")}</button>`
      : `<input class="field" type="password" id="ai-key" placeholder="${esc(t("貼上 key"))}" autocomplete="off" spellcheck="false"><button class="btn small primary" data-action="aiKeySave">${t("保存")}</button>${p.keyPage ? `<button class="link" data-action="aiKeyPage">${t("去哪裏拿？")}</button>` : ""}`, { key: "ai-key" });
  html += row("測試連線", aiTest ? aiTest : "問它一句話，看看地址、key 和模型都對。", `<button class="btn small" data-action="aiTest"${a.hasKey ? "" : " disabled"}>${t("測試")}</button>`, { key: "ai-test" });
  const sees = a.canSee ?? p.vision;
  html += row("指哪改哪附上截圖", sees ? "在工坊裏選了組件的一部分再問 AI 時，附上那一塊的截圖，AI 看得更準。"
    : a.models ? "這個模型看不了圖。要附截圖，換一個標著「看得了圖」的模型。" : "這個服務的模型看不了圖。",
    control({ key: "screenshots", type: "toggle", label: "指哪改哪附上截圖" }, a.screenshots && sees, "ai"), { key: "ai-shots", off: !sees });
  return html;
}
let aiTest = "";

/** The service's models to pick from: a drawn list under the model box, with a search line on top.
    It lives outside the page (morph leaves it alone) and follows the box when the page redraws. */
let modelPick = null; // { el, anchor, i } while open
const PICK_MAX = 200;

function openModelPick(btn) {
  closeModelPick();
  const el = document.createElement("div");
  el.className = "model-pick";
  el.innerHTML = `<input class="field" type="search" spellcheck="false" autocomplete="off" placeholder="${esc(t("搜尋模型"))}" aria-label="${esc(t("搜尋模型"))}">
    <div class="pick-list" role="listbox"></div><div class="pick-foot num"></div>`;
  document.body.append(el);
  modelPick = { el, anchor: btn.closest(".model-field"), i: -1 };
  const q = el.querySelector("input");
  q.addEventListener("input", () => { modelPick.i = -1; fillModelPick(); });
  q.addEventListener("keydown", pickKeys);
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-model]"); if (b) chooseModel(b.dataset.model); });
  // pressing a row keeps the typing in the search line (and the page doesn't redraw under the press)
  el.addEventListener("mousedown", (e) => { if (e.target.closest(".pick-row")) e.preventDefault(); });
  fillModelPick(true);
  placeModelPick();
  requestAnimationFrame(() => { el.classList.add("on"); q.focus(); });
}

function closeModelPick() {
  if (!modelPick) return;
  const { el } = modelPick;
  modelPick = null;
  el.classList.remove("on");
  setTimeout(() => el.remove(), 160);
}

function pickedNow() { const p = S.ai?.providers.find((x) => x.id === S.ai.provider); return S.ai?.model || p?.model || ""; }

function fillModelPick(first) {
  if (!modelPick) return;
  const { el } = modelPick;
  const words = el.querySelector("input").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cur = pickedNow();
  const hit = (S.ai?.models || []).filter((m) => words.every((w) => `${m.id} ${m.name || ""}`.toLowerCase().includes(w)));
  const shown = hit.slice(0, PICK_MAX);
  // drawn again only when something in it changed: a row replaced under a press loses the click
  const sig = JSON.stringify([shown, cur, modelPick.i, LANG]);
  if (sig === modelPick.sig) return;
  modelPick.sig = sig;
  modelPick.shown = shown.map((m) => m.id);
  el.querySelector(".pick-list").innerHTML = shown.length ? shown.map((m, i) => `<button class="pick-row${m.id === cur ? " cur" : ""}${i === modelPick.i ? " hi" : ""}" role="option" aria-selected="${m.id === cur}" data-model="${esc(m.id)}">
      <span class="pick-id">${esc(m.id)}</span>${m.name && m.name !== m.id ? `<span class="pick-name">${esc(m.name)}</span>` : ""}
      <span class="pick-tags">${m.vision ? `<span class="pick-tag">${t("看得了圖")}</span>` : ""}${m.free ? `<span class="pick-tag free">${t("免費")}</span>` : ""}</span></button>`).join("")
    : `<div class="pick-none">${t("沒有符合的模型")}</div>`;
  el.querySelector(".pick-foot").textContent = hit.length > PICK_MAX ? t("還有 {n} 個，多打幾個字", { n: hit.length - PICK_MAX }) : t("{n} 個模型", { n: hit.length });
  if (first) el.querySelector(".pick-row.cur")?.scrollIntoView({ block: "center" });
  else el.querySelector(".pick-row.hi")?.scrollIntoView({ block: "nearest" });
}

function placeModelPick() {
  if (!modelPick) return;
  const { el, anchor } = modelPick;
  const r = anchor.getBoundingClientRect();
  const below = innerHeight - r.bottom - 12, above = r.top - 12;
  const up = below < 260 && above > below;
  el.style.left = `${Math.max(8, r.left)}px`;
  el.style.width = `${Math.min(r.width, innerWidth - 16)}px`;
  el.style.maxHeight = `${Math.min(420, up ? above : below)}px`;
  el.style.top = up ? "" : `${r.bottom + 6}px`;
  el.style.bottom = up ? `${innerHeight - r.top + 6}px` : "";
  el.classList.toggle("up", up);
}

function pickKeys(e) {
  if (e.isComposing || !modelPick) return;
  const n = modelPick.shown?.length || 0;
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); const a = modelPick.anchor; closeModelPick(); a.querySelector("button")?.focus(); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!n) return;
    modelPick.i = e.key === "ArrowDown" ? (modelPick.i + 1) % n : (modelPick.i <= 0 ? n - 1 : modelPick.i - 1);
    fillModelPick();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const id = modelPick.shown?.[modelPick.i >= 0 ? modelPick.i : n === 1 ? 0 : -1];
    if (id) chooseModel(id);
  }
}

function chooseModel(id) {
  const a = modelPick?.anchor;
  closeModelPick();
  const box = a?.querySelector("input");
  if (box) box.value = id;
  aiTest = "";
  api("ai.set", { model: id }).then(() => toast(t("模型換成 {model}", { model: id })));
}

// the list closes on a press anywhere else, and follows the box when the page scrolls or the window resizes
document.addEventListener("pointerdown", (e) => {
  if (modelPick && !modelPick.el.contains(e.target) && !e.target.closest('[data-action="aiModelPick"]')) closeModelPick();
}, true);
document.addEventListener("scroll", () => placeModelPick(), true);
window.addEventListener("resize", () => placeModelPick());

function pageSettings() {
  const langs = [["auto", "跟隨系統"], ["zh-TW", "繁體中文"], ["zh-CN", "简体中文"], ["en", "English"]];
  const restart = S.lowResource !== S.lowResourceActive
    ? `<div class="notice"><span>${t("重新啟動後生效")}</span><button class="btn small" data-action="restart">${t("立即重新啟動")}</button></div>` : "";
  return `<div class="page-head" data-key="h-settings"><h1>${t("設定")}</h1></div>
    <div class="settings scroll stagger" data-key="settings-body">
      <section class="panel" style="--i:0"><div class="form">
        <div class="group-title">${t("一般")}</div>
        ${row("語言", "介面、組件裏的文字和日期格式。", control({ key: "language", type: "select", options: langs }, S.language, "app"), { key: "lang" })}
        ${S.autostartBlocked
          ? row("開機自動啟動", "已在 Windows 的「啟動」設定裏關掉，要到那裏打開。", `<button class="btn small" data-action="startupSettings">${t("打開設定")}</button>`, { key: "auto" })
          : row("開機自動啟動", "登入 Windows 後自動打開 FullWidget。", control({ key: "autostart", type: "toggle", label: "開機自動啟動" }, S.autostart, "app"), { key: "auto" })}
        ${S.store ? "" : row("雙擊 .fwz 安裝", "讓 Windows 用 FullWidget 打開下載的組件檔案。", control({ key: "fileAssociation", type: "toggle", label: "雙擊 .fwz 安裝" }, S.fileAssociation, "app"), { key: "assoc" })}
        <div class="group-title">${t("桌面")}</div>
        ${row("隱藏全部組件", "暫時收起所有組件；它們會停止更新，不佔用處理器。", control({ key: "hideAll", type: "toggle", label: "隱藏全部組件" }, S.hideAll, "app"), { key: "hide" })}
        ${row("鎖定位置", "一次鎖定或解鎖所有組件。", `<button class="btn" data-action="lockAll" data-on="true">${t("全部鎖定")}</button><button class="btn quiet" data-action="lockAll" data-on="false">${t("全部解鎖")}</button>`, { key: "lock" })}
        <div class="group-title">${t("快捷鍵")}</div>
        ${row("顯示／隱藏全部組件", "在任何地方按下都能切換。", hotkeyCtl("toggleAll"), { key: "hk-all", stack: true })}
        ${row("叫出便籤", "便籤會來到最前面，直接打字；再按一次或點別處就回去。桌面上沒有便籤時會新增一張。", hotkeyCtl("notes"), { key: "hk-notes", stack: true })}
        ${row("叫出待辦清單", "待辦清單會來到最前面，直接輸入新的一項；再按一次或點別處就回去。桌面上沒有待辦清單時會新增一個。", hotkeyCtl("todo"), { key: "hk-todo", stack: true })}
        ${(S.layouts || []).length ? row("切換到下一個佈局方案", "依次換到下一個方案。", hotkeyCtl("nextLayout"), { key: "hk-next", stack: true }) : ""}
        ${(S.layouts || []).map((l) => row(t("切換到「{name}」", { name: l.name }), "", hotkeyCtl("layout:" + l.id), { key: "hk-" + l.id, stack: true })).join("")}
        ${row("切換到下一個主題", "依次換到「主題」頁的下一個。", hotkeyCtl("nextTheme"), { key: "hk-nexttheme", stack: true })}
        ${S.themes.map((th) => row(t("換成主題「{name}」", { name: th.name }), "", hotkeyCtl("theme:" + th.id), { key: "hk-t-" + th.id, stack: true })).join("")}
        <div class="group-title">${t("備份與還原")}</div>
        ${row("備份", S.store
          ? "把設定、桌面上的組件和它們保存的內容（便籤、待辦……），連同你裝的組件和插件，存成一個檔案。Microsoft Store 版解除安裝時資料會一起刪掉，換電腦或重裝前先備份。"
          : "把設定、桌面上的組件和它們保存的內容（便籤、待辦……），連同你裝的組件和插件，存成一個檔案。換電腦或重裝時用它還原。",
          `<button class="btn small" data-action="backupCreate">${t("備份到檔案…")}</button>`, { key: "backup" })}
        ${row("還原", "用備份檔案換掉現在的設定和組件，FullWidget 會重新啟動。換掉之前，現在的樣子會先自動備份一份。",
          `<button class="btn small" data-action="backupRestore">${t("從檔案還原…")}</button><button class="btn small quiet" data-action="backupFolder">${t("自動備份")}</button>`, { key: "restore" })}
        <div class="group-title">${t("AI 工坊")}</div>
        ${aiRows()}
        <div class="group-title">${t("效能")}</div>
        ${row("全螢幕時暫停", "玩遊戲、看全螢幕影片或簡報時，那個螢幕上的組件會隱藏並停止更新。", control({ key: "pauseFullscreen", type: "toggle", label: "全螢幕時暫停" }, S.pauseFullscreen, "app"), { key: "pausefs" })}
        ${row("低資源模式", "關閉 GPU 加速並降低記憶體目標，約省 15 MB；複雜動畫會改由處理器繪製。", control({ key: "lowResource", type: "toggle", label: "低資源模式" }, S.lowResource, "app") , { key: "low" })}
        ${restart}
        <div class="group-title">${t("開發者")}</div>
        ${row("開發者模式", "存檔後組件自動重新載入；組件出錯時在卡片上顯示；按 F12 打開開發者工具。", control({ key: "developer", type: "toggle", label: "開發者模式" }, S.developer, "app"), { key: "dev" })}
        ${row("開發文檔", "怎樣寫組件，以及 widget.json 和 API 的完整說明。", `<button class="btn small" data-action="guide">${t("打開")}</button>`, { key: "guide" })}
        ${row("組件目錄", "放自己寫的或下載的組件。", `<span class="path" title="${esc(S.widgetsDir)}">${esc(S.widgetsDir)}</span><button class="btn small" data-action="openFolder" data-which="widgets">${t("打開")}</button>`, { key: "wdir" })}
        ${row("資料位置", S.portable ? "便攜模式：資料存在程式資料夾裏。" : "設定與組件保存的內容。", `<span class="path" title="${esc(S.dataDir)}">${esc(S.dataDir)}</span><button class="btn small" data-action="openFolder" data-which="data">${t("打開")}</button>`, { key: "ddir" })}
        <div class="group-title">${t("插件")}</div>
        ${pluginRows()}
        <div class="group-title">${t("關於")}</div>
        ${row("版本", updateNote(), updateCtl(), { key: "ver" })}
        ${S.store ? "" : row("自動檢查更新", "每天看一兩次有沒有新版本，有的話在托盤提示。只連 GitHub，不會自己安裝。", control({ key: "updateAuto", type: "toggle", label: "自動檢查更新" }, S.update?.auto === true, "app"), { key: "upd-auto" })}
        ${S.store || S.preview ? "" : row("收到預覽版", "檢查更新時也看 GitHub 上的預覽版。預覽版裝在另一個資料夾，設定也是另一份，不影響這份 FullWidget。", control({ key: "updatePreviews", type: "toggle", label: "收到預覽版" }, S.update?.previews === true, "app"), { key: "upd-pre" })}
        ${S.preview ? row("預覽版", S.preview.stable ? "這是預覽版，設定和組件與正式版分開放，互不影響。想用正式版的，可以複製一份過來。" : "這是預覽版，設定和組件與正式版分開放，互不影響。",
          S.preview.stable ? `<button class="btn small" data-action="copyStable">${t("從正式版複製…")}</button>` : "", { key: "preview" }) : ""}
        ${row("組件更新提醒", "每天看一兩次你裝的組件在市場上有沒有新版本，有的話在托盤提示。只連 FullWidget 市場，不會自己更新。", control({ key: "widgetUpdateAuto", type: "toggle", label: "組件更新提醒" }, S.widgetUpdateAuto === true, "app"), { key: "wupd-auto" })}
      </div></section>
    </div>`;
}

// ───────────────────────── plugins (Core/Plugins.cs) ─────────────────────────

const PLUGIN_STATUS = { running: "運行中", stopped: "沒在運行，組件用到時啟動", unapproved: "等你允許", broken: "一直停下來，已經停止", invalid: "plugin.json 有問題" };

function pluginRows() {
  const list = S.plugins || [];
  let html = row("自己寫插件", "你自己寫的小程式，讓你自己寫的組件做到 FullWidget 還做不到的事。組件用到時才啟動，不上市場。插件文檔可以整份交給 AI，讓它幫你寫。",
    `<button class="btn small" data-action="pluginNew">${t("新建插件")}</button><button class="btn small quiet" data-action="pluginGuide">${t("插件文檔")}</button><button class="btn small quiet" data-action="pluginFolder">${t("打開資料夾")}</button>`, { key: "plugins" });
  for (const p of list) {
    const status = p.status === "unapproved" && p.changed ? t("plugin.json 改過了，等你再允許") : t(PLUGIN_STATUS[p.status] || p.status);
    const users = p.users.length ? " · " + t("{names} 在用", { names: p.users.join("、") }) : "";
    const n = esc(p.name);
    const acts = p.status === "unapproved" ? `<button class="btn small primary" data-action="pluginAllow" data-name="${n}">${t("允許")}</button>`
      : p.status === "running" ? `<button class="btn small" data-action="pluginRestart" data-name="${n}">${t("重新啟動")}</button><button class="btn small quiet" data-action="pluginStop" data-name="${n}">${t("停止")}</button>`
      : p.status === "broken" ? `<button class="btn small" data-action="pluginRestart" data-name="${n}">${t("重新啟動")}</button>` : "";
    html += `<div class="row plugin" data-key="plugin-${n}">
      <div class="lab"><span class="pdot ${esc(p.status)}"></span>${esc(p.title)}${p.official ? `<span class="official">${t("官方")}</span>` : ""}${p.version ? `<span class="pname">v${esc(p.version)}</span>` : p.title.toLowerCase() !== p.name ? `<span class="pname">${n}</span>` : ""}
        <small>${esc(status + users)}${p.description ? `<br>${esc(p.description)}` : ""}</small>
        ${p.problem && p.status !== "running" ? `<small class="pproblem">${esc(p.problem)}</small>` : ""}</div>
      <div class="ctl"><span class="path" title="${esc(p.run)}">${esc(p.run)}</span>${acts}<button class="btn small quiet" data-action="pluginFolder" data-name="${n}">${t("資料夾")}</button></div>
    </div>`;
  }
  return html;
}

function sheetPluginNew() {
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("新建插件")}</h2></div></div>
    <div class="sheet-body">
      <label class="field-label" for="new-name">${t("名稱")}</label>
      <input class="field wide" id="new-name" maxlength="40" placeholder="${esc(t("例如：obs"))}" autocomplete="off" spellcheck="false" autofocus>
      <p class="fine">${t("會在插件資料夾建立一個能運行的 PowerShell 插件並打開資料夾。用英文名稱，組件裏就用這個名字找到它。")}</p>
      <p class="sheet-error" id="new-error" hidden></p>
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetPluginCreate">${t("建立")}</button></div>`;
}

function sheetPluginGet(p) {
  const update = p.installed && pluginState(p) === "update";
  return `<div class="sheet-head"><span class="tile big plug">${PLUG_ICON}</span><div style="min-width:0"><h2 id="sheet-title">${update ? t("更新官方插件「{name}」？", { name: esc(p.name) }) : t("安裝官方插件「{name}」？", { name: esc(p.name) })}</h2>
      <div class="meta"><span class="official">${t("官方")}</span> · <span class="num">v${esc(p.version)}${update ? ` ← v${esc(p.installed)}` : ""}</span></div></div></div>
    <div class="sheet-body">
      <p class="desc">${esc(p.description || "")}</p>
      <p class="desc">${t("插件會用你的身份在這台電腦上運行下面這個命令，組件用到它時才啟動。它是 FullWidget 官方做的，原始碼在 FullWidget 市場上公開。")}</p>
      <pre class="cmd">${esc(p.run)}</pre>
    </div>
    <div class="sheet-foot"><span class="file"><button class="link" data-action="mPage" data-url="${esc(p.page)}">${t("看原始碼")}</button></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetPluginGet">${update ? t("更新") : t("安裝")}</button></div>`;
}

function sheetPluginAllow(p) {
  return `<div class="sheet-head"><span class="tile big missing">!</span><div style="min-width:0"><h2 id="sheet-title">${t("允許插件「{name}」？", { name: esc(p.title) })}</h2>
      <div class="meta num">${esc(S.pluginsDir + "\\" + p.name)}</div></div></div>
    <div class="sheet-body">
      <p class="desc">${t("允許後，你的組件用到它時，FullWidget 會用你的身份運行下面這個命令。它能做你在這台電腦上能做的任何事，例如讀寫檔案、連網。")}</p>
      <pre class="cmd">${esc(p.run)}</pre>
      <p class="fine">${t("只允許你自己寫的、或你清楚它在做什麼的插件。plugin.json 改過之後要再允許一次。")}</p>
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetPluginAllow">${t("允許")}</button></div>`;
}

// ───────────────────────── updates ─────────────────────────

const UPDATE_ERRORS = {
  offline: "連不上 GitHub，稍後再試。",
  download: "下載中斷了，再試一次吧。",
  verify: "下載的檔案和發佈的不一致，沒有安裝。再試一次吧。",
  signature: "新版本的簽章不對，沒有安裝。",
  noAsset: "這個版本沒有適合這份 FullWidget 的檔案。",
  readonly: "FullWidget 所在的資料夾不能寫入，請到網站下載新版本。",
  dev: "開發用的副本不會自己更新。",
  failed: "沒有安裝成功，請到網站下載新版本。",
};

/** The line under "版本": where the update stands. */
function updateNote() {
  const u = S.update;
  if (S.store) return t("由 Microsoft Store 更新。");
  if (!u) return "";
  switch (u.status) {
    case "checking": return "正在檢查更新…";
    case "latest": return t("已是最新版本") + (u.checkedAt ? t("（{time}檢查）", { time: ago(u.checkedAt) }) : "");
    case "available":
      // a preview goes next to this copy; a stable version found by a preview is installed on its own
      if (u.cross === "preview") return t("預覽版 v{v} 可以安裝了，下載約 {size}。它裝在另一個資料夾、用另一份設定；裝好後打開預覽版，這份先關掉。", { v: u.latest, size: kb(u.size) });
      if (u.cross === "stable") return t("正式版 v{v} 發佈了。正式版要另外安裝，預覽版的設定留在這裏。", { v: u.latest });
      return t("v{v} 可以更新了。下載約 {size}，裝好後自動重新打開。", { v: u.latest, size: kb(u.size) });
    case "downloading": return t("正在下載 v{v}…", { v: u.latest });
    case "applying": return "正在安裝，FullWidget 會自動關閉再重新打開…";
    case "error": return UPDATE_ERRORS[u.error] || UPDATE_ERRORS.failed;
    default: return "";
  }
}

function updateCtl() {
  const u = S.update || { status: "idle", current: S.version };
  const ver = `<span class="num upd-ver">FullWidget ${esc(S.version)}</span>`;
  if (S.store) return ver;
  // a preview beside this copy needs the folder beside it, not this one: only a source build stops it
  const blocked = u.blocked && (u.status === "available" || u.blocked !== "dev") && (u.cross !== "preview" || u.blocked === "dev");
  switch (u.status) {
    case "checking":
      return `${ver}<button class="btn small" disabled>${t("檢查中…")}</button>`;
    case "available":
      if (u.cross === "stable") return `${ver}<button class="btn small primary" data-action="updatePage">${t("到網站下載")}</button>`;
      if (u.cross === "preview" && !blocked)
        return `${ver}<button class="link" data-action="updatePage">${t("預覽版說明")}</button><button class="btn small primary" data-action="updateInstall">${t("安裝預覽版 v{v}", { v: esc(u.latest) })}</button>`;
      return blocked
        ? `${ver}<button class="btn small primary" data-action="updatePage">${t("到網站下載")}</button>`
        : `${ver}<button class="link" data-action="updatePage">${t("新版本說明")}</button><button class="btn small primary" data-action="updateInstall">${t("更新到 v{v}", { v: esc(u.latest) })}</button>`;
    case "downloading": {
      const pct = Math.round((u.progress || 0) * 100);
      return `<div class="upd-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
        <span class="num upd-pct">${pct}%</span><button class="btn small quiet" data-action="updateCancel">${t("取消")}</button>`;
    }
    case "applying":
      return `${ver}<button class="btn small" disabled>${t("安裝中…")}</button>`;
    case "error":
      return u.error === "readonly" || u.error === "failed" || u.error === "noAsset" || u.error === "signature"
        ? `${ver}<button class="btn small" data-action="updatePage">${t("到網站下載")}</button>`
        : u.error === "dev" ? ver
        : `${ver}<button class="btn small" data-action="${u.latest && u.latest !== S.version && u.error !== "offline" ? "updateInstall" : "updateCheck"}">${t("再試一次")}</button>`;
    default:
      return `${ver}<button class="btn small" data-action="updateCheck">${t("檢查更新")}</button>`;
  }
}

/** "剛剛", "5 分鐘前", "3 小時前", or the date. */
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return t("剛剛");
  if (m < 60) return t("{n} 分鐘前", { n: m });
  if (m < 1440) return t("{n} 小時前", { n: Math.round(m / 60) });
  return new Date(ms).toLocaleDateString(LANG === "en" ? "en" : LANG === "zh-CN" ? "zh-CN" : "zh-TW");
}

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
  return t({ notes: "叫出便籤", todo: "叫出待辦清單", nextLayout: "切換到下一個佈局方案" }[action] || "顯示／隱藏全部組件");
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

// ───────────────────────── rendering ─────────────────────────

/** Static text in index.html: data-t holds the Traditional Chinese wording. */
function renderFrame() {
  document.documentElement.lang = LANG === "en" ? "en" : LANG === "zh-CN" ? "zh-Hans" : "zh-Hant";
  document.title = t("FullWidget 控制中心");
  document.querySelectorAll("[data-t]").forEach((el) => {
    el.innerHTML = t(el.dataset.t).split("\n").map(esc).join("<br>");
  });
  document.querySelectorAll("[data-t-label]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.tLabel)));
}

function render() {
  if (!S) return;
  renderFrame();
  $("version").textContent = `v${S.version}`;
  $("count-mine").textContent = S.instances.length;
  $("count-add").textContent = S.catalog.length;
  const ups = updatesCount();
  $("count-market").textContent = ups || "";
  $("count-market").className = ups ? "num badge" : "num";
  $("count-market").title = ups ? t("{n} 個可以更新", { n: ups }) : "";
  $("edit-switch").setAttribute("aria-checked", String(S.editMode));
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.page === ui.page));

  morph($("main"), `<div data-key="page-${ui.page}" style="display:contents">${PAGES[ui.page]()}</div>`);
  placeMarks();
  if (modelPick) {
    // the list follows the model box; it goes when the box does (another page, another service)
    const box = document.querySelector(".model-field");
    if (!box || !box.querySelector('[data-action="aiModelPick"]')) closeModelPick();
    else { modelPick.anchor = box; fillModelPick(); placeModelPick(); }
  }
  if (document.body.classList.contains("enter")) setTimeout(() => document.body.classList.remove("enter"), 900);
}

/** Sliding selection blocks: nav, widget list, tabs and segmented controls. */
function placeMarks() {
  const nav = document.querySelector(".nav button.on");
  if (nav) slide(document.querySelector(".nav-mark"), { y: nav.offsetTop, h: nav.offsetHeight });
  const item = document.querySelector(".item.on");
  if (item) slide(document.querySelector(".list-mark"), { y: item.offsetTop, h: item.offsetHeight });
  const tab = document.querySelector(".tabs button.on");
  if (tab) slide(document.querySelector(".tabs-mark"), { x: tab.offsetLeft, w: tab.offsetWidth });
  document.querySelectorAll(".seg").forEach((s) => {
    const on = s.querySelector("button.on");
    const mark = s.querySelector(".seg-mark");
    if (on) slide(mark, { x: on.offsetLeft, w: on.offsetWidth });
    if (mark) mark.style.opacity = on ? "1" : "0";
  });
  document.querySelectorAll('input[type="range"]').forEach(fillRange);
}

function slide(mark, { x = 0, y = 0, w, h }) {
  if (!mark) return;
  const first = !mark.dataset.placed;
  if (first) mark.style.transition = "none"; // new marks appear in place, they don't fly in
  mark.style.transform = `translate(${x}px, ${y}px)`;
  if (w != null) mark.style.width = `${w}px`;
  if (h != null) mark.style.height = `${h}px`;
  if (first) {
    mark.dataset.placed = "1";
    mark.getBoundingClientRect();
    requestAnimationFrame(() => (mark.style.transition = ""));
  }
}

function fillRange(r) {
  const p = ((r.value - r.min) / (r.max - r.min)) * 100;
  r.style.setProperty("--p", `${p}%`);
}

/** Updates `target` to match `html` in place, keeping focus, scroll, typing and animations. */
let dragging = null;
function morph(target, html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  morphChildren(target, tpl.content);
}

function morphChildren(a, b) {
  const ac = [...a.childNodes], bc = [...b.childNodes];
  for (let i = 0; i < bc.length; i++) {
    const x = ac[i], y = bc[i];
    if (!x) { a.appendChild(y); continue; }
    if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName || (x.nodeType === 1 && x.getAttribute("data-key") !== y.getAttribute("data-key"))) {
      a.replaceChild(y, x);
      continue;
    }
    if (x.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
    // a button waiting for its second click ("再按一次刪除") keeps its look until it's pressed or times out
    if (arm && arm.el === x) continue;
    syncAttrs(x, y);
    if (x.nodeName === "TEXTAREA") { syncValue(x, y.textContent); continue; }
    morphChildren(x, y);
    // a field with no value in the page (a key being pasted, a name being typed) is the user's: a
    // re-render (one comes when a field loses focus) must not empty it
    if (x.nodeName === "INPUT" && y.hasAttribute("value")) syncValue(x, y.getAttribute("value"));
    if (x.nodeName === "SELECT") {
      const sel = y.querySelector("option[selected]");
      if (sel) syncValue(x, sel.getAttribute("value"));
    }
  }
  for (let i = ac.length - 1; i >= bc.length; i--) a.removeChild(ac[i]);
}

function syncAttrs(x, y) {
  for (const { name } of [...x.attributes]) if (!y.hasAttribute(name) && name !== "style" && name !== "data-placed") x.removeAttribute(name);
  for (const { name, value } of [...y.attributes]) {
    if (name === "style" && /(nav|list|tabs|seg)-mark/.test(x.className)) continue; // positioned by slide()
    if (x.getAttribute(name) !== value) x.setAttribute(name, value);
  }
  if (!y.hasAttribute("style") && x.hasAttribute("style") && !/mark/.test(x.className)) x.removeAttribute("style");
}

function syncValue(el, value) {
  if (el === document.activeElement || el === dragging) return; // never fight the user
  if (el.value !== value) el.value = value;
}

// ───────────────────────── changes ─────────────────────────

/** Edits typed into a field are sent a moment later. Each one remembers the widget it was typed
 *  for, so switching to another widget before it is sent can't redirect it (and flushEdits sends
 *  it right away when the selection changes). */
const timers = new Map(); // field → { timer, run }
function later(el, ms, fn) {
  const id = ui.sel;
  const prev = timers.get(el);
  if (prev) clearTimeout(prev.timer);
  const run = () => { timers.delete(el); fn(id); };
  timers.set(el, { timer: setTimeout(run, ms), run });
}
/** A delayed commit with everything fixed now: the widget, the setting and the value typed. */
function laterCommit(el, ms, scope, key, value) {
  later(el, ms, (id) => commit(scope, key, value, id));
}
function flushEdits() {
  for (const { timer, run } of [...timers.values()]) { clearTimeout(timer); run(); }
}

/** Sends one value to wherever its scope says; id is the widget it belongs to. */
function commit(scope, key, value, id = ui.sel) {
  switch (scope) {
    case "setting": return api("instance.setting", { id, key, value });
    case "look": return api("instance.appearance", { id, key, value });
    case "glook": return api("theme.override", { key, value });
    case "tedit": return api("theme.edit", { id: ui.themeEdit, key, value });
    case "laytheme": return api("layout.theme", { id: key, theme: value || null });
    case "css": return api("instance.css", { id, css: value });
    case "size": {
      const inst = S.instances.find((i) => i.id === id);
      return api("instance.size", { id, width: key === "width" ? value : inst.width, height: key === "height" ? value : inst.height });
    }
    case "inst":
      if (key === "layer") return api("instance.layer", { id, layer: value });
      if (key === "locked") return api("instance.locked", { id, on: value });
      if (key === "clickThrough") return api("instance.clickThrough", { id, on: value });
      if (key === "theme") return api("instance.theme", { id, theme: value });
      return;
    case "ai": return api("ai.set", { [key]: value });
    case "app":
      if (key === "language") return api("app.language", { lang: value });
      return api(`app.${key}`, { on: value });
  }
}

function valueOf(el) {
  if (el.type === "range" || el.type === "number") return Number(el.value);
  if (el.tagName === "SELECT") return JSON.parse(el.value);
  return el.value;
}

document.addEventListener("click", (e) => {
  const act = e.target.closest("[data-act]");
  if (act) return onControl(act, e);
  const a = e.target.closest("[data-action]");
  if (a) onAction(a);
});

function onControl(el) {
  if (el.dataset.act === "toggle") {
    const on = el.getAttribute("aria-checked") !== "true";
    el.setAttribute("aria-checked", String(on)); // answer at once; the host's state confirms
    if (el.id === "edit-switch") return api("app.editMode", { on });
    commit(el.dataset.scope, el.dataset.k, on);
  } else if (el.dataset.act === "seg") {
    const segEl = el.closest(".seg");
    segEl.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === el));
    placeMarks();
    commit(segEl.dataset.scope, segEl.dataset.k, JSON.parse(el.dataset.v));
  } else if (el.dataset.act === "reset") {
    commit(el.dataset.scope, el.dataset.k, null);
  }
}

document.addEventListener("input", (e) => {
  const el = e.target;
  if (el.id === "add-search") { query = el.value; render(); return; }
  if (el.id === "market-search") { mquery = el.value; render(); return; }
  if (!el.dataset || !el.dataset.scope) return;
  if (el.type === "range") {
    fillRange(el);
    const f = { pct: el.dataset.fmt === "pct", unit: el.dataset.fmt === "pct" ? "" : el.dataset.fmt };
    el.nextElementSibling.textContent = fmtRange(Number(el.value), f);
    return laterCommit(el, 60, el.dataset.scope, el.dataset.k, Number(el.value));
  }
  if (el.dataset.act === "color") {
    const box = el.closest(".color");
    box.querySelector("i").style.background = el.value;
    box.querySelector(".field").value = el.value;
    return laterCommit(el, 80, el.dataset.scope, el.dataset.k, el.value);
  }
  if (el.dataset.act === "hex") {
    const v = el.value.startsWith("#") ? el.value : "#" + el.value;
    if (/^#[0-9a-f]{6}$/i.test(v)) {
      el.closest(".color").querySelector("i").style.background = v;
      laterCommit(el, 300, el.dataset.scope, el.dataset.k, v.toLowerCase());
    }
    return;
  }
  if (el.dataset.act === "font") {
    if (!el.value) return laterCommit(el, 300, el.dataset.scope, el.dataset.k, null);
    return laterCommit(el, 500, el.dataset.scope, el.dataset.k, el.value);
  }
  if (el.dataset.scope === "css") return; // applied on blur
  if (el.tagName === "INPUT" && el.type !== "number" && el.type !== "date") return laterCommit(el, 400, el.dataset.scope, el.dataset.k, el.value);
  if (el.tagName === "TEXTAREA") return laterCommit(el, 600, el.dataset.scope, el.dataset.k, el.value);
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (!el.dataset || !el.dataset.scope) return;
  if (el.tagName === "SELECT" || el.type === "number" || el.type === "date") {
    if (el.type === "number" && el.value === "") return;
    commit(el.dataset.scope, el.dataset.k, valueOf(el));
  }
});

document.addEventListener("focusout", (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.scope === "css") commit("css", "css", el.value);
  setTimeout(render, 0); // catch up on anything that arrived while this field was busy
});

// Enter in the key field saves it, like the button
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "ai-key" && !e.isComposing) { e.preventDefault(); document.querySelector('[data-action="aiKeySave"]')?.click(); }
});

document.addEventListener("focusin", (e) => {
  if (e.target.dataset && e.target.dataset.act === "font" && !fontsLoaded) {
    fontsLoaded = true;
    api("fonts.list").then((list) => { $("fonts").innerHTML = list.map((f) => `<option value="${esc(f)}">`).join(""); });
  }
});

document.addEventListener("pointerdown", (e) => { if (e.target.type === "range") dragging = e.target; });
document.addEventListener("pointerup", () => { if (dragging) { dragging = null; setTimeout(render, 0); } });

/** Two clicks for anything that can't be undone here: the first one asks. The question belongs to
 *  one thing (key, e.g. "remove:<instance id>"): a click meant for anything else asks again. */
let arm = null; // { key, el, label, timer }
function disarm() {
  if (!arm) return;
  clearTimeout(arm.timer);
  if (arm.el.isConnected) { arm.el.classList.remove("confirm"); arm.el.textContent = arm.label; }
  arm = null;
}
function armed(a, confirmLabel, key) {
  if (arm && arm.key === key && arm.el === a && a.classList.contains("confirm")) {
    clearTimeout(arm.timer);
    arm = null;
    return true;
  }
  disarm();
  arm = { key, el: a, label: a.textContent, timer: setTimeout(disarm, 3000) };
  a.classList.add("confirm");
  a.textContent = confirmLabel;
  return false;
}

const widgetOf = (id) => S.catalog.find((m) => m.id === id);

function addWidget(widgetId, grant) {
  const m = widgetOf(widgetId);
  const card = document.querySelector(`[data-key="c-${CSS.escape(widgetId)}"]`);
  return api("widget.add", { widget: widgetId, grant: !!grant }).then((r) => {
    // Web Animations, so the next redraw can't cut it short
    const pop = card && card.querySelector(".thumb img, .tile");
    if (pop) pop.animate(
      [{ transform: "scale(1)" }, { transform: `scale(${pop.tagName === "IMG" ? 1.06 : 1.18})` }, { transform: "scale(1)" }],
      { duration: 450, easing: "cubic-bezier(0.3, 1.45, 0.5, 1)" });
    toast(t("已把「{name}」放到桌面", { name: m.name }), t("設定它"), () => { ui.sel = r.id; ui.tab = "content"; go("mine"); });
  });
}

function onAction(a) {
  flushEdits();
  // a click on anything else calls off a button waiting for its second click (armed); the second click itself goes through
  if (!arm || arm.el !== a) disarm();
  const id = ui.sel;
  const inst = S && S.instances.find((i) => i.id === id);
  if (a.dataset.action.startsWith("sheet")) return onSheetAction(a);
  if (deskAiAction(a.dataset.action, a)) return;
  switch (a.dataset.action) {
    case "goto": go(a.dataset.page); break;
    case "cat":
      ui.cat = a.dataset.cat || null;
      query = "";
      remember();
      render();
      $("main").querySelector(".gallery").scrollTop = 0;
      break;
    case "select": ui.sel = a.dataset.id; remember(); render(); break;
    case "power": {
      const it = S.instances.find((x) => x.id === a.dataset.id);
      if (!it) break;
      api("instance.off", { id: it.id, on: !it.off }).then(() => toast(t(it.off ? "已開啟「{name}」" : "已關閉「{name}」，設定都保留", { name: it.name })));
      break;
    }
    case "tab": ui.tab = a.dataset.tab; remember(); render(); break;
    case "identify": api("instance.identify", { id }); break;
    case "backdrop": api("instance.backdrop", { id }); break;
    case "backdropAll": api("theme.backdrops"); break;
    case "reload": api("instance.reload", { id }).then(() => toast(t("已重新載入"))); break;
    case "duplicate":
      api("instance.duplicate", { id }).then((r) => { ui.sel = r.id; remember(); toast(t("已複製一份，放在桌面的空位")); });
      break;
    case "remove":
      if (armed(a, t("再按一次移除"), "remove:" + id)) {
        const name = inst ? inst.name : "";
        api("instance.remove", { id }).then(() => toast(t("已移除「{name}」，它保存的內容也已刪除", { name })));
      }
      break;
    case "add": {
      const m = widgetOf(a.dataset.widget);
      if (m.pending.length) openSheet("allow", { widget: m.id, then: "add" });
      else addWidget(m.id);
      break;
    }
    case "grant": openSheet("allow", { widget: a.dataset.widget, then: "grant" }); break;
    case "devtools": api("instance.devtools", { id }); break;
    case "mtab":
      ui.mtab = a.dataset.tab;
      mquery = "";
      remember();
      render();
      document.querySelector(".main .gallery")?.scrollTo(0, 0);
      break;
    case "mcat":
      ui.mcat = a.dataset.cat || null;
      remember();
      render();
      document.querySelector(".main .gallery")?.scrollTo(0, 0);
      break;
    case "mRefresh": loadMarket(true); break;
    case "mSite": api("market.open"); break;
    case "mPage": api("market.open", { url: a.dataset.url }); break;
    case "mPlugin": { const p = marketPlugins().find((x) => x.id === a.dataset.id); if (p) openSheet("pluginGet", p); break; }
    case "mInstall":
      if (installing) break;
      installing = a.dataset.widget;
      render();
      // the host downloads and checks it, then shows the usual install sheet with its permissions
      api("market.install", { id: installing }).catch(() => {}).finally(() => { installing = null; render(); });
      break;
    case "pickFolder":
      api("instance.pickFolder", { id, key: a.dataset.k }).then((r) => {
        if (r) toast(t("已選擇「{name}」", { name: r.split("\\").filter(Boolean).pop() }));
      });
      break;
    case "import": api("package.import"); break;
    case "create": openSheet("create", {}); break;
    case "guide": api("app.guide"); break;
    case "startupSettings": api("app.startupSettings"); break;
    case "pluginGuide": api("app.guide", { doc: "plugin" }); break;
    case "widgetFolder": api("widget.openFolder", { widget: a.dataset.widget }); break;
    case "export": {
      const m = widgetOf(a.dataset.widget);
      api("widget.export", { widget: m.id }).then((r) => {
        if (r) toast(t("已匯出「{name}」", { name: r.name }), t("打開位置"), () => api("app.reveal", { path: r.path }));
      });
      break;
    }
    case "uninstall": {
      const m = widgetOf(a.dataset.widget);
      if (armed(a, t("再按一次解除安裝"), "uninstall:" + m.id)) {
        api("widget.uninstall", { widget: m.id }).then(() => toast(t("已解除安裝「{name}」，資料夾已移到資源回收筒", { name: m.name })));
      }
      break;
    }
    case "theme": api("theme.global", { id: a.dataset.id }); break;
    case "themeEdit": ui.themeEdit = a.dataset.id; render(); document.querySelector(".main .scroll")?.scrollTo(0, 0); break;
    case "teDone": ui.themeEdit = null; render(); break;
    case "themeCopy":
      api("theme.copy", { id: a.dataset.id }).then((r) => { ui.themeEdit = r.id; render(); toast(t("已複製一份，現在編輯的是副本")); });
      break;
    case "themeExport":
      api("theme.export", { id: a.dataset.id }).then((r) => { if (r) toast(t("已匯出到「{name}」", { name: r.name }), t("打開資料夾"), () => api("app.reveal", { path: r.path })); });
      break;
    case "themeFolder": api("theme.open", { id: a.dataset.id }); break;
    case "themeImport": api("theme.import"); break;
    case "themeSaveAs": openSheet("themeSaveAs", {}); break;
    case "teSystemAccent": api("theme.edit", { id: ui.themeEdit, key: "accentColor", value: "system" }); break;
    case "teNoBorder": api("theme.edit", { id: ui.themeEdit, key: "border", value: "none" }); break;
    case "teTexture": api("theme.texture", { id: ui.themeEdit }); break;
    case "teCss": api("theme.open", { id: ui.themeEdit, what: "css" }); break;
    case "teFolder": api("theme.open", { id: ui.themeEdit }); break;
    case "teCopyCode":
      navigator.clipboard.writeText(':root[data-widget="fullwidget.clock"] .time { }').then(() => toast(t("已複製")), () => {});
      break;
    case "themeRemove": {
      const name = themeName(a.dataset.id);
      if (armed(a, t("再按一次移除"), "theme:" + a.dataset.id))
        api("theme.remove", { id: a.dataset.id }).then(() => toast(t("已移除主題「{name}」，資料夾已移到資源回收筒", { name })));
      break;
    }
    case "mTheme": {
      if (installing) break;
      const th = marketThemes().find((x) => x.id === a.dataset.id);
      installing = "theme:" + a.dataset.id;
      render();
      call("market.installTheme", { id: a.dataset.id })
        .then((r) => toast(th && th.installed ? t("「{name}」現在是 v{v}", { name: r.name, v: r.version }) : t("已安裝主題「{name}」", { name: r.name }),
          th && th.installed ? "" : t("使用"), th && th.installed ? null : () => api("theme.global", { id: r.id })))
        .catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })))
        .finally(() => { installing = null; loadMarket(false); });
      break;
    }
    case "mThemeUse": api("theme.global", { id: a.dataset.id }); break;
    case "resetTheme": api("theme.reset"); break;
    case "hotkeyRecord": recording === a.dataset.hk ? stopRecording() : startRecording(a.dataset.hk); break;
    case "hotkeyClear": saveHotkey(a.dataset.hk, ""); break;
    case "lockAll": api("app.lockAll", { on: a.dataset.on === "true" }).then(() => toast(a.dataset.on === "true" ? t("已鎖定全部組件") : t("已解鎖全部組件"))); break;
    case "openFolder": api("app.openFolder", { which: a.dataset.which }); break;
    case "pluginNew": openSheet("pluginNew", {}); break;
    case "pluginFolder": api("plugin.folder", { name: a.dataset.name || null }); break;
    case "pluginAllow": { const p = (S.plugins || []).find((x) => x.name === a.dataset.name); if (p) openSheet("pluginAllow", p); break; }
    case "pluginRestart": api("plugin.restart", { name: a.dataset.name }).then(() => toast(t("已重新啟動「{name}」", { name: a.dataset.name }))); break;
    case "pluginStop": api("plugin.stop", { name: a.dataset.name }); break;
    case "rescan": api("app.rescan").then(() => toast(t("已重新掃描組件目錄"))); break;
    case "restart": api("app.restart"); break;
    case "layoutNew": openSheet("layoutNew", {}); break;
    case "workshop": api("workshop.open"); break;
    case "aiEdit": { const it = S.instances.find((x) => x.id === ui.sel); if (it) api("workshop.edit", { widget: it.widget }); break; }
    case "aiKeySave": {
      const key = $("ai-key").value.trim();
      if (!key) { $("ai-key").focus(); break; }
      api("ai.key", { key }).then(() => { aiTest = ""; toast(t("key 已加密保存")); });
      break;
    }
    case "aiKeyNew": api("ai.key", { key: "" }).then(() => setTimeout(() => $("ai-key")?.focus(), 200)); break;
    case "aiKeyDelete": if (armed(a, t("再按一次刪除"), "aikey")) api("ai.key", { key: "" }).then(() => toast(t("key 已刪除"))); break;
    case "aiKeyPage": api("ai.keyPage"); break;
    case "aiModelPick": if (modelPick) closeModelPick(); else openModelPick(a); break;
    case "aiTest":
      a.disabled = true;
      aiTest = t("正在問…");
      render();
      call("ai.test").then((r) => { aiTest = r.seconds < 1 ? t("可以用：{model} 不到 1 秒就回覆了。", { model: r.model }) : t("可以用：{model} 在 {s} 秒內回覆了。", { model: r.model, s: r.seconds }); })
        .catch((e) => { aiTest = t("沒有成功：{msg}", { msg: e.message }); })
        .finally(() => render());
      break;
    case "deskStart": openSheet("deskStart", {}); break;
    case "mDesk": {
      if (installing) break;
      installing = "desk:" + a.dataset.id;
      render();
      // the host downloads and checks it, then shows it like a .fwdesk opened from a file
      call("market.installDesk", { id: a.dataset.id })
        .catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })))
        .finally(() => { installing = null; render(); });
      break;
    }
    case "layoutManage": openSheet("layoutManage", {}); break;
    case "layoutSwitch": {
      const l = (S.layouts || []).find((x) => x.id === a.dataset.id);
      if (l && l.id !== S.activeLayout) api("layout.switch", { id: l.id }).then(() => toast(t("換成「{name}」了", { name: l.name })));
      break;
    }
    case "backupCreate":
      api("backup.create").then((r) => {
        if (r) toast(t("已備份到「{name}」", { name: r.name }), t("打開位置"), () => api("app.reveal", { path: r.path }));
      }).catch(() => {});
      break;
    case "backupRestore": api("backup.pick").then((r) => { if (r) openSheet("restore", r); }).catch(() => {}); break;
    case "copyStable": api("preview.inspectStable").then((r) => { if (r) openSheet("restore", r); }).catch(() => {}); break;
    case "backupFolder": api("backup.folder"); break;
    case "updateCheck": api("app.updateCheck").catch(() => {}); break;
    case "updateInstall": api("app.updateInstall").catch(() => {}); break;
    case "updateCancel": api("app.updateCancel").catch(() => {}); break;
    case "updatePage": api("app.updatePage").catch(() => {}); break;
  }
}

// ───────────────────────── dialogs, drawn in the page ─────────────────────────

let sheet = null; // { kind, data }

/** A preview's first start next to a stable FullWidget: ask once whether to copy its data. */
let stableOffered = false;
function offerStable() {
  if (stableOffered || sheet || !S.preview || !S.preview.offer) return;
  stableOffered = true;
  call("preview.inspectStable").then((r) => { if (r && !sheet) openSheet("restore", r); }).catch(() => {});
}

function openSheet(kind, data) {
  sheet = { kind, data };
  renderSheet();
}

/** Closing an install without saying yes cancels it, so its unpacked files are removed. */
function closeSheet() {
  if (sheet && sheet.kind === "install") api("package.cancel", { token: sheet.data.token }).catch(() => {});
  if (sheet && sheet.kind === "themeInstall") call("theme.cancelPending", { token: sheet.data.token }).catch(() => {});
  if (sheet && sheet.kind === "deskImport") call("desk.cancel", { token: sheet.data.token }).catch(() => {});
  if (sheet && sheet.kind === "deskAi" && sheet.data.token) call("desk.cancel", { token: sheet.data.token }).catch(() => {});
  // a preview starting empty: asked once, the button in Settings stays
  if (sheet && sheet.kind === "restore" && sheet.data.fromStable) call("preview.answered").catch(() => {});
  sheet = null;
  renderSheet();
}

const SHEETS = { install: sheetInstall, allow: sheetAllow, create: sheetCreate, error: sheetError, pluginNew: sheetPluginNew, pluginAllow: sheetPluginAllow, pluginGet: sheetPluginGet,
  layoutNew: sheetLayoutNew, layoutManage: sheetLayoutManage, restore: sheetRestore, themeSaveAs: sheetThemeSaveAs, themeInstall: sheetThemeInstall,
  deskStart: sheetDeskStart, deskExport: sheetDeskExport, deskImport: sheetDeskImport, deskAi: sheetDeskAi };

/** Restoring a backup: what it holds, and that it replaces what's here. A preview copying the
    stable FullWidget's data (fromStable) gets the same facts with its own words. */
function sheetRestore(d) {
  const when = new Intl.DateTimeFormat(LANG === "en" ? "en" : LANG, { dateStyle: "medium", timeStyle: "short" }).format(d.created);
  const facts = [
    t("{n} 個組件", { n: d.widgets }) + (d.off ? t("（{m} 個已關閉）", { m: d.off }) : ""),
    d.saved ? t("{n} 個組件保存的內容", { n: d.saved }) : "",
    d.ownWidgets ? t("{n} 個自己裝的組件", { n: d.ownWidgets }) : "",
    d.plugins ? t("{n} 個插件", { n: d.plugins }) : "",
  ].filter(Boolean);
  const stable = !!d.fromStable;
  return `<div class="sheet-head"><div style="min-width:0"><h2 id="sheet-title">${t(stable ? "從正式版複製設定和組件？" : "從這個備份還原？")}</h2>
      <div class="meta">${stable ? `${t("正式版的設定")} · ` : ""}<span class="num">${esc(when)}</span>${d.version ? ` · FullWidget <span class="num">${esc(d.version)}</span>` : ""}</div></div></div>
    <div class="sheet-body">
      <ul class="facts">${facts.map((f) => `<li>${esc(f)}</li>`).join("")}</ul>
      ${d.names.length ? `<p class="desc">${esc(list(d.names))}${d.widgets - d.off > d.names.length ? "…" : ""}</p>` : ""}
      <p class="fine">${t(stable
        ? "這些會複製到預覽版，換掉預覽版現在的設定和組件，FullWidget 會重新啟動。正式版那邊不會改變。"
        : "現在的設定、組件和它們保存的內容都會被換掉，FullWidget 會重新啟動。換掉之前會先自動備份一份；想回到現在的樣子，可以再從那份還原。")}</p>
    </div>
    <div class="sheet-foot"><span class="file num" title="${esc(d.file)}">${esc(d.name)}</span>
      <button class="btn quiet" data-action="sheetCancel">${t(stable ? "從空白開始" : "取消")}</button>
      <button class="btn primary" data-action="${stable ? "sheetCopyStable" : "sheetRestore"}">${t(stable ? "複製並重新啟動" : "還原並重新啟動")}</button></div>`;
}

function renderSheet() {
  const box = $("sheet");
  if (!sheet) {
    box.classList.remove("show");
    box.setAttribute("aria-hidden", "true");
    return;
  }
  const html = SHEETS[sheet.kind](sheet.data);
  if (!html) { sheet = null; return renderSheet(); }
  // drawn again (a choice in it changed): it stays scrolled where it was, and focus stays put
  const again = box.classList.contains("show") && box.dataset.kind === sheet.kind;
  const top = again ? box.querySelector(".sheet-body")?.scrollTop || 0 : 0;
  box.innerHTML = `<div class="sheet sheet-${sheet.kind}" role="dialog" aria-modal="true" aria-labelledby="sheet-title">${html}</div>`;
  box.dataset.kind = sheet.kind;
  box.classList.add("show");
  box.removeAttribute("aria-hidden");
  if (top) box.querySelector(".sheet-body").scrollTop = top;
  placeMarks();
  if (again) return;
  const focus = box.querySelector("[autofocus]") || box.querySelector(".sheet-foot .btn.primary");
  if (focus) focus.focus();
}

function sheetHead(w, title, meta) {
  return `<div class="sheet-head">${tile(w, true)}
    <div style="min-width:0"><h2 id="sheet-title">${title}</h2>${meta ? `<div class="meta">${meta}</div>` : ""}</div></div>`;
}

const INSTALL_WORDS = {
  new: { title: "安裝「{name}」", button: "安裝並放到桌面" },
  newer: { title: "更新「{name}」", button: "更新", note: "桌面上的 {n} 個會一起更新，設定和保存的內容不變；現在的版本會移到資源回收筒。" },
  same: { title: "重新安裝「{name}」", button: "重新安裝", note: "桌面上的 {n} 個會一起重新安裝，設定和保存的內容不變；現在的版本會移到資源回收筒。" },
  older: { title: "換回「{name}」的舊版本", button: "換成這個版本", note: "這個檔案比已安裝的版本舊。桌面上的 {n} 個會換成這個版本，設定和保存的內容不變；現在的版本會移到資源回收筒。" },
};

function sheetInstall(d) {
  const up = d.update;
  const words = INSTALL_WORDS[up ? up.kind : "new"];
  const meta = `${d.author ? `${esc(d.author)} · ` : ""}<span class="num">v${esc(d.version)}</span>${up ? `<span class="was">　${t("目前是")} <span class="num">v${esc(up.from)}</span></span>` : ""}`;
  const note = up ? t(words.note, { n: up.count }) : "";
  return `${sheetHead(d, t(words.title, { name: esc(d.name) }), meta)}
    <div class="sheet-body">
      ${d.description ? `<p class="desc">${esc(d.description)}</p>` : ""}
      ${permList(d.permissions, up ? d.newPermissions : [], d.unknown)}
      ${note ? `<p class="fine">${note}</p>` : ""}
    </div>
    <div class="sheet-foot"><span class="file num" title="${esc(d.file)}">${esc(d.file)}</span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetInstall">${t(words.button)}</button></div>`;
}

function sheetAllow(d) {
  const m = S && widgetOf(d.widget);
  if (!m) return "";
  const meta = `${author(m)} · <span class="num">v${esc(m.version)}</span>`;
  const others = m.permissions.filter((p) => !m.pending.includes(p));
  return `${sheetHead(m, t("允許「{name}」使用這些權限？", { name: esc(m.name) }), meta)}
    <div class="sheet-body">
      ${permList(m.pending)}
      ${others.length ? `<p class="fine">${t("之前已允許：{list}", { list: list(others.map(permName).map(esc)) })}</p>` : ""}
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetAllow">${d.then === "add" ? t("允許並放到桌面") : t("允許")}</button></div>`;
}

function sheetCreate() {
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("新建組件")}</h2></div></div>
    <div class="sheet-body">
      <label class="field-label" for="new-name">${t("名稱")}</label>
      <input class="field wide" id="new-name" maxlength="40" placeholder="${esc(t("例如：每日一句"))}" autocomplete="off" spellcheck="false" autofocus>
      <p class="fine">${t("會在組件目錄建立一個資料夾，放一個到桌面，並打開開發者模式：改了檔案存檔，組件就會重新載入。")}</p>
      <p class="sheet-error" id="new-error" hidden></p>
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetCreate">${t("建立")}</button></div>`;
}

function sheetError(d) {
  return `<div class="sheet-head"><span class="tile big missing">!</span><div style="min-width:0"><h2 id="sheet-title">${t("沒辦法安裝這個檔案")}</h2>
      <div class="meta num">${esc(d.file)}</div></div></div>
    <div class="sheet-body"><p class="desc">${esc(d.message)}</p></div>
    <div class="sheet-foot"><span class="file"></span><button class="btn primary" data-action="sheetCancel">${t("好")}</button></div>`;
}

function onSheetAction(a) {
  if (!sheet) return;
  const d = sheet.data;
  switch (a.dataset.action) {
    case "sheetCancel": closeSheet(); break;
    case "sheetThemeSave": {
      const input = $("new-name");
      const name = input.value.trim();
      const err = $("new-error");
      if (!name) { input.focus(); return; }
      const inherit = !document.querySelector('input[name="inherit"][value="0"]:checked');
      a.disabled = true;
      call("theme.saveAs", { name, inherit })
        .then((r) => { sheet = null; renderSheet(); toast(t("已存成「{name}」，現在用的就是它", { name }), t("編輯"), () => { ui.themeEdit = r.id; go("themes"); }); })
        .catch((e) => { a.disabled = false; err.textContent = e.message; err.hidden = false; input.focus(); });
      break;
    }
    case "sheetThemeInstall":
      a.disabled = true;
      sheet = null; // answered: closing must not cancel it
      renderSheet();
      api("theme.installPending", { token: d.token })
        .then((r) => toast(t("已安裝主題「{name}」", { name: r.name }), r.id === S.themeId ? "" : t("使用"), r.id === S.themeId ? null : () => api("theme.global", { id: r.id })))
        .catch(() => {});
      break;
    case "sheetInstall": {
      a.disabled = true;
      sheet = null; // answered: closing must not cancel it
      renderSheet();
      api("package.install", { token: d.token }).then((r) => {
        const need = (d.permissions || []).filter((p) => p.startsWith("plugin:fullwidget.")).map((p) => p.slice(7))
          .filter((id) => !(S.plugins || []).some((x) => x.name === id));
        const get = need.length && marketPlugins().find((x) => x.id === need[0]);
        if (get) toast(t("「{name}」要用官方插件「{plugin}」", { name: r.name, plugin: get.name }), t("安裝插件"), () => openSheet("pluginGet", get));
        else if (r.update) toast(t("「{name}」現在是 v{v}", { name: r.name, v: r.version }));
        else toast(t("已安裝「{name}」，放到桌面了", { name: r.name }), t("設定它"), () => { ui.sel = r.instanceId; ui.tab = "content"; go("mine"); });
      });
      break;
    }
    case "sheetAllow": {
      sheet = null;
      renderSheet();
      if (d.then === "add") addWidget(d.widget, true);
      else api("widget.grant", { widget: d.widget }).then(() => toast(t("已允許，組件已重新載入")));
      break;
    }
    case "sheetPluginGet": {
      sheet = null;
      renderSheet();
      installing = "plugin:" + d.id;
      render();
      call("market.installPlugin", { id: d.id })
        .then(() => { toast(t("已安裝官方插件「{name}」", { name: d.name })); loadMarket(false); })
        .catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })))
        .finally(() => { installing = null; render(); });
      break;
    }
    case "sheetPluginAllow":
      sheet = null;
      renderSheet();
      api("plugin.allow", { name: d.name }).then(() => toast(t("已允許「{name}」", { name: d.title })));
      break;
    case "sheetLayoutCreate": {
      const input = $("new-name");
      const name = input.value.trim();
      const err = $("new-error");
      if (!name) { input.focus(); return; }
      a.disabled = true;
      call("layout.create", { name })
        .then(() => { sheet = null; renderSheet(); toast(t("已建立「{name}」，現在用的就是它", { name })); })
        .catch((e) => { a.disabled = false; err.textContent = e.message; err.hidden = false; input.focus(); });
      break;
    }
    case "sheetLayoutDelete": {
      if (!a.classList.contains("confirm")) {
        a.classList.add("confirm");
        a.textContent = t("再按一次刪除");
        setTimeout(() => { if (a.isConnected) { a.classList.remove("confirm"); a.textContent = t("刪除"); } }, 3000);
        return;
      }
      const l = (S.layouts || []).find((x) => x.id === a.dataset.id);
      api("layout.delete", { id: a.dataset.id }).then(() => {
        if (l) toast(t("已刪除「{name}」", { name: l.name }));
        if (!(S.layouts || []).some((x) => x.id !== a.dataset.id)) closeSheet();
      });
      break;
    }
    case "sheetShortcuts": closeSheet(); go("settings"); break;
    case "sheetDeskExportOpen": openDeskExport(a.dataset.id || "", null); break;
    case "sheetDeskImportPick": sheet = null; renderSheet(); api("desk.import"); break;
    case "sheetDeskFrom": d.choice.from[a.dataset.widget] = a.dataset.v; renderSheet(); break;
    case "sheetDeskWall": d.choice.wallpaper = a.dataset.v; renderSheet(); break;
    case "sheetDeskExport": {
      const c = d.choice;
      const err = $("desk-error");
      const say = (m) => { err.textContent = m; err.hidden = false; };
      if (!c.name.trim()) { $("dx-name").focus(); return; }
      if (c.wallpaper === "file" && !d.info.wallpaper) return say(t("讀不到這個螢幕的桌布，可以改成只附來源連結。"));
      if (c.wallpaper === "file" && !c.shared) return say(t("附上桌布前，請先勾選你有權分享這張圖。"));
      if (c.wallpaper === "link" && !/^https?:\/\/\S+$/i.test(c.wallSource.trim())) return say(t("請填圖片的網頁，http 或 https 開頭。"));
      a.disabled = true;
      a.textContent = t("匯出中…");
      call("desk.export", c)
        .then((r) => {
          if (!r) { a.disabled = false; a.textContent = t("匯出…"); return; }
          sheet = null; renderSheet();
          toast(t("已匯出到「{name}」", { name: r.name }), t("打開位置"), () => api("app.reveal", { path: r.path }));
        })
        .catch((e) => { a.disabled = false; a.textContent = t("匯出…"); say(e.message); });
      break;
    }
    case "sheetDeskInstall":
      d.busy = true;
      renderSheet();
      call("desk.installWidgets", { token: d.token, screen: d.screen })
        .then((r) => {
          if (r.failed.length) toast(t("沒裝上：{list}", { list: list(r.failed) }));
          else if (r.installed.length) toast(t("已安裝 {n} 個組件", { n: r.installed.length }));
        })
        .catch((e) => { toast(t("沒有成功：{msg}", { msg: e.message })); if (sheet && sheet.data === d) { d.busy = false; renderSheet(); } });
      break;
    case "sheetDeskWallUse": d.useWallpaper = !d.useWallpaper; renderSheet(); break;
    case "sheetDeskLink": api("desk.openLink", { token: d.token }); break;
    case "sheetDeskLook": api("desk.look", { token: d.token, screen: d.screen, wallpaper: !!d.useWallpaper }); break;
    case "sheetDeskApply": applyDesk(); break;
    case "sheetRestore":
      a.disabled = true;
      api("backup.restore", { file: d.file }).catch(() => { a.disabled = false; });
      break;
    case "sheetCopyStable":
      a.disabled = true;
      api("preview.copyStable").catch(() => { a.disabled = false; });
      break;
    case "sheetPluginCreate": {
      const input = $("new-name");
      const title = input.value.trim();
      const err = $("new-error");
      if (!title) { input.focus(); return; }
      a.disabled = true;
      call("plugin.create", { title })
        .then((r) => { sheet = null; renderSheet(); toast(t("已建立插件「{name}」，資料夾已打開", { name: r.name }), t("插件文檔"), () => api("app.guide", { doc: "plugin" })); })
        .catch((e) => { a.disabled = false; err.textContent = e.message; err.hidden = false; input.focus(); });
      break;
    }
    case "sheetCreate": {
      const input = $("new-name");
      const name = input.value.trim();
      const err = $("new-error");
      if (!name) { input.focus(); return; }
      a.disabled = true;
      host.postMessage({ id: ++seq, m: "widget.create", p: { name } });
      pending.set(seq, {
        resolve: () => { sheet = null; renderSheet(); toast(t("已建立「{name}」並放到桌面，資料夾已打開", { name }), t("開發文檔"), () => api("app.guide")); },
        reject: (e) => { a.disabled = false; err.textContent = e.message; err.hidden = false; input.focus(); },
      });
      break;
    }
  }
}

$("sheet").addEventListener("mousedown", (e) => { if (e.target === e.currentTarget) closeSheet(); });

// the export and import sheets keep what's chosen in their data, and read the host again when the
// desktop or the screen changes
function onDeskField(e) {
  if (!sheet || sheet.kind === "deskAi") return;
  const el = e.target;
  const d = sheet.data;
  if (el.dataset.deskSet !== undefined) {
    const keys = new Set(d.choice.settings[el.dataset.deskSet] || []);
    el.checked ? keys.add(el.value) : keys.delete(el.value);
    d.choice.settings[el.dataset.deskSet] = [...keys];
    return;
  }
  const k = el.dataset.desk;
  if (!k) return;
  if (k === "importScreen") {
    if (e.type !== "change") return;
    d.screen = el.value;
    call("desk.screen", { token: d.token, screen: el.value }).catch(() => {});
    return;
  }
  if (k === "source" || k === "screen") {
    if (e.type === "change") openDeskExport(k === "source" ? el.value : d.choice.source, k === "screen" ? el.value : null);
    return;
  }
  d.choice[k] = el.type === "checkbox" ? el.checked : el.value;
  if (el.type === "checkbox") { const err = $("desk-error"); if (err) err.hidden = true; }
}
$("sheet").addEventListener("input", onDeskField);
$("sheet").addEventListener("change", onDeskField);

$("sheet").addEventListener("change", (e) => {
  const input = e.target.closest(".lay-name");
  if (!input) return;
  const l = (S.layouts || []).find((x) => x.id === input.dataset.id);
  const name = input.value.trim();
  const err = $("new-error");
  if (!l || name === l.name) return;
  call("layout.rename", { id: l.id, name })
    .then(() => { if (err) err.hidden = true; })
    .catch((x) => { input.value = l.name; if (err) { err.textContent = x.message; err.hidden = false; } });
});

document.addEventListener("keydown", (e) => {
  if (!sheet) return;
  if (e.key === "Escape") { e.preventDefault(); closeSheet(); }
  else if (e.key === "Enter" && e.target.id === "new-name") { e.preventDefault(); document.querySelector("#sheet .sheet-foot .btn.primary").click(); }
  else if (e.key === "Enter" && e.target.classList.contains("lay-name")) { e.preventDefault(); e.target.blur(); }
  else if (e.key === "Tab") {
    // keep focus inside the dialog
    const f = [...$("sheet").querySelectorAll("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select")];
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
});

// ───────────────────────── drop a .fwz on the window to install it ─────────────────────────

let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");

document.addEventListener("dragenter", (e) => {
  if (!hasFiles(e)) return;
  dragDepth++;
  document.body.classList.add("dropping");
});
document.addEventListener("dragleave", (e) => {
  if (!hasFiles(e)) return;
  if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dropping"); }
});
document.addEventListener("dragover", (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = "copy";
});
document.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  document.body.classList.remove("dropping");
  const files = [...(e.dataTransfer ? e.dataTransfer.files : [])].filter((f) => /\.(fwz|zip|fwtheme|fwdesk)$/i.test(f.name));
  if (!files.length) return toast(t("只能打開 .fwz 組件、.fwtheme 主題或 .fwdesk 桌面方案檔案"));
  host.postMessageWithAdditionalObjects({ m: "package.drop" }, files);
});

function go(page) {
  ui.page = page;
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
