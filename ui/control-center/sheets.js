"use strict";

// ───────────────────────── dialogs, drawn in the page ─────────────────────────

let sheet = null; // { kind, data }
let sheetOpener = null; // what had the keyboard when a sheet opened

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
  // a preview starting empty: asked once, the button in Settings stays
  if (sheet && sheet.kind === "restore" && sheet.data.fromStable) call("preview.answered").catch(() => {});
  sheet = null;
  renderSheet();
}

const SHEETS = { install: sheetInstall, allow: sheetAllow, create: sheetCreate, error: sheetError, pluginNew: sheetPluginNew, pluginAllow: sheetPluginAllow, pluginGet: sheetPluginGet,
  layoutNew: sheetLayoutNew, layoutManage: sheetLayoutManage, restore: sheetRestore, themeSaveAs: sheetThemeSaveAs, themeInstall: sheetThemeInstall,
  deskStart: sheetDeskStart, deskExport: sheetDeskExport, deskImport: sheetDeskImport };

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
    const inside = box.contains(document.activeElement) || document.activeElement === document.body;
    box.classList.remove("show");
    box.setAttribute("aria-hidden", "true");
    // the keyboard goes back to what opened it
    if (inside && sheetOpener?.isConnected) sheetOpener.focus({ preventScroll: true });
    sheetOpener = null;
    return;
  }
  const html = SHEETS[sheet.kind](sheet.data);
  if (!html) { sheet = null; return renderSheet(); }
  // drawn again (a choice in it changed): it stays scrolled where it was, and focus stays put
  const again = box.classList.contains("show") && box.dataset.kind === sheet.kind;
  const top = again ? box.querySelector(".sheet-body")?.scrollTop || 0 : 0;
  const focusables = () => [...box.querySelectorAll("button, input, select, textarea, [tabindex]")];
  const had = again ? focusables().indexOf(document.activeElement) : -1;
  if (!box.classList.contains("show") && !box.contains(document.activeElement)) sheetOpener = document.activeElement;
  box.innerHTML = `<div class="sheet sheet-${sheet.kind}" role="dialog" aria-modal="true" aria-labelledby="sheet-title">${html}</div>`;
  box.dataset.kind = sheet.kind;
  box.classList.add("show");
  box.removeAttribute("aria-hidden");
  if (top) box.querySelector(".sheet-body").scrollTop = top;
  placeMarks();
  if (had >= 0) focusables()[had]?.focus({ preventScroll: true });
  keyNavRefresh();
  if (again) return;
  const focus = box.querySelector("[autofocus]") || box.querySelector(".sheet-foot .btn.primary")
    || [...box.querySelectorAll(".sheet-body button, .sheet-foot .btn")].find(usable);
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
      if (a.dataset.busy) return; // not disabled: the keyboard would lose its place
      a.dataset.busy = "1";
      call("layout.delete", { id: a.dataset.id }).then(() => {
        if (l) toast(t("已刪除「{name}」", { name: l.name }));
        S.layouts = (S.layouts || []).filter((x) => x.id !== a.dataset.id); // the host's new state follows
        dropLayoutRows();
      }).catch((e) => { delete a.dataset.busy; toast(t("沒有成功：{msg}", { msg: e.message })); });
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
  if (!sheet) return;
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
    const f = [...$("sheet").querySelectorAll("button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select")].filter((x) => x.tabIndex >= 0);
    if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
    else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
});
