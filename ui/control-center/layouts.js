"use strict";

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

/** A layout that's gone leaves the open list at once. Only its row goes: the list isn't drawn
    again, so a name being typed in another row stays. */
function dropLayoutRows() {
  if (!sheet || sheet.kind !== "layoutManage") return;
  const there = new Set((S.layouts || []).map((l) => "lay-" + l.id));
  if (!there.size) return closeSheet();
  for (const row of document.querySelectorAll("#sheet .lay-row:not(.leaving)")) {
    if (there.has(row.dataset.key)) continue;
    const focused = row.contains(document.activeElement), next = row.nextElementSibling || row.previousElementSibling;
    row.classList.add("leaving");
    row.inert = true;
    if (focused) (next?.querySelector(".btn.danger") || document.querySelector("#sheet .sheet-foot .btn.primary"))?.focus({ preventScroll: true });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { row.remove(); continue; }
    const h = row.offsetHeight, gap = parseFloat(getComputedStyle(row.parentElement).rowGap) || 0;
    row.animate([{ height: h + "px", marginBottom: 0, opacity: 1 }, { height: 0, marginBottom: -gap + "px", opacity: 0 }], { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" })
      .finished.finally(() => row.remove());
  }
}
