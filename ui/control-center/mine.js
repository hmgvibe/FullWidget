"use strict";
/* The 我的組件 page: the list of widgets on the desktop, and the editor for the one picked. */

// ───────────────────────── pages ─────────────────────────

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
      <div class="meta">${i.missing ? t("組件已不存在") : i.off ? t("已關閉 · 設定都保留") : i.ruleHidden ? t("自動切換暫時收起來了") : `${layerName(i.layer)} · ${esc(instThemeName(i))}`}</div></span>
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
      <div class="list scroll" style="--i:0" role="group" aria-label="${esc(t("桌面上的組件"))}"><div class="list-mark"></div>${items}</div>
      <section class="editor" style="--i:1">${editor(inst, nm[inst.id])}</section>
    </div>`;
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
        <button class="btn" data-action="identify" title="${esc(t("讓它在桌面上閃兩下；在螢幕外的會移回來"))}">${t("定位")}</button>
        <button class="btn quiet" data-action="reload">${t("重新載入")}</button>
        <button class="btn quiet" data-action="duplicate">${t("複製一份")}</button>
        <button class="btn quiet" data-action="aiEdit" title="${esc(t(i.builtin ? "在 AI 工坊裏複製一份來改" : "在 AI 工坊裏改它"))}">${t("用 AI 改")}</button>
        <button class="btn quiet" data-action="handEdit" title="${esc(t(i.builtin ? "在手搓工坊裏複製一份，自己改程式碼" : "在手搓工坊裏改它的程式碼"))}">${t("手工改")}</button>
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
    ${row("尺寸", t("按 100% 縮放計，寬 {w1}–{w2}，高 {h1}–{h2}；放不下時會移回螢幕內。也可以在桌面上拖右下角。", { w1: round(s.minWidth), w2: round(s.maxWidth), h1: round(s.minHeight), h2: round(s.maxHeight) }),
      `${control({ key: "width", type: "number", min: s.minWidth, max: s.maxWidth, step: 1 }, round(i.width), "size")}<span class="num" style="color:var(--faint)">×</span>
       ${control({ key: "height", type: "number", min: s.minHeight, max: s.maxHeight, step: 1 }, round(i.height), "size")}`, { key: "size" })}
    ${row("位置", "螢幕上的像素位置。直接在桌面上拖動組件來移動。", `<span class="num" style="color:var(--muted)">X ${i.x} · Y ${i.y}</span>`, { key: "pos" })}
    ${row("識別碼", "命令行和組件保存的資料用這個名字。", `<span class="num" style="color:var(--muted);user-select:text">${i.id}</span>`, { key: "id" })}
    ${S.developer ? `<div class="group-title">${t("開發者")}</div>
      ${row("開發者工具", "查看這個組件的頁面、日誌和錯誤。也可以在組件上按 F12。", `<button class="btn small" data-action="devtools">${t("打開")}</button>`, { key: "devtools" })}
      ${i.builtin ? "" : row("組件資料夾", "改裏面的檔案並存檔，這個組件就會重新載入。", `<button class="btn small" data-action="widgetFolder" data-widget="${esc(i.widget)}">${t("打開")}</button>`, { key: "wfolder" })}` : ""}
  </div>`;
}
