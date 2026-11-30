/* The AI workshop's picker, put into the preview's page by FullWidget (Windows/WorkshopWindow.cs)
   with a token, only there: the pointer outlines what it's over, a click picks it (Ctrl adds
   to what's picked), dragging picks the part of the widget the box covers. What was picked goes
   back to the workshop: a selector for it, its HTML, its style, and the CSS rules that apply. */
(() => {
  "use strict";
  if (window.__fwPick) { window.__fwPick.start(); return; }
  const TOKEN = "__TOKEN__";
  const send = (p) => window.chrome.webview.postMessage({ m: "__workshop", p: { token: TOKEN, ...p } });
  // words that say how something is now, not what it is: no good in a selector
  const STATE = /^(on|off|active|hidden|show|shown|open|selected|current|done|hot|is-.*|has-.*|w-.*)$/;
  const STYLES = ["color", "background-color", "font-family", "font-size", "font-weight", "line-height", "letter-spacing",
    "padding", "margin", "border-radius", "border", "box-shadow", "display", "width", "height", "text-align", "opacity"];

  let on = false, picked = [], hover = null, drag = null;
  const box = document.createElement("div");
  const sel = document.createElement("div");
  for (const [el, style] of [[box, "outline:2px solid #7de2c4;outline-offset:1px;background:rgba(125,226,196,.08)"], [sel, "outline:2px dashed #7de2c4;background:rgba(125,226,196,.12)"]])
    el.style.cssText = `position:fixed;pointer-events:none;z-index:2147483647;border-radius:3px;display:none;${style}`;

  function cssEscape(s) { return window.CSS && CSS.escape ? CSS.escape(s) : s.replace(/[^a-zA-Z0-9_-]/g, "\\$&"); }

  /** A selector that finds this one element: its id, meaningful classes, then its place. */
  function selectorOf(el) {
    if (el.id && document.querySelectorAll("#" + cssEscape(el.id)).length === 1) return "#" + cssEscape(el.id);
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      if (e === document.body) { parts.unshift("body"); break; }
      let part = e.localName;
      const cls = [...e.classList].filter((c) => !STATE.test(c) && !/\d{3,}/.test(c)).slice(0, 2);
      if (cls.length) part += cls.map((c) => "." + cssEscape(c)).join("");
      if (e.id && document.querySelectorAll("#" + cssEscape(e.id)).length === 1) part = "#" + cssEscape(e.id);
      parts.unshift(part);
      const s = parts.join(" > ");
      if (document.querySelectorAll(s).length === 1) return cls.length || e.id ? s.replace(/^body > /, "") : s;
      if (part.startsWith("#")) break;
      // still more than one: say which of its kind
      const same = e.parentElement ? [...e.parentElement.children].filter((x) => x.localName === e.localName) : [];
      if (same.length > 1) parts[0] = part + `:nth-of-type(${same.indexOf(e) + 1})`;
      if (document.querySelectorAll(parts.join(" > ")).length === 1) return parts.join(" > ").replace(/^body > /, "");
    }
    return parts.join(" > ");
  }

  function rulesOf(el) {
    const out = [];
    const walk = (rules, href) => {
      for (const r of rules) {
        if (r.cssRules && !r.selectorText) { try { walk(r.cssRules, href); } catch { } continue; }
        if (!r.selectorText) continue;
        try { if (el.matches(r.selectorText)) out.push({ selector: r.selectorText, css: r.cssText, href }); } catch { }
      }
    };
    for (const s of document.styleSheets) { try { walk(s.cssRules, s.href || ""); } catch { } }
    return out.slice(-14);
  }

  /** The widget's own rule for just this element (".count" in its style.css), when it has one:
      the property panel then changes that rule instead of adding one of its own. */
  function ownSelector(el) {
    const own = rulesOf(el).filter((r) => r.href && !r.href.includes("/__fw/") && !r.selector.includes(",") && !/:(hover|active|focus|focus-visible|focus-within)|::/.test(r.selector));
    for (let i = own.length - 1; i >= 0; i--) { try { if (document.querySelectorAll(own[i].selector).length === 1) return own[i].selector; } catch { } }
    return null;
  }

  function describe(els) {
    const el = els[0];
    const cs = getComputedStyle(el);
    const computed = {};
    for (const p of STYLES) computed[p] = cs.getPropertyValue(p);
    const r = els.map((e) => e.getBoundingClientRect()).reduce((a, b) => ({ left: Math.min(a.left, b.left), top: Math.min(a.top, b.top), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) }));
    return {
      selector: els.length === 1 ? ownSelector(el) || selectorOf(el) : els.map(selectorOf).join(", "),
      tag: el.localName + (el.id ? "#" + el.id : "") + [...el.classList].map((c) => "." + c).join(""),
      text: (el.innerText || "").trim().slice(0, 80),
      html: els.map((e) => e.outerHTML).join("\n").slice(0, 4000),
      styles: STYLES.map((p) => `${p}: ${computed[p]};`).join("\n"),
      computed,
      rules: rulesOf(el),
      rect: { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top },
    };
  }

  function outline(target, el) {
    if (!el) { target.style.display = "none"; return; }
    const r = el.getBoundingClientRect();
    Object.assign(target.style, { display: "block", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
  }

  function pick(els) {
    picked = els;
    outline(sel, null);
    if (els.length === 1) outline(sel, els[0]);
    else if (els.length > 1) {
      const d = describe(els).rect;
      Object.assign(sel.style, { display: "block", left: d.x + "px", top: d.y + "px", width: d.w + "px", height: d.h + "px" });
    }
    if (els.length) send(describe(els));
  }

  /** The deepest element that holds the whole box (a drag over part of the widget). */
  function around(x1, y1, x2, y2) {
    const a = document.elementFromPoint(x1, y1), b = document.elementFromPoint(x2, y2);
    if (!a || !b) return document.body;
    for (let e = a; e; e = e.parentElement) if (e.contains(b)) return e;
    return document.body;
  }

  const ok = (el) => el && el !== document.documentElement && el !== box && el !== sel;
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

  function onMove(e) {
    if (drag) {
      const x = Math.min(drag.x, e.clientX), y = Math.min(drag.y, e.clientY);
      Object.assign(box.style, { display: "block", left: x + "px", top: y + "px", width: Math.abs(e.clientX - drag.x) + "px", height: Math.abs(e.clientY - drag.y) + "px" });
      return;
    }
    hover = ok(e.target) ? e.target : null;
    outline(box, hover);
  }
  function onDown(e) { if (e.button !== 0) return; stop(e); drag = { x: e.clientX, y: e.clientY }; }
  function onUp(e) {
    if (!drag) return;
    stop(e);
    const moved = Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 8;
    const el = moved ? around(Math.min(drag.x, e.clientX) + 1, Math.min(drag.y, e.clientY) + 1, Math.max(drag.x, e.clientX) - 1, Math.max(drag.y, e.clientY) - 1)
      : ok(e.target) ? e.target : null;
    drag = null;
    box.style.display = "none";
    if (!el) return;
    if (e.ctrlKey && picked.length && !picked.includes(el)) pick([...picked, el]);
    else pick([el]);
  }
  function onKey(e) { if (e.key === "Escape") api.stop(); }
  const swallow = (e) => stop(e);
  // the widget's own pointer handlers stay out of it, but without preventDefault: a cancelled
  // pointerdown means no mousedown/mouseup after it, and those are what the picker works with
  const quiet = (e) => e.stopImmediatePropagation();

  const api = {
    start() {
      if (on) return;
      on = true;
      document.documentElement.append(box, sel);
      document.documentElement.style.cursor = "crosshair";
      addEventListener("mousemove", onMove, true);
      addEventListener("mousedown", onDown, true);
      addEventListener("mouseup", onUp, true);
      addEventListener("click", swallow, true);
      addEventListener("pointerdown", quiet, true);
      addEventListener("contextmenu", swallow, true);
      addEventListener("keydown", onKey, true);
    },
    stop() {
      if (!on) return;
      on = false;
      box.remove(); sel.remove();
      document.documentElement.style.cursor = "";
      removeEventListener("mousemove", onMove, true);
      removeEventListener("mousedown", onDown, true);
      removeEventListener("mouseup", onUp, true);
      removeEventListener("click", swallow, true);
      removeEventListener("pointerdown", quiet, true);
      removeEventListener("contextmenu", swallow, true);
      removeEventListener("keydown", onKey, true);
      send({ stopped: true });
    },
    /** Picks by selector again (after the page reloaded with a change). */
    select(s) { try { const els = [...document.querySelectorAll(s)].slice(0, 6); if (els.length) pick(els); } catch { } },
  };
  window.__fwPick = api;
  api.start();
})();
