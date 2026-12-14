"use strict";
/* 設計主題, in both workshops (Windows/WorkshopWindow.Theme.cs): a theme made from scratch, by the AI
   or by hand. The conversation (or the code editor) on the left is the widgets' one; in the middle a
   set of real widgets wears the theme (themestage.html, in a frame of the stage's host); on the right
   its values, changed without code. Used by workshop.js and hand.js. */

const THEME_STAGE = "https://stage.fullwidget.local";
const isTheme = (d) => !!d && d.kind === "theme";

const THEME_EXAMPLES = ["深海：墨藍的卡片、冷白的字、細細的線", "老報紙：米色的紙、襯線字、朱紅的重點", "奶油色，圓潤、柔軟，像甜點店的菜單", "終端機：純黑、等寬字、磷光綠", "極簡黑白，只靠粗細和留白"];

// ── the start ──

/** The AI workshop's start page on 設計主題. */
const themeStartAi = (top, next, request) => `<div class="start-card">
      ${top}
      <h1>${t("想要什麼樣的主題？")}</h1>
      <p>${t("說一種材質、一個地方、一個年代都行。AI 從零開始設計，不套任何內建主題：顏色、字體、線條和陰影都重新定，所有組件一起換上。")}</p>
      <textarea class="area" id="start-text" maxlength="600" placeholder="${esc(t("例如：深夜的爵士酒吧，深棕和黃銅，字像老唱片封套"))}">${esc(request || "")}</textarea>
      <div class="examples">${THEME_EXAMPLES.map((x) => `<button class="chip" data-a="example">${esc(t(x))}</button>`).join("")}</div>
      <div class="go">${next}<button class="btn primary" data-a="new">${t("開始設計")}</button></div>
      <div id="recent-box"></div>
    </div>`;

/** The workshop by hand's. */
const themeStartHand = (top) => `<div class="start-card">
        ${top}
        <h1>${t("設計一個主題")}</h1>
        <p>${t("從零開始，不套任何內建主題。顏色、卡片、字體和形狀在右邊直接調，想做得更細就在左邊寫 CSS；中間是一整組真的組件，馬上換上你的樣子。")}</p>
        <div class="go"><input class="field grow-field" id="hand-name" maxlength="40" placeholder="${esc(t("主題的名字，例如：深海"))}"><button class="btn primary" data-a="h-new">${t("開始設計")}</button></div>
        <p class="fine-start">${t("草稿和 AI 工坊共用：AI 做的主題也可以在這裏接著調。")}</p>
        <div id="recent-box"></div>
      </div>`;

const themeHello = (d) => `<div class="hello">${t(d.fresh
  ? "<b>說說你想要什麼樣子。</b>中間的組件現在穿的是一套素色的底稿，AI 寫好後會換成你的主題。"
  : "<b>想改哪裏？</b>直接說，或者在右邊的「樣式」調顏色、卡片和字體，不用問 AI。")}</div>`;

// ── the stage ──

ui.backdrop = ["wall", "dark", "light"].includes(ui.backdrop) ? ui.backdrop : "wall";
let themeWall;              // the wallpaper's picture: undefined = not asked for yet, null = there is none
let themeStageReady = false;
let themeShown = null;      // what the stage was told last
let themeRound = 0;         // counted up by 重新載入: the widgets start again

function renderThemeStage(bar, status) {
  const d = S.draft;
  const seg = `<div class="seg back" role="radiogroup" aria-label="${esc(t("背景"))}"><span class="seg-mark"></span>${[["wall", "我的桌布"], ["dark", "深色"], ["light", "淺色"]].map(([v, l]) =>
    `<button role="radio" aria-checked="${ui.backdrop === v}" data-a="backdrop" data-v="${v}" class="${ui.backdrop === v ? "on" : ""}">${t(l)}</button>`).join("")}</div>`;
  setHtml(bar, `${seg}
    <button class="tool" data-a="themeReload" title="${esc(t("重新載入"))}" aria-label="${esc(t("重新載入"))}"><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg></button>
    <span class="grow"></span>${status}`);
  const st = $("stage");
  if (!$("theme-frame")) {
    themeStageReady = false;
    themeShown = null;
    st.classList.remove("compare");
    st.innerHTML = `<iframe id="theme-frame" src="${THEME_STAGE}/themestage.html" title="${esc(t("穿著這套主題的組件"))}"></iframe>`;
  }
  $("perm-bar").hidden = true;
  if (themeWall === undefined) {
    themeWall = null;
    call("ws.handScreen", {}).then((r) => { themeWall = (r && r.picture) || null; sendTheme(); }).catch(() => {});
  }
  sendTheme(d);
  placeMarks();
}

/** The theme to the stage, when something in it changed. One that can't be read (theme.json half
    typed) leaves the last one on. */
function sendTheme() {
  const d = S && S.draft, f = $("theme-frame");
  if (!isTheme(d) || !f || !themeStageReady) return;
  if (!d.theme.ok && themeShown) return;
  const c = d.theme.compare;
  const m = {
    locale: LANG, pages: d.theme.pages, widgets: d.theme.widgets, round: themeRound,
    labels: c ? [t("版本 {n}", { n: c.a }), t("版本 {n}", { n: c.b })] : null,
    backdrop: ui.backdrop === "wall" && !themeWall ? "dark" : ui.backdrop, picture: themeWall,
  };
  const sig = JSON.stringify(m);
  if (sig === themeShown) return;
  themeShown = sig;
  f.contentWindow.postMessage({ ev: "theme", d: m }, THEME_STAGE);
}

window.addEventListener("message", (e) => {
  const f = $("theme-frame");
  if (!f || e.origin !== THEME_STAGE || e.source !== f.contentWindow) return;
  if (e.data && e.data.m === "themeReady") { themeStageReady = true; themeShown = null; sendTheme(); }
});

// ── 樣式: the theme's values without code ──

const FONTS = [["Segoe UI Variable Text", "Segoe UI Variable"], ["Segoe UI"], ["Bahnschrift"], ["Franklin Gothic Medium", "Franklin Gothic"], ["Trebuchet MS"], ["Candara"], ["Corbel"], ["Georgia"], ["Cambria"], ["Constantia"],
  ["Palatino Linotype", "Palatino"], ["Cascadia Mono"], ["Consolas"], ["Microsoft JhengHei UI", "微軟正黑體"], ["Microsoft YaHei UI", "微軟雅黑"], ["SimSun", "宋體"], ["PMingLiU", "新細明體"], ["KaiTi", "楷體"], ["DFKai-SB", "標楷體"]];
const firstFont = (v) => { const s = String(v || "").split(",")[0].trim().replace(/^["']|["']$/g, ""); return s.startsWith("var(") ? "" : s; };

function splitColor(c) {
  const m = String(c || "").match(/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/);
  return { hex: hex(c), alpha: m && m[4] !== undefined ? +m[4] : 1 };
}

function renderStyleTab(pane) {
  const d = S.draft, th = d.theme;
  const on = document.activeElement;
  // a name being typed isn't drawn over
  if (pane.contains(on) && on.dataset.t && on.type === "text" && on.value !== on.defaultValue) return;
  if (!th.ok) { setHtml(pane, `<div class="none">${esc(th.problem || "")}<br>${t(HAND ? "在左邊改好它，這裏才能用。" : "請 AI 修正，或回到上一個版本。")}</div>`); return; }
  const a = th.appearance;
  const color = (label, key, value, hint) => {
    const c = splitColor(value), veiled = key.startsWith("--") && ["--w-border", "--w-rule", "--w-track", "--w-control-bg", "--w-hover"].includes(key);
    return `<div class="prop"><span title="${esc(t(hint || label))}">${t(label)}</span><div class="ctl">
      <span class="swatch"><i style="background:${esc(veiled ? c.hex : value || "transparent")}"></i><input type="color" value="${c.hex}" data-t="${key}" data-k="color" data-alpha="${veiled ? c.alpha : 1}" aria-label="${esc(t(label))}"></span>
      <span class="num hexval">${value ? esc(c.hex) : "—"}</span>
      ${veiled ? `<input class="field short num" type="number" min="0" max="100" step="1" value="${Math.round(c.alpha * 100)}" data-t="${key}" data-k="alpha" data-hex="${c.hex}" aria-label="${esc(t("{name}的不透明度", { name: t(label) }))}"><small class="unit">%</small>` : ""}</div></div>`;
  };
  const slide = (label, key, value, min, max, step, show, scale = 1) => `<div class="prop"><span>${t(label)}</span><div class="ctl slide">
      <input type="range" min="${min}" max="${max}" step="${step}" value="${value * scale}" data-t="${key}" data-k="range" data-scale="${scale}" data-unit="${show}" style="--at:${((value * scale - min) / (max - min)) * 100}%" aria-label="${esc(t(label))}"><output class="num">${Math.round(value * scale)}${show}</output></div></div>`;
  const seg = (label, key, now, list) => `<div class="prop"><span>${t(label)}</span><div class="ctl"><div class="seg"><span class="seg-mark"></span>${list.map(([v, l]) =>
    `<button data-a="themeSet" data-key="${key}" data-v="${v}" class="${String(now) === v ? "on" : ""}">${t(l)}</button>`).join("")}</div></div></div>`;
  const font = (label, key, value, none) => {
    const cur = firstFont(value), known = FONTS.some(([f]) => f === cur);
    return `<div class="prop"><span>${t(label)}</span><div class="ctl"><select class="select wide" data-t="${key}" data-k="font" aria-label="${esc(t(label))}"><option value="">${esc(t(none))}</option>
      ${cur && !known ? `<option value="${esc(cur)}" selected>${esc(cur)}</option>` : ""}${FONTS.map(([f, l]) => `<option value="${esc(f)}"${f === cur ? " selected" : ""}>${esc(t(l || f))}</option>`).join("")}</select></div></div>`;
  };
  const V = th.vars, C = th.colors;
  const drew = setHtml(pane, `<h3>${t("基本")}</h3>
    <div class="prop"><span>${t("名稱")}</span><div class="ctl"><input class="field" type="text" data-t="name" data-k="text" maxlength="40" value="${esc(th.name)}"></div></div>
    <div class="prop"><span>${t("說明")}</span><div class="ctl"><input class="field" type="text" data-t="description" data-k="text" maxlength="200" value="${esc(th.about || "")}" placeholder="${esc(t("一句話說它的樣子"))}"></div></div>
    <h3>${t("顏色")}</h3>
    ${color("卡片", "background", a.background)}
    ${color("文字", "textColor", a.textColor)}
    ${color("次要文字", "--w-fg-muted", C["--w-fg-muted"], "標籤、說明")}
    ${color("強調色", "accentColor", a.accentColor === "system" ? "#60cdff" : a.accentColor)}
    ${color("強調色上的字", "--w-on-accent", C["--w-on-accent"], "主要按鈕和打勾的字")}
    ${color("警告", "--w-warn", C["--w-warn"])}
    ${color("危險", "--w-danger", C["--w-danger"])}
    <h3>${t("線條")}</h3>
    ${color("卡片外框", "--w-border", C["--w-border"])}
    ${color("分隔線", "--w-rule", C["--w-rule"])}
    ${color("進度條的底", "--w-track", C["--w-track"], "進度條和圓環空著的部分")}
    ${color("輸入框的底", "--w-control-bg", C["--w-control-bg"])}
    <h3>${t("卡片")}</h3>
    ${slide("不透明度", "backgroundOpacity", a.backgroundOpacity, 0, 100, 1, "%", 100)}
    ${slide("圓角", "radius", a.radius, 0, 40, 1, "px")}
    ${slide("內距", "padding", a.padding, 6, 32, 1, "px")}
    ${seg("材質", "style", a.style, [["transparent", "一般"], ["frosted", "毛玻璃"]])}
    ${a.style === "frosted" ? "" : seg("陰影", "shadowKind", th.shadowKind, [["none", "沒有"], ["soft", "柔和"], ["strong", "明顯"]])}
    <h3>${t("字")}</h3>
    ${font("內文", "fontFamily", a.fontFamily, "預設")}
    ${font("標題", "--w-font-title", V["--w-font-title"], "跟內文一樣")}
    ${font("數字", "--w-font-num", V["--w-font-num"], "跟內文一樣")}
    ${seg("最大的數字", "--w-display-weight", V["--w-display-weight"], [["200", "很細"], ["300", "細"], ["400", "一般"], ["600", "粗"]])}
    ${slide("字的大小", "fontScale", a.fontScale, 80, 140, 5, "%", 100)}
    <h3>${t("形狀")}</h3>
    ${seg("勾選框", "shape.check", th.shapes.check, [["50%", "圓"], ["4px", "圓角"], ["0px", "方"]])}
    ${seg("按鈕", "shape.button", th.shapes.button, [["99px", "膠囊"], ["8px", "圓角"], ["0px", "方"]])}
    ${seg("輸入框", "shape.input", th.shapes.input, [["99px", "膠囊"], ["8px", "圓角"], ["0px", "方"]])}
    <p class="fine">${t("卡片在深淺之間換過去時，線條和次要文字會跟著換成看得清的。每改一項都是一個版本，可以復原。")}</p>
    ${HAND ? `<h3>${t("檔案")}</h3>
    <p class="fine">${t("{size}，id：{id}", { size: kb(d.bytes), id: `<span class="num">${esc(d.widgetId)}</span>` })}</p>
    <div class="row-btns"><button class="btn small" data-a="folder">${t("打開資料夾")}</button><button class="btn small quiet danger" data-a="delete">${t("刪除這個草稿")}</button></div>
    <p class="fine">${t("字體和圖片放進資料夾，再在 theme.css 裏引用。")}</p>` : ""}`);
  // the control being used stays the one being used
  if (drew && on && on.dataset && on.dataset.t && !pane.contains(on)) pane.querySelector(`[data-t="${CSS.escape(on.dataset.t)}"][data-k="${on.dataset.k}"]`)?.focus();
  placeMarks();
}

/** What a change on this tab is called in the list of versions ("radius: 14" → "圓角：14"). */
const THEME_WORDS = { name: "名稱", description: "說明", background: "卡片", textColor: "文字", accentColor: "強調色", backgroundOpacity: "不透明度", radius: "圓角", padding: "內距", style: "材質", shadowKind: "陰影", fontFamily: "內文", fontScale: "字的大小",
  "--w-fg-muted": "次要文字", "--w-on-accent": "強調色上的字", "--w-warn": "警告", "--w-danger": "危險", "--w-border": "卡片外框", "--w-rule": "分隔線", "--w-track": "進度條的底", "--w-control-bg": "輸入框的底",
  "--w-font-title": "標題", "--w-font-num": "數字", "--w-display-weight": "最大的數字", "shape.check": "勾選框", "shape.button": "按鈕", "shape.input": "輸入框" };
const THEME_VALUES = { transparent: "一般", frosted: "毛玻璃", none: "沒有", soft: "柔和", strong: "明顯" };
function themeNote(note) {
  const m = String(note || "").match(/^([\w.-]+): ?(.*)$/);
  if (!m || !THEME_WORDS[m[1]]) return note || "";
  let v = m[2];
  if (m[1].startsWith("--w-font")) v = firstFont(v) || t("跟內文一樣");
  else if (m[1] === "backgroundOpacity" || m[1] === "fontScale") v = Math.round(v * 100) + "%";
  else if (THEME_VALUES[v] && (m[1] === "style" || m[1] === "shadowKind")) v = t(THEME_VALUES[v]);
  return t("{what}：{value}", { what: t(THEME_WORDS[m[1]]), value: v || t("預設") });
}

async function setTheme(key, value) {
  if (asking) { toast(t("AI 正在寫，等它寫完再改")); renderSide(); return; }
  if (HAND) await handFlush();
  try { await call("ws.themeEdit", { key, value }); }
  catch (e) { toast(t("沒有成功：{msg}", { msg: e.message })); $("pane").__html = null; renderSide(); }
}

const rgba = (h, alpha) => (alpha >= 1 ? h : `rgba(${[1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)).join(", ")}, ${Math.round(alpha * 100) / 100})`);

document.addEventListener("change", (e) => {
  const el = e.target, key = el.dataset && el.dataset.t;
  if (!key) return;
  switch (el.dataset.k) {
    case "text": setTheme(key, el.value); break;
    case "color": setTheme(key, key.startsWith("--") ? rgba(el.value, +el.dataset.alpha || 1) : el.value); break;
    case "alpha": setTheme(key, rgba(el.dataset.hex, Math.max(0, Math.min(100, +el.value || 0)) / 100)); break;
    case "range": setTheme(key, +el.value / +el.dataset.scale); break;
    case "font": setTheme(key, key === "fontFamily" ? el.value : el.value ? `"${el.value}", var(--w-font)` : "var(--w-font)"); break;
  }
});
document.addEventListener("input", (e) => {
  const el = e.target;
  if (!el.dataset || !el.dataset.t) return;
  if (el.dataset.k === "range") {
    el.style.setProperty("--at", `${((el.value - el.min) / (el.max - el.min)) * 100}%`);
    el.nextElementSibling.textContent = el.value + el.dataset.unit;
  } else if (el.dataset.k === "color") el.previousElementSibling.style.background = el.value;
});
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.k === "text") { e.preventDefault(); e.target.blur(); } });

document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-a]");
  if (!a) return;
  switch (a.dataset.a) {
    case "backdrop": ui.backdrop = a.dataset.v; remember(); renderStage(); break;
    case "themeReload": (HAND ? handFlush() : Promise.resolve()).then(() => { themeRound++; themeWall = undefined; return api("ws.reload"); }); break;
    case "themeSet": setTheme(a.dataset.key, a.dataset.v); break;
  }
});

// ── in use ──

/** 保存: on the Themes page as it is now. The desktop keeps its theme; one it already wears changes with it. */
async function saveTheme() {
  let r;
  try { r = await call("ws.install", { confirmed: true, use: false }); } catch (e) { return toast(t("沒有成功：{msg}", { msg: e.message })); }
  if (r) toast(t(r.used ? "「{name}」已保存，桌面也更新了" : "「{name}」已保存到「主題」頁", { name: r.name }));
}

/** 套用主題: saved, and on the desktop. */
async function installTheme(sure) {
  let r;
  try { r = await call("ws.install", { confirmed: !!sure, use: true }); } catch (e) { return toast(t("沒有成功：{msg}", { msg: e.message })); }
  if (!r) return;
  if (r.ask) {
    const box = openSheet(`<div class="sheet-head"><h2>${t("換上「{name}」？", { name: esc(r.name) })}</h2>
        <div class="meta">${t(r.update ? "主題頁裏的那一份會更新成現在的樣子。" : "它會加到控制中心的「主題」頁，以後隨時可以換。")}</div></div>
      <div class="sheet-body"><p>${t("現在的主題是「{name}」。換上之後，跟著全局主題的組件會一起變。", { name: esc(r.now) })}${r.tweaks ? " " + t("你在它上面做的微調會收起來，按「換回原來的」就回來。") : ""}</p></div>
      ${foot(`<button class="btn quiet" data-a="sheetClose">${t("取消")}</button><button class="btn primary" data-s="use">${t("換上")}</button>`)}`);
    box.querySelector("[data-s=use]").onclick = () => { closeSheet(); installTheme(true); };
    return;
  }
  if (r.back) toast(t("桌面換上「{name}」了", { name: r.name }), t("換回原來的"), () => api("ws.themeBack").then(() => toast(t("換回「{name}」了", { name: r.back }))));
  else toast(t("「{name}」已保存，桌面也更新了", { name: r.name })); // it was in use already
}
