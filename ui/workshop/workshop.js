"use strict";
/* FullWidget AI workshop (Windows/WorkshopWindow.cs). The host sends "state" on every change and
   events as things happen; the widget itself runs in a window the host lays over #stage. The same
   page is the workshop by hand (?hand=1, hand.js): no AI, a code editor and a desk to arrange.
   Both design themes from scratch too (theme.js). */

// the bridge to FullWidget; now and then it comes a moment after the page starts (see connect below)
let host = window.chrome && window.chrome.webview;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

let S = null;          // the host's state
let seq = 0;
const pending = new Map();
/** The workshop by hand (手搓工坊): this page without the AI (hand.js). */
const HAND = /[?&]hand=1\b/.test(location.search);
const STORE = HAND ? "hs" : "ws";
const ui = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
ui.tab ||= "props";
ui.mode ||= "free";
ui.what = ["desk", "theme"].includes(ui.what) ? ui.what : "widget"; // the start page: make a widget, arrange the whole desk, or design a theme
const remember = () => { try { localStorage.setItem(STORE, JSON.stringify({ tab: ui.tab, mode: ui.mode, what: ui.what, backdrop: ui.backdrop })); } catch { } };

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
let D = null;          // the desk the AI is arranging (App.DeskAi.cs), while there is one
let view = "start";    // with no draft open: the start page, or "desk" (the desk being arranged)
let wall = {};         // the picture of the desk's screen: { key, src }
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
      case "state": {
        const first = !S, relang = !!S && S.lang !== d.lang;
        S = d;
        LANG = S.lang || "zh-TW";
        // another language: everything drawn again in it (what's typed on the start page stays)
        if (relang) { const keep = $("start-text") ? $("start-text").value : ""; built = null; if (!S.draft && !(view === "desk" && D) && view !== "hdesk") showStart(keep); }
        render();
        if (first && !HAND) deskNow();
        if (first && HAND) handFirst();
        break;
      }
      case "startHand": handStart(d && d.what); break;
      case "taken": toast(t("這個草稿在另一個工坊裏打開了")); break;
      case "start": if (d && d.request) { ui.what = "widget"; view = "start"; showStart(d.request); } break;
      case "startDesk": ui.what = "desk"; remember(); view = D ? "desk" : "start"; built = null; render(); break;
      case "desk": takeDesk(d); break;
      case "deskProgress": if (D && D.token === d.token && D.busy) { D.chars = d.chars; renderDeskWriting(); } break;
      case "deskAction": if (HAND) handDeskAction(d); else if (d === "apply") applyDesk(); break;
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

const KIND = { start: "開始", ai: "AI", paste: "貼上的回覆", edit: "屬性面板", fix: "自動修正", restore: "回到舊版本", hand: "手寫" };
const permName = (p) => p === "system" ? t("系統資訊") : p === "notify" ? t("通知") : p === "audio" ? t("音量") : p === "media" ? t("媒體播放")
  : p === "shell.open" ? t("打開網址") : p === "shell.launch" ? t("打開程式") : p === "shell.run" ? t("執行命令")
  : p.startsWith("network:") ? (p.slice(8) === "*" ? t("連到任何網站") : t("連網 {host}", { host: p.slice(8) })) : p.startsWith("plugin:") ? t("插件 {name}", { name: p.slice(7) }) : p;
/** Permissions that reach this PC or anything on the web: said plainly before they're allowed. */
const risky = (p) => p === "shell.run" || p === "shell.launch" || p === "network:*" || (p.startsWith("plugin:") && !p.startsWith("plugin:fullwidget."));
const time = (ms) => new Intl.DateTimeFormat(LANG === "en" ? "en" : LANG, { hour: "2-digit", minute: "2-digit" }).format(ms);
const kb = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);

let toastTimer = 0;
/** A line at the bottom for a moment; with an action (a button), a little longer. */
function toast(text, action, fn) {
  const box = $("toast");
  box.textContent = text;
  if (action) {
    const b = document.createElement("button");
    b.className = "btn small";
    b.textContent = action;
    b.onclick = () => { box.classList.remove("show"); fn(); };
    box.append(b);
  }
  box.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => box.classList.remove("show"), action ? 7000 : 2800);
}

/** Dialogs and menus go over the widget's window: it steps aside while they're open. */
let coverOn = false;
function cover(on) { if (on !== coverOn) { coverOn = on; call("ws.cover", { on }).catch(() => {}); } }

/** Puts each segmented control's block under its chosen button. The pages draw a control anew when it
    changes, so where its block was is kept here, by what its buttons do: a new block slides on from
    there, and one drawn in the middle of a slide carries on with it. */
const marks = new Map(); // → { on, x, w, from, anim }
const MARK_MS = 300, MARK_EASE = "cubic-bezier(0.22, 1, 0.36, 1)"; // --slide
function placeMarks() {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.querySelectorAll(".seg").forEach((s) => {
    const mark = s.querySelector(".seg-mark");
    if (!mark) return;
    const on = s.querySelector("button.on"), what = (b) => JSON.stringify({ ...b.dataset });
    const key = [...s.querySelectorAll("button")].map(what).join(), was = marks.get(key);
    mark.style.opacity = on ? "1" : "0";
    if (!on) { marks.delete(key); return; }
    const x = on.offsetLeft, w = on.offsetWidth;
    if (!w) return; // not shown yet
    mark.style.width = w + "px";
    mark.style.transform = `translateX(${x}px)`;
    const now = { on: what(on), x, w, mark };
    marks.set(key, now);
    if (!was || still) return;
    // how far the last slide has come: null once it's over
    const done = was.anim ? was.anim.effect.getComputedTiming().progress : null;
    const slide = (from, at) => {
      const anim = mark.animate([{ transform: `translateX(${from.x}px)`, width: from.w + "px" }, { transform: `translateX(${x}px)`, width: w + "px" }], { duration: MARK_MS, easing: MARK_EASE });
      anim.currentTime = at;
      Object.assign(now, { from, anim });
    };
    if (was.on === now.on) {
      if (done === null) return; // the same choice: in its place, a wider window or other words included
      if (was.mark === mark) { Object.assign(now, { from: was.from, anim: was.anim }); return; }
      slide(was.from, was.anim.currentTime);
      return;
    }
    slide(done === null ? { x: was.x, w: was.w } : { x: was.from.x + (was.x - was.from.x) * done, w: was.from.w + (was.w - was.from.w) * done }, 0);
    // the words change colour as the block passes, not before it gets there
    const left = [...s.querySelectorAll("button")].find((b) => what(b) === was.on);
    const muted = getComputedStyle(s).getPropertyValue("--muted"), ink = getComputedStyle(s).getPropertyValue("--accent-ink");
    on.animate([{ color: muted }, { color: ink }], { duration: 150, easing: "ease-out" });
    if (left) left.animate([{ color: ink }, { color: muted }], { duration: 150, easing: "ease-out" });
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
  document.title = t(HAND ? "FullWidget 手搓工坊" : "FullWidget AI 工坊");
  const d = S.draft;
  if (HAND && !d) return handRender();
  const desk = !d && view === "desk" && !!D;
  $("d-name").textContent = d ? d.name : desk ? (D.plan ? D.plan.name : t("排整個桌面")) : t("AI 工坊");
  $("mode").hidden = HAND;
  $("b-submit").hidden = $("b-install").hidden = false;
  if (!HAND) setHtml($("mode"), `<span class="seg-mark"></span>${[["free", "免費模式"], ["api", "API 模式"]].map(([v, l]) =>
    `<button data-a="mode" data-v="${v}" class="${ui.mode === v ? "on" : ""}" title="${esc(t(v === "free" ? "複製提示詞到任何 AI 聊天，再把回覆貼回來" : "FullWidget 直接問你選的 AI 服務，會自己修正錯誤"))}">${t(l)}</button>`).join("")}`);
  // not while the AI answers: its answer goes on top of the version it started from
  $("b-undo").disabled = !d || !d.canUndo || asking;
  $("b-redo").disabled = !d || !d.canRedo || asking;
  for (const [b, w] of [["b-undo", "復原"], ["b-redo", "重做"]]) { $(b).title = t(w); $(b).setAttribute("aria-label", t(w)); }
  // the desk: no versions to step through; look at it over the screen, and apply it
  $("b-undo").hidden = $("b-redo").hidden = desk;
  const sub = $("b-submit"), ins = $("b-install"), save = $("b-save");
  // a theme: 保存 keeps it on the Themes page, 套用主題 puts it on the desktop
  const theme = !desk && (d ? isTheme(d) : ui.what === "theme");
  const saved = theme && !!d && d.theme.saved, worn = theme && !!d && d.theme.inUse;
  save.hidden = !theme;
  save.disabled = !d || saved;
  save.textContent = t(saved ? "已保存" : "保存");
  save.title = theme ? t(saved ? "「主題」頁裏的就是現在的樣子" : worn ? "存到「主題」頁；桌面正在用它，會一起更新" : "存到控制中心的「主題」頁，桌面不變") : "";
  if (desk) {
    sub.dataset.a = "deskLook";
    sub.textContent = t("在桌面上看看");
    sub.disabled = !D.plan || D.busy;
    ins.dataset.a = "deskApply";
    ins.textContent = t("套用");
    ins.disabled = !D.plan || D.busy || !D.plan.widgets.some((w) => w.installed);
  } else {
    sub.dataset.a = "submit";
    sub.textContent = t("投稿…");
    sub.disabled = !d;
    ins.dataset.a = "install";
    ins.textContent = theme ? t(worn ? "使用中" : "套用主題") : d && d.installed ? t("更新桌面上的") : t("放上桌面");
    ins.disabled = !d || worn;
  }
  if (!d) {
    if (desk) { if (built !== "desk") buildDesk(); renderDesk(); }
    else if (built !== "start") showStart(""); else renderRecent();
    placeMarks();
    return;
  }
  if (built !== d.id) build();
  if (HAND) renderEditor();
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
  if (HAND) return handShowStart();
  built = "start";
  const main = $("main");
  main.className = "start";
  const desk = ui.what === "desk";
  const what = `<div class="seg what" role="tablist"><span class="seg-mark"></span>${[["widget", "做一個組件"], ["desk", "排整個桌面"], ["theme", "設計主題"]].map(([v, l]) =>
    `<button role="tab" aria-selected="${ui.what === v}" data-a="what" data-v="${v}" class="${ui.what === v ? "on" : ""}">${t(l)}</button>`).join("")}</div>`;
  const next = `<span class="grow">${t(ui.mode === "api" ? "API 模式：FullWidget 直接問你設定的 AI 服務。" : "免費模式：下一步會產生提示詞，複製到 DeepSeek、千問或任何 AI 聊天裏。")}</span>`;
  // a desk being arranged: back to it, and where a widget made for it goes
  const back = D ? `<button class="back-desk" data-a="deskBack"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>${esc(t("回到正在排的「{name}」", { name: D.plan ? D.plan.name : t("桌面") }))}</button>` : "";
  const forDesk = !desk && D && D.plan && request ? `<p class="for-desk">${esc(t("做好、按「放上桌面」後，它會放進「{name}」，在 AI 排的位置。", { name: D.plan.name }))}</p>` : "";
  main.innerHTML = ui.what === "theme" ? themeStartAi(back + what, next, request) : desk ? `<div class="start-card">
      ${back}${what}
      <h1>${t("想要什麼樣的桌面？")}</h1>
      <p>${t("說一句話，AI 挑組件、填設定、選主題，FullWidget 看著你的桌布排好，不擋人臉。先在這裏和螢幕上看，滿意了再套用，存成新的佈局方案。")}</p>
      <textarea class="area" id="start-text" maxlength="600" placeholder="${esc(t("例如：寫論文用的桌面，暗色、簡潔"))}">${esc(request || "")}</textarea>
      <div class="examples">${DESK_EXAMPLES.map((x) => `<button class="chip" data-a="example">${esc(t(x))}</button>`).join("")}</div>
      <div class="go">${next}<button class="btn primary" data-a="desk">${t("排桌面")}</button></div>
    </div>` : `<div class="start-card">
      ${back}${what}
      <h1>${t("想做一個什麼樣的組件？")}</h1>
      <p>${t("用一般的話描述就好：顯示什麼、怎麼互動、要不要連網。AI 寫好後會在這裏跑起來，可以接著改。")}</p>
      <textarea class="area" id="start-text" placeholder="${esc(t("例如：一個喝水提醒，每小時提醒一次，點一下記一杯，顯示今天喝了幾杯"))}">${esc(request || "")}</textarea>
      ${forDesk}
      <div class="examples">${WIDGET_EXAMPLES.map((x) => `<button class="chip" data-a="example">${esc(t(x))}</button>`).join("")}</div>
      <div class="go">${next}<button class="btn primary" data-a="new">${t("開始")}</button></div>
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
  const mine = S.drafts.filter((x) => isTheme(x) === (ui.what === "theme"));
  box.innerHTML = mine.length ? `<h3 class="lab" style="margin:10px 0 0;font-size:12px;color:var(--muted)">${t("之前的草稿")}</h3><div class="recent">${mine.map((x) =>
    `<div class="recent-row"><button data-a="open" data-id="${x.id}"><span>${esc(x.name)}${x.installed ? ` <span class="tag">${t(isTheme(x) ? "在主題頁" : "在桌面上")}</span>` : ""}</span><small>${esc(new Date(x.updated).toLocaleDateString(LANG))}</small></button>${delBtn(x)}</div>`).join("")}</div>` : "";
}

/** The three columns, built once per draft; their parts are filled in as things change. */
function build() {
  built = S.draft.id;
  picked = null; picking = false; writing = null; logLines = []; compareSel.clear(); comparing = null;
  const main = $("main");
  main.className = HAND ? "hand" : "";
  main.innerHTML = `
    ${HAND ? `<section class="col code" id="code"></section>` : `<section class="col chat"><div class="msgs scroll" id="msgs"></div><div class="composer" id="composer"></div></section>`}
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
  let html = d.chat.length ? "" : isTheme(d) ? themeHello(d) : `<div class="hello">${d.from ? t("這是「{name}」的副本：改它不會動到原來的組件，原組件之後的更新也不會跟過來。", { name: esc(d.fromName) }) + "<br><br>" : ""}${t(d.fresh
    ? "<b>說說你想要什麼。</b>中間是組件現在的樣子（FullWidget 的範本），AI 寫好後會換成你要的。"
    : "<b>想改哪裏？</b>直接說，或者按「選取」點組件裏的一個地方：顏色、大小、間距在右邊直接改，不用問 AI。")}</div>`;
  for (const m of d.chat) {
    const acts = m.role === "note" && m === d.chat[d.chat.length - 1] && S.problems && S.problems.length
      ? `<div class="acts">${ui.mode === "api" ? `<button class="btn small" data-a="fix">${t("讓 AI 修正")}</button>` : `<button class="btn small" data-a="copyFix">${t("複製修正用的提示詞")}</button><button class="btn small quiet" data-a="paste">${t("貼上回覆…")}</button>`}</div>` : "";
    const meta = m.version || m.tokens ? `<div class="meta">${m.version ? `<span>${t("版本 {n}", { n: m.version })}</span>` : ""}${m.tokens ? `<span class="num">${m.tokens} tokens</span>` : ""}<span>${time(m.time)}</span></div>` : "";
    html += `<div class="msg ${m.role}">${esc(m.text)}${meta}${acts}</div>`;
  }
  fillMsgs(box, html);
  // while the AI writes, one more at the end, drawn by renderWriting
  const w = box.querySelector("#writing");
  if (writing && !w) box.insertAdjacentHTML("beforeend", `<div class="msg ai writing" id="writing"></div>`);
  else if (!writing && w) w.remove();
  if (writing) { if (w) box.append(w); renderWriting(); }
  if (atEnd || writing) box.scrollTop = box.scrollHeight;
}

/** The messages: only what's new is added (and rises); the rest stays as it is. */
function fillMsgs(box, html) {
  const had = box.__html || "";
  if (html === had) return;
  box.querySelector("#writing")?.remove();
  if (had && html.startsWith(had) && box.childElementCount) box.insertAdjacentHTML("beforeend", html.slice(had.length));
  else box.innerHTML = html;
  box.__html = html;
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
  const html = `<textarea class="area" id="ask" placeholder="${esc(t(isTheme(S.draft) ? (S.draft.fresh ? "描述你想要的主題…" : "想改什麼？例如：底色暖一點、數字用等寬字體") : S.draft.fresh ? "描述你想要的組件…" : "想改什麼？例如：字大一點、加一個設定可以選城市"))}">${esc(keep)}</textarea>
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
  if (isTheme(S.draft)) return renderThemeStage(bar, status);
  bar.innerHTML = `<button class="tool${picking ? " on" : ""}" data-a="pick" title="${esc(t(HAND ? "點組件裏的一個地方，在右邊改它的顏色、字和間距。拖一個框選一塊，按住 Ctrl 多選。" : "點組件裏的一個地方，在右邊改它，或告訴 AI 改它。拖一個框選一塊，按住 Ctrl 多選。"))}">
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
  const d = S.draft, theme = isTheme(d);
  if (theme ? ui.tab === "props" || ui.tab === "widget" || (HAND && ui.tab === "files") : ui.tab === "style") ui.tab = theme ? "style" : "props";
  if (HAND && ui.tab === "files") ui.tab = "widget";
  if (!HAND && ui.tab === "widget") ui.tab = "files";
  // another tab or draft: what setHtml put there last is gone
  const here = d.id + " " + ui.tab;
  if (pane.__here !== here) { pane.__here = here; pane.__html = null; }
  tabs.innerHTML = (theme ? [["style", "樣式"], ["versions", "版本"], ...(HAND ? [] : [["files", "檔案"]])] : HAND ? [["props", "屬性"], ["widget", "組件"], ["versions", "版本"]] : [["props", "屬性"], ["versions", "版本"], ["files", "檔案"]]).map(([k, l]) => `<button data-a="tab" data-v="${k}" class="${ui.tab === k ? "on" : ""}">${t(l)}${k === "versions" ? ` <span class="num" style="color:var(--faint);font-size:12px">${d.versions.length}</span>` : ""}</button>`).join("");
  if (ui.tab === "versions") {
    pane.innerHTML = `<div class="versions">${d.versions.map((v) => `<label class="ver${v.n === d.current ? " on" : v.n > d.current ? " after" : ""}">
        <input type="checkbox" data-a="cmp" data-n="${v.n}"${compareSel.has(v.n) ? " checked" : ""} aria-label="${esc(t("選來比較"))}">
        <span style="min-width:0"><b>${t("版本 {n}", { n: v.n })}</b> · ${esc(t(theme && v.kind === "edit" ? "樣式頁" : KIND[v.kind] || v.kind))}<small title="${esc(v.note || "")}">${esc(theme && v.kind === "edit" ? themeNote(v.note) : v.note || "")}</small></span>
        <span style="text-align:right"><span class="when">${time(v.time)}</span><br>${v.n === d.current ? `<span class="tag">${t("現在")}</span>` : `<button class="link" data-a="restore" data-n="${v.n}">${t("回到這版")}</button>`}</span>
      </label>`).join("")}</div>
      <div class="row-btns">${comparing ? `<button class="btn small" data-a="compareEnd">${t("結束比較")}</button>` : `<button class="btn small" data-a="compare"${compareSel.size === 2 ? "" : " disabled"}>${t("並排比較選中的兩個")}</button>`}</div>
      <p class="fine">${t(theme ? (HAND ? "打字停下來一會兒、按 Ctrl+S、在樣式頁改，都存成一個版本。回到舊版本後再改，後面的版本就不要了。" : "每次 AI 改、貼上回覆或在樣式頁改，都存成一個版本。回到舊版本後再改，後面的版本就不要了。") : HAND ? "打字停下來一會兒、按 Ctrl+S、在屬性面板或組件頁改，都存成一個版本。回到舊版本後再改，後面的版本就不要了。" : "每次 AI 改、貼上回覆或在屬性面板改，都存成一個版本。回到舊版本後再改，後面的版本就不要了。")}</p>`;
    return;
  }
  if (ui.tab === "style") { renderStyleTab(pane); return; }
  if (ui.tab === "widget") { renderWidgetTab(pane); return; }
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
    ${HAND ? "" : `<div class="ask-box">
      <p>${t(api ? "告訴 AI 這一塊要怎麼改，它會拿到這個元素和它的 CSS。只改顏色、大小的話，用下面的屬性就好。" : "寫下這一塊要怎麼改，複製的提示詞會附上這個元素和它的 CSS。只改顏色、大小的話，用下面的屬性就好。")}</p>
      <textarea class="area" id="ask-here" placeholder="${esc(t("例如：點這裏時切換成華氏"))}"></textarea>
      <div style="display:flex;justify-content:flex-end;gap:8px">${api ? `<button class="btn small primary" data-a="askHere"${S.ai.ready && !asking ? "" : " disabled"}>${t("送出")}</button>` : `<button class="btn small primary" data-a="copyHere">${t("複製提示詞")}</button>`}</div>
    </div>`}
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
  if (keep && $("ask-here")) $("ask-here").value = keep;
  if (typing && $("ask-here")) $("ask-here").focus();
  placeMarks();
}

const SHADOWS = { none: "none", soft: "0 2px 8px rgba(0, 0, 0, 0.18)", strong: "0 6px 20px rgba(0, 0, 0, 0.35)" };
function shadowKind(v) { if (!v || v === "none") return "none"; const blur = parseFloat(String(v).split(/\s+/).find((x, i, a) => i === 2 || (a.length > 3 && i === 3)) || 0); return blur > 12 ? "strong" : "soft"; }

// ───────────────────────── 排整個桌面 (App.DeskAi.cs) ─────────────────────────
// One sentence, a whole desk: the AI picks widgets, their settings and a theme, FullWidget lays them
// out on the screen around the wallpaper's faces. Here: the conversation on the left, the plan drawn
// over a picture of the screen in the middle, what's in it on the right.

const REGION_NAMES = { "top-left": "左上", top: "上面中間", "top-right": "右上", left: "左邊中間", center: "正中間", right: "右邊中間",
  "bottom-left": "左下", bottom: "下面中間", "bottom-right": "右下" };
const regionName = (r) => t(REGION_NAMES[r] || r);
const LOOK_NAMES = { accentColor: "強調色", background: "卡片顏色", textColor: "文字顏色", backgroundOpacity: "卡片不透明度", fontScale: "字的大小",
  radius: "圓角", padding: "內距", style: "樣式", shadow: "陰影" };
const list = (items) => items.join(t("、"));
const swatch = (c) => `<span class="swatch-dot" style="background:${esc(c)}"></span><span class="num">${esc(c)}</span>`;
/** A widget's icon; without one, the first letter of its name. */
const tile = (w) => `<span class="tile">${w.icon ? `<img src="${esc(w.icon)}" alt="">` : `<span class="letter">${esc([...String(w.name || "?").trim()][0] || "?")}</span>`}</span>`;

/** The wallpaper in a sentence: where it's calm, where faces are. */
function wallWords(w) {
  if (!w || w.none) return t(w && w.file ? "讀不懂這張桌布，AI 照一般的習慣排。" : "桌布是純色、幻燈片或 Windows 聚焦，沒有圖片可看；AI 照一般的習慣排。");
  const parts = [];
  if (w.calm.length >= 5) parts.push(t("大部分地方比較空"));
  else if (w.calm.length) parts.push(t("{list}比較空", { list: list(w.calm.map(regionName)) }));
  if (w.busy.length) parts.push(t("{list}比較熱鬧", { list: list(w.busy.map(regionName)) }));
  if (w.faces && w.faces.length) parts.push(t("{list}有人臉，那裏不放組件", { list: list(w.faces.map(regionName)) }));
  else if (w.facesChecked) parts.push(t("沒有人臉"));
  else parts.push(t("這台電腦不能找人臉"));
  return t("桌布：") + parts.join(t("；")) + t("。");
}

/** The go there is, if any (the page started again). */
function deskNow() {
  call("ws.deskNow").then((r) => { if (r && !D) { D = r; if (!S.draft) view = "desk"; built = null; render(); } }).catch(() => {});
}

/** "排桌面" on the start page: a new go (the wallpaper is looked at), then the sentence is asked, or its prompt copied. */
async function startDesk(text) {
  text = (text || "").trim();
  if (!text) { $("start-text")?.focus(); return; }
  if (ui.mode === "api" && !S.ai.ready) return sheetAiMissing();
  const btn = document.querySelector("[data-a=desk]");
  if (btn) btn.disabled = true;
  let r;
  try { r = await call("ws.deskStart", {}); }
  catch (e) { if (btn) btn.disabled = false; return toast(t("沒有成功：{msg}", { msg: e.message })); }
  D = r;
  view = "desk";
  built = null;
  render();
  if (ui.mode === "api") deskAsk(text); else deskCopy(text);
}

/** What the host says about the go (after each change): what's waiting here stays. */
function takeDesk(info) {
  if (!info || !D || D.token !== info.token) return;
  const keep = { said: D.said, copied: D.copied, problem: D.problem, installing: D.installing };
  D = { ...info, ...keep };
  // asked and answered: the sentence is in the plan's now
  if (!D.busy && D.said && !D.error) D.said = null;
  render();
}

function closeDesk() {
  if (!D) return;
  call("ws.deskClose", { token: D.token }).catch(() => {});
  D = null;
}

function deskAsk(text) {
  text = String(text || "").trim();
  if (!D || D.busy) return;
  if (!text) { $("desk-ask")?.focus(); return; }
  if (!S.ai.ready) return sheetAiMissing();
  const token = D.token;
  Object.assign(D, { busy: true, chars: 0, said: text, problem: null, error: null, copied: null });
  if ($("desk-ask")) $("desk-ask").value = "";
  render();
  call("ws.deskAsk", { token, text })
    .then((r) => takeDesk(r))
    .catch((e) => {
      if (!D || D.token !== token) return;
      // not asked: the sentence back in the box, to try again
      Object.assign(D, { busy: false, said: null, problem: e.message });
      render();
      const box = $("desk-ask");
      if (box && !box.value) box.value = text;
    });
}

async function deskCopy(text) {
  text = String(text || "").trim();
  if (!D) return;
  if (!text) { $("desk-ask")?.focus(); return; }
  try {
    const r = await call("ws.deskCopy", { token: D.token, text });
    Object.assign(D, { copied: text, copiedChars: r.chars, problem: null });
    if ($("desk-ask")) $("desk-ask").value = "";
    render();
    toast(t("提示詞已複製（{n} 字），貼到 DeepSeek、千問或任何 AI 聊天裏，再把回覆貼回來", { n: r.chars }));
  } catch (e) { toast(t("沒有成功：{msg}", { msg: e.message })); }
}

function sheetDeskPaste() {
  if (!D) return;
  const box = openSheet(`<div class="sheet-head"><h2>${t("貼上 AI 的回覆")}</h2><div class="meta">${t("整段回覆貼進來就好，FullWidget 會找出裏面的方案。")}</div></div>
    <div class="sheet-body"><textarea class="area" id="paste-text" autofocus placeholder="${esc(t("在 AI 聊天裏全選回覆、複製，貼在這裏"))}"></textarea></div>
    ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="paste">${t("讀取回覆")}</button>`)}`, true);
  box.querySelector("[data-s=paste]").onclick = async (ev) => {
    const text = $("paste-text").value;
    if (!text.trim()) return $("paste-text").focus();
    ev.target.disabled = true;
    try {
      const r = await call("ws.deskPaste", { token: D.token, text });
      closeSheet();
      D.copied = null;
      D.problem = null;
      takeDesk(r);
    } catch (x) { ev.target.disabled = false; toast(x.message); }
  };
}

function deskScreen(screen) {
  if (!D) return;
  call("ws.deskScreen", { token: D.token, screen }).then(takeDesk).catch((e) => toast(e.message));
}

function deskInstall() {
  if (!D) return;
  const d = D;
  d.installing = true;
  renderDesk();
  call("ws.deskInstall", { token: d.token, screen: d.screen })
    .then((r) => {
      if (r.failed.length) toast(t("沒裝上：{list}", { list: list(r.failed) }));
      else if (r.installed.length) toast(t("已安裝 {n} 個組件", { n: r.installed.length }));
    })
    .catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })))
    .finally(() => { if (D === d || (D && D.token === d.token)) { D.installing = false; render(); } });
}

/** Applied: a new layout, switched to; the desk as it was stays a layout to switch back to. */
async function applyDesk() {
  if (!D || !D.plan || D.busy) return;
  const token = D.token, screen = D.screen;
  let r;
  try { r = await call("ws.deskApply", { token, screen }); }
  catch (e) { return toast(t("沒有成功：{msg}", { msg: e.message })); }
  D = null;
  view = "start";
  ui.what = "desk";
  built = null;
  render();
  const extra = r.skipped ? t("（{n} 個沒裝的組件略過了）", { n: r.skipped }) : "";
  toast(t("已套用「{name}」{extra}", { name: r.name, extra }), t("切回原來的"), () => api("ws.deskUndo", { id: r.before }));
}

/** The three columns for the desk, built once; their parts are filled in as things change. */
function buildDesk() {
  built = "desk";
  wall = {};
  const main = $("main");
  main.className = "desk";
  main.innerHTML = `
    <section class="col chat"><div class="msgs scroll" id="msgs"></div><div class="composer" id="composer"></div></section>
    <section class="col stage-col">
      <div class="stage-bar" id="desk-bar"></div>
      <div id="desk-stage"><div class="screen" id="screen"><img class="wall" id="wall" alt="" hidden><div class="faces" id="faces"></div><div class="cards" id="cards"></div><div class="screen-hint" id="screen-hint"></div></div></div>
      <p class="screen-cap" id="screen-cap"></p>
    </section>
    <aside class="col side"><div class="side-head">${t("方案")}</div><div class="pane scroll" id="pane"></div></aside>`;
  new ResizeObserver(fitScreen).observe($("desk-stage"));
}

function renderDesk() {
  if (!D || !$("screen")) return;
  renderDeskChat();
  renderDeskComposer();
  renderDeskStage();
  renderDeskSide();
}

function renderDeskChat() {
  const box = $("msgs");
  const said = [D.request, ...(D.changes || [])].filter(Boolean);
  const pending = D.busy ? D.said : D.copied;
  let html = "";
  if (!said.length && !pending) html += `<div class="hello"><b>${t("說說想要什麼樣的桌面。")}</b>${t("AI 挑組件、填設定、選主題，FullWidget 看著你的桌布排好，不擋人臉。")}</div>`;
  for (const x of said) html += `<div class="msg user">${esc(x)}</div>`;
  if (D.plan && said.length) {
    const p = D.plan;
    const meta = [t("{n} 個組件", { n: p.widgets.length }), D.tokens ? `<span class="num">${D.tokens.toLocaleString()} tokens</span>` : ""].filter(Boolean).map((x) => `<span>${x}</span>`).join("");
    html += `<div class="msg ai"><b>${esc(p.name)}</b>${p.note ? "\n" + esc(p.note) : ""}<div class="meta">${meta}</div></div>`;
  }
  if (pending && pending !== said[said.length - 1]) html += `<div class="msg user">${esc(pending)}</div>`;
  if (D.copied && !D.busy) html += `<div class="msg note">${t("提示詞已複製：貼到任何 AI 聊天（DeepSeek、千問、Kimi……），再把 AI 回覆的整段貼回來。")}
    <div class="acts"><button class="btn small" data-a="deskPaste">${t("貼上回覆…")}</button><button class="btn small quiet" data-a="deskCopyAgain">${t("再複製一次")}</button></div></div>`;
  const problem = D.problem || (D.busy ? null : D.error);
  if (problem) html += `<div class="msg note">${esc(problem)}</div>`;
  fillMsgs(box, html);
  const w = $("writing");
  if (D.busy && !w) box.insertAdjacentHTML("beforeend", `<div class="msg ai writing" id="writing"></div>`);
  else if (!D.busy && w) w.remove();
  renderDeskWriting();
  box.scrollTop = box.scrollHeight;
}

/** While the AI arranges: how much it has written. */
function renderDeskWriting() {
  const el = $("writing");
  if (!el || !D) return;
  el.innerHTML = `<span class="dots">${t("AI 正在排")}</span>
    <div class="meta">${D.chars ? `<span class="num">${D.chars}</span><span>${t("個字")}</span>` : ""}<button class="link" data-a="deskStop">${t("停止")}</button></div>`;
}

function renderDeskComposer() {
  const box = $("composer");
  const ask = $("desk-ask");
  const keep = ask ? ask.value : "";
  const api = ui.mode === "api";
  const first = !D.plan;
  const html = `<textarea class="area" id="desk-ask" maxlength="600" placeholder="${esc(t(first ? "例如：寫論文用的桌面，暗色、簡潔" : "再說一句來改，例如：時鐘大一點、待辦放左邊"))}"${D.busy ? " disabled" : ""}>${esc(keep)}</textarea>
    <div class="row"><span class="hint">${api ? (S.ai.ready ? esc([S.ai.providerName && t(S.ai.providerName), S.ai.model].filter(Boolean).join(" · ")) : t("還沒設定 AI 服務")) : t("Ctrl+Enter 複製提示詞")}</span>
      ${api ? (D.busy ? `<button class="btn" data-a="deskStop">${t("停止")}</button>` : `<button class="btn primary" data-a="deskSend"${S.ai.ready ? "" : " disabled"}>${t(first ? "排桌面" : "改")}</button>`)
        : `<button class="btn quiet" data-a="deskPaste">${t("貼上回覆…")}</button><button class="btn primary" data-a="deskCopy">${t("複製提示詞")}</button>`}
    </div>`;
  const sig = html.replace(`>${esc(keep)}</textarea>`, "></textarea>");
  if (box.__sig === sig && ask) return;
  box.__sig = sig;
  const focused = document.activeElement === ask, at = ask ? [ask.selectionStart, ask.selectionEnd] : null;
  box.innerHTML = html;
  if (focused && !D.busy) { const a = $("desk-ask"); a.focus(); a.setSelectionRange(at[0], at[1]); }
}

/** The screen, drawn small: its wallpaper as Windows shows it, the faces in it, and the plan's widgets where they'd go. */
function renderDeskStage() {
  const screens = D.screens || [];
  setHtml($("desk-bar"), `<span class="bar-title">${esc(screens.length > 1 ? t("放到哪個螢幕") : t("你的螢幕"))}</span>
    ${screens.length > 1 ? `<select class="select" data-a="deskScreen" title="${esc(t("螢幕"))}">${screens.map((s) =>
      `<option value="${esc(s.id)}"${s.id === D.screen ? " selected" : ""}>${esc(s.name)} · ${s.width} × ${s.height}${s.scale !== 100 ? ` · ${s.scale}%` : ""}</option>`).join("")}</select>` : ""}
    <span class="grow"></span>
    ${D.plan && D.plan.crowded ? `<span class="tag warn">${t("{n} 個疊在一起", { n: D.plan.crowded })}</span>` : ""}`);
  const screen = $("screen");
  screen.classList.toggle("busy", !!D.busy);
  screen.classList.toggle("bare", !D.plan);
  // the picture: asked for once per screen
  const key = D.token + "|" + D.screen;
  const img = $("wall");
  if (wall.key !== key) {
    wall = { key, src: null };
    img.hidden = true;
    call("ws.deskWall", { token: D.token }).then((src) => { if (wall.key === key && src) { wall.src = src; img.src = src; img.hidden = false; } }).catch(() => {});
  }
  const A = D.area || { w: 1920, h: 1040 };
  const pct = (v, of) => `${(v / of * 100).toFixed(3)}%`;
  const box = (r) => `left:${pct(r.x, A.w)};top:${pct(r.y, A.h)};width:${pct(r.w, A.w)};height:${pct(r.h, A.h)}`;
  setHtml($("faces"), ((D.wall && D.wall.boxes) || []).map((f) => `<span class="face" style="${box(f)}"><i>${t("人臉")}</i></span>`).join(""));
  const cards = D.plan ? D.plan.widgets.map((w, i) => `<div class="card${w.installed ? "" : w.can ? " market" : " gone"}" data-i="${i}" style="${box(w)};animation-delay:${i * 45}ms">
      ${tile(w)}<span class="cname">${esc(w.name)}</span>${w.installed ? "" : `<span class="cstate">${t(w.can ? "市場" : "找不到")}</span>`}</div>`).join("") : "";
  if (setHtml($("cards"), cards)) fitScreen();
  setHtml($("screen-hint"), D.plan ? "" : D.busy ? `<span class="dots">${t("AI 正在排")}</span>` : t("說一句話，AI 排好的樣子會先畫在這裏"));
  const accent = D.wall && D.wall.accent ? ` <span class="nb">${t("建議的強調色")} ${swatch(D.wall.accent)}</span>` : "";
  setHtml($("screen-cap"), esc(wallWords(D.wall)) + accent);
}

/** The screen as big as the stage lets it be, keeping its shape; small cards show only their icon. */
function fitScreen() {
  const st = $("desk-stage"), screen = $("screen");
  if (!st || !screen || !D) return;
  const A = D.area || { w: 1920, h: 1040 };
  const k = Math.min((st.clientWidth - 48) / A.w, (st.clientHeight - 32) / A.h);
  if (!(k > 0)) return;
  screen.style.width = Math.round(A.w * k) + "px";
  screen.style.height = Math.round(A.h * k) + "px";
  // a card tall enough for its icon above its name stacks them; one too small for its name shows the icon only
  screen.querySelectorAll(".card").forEach((c) => {
    const w = c.offsetWidth, h = c.offsetHeight, tall = h >= 56;
    c.classList.toggle("tall", tall);
    c.classList.toggle("tiny", h < 30 || w < (tall ? 46 : 92));
  });
}

function renderDeskSide() {
  const pane = $("pane");
  // a model that sees gets the picture instead of what FullWidget made of it
  const sent = ui.mode === "api" && D.ai.picture ? t("會送給 AI：你說的話、可用的組件和主題、螢幕大小。")
    : t("會送給 AI：你說的話、可用的組件和主題、螢幕大小、桌布分析的結果（哪裏空、哪裏有人臉）。");
  // a model that sees gets the wallpaper and places the widgets itself; one that could, when screenshots are off, is said so
  const picture = ui.mode !== "api" ? t("桌布本身不會送出去。")
    : D.ai.picture ? t("這個模型能看圖：會附上一張縮小的桌布，讓它自己決定每個組件放哪裏（設定 → AI 工坊可以關掉）。")
    : t("桌布本身不會送出去。") + (D.ai.sees ? t("這個模型看得懂圖：在設定 → AI 工坊打開「附上截圖」，它就能看著縮小的桌布，自己決定每個組件放哪裏。") : "");
  const p = D.plan;
  if (!p) {
    setHtml(pane, `<div class="none">${t("AI 排好後，這裏列出它挑的組件、主題，還有它想要、但還沒有的組件。")}</div>
      <p class="fine">${sent}${picture}</p>`);
    return;
  }
  const can = p.widgets.filter((w) => !w.installed && w.can);
  const rows = p.widgets.map((w, i) => {
    const state = w.installed ? `<span class="pstate ok">${t("已安裝")}</span>` : w.can ? `<span class="pstate">${t("市場")}</span>` : `<span class="pstate off">${t("找不到")}</span>`;
    const perms = !w.installed && w.can ? `<small class="perms-line">${w.permissions.length ? t("需要：") + esc(list(w.permissions.map(permName))) : t("不需要任何權限")}</small>` : "";
    const where = w.own ? regionName(w.region)
      : w.region === w.asked ? regionName(w.region) : t("{now}（{asked}放不下）", { now: regionName(w.region), asked: regionName(w.asked) });
    const size = w.size === "l" ? t("大") : w.size === "s" ? t("小") : "";
    return `<li class="prow" data-i="${i}">${tile(w)}<div class="pname"><b>${esc(w.name)}</b><small>${esc(where)}${size ? " · " + esc(size) : ""}${w.settings ? " · " + t("{n} 項設定", { n: w.settings }) : ""}</small>${perms}</div>${state}</li>`;
  }).join("");
  const missing = p.missing.map((m) => {
    const btn = m.state === "made" ? `<span class="pstate ok">${esc(t("做好了：{name}", { name: m.made }))}</span>`
      : `<button class="btn small${m.state === "sent" ? " quiet" : ""}" data-a="deskMake" data-v="${esc(m.key)}">${t(m.state === "sent" ? "接著做" : "在工坊做")}</button>`;
    return `<li class="prow"><span class="tile"><span class="letter">＋</span></span><div class="pname wrap"><b>${esc(m.what)}</b>${m.region ? `<small>${esc(regionName(m.region))}</small>` : ""}</div>${btn}</li>`;
  }).join("");
  const look = Object.entries(p.look || {}).map(([k, v]) => {
    const name = t(LOOK_NAMES[k] || k);
    if (/color$/i.test(k) || k === "background") return `${name} ${swatch(v)}`;
    if (k === "fontScale" || k === "backgroundOpacity") return `${name} <span class="num">${Math.round(v * 100)}%</span>`;
    if (k === "style") return name + t(v === "frosted" ? "：毛玻璃" : "：透明");
    if (k === "shadow") return name + t(v ? "：開" : "：關");
    return `${name} <span class="num">${esc(v)}</span>`;
  });
  const own = p.own ? t("位置是 AI 看著螢幕自己排的，FullWidget 照著放，不改動。") : "";
  const th = p.theme;
  const themeLine = th ? esc(th.market ? t("主題「{name}」，套用時從 FullWidget 市場安裝", { name: th.name }) : t("主題「{name}」", { name: th.name })) : t("用你現在的主題");
  setHtml(pane, `<h3>${t("組件")} <span class="num">${p.widgets.length}</span></h3>
    <ul class="plist">${rows}</ul>
    ${own ? `<p class="fine">${esc(own)}</p>` : ""}
    ${can.length ? `<div class="pinstall"><button class="btn small primary" data-a="deskInstall"${D.installing ? " disabled" : ""}>${D.installing ? t("安裝中…") : t("安裝缺的 {n} 個組件", { n: can.length })}</button>
      <span>${t("照上面列出的權限安裝；不裝的話，套用時會略過它們。")}</span></div>` : ""}
    ${p.crowded ? `<p class="fine warn-text">${t("螢幕放不下全部，有 {n} 個組件疊在一起，套用後可以在排列模式裏挪開。", { n: p.crowded })}</p>` : ""}
    ${missing ? `<h3>${t("AI 想要、但還沒有的組件")}</h3><ul class="plist">${missing}</ul>
      <p class="fine">${t("在工坊做好、按「放上桌面」後，它會放進這個方案裏 AI 安排的位置。")}</p>` : ""}
    ${p.dropped && p.dropped.length ? `<p class="fine">${esc(t("AI 提到、但用不了的已經拿掉：{list}", { list: list(p.dropped) }))}</p>` : ""}
    <h3>${t("主題")}</h3>
    <p class="pline">${themeLine}${look.length ? `<span class="plook">${list(look)}</span>` : ""}</p>
    <p class="fine">${esc(t("套用會存成新的佈局方案並切過去；現在的桌面留在「{name}」，隨時可以切回來。", { name: D.before }))}</p>
    <p class="fine faint">${sent}${picture}</p>`);
}

// a widget on the screen and its row on the side light up together
for (const ev of ["mouseover", "mouseout"])
  document.addEventListener(ev, (e) => {
    const el = e.target.closest && e.target.closest("#cards .card, #pane .prow[data-i]");
    if (!el) return;
    const on = ev === "mouseover";
    document.querySelectorAll(`#cards .card[data-i="${el.dataset.i}"], #pane .prow[data-i="${el.dataset.i}"]`).forEach((x) => x.classList.toggle("hot", on));
  });

// ───────────────────────── doing things ─────────────────────────

async function setStyle(prop, value) {
  if (!picked) return;
  if (HAND) await handFlush(); // what's typed goes in first: the panel writes on top of it
  call("ws.style", { selector: picked.selector, prop, value })
    .then(() => toast(t("已寫回 {file}", { file: picked.file || "CSS" })))
    .catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })));
}

async function start(text) {
  text = (text || "").trim();
  if (!text) { $("start-text")?.focus(); return; }
  const r = await api("ws.new", { request: text, kind: ui.what === "theme" ? "theme" : undefined });
  if (!r) return;
  if (ui.mode === "api") { send(text); return; }
  await copyPrompt(text);
}

async function copyPrompt(text, kind, pointed) {
  const r = await api("ws.prompt", { request: text || "-", kind, pointed: !!pointed });
  if (r) toast(t("提示詞已複製（{n} 字），貼到 DeepSeek、千問或任何 AI 聊天裏，再把回覆貼回來", { n: r.chars }));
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
    case "desk": startDesk($("start-text").value); break;
    case "open": api("ws.open", { id: a.dataset.id }); break;
    case "drafts": toggleMenu(a); break;
    case "newDraft": case "newTheme": built = null; view = "start"; ui.what = act === "newTheme" ? "theme" : "widget"; remember(); if (HAND) handFlush().then(() => S.draft ? api("ws.closeDraft") : render()); else S.draft ? api("ws.closeDraft") : render(); break;
    case "deskBack": built = null; view = "desk"; S.draft ? api("ws.closeDraft") : render(); break;
    case "reportAi": closeMenu(); api("ws.report"); break;
    case "deskNew": closeDesk(); built = null; view = "start"; ui.what = "desk"; remember(); S.draft ? api("ws.closeDraft") : render(); break;
    case "deskSend": deskAsk($("desk-ask").value); break;
    case "deskCopy": deskCopy($("desk-ask") ? $("desk-ask").value : ""); break;
    case "deskCopyAgain": deskCopy(D && D.copied); break;
    case "deskPaste": sheetDeskPaste(); break;
    case "deskStop": if (D) call("ws.deskStop", { token: D.token }).catch(() => {}); break;
    case "deskLook": if (D && D.plan) api("ws.deskLook", { token: D.token, screen: D.screen }); break;
    case "deskApply": applyDesk(); break;
    case "deskInstall": deskInstall(); break;
    case "deskMake": if (D) api("ws.deskMake", { token: D.token, key: a.dataset.v }); break;
    case "undo": (HAND ? handFlush() : Promise.resolve()).then(() => api("ws.undo")); break;
    case "redo": (HAND ? handFlush() : Promise.resolve()).then(() => api("ws.redo")); break;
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
    case "restore": (HAND ? handFlush() : Promise.resolve()).then(() => api("ws.restore", { n: +a.dataset.n })); break;
    case "compare": { const [x, y] = [...compareSel].sort((p, q) => p - q); api("ws.compare", { a: x, b: y }); break; }
    case "compareEnd": compareSel.clear(); api("ws.compareEnd"); break;
    case "file": call("ws.file", { path: a.dataset.path }).then((r) => r && sheetFile(r)); break;
    case "folder": api("ws.folder"); break;
    case "delete": sheetDelete(S.draft); break;
    case "deleteDraft": { const x = S.drafts.find((y) => y.id === a.dataset.id); if (x) sheetDelete(x); break; }
    case "themeSave": (HAND ? handFlush() : Promise.resolve()).then(saveTheme); break;
    case "install": (HAND ? handFlush() : Promise.resolve()).then(() => install(false)); break;
    case "submit": sheetSubmit(); break;
    case "settings": closeSheet(); api("ws.settings"); break;
    case "sheetClose": closeSheet(); break;
  }
});

document.addEventListener("change", (e) => {
  const el = e.target;
  if (el.dataset.a === "theme") { api("ws.theme", { id: el.value }); return; }
  if (el.dataset.a === "deskScreen") { deskScreen(el.value); return; }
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
    if (e.target.id === "start-text") { e.preventDefault(); ui.what === "desk" ? startDesk(e.target.value) : start(e.target.value); }
    else if (e.target.id === "ask") { e.preventDefault(); ui.mode === "api" ? send(e.target.value) : copyPrompt(e.target.value); }
    else if (e.target.id === "ask-here") { e.preventDefault(); ui.mode === "api" ? send(e.target.value, true) : copyPrompt(e.target.value, null, true); }
    else if (e.target.id === "desk-ask") { e.preventDefault(); ui.mode === "api" ? deskAsk(e.target.value) : deskCopy(e.target.value); }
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
  const desk = HAND ? handMenuDesk() : D ? `<button data-a="deskBack" class="${!S.draft && view === "desk" ? "on" : ""}">${esc(t("排桌面：{name}", { name: D.plan ? D.plan.name : t("還沒排好") }))}<small>${t("正在排")}</small></button><hr>` : "";
  m.innerHTML = `${desk}${S.drafts.map((x) => `<div class="menu-row"><button data-a="open" data-id="${x.id}" class="${S.draft && S.draft.id === x.id ? "on" : ""}">${esc(x.name)}${isTheme(x) ? ` <span class="tag">${t("主題")}</span>` : ""}<small>${x.installed ? t(isTheme(x) ? "在主題頁" : "在桌面上") : esc(new Date(x.updated).toLocaleDateString(LANG))}</small></button>${delBtn(x)}</div>`).join("")}
    ${S.drafts.length ? "<hr>" : ""}${HAND ? `<button data-a="newDraft">＋ ${t("寫一個新的組件")}</button><button data-a="h-deskNew">＋ ${t("排一個新的桌面")}</button><button data-a="newTheme">＋ ${t("設計一個新的主題")}</button>`
      : `<button data-a="newDraft">＋ ${t("做一個新的組件")}</button><button data-a="deskNew">＋ ${t("排一個新的桌面")}</button><button data-a="newTheme">＋ ${t("設計一個新的主題")}</button><hr><button data-a="reportAi">${t("回報 AI 做出的不當內容…")}</button>`}`;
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
      <div class="meta">${t(isTheme(S.draft) ? "獨立的主題要自己把標準裏的值都設好。每次改完，FullWidget 會照標準看一遍：顏色看不看得清、線條有沒有設、有沒有連到外面。" : "每次改完，FullWidget 會看 widget.json，再讓組件跑三秒，收集它的錯誤。")}</div></div>
    <div class="sheet-body">${probs.length ? `<ul class="rules-list">${probs.map((p) => `<li class="no">✗ <span>${esc(p)}</span></li>`).join("")}</ul>` : `<p>${t(isTheme(S.draft) ? "標準裏的值都有了，字和線都看得清楚。" : "widget.json 沒問題，組件跑起來也沒有錯誤。")}</p>`}</div>
    ${foot(probs.length ? (HAND ? `<button class="btn primary" data-a="sheetClose">${t("好")}</button>` : ui.mode === "api" ? `<button class="btn quiet" data-a="sheetClose">${t("關閉")}</button><button class="btn primary" data-a="fix">${t("讓 AI 修正")}</button>`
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
    <div class="sheet-body"><p>${t(x.installed ? (isTheme(x) ? "草稿和它的所有版本、對話都會刪掉。主題頁裏的主題不受影響。" : "草稿和它的所有版本、對話都會刪掉。桌面上的組件不受影響。") : "草稿和它的所有版本、對話都會刪掉，不能復原。")}</p></div>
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
  if (isTheme(S.draft)) return installTheme();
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
  if (r && r.desk && D) {
    // made for the desk the AI is arranging: it went into the plan; back to it
    toast(t("「{name}」放進了「{desk}」", { name: r.name, desk: r.desk }));
    built = null;
    view = "desk";
    api("ws.closeDraft");
    return;
  }
  if (r) toast(r.update ? t("桌面上的「{name}」已更新", { name: r.name }) : t("「{name}」放上桌面了", { name: r.name }));
}

async function sheetSubmit() {
  const theme = isTheme(S.draft);
  if (HAND) await handFlush();
  const gh = (() => { try { return localStorage.getItem("gh") || ""; } catch { return ""; } })();
  const box = openSheet(`<div class="sheet-head"><h2>${t("投稿到 FullWidget 市場")}</h2>
      <div class="meta">${t(theme ? "投稿要一個 GitHub 帳號：匯出 .fwtheme，照投稿說明開一個 pull request。" : "投稿要一個 GitHub 帳號：匯出 .fwz，照投稿說明開一個 pull request。")}</div></div>
    <div class="sheet-body">
      <label class="lab" for="gh">${t("你的 GitHub 帳號")}</label>
      <input class="field wide" id="gh" value="${esc(gh)}" placeholder="octocat" spellcheck="false" autocomplete="off">
      <p id="gh-id" class="num" style="font-size:12.5px"></p>
      <h3 style="font-size:12px;color:var(--muted);margin:14px 0 4px">${t("照市場的規則檢查")}</h3>
      <ul class="rules-list" id="gh-rules"></ul>
    </div>
    ${foot(`<button class="btn quiet" data-s="guide">${t("投稿說明")}</button><button class="btn primary" data-s="export">${t(theme ? "匯出 .fwtheme…" : "匯出 .fwz…")}</button>`)}`);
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
