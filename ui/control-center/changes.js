"use strict";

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
    case "auto": return api("automation.on", { on: value });
    case "app":
      if (key === "language") return api("app.language", { lang: value });
      if (key === "uiAccent") return api("app.uiAccent", { color: value });
      if (key === "snapGap") return api("app.snapGap", { gap: value }); // null: back to 12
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
    keyNavRefresh();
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
    let v = el.value.trim();
    if (!v.startsWith("#")) v = "#" + v;
    if (/^#[0-9a-f]{3}$/i.test(v)) v = "#" + [...v.slice(1)].map((c) => c + c).join(""); // #f00 → #ff0000
    const ok = /^#[0-9a-f]{6}$/i.test(v);
    // one it can't read is marked, not just left unused
    el.classList.toggle("bad", !ok && el.value.trim() !== "");
    el.title = ok ? "" : t("顏色寫成 #RRGGBB 或 #RGB，例如 #ff8800");
    if (ok) {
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
  if (a.dataset.action.startsWith("au:")) return autoAction(a);
  switch (a.dataset.action) {
    // one sentence, a whole desk: arranged in the AI workshop (App.DeskAi.cs)
    case "deskAiOpen": closeSheet(); call("workshop.desk").catch(() => {}); break;
    case "goto": go(a.dataset.page); break;
    case "setSec": goSec(a.dataset.sec); break;
    case "themeKeys": ui.themeEdit = null; go("themes"); document.querySelector('[data-key="theme-keys"]')?.scrollIntoView({ block: "start", behavior: "smooth" }); break;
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
    case "accent": api("app.uiAccent", { color: a.dataset.v }); break;
    case "guide": api("app.guide"); break;
    case "startupSettings": api("app.startupSettings"); break;
    case "pluginGuide": api("app.guide", { doc: "plugin" }); break;
    case "themeGuide": api("app.guide", { doc: "theme" }); break;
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
    case "handshop": api("workshop.hand"); break;
    case "handEdit": { const it = S.instances.find((x) => x.id === ui.sel); if (it) api("workshop.handEdit", { widget: it.widget }); break; }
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
    case "aiReport": api("ai.report"); break;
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
    case "hintDone": S.firstRunHint = false; render(); api("app.hintDone").catch(() => {}); break;
    case "copyStable": api("preview.inspectStable").then((r) => { if (r) openSheet("restore", r); }).catch(() => {}); break;
    case "backupFolder": api("backup.folder"); break;
    case "updateCheck": api("app.updateCheck").catch(() => {}); break;
    case "updateInstall": api("app.updateInstall").catch(() => {}); break;
    case "updateCancel": api("app.updateCancel").catch(() => {}); break;
    case "updatePage": api("app.updatePage").catch(() => {}); break;
  }
}
