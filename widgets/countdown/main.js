const $ = (id) => document.getElementById(id);
const t = widget.t;
let opts = widget.settings.get();
let start = null; // when counting began, for the dots of a date that doesn't repeat

const zh = widget.locale.toLowerCase().startsWith("zh");
const hans = /^zh-(cn|sg|hans)/i.test(widget.locale);

$("edit").textContent = t({ "zh-TW": "編輯", "zh-CN": "编辑", en: "Edit" });
$("l-title").textContent = t({ "zh-TW": "名稱", "zh-CN": "名称", en: "Name" });
$("l-date").textContent = t({ "zh-TW": "日期", "zh-CN": "日期", en: "Date" });
$("cancel").textContent = t({ "zh-TW": "取消", "zh-CN": "取消", en: "Cancel" });
$("save").textContent = t({ "zh-TW": "儲存", "zh-CN": "保存", en: "Save" });
const option = (value, text) => `<option value="${value}">${text}</option>`;
$("f-kind").innerHTML = option("solar", t({ "zh-TW": "公曆", "zh-CN": "公历", en: "Gregorian" })) +
  option("lunar", t({ "zh-TW": "農曆", "zh-CN": "农历", en: "Lunar" }));
$("f-repeat").innerHTML = option("none", t({ "zh-TW": "不重複", "zh-CN": "不重复", en: "Once" })) +
  option("monthly", t({ "zh-TW": "每月", "zh-CN": "每月", en: "Monthly" })) +
  option("yearly", t({ "zh-TW": "每年", "zh-CN": "每年", en: "Yearly" }));

const DAY = 864e5;
const midnight = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const daysBetween = (a, b) => Math.round((midnight(b) - midnight(a)) / DAY);
const parse = (s) => { const [y, m, d] = String(s || "").split("-").map(Number); return y ? new Date(y, m - 1, d) : null; };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ── the lunar calendar (Intl's Chinese calendar) ──

const LUNAR = new Intl.DateTimeFormat("en-u-ca-chinese", { year: "numeric", month: "numeric", day: "numeric" });
const MONTHS = hans
  ? ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "十一月", "腊月"]
  : ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "臘月"];
const DAYS = ["初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"];

/** A day's lunar date: { year, month (1–12), leap, day }. */
function lunarOf(d) {
  const p = Object.fromEntries(LUNAR.formatToParts(d).map((x) => [x.type, x.value]));
  return { year: +p.relatedYear, month: parseInt(p.month, 10), leap: p.month.endsWith("bis"), day: +p.day };
}
const monthName = (m, leap) => zh ? `${leap ? (hans ? "闰" : "閏") : ""}${MONTHS[m - 1]}` : `${leap ? "leap " : ""}month ${m}`;
const dayName = (d) => (zh ? DAYS[d - 1] : String(d));
const lunarText = (l, withMonth = true) => zh
  ? `${t({ "zh-TW": "農曆", "zh-CN": "农历" })}${withMonth ? monthName(l.month, l.leap) : ""}${dayName(l.day)}`
  : withMonth ? `lunar ${l.leap ? "leap " : ""}${l.month}/${l.day}` : `lunar day ${l.day}`;

/** The day a lunar date falls on. A 30th its month doesn't have is the month's last day; a leap
 *  month the year doesn't have is the ordinary one. */
function fromLunar(year, month, day, leap = false) {
  // the lunar new year is between 21 Jan and 20 Feb: this starts a few days before the date
  const from = new Date(year, 0, 15 + Math.floor((month - 1) * 29.53) + day);
  let last = null;
  for (let i = 0; i < 80; i++) {
    const d = addDays(from, i);
    const l = lunarOf(d);
    if (l.year === year && l.month === month && l.leap === leap) {
      if (l.day === day) return d;
      last = d;
    } else if (last) return last;
  }
  return leap ? fromLunar(year, month, day, false) : last;
}

/** The leap month of a lunar year, or 0. */
function leapMonthOf(year) {
  for (let i = 0; i < 420; i += 20) {
    const l = lunarOf(new Date(year, 0, 21 + i));
    if (l.year === year && l.leap) return l.month;
  }
  return 0;
}

/** The nearest day on or after (dir 1) or before (dir -1) `from` that is lunar day `want`;
 *  in a month too short for it, the month's last day. */
function lunarDay(from, dir, want) {
  for (let i = 0; i < 32; i++) {
    const d = addDays(from, dir > 0 ? i : -1 - i);
    const l = lunarOf(d);
    if (l.day === want || (want > l.day && lunarOf(addDays(d, 1)).day === 1)) return d;
  }
  return null;
}

// ── when ──

/** The date set, and around today: the next time it comes (today included) and the time before. */
function around(today) {
  const base = parse(opts.date);
  if (!base) return null;
  const rep = opts.repeat;
  if ((rep !== "monthly" && rep !== "yearly") || base >= today) return { base, next: base, prev: null };
  let list; // ascending
  if (!opts.lunar) {
    const day = base.getDate();
    const on = (y, m) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate())); // 31st → the month's last day
    list = rep === "yearly"
      ? [-1, 0, 1].map((k) => on(today.getFullYear() + k, base.getMonth()))
      : [-1, 0, 1].map((k) => on(today.getFullYear(), today.getMonth() + k));
  } else {
    const L = lunarOf(base);
    if (rep === "yearly") {
      const y = lunarOf(today).year;
      list = [y - 1, y, y + 1].map((x) => fromLunar(x, L.month, L.day));
    } else list = [lunarDay(today, -1, L.day), lunarDay(today, 1, L.day)];
  }
  list = list.filter((d) => d && d >= base);
  return {
    base,
    next: list.find((d) => d >= today),
    prev: list.filter((d) => d < today).pop() || base,
  };
}

// ── showing it ──

function render() {
  const today = midnight(new Date());
  const when = around(today);
  $("view").hidden = !when;
  $("setup").hidden = !!when;
  if (!when) { openSetup(false); return; }
  const { next, prev } = when;
  const diff = daysBetween(today, next);
  $("title").textContent = opts.title || "";
  let pre = "", num, unit;
  if (diff > 0) {
    pre = t({ "zh-TW": "還有", "zh-CN": "还有", en: "" });
    num = diff;
    unit = t({ "zh-TW": "天", "zh-CN": "天", en: diff === 1 ? "day to go" : "days to go" });
  } else if (diff === 0) {
    num = t({ "zh-TW": "今天", "zh-CN": "今天", en: "Today" });
    unit = "";
  } else {
    pre = t({ "zh-TW": "已經", "zh-CN": "已经", en: "" });
    num = -diff;
    unit = t({ "zh-TW": "天", "zh-CN": "天", en: -diff === 1 ? "day since" : "days since" });
  }
  $("pre").textContent = pre;
  $("num").textContent = num;
  $("unit").textContent = unit;
  $("meta").textContent = meta(next);
  $("meta").title = $("meta").textContent;
  $("stamp").innerHTML = `${next.getMonth() + 1}.${String(next.getDate()).padStart(2, "0")}<small>${next.getFullYear()}</small>`;

  // Dots: from the time before (or when counting began) to the next time. One per day for short
  // spans, otherwise 40 for the whole span.
  const from = prev || (start ? parse(start) : today);
  const total = daysBetween(from, next);
  if (diff > 0 && total > 0) {
    const count = total <= 60 ? total : 40;
    const gone = Math.round(((total - diff) / total) * count);
    $("dots").innerHTML = Array.from({ length: count }, (_, i) =>
      `<i class="${i < gone ? "on" : i === gone ? "now" : ""}"></i>`).join("");
    $("dots").style.gridTemplateColumns = `repeat(${Math.min(20, count)}, 1fr)`;
  } else $("dots").innerHTML = "";
}

/** The line under the number: the date, and how it repeats. */
function meta(next) {
  const loc = widget.locale;
  const rep = opts.repeat === "yearly" || opts.repeat === "monthly" ? opts.repeat : "";
  const day = new Intl.DateTimeFormat(loc, rep
    ? { month: "long", day: "numeric", weekday: "short" }
    : { year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(next);
  const every = rep === "yearly" ? t({ "zh-TW": "每年", "zh-CN": "每年", en: "Every year, " })
    : rep === "monthly" ? t({ "zh-TW": "每月", "zh-CN": "每月", en: "Every month, " }) : "";
  if (opts.lunar) return `${every}${lunarText(lunarOf(next), rep !== "monthly")} · ${day}`;
  return rep ? `${every}${zh ? " · " : ""}${day}` : day;
}

// ── editing ──

function fillLunar(l) {
  const ly = $("f-ly");
  if (!ly.options.length) {
    let html = "";
    for (let y = 1901; y <= 2099; y++) html += option(y, zh ? `${y}${t({ "zh-TW": "年", "zh-CN": "年" })}` : y);
    ly.innerHTML = html;
  }
  ly.value = l.year;
  const leap = leapMonthOf(l.year);
  let months = "";
  for (let m = 1; m <= 12; m++) {
    months += option(`${m}`, monthName(m, false));
    if (m === leap) months += option(`${m}L`, monthName(m, true));
  }
  $("f-lm").innerHTML = months;
  $("f-lm").value = `${l.month}${l.leap && l.month === leap ? "L" : ""}`;
  if (!$("f-lm").value) $("f-lm").value = `${l.month}`;
  if (!$("f-ld").options.length) $("f-ld").innerHTML = DAYS.map((_, i) => option(i + 1, dayName(i + 1))).join("");
  $("f-ld").value = l.day;
}

/** The day the lunar pickers point at. */
function pickedLunar() {
  const m = $("f-lm").value;
  return fromLunar(+$("f-ly").value, parseInt(m, 10), +$("f-ld").value, m.endsWith("L"));
}

function showKind() {
  const lunar = $("f-kind").value === "lunar";
  $("f-date").hidden = lunar;
  $("f-lunar").hidden = !lunar;
}

function openSetup(focus = true) {
  $("view").hidden = true;
  $("setup").hidden = false;
  $("cancel").hidden = !parse(opts.date);
  $("f-title").value = opts.title || "";
  const date = parse(opts.date) || midnight(new Date());
  $("f-date").value = opts.date || "";
  $("f-kind").value = opts.lunar ? "lunar" : "solar";
  $("f-repeat").value = opts.repeat === "yearly" || opts.repeat === "monthly" ? opts.repeat : "none";
  fillLunar(lunarOf(date));
  showKind();
  if (focus) $("f-title").focus();
}

// switching calendars carries the day over
$("f-kind").onchange = () => {
  if ($("f-kind").value === "lunar") fillLunar(lunarOf(parse($("f-date").value) || midnight(new Date())));
  else { const d = pickedLunar(); if (d) $("f-date").value = iso(d); }
  showKind();
};
// a year has its own leap month (or none)
$("f-ly").onchange = () => {
  const m = $("f-lm").value;
  fillLunar({ year: +$("f-ly").value, month: parseInt(m, 10), leap: m.endsWith("L"), day: +$("f-ld").value });
};

$("edit").onclick = () => openSetup();
$("cancel").onclick = render;
let saving = false; // four settings change one after another: show the result once
$("setup").onsubmit = async (e) => {
  e.preventDefault();
  const lunar = $("f-kind").value === "lunar";
  const picked = lunar ? pickedLunar() : parse($("f-date").value);
  if (!picked) { $("f-date").focus(); return; }
  const date = iso(picked);
  saving = true;
  try {
    if (date !== opts.date) { start = iso(midnight(new Date())); await widget.storage.set("start", start); }
    await widget.settings.set("title", $("f-title").value.trim());
    await widget.settings.set("lunar", lunar);
    await widget.settings.set("repeat", $("f-repeat").value);
    await widget.settings.set("date", date);
  } finally {
    saving = false;
    opts = widget.settings.get();
    render();
  }
};

function scheduleMidnight() {
  const now = new Date();
  setTimeout(() => { render(); scheduleMidnight(); }, midnight(new Date(+now + DAY)) - now + 5000);
}

widget.settings.onChange((s) => { opts = s; if (!saving) render(); });
widget.appearance.onChange(render);
widget.storage.get("start").then((v) => { start = v || null; render(); });
scheduleMidnight();
