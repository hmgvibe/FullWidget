"use strict";
/* The 添加組件 page: the widget library, each widget as a card, and what a widget may do. */

const author = (m) => (m.builtin ? t("內建") : m.own ? t("自己寫的") : esc(m.author || t("第三方")));

/** Widget library groups, as sent by the host in each widget's "category". */
const CATS = [["time", "時間"], ["weather", "天氣"], ["system", "系統"], ["productivity", "效率"], ["info", "資訊"], ["media", "媒體與裝飾"], ["other", "其他"]];
let query = ""; // search text on the add page; not remembered

function card(m, n) {
  const perms = m.builtin || !m.permissions.length ? "" : `<div class="perm">${t("需要：")}${list(m.permissions.map((p) => `<span class="nb">${esc(permName(p))}</span>`))}</div>`;
  const tools = m.builtin ? "" : `<div class="card-tools">
      <button class="link" data-action="export" data-widget="${esc(m.id)}">${t("匯出 .fwz")}</button>
      <button class="link" data-action="widgetFolder" data-widget="${esc(m.id)}">${t("資料夾")}</button>
      <button class="link danger" data-action="uninstall" data-widget="${esc(m.id)}">${t("解除安裝")}</button></div>`;
  // with a preview picture the card leads with it; otherwise with the icon
  const thumb = m.preview ? `<div class="thumb"><img src="${esc(m.preview)}" alt="" loading="lazy" draggable="false"></div>` : "";
  return `<article class="card${m.preview ? " has-thumb" : ""}" data-key="c-${m.id}" style="--i:${n}">${thumb}
    <div class="card-top">${m.preview ? "" : tile(m, true)}<div style="min-width:0"><h3>${esc(m.name)}</h3>
      <div class="by">${author(m)} · <span class="num">v${esc(m.version)}</span></div></div></div>
    <p>${esc(m.description || "")}</p>${perms}${tools}
    <div class="card-foot"><span class="have">${m.count ? t("桌面上有 {n} 個", { n: m.count }) : t("還沒放上桌面")}</span>
      <button class="btn${m.count ? "" : " primary"} small" data-action="add" data-widget="${esc(m.id)}">${m.count ? t("再放一個") : t("放到桌面")}</button></div>
  </article>`;
}

function pageAdd() {
  // someone who has third-party widgets gets told about their updates
  if (!market && !marketBusy && !marketErr && S.catalog.some((m) => !m.builtin && !m.own)) setTimeout(() => loadMarket(false));
  const cats = CATS.filter(([c]) => S.catalog.some((m) => m.category === c));
  if (ui.cat && !cats.some(([c]) => c === ui.cat)) ui.cat = null;
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? S.catalog.filter((m) => words.every((w) => m.search.includes(w))) : null;
  // making one's own comes first: the AI workshop's card and the workbench's, then the widgets
  const make = !found && (!ui.cat || ui.cat === "other");
  let n = make ? 2 : 0;
  let body;
  if (found) {
    body = found.length ? found.map((m) => card(m, n++)).join("")
      : `<div class="none" data-key="none">${t("沒有名稱或說明含「{q}」的組件", { q: esc(query.trim()) })}</div>`;
  } else {
    body = cats.filter(([c]) => !ui.cat || c === ui.cat).map(([c, label]) => {
      const group = S.catalog.filter((m) => m.category === c);
      return `<h2 class="cat-head" data-key="cat-${c}">${t(label)}<span class="num">${group.length}</span></h2>` + group.map((m) => card(m, n++)).join("");
    }).join("");
  }
  const chips = [[null, "全部", S.catalog.length], ...cats.map(([c, l]) => [c, l, S.catalog.filter((m) => m.category === c).length])]
    .map(([c, l, k]) => `<button class="chip${!found && (ui.cat || null) === c ? " on" : ""}" data-action="cat" data-cat="${c || ""}">${t(l)}<span class="num">${k}</span></button>`).join("");
  const problems = !found && S.problems && S.problems.length ? `<section class="problems" data-key="problems">
      <div class="problems-head"><b>${t("{n} 個組件資料夾沒有載入", { n: S.problems.length })}</b>
        <button class="btn quiet small" data-action="openFolder" data-which="widgets">${t("打開組件目錄")}</button></div>
      ${S.problems.map((p) => `<div class="problem"><span class="num">${esc(p.folder)}</span><span>${esc(p.message)}</span></div>`).join("")}
    </section>` : "";
  const ai = !make ? "" : `<article class="card dev ai-card" data-key="c-ai" style="--i:0">
      <div class="card-top"><div><h3>${t("用 AI 做一個")}</h3><div class="by">${t("AI 工坊")}</div></div></div>
      <p>${t("用一般的話描述想要的組件，AI 寫好在工坊裏跑起來，可以接著改，滿意了放上桌面。")}</p>
      <div class="card-foot wrap"><button class="btn primary small" data-action="workshop">${t("打開 AI 工坊")}</button></div>
    </article>`;
  const dev = !make ? "" : `<article class="card dev" data-key="c-dev" style="--i:1">
      <div class="card-top"><div><h3>${t("自己寫一個組件")}</h3><div class="by">HTML / CSS / JS</div></div></div>
      <p>${t("在手搓工坊裏從範本開始寫，旁邊馬上看到效果；也可以新建一個資料夾，用你自己的編輯器寫。")}</p>
      <div class="card-foot wrap"><button class="btn primary small" data-action="handshop">${t("打開手搓工坊")}</button><button class="btn small" data-action="create">${t("新建組件")}</button>
        <button class="btn small" data-action="guide">${t("開發文檔")}</button>
        ${S.developer ? "" : `<button class="btn quiet small" data-action="rescan" title="${esc(t("放進新的組件資料夾後按這裏"))}">${t("重新掃描")}</button>`}</div>
    </article>`;
  return `<div class="page-head" data-key="h-add"><h1>${t("添加組件")}</h1>
      <div class="head-tools">
        <button class="btn tool" data-action="goto" data-page="market" title="${esc(t("更多組件、插件、桌面方案和主題"))}" aria-label="${esc(t("FullWidget 市場"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 9.5 6 4.5h12l1.5 5"/><path d="M4.5 9.5a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0"/><path d="M5.5 11.5v8h13v-8M10 19.5v-4.5h4v4.5"/></svg><span>${t("FullWidget 市場")}</span></button>
        <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>
          <input class="field" id="add-search" type="search" value="${esc(query)}" placeholder="${esc(t("搜尋組件"))}" aria-label="${esc(t("搜尋組件"))}" spellcheck="false" autocomplete="off"></label>
        <button class="btn tool" data-action="import" title="${esc(t("也可以把 .fwz 檔案拖到這個視窗"))}" aria-label="${esc(t("安裝 .fwz 檔案…"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m-4.5-4.5L12 15l4.5-4.5M5 19h14"/></svg><span>${t("安裝 .fwz 檔案…")}</span></button>
        <button class="btn tool" data-action="workshop" title="${esc(t("用一般的話描述，AI 寫好組件"))}" aria-label="${esc(t("用 AI 做…"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/></svg><span>${t("用 AI 做…")}</span></button>
        <button class="btn tool" data-action="create" title="${esc(t("用 HTML / CSS / JS 自己寫一個"))}" aria-label="${esc(t("新建組件…"))}">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg><span>${t("新建組件…")}</span></button>
      </div></div>
    <div class="cats" data-key="cats">${chips}</div>
    <div class="gallery scroll stagger" data-key="gallery">${problems}${ai}${dev}${body}</div>`;
}

function permName(p) {
  if (p === "system") return t("系統資訊");
  if (p === "shell.open") return t("打開網址");
  if (p === "notify") return t("通知");
  if (p === "audio") return t("音量");
  if (p === "media") return t("媒體播放");
  if (p === "shell.launch") return t("打開程式");
  if (p === "shell.run") return t("執行命令");
  if (p.startsWith("plugin:fullwidget.")) return t("官方插件 {name}", { name: pluginTitle(p.slice(7)) });
  if (p.startsWith("plugin:")) return t("插件 {name}", { name: p.slice(7) });
  if (p.startsWith("network:")) return p.slice(8) === "*" ? t("連到任何網站") : t("連網 {host}", { host: p.slice(8) });
  return p;
}

/** An official plugin's name, from the market list or the installed ones. */
function pluginTitle(id) {
  const m = marketPlugins().find((x) => x.id === id) || (S.plugins || []).find((x) => x.name === id);
  return m ? m.name || m.title : id;
}

/** What each permission lets a widget do, for the install and allow dialogs. */
function permInfo(p) {
  if (p === "system") return { icon: "chip", title: t("讀取系統資訊"), desc: t("處理器、記憶體、網速、磁碟和電池的使用情況。") };
  if (p === "shell.open") return { icon: "open", title: t("打開網址"), desc: t("用你的瀏覽器打開網頁或郵件連結。") };
  if (p === "notify") return { icon: "bell", title: t("顯示通知"), desc: t("在螢幕角落彈出 Windows 通知，例如時間到了。") };
  if (p === "shell.launch") return { icon: "open", title: t("打開程式和檔案"), desc: t("打開你電腦上的程式、資料夾和檔案，並讀取它們的名稱和圖標。只在你信任這個組件時允許。"), warn: true };
  if (p === "audio") return { icon: "speaker", title: t("調整音量"), desc: t("讀取和改變系統音量，也可以靜音。") };
  if (p === "media") return { icon: "note", title: t("讀取和控制正在播放的媒體"), desc: t("看到正在播放的歌名、歌手和封面，可以播放、暫停和切換曲目。") };
  if (p === "shell.run") return { icon: "open", title: t("在這台電腦上執行命令"), desc: t("運行 PowerShell 命令或其他程式，能做你能做的任何事。只有你自己寫的組件能有這個權限。"), warn: true };
  if (p.startsWith("plugin:fullwidget.")) return { icon: "chip", title: t("使用官方插件「{name}」", { name: pluginTitle(p.slice(7)) }), desc: t("讀取這個 FullWidget 官方插件提供的資料。插件要另外安裝，在「FullWidget 市場 → 插件」。") };
  if (p.startsWith("plugin:")) return { icon: "chip", title: t("使用插件「{name}」", { name: p.slice(7) }), desc: t("和你的插件交換資料；插件本身要另外在「設定 → 插件」裏允許。"), warn: true };
  const h = p.slice(8);
  if (h === "*") return { icon: "globe", title: t("連到任何網站"), desc: t("可以和任何網站收發資料。"), warn: true };
  if (h.startsWith("*.")) return { icon: "globe", title: t("連到 {host} 和它的子網域", { host: h.slice(2) }), desc: t("和這些網站收發資料。") };
  return { icon: "globe", title: t("連到 {host}", { host: h }), desc: t("和這個網站收發資料。") };
}

const PERM_ICONS = {
  speaker: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z"/><path d="M10 20.5h4"/>',
  chip: '<path d="M6 6h12v12H6z"/><path d="M9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.6 5.2 3.6 8.5s-1 6.1-3.6 8.5c-2.6-2.4-3.6-5.2-3.6-8.5s1-6.1 3.6-8.5z"/>',
  open: '<path d="M13 4.5h6.5V11M19.5 4.5 11 13"/><path d="M10 6.5H4.5v13h13V14"/>',
  note: '<path d="M9.5 17.5V6l9-2v11.5"/><circle cx="7" cy="17.5" r="2.5"/><circle cx="16" cy="15.5" r="2.5"/>',
};

function permList(list, fresh = [], unknown = []) {
  if (!list.length && !unknown.length) {
    return `<div class="perm-none">${t("它不需要任何權限：只顯示自己的內容，不能連網，也讀不到你電腦上的資訊。")}</div>`;
  }
  const items = list.map((p) => {
    const x = permInfo(p);
    return `<li class="${x.warn ? "warn" : ""}"><svg viewBox="0 0 24 24" aria-hidden="true">${PERM_ICONS[x.icon]}</svg>
      <div><b>${esc(x.title)}${fresh.includes(p) ? `<span class="tag">${t("新")}</span>` : ""}</b><small>${esc(x.desc)}</small></div></li>`;
  }).join("") + unknown.map((p) => `<li class="off"><svg viewBox="0 0 24 24" aria-hidden="true">${PERM_ICONS.chip}</svg>
      <div><b>${esc(p)}</b><small>${t("這個版本的 FullWidget 不認得，會被忽略。")}</small></div></li>`).join("");
  return `<div class="perm-title">${t("它可以：")}</div><ul class="perms">${items}</ul>`;
}

/** A theme's picture: the built-in ones ship with the app, the user's have one from the market,
    and one without a picture gets a card drawn in its colours. */
