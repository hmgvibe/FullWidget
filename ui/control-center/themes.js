"use strict";
/* The 主題 page: the themes, the editor for the user's own, saving one as a copy, installing a .fwtheme. */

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
          ${row("主題製作指南", "theme.json 和 theme.css 能寫什麼、怎麼寫。也可以把整份交給 AI，請它幫你寫。", `<button class="btn small" data-action="themeGuide">${t("打開")}</button>`, { key: "te-guide" })}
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
      <section class="panel" style="--i:2" data-key="theme-keys">
        <div class="panel-head"><div><h2>${t("快捷鍵")}</h2><p>${t("在任何地方按下就換主題。")}</p></div></div>
        <div class="form prefs">
          ${row("切換到下一個主題", "照上面的順序，最後一個之後回到第一個。", hotkeyCtl("nextTheme"), { key: "hk-nexttheme", stack: true })}
          ${S.themes.map((th) => row(t("換成主題「{name}」", { name: th.name }), "", hotkeyCtl("theme:" + th.id), { key: "hk-t-" + th.id, stack: true })).join("")}
        </div>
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
