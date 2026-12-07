"use strict";
/* A desk shown before it's applied, or drawn for its picture (Windows/DeskPreview.cs). The host
   sends "show": the stage's size in DIP, the cards on it, and for each installed widget its
   settings and look; the widgets run in frames with the website's widget host
   (site/widget-host.js), with nothing they saved. "drawn" goes back once they're up. */

const host = window.chrome && window.chrome.webview;
const stage = document.getElementById("stage");
const ROOT = location.origin + "/";
const FITS = { fill: "cover", fit: "contain", stretch: "100% 100%", center: "auto", tile: "auto", span: "cover" };
let shown = 0;

// what widgets ask the app for, answered with calm made-up figures; what they read from the internet
// or the PC (FROM_APP) is asked of FullWidget, which answers as for the installed widget on the
// desktop, so the weather isn't an empty card. Not for a picture: there it stays unanswered.
const GB = 1024 ** 3;
const SYSTEM = {
  cpu: { usage: 18.4, cores: 12 },
  memory: { usage: 54.2, total: 16 * GB, used: Math.round(8.67 * GB), available: Math.round(7.33 * GB) },
  network: { down: 1240000, up: 186000, totalDown: Math.round(2.1 * GB), totalUp: Math.round(0.7 * GB) },
};
const SAMPLE = {
  "system.subscribe": () => SYSTEM,
  "system.unsubscribe": () => null,
  "system.history": () => {
    const now = Date.now(), points = [];
    for (let i = 299; i >= 0; i--) { const s = i / 9; points.push([now - i * 1000, 18 + 6 * Math.sin(s), 54 + Math.sin(s / 3), 1.2e6 * (0.6 + 0.4 * Math.sin(s / 2)), 1.8e5]); }
    return { now, points };
  },
  "media.get": () => ({ available: false }),
  "media.subscribe": () => ({ available: false }),
  "media.unsubscribe": () => null,
  "audio.get": () => ({ available: true, volume: 40, muted: false, device: "" }),
  "audio.subscribe": () => ({ available: true, volume: 40, muted: false, device: "" }),
  "audio.unsubscribe": () => null,
  "notify.show": () => null,
  "notify.cancel": () => null,
};

const FROM_APP = ["net.fetch", "system.info", "system.adapters", "shell.info", "recycle.query"];
const asked = new Map();
let askN = 0;
const askApp = (widget, method) => (p) => new Promise((resolve, reject) => {
  if (!host) return reject(new Error("not available"));
  const n = ++askN;
  asked.set(n, { resolve, reject });
  host.postMessage({ m: "call", n, widget, method, p });
  setTimeout(() => { if (asked.delete(n)) reject(new Error("timed out")); }, 30000);
});
const callsFor = (widget) => ({ ...SAMPLE, ...Object.fromEntries(FROM_APP.map((x) => [x, askApp(widget, x)])) });

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function show(d) {
  const my = ++shown;
  document.body.className = d.mode;
  stage.style.width = d.width + "px";
  stage.style.height = d.height + "px";
  stage.innerHTML = "";
  document.getElementById("wall")?.remove();
  // the work area fills the picture, the cards scaled with it; over the screen, one to one
  stage.style.transform = d.mode === "capture" ? `scale(${innerWidth / d.width})` : "";
  document.body.classList.toggle("walled", !!d.wallpaper);
  if (d.wallpaper) {
    const wall = document.createElement("div");
    wall.id = "wall";
    wall.style.backgroundImage = `url("wallpaper?v=${my}")`;
    wall.style.backgroundSize = FITS[d.fit] || "cover";
    if (d.fit === "tile") wall.style.backgroundRepeat = "repeat";
    document.body.prepend(wall);
  }

  // over the screen: what this is, and apply it from here or go back to the control center, in
  // one bar so it covers as little as it can
  document.getElementById("bar")?.remove();
  document.getElementById("say-note")?.remove();
  if (d.bar) {
    const bar = document.createElement("div");
    bar.id = "bar";
    // the AI's desk: another sentence changes it from here (App.DeskAi.cs)
    const say = d.say ? `<form class="say" id="say-form"><input id="say" maxlength="300" placeholder="${esc(d.say.hint)}" title="${esc(d.say.hint)}" autocomplete="off" spellcheck="false" aria-label="${esc(d.say.hint)}">
      <button type="submit" class="send">${esc(d.say.button)}</button></form>` : "";
    bar.innerHTML = `${d.banner ? `<span class="what"><b title="${esc(d.banner.title)}">${esc(d.banner.title)}</b><small title="${esc(d.banner.text || "")}">${esc(d.banner.text || "")}</small></span>` : ""}${say}
      <button data-id="back">${esc(d.bar.back)}</button><button data-id="apply" class="primary">${esc(d.bar.apply)}</button>`;
    bar.addEventListener("click", (e) => { const b = e.target.closest("button[data-id]"); if (b && host) host.postMessage({ m: "action", id: b.dataset.id }); });
    document.body.appendChild(bar);
    if (d.say) {
      const note = document.createElement("div");
      note.id = "say-note";
      note.hidden = true;
      document.body.appendChild(note);
      const input = document.getElementById("say");
      input.addEventListener("mousedown", () => host && host.postMessage({ m: "focus" }));
      document.getElementById("say-form").addEventListener("submit", (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (!text || bar.classList.contains("busy") || !host) return;
        host.postMessage({ m: "say", text });
      });
    }
  }

  const banner = document.getElementById("banner");
  banner.hidden = !d.banner || !!d.bar;
  if (d.banner && !d.bar) {
    document.getElementById("banner-title").textContent = d.banner.title;
    document.getElementById("banner-text").textContent = d.banner.text || "";
  }

  // the bar goes where it covers less of the desk: the top, or the bottom
  const bar = document.getElementById("bar");
  if (bar) {
    const w = bar.offsetWidth, h = bar.offsetHeight, x = (innerWidth - w) / 2;
    const covered = (y) => d.items.reduce((sum, it) => sum + Math.max(0, Math.min(x + w, it.x + it.w) - Math.max(x, it.x)) * Math.max(0, Math.min(y + h, it.y + it.h) - Math.max(y, it.y)), 0);
    bar.classList.toggle("bottom", covered(innerHeight - 18 - h) < covered(18));
  }

  const jobs = d.items.map(async (it, i) => {
    const card = document.createElement("div");
    card.className = "card";
    card.style.cssText = `left:${it.x}px;top:${it.y}px;width:${it.w}px;height:${it.h}px;--i:${i}`;
    stage.appendChild(card);
    if (!it.folder) {
      // not installed: where it goes and what it is (the market's picture of it, when there is one)
      card.innerHTML = it.picture
        ? `<div class="ghost shot"><img src="${esc(it.picture)}" alt=""></div>`
        : `<div class="ghost">${it.icon ? `<img src="${esc(it.icon)}" alt="">` : ""}<b>${esc(it.name)}</b>${it.note ? `<small>${esc(it.note)}</small>` : ""}</div>`;
      return;
    }
    const frame = document.createElement("iframe");
    frame.setAttribute("allowtransparency", "true");
    card.appendChild(frame);
    try {
      await window.FWHost.mount(frame, {
        folder: it.folder, root: ROOT, locale: d.locale, theme: it.theme, settings: it.settings || {},
        size: { width: it.w, height: it.h }, storage: {}, look: it.look || {}, css: it.css || "", calls: callsFor(it.folder),
      });
    } catch (e) {
      console.warn("desk: " + it.folder + ": " + e.message);
      card.innerHTML = `<div class="ghost"><b>${esc(it.name)}</b></div>`;
    }
  });
  await Promise.allSettled(jobs);
  // fonts, pictures and the first tick of each widget
  await document.fonts.ready.catch(() => {});
  await sleep(d.mode === "capture" ? 1200 : 300);
  if (my === shown && host) host.postMessage({ m: "drawn" });
}

/** The AI is changing the desk ("busy"), or couldn't ("problem"): said under the bar. */
function said(kind, text) {
  const bar = document.getElementById("bar"), note = document.getElementById("say-note"), input = document.getElementById("say");
  if (!bar || !note || !input) return;
  const busy = kind === "busy";
  bar.classList.toggle("busy", busy);
  input.disabled = busy;
  bar.querySelector(".send").disabled = busy;
  note.textContent = text || "";
  note.className = busy ? "" : "problem";
  note.hidden = !text;
  if (!busy) input.focus();
}

if (host) {
  host.addEventListener("message", (e) => {
    const m = e.data || {};
    if (m.ev === "show") show(m.d);
    else if (m.ev === "busy" || m.ev === "problem") said(m.ev, m.d);
    else if (m.ev === "called" && asked.has(m.n)) {
      const a = asked.get(m.n);
      asked.delete(m.n);
      if (m.e) a.reject(new Error(m.e)); else a.resolve(m.r);
    }
  });
  host.postMessage({ m: "ready" });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !document.getElementById("bar")) return;
    // Esc in the box clears what was typed first
    if (e.target.id === "say" && e.target.value) { e.target.value = ""; return; }
    host.postMessage({ m: "action", id: "back" });
  });
}
