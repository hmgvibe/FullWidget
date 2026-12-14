"use strict";
/* The workshop by hand (手搓工坊, App.Handshop.cs): workshop.js with ?hand=1, no AI. A widget is
   written in the code editor on the left: each pause in the typing goes into its folder and the
   preview beside it loads again, and a longer pause (or Ctrl+S) keeps it as a version; the property
   panel and the 組件 tab change it without code. A desk is arranged by dragging the installed widgets
   onto the screen drawn small (stage.html, in a frame of its own host, where they run as they would),
   then looked at over the real screen and applied as a new layout. The desktop isn't touched until then. */

const STAGE = "https://stage.fullwidget.local";
// between widgets and from the screen's edges, as arrange mode lines them up (設定 → 組件間距)
const gap = () => (A && Number.isFinite(A.gap) ? A.gap : 12);

// ───────────────────────── the start ─────────────────────────

/** The first state: what the screen looks like and which layouts there are, for the start page. */
function handFirst() { refreshStart(); }

/** The screen and its layouts read again; the start page on 排一個桌面 shows them. */
function refreshStart() {
  loadScreen().then(() => { if (!S.draft && view !== "hdesk" && built === "start" && ui.what === "desk") handShowStart(); }).catch(() => {});
}

/** From FullWidget: the start page ("widget"), or arranging the desk ("desk"). */
function handStart(what) {
  if (what === "desk") { ui.what = "desk"; remember(); handOpenDesk(); return; }
  ui.what = what === "theme" ? "theme" : "widget"; remember();
  view = "start"; built = null;
  render();
}

/** No draft open: the top bar and what's under it (the start page, or the desk being arranged). */
function handRender() {
  const deskView = view === "hdesk";
  $("mode").hidden = true;
  $("d-name").textContent = deskView ? (H.name || t("我排的桌面")) : t("手搓工坊");
  $("b-undo").hidden = $("b-redo").hidden = true;
  const sub = $("b-submit"), ins = $("b-install");
  sub.hidden = ins.hidden = !deskView;
  $("b-save").hidden = true;
  if (deskView) {
    sub.dataset.a = "h-look"; sub.textContent = t("在桌面上看看"); sub.disabled = !H.cards.length;
    ins.dataset.a = "h-apply"; ins.textContent = t("套用"); ins.disabled = !H.cards.length;
    if (built !== "hdesk") buildHandDesk();
    renderHandDesk();
  } else if (built !== "start") handShowStart();
  else renderRecent();
  placeMarks();
}

function handShowStart() {
  built = "start";
  view = "start";
  const main = $("main");
  main.className = "start";
  const desk = ui.what === "desk";
  const what = `<div class="seg what" role="tablist"><span class="seg-mark"></span>${[["widget", "寫一個組件"], ["desk", "排一個桌面"], ["theme", "設計主題"]].map(([v, l]) =>
    `<button role="tab" aria-selected="${ui.what === v}" data-a="what" data-v="${v}" class="${ui.what === v ? "on" : ""}">${t(l)}</button>`).join("")}</div>`;
  if (desk) {
    const going = H.cards.length ? `<button class="h-choice main" data-a="h-continue">${ICON.go}<span><b>${esc(t("接著排「{name}」", { name: H.name }))}</b><small>${esc(t("{n} 個組件，上次排到這裏", { n: H.cards.length }))}</small></span></button>` : "";
    const now = A && A.layouts.find((l) => l.now);
    const others = A ? A.layouts.filter((l) => !l.now) : [];
    main.innerHTML = `<div class="start-card">
        ${what}
        <h1>${t("排一個桌面")}</h1>
        <p>${t("把組件拖到螢幕的縮圖上排好，它們就在那裏照常跑起來；真實的桌面不會動。排好了可以先蓋在螢幕上看看，滿意再套用，存成新的佈局方案，隨時切回原來的。")}</p>
        <div class="h-choices">
          ${going}
          <button class="h-choice" data-a="h-blank">${ICON.blank}<span><b>${t("從空白開始")}</b><small>${t("一個組件都沒有，從左邊的組件庫拖進來")}</small></span></button>
          <button class="h-choice" data-a="h-from" data-v="">${ICON.copy}<span><b>${t("從現在的桌面開始")}</b><small>${esc(now ? t("照「{name}」的組件、位置和設定，改出一套新的", { name: now.name }) : t("照現在桌面上的組件、位置和設定，改出一套新的"))}</small></span></button>
          ${others.map((l) => `<button class="h-choice" data-a="h-from" data-v="${esc(l.id)}">${ICON.layout}<span><b>${esc(t("從「{name}」開始", { name: l.name }))}</b><small>${t("另一個佈局方案")}</small></span></button>`).join("")}
        </div>
      </div>`;
  } else if (ui.what === "theme") {
    main.innerHTML = themeStartHand(what);
    renderRecent();
    $("hand-name").focus();
  } else {
    main.innerHTML = `<div class="start-card">
        ${what}
        <h1>${t("寫一個組件")}</h1>
        <p>${t("從 FullWidget 的範本開始：左邊寫 HTML、CSS 和 JavaScript，中間馬上跑起來。顏色、大小和間距可以點選了在右邊直接調，不用寫程式。")}</p>
        <div class="go"><input class="field grow-field" id="hand-name" maxlength="40" placeholder="${esc(t("組件的名字，例如：喝水提醒"))}"><button class="btn primary" data-a="h-new">${t("開始寫")}</button></div>
        <p class="fine-start">${t("草稿和 AI 工坊共用：AI 做的組件也可以在這裏接著手寫。")}</p>
        <div id="recent-box"></div>
      </div>`;
    renderRecent();
    $("hand-name").focus();
  }
  placeMarks();
}

const ICON = {
  go: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>`,
  blank: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="12" rx="2"/><path d="M9 20h6"/></svg>`,
  copy: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="12" rx="2"/><rect x="13" y="7.5" width="5" height="3" rx="0.8"/><rect x="13" y="12" width="5" height="2.5" rx="0.8"/><path d="M9 20h6"/></svg>`,
  layout: `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="4" width="12" height="9" rx="1.6"/><path d="M8.5 16.5v.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-7A1.5 1.5 0 0 0 19 8.5h-.5"/></svg>`,
};

/** The drafts menu: the desk being arranged, at the top. */
function handMenuDesk() {
  return H.cards.length ? `<button data-a="h-continue" class="${!S.draft && view === "hdesk" ? "on" : ""}">${esc(t("排桌面：{name}", { name: H.name }))}<small>${t("{n} 個組件", { n: H.cards.length })}</small></button><hr>` : "";
}

async function newHandDraft() {
  const name = ($("hand-name")?.value || "").trim();
  const b = document.querySelector("[data-a=h-new]");
  if (b) b.disabled = true;
  try { await call(ui.what === "theme" ? "ws.newTheme" : "ws.newHand", { name }); }
  catch (e) { toast(t("沒有成功：{msg}", { msg: e.message })); if (b) b.disabled = false; }
}

// ───────────────────────── the code editor ─────────────────────────

/** The draft in the editor: its files as the editor has them, the one open, what's typed but not
    yet written, and the version the files were read at. */
const E = { draft: null, files: {}, open: null, current: 0, dirty: new Map(), busy: null, writeTimer: 0, commitTimer: 0, loading: null, saved: false };

/** The file a draft starts from: the widget's page, or a theme's CSS. */
const entryOf = (d) => (isTheme(d) ? "theme.css" : d.widget ? d.widget.entry : "index.html");

const langOf = (p) => /\.html?$/i.test(p) || /\.svg$/i.test(p) ? "html" : /\.css$/i.test(p) ? "css" : /\.m?js$/i.test(p) ? "js" : /\.json$/i.test(p) ? "json" : "text";

/** The files in the order they're worked on: the page, its styles, its script, widget.json, the rest. */
function fileOrder(paths, entry) {
  const rank = (p) => p === entry ? 0 : /\.css$/i.test(p) ? 1 : /\.m?js$/i.test(p) ? 2 : p === "widget.json" || p === "theme.json" ? 3 : /\.html?$/i.test(p) ? 4 : 5;
  return [...paths].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

function renderEditor() {
  const box = $("code");
  if (!box || !S.draft) return;
  const d = S.draft;
  if (E.draft !== d.id || !$("code-ta")) {
    clearTimeout(E.writeTimer); clearTimeout(E.commitTimer);
    Object.assign(E, { draft: d.id, files: {}, open: null, current: d.current, dirty: new Map(), busy: null, loading: null, saved: false });
    UNDO.clear();
    box.innerHTML = `<div class="ftabs" id="ftabs" role="tablist"></div>
      <div class="editor"><pre class="gutter" id="gutter" aria-hidden="true"></pre>
        <div class="ed"><pre class="hl" id="hl" aria-hidden="true"></pre><textarea id="code-ta" spellcheck="false" wrap="off" autocomplete="off" autocapitalize="off" aria-label="${esc(t("程式碼"))}"></textarea></div></div>
      <div class="ed-status" id="ed-status"></div>`;
    const ta = $("code-ta");
    ta.addEventListener("beforeinput", onBeforeInput);
    ta.addEventListener("compositionstart", () => beforeChange(ta, "ime"));
    ta.addEventListener("input", onType);
    ta.addEventListener("scroll", syncScroll);
    ta.addEventListener("keydown", onEditorKey);
    for (const ev of ["click", "keyup", "select"]) ta.addEventListener(ev, renderEdStatus);
    loadFiles(true);
    return;
  }
  // another version is in the folder (undo, a version brought back, the property panel): read it
  if (d.current !== E.current && !E.loading) loadFiles(false);
  renderFileTabs();
  renderEdStatus();
}

/** The files as they are in the folder now; the ones being typed in stay as they are. */
function loadFiles(first) {
  const id = E.draft;
  if (!first && (E.dirty.size || E.busy)) { E.again = true; return; }
  E.loading = call("ws.files").then((r) => {
    if (E.draft !== id) return;
    E.current = r.current;
    const entry = entryOf(S.draft);
    // changed in the folder meanwhile: that file's undo steps no longer fit it
    for (const [p, text] of Object.entries(r.files)) if (!E.dirty.has(p)) { if (E.files[p] !== text) UNDO.delete(p); E.files[p] = text; }
    for (const p of Object.keys(E.files)) if (!(p in r.files) && !E.dirty.has(p)) delete E.files[p];
    if (!E.open || !(E.open in E.files)) E.open = fileOrder(Object.keys(E.files), entry)[0] || null;
    const ta = $("code-ta");
    if (ta && E.open && ta.value !== E.files[E.open] && !E.dirty.has(E.open)) {
      const at = [ta.selectionStart, ta.selectionEnd], top = ta.scrollTop;
      ta.value = E.files[E.open];
      if (first) ta.setSelectionRange(0, 0);
      else { ta.setSelectionRange(Math.min(at[0], ta.value.length), Math.min(at[1], ta.value.length)); ta.scrollTop = top; }
      paint();
    }
    renderFileTabs();
    renderEdStatus();
  }).catch(() => {}).finally(() => { if (E.draft === id) E.loading = null; });
}

function renderFileTabs() {
  const box = $("ftabs");
  if (!box || !S.draft) return;
  const entry = entryOf(S.draft);
  const paths = fileOrder(Object.keys(E.files), entry);
  setHtml(box, paths.map((p) => {
    const fixed = p === "widget.json" || p === entry || (isTheme(S.draft) && p === "theme.json");
    return `<span class="ftab${p === E.open ? " on" : ""}${E.dirty.has(p) ? " dirty" : ""}"><button role="tab" aria-selected="${p === E.open}" data-a="h-file" data-path="${esc(p)}">${esc(p)}</button>${fixed ? "" : `<button class="x" data-a="h-rmfile" data-path="${esc(p)}" title="${esc(t("刪除 {file}", { file: p }))}" aria-label="${esc(t("刪除 {file}", { file: p }))}">×</button>`}</span>`;
  }).join("") + `<button class="ftab-add" data-a="h-addfile" title="${esc(t("新檔案"))}" aria-label="${esc(t("新檔案"))}">＋</button>`);
}

function openFile(p) {
  if (!(p in E.files) || p === E.open) return;
  const ta = $("code-ta");
  E.open = p;
  ta.value = E.files[p];
  ta.setSelectionRange(0, 0);
  ta.scrollTop = 0; ta.scrollLeft = 0;
  paint();
  renderFileTabs();
  renderEdStatus();
  ta.focus();
}

/** The highlighted copy behind the box and the line numbers beside it. */
function paint() {
  const ta = $("code-ta"), hl = $("hl"), g = $("gutter");
  if (!ta) return;
  hl.innerHTML = highlight(ta.value, langOf(E.open || "")) + "\n";
  const lines = ta.value.split("\n").length;
  if (g.__n !== lines) { g.__n = lines; g.textContent = Array.from({ length: lines }, (_, i) => i + 1).join("\n"); }
  syncScroll();
}
function syncScroll() {
  const ta = $("code-ta"), hl = $("hl"), g = $("gutter");
  if (!ta) return;
  hl.scrollTop = ta.scrollTop; hl.scrollLeft = ta.scrollLeft;
  g.scrollTop = ta.scrollTop;
}

function onType() {
  const ta = $("code-ta");
  if (!E.open) return;
  E.files[E.open] = ta.value;
  E.dirty.set(E.open, ta.value);
  afterChange(ta);
  E.saved = false;
  paint();
  renderFileTabs();
  renderEdStatus();
  clearTimeout(E.writeTimer);
  clearTimeout(E.commitTimer);
  E.writeTimer = setTimeout(flushWrite, 450);
}

/** What's typed into the folder (the preview loads it again), then a version once the user pauses longer. */
async function flushWrite() {
  clearTimeout(E.writeTimer);
  while (E.busy) await E.busy;
  if (!E.dirty.size) return;
  const id = E.draft, items = [...E.dirty];
  E.dirty.clear();
  E.busy = (async () => {
    for (const [path, text] of items) {
      try { await call("ws.write", { path, text }); }
      catch (e) { toast(t("沒有寫進去：{msg}", { msg: e.message })); }
    }
  })();
  await E.busy;
  E.busy = null;
  if (E.draft !== id) return;
  renderFileTabs();
  renderEdStatus();
  clearTimeout(E.commitTimer);
  E.commitTimer = setTimeout(() => commitNow(false), 2500);
  if (E.again) { E.again = false; loadFiles(false); }
}

/** The typing so far as a version ("手寫"); said when asked for (Ctrl+S). */
async function commitNow(say) {
  clearTimeout(E.commitTimer);
  await flushWrite();
  clearTimeout(E.commitTimer);
  const id = E.draft;
  try {
    const r = await call("ws.commit");
    if (E.draft !== id) return;
    if (r && r.current) E.current = r.current;
    E.saved = true;
    renderEdStatus();
    if (say) toast(t("已存成版本 {n}", { n: E.current }));
  } catch (e) { toast(t("沒有成功：{msg}", { msg: e.message })); }
}

/** Before anything else changes the files (the property panel, undo, putting it on the desktop):
    what's typed goes in first. The host makes it a version. */
async function handFlush() {
  if (!E.draft) return;
  await flushWrite();
  clearTimeout(E.commitTimer);
}

function renderEdStatus() {
  const el = $("ed-status"), ta = $("code-ta");
  if (!el || !ta) return;
  const before = ta.value.slice(0, ta.selectionStart);
  const line = before.split("\n").length, col = before.length - before.lastIndexOf("\n");
  const state = E.dirty.size || E.busy ? t("寫入中…") : E.saved ? t("已存成版本 {n}", { n: E.current }) : t("已寫入，預覽是最新的");
  setHtml(el, `<span class="num">${esc(E.open || "")}</span><span class="num">${t("第 {line} 行，第 {col} 欄", { line, col })}</span><span class="grow"></span><span>${esc(state)}</span><span class="faint">${t("Ctrl+S 存成版本")}</span>`);
}

/** Tab indents (Shift+Tab takes it back), Enter keeps the line's indent and adds one after an
    opening bracket, Ctrl+S keeps a version. Typed with insertText so Ctrl+Z still undoes it. */
function onEditorKey(e) {
  const ta = e.target;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") { e.preventDefault(); commitNow(true); return; }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === "z" || e.key.toLowerCase() === "y")) {
    e.preventDefault();
    undoStep(ta, e.key.toLowerCase() === "y" || e.shiftKey);
    return;
  }
  const v = ta.value, s = ta.selectionStart, en = ta.selectionEnd;
  if (e.key === "Tab") {
    e.preventDefault();
    const ls = v.lastIndexOf("\n", s - 1) + 1;
    if (s === en && !e.shiftKey) { insert("  "); return; }
    // the lines the selection touches, one step in or out
    const le = v.indexOf("\n", en - (en > s && v[en - 1] === "\n" ? 1 : 0));
    const end = le < 0 ? v.length : le;
    const block = v.slice(ls, end);
    const next = block.split("\n").map((l) => e.shiftKey ? l.replace(/^ {1,2}|^\t/, "") : "  " + l).join("\n");
    beforeChange(ta, "cmd");
    ta.setSelectionRange(ls, end);
    insert(next, false);
    ta.setSelectionRange(ls, ls + next.length);
    return;
  }
  if (e.key === "Enter" && !e.ctrlKey && !e.altKey && !e.metaKey && !e.isComposing) {
    const ls = v.lastIndexOf("\n", s - 1) + 1;
    const indent = (v.slice(ls, s).match(/^[ \t]*/) || [""])[0];
    const prev = v.slice(ls, s).trimEnd();
    const opens = /[{[(]$/.test(prev) || /<([a-zA-Z][\w-]*)(\s[^<>]*)?>$/.test(prev) && !/<(br|hr|img|input|meta|link|source|area|base|col|embed|wbr)\b/i.test(prev.slice(prev.lastIndexOf("<")));
    const closes = /^\s*([}\])]|<\/)/.test(v.slice(en));
    e.preventDefault();
    if (opens && closes) {
      insert("\n" + indent + "  " + "\n" + indent);
      const at = s + 1 + indent.length + 2;
      ta.setSelectionRange(at, at);
      afterChange(ta);
    } else insert("\n" + indent + (opens ? "  " : ""));
  }
}

/** Typed for the user (an indent, a new line): a step of its own (step: false when the caller
 *  took it already). */
function insert(text, step = true) {
  const ta = $("code-ta");
  if (step) beforeChange(ta, "cmd");
  E.inserting = true;
  try { document.execCommand("insertText", false, text); } finally { E.inserting = false; }
}

// ── undo ──
// The colours behind the text are drawn again at every key, and Chromium ends its typing step at
// any change to the page: its own Ctrl+Z took back one character at a time. So the editor keeps
// its own steps, per file: a run of typing is one, a run of deleting another, the spaces and new
// lines between words one more; a pause, a click elsewhere in the text or an indent starts anew.

const UNDO = new Map(); // path → { back: [], fwd: [], kind, at, end }

function undoOf(path) {
  let u = UNDO.get(path);
  if (!u) UNDO.set(path, (u = { back: [], fwd: [], kind: "", at: 0, end: -1 }));
  return u;
}

/** Before a change: what's there now is a step back, unless the change carries on the one before. */
function beforeChange(ta, kind) {
  if (!E.open || !ta) return;
  const u = undoOf(E.open), now = Date.now();
  const goesOn = kind !== "cmd" && kind === u.kind && now - u.at < 2000
    && ta.selectionStart === ta.selectionEnd && ta.selectionEnd === u.end;
  if (!goesOn) {
    u.back.push({ value: ta.value, s: ta.selectionStart, e: ta.selectionEnd });
    if (u.back.length > 300) u.back.shift();
  }
  u.fwd = [];
  u.kind = kind;
  u.at = now;
}

/** After a change: where the typing goes on from. */
function afterChange(ta) {
  const u = E.open && UNDO.get(E.open);
  if (u) { u.end = ta.selectionEnd; u.at = Date.now(); }
}

function onBeforeInput(e) {
  const ta = e.target;
  if (e.inputType === "historyUndo" || e.inputType === "historyRedo") { e.preventDefault(); undoStep(ta, e.inputType === "historyRedo"); return; }
  // a step already (insert), or the input method's, taken when it started
  if (E.inserting || e.inputType === "insertCompositionText") return;
  const kind = e.inputType.startsWith("delete") ? "delete"
    : /^\s+$/.test(e.data || "") || e.inputType === "insertLineBreak" || e.inputType === "insertParagraph" ? "space"
    : e.inputType === "insertFromPaste" || e.inputType === "insertFromDrop" ? "cmd" : "type";
  beforeChange(ta, kind);
}

/** One step back, or forward again. */
function undoStep(ta, forward) {
  if (!E.open) return;
  const u = undoOf(E.open);
  const from = forward ? u.fwd : u.back, to = forward ? u.back : u.fwd;
  const s = from.pop();
  if (!s) return;
  to.push({ value: ta.value, s: ta.selectionStart, e: ta.selectionEnd });
  ta.value = s.value;
  ta.setSelectionRange(s.s, s.e);
  u.kind = "";
  u.end = -1;
  onType();
  renderEdStatus();
}

// ── highlighting: a few colours, enough to read by ──

const KEYWORDS = new Set("const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this null undefined true false delete void yield static get set super".split(" "));
const JS_RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\[\s\S])*`)|\b(0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\b|([A-Za-z_$][\w$]*)(\s*\()?/g;
const CSS_RE = /(\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|(@[\w-]+)|(#[\da-fA-F]{3,8}\b)|(--[\w-]+)|([\w-]+)(?=\s*:[^;{}]*[;}])|(-?\d*\.?\d+(?:px|em|rem|%|s|ms|deg|vh|vw|vmin|vmax|fr|ch)?)|([^{};\s][^{};]*?)(?=\s*\{)/g;
const JSON_RE = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*")(\s*:)?|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|\b(true|false|null)\b/g;
const TAG_RE = /(<!--[\s\S]*?-->)|(<\/?)([a-zA-Z][\w:-]*)((?:\s+[^\s>"'=/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*)(\s*\/?>)?/g;
const ATTR_RE = /([^\s>"'=/]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s>"']+))?/g;

const h = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const span = (cls, s) => `<span class="t-${cls}">${h(s)}</span>`;

/** Text between the matches as it is, the matches in their colour. */
function paintWith(re, text, each) {
  let out = "", at = 0;
  re.lastIndex = 0;
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue;
    out += h(text.slice(at, m.index)) + each(m);
    at = m.index + m[0].length;
  }
  return out + h(text.slice(at));
}

function highlight(text, lang) {
  if (text.length > 300000) return h(text);
  if (lang === "js") return paintWith(JS_RE, text, (m) => m[1] ? span("c", m[1]) : m[2] ? span("s", m[2]) : m[3] ? span("n", m[3])
    : KEYWORDS.has(m[4]) ? span("k", m[4]) + h(m[5] || "") : m[5] ? span("f", m[4]) + h(m[5]) : h(m[4]));
  if (lang === "css") return paintWith(CSS_RE, text, (m) => m[1] ? span("c", m[1]) : m[2] ? span("s", m[2]) : m[3] ? span("k", m[3])
    : m[4] ? span("n", m[4]) : m[5] ? span("v", m[5]) : m[6] ? span("p", m[6]) : m[7] ? span("n", m[7]) : span("l", m[8]));
  if (lang === "json") return paintWith(JSON_RE, text, (m) => m[1] ? span("c", m[1]) : m[2] ? span(m[3] ? "p" : "s", m[2]) + h(m[3] || "") : m[4] ? span("n", m[4]) : span("k", m[5]));
  if (lang === "html") {
    // what's inside <style> and <script> in their own colours
    let out = "", at = 0;
    for (const m of text.matchAll(/(<(style|script)\b[^>]*>)([\s\S]*?)(<\/\2\s*>)/gi)) {
      out += tags(text.slice(at, m.index)) + tags(m[1]) + highlight(m[3], m[2].toLowerCase() === "style" ? "css" : "js") + tags(m[4]);
      at = m.index + m[0].length;
    }
    return out + tags(text.slice(at));
  }
  return h(text);
}
function tags(text) {
  return paintWith(TAG_RE, text, (m) => m[1] ? span("c", m[1])
    : h(m[2]) + span("t", m[3]) + paintWith(ATTR_RE, m[4] || "", (a) => span("a", a[1]) + (a[2] ? h(a[2]) + span("s", a[3]) : "")) + h(m[5] || ""));
}

// ── files ──

function sheetAddFile() {
  const box = openSheet(`<div class="sheet-head"><h2>${t("新檔案")}</h2><div class="meta">${t(isTheme(S.draft) ? "例如 parts.css；放進子資料夾就寫 img/paper.svg。字體和照片用「打開資料夾」放進去。" : "例如 chart.js、theme.css；放進子資料夾就寫 img/logo.svg。")}</div></div>
    <div class="sheet-body"><input class="field wide num" id="new-file" autofocus spellcheck="false" autocomplete="off" placeholder="${isTheme(S.draft) ? "parts.css" : "chart.js"}"></div>
    ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="add">${t("新增")}</button>`, t(isTheme(S.draft) ? "記得在 theme.css 裏引用它。" : "記得在 index.html 裏引用它。"))}`);
  const go = async () => {
    const path = $("new-file").value.trim();
    if (!path) return $("new-file").focus();
    await handFlush();
    try {
      const r = await call("ws.addFile", { path });
      closeSheet();
      E.files[path] = "";
      E.current = r.current;
      renderFileTabs();
      openFile(path);
    } catch (x) { toast(x.message); }
  };
  box.querySelector("[data-s=add]").onclick = go;
  $("new-file").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } });
}

function sheetRemoveFile(path) {
  const box = openSheet(`<div class="sheet-head"><h2>${t("刪除 {file}？", { file: esc(path) })}</h2></div>
    <div class="sheet-body"><p>${t("刪掉的檔案還在之前的版本裏，可以回到那個版本拿回來。")}</p></div>
    ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="del">${t("刪除")}</button>`)}`);
  box.querySelector("[data-s=del]").onclick = async () => {
    closeSheet();
    await handFlush();
    try {
      await call("ws.removeFile", { path });
      delete E.files[path];
      E.dirty.delete(path);
      if (E.open === path) { E.open = null; const first = fileOrder(Object.keys(E.files), entryOf(S.draft))[0]; if (first) { E.open = "\u0000"; openFile(first); } }
      renderFileTabs();
    } catch (x) { toast(x.message); }
  };
}

// ── the 組件 tab: widget.json without writing JSON ──

function renderWidgetTab(pane) {
  const d = S.draft, w = d.widget;
  // a field being typed in isn't drawn over
  if (pane.contains(document.activeElement) && document.activeElement.dataset.h) return;
  if (!w) {
    setHtml(pane, `<div class="none">${t("widget.json 讀不懂：在左邊改好它，這裏才能用。")}</div>`);
    return;
  }
  const n = (k, v) => `<input class="field short num" type="number" min="32" max="4000" step="1" data-h="${k}" value="${esc(Math.round(v))}" aria-label="${esc(k)}">`;
  setHtml(pane, `<h3>${t("組件")}</h3>
    <div class="prop"><span>${t("名稱")}</span><div class="ctl"><input class="field" data-h="name" maxlength="40" value="${esc(w.name)}"></div></div>
    <div class="prop"><span>${t("說明")}</span><div class="ctl"><input class="field" data-h="about" maxlength="200" value="${esc(w.about)}" placeholder="${esc(t("這個組件做什麼"))}"></div></div>
    <h3>${t("大小")}</h3>
    <div class="prop"><span>${t("預設")}</span><div class="ctl">${n("width", w.width)}<small class="x">×</small>${n("height", w.height)}<small class="unit">px</small></div></div>
    <div class="prop"><span>${t("可以調大小")}</span><div class="ctl"><div class="seg"><span class="seg-mark"></span>${[["yes", "可以"], ["no", "不行"]].map(([v, l]) =>
      `<button data-a="h-resizable" data-v="${v}" class="${(v === "yes") === w.resizable ? "on" : ""}">${t(l)}</button>`).join("")}</div></div></div>
    ${w.resizable ? `<div class="prop"><span>${t("最小")}</span><div class="ctl">${n("minWidth", w.minWidth)}<small class="x">×</small>${n("minHeight", w.minHeight)}<small class="unit">px</small></div></div>
    <div class="prop"><span>${t("最大")}</span><div class="ctl">${n("maxWidth", w.maxWidth)}<small class="x">×</small>${n("maxHeight", w.maxHeight)}<small class="unit">px</small></div></div>` : ""}
    <p class="fine">${t("放上桌面時是預設大小；可以調大小的話，在桌面上能拉到最小和最大之間。改這裏會寫進 widget.json。")}</p>
    <h3>${t("檔案")}</h3>
    <p class="fine">${t("{size}，id：{id}", { size: kb(d.bytes), id: `<span class="num">${esc(d.widgetId)}</span>` })}</p>
    <div class="row-btns"><button class="btn small" data-a="folder">${t("打開資料夾")}</button><button class="btn small quiet danger" data-a="delete">${t("刪除這個草稿")}</button></div>
    <p class="fine">${t("也可以用你自己的編輯器改資料夾裏的檔案，改完按預覽上方的重新載入。")}</p>`);
  placeMarks();
}

async function setManifest(p) {
  await handFlush();
  try { await call("ws.manifest", p); toast(t("已寫進 widget.json")); }
  catch (e) { toast(t("沒有成功：{msg}", { msg: e.message })); renderSide(); }
}

// ───────────────────────── arranging a desk ─────────────────────────

/** The desk being arranged, kept in this page between visits: its name, the screen, the theme
    ({ id, tweaks, page } — tweaks and their page when it came from a desktop with them) and its
    cards ({ key, widget, x, y, w, h } in DIP from the work area's corner, and the settings,
    look and CSS the widget had when it came from a desktop). */
let H = loadDesk();
let A = null;       // the screen: { screens, screen, area, picture, before, layouts }
let LIB = null;     // the installed widgets
let THEMES = null;  // the themes, each with the stage's form of it
let stageReady = false;
let fitInfo = { k: 0.4, ox: 0, oy: 0 };

function blankDesk() { return { name: t("我排的桌面"), screen: A ? A.screen : null, theme: S ? { id: S.theme } : null, cards: [], sel: null }; }
function loadDesk() {
  try { const d = JSON.parse(localStorage.getItem("hs-desk")); if (d && Array.isArray(d.cards)) return d; } catch { }
  return { name: "", screen: null, theme: null, cards: [], sel: null };
}
let saveTimer = 0;
function saveDesk() { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem("hs-desk", JSON.stringify(H)); } catch { } }, 250); }
const newKey = () => Math.random().toString(36).slice(2, 10);
const libOf = (id) => (LIB || []).find((w) => w.id === id);
const cardOf = (key) => H.cards.find((c) => c.key === key);

async function loadScreen(screen) {
  const r = await call("ws.handScreen", { screen: screen || H.screen });
  A = { ...r.info, picture: r.picture };
  return A;
}

function handOpenDesk() {
  if (!H.name) H.name = t("我排的桌面");
  if (!H.theme && S) H.theme = { id: S.theme };
  view = "hdesk";
  built = null;
  if (S.draft) { handFlush().then(() => api("ws.closeDraft")); return; }
  render();
}

/** Starting again (blank, or from a desktop) when there's a desk half arranged: asked first. */
function replaceDesk(go) {
  if (!H.cards.length) return go();
  const box = openSheet(`<div class="sheet-head"><h2>${t("換掉「{name}」？", { name: esc(H.name) })}</h2></div>
    <div class="sheet-body"><p>${t("排到一半的這個桌面會換成新的，它還沒套用過，換掉就沒有了。")}</p></div>
    ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="go">${t("換掉")}</button>`)}`);
  box.querySelector("[data-s=go]").onclick = () => { closeSheet(); go(); };
}

async function deskFrom(source) {
  try {
    if (!A) await loadScreen();
    const r = await call("ws.handFrom", { source, screen: A.screen });
    H = { name: r.name, screen: A.screen, theme: { id: r.theme.id, tweaks: r.theme.tweaks || null, page: r.theme.tweaks ? r.theme.page : null }, cards: r.cards.map((c) => ({ key: newKey(), ...c })), sel: null };
    saveDesk();
    handOpenDesk();
    if (!H.cards.length) toast(t("這個螢幕上現在沒有組件，從空白開始"));
  } catch (e) { toast(t("沒有成功：{msg}", { msg: e.message })); }
}

function buildHandDesk() {
  built = "hdesk";
  stageReady = false;
  const main = $("main");
  main.className = "hdesk";
  main.innerHTML = `
    <section class="col lib"><div class="lib-head"><input class="field" id="lib-q" type="search" placeholder="${esc(t("找組件"))}" autocomplete="off" spellcheck="false"></div>
      <div class="lib-list scroll" id="lib-list"></div>
      <p class="lib-hint">${t("點一下放到空的地方，或拖到螢幕上。")}</p></section>
    <section class="col stage-col">
      <div class="stage-bar" id="hd-bar"></div>
      <div id="hd-stage"><iframe id="stage-frame" src="${STAGE}/stage.html" title="${esc(t("排桌面的螢幕"))}"></iframe></div>
    </section>
    <aside class="col side"><div class="side-head">${t("這個桌面")}</div><div class="pane scroll" id="pane"></div></aside>`;
  $("lib-q").addEventListener("input", renderLib);
  Promise.all([A && A.screen === H.screen ? A : loadScreen(), LIB || call("ws.handWidgets"), THEMES || call("ws.handThemes")])
    .then(([, lib, themes]) => {
      LIB = lib; THEMES = themes;
      if (!H.screen || H.screen !== A.screen) H.screen = A.screen;
      saveDesk();
      if (built === "hdesk") renderHandDesk();
    })
    .catch((e) => toast(t("沒有成功：{msg}", { msg: e.message })));
}

function renderHandDesk() {
  if (built !== "hdesk") return;
  $("d-name").textContent = H.name || t("我排的桌面");
  $("b-submit").disabled = $("b-install").disabled = !H.cards.length;
  renderDeskBar();
  renderLib();
  renderDeskPane();
  showOnStage();
}

function renderDeskBar() {
  const screens = A ? A.screens : [];
  setHtml($("hd-bar"), `<span class="bar-title">${esc(t(screens.length > 1 ? "排在哪個螢幕" : "你的螢幕"))}</span>
    ${screens.length > 1 ? `<select class="select" data-a="h-screen" title="${esc(t("螢幕"))}">${screens.map((s) =>
      `<option value="${esc(s.id)}"${s.id === H.screen ? " selected" : ""}>${esc(s.name)} · ${s.width} × ${s.height}${s.scale !== 100 ? ` · ${s.scale}%` : ""}</option>`).join("")}</select>`
      : A ? `<span class="num bar-dim">${Math.round(A.area.w)} × ${Math.round(A.area.h)}</span>` : ""}
    <span class="grow"></span>
    <span class="bar-hint">${t("拖動會自動對齊，按住 Ctrl 不對齊；方向鍵微調，Delete 移除")}</span>
    <button class="tool" data-a="h-clear"${H.cards.length ? "" : " disabled"}>${t("清空")}</button>`);
}

function renderLib() {
  const box = $("lib-list");
  if (!box) return;
  if (!LIB) { setHtml(box, `<p class="none">${t("讀取中…")}</p>`); return; }
  const q = ($("lib-q").value || "").trim().toLowerCase();
  const list = LIB.filter((w) => !q || (w.name + " " + w.id + " " + (w.about || "")).toLowerCase().includes(q));
  setHtml(box, list.length ? list.map((w) => {
    const n = H.cards.filter((c) => c.widget === w.id).length;
    return `<button class="lib-item" data-w="${esc(w.id)}" title="${esc(w.about || w.name)}">${tile(w)}<span class="pname"><b>${esc(w.name)}</b><small>${esc(w.about || (w.builtin ? t("FullWidget 內建") : t("你的組件")))}</small></span>${n ? `<span class="lib-n num" title="${esc(t("桌面上有 {n} 個", { n }))}">${n}</span>` : ""}</button>`;
  }).join("") : `<p class="none">${t("沒有找到")}</p>`);
}

const ALIGNS = [
  ["left", "靠左", `<path d="M5 4v16M9 8h10v8H9z"/>`], ["hcenter", "左右置中", `<path d="M12 4v16M6 8h12v8H6z"/>`], ["right", "靠右", `<path d="M19 4v16M5 8h10v8H5z"/>`],
  ["top", "靠上", `<path d="M4 5h16M8 9h8v10H8z"/>`], ["vcenter", "上下置中", `<path d="M4 12h16M8 6h8v12H8z"/>`], ["bottom", "靠下", `<path d="M4 19h16M8 5h8v10H8z"/>`],
];
const where = (c) => {
  if (!A) return "";
  const col = c.x + c.w / 2 < A.area.w / 3 ? 0 : c.x + c.w / 2 < A.area.w * 2 / 3 ? 1 : 2, row = c.y + c.h / 2 < A.area.h / 3 ? 0 : c.y + c.h / 2 < A.area.h * 2 / 3 ? 1 : 2;
  return regionName(["top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right"][row * 3 + col]);
};

function renderDeskPane() {
  const pane = $("pane");
  if (!pane || built !== "hdesk") return;
  // a field being typed in isn't drawn over
  if (pane.contains(document.activeElement) && document.activeElement.matches("input, select")) { renderSelFields(); return; }
  const sel = cardOf(H.sel), w = sel && libOf(sel.widget);
  const themeId = H.theme ? H.theme.id : S.theme;
  const f = (k, v, off) => `<input class="field short num" type="number" step="1" data-f="${k}" value="${Math.round(v)}"${off ? " disabled" : ""} aria-label="${k}">`;
  const selHtml = sel ? `<h3>${t("選中的組件")}</h3>
    <div class="sel-card">${tile(w || { name: sel.widget })}<div class="pname"><b>${esc(w ? w.name : sel.widget)}</b><small>${w ? esc(where(sel)) : t("沒有安裝，套用時略過")}</small></div><button class="btn small quiet danger" data-a="h-remove">${t("移除")}</button></div>
    <div class="prop"><span>${t("位置")}</span><div class="ctl"><small class="x">X</small>${f("x", sel.x)}<small class="x">Y</small>${f("y", sel.y)}</div></div>
    <div class="prop"><span>${t("大小")}</span><div class="ctl">${f("w", sel.w, w && !w.size.resizable)}<small class="x">×</small>${f("h", sel.h, w && !w.size.resizable)}${w && w.size.resizable && (Math.round(sel.w) !== Math.round(w.size.width) || Math.round(sel.h) !== Math.round(w.size.height)) ? `<button class="link" data-a="h-size0">${t("回到預設")}</button>` : ""}</div></div>
    <div class="prop"><span>${t("靠到")}</span><div class="ctl aligns">${ALIGNS.map(([v, l, path]) => `<button class="al" data-a="h-align" data-v="${v}" title="${esc(t(l))}" aria-label="${esc(t(l))}"><svg viewBox="0 0 24 24">${path}</svg></button>`).join("")}</div></div>` : "";
  const rows = H.cards.map((c) => {
    const lw = libOf(c.widget);
    return `<li class="prow${c.key === H.sel ? " hot" : ""}" data-a="h-pick" data-key="${c.key}">${tile(lw || { name: c.widget })}<div class="pname"><b>${esc(lw ? lw.name : c.widget)}</b><small class="num">${Math.round(c.w)} × ${Math.round(c.h)}${A ? " · " + esc(where(c)) : ""}</small></div>
      <button class="del" data-a="h-removeKey" data-key="${c.key}" title="${esc(t("移除"))}" aria-label="${esc(t("移除"))}">${TRASH}</button></li>`;
  }).join("");
  setHtml(pane, `<div class="prop"><span>${t("名稱")}</span><div class="ctl"><input class="field" id="hd-name" maxlength="40" value="${esc(H.name)}"></div></div>
    <div class="prop"><span>${t("主題")}</span><div class="ctl"><select class="select wide-select" id="hd-theme">${(THEMES || []).map((x) => `<option value="${esc(x.id)}"${x.id === themeId ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></div></div>
    ${H.theme && H.theme.tweaks ? `<p class="fine">${t("帶著你在原來的桌面上對這個主題的調整。")}</p>` : ""}
    ${selHtml}
    <h3>${t("組件")} <span class="num">${H.cards.length}</span></h3>
    ${H.cards.length ? `<ul class="plist hd-list">${rows}</ul>` : `<p class="fine">${t("還沒有組件：從左邊點一個，或拖到螢幕上。")}</p>`}
    <p class="fine">${esc(t("套用會存成新的佈局方案「{name}」並切過去；現在的桌面留在「{before}」，隨時可以切回來。", { name: H.name || t("我排的桌面"), before: A ? A.before : t("原來的桌面") }))}</p>
    <p class="fine faint">${t("組件的設定照原來的（新放的用預設），套用後可以在控制中心改。")}</p>`);
}

/** Only the numbers of the one picked (while it's dragged). */
function renderSelFields() {
  const sel = cardOf(H.sel);
  if (!sel) return;
  document.querySelectorAll("#pane [data-f]").forEach((el) => { if (document.activeElement !== el) el.value = Math.round(sel[el.dataset.f]); });
}

/** The stage's form of a theme: the built-in id, or the user's theme (or tweaks) with its own CSS. */
function themePage(th) {
  if (!th) return S.theme;
  if (th.tweaks && th.page) return th.page;
  const x = (THEMES || []).find((y) => y.id === th.id);
  return x ? x.page : th.id;
}

function showOnStage() {
  const f = $("stage-frame");
  if (!f || !stageReady || !A || !LIB) return;
  f.contentWindow.postMessage({ ev: "show", d: {
    area: A.area, gap: gap(), picture: A.picture, locale: LANG, theme: themePage(H.theme), sel: H.sel,
    cards: H.cards.map((c) => {
      const w = libOf(c.widget);
      return { key: c.key, folder: w ? c.widget : null, name: w ? w.name : c.widget, icon: w ? w.icon : null, x: c.x, y: c.y, w: c.w, h: c.h,
        min: w ? [w.size.minWidth, w.size.minHeight] : [32, 32], max: w ? [w.size.maxWidth, w.size.maxHeight] : [4000, 4000], resizable: !!(w && w.size.resizable),
        theme: c.theme ? themePage({ id: c.theme }) : null, settings: c.settings || null, look: c.look || null, css: c.css || "" };
    }),
    words: { empty: t("從左邊把組件拖到這裏"), bare: t("桌布是純色、幻燈片或 Windows 聚焦：這裏只畫出螢幕的大小"), missing: t("沒有安裝") },
  } }, STAGE);
}

// what the stage says
window.addEventListener("message", (e) => {
  if (!HAND || e.origin !== STAGE) return;
  const f = $("stage-frame");
  if (!f || e.source !== f.contentWindow) return;
  const m = e.data || {};
  switch (m.m) {
    case "ready": stageReady = true; showOnStage(); break;
    case "fit": fitInfo = { k: +m.k || 0.4, ox: +m.ox || 0, oy: +m.oy || 0 }; break;
    case "select": if (H.sel !== (m.key || null)) { H.sel = m.key || null; saveDesk(); renderDeskPane(); } break;
    case "move": {
      const c = cardOf(m.key);
      if (!c || !m.r) break;
      for (const k of ["x", "y", "w", "h"]) if (Number.isFinite(m.r[k])) c[k] = Math.round(m.r[k] * 10) / 10;
      if (m.done) { saveDesk(); renderDeskPane(); } else renderSelFields();
      break;
    }
    case "remove": removeCard(m.key); break;
    case "call": // a widget on the stage reading something (as the installed widget may)
      call("ws.stageCall", { widget: String(m.widget || ""), m: String(m.method || ""), req: m.p || {} })
        .then((r) => f.contentWindow.postMessage({ ev: "fetched", id: m.id, r }, STAGE),
          (err) => f.contentWindow.postMessage({ ev: "fetched", id: m.id, e: err.message || String(err) }, STAGE));
      break;
  }
});

/** Where a widget goes when it's clicked in the library: the first free place along the right
    edge, then the left, then anywhere; the middle when the screen is full. */
function freeSpot(w, h) {
  const W = A.area.w, Hh = A.area.h, GAP = gap();
  const free = (r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= W + 0.1 && r.y + r.h <= Hh + 0.1
    && H.cards.every((c) => r.x + r.w + GAP <= c.x + 0.1 || c.x + c.w + GAP <= r.x + 0.1 || r.y + r.h + GAP <= c.y + 0.1 || c.y + c.h + GAP <= r.y + 0.1);
  const ys = [GAP, ...H.cards.map((c) => c.y + c.h + GAP), ...H.cards.map((c) => c.y)].filter((y) => y + h + GAP <= Hh).sort((a, b) => a - b);
  for (const x of [W - GAP - w, GAP]) for (const y of ys) { const r = { x, y, w, h }; if (free(r)) return r; }
  for (let y = GAP; y + h + GAP <= Hh; y += 8) for (let x = GAP; x + w + GAP <= W; x += 8) { const r = { x, y, w, h }; if (free(r)) return r; }
  return { x: Math.max(0, (W - w) / 2), y: Math.max(0, (Hh - h) / 2), w, h };
}

function addCard(id, at) {
  const w = libOf(id);
  if (!w || !A) return;
  const sw = Math.min(w.size.width, A.area.w), sh = Math.min(w.size.height, A.area.h);
  const r = at ? { x: Math.max(0, Math.min(A.area.w - sw, at.x - sw / 2)), y: Math.max(0, Math.min(A.area.h - sh, at.y - sh / 2)) } : freeSpot(sw, sh);
  const c = { key: newKey(), widget: id, x: Math.round(r.x), y: Math.round(r.y), w: sw, h: sh };
  H.cards.push(c);
  H.sel = c.key;
  saveDesk();
  renderHandDesk();
}

function removeCard(key) {
  const i = H.cards.findIndex((c) => c.key === key);
  if (i < 0) return;
  const [gone] = H.cards.splice(i, 1);
  if (H.sel === key) H.sel = null;
  saveDesk();
  renderHandDesk();
  const w = libOf(gone.widget);
  toast(t("移除了「{name}」", { name: w ? w.name : gone.widget }), t("復原"), () => { H.cards.splice(Math.min(i, H.cards.length), 0, gone); H.sel = gone.key; saveDesk(); renderHandDesk(); });
}

/** The one picked, against an edge of the screen (one gap in) or in its middle. */
function alignCard(how) {
  const c = cardOf(H.sel);
  if (!c || !A) return;
  const W = A.area.w, Hh = A.area.h, GAP = gap();
  if (how === "left") c.x = GAP;
  else if (how === "right") c.x = W - GAP - c.w;
  else if (how === "hcenter") c.x = (W - c.w) / 2;
  else if (how === "top") c.y = GAP;
  else if (how === "bottom") c.y = Hh - GAP - c.h;
  else if (how === "vcenter") c.y = (Hh - c.h) / 2;
  c.x = Math.round(Math.max(0, c.x) * 10) / 10; c.y = Math.round(Math.max(0, c.y) * 10) / 10;
  saveDesk();
  renderHandDesk();
}

/** A number typed for the one picked: kept on the screen and at a size its widget allows. */
function setField(k, v) {
  const c = cardOf(H.sel);
  if (!c || !A || !Number.isFinite(v)) return;
  const w = libOf(c.widget);
  if (k === "w" || k === "h") {
    if (w && !w.size.resizable) return;
    const [mn, mx] = k === "w" ? [w ? w.size.minWidth : 32, w ? w.size.maxWidth : 4000] : [w ? w.size.minHeight : 32, w ? w.size.maxHeight : 4000];
    c[k] = Math.max(mn, Math.min(mx, k === "w" ? A.area.w : A.area.h, v));
  } else c[k] = v;
  c.x = Math.max(0, Math.min(A.area.w - c.w, c.x));
  c.y = Math.max(0, Math.min(A.area.h - c.h, c.y));
  saveDesk();
  renderHandDesk();
}

/** Another screen: the cards keep their places as shares of it. */
async function setScreen(id) {
  const old = A && A.area;
  try { await loadScreen(id); } catch (e) { return toast(t("沒有成功：{msg}", { msg: e.message })); }
  if (old && (old.w !== A.area.w || old.h !== A.area.h))
    for (const c of H.cards) {
      c.x = Math.round(Math.max(0, Math.min(A.area.w - c.w, (c.x + c.w / 2) / old.w * A.area.w - c.w / 2)));
      c.y = Math.round(Math.max(0, Math.min(A.area.h - c.h, (c.y + c.h / 2) / old.h * A.area.h - c.h / 2)));
    }
  H.screen = A.screen;
  saveDesk();
  renderHandDesk();
}

const deskPayload = () => ({ name: H.name || t("我排的桌面"), screen: H.screen, theme: H.theme ? { id: H.theme.id, tweaks: H.theme.tweaks || null } : null,
  cards: H.cards.map(({ key, ...c }) => c) });

async function handLook() {
  if (!H.cards.length) return;
  try { await call("ws.handLook", deskPayload()); }
  catch (e) { toast(t("沒有成功：{msg}", { msg: e.message })); }
}

/** Applied: a new layout, switched to; the desk as it was stays a layout to switch back to. */
async function handApply() {
  if (!H.cards.length) return;
  let r;
  try { r = await call("ws.handApply", deskPayload()); }
  catch (e) { return toast(t("沒有成功：{msg}", { msg: e.message })); }
  H = blankDesk();
  try { localStorage.setItem("hs-desk", JSON.stringify(H)); } catch { }
  view = "start";
  ui.what = "desk";
  remember();
  built = null;
  render();
  refreshStart();
  const extra = r.skipped ? t("（{n} 個沒裝的組件略過了）", { n: r.skipped }) : "";
  toast(t("已套用「{name}」{extra}", { name: r.name, extra }), t("切回原來的"), () => api("ws.deskUndo", { id: r.before }).then(refreshStart, () => {}));
}

/** The bar over the screen: apply from there, or back here. */
function handDeskAction(a) { if (a === "apply") handApply(); }

// ── the library: click to add, or drag onto the screen ──

let lib = null; // { id, x, y, el, ghost, over }
document.addEventListener("pointerdown", (e) => {
  const item = e.target.closest && e.target.closest(".lib-item");
  if (!item || e.button !== 0) return;
  e.preventDefault();
  lib = { id: item.dataset.w, x: e.clientX, y: e.clientY, el: item, ghost: null };
  item.setPointerCapture(e.pointerId);
});
document.addEventListener("pointermove", (e) => {
  if (!lib) return;
  if (!lib.ghost && Math.hypot(e.clientX - lib.x, e.clientY - lib.y) < 5) return;
  const w = libOf(lib.id);
  if (!w) return;
  if (!lib.ghost) {
    lib.ghost = document.createElement("div");
    lib.ghost.className = "drag-ghost";
    lib.ghost.innerHTML = `${tile(w)}<b>${esc(w.name)}</b>`;
    document.body.append(lib.ghost);
    document.body.classList.add("dragging");
  }
  const k = fitInfo.k, gw = Math.max(40, w.size.width * k), gh = Math.max(30, w.size.height * k);
  const fr = $("stage-frame") && $("stage-frame").getBoundingClientRect();
  lib.over = !!fr && e.clientX >= fr.left && e.clientX <= fr.right && e.clientY >= fr.top && e.clientY <= fr.bottom;
  Object.assign(lib.ghost.style, { width: gw + "px", height: gh + "px", left: e.clientX - gw / 2 + "px", top: e.clientY - gh / 2 + "px" });
  lib.ghost.classList.toggle("over", lib.over);
});
document.addEventListener("pointerup", (e) => {
  if (!lib) return;
  const l = lib;
  lib = null;
  document.body.classList.remove("dragging");
  if (l.ghost) {
    l.ghost.remove();
    if (!l.over || !A) return;
    const fr = $("stage-frame").getBoundingClientRect();
    addCard(l.id, { x: (e.clientX - fr.left - fitInfo.ox) / fitInfo.k, y: (e.clientY - fr.top - fitInfo.oy) / fitInfo.k });
  } else addCard(l.id);
});
document.addEventListener("pointercancel", () => { if (lib && lib.ghost) lib.ghost.remove(); lib = null; document.body.classList.remove("dragging"); });

// ───────────────────────── doing things ─────────────────────────

document.addEventListener("click", (e) => {
  if (!HAND) return;
  const a = e.target.closest("[data-a]");
  if (!a) return;
  switch (a.dataset.a) {
    case "h-new": newHandDraft(); break;
    case "h-file": openFile(a.dataset.path); break;
    case "h-addfile": handFlush().then(sheetAddFile); break;
    case "h-rmfile": e.stopPropagation(); sheetRemoveFile(a.dataset.path); break;
    case "h-resizable": setManifest({ resizable: a.dataset.v === "yes" }); break;
    case "h-continue": handOpenDesk(); break;
    case "h-deskNew": ui.what = "desk"; remember(); view = "start"; built = null; if (S.draft) handFlush().then(() => api("ws.closeDraft")); else render(); break;
    case "h-blank": replaceDesk(() => { H = blankDesk(); saveDesk(); handOpenDesk(); }); break;
    case "h-from": { const v = a.dataset.v; replaceDesk(() => deskFrom(v)); break; }
    case "h-look": handLook(); break;
    case "h-apply": handApply(); break;
    case "h-pick": if (!e.target.closest("[data-a=h-removeKey]")) { H.sel = a.dataset.key; saveDesk(); renderHandDesk(); } break;
    case "h-removeKey": removeCard(a.dataset.key); break;
    case "h-remove": if (H.sel) removeCard(H.sel); break;
    case "h-align": alignCard(a.dataset.v); break;
    case "h-size0": { const c = cardOf(H.sel), w = c && libOf(c.widget); if (w) { c.w = Math.min(w.size.width, A.area.w); c.h = Math.min(w.size.height, A.area.h); setField("x", c.x); } break; }
    case "h-clear": {
      const box = openSheet(`<div class="sheet-head"><h2>${t("清空這個桌面？")}</h2></div><div class="sheet-body"><p>${t("{n} 個組件都會拿掉。", { n: H.cards.length })}</p></div>
        ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="go">${t("清空")}</button>`)}`);
      box.querySelector("[data-s=go]").onclick = () => { closeSheet(); H.cards = []; H.sel = null; saveDesk(); renderHandDesk(); };
      break;
    }
  }
});

document.addEventListener("change", (e) => {
  if (!HAND) return;
  const el = e.target;
  if (el.dataset.h) {
    const k = el.dataset.h;
    if (k === "name" || k === "about") setManifest({ [k]: el.value });
    else if (el.value !== "") setManifest({ [k]: +el.value });
    return;
  }
  if (el.dataset.f) { setField(el.dataset.f, +el.value); return; }
  if (el.id === "hd-theme") { H.theme = { id: el.value }; saveDesk(); el.blur(); renderHandDesk(); return; }
  if (el.dataset.a === "h-screen") setScreen(el.value);
});

document.addEventListener("input", (e) => {
  if (!HAND || e.target.id !== "hd-name") return;
  H.name = e.target.value;
  $("d-name").textContent = H.name || t("我排的桌面");
  saveDesk();
});

document.addEventListener("keydown", (e) => {
  if (!HAND) return;
  if (e.key === "Enter" && e.target.id === "hand-name") { e.preventDefault(); newHandDraft(); return; }
  if (e.key === "Enter" && e.target.dataset && (e.target.dataset.h || e.target.dataset.f || e.target.id === "hd-name")) { e.preventDefault(); e.target.blur(); }
});

// what's typed is kept when the window goes
window.addEventListener("beforeunload", () => { if (E.dirty.size) flushWrite(); });
