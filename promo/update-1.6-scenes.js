/* The 1.6 update video: layouts, countdown, to-do reminders, backup and restore, sturdier. Same
   format as 1.3 to 1.5 (number, title and one line on the left, the thing itself on the right).
   120 BPM, beat = 0.5 s.
     0   FullWidget 1.6            4   01 layouts           17  02 countdown
     27  03 to-do list             38  04 backup/restore    47  05 sturdier
     53  download (to 60)
   Every picture is a function of the time t (see engine.js); the countdown and to-do widgets are
   the real ones, on a virtual clock (live.js). */
(function () {
  "use strict";
  const { W, clamp, lerp, ease, prog, keys, style, el, letters, reveal, conceal } = E;
  const stage = document.getElementById("stage");
  const px = (v) => `${v.toFixed(2)}px`;
  const bump = (p) => Math.sin(Math.PI * clamp(p));
  const DURATION = 60;

  // ───────────────────────── building blocks ─────────────────────────
  const shots = [];
  function shot(t0, t1, build) {
    const root = el("div", "layer", stage);
    style(root, { display: "none" });
    const s = { t0, t1, root, render: () => {} };
    Object.assign(s, build(root, s) || {});
    shots.push(s);
    return s;
  }
  const box = (parent, cls, x, y, w, h) => {
    const d = el("div", cls, parent);
    style(d, { left: px(x), top: px(y), ...(w != null ? { width: px(w) } : {}), ...(h != null ? { height: px(h) } : {}) });
    return d;
  };
  const pop = (u, at, d = 0.45) => prog(u, at, d, ease.click);
  function popIn(node, u, at, { dy = 30, s0 = 0.92 } = {}) {
    const p = pop(u, at);
    style(node, { opacity: clamp(p * 3).toFixed(4), transform: `translateY(${px(dy * (1 - p))}) scale(${lerp(s0, 1, p).toFixed(4)})` });
    return p;
  }
  const fadeIn = (node, u, at, d = 0.4, dy = 10) => { const p = prog(u, at, d, ease.out); style(node, { opacity: p.toFixed(4), transform: `translateY(${px(dy * (1 - p))})` }); return p; };
  /** Shown from a to b (video time), fading in and out. */
  const during = (node, t, a, b, d = 0.3) => { const o = prog(t, a, d, ease.out) * (1 - prog(t, b - d, d, ease.in)); style(node, { opacity: o.toFixed(4), transform: `translateY(${px(10 * (1 - prog(t, a, d, ease.out)))})`, display: o > 0.001 ? "" : "none" }); return o; };
  const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; };
  /** Where a point of a node is on the stage (offsets only, so transforms in flight don't matter). */
  function at(node, fx = 0.5, fy = 0.5) {
    let x = node.offsetWidth * fx, y = node.offsetHeight * fy;
    for (let n = node; n && n !== stage; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; }
    return [x, y];
  }

  /** A picture of a real widget (the website's previews, twice the widget's size). */
  const SIZES = { clock: [600, 300], weather: [640, 400], sysinfo: [600, 420], calendar: [600, 600], notes: [520, 460], todo: [560, 600],
    usage: [640, 360], netspeed: [600, 340], media: [680, 272], flipclock: [640, 320], forecast: [720, 420], countdown: [560, 360] };
  function wimg(parent, name, k) {
    const [w, h] = SIZES[name];
    const d = el("div", "wi", parent);
    style(d, { width: px(w * k), height: px(h * k) });
    const i = el("img", "", d); i.src = name === "clock" ? "assets/clock-0941.instrument.zh-CN.png" : `../site/assets/widgets/${name}/instrument.zh-CN.webp`; // the clock at 9:41
    return d;
  }

  // real widgets on a virtual clock: a box at their own size, scaled inside a wrapper that can move
  const LIVE = [];
  function live(parent, o, x, y, w, h, s = 1) {
    const wrap = box(parent, "lw", x, y, w * s, h * s);
    const d = box(wrap, "w shadowed", 0, 0, w, h);
    style(d, { transform: `scale(${s})`, transformOrigin: "0 0" });
    const frame = el("iframe", "", d);
    frame.setAttribute("scrolling", "no");
    const L = { o, el: wrap, box: d, frame, s, w: null };
    LIVE.push(L);
    return L;
  }
  /** Offsets of a node inside a widget's page. */
  function inner(n) { let x = 0, y = 0; for (; n; n = n.offsetParent) { x += n.offsetLeft; y += n.offsetTop; } return [x, y]; }
  /** Where a point of a node inside a live widget is on the stage. */
  function atIn(L, node, fx = 0.5, fy = 0.5) {
    const [bx, by] = at(L.box, 0, 0), [x, y] = inner(node);
    return [bx + (x + node.offsetWidth * fx) * L.s, by + (y + node.offsetHeight * fy) * L.s];
  }
  const doc = (L) => L.frame.contentDocument;

  /** The wallpaper of a little desktop. */
  const wallpaper = (parent) => el("div", "wall", parent);

  // the cursor and click ripples
  const top = el("div", "layer", stage);
  style(top, { zIndex: "50" });
  const cursor = el("div", "cursor", top, `<svg viewBox="0 0 24 24" width="46" height="46"><path d="M4 2.5v17.2l4.6-4.3 2.9 6.6 2.9-1.3-2.9-6.5h6.3z" fill="#fff" stroke="#111316" stroke-width="1.4" stroke-linejoin="round"/></svg>`);
  const ripple = el("div", "ripple", top);
  const CURSOR = []; // [t0, t1, (t) => { p: [x, y], o, down }]
  const CLICKS = [];

  // ───────────────────────── chapters along the bottom ─────────────────────────
  const CHAPTERS = [["布局方案", 4, 17], ["倒数日", 17, 27], ["待办清单", 27, 38], ["备份与还原", 38, 47], ["更可靠", 47, 53]];
  const chap = el("div", "chap", top);
  const chapEls = CHAPTERS.map(([name]) => { const d = el("div", "", chap); const s = el("span", "", d); s.textContent = name; const u = el("u", "", d); const i = el("i", "", u); return { s, i }; });
  function renderChapters(t) {
    style(chap, { opacity: (prog(t, 4.1, 0.5) * (1 - prog(t, 52.7, 0.4))).toFixed(4) });
    CHAPTERS.forEach(([, a, b], k) => {
      const p = clamp((t - a) / (b - a));
      chapEls[k].s.classList.toggle("on", t >= a && t < b);
      style(chapEls[k].i, { width: `${(p * 100).toFixed(2)}%` });
    });
  }

  // ───────────────────────── a feature: text left, demo right ─────────────────────────
  const STAGE = { x: 860, y: 140, w: 920, h: 780 };
  function feature(t0, t1, { n, accent, title, desc, chips = [] }, demo) {
    return shot(t0, t1, (root) => {
      const len = t1 - t0;
      const glow = el("div", "glow", root);
      style(glow, { background: `radial-gradient(45% 55% at 72% 46%, ${hexA(accent, 0.2)}, transparent 72%), radial-gradient(40% 50% at 12% 30%, ${hexA(accent, 0.06)}, transparent 70%)` });
      const wrap = el("div", "layer", root);
      const num = box(wrap, "num", 150, 292);
      num.innerHTML = `<b style="color:${accent}">${n}</b><span> / 05　新版本</span>`;
      const tt = box(wrap, "title", 145, 340);
      const tl = letters(tt, title);
      const ds = box(wrap, "desc", 150, 474);
      ds.innerHTML = desc.split("|").map((l) => l.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c])).join("<br>");
      const cs = box(wrap, "chips", 150, 690);
      style(cs, { "--accent": accent });
      const chipEls = chips.map((c) => el("b", "", cs, c));
      const sb = box(wrap, "stagebox", STAGE.x, STAGE.y, STAGE.w, STAGE.h);
      const tint = el("div", "tint", sb);
      style(tint, { background: `radial-gradient(80% 70% at 50% 0%, ${hexA(accent, 0.16)}, transparent 70%)` });
      const d = demo(sb, { chips: chipEls, t0 }) || {};
      return {
        render(t, u) {
          style(glow, { opacity: (prog(u, 0, 0.6) * (1 - prog(u, len - 0.3, 0.3))).toFixed(4) });
          reveal([num], u, 0.05, { dur: 0.5, rise: 0.4, blur: 6 });
          reveal(tl, u, 0.1, { stagger: 0.035, dur: 0.55, rise: 0.25, blur: 12 });
          reveal([ds], u, 0.35, { dur: 0.7, rise: 0.25, blur: 8 });
          chipEls.forEach((c, i) => popIn(c, u, 0.55 + i * 0.08, { dy: 14, s0: 0.96 }));
          const s = prog(u, 0.05, 0.7, ease.slide);
          style(sb, { opacity: s.toFixed(4), transform: s < 1 ? `translateY(${px(50 * (1 - s))}) scale(${lerp(0.97, 1, s).toFixed(4)})` : "none" });
          if (d.render) d.render(t, u);
          if (d.lit) chipEls.forEach((ch, i) => { const [a, b] = d.lit[i] || [Infinity, Infinity]; ch.classList.toggle("on", t >= a && t < b); });
          conceal(wrap, u, len - 0.32, { dur: 0.32, lift: 16 });
        },
      };
    });
  }

  // ───────────────────────── intro (0–4) ─────────────────────────
  shot(0, 4, (root) => {
    const logo = el("img", "logo", root); logo.src = "../build/logo/logo.svg";
    style(logo, { left: px(W / 2 - 66), top: "250px" });
    const big = box(root, "big", 0, 410);
    const bl = letters(big, "FullWidget ");
    const em = el("em", "", big); em.textContent = "1.6";
    const sub = box(root, "sub", 0, 600);
    sub.textContent = "换个场合，换一套桌面";
    const m = box(root, "menu", 0, 720);
    const items = CHAPTERS.map(([name], i) => el("b", i === 0 ? "hot" : "", m, name));
    return {
      render(t, u) {
        popIn(logo, u, 0.0, { dy: 40, s0: 0.6 });
        reveal(bl, u, 0.45, { stagger: 0.04, dur: 0.5, rise: 0.25, blur: 14 });
        const e = prog(u, 0.95, 0.5, ease.click);
        style(em, { display: "inline-block", opacity: clamp(e * 3).toFixed(4), transform: `translateY(${px(30 * (1 - e))}) scale(${lerp(0.7, 1, e).toFixed(4)})` });
        reveal([sub], u, 1.5, { dur: 0.6, rise: 0.3, blur: 8 });
        items.forEach((b, i) => popIn(b, u, 2.0 + i * 0.12, { dy: 18 }));
        conceal(root, u, 3.6, { dur: 0.4, lift: 24 });
      },
    };
  });

  // ───────────────────────── 01 layouts (4–17) ─────────────────────────
  feature(4, 17, {
    n: "01", accent: "#7dc8ff", title: "布局方案",
    desc: "把桌面存成几套方案：|上班一套，打游戏一套。|点一下、快捷键或托盘菜单切换。",
    chips: ["一键切换", "快捷键", "托盘菜单", "各自记住位置"],
  }, (sb) => {
    const bar = box(sb, "lbar", 40, 40, 840, 84);
    const NAMES = { work: "工作", game: "游戏", clean: "简洁" };
    bar.innerHTML = `<span class="lab">布局方案</span>${Object.entries(NAMES).map(([k, v]) => `<b data-k="${k}">${v}</b>`).join("")}<i>＋ 存成布局方案…</i>`;
    const pills = Object.fromEntries([...bar.querySelectorAll("b")].map((b) => [b.dataset.k, b]));
    const desk = box(sb, "mdesk", 40, 150, 840, 500);
    wallpaper(desk);
    const tb = box(desk, "taskbar", 0, 456, 840, 44);
    tb.innerHTML = `<span class="tray"><img src="../build/logo/logo.svg" alt=""></span><span class="clk">9:41</span>`;
    const trayIcon = tb.querySelector(".tray");
    const K = 0.34;
    // where each widget is in each layout: [x, y, scale]; missing = turned off in that layout
    const WIDGETS = {
      clock: { work: [28, 26, 1], game: [28, 26, 1], clean: [267, 151, 1.5] },
      calendar: { work: [28, 146, 1] },
      weather: { work: [252, 26, 1] },
      todo: { work: [252, 178, 1] },
      notes: { work: [636, 26, 1] },
      media: { work: [28, 352, 1] },
      sysinfo: { game: [608, 26, 1] },
      usage: { game: [594, 186, 1] },
      netspeed: { game: [608, 326, 1] },
    };
    const wEls = Object.fromEntries(Object.keys(WIDGETS).map((k) => [k, wimg(desk, k, K)]));
    style(tb, { zIndex: "5" });
    // the tray menu
    const tm = box(desk, "pmenu tmenu", 560, 250);
    tm.innerHTML = `<div class="it hd"><div><b>布局方案</b></div></div><div class="sep"></div>${Object.entries(NAMES).map(([k, v]) => `<div class="it" data-k="${k}"><span>${v}</span><span class="ck">✓</span></div>`).join("")}<div class="sep"></div><div class="it"><span>控制中心…</span></div>`;
    style(tm, { zIndex: "6" });
    const tmRows = Object.fromEntries([...tm.querySelectorAll("[data-k]")].map((r) => [r.dataset.k, r]));
    const ky = box(sb, "keys", 40, 676);
    ky.innerHTML = `<kbd>Ctrl</kbd><i>+</i><kbd>Alt</kbd><i>+</i><kbd>3</kbd>`;
    const kbds = [...ky.querySelectorAll("kbd")];
    const caps = [[5.0, 6.5, "现在：上班用的桌面"], [6.85, 8.5, "换到「游戏」：只留性能监控"], [11.6, 13.3, "托盘菜单也能换"], [13.75, 16.9, "每个方案记住：开哪些组件、放在哪"]]
      .map(([a, b, text]) => { const d = box(sb, "cap", 40, 690); d.textContent = text; return { a, b, d }; });
    const kcap = box(sb, "cap", 420, 690); kcap.textContent = "自己设的快捷键：换到「简洁」";
    const SCHED = [[0, "work"], [6.65, "game"], [9.65, "clean"], [13.45, "work"]];
    const D = { x: STAGE.x + 40, y: STAGE.y + 150 };
    CURSOR.push([5.6, 7.6, (t) => ({ p: keys(t, [[5.6, [STAGE.x + 700, STAGE.y + 600]], [6.4, at(pills.game), ease.inOut]]), o: prog(t, 5.6, 0.2) * (1 - prog(t, 7.2, 0.35)), down: false })]);
    CURSOR.push([11.4, 14.4, (t) => ({
      p: keys(t, [[11.4, [D.x + 520, D.y + 300]], [12.05, at(trayIcon), ease.inOut], [12.5, at(trayIcon)], [13.2, at(tmRows.work, 0.3, 0.55), ease.inOut]]),
      o: prog(t, 11.4, 0.2) * (1 - prog(t, 14.0, 0.35)), down: false,
    })]);
    CLICKS.push(6.6, 12.2, 13.4);
    return {
      lit: [[6.65, 8.6], [8.6, 11.4], [11.4, 13.6], [13.6, 99]],
      render(t, u) {
        popIn(bar, u, 0.15, { dy: 24 });
        popIn(desk, u, 0.3, { dy: 30, s0: 0.98 });
        let i = 0;
        while (i + 1 < SCHED.length && t >= SCHED[i + 1][0]) i++;
        const [ts, to] = SCHED[i], from = i ? SCHED[i - 1][1] : null;
        Object.entries(pills).forEach(([k, b]) => b.classList.toggle("on", k === to));
        const p = prog(t, ts, 0.6, ease.slide);
        let k = 0;
        for (const [name, spots] of Object.entries(WIDGETS)) {
          const e = wEls[name], A = from && spots[from], B = spots[to];
          let x, y, s, o;
          if (A && B) { x = lerp(A[0], B[0], p); y = lerp(A[1], B[1], p); s = lerp(A[2], B[2], p); o = 1; }
          else if (A) { const q = prog(t, ts, 0.28, ease.in); [x, y, s] = A; s *= 1 - 0.1 * q; o = 1 - q; }
          else if (B) { const q = from ? pop(t, ts + 0.12 + k++ * 0.06) : 1; [x, y, s] = B; s *= lerp(0.85, 1, q); o = clamp(q * 3); }
          else { x = y = 0; s = 1; o = 0; }
          style(e, { display: o > 0.001 ? "" : "none", opacity: o.toFixed(4), transform: `translate(${px(x)}, ${px(y)}) scale(${s.toFixed(4)})` });
        }
        // the shortcut: the keys come up, are pressed, go
        const ko = prog(t, 8.6, 0.3, ease.out) * (1 - prog(t, 11.1, 0.3, ease.in));
        style(ky, { opacity: ko.toFixed(4), display: ko > 0.001 ? "flex" : "none" });
        kbds.forEach((kb, j) => { const d = bump(prog(t, 9.45 + j * 0.06, 0.3, ease.linear)); style(kb, { transform: `translateY(${px(6 * d)})` }); });
        during(kcap, t, 9.0, 11.2);
        caps.forEach(({ a, b, d }) => during(d, t, a, b, 0.25));
        // the tray menu
        const mo = prog(t, 12.25, 0.2, ease.click) * (1 - prog(t, 13.5, 0.25, ease.in));
        style(tm, { display: mo > 0.001 ? "" : "none", opacity: mo.toFixed(4), transform: `translateY(${px(8 * (1 - mo))})`, transformOrigin: "100% 100%" });
        Object.entries(tmRows).forEach(([key, r]) => { r.classList.toggle("on", key === to); r.classList.toggle("hl", key === "work" && t > 13.1); });
      },
    };
  });

  // ───────────────────────── 02 countdown (17–27) ─────────────────────────
  const BIRTHDAY = "1968-11-27"; // lunar 十月初八
  feature(17, 27, {
    n: "02", accent: "#f2b45c", title: "倒数日",
    desc: "生日、纪念日每年重复，|发工资每月重复，可以按农历算；|过去的日子显示“已经 N 天”。",
    chips: ["每年重复", "按农历算", "每月重复", "已经 N 天"],
  }, (sb) => {
    const set = box(sb, "cset", 40, 40, 390, 270);
    set.innerHTML = `<div class="h">倒数日 · 设置</div>
      <div class="r"><span class="lab">名称</span><span class="in">妈妈生日</span></div>
      <div class="r"><span class="lab">重复</span><span class="seg"><i>不重复</i><i>每月</i><i class="on">每年</i></span></div>
      <div class="r"><span class="lab">按农历算</span><span class="tgl" style="--k:0"></span></div>`;
    const tgl = set.querySelector(".tgl");
    const S = 1.42;
    const c1 = live(sb, { folder: "countdown", settings: { title: "妈妈生日", date: BIRTHDAY, repeat: "yearly", lunar: false }, storage: { start: "2026-11-03" }, t0: 17,
      actions: [[19.35, (win) => win.widget.settings.set("lunar", true)]] }, 470, 40, 280, 180, S);
    const c2 = live(sb, { folder: "countdown", settings: { title: "发工资", date: "2026-01-10", repeat: "monthly", lunar: false }, storage: {}, t0: 17 }, 40, 350, 280, 180, S);
    const c3 = live(sb, { folder: "countdown", settings: { title: "在一起", date: "2023-05-20", repeat: "none", lunar: false }, storage: {}, t0: 17 }, 470, 350, 280, 180, S);
    const caps = [[17.9, 19.2, "妈妈的生日：每年都算"], [19.5, 21.1, "按农历算：十月初八"], [21.4, 22.9, "发工资：每月 10 号"], [23.2, 26.9, "日子过了：显示已经多少天"]]
      .map(([a, b, text]) => { const d = box(sb, "cap", 40, 690); d.textContent = text; return { a, b, d }; });
    CURSOR.push([18.4, 20.6, (t) => ({ p: keys(t, [[18.4, [STAGE.x + 600, STAGE.y + 620]], [19.1, at(tgl), ease.inOut]]), o: prog(t, 18.4, 0.2) * (1 - prog(t, 20.2, 0.35)), down: false })]);
    CLICKS.push(19.3);
    return {
      lit: [[17.9, 19.3], [19.3, 21.3], [21.3, 23.1], [23.1, 99]],
      render(t, u) {
        popIn(set, u, 0.2, { dy: 24 });
        popIn(c1.el, u, 0.35, { dy: 30, s0: 0.96 });
        popIn(c2.el, u, 4.3, { dy: 30, s0: 0.96 });
        popIn(c3.el, u, 6.0, { dy: 30, s0: 0.96 });
        style(tgl, { "--k": prog(t, 19.3, 0.25, ease.inOut).toFixed(4) });
        caps.forEach(({ a, b, d }) => during(d, t, a, b, 0.25));
      },
    };
  });

  // ───────────────────────── 03 to-do list (27–38) ─────────────────────────
  feature(27, 38, {
    n: "03", accent: "#7de2c4", title: "待办清单",
    desc: "每一项都能设提醒时间，|到时弹出 Windows 通知；|拖一下就能排顺序。",
    chips: ["提醒时间", "拖动排序", "Windows 通知"],
  }, (sb) => {
    const ITEMS = [
      { id: "a", text: "交周报", done: false },
      { id: "b", text: "买牛奶", done: false },
      { id: "c", text: "给妈妈打电话", done: false },
      { id: "d", text: "订周末的电影票", done: true },
    ];
    const S = 1.75;
    const drag = { y0: 0, y1: 0, x: 0 };
    const PD = 31.65, PU = 32.55; // pointer down and up
    const pe = (win, type, x, y) => new win.PointerEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 7, isPrimary: true, clientX: x, clientY: y });
    const hover = (id) => (win, d) => { d.getElementById("hov").textContent = id ? `li[data-id="${id}"] .bell, li[data-id="${id}"] .del { opacity: 1 }` : ""; };
    const actions = [
      [28.4, hover("a")],
      [28.9, (win, d) => Live.click(d, 'li[data-id="a"] .bell')],
      [30.0, (win, d) => Live.click(d, '.remind .chip:nth-child(2)')],
      [30.9, hover("")],
      [31.3, hover("c")],
      [PD, (win, d) => {
        const li = d.querySelector('li[data-id="c"]'), first = d.querySelector("#list li");
        const r = li.getBoundingClientRect(), f = first.getBoundingClientRect();
        drag.x = r.left + 60; drag.y0 = r.top + r.height / 2; drag.y1 = f.top + 6;
        li.dispatchEvent(pe(win, "pointerdown", drag.x, drag.y0));
      }],
    ];
    for (let k = 1; k <= 24; k++) {
      const tt = PD + 0.03 + (k / 24) * (PU - PD - 0.1);
      actions.push([tt, (win, d) => { const y = lerp(drag.y0, drag.y1, ease.inOut(k / 24)); d.getElementById("list").dispatchEvent(pe(win, "pointermove", drag.x, y)); }]);
    }
    actions.push([PU, (win, d) => d.getElementById("list").dispatchEvent(pe(win, "pointerup", drag.x, drag.y1))], [PU + 0.1, hover("")]);
    const L = live(sb, {
      folder: "todo", settings: { title: "待办" }, storage: { items: ITEMS }, t0: 27, actions,
      script: `Element.prototype.setPointerCapture = function () {}; document.head.insertAdjacentHTML("beforeend", '<style id="hov"></style>');`,
    }, 50, 46, 280, 300, S);
    // the time going by, then the notification
    const clk = box(sb, "tclock", 580, 60, 300);
    clk.innerHTML = `<small>今天</small><b>09:41</b>`;
    const clkB = clk.querySelector("b");
    const toast = box(sb, "ntoast", 572, 420, 308);
    toast.innerHTML = `<div class="app"><img src="../build/logo/logo.svg" alt=""><span>FullWidget</span><em>现在</em></div><b>待办</b><p>交周报</p>`;
    const caps = [[28.0, 29.6, "点小铃铛"], [30.2, 31.3, "今晚 8 点提醒"], [31.5, 33.2, "按住拖到最上面"], [34.9, 37.8, "到时间弹出 Windows 通知"]]
      .map(([a, b, text]) => { const d = box(sb, "cap", 40, 690); d.textContent = text; return { a, b, d }; });
    // where things are inside the widget, measured once mounted (see ready below)
    const spots = {};
    L.measure = () => {
      const d = doc(L);
      spots.bell = atIn(L, d.querySelector('li[data-id="a"] .bell'));
      Live.click(d, 'li[data-id="a"] .bell');
      spots.chip = atIn(L, d.querySelector(".remind .chip:nth-child(2)"), 0.5, 0.6);
      d.dispatchEvent(new d.defaultView.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      spots.first = atIn(L, d.querySelector("#list li"), 0.3, 0.5);
    };
    const liC = () => doc(L).querySelector('li[data-id="c"]');
    CURSOR.push([28.0, 33.6, (t) => {
      if (!spots.bell) return { p: [0, 0], o: 0 };
      const dy = (spots.first[1] - 0), c = t < PU ? atIn(L, liC(), 0.3, 0.5) : spots.first;
      return {
        p: t < 30.6 ? keys(t, [[28.0, [STAGE.x + 700, STAGE.y + 620]], [28.7, spots.bell, ease.inOut], [29.2, spots.bell], [29.85, spots.chip, ease.inOut]])
          : t < PD ? keys(t, [[30.6, spots.chip], [31.45, c, ease.inOut]])
            : t < PU ? [c[0], lerp(c[1], spots.first[1], ease.inOut(clamp((t - PD - 0.03) / (PU - PD - 0.1))))] : spots.first,
        o: prog(t, 28.0, 0.2) * (1 - prog(t, 33.2, 0.35)), down: t >= PD && t < PU, dy,
      };
    }]);
    CLICKS.push(28.9, 30.0);
    return {
      lit: [[28.9, 31.4], [31.4, 33.4], [34.7, 99]],
      render(t, u) {
        popIn(L.el, u, 0.3, { dy: 30, s0: 0.96 });
        popIn(clk, u, 0.5, { dy: 20 });
        // 09:41 → 20:00 between 33.4 and 34.6
        const p = prog(t, 33.4, 1.2, ease.inOut), mins = Math.round(lerp(9 * 60 + 41, 20 * 60, p));
        clkB.textContent = `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
        clk.classList.toggle("on", t >= 34.6);
        const q = prog(t, 34.7, 0.5, ease.click);
        style(toast, { opacity: clamp(q * 3).toFixed(4), transform: `translateX(${px(60 * (1 - q))})`, display: q > 0.001 ? "" : "none" });
        caps.forEach(({ a, b, d }) => during(d, t, a, b, 0.25));
      },
    };
  });

  // ───────────────────────── 04 backup and restore (38–47) ─────────────────────────
  feature(38, 47, {
    n: "04", accent: "#b69cff", title: "备份与还原",
    desc: "设置、组件和它们保存的内容，|存成一个文件。|换电脑、重装时一键还原。",
    chips: ["一个文件", "换电脑、重装", "还原前先备份"],
  }, (sb) => {
    const cc = box(sb, "cc bk", 40, 40, 840, 246);
    cc.innerHTML = `<div class="h">备份与还原</div>
      <div class="r" style="top:96px"><div class="lab">备份<small>设置、组件和它们保存的内容，存成一个文件</small></div><span class="btn primary" data-b="save">备份到文件…</span></div>
      <div class="r" style="top:170px"><div class="lab">还原<small>换电脑或重装时用；FullWidget 会重新启动</small></div><span class="btn" data-b="open">从文件还原…</span></div>`;
    const bSave = cc.querySelector('[data-b="save"]'), bOpen = cc.querySelector('[data-b="open"]');
    const file = box(sb, "fwfile", 140, 330, 640);
    file.innerHTML = `<div class="ic"><img src="../build/logo/logo.svg" alt=""></div><div class="nm"><b>FullWidget-2026-11-03.fwbackup</b><small>2.4 MB</small></div>
      <ul><li>✓ 设置和三套布局方案</li><li>✓ 9 个组件保存的内容（便签、待办……）</li><li>✓ 自己装的 2 个组件和 1 个插件</li></ul>`;
    const facts = [...file.querySelectorAll("li")];
    const desk = box(sb, "mdesk", 40, 306, 840, 360);
    wallpaper(desk);
    const tag = box(desk, "vtag", 24, 24); tag.textContent = "新电脑";
    const K = 0.3;
    const back = [["clock", 30, 74], ["calendar", 30, 172], ["weather", 240, 74], ["media", 240, 210], ["todo", 450, 74], ["notes", 640, 74]]
      .map(([n, x, y]) => { const e = wimg(desk, n, K); style(e, { transform: `translate(${px(x)}, ${px(y)})` }); return e; });
    const spin = box(desk, "spin", 390, 150, 60, 60);
    const sheet = box(desk, "sheet", 190, 46, 460);
    sheet.innerHTML = `<b>从这个备份还原？</b><small>FullWidget-2026-11-03.fwbackup</small><p>现在的设置和组件会被换掉，换掉之前会先自动备份一份。</p><span class="btn primary">还原并重新启动</span>`;
    const bGo = sheet.querySelector(".btn");
    const caps = [[42.0, 43.0, "换了一台电脑"], [45.3, 46.9, "还原前，现在的样子会先自动备份一份"]]
      .map(([a, b, text]) => { const d = box(sb, "cap", 40, 690); d.textContent = text; return { a, b, d }; });
    CURSOR.push([39.0, 40.4, (t) => ({ p: keys(t, [[39.0, [STAGE.x + 700, STAGE.y + 620]], [39.6, at(bSave), ease.inOut]]), o: prog(t, 39.0, 0.2) * (1 - prog(t, 40.0, 0.3)), down: false })]);
    CURSOR.push([42.2, 44.8, (t) => ({ p: keys(t, [[42.2, [STAGE.x + 700, STAGE.y + 620]], [42.8, at(bOpen), ease.inOut], [43.3, at(bOpen)], [44.0, at(bGo), ease.inOut]]), o: prog(t, 42.2, 0.2) * (1 - prog(t, 44.45, 0.3)), down: false })]);
    CLICKS.push(39.8, 43.0, 44.2);
    return {
      lit: [[39.8, 41.9], [41.9, 45.3], [45.3, 99]],
      render(t, u) {
        popIn(cc, u, 0.15, { dy: 24 });
        // the backup file comes out of the button, lists what it holds, and goes
        const f = prog(t, 39.9, 0.5, ease.click), fo = 1 - prog(t, 41.7, 0.3, ease.in);
        style(file, { display: f * fo > 0.001 ? "" : "none", opacity: (clamp(f * 3) * fo).toFixed(4), transform: `translateY(${px(-60 * (1 - f) - 20 * (1 - fo))}) scale(${lerp(0.6, 1, f).toFixed(4)})`, transformOrigin: "70% 0" });
        facts.forEach((li, i) => fadeIn(li, t, 40.3 + i * 0.3, 0.3, 8));
        const dp = pop(t, 41.95);
        style(desk, { display: dp > 0.001 ? "" : "none", opacity: clamp(dp * 3).toFixed(4), transform: `translateY(${px(30 * (1 - dp))}) scale(${lerp(0.98, 1, dp).toFixed(4)})` });
        // the question, then the restart, then the widgets as they were
        const so = prog(t, 43.1, 0.25, ease.click) * (1 - prog(t, 44.25, 0.2, ease.in));
        style(sheet, { display: so > 0.001 ? "" : "none", opacity: so.toFixed(4), transform: `scale(${lerp(0.96, 1, so).toFixed(4)})` });
        const sp = prog(t, 44.3, 0.15) * (1 - prog(t, 44.85, 0.15));
        style(spin, { opacity: sp.toFixed(4), transform: `rotate(${((t - 44.3) * 540).toFixed(1)}deg)` });
        back.forEach((e, i) => { const q = pop(t, 44.95 + i * 0.07); style(e, { opacity: clamp(q * 3).toFixed(4), display: q > 0.001 ? "" : "none", scale: lerp(0.85, 1, q).toFixed(4) }); });
        caps.forEach(({ a, b, d }) => during(d, t, a, b, 0.25));
      },
    };
  });

  // ───────────────────────── 05 sturdier (47–53) ─────────────────────────
  feature(47, 53, {
    n: "05", accent: "#ff8a7d", title: "更可靠",
    desc: "睡醒、网络恢复后自己补取数据；|存档时断电也不会丢；|网速可以把上传排前面。",
    chips: ["睡醒补取", "断电不丢", "上传排前面"],
  }, (sb) => {
    const row = (y, title, small) => {
      const r = box(sb, "row6", 40, y, 840, 200);
      r.innerHTML = `<div class="vis"></div><div class="tx"><b>${title}</b><small>${small}</small></div>`;
      return { r, vis: r.querySelector(".vis") };
    };
    const r1 = row(40, "睡醒、网络恢复后，自己重新获取", "天气、汇率、新闻订阅这些组件，不会停在旧数据上");
    const wx = wimg(r1.vis, "weather", 0.3);
    const off = el("div", "off", r1.vis, "离线 · 3 小时前");
    const moon = el("div", "moon", r1.vis, "☾");
    const r2 = row(260, "存档时断电，也不会丢", "文件坏了，会自动用上一份，坏的那份也留着");
    r2.vis.innerHTML = `<div class="docf"><i></i><i></i><i class="s"></i></div><div class="bolt">⚡</div><div class="ok">✓ 用上一份</div>`;
    const bolt = r2.vis.querySelector(".bolt"), ok = r2.vis.querySelector(".ok");
    const r3 = row(480, "网速：上传可以排在前面", "组件设置里打开「上传排在下载前面」");
    r3.vis.innerHTML = `<div class="ns"><div class="nl" data-k="down"><span>↓ 下载</span><b>8.4 MB/s</b></div><div class="nl" data-k="up"><span>↑ 上传</span><b>1.2 MB/s</b></div></div>`;
    const dn = r3.vis.querySelector('[data-k="down"]'), up = r3.vis.querySelector('[data-k="up"]');
    return {
      lit: [[48.0, 49.3], [49.3, 50.5], [50.5, 99]],
      render(t, u) {
        [r1.r, r2.r, r3.r].forEach((r, i) => popIn(r, u, 0.2 + i * 0.12, { dy: 24 }));
        const w = prog(t, 48.3, 0.5, ease.inOut);
        style(moon, { opacity: (bump(prog(t, 47.9, 0.9, ease.linear))).toFixed(4) });
        style(off, { opacity: (1 - w).toFixed(4) });
        style(wx, { filter: `grayscale(${(1 - w).toFixed(3)}) brightness(${lerp(0.55, 1, w).toFixed(3)})` });
        style(bolt, { opacity: (bump(prog(t, 49.2, 0.7, ease.linear))).toFixed(4) });
        const k = pop(t, 49.75);
        style(ok, { opacity: clamp(k * 3).toFixed(4), transform: `scale(${lerp(0.8, 1, k).toFixed(4)})` });
        const s = prog(t, 50.7, 0.45, ease.inOut);
        style(dn, { transform: `translateY(${px(54 * s)})` });
        style(up, { transform: `translateY(${px(-54 * s)})` });
      },
    };
  });

  // ───────────────────────── outro (53–60) ─────────────────────────
  shot(53, DURATION + 1, (root) => {
    const logo = el("img", "logo", root); logo.src = "../build/logo/logo.svg";
    style(logo, { left: px(W / 2 - 66), top: "250px" });
    const big = box(root, "big", 0, 410);
    const bl = letters(big, "FullWidget ");
    const em = el("em", "", big); em.textContent = "1.6";
    const sub = box(root, "sub", 0, 600); sub.textContent = "布局方案 · 倒数日 · 待办提醒 · 备份还原";
    const url = box(root, "url", 0, 720); url.innerHTML = `<b>免费下载</b><span>hmgvibe.github.io/FullWidget</span>`;
    const nl = box(root, "note-line", 0, 850); nl.textContent = "也可以在 Microsoft Store 搜索 FullWidget";
    return {
      render(t, u) {
        popIn(logo, u, 0.0, { dy: 40, s0: 0.6 });
        reveal(bl, u, 0.3, { stagger: 0.04, dur: 0.5, rise: 0.25, blur: 14 });
        const e = prog(u, 0.75, 0.5, ease.click);
        style(em, { display: "inline-block", opacity: clamp(e * 3).toFixed(4), transform: `translateY(${px(30 * (1 - e))}) scale(${lerp(0.7, 1, e).toFixed(4)})` });
        reveal([sub], u, 1.2, { dur: 0.6, rise: 0.3, blur: 8 });
        popIn(url, u, 1.7, { dy: 24 });
        reveal([nl], u, 2.3, { dur: 0.6, rise: 0.3, blur: 6 });
        style(root, { opacity: (1 - prog(t, DURATION - 0.8, 0.8, ease.in)).toFixed(4) });
      },
    };
  });

  // ───────────────────────── the frame ─────────────────────────
  function renderCursor(t) {
    let st = null;
    for (const [a, b, f] of CURSOR) if (t >= a && t < b) st = f(t);
    if (!st) { style(cursor, { opacity: "0" }); style(ripple, { opacity: "0" }); return; }
    let pr = 0;
    for (const c of CLICKS) pr = Math.max(pr, bump(prog(t, c - 0.05, 0.18, ease.linear)));
    style(cursor, { left: px(st.p[0]), top: px(st.p[1]), opacity: st.o.toFixed(4), transform: `scale(${(1 - 0.12 * Math.max(pr, st.down ? 1 : 0)).toFixed(4)})` });
    let rp = -1;
    for (const c of CLICKS) if (t >= c && t < c + 0.45) rp = (t - c) / 0.45;
    style(ripple, { left: px(st.p[0]), top: px(st.p[1]), opacity: rp < 0 ? "0" : (0.9 * (1 - rp) * st.o).toFixed(4), transform: `scale(${rp < 0 ? 0.3 : lerp(0.3, 1.2, ease.out(rp)).toFixed(4)})` });
  }

  function render(t) {
    for (const s of shots) {
      const on = t >= s.t0 && t < s.t1;
      style(s.root, { display: on ? "block" : "none" });
      if (on) s.render(t, t - s.t0);
    }
    renderChapters(t);
    renderCursor(t);
  }

  async function ready() {
    for (const s of shots) style(s.root, { display: "block" });
    const imgs = [...stage.querySelectorAll("img")];
    await Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise((r) => { i.onload = i.onerror = r; })).then(() => i.decode().catch(() => {}))));
    for (const L of LIVE) L.w = await Live.mount(L.frame, L.o);
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (const L of LIVE) if (L.measure) L.measure();
  }

  async function sync(t) {
    for (const L of LIVE) if (L.w) L.w.sync(t);
  }

  window.SCENES = {
    ready, render, sync, duration: DURATION,
    marks: [[0, "开场"], ...CHAPTERS.map(([n, a]) => [a, n]), [53, "结尾"]],
  };
})();
