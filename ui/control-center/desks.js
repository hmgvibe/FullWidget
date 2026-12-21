"use strict";

// ───────────────────────── desks (.fwdesk, App.Desks.cs) ─────────────────────────

/** Where to start: export this desktop, or import one. */
function sheetDeskStart() {
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("桌面方案")}</h2>
      <div class="meta">${t("把整個桌面存成一個 .fwdesk 檔案，別人一鍵就能套用")}</div></div></div>
    <div class="sheet-body">
      <div class="dx-start">
        <button class="dx-choice wide" data-action="deskAiOpen">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l1.6 4.4 4.4 1.6-4.4 1.6L12 15.5l-1.6-4.4L6 9.5l4.4-1.6zM18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8zM5.5 15l.6 1.6 1.6.6-1.6.6-.6 1.6-.6-1.6-1.6-.6 1.6-.6z"/></svg>
          <b>${t("用一句話排桌面")}</b><small>${t("在 AI 工坊裏說想要什麼樣的桌面，AI 挑組件和主題，FullWidget 看著你的桌布排好，不擋人臉。先看看再套用。")}</small></button>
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
