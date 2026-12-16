"use strict";
/* A theme being designed (theme.js, Windows/WorkshopWindow.Theme.cs), worn by a set of real widgets:
   the installed ones' own pages, run by the website's widget host, with made-up contents. In a frame
   of its own host, so nothing in the theme or the widgets reaches the workshop or the web. The
   workshop sends "theme" whenever the theme, the backdrop or what is compared changes. */
(() => {
  const PARENT = "https://workshop.fullwidget.local";
  const sides = document.getElementById("sides");
  const GAP = 18, PAD = 22, WIDE = 300, LEAST = 0.62;
  // each as wide as the others, and as tall as it needs
  const HEIGHT = { "fullwidget.clock": 150, "fullwidget.todo": 246, "fullwidget.calendar": 300, "fullwidget.sysinfo": 210, "fullwidget.countdown": 170, "fullwidget.pomodoro": 170, "fullwidget.notes": 180, "fullwidget.habits": 176 };
  // two versions side by side have half the room: these say the most
  const FEW = ["fullwidget.clock", "fullwidget.todo", "fullwidget.sysinfo", "fullwidget.countdown"];
  let D = null;
  let shown = []; // one per side: { el, board, cards: [{ el, frame, id, handle }], page }

  const pad = (n) => String(n).padStart(2, "0");
  const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const run = (...days) => days.map((n) => day(-n));

  /** What's in each widget, in the user's language. */
  function contents(locale) {
    const w = (tw, cn, en) => (locale === "zh-CN" ? cn : locale.startsWith("zh") ? tw : en);
    return {
      "fullwidget.todo": { storage: { items: [
        { id: "a", text: w("買牛奶和咖啡豆", "买牛奶和咖啡豆", "Milk and coffee beans"), done: false },
        { id: "b", text: w("回覆週三的郵件", "回复周三的邮件", "Answer Wednesday's email"), done: false },
        { id: "c", text: w("把書還給圖書館", "把书还给图书馆", "Return the library books"), done: true },
        { id: "d", text: w("澆花", "浇花", "Water the plants"), done: false },
      ] } },
      "fullwidget.countdown": { settings: { title: w("去海邊", "去海边", "To the sea"), date: day(24) }, storage: { start: day(-12) } },
      "fullwidget.notes": { storage: { text: w("週末想做的事\n· 整理照片\n· 試那家新的麵包店", "周末想做的事\n· 整理照片\n· 试那家新的面包店", "This weekend\n· Sort the photos\n· Try the new bakery") } },
      "fullwidget.habits": { storage: { habits: [
        { id: "a", name: w("喝八杯水", "喝八杯水", "Eight glasses of water"), done: run(0, 1, 2, 3, 5, 6) },
        { id: "b", name: w("運動 30 分鐘", "运动 30 分钟", "30 minutes of exercise"), done: run(1, 2, 4, 6) },
        { id: "c", name: w("讀書", "读书", "Read"), done: run(0, 1, 2, 3, 4) },
      ] } },
      "fullwidget.pomodoro": { storage: { state: { phase: "focus", running: false, endsAt: 0, remaining: 17 * 60000 + 24000, done: 2, day: day(0), count: 2 } } },
    };
  }

  const valueOf = (page, k, or) => (page.appearance && page.appearance[k] !== undefined ? page.appearance[k] : or);
  const frosted = (page) => valueOf(page, "style", "transparent") === "frosted";
  /** The room around the card for its shadow, as the app gives it (Core/Appearance.cs, MarginDip). */
  const marginOf = (page) => (frosted(page) || valueOf(page, "shadow", true) === false ? 0 : 20);

  window.addEventListener("message", (e) => {
    if (e.origin !== PARENT || e.source !== parent) return;
    if (e.data && e.data.ev === "theme" && e.data.d) show(e.data.d);
  });

  function show(d) {
    const again = !D || D.pages.length !== d.pages.length || D.locale !== d.locale || D.widgets.join() !== d.widgets.join() || D.round !== d.round;
    D = d;
    document.documentElement.lang = d.locale;
    document.body.dataset.backdrop = d.backdrop;
    if (d.backdrop === "wall") document.body.style.setProperty("--back", `url("${d.picture}")`);
    else document.body.style.removeProperty("--back");
    if (again) build();
    shown.forEach((s, i) => wear(s, d.pages[i], d.labels && d.labels[i]));
    fit();
  }

  function build() {
    sides.textContent = "";
    const about = contents(D.locale);
    const list = D.pages.length > 1 ? FEW.filter((id) => D.widgets.includes(id)) : D.widgets;
    shown = D.pages.map((page) => {
      const half = document.createElement("div");
      half.className = "half";
      half.innerHTML = `<div class="side"><div class="board"></div></div><div class="label"></div>`;
      sides.append(half);
      const el = half.querySelector(".side"), name = half.querySelector(".label");
      const board = el.querySelector(".board");
      const cards = list.map((id) => {
        const card = document.createElement("div"), frame = document.createElement("iframe");
        card.className = "card";
        card.dataset.widget = id;
        frame.setAttribute("allowtransparency", "true");
        frame.tabIndex = -1;
        card.append(frame);
        board.append(card);
        return { el: card, frame, id, w: WIDE, h: HEIGHT[id] || 200, handle: null };
      });
      return { el, name, board, cards, page: null, about };
    });
  }

  /** Puts a theme on a side's widgets: they start with it, and change to it once they run. */
  function wear(s, page, label) {
    s.name.textContent = label || "";
    const first = !s.page;
    s.page = page;
    const m = marginOf(page);
    for (const c of s.cards) {
      c.el.classList.toggle("frosted", frosted(page));
      // Windows' own tint under the card (Appearance.FrostedTint)
      const tint = Math.max(0, Math.min(1, +valueOf(page, "backgroundOpacity", 0.62)));
      c.el.style.background = frosted(page) ? `color-mix(in srgb, ${valueOf(page, "background", "#14161a")} ${Math.round((16 + tint * 96) / 2.55)}%, transparent)` : "";
      Object.assign(c.el.style, { width: c.w + "px", height: c.h + "px" });
      Object.assign(c.frame.style, { left: -m + "px", top: -m + "px", width: c.w + 2 * m + "px", height: c.h + 2 * m + "px" });
      if (first) start(s, c);
      else if (c.handle) c.handle.setTheme(page).then(() => settle(c));
    }
  }

  async function start(s, c) {
    const page = s.page, about = s.about[c.id] || {};
    try {
      const handle = await window.FWHost.mount(c.frame, {
        folder: c.id, root: location.origin + "/", locale: D.locale, theme: page, card: true,
        settings: about.settings || {}, storage: about.storage || {}, size: { width: c.w, height: c.h }, calls: window.FW_SAMPLE,
      });
      c.handle = handle;
      const doc = c.frame.contentDocument;
      doc.getElementById("__fw_theme_link").addEventListener("load", () => settle(c));
      // the theme changed while it started
      if (s.page !== page) await handle.setTheme(s.page);
      settle(c);
    } catch (e) { console.warn("theme stage: " + c.id + ": " + e.message); }
    c.el.classList.add("in");
  }

  /** A frame whose page is light in a dark page (or the other way) gets an opaque backdrop: so the
      frame says what its page says. */
  function settle(c) {
    const win = c.frame.contentWindow;
    if (!win || !c.frame.contentDocument.documentElement) return;
    const s = win.getComputedStyle(c.frame.contentDocument.documentElement).colorScheme;
    c.frame.style.colorScheme = s.includes("light") && !s.includes("dark") ? "light" : "dark";
  }

  /** The cards in columns, each under the shortest so far; as many columns as show them the biggest. */
  function pack(cards, n) {
    const tall = Array(n).fill(0);
    const at = cards.map((c) => {
      const i = tall.indexOf(Math.min(...tall));
      const r = { x: i * (WIDE + GAP), y: tall[i] };
      tall[i] += c.h + GAP;
      return r;
    });
    return { at, w: n * WIDE + (n - 1) * GAP, h: Math.max(...tall) - GAP };
  }

  function fit() {
    for (const s of shown) {
      const foot = D.pages.length > 1 ? 30 : 0; // the label's
      const W = s.el.clientWidth - PAD * 2, H = s.el.clientHeight - PAD * 2 - foot;
      if (W < 40 || H < 40 || !s.cards.length) continue;
      let best = null;
      for (let n = 1; n <= Math.min(4, s.cards.length); n++) {
        const p = pack(s.cards, n), wide = Math.min(1, W / p.w), k = Math.min(wide, H / p.h);
        // too small to judge by: rather as wide as it goes, and scrolled
        const use = k >= LEAST ? k : Math.min(wide, LEAST);
        if (!best || k > best.k || (k < LEAST && best.k < LEAST && use > best.use)) best = { ...p, k, use };
      }
      const k = best.use;
      s.cards.forEach((c, i) => { c.el.style.left = best.at[i].x + "px"; c.el.style.top = best.at[i].y + "px"; });
      const tall = best.h * k, over = tall > H;
      Object.assign(s.board.style, { width: best.w + "px", height: best.h * k + PAD * 2 + "px",
        transform: `translate(${Math.round((s.el.clientWidth - best.w * k) / 2)}px, ${Math.round(over ? PAD : (s.el.clientHeight - foot - tall) / 2)}px) scale(${k})` });
      s.el.style.overflowY = over ? "auto" : "hidden";
    }
  }
  addEventListener("resize", () => D && fit());

  parent.postMessage({ m: "themeReady" }, PARENT);
})();
