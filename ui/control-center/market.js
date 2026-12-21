"use strict";

// ── the online market (Core/Market.cs) ──
let market = null;      // { widgets, site, offline } from the host
let marketErr = "", marketBusy = false, installing = null;

function loadMarket(refresh) {
  if (marketBusy) return;
  marketBusy = true;
  marketErr = "";
  render();
  call("market.list", { refresh: !!refresh })
    .then((r) => { market = r; })
    .catch((e) => { marketErr = e.message; })
    .finally(() => { marketBusy = false; render(); });
}

/** "1.10.0" vs "1.9.2", by numbers. */
function cmpVer(a, b) {
  const p = (v) => String(v).split(/[-+]/)[0].split(".").map((x) => parseInt(x, 10) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return Math.sign(d); }
  return 0;
}
/** "new", "update", "installed" or "builtin" (a built-in widget has that id). */
function marketState(w) {
  const have = widgetOf(w.id);
  return !have ? "new" : have.builtin ? "builtin" : cmpVer(w.version, have.version) > 0 ? "update" : "installed";
}
const marketList = () => (market ? market.widgets.filter((w) => marketState(w) !== "builtin") : []);
const marketPlugins = () => (market && market.plugins) || [];
const pluginState = (p) => (!p.installed ? "new" : cmpVer(p.version, p.installed) > 0 ? "update" : "installed");
const marketThemes = () => (market && market.themes) || [];
const marketDesks = () => (market && market.desks) || [];
const updatesCount = () => marketList().filter((w) => marketState(w) === "update").length + marketPlugins().filter((p) => pluginState(p) === "update").length
  + marketThemes().filter((th) => pluginState(th) === "update").length;

/** A theme in the market: its picture, what it builds on, install, update or use. */
function themeMarketCard(th, n) {
  const st = pluginState(th);
  const busy = installing === "theme:" + th.id;
  const btn = st === "new" || st === "update"
    ? `<button class="btn primary small" data-action="mTheme" data-id="${esc(th.id)}"${busy ? " disabled" : ""}>${busy ? t("下載中…") : st === "update" ? t("更新到 v{v}", { v: esc(th.version) }) : t("安裝")}</button>`
    : th.id === S.themeId ? `<span class="have">${t("使用中")}</span>`
    : `<button class="btn small" data-action="mThemeUse" data-id="${esc(th.id)}">${t("使用")}</button>`;
  const left = st === "new" ? `<span class="num">${esc(kb(th.bytes))}</span>` : t("已安裝 v{v}", { v: esc(th.installed) });
  return `<article class="card${th.preview ? " has-thumb theme-thumb" : ""}" data-key="mt-${esc(th.id)}" style="--i:${n}">
    ${th.preview ? `<div class="thumb"><img src="${esc(th.preview)}" alt="" loading="lazy" draggable="false"></div>` : ""}
    <div class="card-top"><div style="min-width:0"><h3>${esc(th.name)}</h3>
      <div class="by">${esc(th.author || t("第三方"))} · <span class="num">v${esc(th.version)}</span></div></div></div>
    <p>${esc(th.description || "")}</p>
    <div class="perm quiet">${th.base ? t("基於「{name}」，組件為它做的專屬設計照樣有", { name: esc(themeName(th.base)) }) : t("獨立主題：組件顯示基本的樣子")}</div>
    <div class="card-tools"><button class="link" data-action="mPage" data-url="${esc(th.page)}">${t("在網站上看")}</button></div>
    <div class="card-foot"><span class="have">${left}</span>${btn}</div>
  </article>`;
}
const PLUG_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 3v5M15 3v5M6.5 8h11v3.5a5.5 5.5 0 0 1-11 0z"/><path d="M12 17v4"/></svg>';

/** An official plugin in the market: what it is, what it runs, install or update. */
function pluginCard(p, n) {
  const st = pluginState(p);
  const busy = installing === "plugin:" + p.id;
  const btn = st === "installed" ? `<span class="have">${t("已安裝 v{v}", { v: esc(p.installed) })}</span>`
    : `<button class="btn primary small" data-action="mPlugin" data-id="${esc(p.id)}"${busy ? " disabled" : ""}>${busy ? t("下載中…") : st === "update" ? t("更新到 v{v}", { v: esc(p.version) }) : t("安裝")}</button>`;
  return `<article class="card plugin-card" data-key="mp-${esc(p.id)}" style="--i:${n}">
    <div class="card-top"><span class="tile big plug">${PLUG_ICON}</span><div style="min-width:0"><h3>${esc(p.name)}</h3>
      <div class="by"><span class="official">${t("官方")}</span> · <span class="num">v${esc(p.version)}</span></div></div></div>
    <p>${esc(p.description || "")}</p>
    <div class="perm">${t("在你的電腦上運行")}<code>${esc(p.run)}</code></div>
    <div class="card-tools"><button class="link" data-action="mPage" data-url="${esc(p.page)}">${t("看原始碼")}</button></div>
    <div class="card-foot"><span class="have">${st === "new" ? `<span class="num">${esc(kb(p.bytes))}</span>` : st === "update" ? t("已安裝 v{v}", { v: esc(p.installed) }) : ""}</span>${btn}</div>
  </article>`;
}
const kb = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

/** The widget's picture in the global theme and the app's language, falling back like the library does. */
function previewFor(w) {
  if (!w.preview) return null;
  if (!w.preview.includes("{")) return w.preview;
  const want = (th, l) => w.preview.replace("{theme}", th).replace("{lang}", l);
  const have = new Set(w.previews || []);
  const tries = [want(S.themeId, LANG), want(S.themeId, "en"), want(S.themeId, "zh-TW"), ...S.themes.map((th) => want(th.id, LANG))];
  return tries.find((u) => have.has(u)) || (w.previews && w.previews[0]) || null;
}

function marketCard(w, n) {
  const st = marketState(w), have = widgetOf(w.id);
  const perms = w.permissions.length ? `<div class="perm">${t("需要：")}${list(w.permissions.map((p) => `<span class="nb">${esc(permName(p))}</span>`))}</div>`
    : `<div class="perm quiet">${t("不需要任何權限")}</div>`;
  const img = previewFor(w);
  const thumb = img ? `<div class="thumb"><img src="${esc(img)}" alt="" loading="lazy" draggable="false"></div>` : "";
  const busy = installing === w.id;
  const label = busy ? t("下載中…") : st === "update" ? t("更新到 v{v}", { v: esc(w.version) }) : t("安裝");
  const btn = st === "new" || st === "update"
    ? `<button class="btn primary small" data-action="mInstall" data-widget="${esc(w.id)}"${busy ? " disabled" : ""}>${label}</button>`
    : `<button class="btn small" data-action="add" data-widget="${esc(w.id)}">${t("放到桌面")}</button>`;
  const left = st === "new" ? `<span class="num">${esc(kb(w.bytes))}</span>` : t("已安裝 v{v}", { v: esc(have.version) });
  return `<article class="card${img ? " has-thumb" : ""}" data-key="m-${w.id}" style="--i:${n}">${thumb}
    <div class="card-top">${img ? "" : w.icon ? `<span class="tile big"><img src="${esc(w.icon)}" alt=""></span>` : ""}<div style="min-width:0"><h3>${esc(w.name)}</h3>
      <div class="by">${esc(w.author || t("第三方"))} · <span class="num">v${esc(w.version)}</span></div></div></div>
    <p>${esc(w.description || "")}</p>${perms}
    <div class="card-tools"><button class="link" data-action="mPage" data-url="${esc(w.page)}">${t("在網站上看")}</button></div>
    <div class="card-foot"><span class="have">${left}</span>${btn}</div>
  </article>`;
}

/** The market's tabs: what each one lists, and how to search it. */
const MARKET_TABS = [
  ["widgets", "組件", "搜尋組件"],
  ["plugins", "插件", "搜尋插件"],
  ["desks", "桌面方案", "搜尋桌面方案"],
  ["themes", "主題", "搜尋主題"],
];
let mquery = ""; // search text in the market; not remembered

/** What can be updated, per tab. */
function marketUpdates() {
  return {
    widgets: marketList().filter((w) => marketState(w) === "update").length,
    plugins: marketPlugins().filter((p) => pluginState(p) === "update").length,
    desks: 0,
    themes: marketThemes().filter((th) => pluginState(th) === "update").length,
  };
}

/** A card that says how to put one's own on the market. */
function submitCard(title, text) {
  return `<article class="card dev" data-key="m-dev" style="--i:0">
      <div class="card-top"><div><h3>${t(title)}</h3><div class="by">GitHub</div></div></div>
      <p>${t(text)}</p>
      <div class="card-foot wrap"><button class="btn small" data-action="mSite">${t("怎樣投稿")}</button></div>
    </article>`;
}

/** The FullWidget market: widgets, plugins, desks and themes, a tab each. */
function pageMarket() {
  if (!market && !marketBusy && !marketErr) setTimeout(() => loadMarket(false));
  const tab = MARKET_TABS.some(([k]) => k === ui.mtab) ? ui.mtab : "widgets";
  const words = mquery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const has = (text) => words.every((x) => text.toLowerCase().includes(x));
  const counts = { widgets: marketList().length, plugins: marketPlugins().length, desks: marketDesks().length, themes: marketThemes().length };
  const ups = marketUpdates();
  const tabs = `<div class="tabs market-tabs" role="tablist" data-key="mtabs"><div class="tabs-mark"></div>${MARKET_TABS.map(([k, label]) =>
    `<button role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-action="mtab" data-tab="${k}">${t(label)}${market ? `<span class="num">${counts[k]}</span>` : ""}${ups[k] ? `<span class="badge" title="${esc(t("{n} 個可以更新", { n: ups[k] }))}">${ups[k]}</span>` : ""}</button>`).join("")}</div>`;
  let chips = "", body;
  if (!market && (marketBusy || !marketErr)) body = `<div class="none" data-key="m-wait">${t("正在讀取 FullWidget 市場…")}</div>`;
  else if (!market) body = `<div class="none" data-key="m-err">${esc(marketErr)}<br><button class="btn small" data-action="mRefresh" style="margin-top:12px">${t("重試")}</button></div>`;
  else {
    const note = market.offline ? `<div class="market-note" data-key="m-off">${t("連不上 FullWidget 市場，顯示的是上次的清單。")}</div>` : "";
    const none = (kind) => `<div class="none" data-key="m-none-${tab}">${words.length ? t("沒有名稱或說明含「{q}」的{kind}", { q: esc(mquery.trim()), kind: t(kind) }) : t("市場裏還沒有{kind}。", { kind: t(kind) })}</div>`;
    let n = 1, cards = "";
    if (tab === "widgets") {
      const all = marketList();
      const cats = CATS.filter(([c]) => all.some((w) => w.category === c));
      if (ui.mcat && !cats.some(([c]) => c === ui.mcat)) ui.mcat = null;
      const found = all.filter((w) => (!ui.mcat || w.category === ui.mcat) && has(`${w.id} ${w.name} ${w.description} ${w.author}`));
      // updates first, then the newest
      const sorted = [...found.filter((w) => marketState(w) === "update"), ...found.filter((w) => marketState(w) !== "update").sort((a, b) => String(b.updated).localeCompare(String(a.updated)))];
      cards = sorted.map((w) => marketCard(w, n++)).join("") || none("組件");
      chips = all.length ? [[null, "全部", all.length], ...cats.map(([c, l]) => [c, l, all.filter((w) => w.category === c).length])]
        .map(([c, l, k]) => `<button class="chip${(ui.mcat || null) === c ? " on" : ""}" data-action="mcat" data-cat="${c || ""}">${t(l)}<span class="num">${k}</span></button>`).join("") : "";
      body = note + submitCard("把你的組件放上市場", "寫好的組件可以投稿到 FullWidget 市場，審核通過後大家都能在這裏安裝。") + cards;
    } else if (tab === "plugins") {
      cards = marketPlugins().filter((p) => has(`${p.id} ${p.name} ${p.description}`)).map((p) => pluginCard(p, n++)).join("") || none("插件");
      body = note + `<div class="gallery-head" data-key="mh-plugins"><span>${t("FullWidget 自己做的插件，讓組件拿到更多資料。只收官方的，原始碼都公開。")}</span></div>` + cards;
    } else if (tab === "desks") {
      cards = marketDesks().filter((dk) => has(`${dk.id} ${dk.name} ${dk.description} ${dk.author}`))
        .sort((a, b) => String(b.updated).localeCompare(String(a.updated))).map((dk) => deskMarketCard(dk, n++)).join("") || none("桌面方案");
      body = note + `<div class="gallery-head" data-key="mh-desks"><span>${t("整套桌面：組件、主題和桌布。先看看放在你螢幕上的樣子，套用時存成新的佈局方案。")}</span></div>`
        + submitCard("把你的桌面放上市場", "在「我的組件 → 桌面方案…」匯出，再投稿到 FullWidget 市場，審核通過後大家都能一鍵套用。") + cards;
    } else {
      // updates first, then the newest
      cards = marketThemes().filter((th) => has(`${th.id} ${th.name} ${th.description} ${th.author}`))
        .sort((a, b) => (pluginState(b) === "update") - (pluginState(a) === "update") || String(b.updated).localeCompare(String(a.updated)))
        .map((th) => themeMarketCard(th, n++)).join("") || none("主題");
      body = note + `<div class="gallery-head" data-key="mh-themes"><span>${t("換掉所有組件的外觀。裝好後在「主題」頁切換。")}</span></div>`
        + submitCard("把你的主題放上市場", "在「主題」頁另存、編輯好的主題，可以投稿到 FullWidget 市場，審核通過後大家都能安裝。") + cards;
    }
  }
  const placeholder = t((MARKET_TABS.find(([k]) => k === tab) || MARKET_TABS[0])[2]);
  return `<div class="page-head" data-key="h-market"><h1>${t("FullWidget 市場")}</h1>
      <div class="head-tools">
        <label class="search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></svg>
          <input class="field" id="market-search" type="search" value="${esc(mquery)}" placeholder="${esc(placeholder)}" aria-label="${esc(placeholder)}" spellcheck="false" autocomplete="off"></label>
        <button class="btn quiet" data-action="mRefresh"${marketBusy ? " disabled" : ""}>${t("重新整理")}</button>
        <button class="btn" data-action="mSite">${t("在網站上看")}</button>
      </div></div>
    ${tabs}
    ${chips ? `<div class="cats" data-key="cats-m">${chips}</div>` : ""}
    <div class="gallery scroll stagger" data-key="gallery-m-${tab}">${body}</div>`;
}
