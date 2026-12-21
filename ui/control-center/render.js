"use strict";

// ───────────────────────── rendering ─────────────────────────

/** Static text in index.html: data-t holds the Traditional Chinese wording. */
function renderFrame() {
  document.documentElement.lang = LANG === "en" ? "en" : LANG === "zh-CN" ? "zh-Hans" : "zh-Hant";
  document.title = t("FullWidget 控制中心");
  document.querySelectorAll("[data-t]").forEach((el) => {
    el.innerHTML = t(el.dataset.t).split("\n").map(esc).join("<br>");
  });
  document.querySelectorAll("[data-t-label]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.tLabel)));
}

function render() {
  if (!S) return;
  renderFrame();
  $("version").textContent = `v${S.version}`;
  $("count-mine").textContent = S.instances.length;
  $("count-add").textContent = S.catalog.length;
  const ups = updatesCount();
  $("count-market").textContent = ups || "";
  $("count-market").className = ups ? "num badge" : "num";
  $("count-market").title = ups ? t("{n} 個可以更新", { n: ups }) : "";
  $("edit-switch").setAttribute("aria-checked", String(S.editMode));
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.page === ui.page));

  morph($("main"), `${S.firstRunHint ? `<div class="hint" data-key="first-run-hint" role="note">
      <div class="hint-text"><b>${t("讓 FullWidget 留在工作列")}</b><span>${t("把時鐘旁 ^ 裡的 FullWidget 圖示拖到工作列，或在 Windows 設定 › 個人化 › 工作列 › 其他系統匣圖示 裡打開它")}</span></div>
      <button class="btn small" data-action="hintDone">${t("知道了")}</button>
    </div>` : ""}<div data-key="page-${ui.page}" style="display:contents">${PAGES[ui.page]()}</div>`);
  placeMarks();
  keyNavRefresh();
  if (modelPick) {
    // the list follows the model box; it goes when the box does (another page, another service)
    const box = document.querySelector(".model-field");
    if (!box || !box.querySelector('[data-action="aiModelPick"]')) closeModelPick();
    else { modelPick.anchor = box; fillModelPick(); placeModelPick(); }
  }
  if (typeof drawPop === "function") drawPop(); // the automation's editor follows its chip (auto.js)
  if (document.body.classList.contains("enter")) setTimeout(() => document.body.classList.remove("enter"), 900);
}

/** Sliding selection blocks: nav, widget list, tabs and segmented controls. */
function placeMarks() {
  const nav = document.querySelector(".nav button.on");
  if (nav) slide(document.querySelector(".nav-mark"), { y: nav.offsetTop, h: nav.offsetHeight });
  const item = document.querySelector(".item.on");
  if (item) slide(document.querySelector(".list-mark"), { y: item.offsetTop, h: item.offsetHeight });
  const tab = document.querySelector(".tabs button.on");
  if (tab) slide(document.querySelector(".tabs-mark"), { x: tab.offsetLeft, w: tab.offsetWidth });
  document.querySelectorAll(".seg").forEach((s) => {
    const on = s.querySelector("button.on");
    const mark = s.querySelector(".seg-mark");
    if (on) slide(mark, { x: on.offsetLeft, w: on.offsetWidth });
    if (mark) mark.style.opacity = on ? "1" : "0";
  });
  document.querySelectorAll('input[type="range"]').forEach(fillRange);
}

function slide(mark, { x = 0, y = 0, w, h }) {
  if (!mark) return;
  const first = !mark.dataset.placed;
  if (first) mark.style.transition = "none"; // new marks appear in place, they don't fly in
  mark.style.transform = `translate(${x}px, ${y}px)`;
  if (w != null) mark.style.width = `${w}px`;
  if (h != null) mark.style.height = `${h}px`;
  if (first) {
    mark.dataset.placed = "1";
    mark.getBoundingClientRect();
    requestAnimationFrame(() => (mark.style.transition = ""));
  }
}

function fillRange(r) {
  const p = ((r.value - r.min) / (r.max - r.min)) * 100;
  r.style.setProperty("--p", `${p}%`);
}

// ───────────────────────── arrow keys: focus moves within a group ─────────────────────────

/** Groups the arrow keys move focus in; Tab still goes from group to group. "roving": the group is
 *  one stop for Tab (its chosen item, or the one last focused), the arrows go round it. "grid":
 *  ←/→ the next one in order, ↑/↓ the one above or below. `to` is what gets focus for an item. */
const KEY_GROUPS = [
  { sel: ".nav", items: "button[data-page]", dir: "v", roving: true },
  { sel: ".list", items: ".item", dir: "v", roving: true },
  { sel: ".tabs", items: "[role=tab]", dir: "h", roving: true },
  { sel: ".layouts", items: ".lay", dir: "h", roving: true },
  { sel: ".seg", items: "button", dir: "h", roving: true },
  { sel: ".cats", items: ".chip", dir: "h", roving: true },
  { sel: ".accents", items: ".ac-dot", dir: "h", roving: true },
  { sel: ".pick-list", items: ".pick-row", dir: "v" },
  { sel: ".gallery", items: ".card", dir: "grid" },
  { sel: ".themes", items: ".theme-slot", dir: "grid", to: (i) => i.querySelector(".theme") },
  { sel: ".dx-start", items: ".dx-choice", dir: "grid" },
  { sel: ".dx-list", items: "input[type=checkbox]", dir: "v" },
  { sel: ".set-toc", items: "button", dir: "v", roving: true },
  { sel: ".ed-actions, .t-actions, .sheet-foot", items: ".btn, .link", dir: "h" },
];
const KEY_GROUP_SEL = KEY_GROUPS.map((g) => g.sel).join(", ");

const usable = (el) => el && !el.disabled && el.getClientRects().length > 0;
function groupOf(el) { return KEY_GROUPS.find((g) => el.matches(g.sel)); }
function groupItems(box, g) { return [...box.querySelectorAll(g.items)].filter((i) => i.closest(KEY_GROUP_SEL) === box && usable(g.to ? g.to(i) : i)); }
const focusTarget = (g, item) => (g.to ? g.to(item) : item);
const chosen = (i) => i.classList.contains("on") || i.getAttribute("aria-selected") === "true";

/** Gives each roving group its one Tab stop, and makes cards focusable for the arrows (not Tab). */
function keyNavRefresh() {
  for (const g of KEY_GROUPS.filter((x) => x.roving)) {
    for (const box of document.querySelectorAll(g.sel)) {
      const items = groupItems(box, g);
      const stop = items.find((i) => i === document.activeElement) || items.find(chosen) || items[0];
      for (const i of items) i.tabIndex = i === stop ? 0 : -1;
    }
  }
  document.querySelectorAll(".gallery .card:not([tabindex])").forEach((c) => { c.tabIndex = -1; });
}

/** The item ↑ or ↓ of `cur` in a grid: in the nearest row that way, the closest across. */
function gridStep(items, cur, down) {
  const r = cur.getBoundingClientRect(), cx = r.left + r.width / 2;
  const way = items.map((i) => ({ i, b: i.getBoundingClientRect() }))
    .filter(({ b }) => (down ? b.top >= r.bottom - 4 : b.bottom <= r.top + 4));
  if (!way.length) return null;
  const edge = down ? Math.min(...way.map((x) => x.b.top)) : Math.max(...way.map((x) => x.b.bottom));
  const row = way.filter(({ b }) => Math.abs((down ? b.top : b.bottom) - edge) < 12);
  // the closest across; as close on both sides (under a wide one), the left one
  const off = (x) => Math.abs(x.b.left + x.b.width / 2 - cx);
  row.sort((a, b) => (Math.abs(off(a) - off(b)) > 2 ? off(a) - off(b) : a.b.left - b.b.left));
  return row[0].i;
}

/** Where an arrow (or Home/End) goes from `item` in a group; null when it doesn't go anywhere there. */
function keyStep(g, items, item, key) {
  const n = items.length, at = items.indexOf(item);
  if (!n || at < 0) return null;
  if (key === "Home") return items[0];
  if (key === "End") return items[n - 1];
  const back = key === "ArrowUp" || key === "ArrowLeft";
  if (g.dir === "grid") {
    if (key === "ArrowLeft" || key === "ArrowRight") return items[at + (back ? -1 : 1)] || null;
    return gridStep(items, item, !back);
  }
  if ((g.dir === "v") !== (key === "ArrowUp" || key === "ArrowDown")) return null;
  const next = at + (back ? -1 : 1);
  return g.roving ? items[(next + n) % n] : items[next] || null;
}

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || recording) return;
  const el = e.target;
  if (!(el instanceof Element)) return;
  // the card itself: Enter or Space presses its main button
  if ((e.key === "Enter" || e.key === " ") && el.matches(".gallery .card")) {
    e.preventDefault();
    (el.querySelector(".card-foot .btn:not([disabled])") || [...el.querySelectorAll("button")].find(usable))?.click();
    return;
  }
  if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
  // what's typed into, picked from or slid keeps its keys
  if (el.matches("textarea, select, [contenteditable], [contenteditable] *") || (el.tagName === "INPUT" && el.type !== "checkbox")) return;
  for (let box = el.closest(KEY_GROUP_SEL); box; box = box.parentElement && box.parentElement.closest(KEY_GROUP_SEL)) {
    const g = groupOf(box);
    const items = groupItems(box, g);
    const item = items.find((i) => i === el || i.contains(el));
    const to = item && keyStep(g, items, item, e.key);
    if (!to) continue;
    e.preventDefault();
    if (g.roving) for (const i of items) i.tabIndex = i === to ? 0 : -1;
    const f = focusTarget(g, to);
    f.focus({ preventScroll: true });
    f.scrollIntoView({ block: "nearest", inline: "nearest" });
    return;
  }
});

/** Updates `target` to match `html` in place, keeping focus, scroll, typing and animations. */
let dragging = null;
function morph(target, html) {
  const tpl = document.createElement("template");
  tpl.innerHTML = html;
  morphChildren(target, tpl.content);
}

function morphChildren(a, b) {
  const ac = [...a.childNodes], bc = [...b.childNodes];
  for (let i = 0; i < bc.length; i++) {
    const x = ac[i], y = bc[i];
    if (!x) { a.appendChild(y); continue; }
    if (x.nodeType !== y.nodeType || x.nodeName !== y.nodeName || (x.nodeType === 1 && x.getAttribute("data-key") !== y.getAttribute("data-key"))) {
      a.replaceChild(y, x);
      continue;
    }
    if (x.nodeType !== 1) { if (x.nodeValue !== y.nodeValue) x.nodeValue = y.nodeValue; continue; }
    // a button waiting for its second click ("再按一次刪除") keeps its look until it's pressed or times out
    if (arm && arm.el === x) continue;
    syncAttrs(x, y);
    if (x.nodeName === "TEXTAREA") { syncValue(x, y.textContent); continue; }
    morphChildren(x, y);
    // a field with no value in the page (a key being pasted, a name being typed) is the user's: a
    // re-render (one comes when a field loses focus) must not empty it
    if (x.nodeName === "INPUT" && y.hasAttribute("value")) syncValue(x, y.getAttribute("value"));
    if (x.nodeName === "SELECT") {
      const sel = y.querySelector("option[selected]");
      if (sel) syncValue(x, sel.getAttribute("value"));
    }
  }
  for (let i = ac.length - 1; i >= bc.length; i--) a.removeChild(ac[i]);
}

function syncAttrs(x, y) {
  // tabindex is keyNavRefresh's: which item of a group Tab stops at
  for (const { name } of [...x.attributes]) if (!y.hasAttribute(name) && name !== "style" && name !== "data-placed" && name !== "tabindex") x.removeAttribute(name);
  for (const { name, value } of [...y.attributes]) {
    if (name === "style" && /(nav|list|tabs|seg)-mark/.test(x.className)) continue; // positioned by slide()
    if (x.getAttribute(name) !== value) x.setAttribute(name, value);
  }
  if (!y.hasAttribute("style") && x.hasAttribute("style") && !/mark/.test(x.className)) x.removeAttribute("style");
}

function syncValue(el, value) {
  if (el === document.activeElement || el === dragging) return; // never fight the user
  if (el.value !== value) el.value = value;
}
