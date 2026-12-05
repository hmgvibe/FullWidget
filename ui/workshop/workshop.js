"use strict";
/* FullWidget AI workshop (Windows/WorkshopWindow.cs). The host sends "state" on every change and
   events as things happen; the widget itself runs in a window the host lays over #stage. */

// the bridge to FullWidget; now and then it comes a moment after the page starts (see connect below)
let host = window.chrome && window.chrome.webview;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

let S = null;          // the host's state
let seq = 0;
const pending = new Map();
const ui = (() => { try { return JSON.parse(localStorage.getItem("ws")) || {}; } catch { return {}; } })();
ui.tab ||= "props";
ui.mode ||= "free";
ui.what = ui.what === "desk" ? "desk" : "widget"; // the start page: make a widget, or arrange the whole desk
const remember = () => { try { localStorage.setItem("ws", JSON.stringify({ tab: ui.tab, mode: ui.mode, what: ui.what })); } catch { } };

let built = null;      // the draft the columns were built for
let picked = null;     // what the picker sent last
let picking = false;
let checking = false;
let writing = null;    // { text } while the AI writes
let asking = false;
/** While the AI answers: the composer shows Stop, undo and redo wait (the answer goes on top of the version it started from). */
function setAsking(on) {
  asking = on;
  const d = S && S.draft;
  $("b-undo").disabled = !d || !d.canUndo || on;
  $("b-redo").disabled = !d || !d.canRedo || on;
  renderComposer();
}
let logLines = [];
let showLog = false;
const compareSel = new Set();
let comparing = null;

function call(m, p) {
  return new Promise((resolve, reject) => {
    if (!host) return reject(new Error("no host"));
    const id = ++seq;
    pending.set(id, { resolve, reject });
    host.postMessage({ id, m, p });
  });
}
const api = (m, p) => call(m, p).catch((e) => { toast(t("沒有成功：{msg}", { msg: e.message })); throw e; });

/** Listens to FullWidget and says the page is ready. Now and then the bridge isn't there yet when
    the page starts, or the first "ready" is lost (a new window right after one was closed in the
    middle of an answer did it): so wait for the bridge, and say "ready" again until the state comes,
    rather than leave it to the window's watch, which reloads the page only after 5 s. */
function connect() {
  host.addEventListener("message", (e) => {
    const msg = e.data || {};
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.e !== undefined ? p.reject(new Error(msg.e)) : p.resolve(msg.r);
      return;
    }
    const d = msg.d;
    switch (msg.ev) {
      case "state": S = d; LANG = S.lang || "zh-TW"; render(); break;
      case "start": if (d && d.request) { ui.what = "widget"; showStart(d.request); } break;
      case "log": logLines.push(d); if (logLines.length > 200) logLines.shift(); if (d.level === "error") renderStage(); else if (showLog) renderLog(); break;
      case "preview": checking = !!d.ok; logLines = []; renderStage(); break;
      case "checked": checking = false; if (S) { S.problems = d.problems; S.pending = d.pending || S.pending; } renderStage(); renderChat(); break;
      case "picked": picked = d; renderSide(); break;
      case "pickStopped": picking = false; renderStage(); break;
      case "restyled": picking = true; renderStage(); break; // the host picks the same element again in the reloaded preview
      case "thinking": writing = { text: "", attempt: d.attempt }; renderChat(); break;
      case "wrote": writing = null; renderChat(); break;
      case "stream": if (writing) { writing.text += d; renderWriting(); } break;
      case "asked": writing = null; renderChat(); setAsking(false); if (d.tokens) toast(t("這次用了 {n} 個 token", { n: d.tokens })); break;
      case "compare": comparing = d; renderStage(); renderSide(); sendStage(); break; // the versions tab shows 結束比較
    }
  });
  host.postMessage({ m: "ready" });
  for (const ms of [250, 700, 1500, 3000]) setTimeout(() => { if (!S) host.postMessage({ m: "ready" }); }, ms);
}
if (host) connect();
else {
  const since = Date.now();
  const look = setInterval(() => {
    host = window.chrome && window.chrome.webview;
    if (host) { clearInterval(look); connect(); }
    else if (Date.now() - since > 4500) clearInterval(look); // the window's watch takes over
  }, 25);
}

// ───────────────────────── words and little things ─────────────────────────

const KIND = { start: "開始", ai: "AI", paste: "貼上的回覆", edit: "屬性面板", fix: "自動修正", restore: "回到舊版本" };
const permName = (p) => p === "system" ? t("系統資訊") : p === "notify" ? t("通知") : p === "audio" ? t("音量") : p === "media" ? t("媒體播放")
  : p === "shell.open" ? t("打開網址") : p === "shell.launch" ? t("打開程式") : p === "shell.run" ? t("執行命令")
  : p.startsWith("network:") ? (p.slice(8) === "*" ? t("連到任何網站") : t("連網 {host}", { host: p.slice(8) })) : p.startsWith("plugin:") ? t("插件 {name}", { name: p.slice(7) }) : p;
/** Permissions that reach this PC or anything on the web: said plainly before they're allowed. */
const risky = (p) => p === "shell.run" || p === "shell.launch" || p === "network:*" || (p.startsWith("plugin:") && !p.startsWith("plugin:fullwidget."));
const time = (ms) => new Intl.DateTimeFormat(LANG === "en" ? "en" : LANG, { hour: "2-digit", minute: "2-digit" }).format(ms);
const kb = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

let toastTimer = 0;
function toast(text) {
  const box = $("toast");
  box.textContent = text;
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), 2800);
}

/** Dialogs and menus go over the widget's window: it steps aside while they're open. */
let coverOn = false;
function cover(on) { if (on !== coverOn) { coverOn = on; call("ws.cover", { on }).catch(() => {}); } }

function placeMarks() {
  document.querySelectorAll(".seg").forEach((s) => {
    const on = s.querySelector("button.on");
    const mark = s.querySelector(".seg-mark");
    if (!mark) return;
    mark.style.opacity = on ? "1" : "0";
    if (on) { mark.style.width = on.offsetWidth + "px"; mark.style.transform = `translateX(${on.offsetLeft - 3}px)`; }
  });
}

// ───────────────────────── rendering ─────────────────────────

/** Puts html into el only when it differs from what was put there last: the host sends its state on
    every change (a theme picked for the preview, too), and parts drawn again for nothing replay their
    animations (the chat's messages rise, the mode switch's mark slides in from the left). */
function setHtml(el, html) {
  if (!el || el.__html === html) return false;
  el.innerHTML = html;
  el.__html = html;
  return true;
}

function render() {
  if (!S) return;
  document.title = t("FullWidget AI 工坊");
  const d = S.draft;
  $("d-name").textContent = d ? d.name : t("AI 工坊");
  setHtml($("mode"), `<span class="seg-mark"></span>${[["free", "免費模式"], ["api", "API 模式"]].map(([v, l]) =>
    `<button data-a="mode" data-v="${v}" class="${ui.mode === v ? "on" : ""}" title="${esc(t(v === "free" ? "複製提示詞到任何 AI 聊天，再把回覆貼回來" : "FullWidget 直接問你選的 AI 服務，會自己修正錯誤"))}">${t(l)}</button>`).join("")}`);
  // not while the AI answers: its answer goes on top of the version it started from
  $("b-undo").disabled = !d || !d.canUndo || asking;
  $("b-redo").disabled = !d || !d.canRedo || asking;
  for (const [b, w] of [["b-undo", "復原"], ["b-redo", "重做"]]) { $(b).title = t(w); $(b).setAttribute("aria-label", t(w)); }
  $("b-submit").textContent = t("投稿…");
  $("b-submit").disabled = !d;
  $("b-install").textContent = d && d.installed ? t("更新桌面上的") : t("放上桌面");
  $("b-install").disabled = !d;
  if (!d) { if (built !== "start") showStart(""); else renderRecent(); placeMarks(); return; }
  if (built !== d.id) build();
  renderChat();
  renderComposer();
  renderStage();
  renderSide();
  placeMarks();
}

/** No draft open: what to make (a widget, or the whole desk), with examples, and the drafts there are. */
const WIDGET_EXAMPLES = ["課表：今天和明天的課", "匯率走勢：美元兌人民幣最近 30 天", "B 站粉絲數", "喝水提醒：每小時提醒一次，記今天喝了幾杯", "倒數日：同時倒數三個日子"];
const DESK_EXAMPLES = ["寫論文用的桌面，暗色、簡潔", "賽博朋克風的遊戲桌面", "給長輩用，字大、只要時間天氣"];

function showStart(request) {
  built = "start";
  const main = $("main");
  main.className = "start";
  const desk = ui.what === "desk";
  const what = `<div class="seg what" role="tablist"><span class="seg-mark"></span>${[["widget", "做一個組件"], ["desk", "排整個桌面"]].map(([v, l]) =>
    `<button role="tab" aria-selected="${ui.what === v}" data-a="what" data-v="${v}" class="${ui.what === v ? "on" : ""}">${t(l)}</button>`).join("")}</div>`;
  main.innerHTML = desk ? `<div class="start-card">
      ${what}
      <h1>${t("想要什麼樣的桌面？")}</h1>
      <p>${t("說一句話，AI 挑組件、填設定、選主題，FullWidget 看著你的桌布排好，不擋人臉。先在螢幕上看，滿意了再套用，存成新的佈局方案。")}</p>
      <textarea class="area" id="start-text" maxlength="600" placeholder="${esc(t("例如：寫論文用的桌面，暗色、簡潔"))}">${esc(request || "")}</textarea>
      <div class="examples">${DESK_EXAMPLES.map((x) => `<button class="chip" data-a="example">${esc(t(x))}</button>`).join("")}</div>
      <div class="go"><span class="grow">${t("接下來在控制中心裏排，排好的樣子直接畫在桌面上。")}</span>
        <button class="btn primary" data-a="desk">${t("排桌面")}</button></div>
    </div>` : `<div class="start-card">
      ${what}
      <h1>${t("想做一個什麼樣的組件？")}</h1>
      <p>${t("用一般的話描述就好：顯示什麼、怎麼互動、要不要連網。AI 寫好後會在這裏跑起來，可以接著改。")}</p>
      <textarea class="area" id="start-text" placeholder="${esc(t("例如：一個喝水提醒，每小時提醒一次，點一下記一杯，顯示今天喝了幾杯"))}">${esc(request || "")}</textarea>
      <div class="examples">${WIDGET_EXAMPLES.map((x) => `<button class="chip" data-a="example">${esc(t(x))}</button>`).join("")}</div>
      <div class="go"><span class="grow">${t(ui.mode === "api" ? "API 模式：FullWidget 直接問你設定的 AI 服務。" : "免費模式：下一步會產生提示詞，複製到 DeepSeek、通義或任何 AI 聊天裏。")}</span>
        <button class="btn primary" data-a="new">${t("開始")}</button></div>
      <div id="recent-box"></div>
    </div>`;
  if (!desk) renderRecent();
  placeMarks();
  const ta = $("start-text");
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

const TRASH = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>`;
/** A draft's delete button (asks first), for the lists of drafts. */
const delBtn = (x) => `<button class="del" data-a="deleteDraft" data-id="${x.id}" title="${esc(t("刪除"))}" aria-label="${esc(t("刪除「{name}」", { name: x.name }))}">${TRASH}</button>`;

/** The start page's drafts, each with its delete button: drawn again when the list changes. */
function renderRecent() {
  const box = $("recent-box");
  if (!box) return;
  box.innerHTML = S.drafts.length ? `<h3 class="lab" style="margin:10px 0 0;font-size:12px;color:var(--muted)">${t("之前的草稿")}</h3><div class="recent">${S.drafts.map((x) =>
    `<div class="recent-row"><button data-a="open" data-id="${x.id}"><span>${esc(x.name)}${x.installed ? ` <span class="tag">${t("在桌面上")}</span>` : ""}</span><small>${esc(new Date(x.updated).toLocaleDateString(LANG))}</small></button>${delBtn(x)}</div>`).join("")}</div>` : "";
}

/** The three columns, built once per draft; their parts are filled in as things change. */
function build() {
  built = S.draft.id;
  picked = null; picking = false; writing = null; logLines = []; compareSel.clear(); comparing = null;
  const main = $("main");
  main.className = "";
  main.innerHTML = `
    <section class="col chat"><div class="msgs scroll" id="msgs"></div><div class="composer" id="composer"></div></section>
    <section class="col stage-col">
      <div class="stage-bar" id="stage-bar"></div>
      <div id="stage"></div>
      <div class="perm-bar" id="perm-bar" hidden></div>
      <div class="console scroll" id="console" hidden></div>
    </section>
    <aside class="col side"><div class="tabs" id="tabs"></div><div class="pane scroll" id="pane"></div></aside>`;
  new ResizeObserver(sendStage).observe($("stage"));
  window.addEventListener("resize", sendStage);
  sendStage();
}

function rectOf(el) { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
function sendStage() {
  const st = $("stage");
  if (!st) return;
  const halves = st.querySelectorAll(".half");
  call("ws.stage", { dpr: devicePixelRatio, main: rectOf(st), a: rectOf(halves[0]), b: rectOf(halves[1]) }).catch(() => {});
}

function renderChat() {
  const box = $("msgs");
  if (!box || !S.draft) return;
  const d = S.draft;
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  let html = d.chat.length ? "" : `<div class="hello">${d.from ? t("這是「{name}」的副本：改它不會動到原來的組件，原組件之後的更新也不會跟過來。", { name: esc(d.fromName) }) + "<br><br>" : ""}${t(d.fresh
    ? "<b>說說你想要什麼。</b>中間是組件現在的樣子（FullWidget 的範本），AI 寫好後會換成你要的。"
    : "<b>想改哪裏？</b>直接說，或者按「選取」點組件裏的一個地方：顏色、大小、間距在右邊直接改，不用問 AI。")}</div>`;
  for (const m of d.chat) {
    const acts = m.role === "note" && m === d.chat[d.chat.length - 1] && S.problems && S.problems.length
      ? `<div class="acts">${ui.mode === "api" ? `<button class="btn small" data-a="fix">${t("讓 AI 修正")}</button>` : `<button class="btn small" data-a="copyFix">${t("複製修正用的提示詞")}</button><button class="btn small quiet" data-a="paste">${t("貼上回覆…")}</button>`}</div>` : "";
    const meta = m.version || m.tokens ? `<div class="meta">${m.version ? `<span>${t("版本 {n}", { n: m.version })}</span>` : ""}${m.tokens ? `<span class="num">${m.tokens} tokens</span>` : ""}<span>${time(m.time)}</span></div>` : "";
    html += `<div class="msg ${m.role}">${esc(m.text)}${meta}${acts}</div>`;
  }
  // the messages: only what's new is added (and rises); the rest stays as it is
  const had = box.__html || "";
  if (html !== had) {
    box.querySelector("#writing")?.remove();
    if (had && html.startsWith(had) && box.childElementCount) box.insertAdjacentHTML("beforeend", html.slice(had.length));
    else box.innerHTML = html;
    box.__html = html;
  }
  // while the AI writes, one more at the end, drawn by renderWriting
  const w = box.querySelector("#writing");
  if (writing && !w) box.insertAdjacentHTML("beforeend", `<div class="msg ai writing" id="writing"></div>`);
  else if (!writing && w) w.remove();
  if (writing) { if (w) box.append(w); renderWriting(); }
  if (atEnd || writing) box.scrollTop = box.scrollHeight;
}

/** While the AI writes: which file it's on, and how much it has written. */
function renderWriting() {
  const el = $("writing");
  if (!el || !writing) return;
  const files = [...writing.text.matchAll(/```[a-z]*\s+([\w./-]+\.(?:html|css|js|json|svg|md))/gi)].map((m) => m[1]);
  const blocks = [...writing.text.matchAll(/^([\w./-]+\.(?:html|css|js|json|svg|md))\s*\n<{5,}/gim)].map((m) => m[1]);
  const now = files.concat(blocks).pop();
  el.innerHTML = `${writing.attempt ? t("自動修正（第 {n} 次）", { n: writing.attempt }) + " · " : ""}${now ? `${t("正在寫")} <span class="file">${esc(now)}</span>` : `<span class="dots">${t("AI 正在想")}</span>`}
    <div class="meta"><span class="num">${writing.text.length}</span><span>${t("個字")}</span><button class="link" data-a="stop">${t("停止")}</button></div>`;
  const box = $("msgs");
  box.scrollTop = box.scrollHeight;
}

function renderComposer() {
  const box = $("composer");
  if (!box || !S.draft) return;
  const ask = $("ask");
  const keep = ask ? ask.value : "";
  const api = ui.mode === "api";
  const html = `<textarea class="area" id="ask" placeholder="${esc(t(S.draft.fresh ? "描述你想要的組件…" : "想改什麼？例如：字大一點、加一個設定可以選城市"))}">${esc(keep)}</textarea>
    <div class="row"><span class="hint">${api ? (S.ai.ready ? esc([S.ai.providerName && t(S.ai.providerName), S.ai.model].filter(Boolean).join(" · ")) : t("還沒設定 AI 服務")) : t("Ctrl+Enter 複製提示詞")}</span>
      ${api ? (asking ? `<button class="btn" data-a="stop">${t("停止")}</button>` : `<button class="btn primary" data-a="send"${S.ai.ready ? "" : " disabled"}>${t("送出")}</button>`)
        : `<button class="btn quiet" data-a="paste">${t("貼上回覆…")}</button><button class="btn primary" data-a="copy">${t("複製提示詞")}</button>`}
    </div>`;
  // drawn again only when something other than the typing changed: the box keeps its focus and caret
  const sig = html.replace(`>${esc(keep)}</textarea>`, "></textarea>");
  if (box.__sig === sig && ask) return;
  box.__sig = sig;
  const focused = document.activeElement === ask, at = ask ? [ask.selectionStart, ask.selectionEnd] : null;
  box.innerHTML = html;
  if (focused) { const a = $("ask"); a.focus(); a.setSelectionRange(at[0], at[1]); }
}

function renderStage() {
  const bar = $("stage-bar");
  if (!bar || !S.draft) return;
  const probs = S.problems || [];
  const errs = logLines.filter((l) => l.level === "error").length;
  const status = checking ? `<button class="check busy" data-a="problems"><i></i>${t("檢查中")}</button>`
    : probs.length ? `<button class="check bad" data-a="problems"><i></i>${t("{n} 個問題", { n: probs.length })}</button>`
    : `<button class="check ok" data-a="problems"><i></i>${t("沒有發現問題")}</button>`;
  bar.innerHTML = `<button class="tool${picking ? " on" : ""}" data-a="pick" title="${esc(t("點組件裏的一個地方，在右邊改它，或告訴 AI 改它。拖一個框選一塊，按住 Ctrl 多選。"))}">
      <svg viewBox="0 0 24 24"><path d="M4 4l7 17 2.5-7.5L21 11z"/></svg>${t("選取")}</button>
    <button class="tool" data-a="reload" title="${esc(t("重新載入"))}"><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg></button>
    <select class="select" data-a="theme" title="${esc(t("用哪套主題看"))}">${S.themes.map((x) => `<option value="${esc(x.id)}"${x.id === S.theme ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select>
    <span class="grow"></span>
    ${status}
    <button class="tool${showLog ? " on" : ""}" data-a="log" title="${esc(t("組件的記錄和錯誤"))}">${t("記錄")}${errs ? ` <span class="tag warn">${errs}</span>` : ""}</button>`;
  const st = $("stage");
  const wasCompare = st.classList.contains("compare");
  st.classList.toggle("compare", !!comparing);
  st.innerHTML = comparing ? `<div class="half"><span>${t("版本 {n}", { n: comparing.a })}</span></div><div class="half"><span>${t("版本 {n}", { n: comparing.b })}</span></div>` : "";
  if (wasCompare !== !!comparing) sendStage();
  const pb = $("perm-bar");
  const need = S.pending || [];
  const danger = need.filter(risky);
  pb.hidden = !need.length;
  pb.classList.toggle("risky", danger.length > 0);
  pb.innerHTML = need.length ? `<span>${t("這個組件要用：{list}。允許之前，預覽裏用不到。", { list: need.map(permName).map(esc).join(t("、")) })}${danger.length
      ? " " + t("其中「{list}」能動到你的電腦或網上的資料：先看過它的程式碼、信任它再允許。", { list: danger.map(permName).map(esc).join(t("、")) }) : ""}</span>
    <button class="btn small primary" data-a="grant">${t("在預覽裏允許")}</button>` : "";
  renderLog();
}

function renderLog() {
  const c = $("console");
  if (!c) return;
  c.hidden = !showLog;
  if (!showLog) return;
  c.innerHTML = logLines.length ? logLines.map((l) => `<div class="${l.level === "error" ? "error" : ""}">${esc(l.text)}</div>`).join("") : `<div>${t("還沒有記錄")}</div>`;
  c.scrollTop = c.scrollHeight;
}

// ── the side ──

const COLOR_VARS = ["--w-fg", "--w-fg-muted", "--w-accent", "--w-warn", "--w-danger"];
const BG_VARS = ["transparent", "--w-control-bg", "--w-bg-solid", "--w-accent"];

function hex(c) {
  const m = String(c || "").match(/rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/);
  if (!m) return /^#[0-9a-f]{6}$/i.test(c) ? c : "#000000";
  return "#" + [m[1], m[2], m[3]].map((x) => Math.round(+x).toString(16).padStart(2, "0")).join("");
}
const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? Math.round(n * 10) / 10 : ""; };

function colorRow(label, prop, value, vars) {
  const own = picked.own && picked.own[prop];
  const cur = own && own.startsWith("var(") ? own.slice(4, -1) : null;
  return `<div class="prop"><span>${t(label)}</span><div class="ctl">
      <span class="swatch"><i style="background:${esc(value)}"></i><input type="color" value="${hex(value)}" data-prop="${prop}" data-kind="color"></span>
      <div class="vars">${vars.map((v) => `<button data-a="var" data-prop="${prop}" data-v="${v}" class="${cur === v || (v === "transparent" && own === v) ? "on" : ""}" title="${esc(t(v.startsWith("--") ? "主題的顏色：換主題時跟著變" : "透明"))}">${esc(v.replace("--w-", ""))}</button>`).join("")}</div>
    </div></div>`;
}
function numRow(label, prop, value, unit = "px", step = 1) {
  return `<div class="prop"><span>${t(label)}</span><div class="ctl"><input class="field short num" type="number" step="${step}" value="${esc(px(value))}" data-prop="${prop}" data-kind="num" data-unit="${unit}"><small style="color:var(--faint)">${unit}</small></div></div>`;
}

function renderSide() {
  const tabs = $("tabs"), pane = $("pane");
  if (!tabs || !S.draft) return;
  const d = S.draft;
  tabs.innerHTML = [["props", "屬性"], ["versions", "版本"], ["files", "檔案"]].map(([k, l]) => `<button data-a="tab" data-v="${k}" class="${ui.tab === k ? "on" : ""}">${t(l)}${k === "versions" ? ` <span class="num" style="color:var(--faint);font-size:12px">${d.versions.length}</span>` : ""}</button>`).join("");
  if (ui.tab === "versions") {
    pane.innerHTML = `<div class="versions">${d.versions.map((v) => `<label class="ver${v.n === d.current ? " on" : v.n > d.current ? " after" : ""}">
        <input type="checkbox" data-a="cmp" data-n="${v.n}"${compareSel.has(v.n) ? " checked" : ""} aria-label="${esc(t("選來比較"))}">
        <span style="min-width:0"><b>${t("版本 {n}", { n: v.n })}</b> · ${esc(t(KIND[v.kind] || v.kind))}<small title="${esc(v.note || "")}">${esc(v.note || "")}</small></span>
        <span style="text-align:right"><span class="when">${time(v.time)}</span><br>${v.n === d.current ? `<span class="tag">${t("現在")}</span>` : `<button class="link" data-a="restore" data-n="${v.n}">${t("回到這版")}</button>`}</span>
      </label>`).join("")}</div>
      <div class="row-btns">${comparing ? `<button class="btn small" data-a="compareEnd">${t("結束比較")}</button>` : `<button class="btn small" data-a="compare"${compareSel.size === 2 ? "" : " disabled"}>${t("並排比較選中的兩個")}</button>`}</div>
      <p class="fine">${t("每次 AI 改、貼上回覆或在屬性面板改，都存成一個版本。回到舊版本後再改，後面的版本就不要了。")}</p>`;
    return;
  }
  if (ui.tab === "files") {
    pane.innerHTML = `<div class="files">${d.files.map((f) => `<button data-a="file" data-path="${esc(f)}"><span>${esc(f)}</span></button>`).join("")}</div>
      <p class="fine">${t("{size}，id：{id}", { size: kb(d.bytes), id: `<span class="num">${esc(d.widgetId)}</span>` })}</p>
      <div class="row-btns"><button class="btn small" data-a="folder">${t("打開資料夾")}</button><button class="btn small quiet danger" data-a="delete">${t("刪除這個草稿")}</button></div>
      <p class="fine">${t("也可以直接用編輯器改資料夾裏的檔案，改完按預覽上方的重新載入。")}</p>`;
    return;
  }
  // properties of what was picked
  if (!picked) {
    pane.innerHTML = `<div class="none">${t("按預覽上方的「選取」，再點組件裏的一個地方：它的顏色、字、間距、圓角就會出現在這裏，改了馬上寫回組件的 CSS。")}</div>`;
    return;
  }
  const c = picked.computed || {};
  const api = ui.mode === "api";
  // what's typed about this part stays when the panel is drawn again
  const typed = $("ask-here"), keep = typed ? typed.value : "", typing = typed && document.activeElement === typed;
  pane.innerHTML = `<div class="picked"><code>${esc(picked.selector)}</code>${picked.text ? `<small>${esc(picked.text)}</small>` : ""}</div>
    <div class="ask-box">
      <p>${t(api ? "告訴 AI 這一塊要怎麼改，它會拿到這個元素和它的 CSS。只改顏色、大小的話，用下面的屬性就好。" : "寫下這一塊要怎麼改，複製的提示詞會附上這個元素和它的 CSS。只改顏色、大小的話，用下面的屬性就好。")}</p>
      <textarea class="area" id="ask-here" placeholder="${esc(t("例如：點這裏時切換成華氏"))}"></textarea>
      <div style="display:flex;justify-content:flex-end;gap:8px">${api ? `<button class="btn small primary" data-a="askHere"${S.ai.ready && !asking ? "" : " disabled"}>${t("送出")}</button>` : `<button class="btn small primary" data-a="copyHere">${t("複製提示詞")}</button>`}</div>
    </div>
    <h3>${t("文字")}</h3>
    ${colorRow("顏色", "color", c.color, COLOR_VARS)}
    <div class="prop"><span>${t("字體")}</span><div class="ctl"><input class="field" value="${esc((picked.own && picked.own["font-family"]) || "")}" placeholder="${esc(t("跟隨主題"))}" data-prop="font-family" data-kind="text" spellcheck="false"></div></div>
    ${numRow("大小", "font-size", c["font-size"])}
    <div class="prop"><span>${t("粗細")}</span><div class="ctl"><div class="seg"><span class="seg-mark"></span>${[["300", "細"], ["400", "一般"], ["600", "粗"], ["700", "很粗"]].map(([v, l]) =>
      `<button data-a="weight" data-v="${v}" class="${String(c["font-weight"]) === v ? "on" : ""}">${t(l)}</button>`).join("")}</div></div></div>
    ${numRow("行高", "line-height", c["line-height"])}
    ${numRow("字距", "letter-spacing", c["letter-spacing"] === "normal" ? 0 : c["letter-spacing"], "px", 0.1)}
    <h3>${t("背景與形狀")}</h3>
    ${colorRow("背景", "background-color", c["background-color"], BG_VARS)}
    ${numRow("內距", "padding", c.padding)}
    ${numRow("外距", "margin", c.margin)}
    ${numRow("圓角", "border-radius", c["border-radius"])}
    <div class="prop"><span>${t("陰影")}</span><div class="ctl"><div class="seg"><span class="seg-mark"></span>${[["none", "沒有"], ["soft", "柔和"], ["strong", "明顯"]].map(([v, l]) =>
      `<button data-a="shadow" data-v="${v}" class="${shadowKind(c["box-shadow"]) === v ? "on" : ""}">${t(l)}</button>`).join("")}</div></div></div>
    ${picked.rules && picked.rules.length ? `<h3>${t("套用的 CSS")}</h3><div class="rules">${picked.rules.slice().reverse().map((r) => `<b>${esc(r.file)}${r.line ? ":" + r.line : ""}</b><pre>${esc(r.css)}</pre>`).join("")}</div>` : ""}`;
  if (keep) $("ask-here").value = keep;
  if (typing) $("ask-here").focus();
  placeMarks();
}

const SHADOWS = { none: "none", soft: "0 2px 8px rgba(0, 0, 0, 0.18)", strong: "0 6px 20px rgba(0, 0, 0, 0.35)" };
function shadowKind(v) { if (!v || v === "none") return "none"; const blur = parseFloat(String(v).split(/\s+/).find((x, i, a) => i === 2 || (a.length > 3 && i === 3)) || 0); return blur > 12 ? "strong" : "soft"; }

// ───────────────────────── doing things ─────────────────────────

function setStyle(prop, value) {
  if (!picked) return;
  call("ws.style", { selector: picked.selector, prop, value })
    .then(() => toast(t("已寫回 {file}", { file: picked.file || "CSS" })))
    .catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })));
}

async function start(text) {
  text = (text || "").trim();
  if (!text) { $("start-text")?.focus(); return; }
  const r = await api("ws.new", { request: text });
  if (!r) return;
  if (ui.mode === "api") { send(text); return; }
  await copyPrompt(text);
}

async function copyPrompt(text, kind, pointed) {
  const r = await api("ws.prompt", { request: text || "-", kind, pointed: !!pointed });
  if (r) toast(t("提示詞已複製（{n} 字），貼到 DeepSeek、通義或任何 AI 聊天裏，再把回覆貼回來", { n: r.chars }));
  if (!kind && $("ask")) $("ask").value = "";
}

function send(text, pointed) {
  text = (text || "").trim();
  if (!text || asking) return;
  if (!S.ai.ready) return sheetAiMissing();
  setAsking(true);
  if ($("ask")) $("ask").value = "";
  call("ws.ask", { request: text, pointed: !!pointed })
    .catch((e) => { toast(e.message); })
    .finally(() => { writing = null; renderChat(); setAsking(false); });
}

document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-a]");
  if (!a) { if (!e.target.closest("#menu")) closeMenu(); return; }
  const act = a.dataset.a;
  if (act !== "drafts") closeMenu();
  switch (act) {
    case "mode":
      ui.mode = a.dataset.v; remember();
      if (ui.mode === "api" && S && !S.ai.ready) sheetAiMissing();
      if (S && !S.draft && $("start-text")) showStart($("start-text").value); // the start page says what the next step is
      render();
      break;
    case "example": $("start-text").value = a.textContent; $("start-text").focus(); break;
    case "new": start($("start-text").value); break;
    case "what": if (ui.what !== a.dataset.v) { ui.what = a.dataset.v; remember(); showStart($("start-text")?.value || ""); } break;
    case "desk": {
      const text = $("start-text").value.trim();
      if (!text) { $("start-text").focus(); break; }
      api("ws.desk", { text, mode: ui.mode }); // the mode picked up here goes with it
      break;
    }
    case "open": api("ws.open", { id: a.dataset.id }); break;
    case "drafts": toggleMenu(a); break;
    case "newDraft": built = null; api("ws.closeDraft"); break;
    case "undo": api("ws.undo"); break;
    case "redo": api("ws.redo"); break;
    case "copy": copyPrompt($("ask").value); break;
    case "copyFix": copyPrompt("-", "fix"); break;
    case "paste": sheetPaste(); break;
    case "send": send($("ask").value); break;
    case "stop": api("ws.stop"); break;
    case "fix": if (S.ai.ready) { setAsking(true); call("ws.fix").catch((x) => toast(x.message)).finally(() => setAsking(false)); } else sheetAiMissing(); break;
    case "pick":
      picking = !picking;
      call("ws.pick", { on: picking }).catch(() => {});
      if (picking) { ui.tab = "props"; remember(); renderSide(); }
      renderStage();
      break;
    case "reload": api("ws.reload"); break;
    case "log": showLog = !showLog; renderStage(); break;
    case "problems": sheetProblems(); break;
    case "grant": api("ws.grant").then(() => toast(t("已在預覽裏允許"))); break;
    case "tab": ui.tab = a.dataset.v; remember(); renderSide(); break;
    case "var": setStyle(a.dataset.prop, a.dataset.v.startsWith("--") ? `var(${a.dataset.v})` : a.dataset.v); break;
    case "weight": setStyle("font-weight", a.dataset.v); break;
    case "shadow": setStyle("box-shadow", SHADOWS[a.dataset.v]); break;
    case "askHere": send($("ask-here").value, true); break;
    case "copyHere": copyPrompt($("ask-here").value, null, true); break;
    case "restore": api("ws.restore", { n: +a.dataset.n }); break;
    case "compare": { const [x, y] = [...compareSel].sort((p, q) => p - q); api("ws.compare", { a: x, b: y }); break; }
    case "compareEnd": compareSel.clear(); api("ws.compareEnd"); break;
    case "file": call("ws.file", { path: a.dataset.path }).then((r) => r && sheetFile(r)); break;
    case "folder": api("ws.folder"); break;
    case "delete": sheetDelete(S.draft); break;
    case "deleteDraft": { const x = S.drafts.find((y) => y.id === a.dataset.id); if (x) sheetDelete(x); break; }
    case "install": install(false); break;
    case "submit": sheetSubmit(); break;
    case "settings": closeSheet(); api("ws.settings"); break;
    case "sheetClose": closeSheet(); break;
  }
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.a === "theme") { api("ws.theme", { id: el.value }); return; }
  if (el.dataset.a === "cmp") { el.checked ? compareSel.add(+el.dataset.n) : compareSel.delete(+el.dataset.n); while (compareSel.size > 2) compareSel.delete([...compareSel][0]); renderSide(); return; }
  if (!el.dataset.prop) return;
  const kind = el.dataset.kind;
  if (kind === "color") setStyle(el.dataset.prop, el.value);
  else if (kind === "num") setStyle(el.dataset.prop, el.value === "" ? null : el.value + (el.dataset.unit || ""));
  else if (kind === "text") setStyle(el.dataset.prop, el.value.trim() ? el.value.trim() : null);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { if (sheetOpen) closeSheet(); else closeMenu(); return; }
  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
    if (e.target.id === "start-text") { e.preventDefault(); start(e.target.value); }
    else if (e.target.id === "ask") { e.preventDefault(); ui.mode === "api" ? send(e.target.value) : copyPrompt(e.target.value); }
    else if (e.target.id === "ask-here") { e.preventDefault(); ui.mode === "api" ? send(e.target.value, true) : copyPrompt(e.target.value, null, true); }
    else if (e.target.id === "paste-text") { e.preventDefault(); document.querySelector("#sheet [data-s=paste]").click(); }
  }
});

// ── the drafts menu ──

function toggleMenu(btn) {
  const m = $("menu");
  if (!m.hidden) return closeMenu();
  const r = btn.getBoundingClientRect();
  m.style.left = r.left + "px";
  m.style.top = r.bottom + 6 + "px";
  m.innerHTML = `${S.drafts.map((x) => `<div class="menu-row"><button data-a="open" data-id="${x.id}" class="${S.draft && S.draft.id === x.id ? "on" : ""}">${esc(x.name)}<small>${x.installed ? t("在桌面上") : esc(new Date(x.updated).toLocaleDateString(LANG))}</small></button>${delBtn(x)}</div>`).join("")}
    ${S.drafts.length ? "<hr>" : ""}<button data-a="newDraft">＋ ${t("做一個新的組件")}</button>`;
  m.hidden = false;
  cover(true);
}
function closeMenu() { if (!$("menu").hidden) { $("menu").hidden = true; if (!sheetOpen) cover(false); } }

// ── dialogs ──

let sheetOpen = false;
function openSheet(html, wide) {
  const box = $("sheet");
  box.innerHTML = `<div class="sheet${wide ? " wide" : ""}" role="dialog" aria-modal="true">${html}</div>`;
  box.classList.add("show");
  box.removeAttribute("aria-hidden");
  sheetOpen = true;
  cover(true);
  (box.querySelector("[autofocus]") || box.querySelector(".sheet-foot .btn.primary"))?.focus();
  return box;
}
function closeSheet() {
  const box = $("sheet");
  box.classList.remove("show");
  box.setAttribute("aria-hidden", "true");
  sheetOpen = false;
  if ($("menu").hidden) cover(false);
}
$("sheet").addEventListener("mousedown", (e) => { if (e.target === e.currentTarget) closeSheet(); });
const foot = (buttons, note = "") => `<div class="sheet-foot"><span class="grow">${note}</span>${buttons}</div>`;

function sheetPaste() {
  const box = openSheet(`<div class="sheet-head"><h2>${t("貼上 AI 的回覆")}</h2><div class="meta">${t("整段回覆貼進來就好，FullWidget 會找出裏面的檔案。")}</div></div>
    <div class="sheet-body"><textarea class="area" id="paste-text" autofocus placeholder="${esc(t("在 AI 聊天裏全選回覆、複製，貼在這裏"))}"></textarea></div>
    ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="paste">${t("套用")}</button>`)}`, true);
  box.querySelector("[data-s=paste]").onclick = async (ev) => {
    const text = $("paste-text").value;
    if (!text.trim()) return $("paste-text").focus();
    ev.target.disabled = true;
    try {
      const r = await call("ws.paste", { text });
      closeSheet();
      toast(r.problems.length ? t("已套用 {n} 個檔案，有 {m} 個問題", { n: r.written.length, m: r.problems.length }) : t("已套用 {n} 個檔案", { n: r.written.length }));
    } catch (x) { ev.target.disabled = false; toast(x.message); }
  };
}

function sheetProblems() {
  const probs = S.problems || [];
  openSheet(`<div class="sheet-head"><h2>${t(probs.length ? "檢查發現的問題" : "沒有發現問題")}</h2>
      <div class="meta">${t("每次改完，FullWidget 會看 widget.json，再讓組件跑三秒，收集它的錯誤。")}</div></div>
    <div class="sheet-body">${probs.length ? `<ul class="rules-list">${probs.map((p) => `<li class="no">✗ <span>${esc(p)}</span></li>`).join("")}</ul>` : `<p>${t("widget.json 沒問題，組件跑起來也沒有錯誤。")}</p>`}</div>
    ${foot(probs.length ? (ui.mode === "api" ? `<button class="btn quiet" data-a="sheetClose">${t("關閉")}</button><button class="btn primary" data-a="fix">${t("讓 AI 修正")}</button>`
      : `<button class="btn quiet" data-a="sheetClose">${t("關閉")}</button><button class="btn primary" data-a="copyFix">${t("複製修正用的提示詞")}</button>`) : `<button class="btn primary" data-a="sheetClose">${t("好")}</button>`)}`);
  document.querySelectorAll("#sheet [data-a=fix], #sheet [data-a=copyFix]").forEach((b) => b.addEventListener("click", closeSheet));
}

function sheetFile(r) {
  openSheet(`<div class="sheet-head"><h2 class="num">${esc(r.path)}</h2></div>
    <div class="sheet-body"><pre class="src">${esc(r.text)}</pre></div>
    ${foot(`<button class="btn primary" data-a="sheetClose">${t("關閉")}</button>`)}`, true);
}

/** Deleting a draft (the open one, or one from a list), once asked. */
function sheetDelete(x) {
  const box = openSheet(`<div class="sheet-head"><h2>${t("刪除「{name}」？", { name: esc(x.name) })}</h2></div>
    <div class="sheet-body"><p>${t(x.installed ? "草稿和它的所有版本、對話都會刪掉。桌面上的組件不受影響。" : "草稿和它的所有版本、對話都會刪掉，不能復原。")}</p></div>
    ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="del">${t("刪除")}</button>`)}`);
  box.querySelector("[data-s=del]").onclick = () => {
    closeSheet();
    if (S.draft && S.draft.id === x.id) built = null;
    api("ws.delete", { id: x.id }).then(() => toast(t("已刪除「{name}」", { name: x.name })));
  };
}

function sheetAiMissing() {
  openSheet(`<div class="sheet-head"><h2>${t("先設定 AI 服務")}</h2></div>
    <div class="sheet-body"><p>${t("API 模式要你自己的 AI 服務帳號：在「控制中心 → 設定 → AI 工坊」選服務商、填 key。key 加密存在這台電腦上，只有 FullWidget 用它向你選的服務發請求。")}</p>
      <p>${t("不想填 key 的話，用免費模式：複製提示詞到任何 AI 聊天，再把回覆貼回來。")}</p></div>
    ${foot(`<button class="btn quiet" data-a="sheetClose">${t("用免費模式")}</button><button class="btn primary" data-a="settings">${t("去設定")}</button>`)}`);
  document.querySelector("#sheet [data-a=sheetClose]").addEventListener("click", () => { ui.mode = "free"; remember(); render(); });
}

async function install(confirmed) {
  let r;
  try { r = await call("ws.install", { confirmed }); } catch (e) { return toast(e.message); }
  if (r && r.ask) {
    const box = openSheet(`<div class="sheet-head"><h2>${t(r.update ? "更新「{name}」" : "把「{name}」放上桌面", { name: esc(r.name) })}</h2>
        <div class="meta">${t(r.update ? "它要的權限比上次多了，看一下再更新。" : "它算你自己寫的組件。")}</div></div>
      <div class="sheet-body">${r.permissions.length ? `<p>${t("它可以：")}</p><ul class="perms">${r.permissions.map((p) => `<li class="${r.fresh.includes(p) || risky(p) ? "warn" : ""}">${esc(permName(p))}${r.fresh.includes(p) ? ` <span class="tag warn">${t("新")}</span>` : ""}</li>`).join("")}</ul>${r.permissions.some(risky)
          ? `<p class="fine warn-text">${t("有些權限能動到你的電腦或網上的資料。放上桌面前，先看過它的程式碼。")}</p>` : ""}`
        : `<p>${t("它不需要任何權限：只顯示自己的內容，不能連網，也讀不到你電腦上的資訊。")}</p>`}</div>
      ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="ok">${t(r.update ? "更新" : "放上桌面")}</button>`)}`);
    box.querySelector("[data-s=ok]").onclick = () => { closeSheet(); install(true); };
    return;
  }
  if (r) toast(r.desk ? t("「{name}」放進了「{desk}」，回到控制中心看看", { name: r.name, desk: r.desk })
    : r.update ? t("桌面上的「{name}」已更新", { name: r.name }) : t("「{name}」放上桌面了", { name: r.name }));
}

async function sheetSubmit() {
  const gh = (() => { try { return localStorage.getItem("gh") || ""; } catch { return ""; } })();
  const box = openSheet(`<div class="sheet-head"><h2>${t("投稿到 FullWidget 市場")}</h2>
      <div class="meta">${t("投稿要一個 GitHub 帳號：匯出 .fwz，照投稿說明開一個 pull request。")}</div></div>
    <div class="sheet-body">
      <label class="lab" for="gh">${t("你的 GitHub 帳號")}</label>
      <input class="field wide" id="gh" value="${esc(gh)}" placeholder="octocat" spellcheck="false" autocomplete="off">
      <p id="gh-id" class="num" style="font-size:12.5px"></p>
      <h3 style="font-size:12px;color:var(--muted);margin:14px 0 4px">${t("照市場的規則檢查")}</h3>
      <ul class="rules-list" id="gh-rules"></ul>
    </div>
    ${foot(`<button class="btn quiet" data-s="guide">${t("投稿說明")}</button><button class="btn primary" data-s="export">${t("匯出 .fwz…")}</button>`)}`);
  const check = async () => {
    const v = $("gh").value.trim();
    try { localStorage.setItem("gh", v); } catch { }
    const r = await call("ws.marketCheck", { github: v }).catch((x) => ({ refused: [x.message], asked: [] }));
    $("gh-id").textContent = r.id ? t("上市場的 id：{id}", { id: r.id }) : "";
    $("gh-rules").innerHTML = (r.refused.map((x) => `<li class="no">✗ <span>${esc(x)}</span></li>`).join("") + r.asked.map((x) => `<li class="ask">⚠ <span>${esc(x)}</span></li>`).join(""))
      || `<li class="ok">✓ <span>${t("沒有會被退的地方")}</span></li>`;
  };
  $("gh").addEventListener("input", () => { clearTimeout(check.t); check.t = setTimeout(check, 300); });
  check();
  box.querySelector("[data-s=guide]").onclick = () => api("ws.contributing");
  box.querySelector("[data-s=export]").onclick = async () => {
    const r = await api("ws.export", { github: $("gh").value.trim() }).catch(() => null);
    if (r) { closeSheet(); toast(t("已匯出到「{name}」", { name: r.name })); }
  };
}

window.addEventListener("resize", () => { placeMarks(); });
setTimeout(() => document.body.classList.remove("enter"), 900);
