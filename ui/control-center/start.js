"use strict";
/* Starts the page once every script has loaded: the table of pages, then asks FullWidget for the state. */

// the automation's page is in auto.js
const PAGES = { mine: pageMine, add: pageAdd, market: pageMarket, themes: pageThemes, auto: () => pageAuto(), settings: pageSettings };

if (host) {
  host.addEventListener("message", (e) => {
    const msg = e.data || {};
    if (msg.id !== undefined) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      msg.e !== undefined ? p.reject(new Error(msg.e)) : p.resolve(msg.r);
    } else if (msg.ev === "state") {
      clearTimeout(loadTimer);
      if (!S) try { sessionStorage.removeItem("fw-reload"); } catch { /* fine */ }
      S = msg.d;
      if (typeof auKeepUnsaved === "function") auKeepUnsaved(S); // a rule changed here meanwhile stays as it is here (auto.js)
      LANG = S.lang || "zh-TW";
      try { render(); dropLayoutRows(); } catch (err) { console.error(err); loadFailed(); }
      offerStable();
    } else if (msg.ev === "stateError") {
      if (S) toast(t("沒有成功：{msg}", { msg: msg.d })); else loadFailed();
    } else if (msg.ev === "select") {
      flushEdits();
      disarm();
      Object.assign(ui, { page: "mine", sel: msg.d });
      remember();
      render();
    } else if (msg.ev === "page") {
      flushEdits();
      disarm();
      const want = msg.d === "online" ? "market" : msg.d;
      ui.page = want === "create" ? "add" : PAGE_NAMES.includes(want) ? want : "mine";
      remember();
      render();
      if (ui.page === "market") { market = null; loadMarket(false); } // the host just read the list: show what it found
      if (msg.d === "create" && !sheet) openSheet("create", {});
    } else if (msg.ev === "install") {
      if (sheet && sheet.kind === "install" && sheet.data.token !== msg.d.token) api("package.cancel", { token: sheet.data.token });
      openSheet("install", msg.d);
    } else if (msg.ev === "themeInstall") {
      if (sheet && sheet.kind === "themeInstall" && sheet.data.token !== msg.d.token) call("theme.cancelPending", { token: sheet.data.token }).catch(() => {});
      openSheet("themeInstall", msg.d);
    } else if (msg.ev === "deskImport") {
      // a desk to look at (again, after a change): the wallpaper choice stays while it's the same one
      const was = sheet && sheet.kind === "deskImport" ? sheet.data : null;
      if (was && was.token !== msg.d.token) call("desk.cancel", { token: was.token }).catch(() => {});
      openSheet("deskImport", { ...msg.d, useWallpaper: was && was.token === msg.d.token ? was.useWallpaper : false });
    } else if (msg.ev === "deskAction") {
      // the buttons over the screen: apply from there, or just come back
      if (msg.d === "apply") applyDesk();
    } else if (msg.ev === "installError") {
      openSheet("error", msg.d);
    } else if (msg.ev === "consent") {
      openSheet("allow", msg.d);
    }
  });
  // ready, and again in case the first one was lost while the page was starting
  host.postMessage({ m: "ready" });
  for (const ms of [1500, 3500]) setTimeout(() => { if (!S) host.postMessage({ m: "ready" }); }, ms);
}
// if nothing has come in 6 seconds (bridge or not), say so with a way to try again
loadTimer = setTimeout(loadFailed, 6000);
