const $ = (id) => document.getElementById(id);
const t = widget.t;
let items = []; // { id, text, done, remind?: ms }
let opening = null; // the item whose reminder choices are showing

// called up with the to-do shortcut: ready to type a new item
widget.on("summon", () => $("new").focus());

$("new").placeholder = t({ "zh-TW": "新增一項，按 Enter", "zh-CN": "新增一项，按 Enter", en: "Add an item" });
$("clear").textContent = t({ "zh-TW": "清除已完成", "zh-CN": "清除已完成", en: "Clear done" });

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const BELL = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2a3.8 3.8 0 0 0-3.8 3.8v2.4L3 10.6h10l-1.2-2.2V6A3.8 3.8 0 0 0 8 2.2Z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/><path d="M6.4 12.4a1.7 1.7 0 0 0 3.2 0" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`;

function save() {
  widget.storage.set("items", items).catch((e) => widget.log(`todo: save failed: ${e.message}`));
  book();
}

// ── reminders ──

const pad = (n) => String(n).padStart(2, "0");
const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** "今天 18:00", "明天 09:00", "11月30日 09:00" */
function when(ms) {
  const d = new Date(ms), days = Math.round((dayStart(d) - dayStart(new Date())) / 864e5);
  if (days === 0) return `${t({ "zh-TW": "今天", "zh-CN": "今天", en: "Today" })} ${hm(d)}`;
  if (days === 1) return `${t({ "zh-TW": "明天", "zh-CN": "明天", en: "Tomorrow" })} ${hm(d)}`;
  return `${new Intl.DateTimeFormat(widget.locale, { month: "short", day: "numeric" }).format(d)} ${hm(d)}`;
}

/** Books the open items' reminders with FullWidget, which keeps the time even while this page is
 *  paused. Bookings go at most 7 days ahead and 20 at a time: the later ones are booked as
 *  their time comes nearer (every hour). */
let booking = Promise.resolve();
function book() {
  booking = booking.then(async () => {
    const now = Date.now();
    const due = items.filter((x) => !x.done && x.remind > now && x.remind - now < 7 * 864e5)
      .sort((a, b) => a.remind - b.remind).slice(0, 20);
    try {
      await widget.notify.cancel();
      const title = widget.settings.get("title") || t({ "zh-TW": "待辦", "zh-CN": "待办", en: "To do" });
      for (const x of due) await widget.notify({ title, body: x.text, at: x.remind, tag: x.id });
    } catch (e) { widget.log(`todo: reminders: ${e.message}`); }
  });
}

/** Ready-made times: in an hour, this evening, tomorrow morning. */
function choices() {
  const now = new Date();
  const list = [[t({ "zh-TW": "1 小時後", "zh-CN": "1 小时后", en: "In 1 hour" }), +now + 3600e3]];
  const evening = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 20);
  if (evening - now > 30 * 60e3) list.push([t({ "zh-TW": "今晚 8 點", "zh-CN": "今晚 8 点", en: "Tonight 8:00" }), +evening]);
  list.push([t({ "zh-TW": "明早 9 點", "zh-CN": "明早 9 点", en: "Tomorrow 9:00" }), +new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 9)]);
  return list;
}

const localValue = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${hm(d)}`; };

function remindPanel(x) {
  const chips = choices().map(([label, at]) => `<button class="w-btn chip" data-act="at" data-at="${Math.round(at / 60e3) * 60e3}" data-no-drag>${esc(label)}</button>`).join("");
  return `<div class="remind" data-for="${x.id}">
    <div class="chips">${chips}</div>
    <div class="custom">
      <input class="w-input" type="datetime-local" min="1000-01-01T00:00" max="9999-12-31T23:59" data-act="custom" value="${x.remind ? localValue(x.remind) : ""}" data-no-drag>
      ${x.remind ? `<button class="w-btn" data-act="unset" data-no-drag>${t({ "zh-TW": "不提醒", "zh-CN": "不提醒", en: "None" })}</button>` : ""}
    </div>
  </div>`;
}

// ── the list ──

function render() {
  $("title").textContent = widget.settings.get("title") || "";
  const done = items.filter((x) => x.done).length;
  const left = items.length - done;
  $("count").innerHTML = items.length
    ? `<span class="small"><b>${done}</b> / ${items.length}</span><span class="big">${left}</span>`
    : "";
  $("prog").style.width = items.length ? `${(done / items.length) * 100}%` : "0";

  // open items first, finished ones sink to the bottom
  const now = Date.now();
  const ordered = [...items.filter((x) => !x.done), ...items.filter((x) => x.done)];
  $("list").innerHTML = ordered.map((x) => {
    const late = !x.done && x.remind && x.remind <= now;
    const bell = t({ "zh-TW": "提醒", "zh-CN": "提醒", en: "Remind me" });
    return `
    <li class="${x.done ? "done" : ""}${opening === x.id ? " opening" : ""}" data-id="${x.id}" data-no-drag>
      <button class="w-check" aria-pressed="${x.done}" data-act="toggle" data-no-drag></button>
      <span class="text">${esc(x.text)}${x.remind && !x.done ? `<span class="when${late ? " late" : ""}">${BELL}${esc(when(x.remind))}</span>` : ""}</span>
      ${x.done ? "" : `<button class="w-btn bell${x.remind ? " set" : ""}" data-act="bell" data-no-drag aria-label="${esc(bell)}" title="${esc(bell)}">${BELL}</button>`}
      <button class="w-btn del" data-act="del" data-no-drag aria-label="delete">×</button>
    </li>${opening === x.id && !x.done ? remindPanel(x) : ""}`;
  }).join("");

  $("empty").textContent = t({ "zh-TW": "還沒有待辦事項", "zh-CN": "还没有待办事项", en: "Nothing to do yet" });
  $("empty").hidden = items.length > 0;
  $("clear").hidden = done === 0;
}

$("add").onsubmit = (e) => {
  e.preventDefault();
  const text = $("new").value.trim();
  if (!text) return;
  items.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), text, done: false });
  $("new").value = "";
  save();
  render();
};

$("list").onclick = (e) => {
  if (dragged) return; // the click that ends a drag
  const btn = e.target.closest("[data-act]");
  if (!btn || btn.dataset.act === "custom") return;
  const id = btn.closest("[data-id], [data-for]").dataset.id || btn.closest("[data-for]").dataset.for;
  const item = items.find((x) => x.id === id);
  if (!item) return;
  switch (btn.dataset.act) {
    case "toggle": item.done = !item.done; if (item.done && opening === id) opening = null; break;
    case "del": items = items.filter((x) => x !== item); break;
    case "bell": opening = opening === id ? null : id; render(); return;
    case "at": item.remind = Number(btn.dataset.at); opening = null; break;
    case "unset": delete item.remind; opening = null; break;
  }
  save();
  render();
};

$("list").addEventListener("change", (e) => {
  if (e.target.dataset.act !== "custom") return;
  const item = items.find((x) => x.id === e.target.closest("[data-for]").dataset.for);
  const at = e.target.value ? new Date(e.target.value).getTime() : NaN;
  if (!item || !isFinite(at)) return;
  item.remind = at;
  opening = null;
  save();
  render();
});

// Esc or a click elsewhere closes the reminder choices
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && opening) { opening = null; render(); } });
document.addEventListener("mousedown", (e) => {
  if (opening && !e.target.closest(".remind") && !e.target.closest(`li[data-id="${opening}"] .bell`)) { opening = null; render(); }
});

$("clear").onclick = () => {
  items = items.filter((x) => !x.done);
  save();
  render();
};

// ── dragging an item to a new place among the open (or among the finished) ones ──

let drag = null, dragged = false;

$("list").addEventListener("pointerdown", (e) => {
  const li = e.target.closest("li");
  if (!li || e.button !== 0 || e.target.closest("button, input") || opening) return;
  drag = { li, id: li.dataset.id, y0: e.clientY, pointer: e.pointerId, on: false };
  dragged = false;
});

$("list").addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.pointer) return;
  const dy = e.clientY - drag.y0;
  if (!drag.on) {
    if (Math.abs(dy) < 5) return;
    drag.on = true;
    drag.li.setPointerCapture(e.pointerId);
    // the others it can pass: the same kind (open or finished), with their resting middles
    const done = drag.li.classList.contains("done");
    drag.peers = [...$("list").children].filter((x) => x.tagName === "LI" && x.classList.contains("done") === done);
    drag.mids = drag.peers.map((x) => { const r = x.getBoundingClientRect(); return r.top + r.height / 2; });
    drag.from = drag.peers.indexOf(drag.li);
    drag.step = drag.li.offsetHeight;
    $("list").classList.add("sorting");
    drag.li.classList.add("dragging");
  }
  // keep it within its group
  const first = drag.peers[0], last = drag.peers[drag.peers.length - 1];
  const min = first.offsetTop - drag.li.offsetTop, max = last.offsetTop + last.offsetHeight - drag.li.offsetTop - drag.li.offsetHeight;
  const y = Math.max(min, Math.min(max, dy));
  drag.li.style.transform = `translateY(${y}px)`;
  // its new place: past every other item whose middle the pointer has passed
  const to = drag.mids.filter((m, i) => i !== drag.from && m < e.clientY).length;
  drag.to = to;
  drag.peers.forEach((x, i) => {
    if (x === drag.li) return;
    const shift = drag.from < to && i > drag.from && i <= to ? -drag.step : drag.from > to && i >= to && i < drag.from ? drag.step : 0;
    x.style.transform = shift ? `translateY(${shift}px)` : "";
  });
});

function endDrag(e) {
  if (!drag || (e && e.pointerId !== drag.pointer)) return;
  const d = drag;
  drag = null;
  if (!d.on) return;
  dragged = true;
  setTimeout(() => { dragged = false; }, 0);
  $("list").classList.remove("sorting");
  if (d.to !== undefined && d.to !== d.from) {
    // the group's new order, then the items array in that order (the other group keeps its own)
    const ids = d.peers.map((x) => x.dataset.id);
    ids.splice(d.to, 0, ids.splice(d.from, 1)[0]);
    const moved = ids.map((id) => items.find((x) => x.id === id));
    const others = items.filter((x) => !ids.includes(x.id));
    items = d.li.classList.contains("done") ? [...others, ...moved] : [...moved, ...others];
    save();
  }
  render();
}
$("list").addEventListener("pointerup", endDrag);
$("list").addEventListener("pointercancel", endDrag);

// reminder times move on ("today" becomes overdue); bookings reach further every hour
setInterval(render, 60e3);
setInterval(book, 3600e3);

widget.settings.onChange(() => { render(); book(); });
widget.storage.get("items").then((v) => { items = Array.isArray(v) ? v : []; render(); book(); });
