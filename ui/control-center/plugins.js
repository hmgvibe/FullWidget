"use strict";

// ───────────────────────── plugins (Core/Plugins.cs) ─────────────────────────

const PLUGIN_STATUS = { running: "運行中", stopped: "沒在運行，組件用到時啟動", unapproved: "等你允許", broken: "一直停下來，已經停止", invalid: "plugin.json 有問題" };

function pluginRows() {
  const list = S.plugins || [];
  let html = row("自己寫插件", "你自己寫的小程式，讓你自己寫的組件做到 FullWidget 還做不到的事。組件用到時才啟動，不上市場。插件文檔可以整份交給 AI，讓它幫你寫。",
    `<button class="btn small" data-action="pluginNew">${t("新建插件")}</button><button class="btn small quiet" data-action="pluginGuide">${t("插件文檔")}</button><button class="btn small quiet" data-action="pluginFolder">${t("打開資料夾")}</button>`, { key: "plugins" });
  for (const p of list) {
    const status = p.status === "unapproved" && p.changed ? t("plugin.json 改過了，等你再允許") : t(PLUGIN_STATUS[p.status] || p.status);
    const users = p.users.length ? " · " + t("{names} 在用", { names: p.users.join("、") }) : "";
    const n = esc(p.name);
    const acts = p.status === "unapproved" ? `<button class="btn small primary" data-action="pluginAllow" data-name="${n}">${t("允許")}</button>`
      : p.status === "running" ? `<button class="btn small" data-action="pluginRestart" data-name="${n}">${t("重新啟動")}</button><button class="btn small quiet" data-action="pluginStop" data-name="${n}">${t("停止")}</button>`
      : p.status === "broken" ? `<button class="btn small" data-action="pluginRestart" data-name="${n}">${t("重新啟動")}</button>` : "";
    html += `<div class="row plugin" data-key="plugin-${n}">
      <div class="lab"><span class="pdot ${esc(p.status)}"></span>${esc(p.title)}${p.official ? `<span class="official">${t("官方")}</span>` : ""}${p.version ? `<span class="pname">v${esc(p.version)}</span>` : p.title.toLowerCase() !== p.name ? `<span class="pname">${n}</span>` : ""}
        <small>${esc(status + users)}${p.description ? `<br>${esc(p.description)}` : ""}</small>
        ${p.problem && p.status !== "running" ? `<small class="pproblem">${esc(p.problem)}</small>` : ""}</div>
      <div class="ctl"><span class="path" title="${esc(p.run)}">${esc(p.run)}</span>${acts}<button class="btn small quiet" data-action="pluginFolder" data-name="${n}">${t("資料夾")}</button></div>
    </div>`;
  }
  return html;
}

function sheetPluginNew() {
  return `<div class="sheet-head"><div><h2 id="sheet-title">${t("新建插件")}</h2></div></div>
    <div class="sheet-body">
      <label class="field-label" for="new-name">${t("名稱")}</label>
      <input class="field wide" id="new-name" maxlength="40" placeholder="${esc(t("例如：obs"))}" autocomplete="off" spellcheck="false" autofocus>
      <p class="fine">${t("會在插件資料夾建立一個能運行的 PowerShell 插件並打開資料夾。用英文名稱，組件裏就用這個名字找到它。")}</p>
      <p class="sheet-error" id="new-error" hidden></p>
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetPluginCreate">${t("建立")}</button></div>`;
}

function sheetPluginGet(p) {
  const update = p.installed && pluginState(p) === "update";
  return `<div class="sheet-head"><span class="tile big plug">${PLUG_ICON}</span><div style="min-width:0"><h2 id="sheet-title">${update ? t("更新官方插件「{name}」？", { name: esc(p.name) }) : t("安裝官方插件「{name}」？", { name: esc(p.name) })}</h2>
      <div class="meta"><span class="official">${t("官方")}</span> · <span class="num">v${esc(p.version)}${update ? ` ← v${esc(p.installed)}` : ""}</span></div></div></div>
    <div class="sheet-body">
      <p class="desc">${esc(p.description || "")}</p>
      <p class="desc">${t("插件會用你的身份在這台電腦上運行下面這個命令，組件用到它時才啟動。它是 FullWidget 官方做的，原始碼在 FullWidget 市場上公開。")}</p>
      <pre class="cmd">${esc(p.run)}</pre>
    </div>
    <div class="sheet-foot"><span class="file"><button class="link" data-action="mPage" data-url="${esc(p.page)}">${t("看原始碼")}</button></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetPluginGet">${update ? t("更新") : t("安裝")}</button></div>`;
}

function sheetPluginAllow(p) {
  return `<div class="sheet-head"><span class="tile big missing">!</span><div style="min-width:0"><h2 id="sheet-title">${t("允許插件「{name}」？", { name: esc(p.title) })}</h2>
      <div class="meta num">${esc(S.pluginsDir + "\\" + p.name)}</div></div></div>
    <div class="sheet-body">
      <p class="desc">${t("允許後，你的組件用到它時，FullWidget 會用你的身份運行下面這個命令。它能做你在這台電腦上能做的任何事，例如讀寫檔案、連網。")}</p>
      <pre class="cmd">${esc(p.run)}</pre>
      <p class="fine">${t("只允許你自己寫的、或你清楚它在做什麼的插件。plugin.json 改過之後要再允許一次。")}</p>
    </div>
    <div class="sheet-foot"><span class="file"></span>
      <button class="btn quiet" data-action="sheetCancel">${t("取消")}</button>
      <button class="btn primary" data-action="sheetPluginAllow">${t("允許")}</button></div>`;
}
