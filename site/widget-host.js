/* A small stand-in for the FullWidget app, so a real built-in widget can run on this page.
   The widget's own HTML, CSS and JS are loaded unchanged into an iframe; this file plays the
   part of the app: it injects the SDK and theme like the app does, answers the widget's calls
   (settings, storage in this browser, nothing that touches the network or the PC), and can change
   the theme and look on the fly. */
(function () {
  "use strict";

  // What the app injects for each built-in theme (read from FullWidget 1.2.0).
  const THEMES = {
    instrument: ":root{--w-system-accent:#4cc2ff;--w-bg:rgba(16,18,22,0.74);--w-bg-solid:rgb(16,18,22);--w-fg:#e9ecef;--w-accent:#7de2c4;--w-radius:22px;--w-padding:18px;}",
    type: ":root{--w-system-accent:#4cc2ff;--w-bg:rgba(10,15,36,0);--w-bg-solid:rgb(10,15,36);--w-fg:#ffffff;--w-accent:#4cc2ff;--w-radius:18px;--w-padding:12px;--w-shadow:0 0 0 transparent;}",
    paper: ":root{--w-system-accent:#4cc2ff;--w-bg:rgba(243,238,227,1);--w-bg-solid:rgb(243,238,227);--w-fg:#1f1c18;--w-accent:#c23b2b;--w-radius:4px;--w-padding:18px;}",
  };

  let root = document.baseURI;
  const abs = (p) => new URL(p, root).href;
  let seq = 0;

  // ── custom themes (FullWidget 2.0): { id, base, href, appearance } ──
  // A theme built on a built-in one (base) starts from that one's values and loads its theme.css
  // first, then its own (href); one without a base loads only its own. The variables are worked
  // out the way the app does it (src/FullWidget/Core/Appearance.cs).
  const DEFAULTS = { style: "transparent", background: "#161822", backgroundOpacity: 0.62, textColor: "#ffffff", accentColor: "#4cc9f0",
    fontFamily: "", fontScale: 1, radius: 16, shadow: true, padding: 16, opacity: 1 };
  const SYSTEM_ACCENT = "#4cc2ff";
  const baseValues = {};
  async function valuesOf(id) {
    if (!(id in baseValues)) baseValues[id] = fetch(abs(`sdk/themes/${id}/theme.json`)).then((r) => r.json()).then((j) => j.appearance || {}).catch(() => ({}));
    return baseValues[id];
  }
  const clamp = (v, lo, hi, d) => Math.min(hi, Math.max(lo, typeof v === "number" ? v : d));
  const safe = (s) => String(s).replace(/[;{}<>\\]/g, "");
  const f = (v) => String(Math.round(v * 1000) / 1000);
  function rgb(s) {
    let h = String(s || "").trim().replace(/^#/, "");
    if (h.length === 3) h = [...h].map((c) => c + c).join("");
    const n = parseInt(h.slice(0, 6), 16);
    return /^[0-9a-f]{6,8}$/i.test(h) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [22, 24, 34];
  }
  function cssVars(layer) {
    const all = { ...DEFAULTS, ...layer };
    if (all.accentColor === "system") all.accentColor = SYSTEM_ACCENT;
    const out = [`--w-system-accent:${SYSTEM_ACCENT}`];
    if ("background" in layer || "backgroundOpacity" in layer || "style" in layer) {
      const [r, g, b] = rgb(all.background);
      const op = clamp(all.backgroundOpacity, 0, 1, 0.62) * (all.style === "frosted" ? 0.45 : all.style === "snapshot" ? 0.8 : 1);
      out.push(`--w-bg:rgba(${r},${g},${b},${f(op)})`, `--w-bg-solid:rgb(${r},${g},${b})`);
    }
    if ("textColor" in layer) out.push(`--w-fg:${safe(all.textColor)}`);
    if ("accentColor" in layer) out.push(`--w-accent:${safe(all.accentColor)}`);
    if (layer.fontFamily) out.push(`--w-font:${safe(layer.fontFamily)},var(--w-font-fallback)`);
    if ("fontScale" in layer) out.push(`--w-font-scale:${f(clamp(layer.fontScale, 0.5, 3, 1))}`);
    if ("radius" in layer) out.push(`--w-radius:${f(clamp(layer.radius, 0, 64, 16))}px`);
    if ("padding" in layer) out.push(`--w-padding:${f(clamp(layer.padding, 0, 64, 16))}px`);
    if ("opacity" in layer) out.push(`--w-opacity:${f(clamp(layer.opacity, 0.1, 1, 1))}`);
    return `:root{${out.join(";")};}`;
  }
  /** What the app sends a page for a theme: a built-in id, or a custom theme as above. `look`:
      one widget's own appearance values on top (FullWidget's desk preview). */
  async function themeInfo(theme, look) {
    const pick = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k]) => k in DEFAULTS));
    if (typeof theme === "string") {
      const id = THEMES[theme] ? theme : "instrument";
      if (!Object.keys(pick(look)).length)
        return { theme: id, themeBase: id, themeId: id, themeHref: abs(`sdk/themes/${id}/theme.css`), themeHref2: "", themeCss: THEMES[id] };
      theme = { id, base: id, appearance: {} };
    }
    const base = theme.base && THEMES[theme.base] ? theme.base : null;
    const layer = { ...(base ? pick(await valuesOf(base)) : {}), ...pick(theme.appearance), ...pick(look) };
    return {
      theme: base || theme.id, themeBase: base || "", themeId: theme.id,
      themeHref: base ? abs(`sdk/themes/${base}/theme.css`) : theme.href || "data:text/css,",
      themeHref2: base ? theme.href || "" : "",
      themeCss: cssVars(layer),
    };
  }

  /**
   * Runs a built-in widget in `frame` (an <iframe>).
   * options: folder ("clock"), locale, theme (a built-in id, or a custom theme: { id, base, href, appearance }),
   * settings (overrides), size {width, height} in CSS px,
   * root (where widgets/ and sdk/ are; default: this page's folder), head (extra HTML placed in
   * the widget's <head> before anything else, e.g. a fixed clock for the promo video),
   * storage (starting contents, kept in memory only), calls (more host calls: { "system.subscribe": fn }),
   * look (this widget's own appearance values) and css (its own CSS), as a widget set up in the app has them,
   * card (true: the theme's own shadow and card style too, with the room the app leaves around the
   * card for the shadow, 20px on each side when it has one: the frame has to be that much bigger).
   * Returns { setTheme(theme), setLook(css), send(event, data) }.
   */
  async function mount(frame, options) {
    if (options.root) root = new URL(options.root, document.baseURI).href;
    const id = "w" + ++seq;
    const base = abs(`widgets/${options.folder}/`);
    const manifest = await (await fetch(base + "widget.json")).json();
    // the app serves the SDK's other files (places.js, lunar.js) to widgets under /__fw/: here
    // they come from sdk/
    const html = (await (await fetch(base + (manifest.entry || "index.html"))).text())
      .replace(/(\bsrc\s*=\s*["'])\/__fw\//gi, (_, a) => a + abs("sdk/"));

    const settings = {};
    // a default may be given per language ({ "zh-TW": …, "en": … }), as the app resolves it
    const loc = options.locale || "zh-TW";
    const pickLang = (v) => (v && typeof v === "object" && !Array.isArray(v) && ("zh-TW" in v || "en" in v) ? v[loc] ?? v.en ?? v["zh-TW"] : v);
    for (const s of manifest.settings || []) if (s.key) settings[s.key] = pickLang(s.default);
    Object.assign(settings, options.settings || {});
    const storeKey = `fw-site:${options.folder}`;
    const keep = !options.storage; // given contents (the promo) aren't saved in this browser
    const store = options.storage ? JSON.parse(JSON.stringify(options.storage)) : JSON.parse(localStorage.getItem(storeKey) || "{}");
    const save = () => { if (keep) localStorage.setItem(storeKey, JSON.stringify(store)); };

    let theme = options.theme || "instrument";
    let look = "";
    const cardOf = async () => {
      if (!options.card) return { style: "transparent", shadow: false, margin: 0, css: "html:root{--w-margin:0px;--w-shadow:0 0 0 transparent;}" };
      const base = typeof theme === "string" ? theme : theme.base;
      const all = { ...DEFAULTS, ...(base ? await valuesOf(base) : {}), ...(theme.appearance || {}), ...(options.look || {}) };
      const style = all.style === "frosted" ? "frosted" : "transparent", shadow = all.shadow !== false;
      const margin = shadow && style !== "frosted" ? 20 : 0;
      return { style, shadow, margin, css: `html:root{--w-margin:${margin}px;}` };
    };
    const appearance = async () => {
      const card = await cardOf();
      return { ...(await themeInfo(theme, options.look)), style: card.style, shadow: card.shadow, margin: card.margin,
        userCss: card.css + (options.css || "") + look, values: {} };
    };
    const boot = {
      hostVersion: "site", instanceId: id, widgetId: manifest.id, widgetVersion: manifest.version,
      locale: options.locale || "zh-TW", settings, appearance: await appearance(),
      state: { locked: true, layer: "desktop", clickThrough: false, edit: false, label: "" },
      locked: true, layer: "desktop", clickThrough: false, resizable: false,
      size: { width: manifest.size.width, height: manifest.size.height, grow: manifest.size.grow || 0 },
      developer: false, permissions: [],
    };

    // the page's side of the message channel
    const deliver = (msg) => frame.contentWindow && frame.contentWindow.__fwDeliver && frame.contentWindow.__fwDeliver(msg);
    const calls = {
      "storage.get": (p) => store[p.key] ?? null,
      "storage.set": (p) => { store[p.key] = p.value; save(); return null; },
      "storage.remove": (p) => { delete store[p.key]; save(); return null; },
      "storage.keys": () => Object.keys(store),
      "settings.set": (p) => { Object.assign(settings, p.values || { [p.key]: p.value }); deliver({ ev: "settings", d: { ...settings } }); return null; },
      "text.chinese": (p) => p.text,
      "window.getSize": () => options.size || boot.size,
      ...(options.calls || {}),
    };
    window.__fwHosts = window.__fwHosts || {};
    window.__fwHosts[id] = (msg) => {
      if (msg.id === undefined) return; // "ready", "log", "window.drag": nothing to do on a web page
      const fn = calls[msg.m];
      Promise.resolve().then(() => {
        if (!fn) throw new Error("not available on the website");
        return fn(msg.p || {});
      }).then((r) => deliver({ id: msg.id, r }), (e) => deliver({ id: msg.id, e: e.message }));
    };

    // the widget's side: chrome.webview, the way WebView2 provides it in the app. Inside FullWidget
    // (its desk preview) WebView2 puts its own chrome.webview in frames too, a moment later: this
    // one is fixed in place so the widget talks to this page, not to the app.
    const shim = `<script>(function(){var host=parent.__fwHosts[${JSON.stringify(id)}],ls=[];
      var wv={postMessage:function(m){host(JSON.parse(JSON.stringify(m)))},
      addEventListener:function(t,f){if(t==="message")ls.push(f)},removeEventListener:function(t,f){ls=ls.filter(function(x){return x!==f})}};
      window.chrome=window.chrome||{};
      try{Object.defineProperty(window.chrome,"webview",{get:function(){return wv},set:function(){},enumerable:true,configurable:false})}catch(e){window.chrome.webview=wv}
      window.__fwDeliver=function(m){ls.forEach(function(f){f({data:m})})};})();<\/script>`;
    const a = boot.appearance;
    const head = (options.head || "") + `<base href="${base}">` +
      `<link rel="stylesheet" href="${abs("sdk/base.css")}">` +
      `<link id="__fw_theme_link" rel="stylesheet" href="${a.themeHref}">` +
      `<link id="__fw_theme_link2" rel="stylesheet" href="${a.themeHref2 || "data:text/css,"}">` +
      `<style id="__fw_theme">${a.themeCss}</style>` +
      `<script>window.__FW_BOOT__=${JSON.stringify(boot).replace(/</g, "\\u003c")};<\/script>` + shim +
      `<script src="${abs("sdk/widget-sdk.js")}"><\/script>`;
    const tail = `<style id="__fw_user">${a.userCss}</style>`;
    let doc = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => m + head) : head + html;
    doc = /<\/body>/i.test(doc) ? doc.replace(/<\/body>/i, tail + "</body>") : doc + tail;
    frame.srcdoc = doc;
    await new Promise((r) => frame.addEventListener("load", r, { once: true }));

    const push = async () => deliver({ ev: "appearance", d: await appearance() });
    return {
      async setTheme(t) { if (JSON.stringify(t) !== JSON.stringify(theme)) { theme = t; await push(); } },
      async setLook(css) { if (css !== look) { look = css; await push(); } },
      get theme() { return theme; },
      send(ev, d) { deliver({ ev, d }); },
    };
  }

  window.FWHost = { mount };
})();
