// 自動切換: the context automation's rules (App.Automation.cs, Core/Rules.cs). Each rule is a card
// that reads like a sentence, "當〔條件〕就〔動作〕"; every part is a chip that opens a small editor
// next to it. Changes are kept at once. Loaded after app.js, whose helpers it uses.

const AU_ICON = {
  app: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18"/>',
  time: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  screens: '<rect x="2.5" y="4.5" width="12.5" height="9" rx="1.5"/><path d="M9.5 16.5h10a1.5 1.5 0 0 0 1.5-1.5V9.5"/><path d="M6 17h5"/>',
  power: '<rect x="3" y="7.5" width="16" height="9" rx="2"/><path d="M21.5 10.5v3M7 10.5v3M10.5 10.5v3"/>',
  media: '<path d="M9 18V6.5l10-2V16"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/>',
  fullscreen: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  network: '<path d="M2.5 9.5a14 14 0 0 1 19 0M5.5 13a9.5 9.5 0 0 1 13 0M8.6 16.3a5 5 0 0 1 6.8 0"/><circle cx="12" cy="19.3" r=".9"/>',
  layout: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
  theme: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.2 0 1.7-.9 1.3-1.8l-.4-.9c-.5-1.1.3-2.3 1.5-2.3h2.1a4 4 0 0 0 4-4c0-4.4-3.8-8-8.5-8z"/><circle cx="7.8" cy="11" r="1"/><circle cx="10.3" cy="7.2" r="1"/><circle cx="14.8" cy="7.6" r="1"/>',
  show: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  hide: '<path d="M4 4l16 16M9.9 5.8A10 10 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a17 17 0 0 1-2.9 3.7M6.3 7.3A16.6 16.6 0 0 0 2.5 12S6 18.5 12 18.5c1.7 0 3.2-.5 4.5-1.2"/>',
  up: '<path d="M6 14l6-6 6 6"/>',
  down: '<path d="M6 10l6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
};
const auIcon = (k) => `<svg class="au-i" viewBox="0 0 24 24" aria-hidden="true">${AU_ICON[k] || ""}</svg>`;

const AU_KINDS = [
  ["app", "程式", "前景是某個程式，或某個程式開著"],
  ["time", "時間", "每天或星期幾，從幾點到幾點"],
  ["screens", "螢幕", "只有一個，或接上了外接螢幕"],
  ["power", "電源", "用電池，或插著電"],
  ["media", "媒體", "有東西在播放"],
  ["fullscreen", "全螢幕", "有程式全螢幕，例如遊戲、影片"],
  ["network", "網路", "連著某個網路，例如家裏的 Wi-Fi"],
];
const AU_ACTS = [
  ["layout", "切到佈局方案", "符合時切過去，結束後切回原來的"],
  ["theme", "換主題", "符合時換上，結束後換回原來的（連同微調）"],
  ["show", "這時才顯示組件", "平常收起來，符合時才出現"],
  ["hide", "這時隱藏組件", "符合時收起來"],
];
const AU_DAYS = ["週一", "週二", "週三", "週四", "週五", "週六", "週日"];

let aupop = null;      // the open editor: { what, rule, i, kind, key (its anchor's data-key), el }
let auPrograms = null; // the programs with a window open, once asked for
let auNetworks = null; // the networks connected, once asked for
let auSaving = new Map(); // rule id → timer, for the name typed
// actions added but not filled in yet (no layout picked, no widget ticked): the host keeps only
// what's filled in, so the page remembers these until they are, or are deleted
const auPending = new Map(); // rule id → Set of kinds

const auRules = () => S.automation?.rules || [];
const auRule = (id) => auRules().find((r) => r.id === id);
const auProgramName = (exe) => (auPrograms || []).find((p) => p.program === exe)?.name || exe.replace(/\.exe$/i, "");
const auList = (xs, max = 2) => xs.length <= max ? xs.join(t("、")) : t("{list} 等 {n} 個", { list: xs.slice(0, max).join(t("、")), n: xs.length });
// as My widgets names them: "時鐘 #2" when there are several of the same widget
const instName = (id) => names()[id] || t("已移除的組件");

function auDays(days) {
  if (!days || !days.length || days.length === 7) return "";
  const k = [...days].sort().join("");
  if (k === "12345") return t("平日");
  if (k === "67") return t("週末");
  return days.map((d) => t(AU_DAYS[d - 1])).join(t("、"));
}

/** What a condition says, in a few words; `warn` when it isn't filled in yet. */
function condText(c) {
  switch (c.kind) {
    case "app": {
      if (!c.apps?.length) return { text: t("選程式…"), warn: true };
      const names = auList(c.apps.map(auProgramName));
      return { text: c.running ? t(c.not ? "沒開 {list}" : "開著 {list}", { list: names }) : t(c.not ? "前景不是 {list}" : "前景是 {list}", { list: names }) };
    }
    case "time": {
      const days = auDays(c.days);
      return { text: (days ? days + " " : "") + `${c.from}–${c.to}` };
    }
    case "screens": return { text: t(c.value === "one" ? "只有一個螢幕" : "兩個以上的螢幕") };
    case "power": return { text: t(c.value === "plugged" ? "插著電" : "用電池") };
    case "media": return { text: t(c.not ? "沒有東西在播放" : "有東西在播放") };
    case "fullscreen": return { text: t(c.not ? "沒有程式全螢幕" : "有程式全螢幕") };
    case "network":
      if (!c.networks?.length) return { text: t("選網路…"), warn: true };
      return { text: t(c.not ? "沒連著 {list}" : "連著 {list}", { list: auList(c.networks) }) };
  }
  return { text: c.kind };
}

function actText(kind, then) {
  switch (kind) {
    case "layout": {
      const l = (S.layouts || []).find((x) => x.id === then.layout);
      return l ? { text: t("切到「{name}」", { name: l.name }) } : { text: t("選佈局方案…"), warn: true };
    }
    case "theme": {
      const th = S.themes.find((x) => x.id === then.theme);
      return th ? { text: t("換成主題「{name}」", { name: th.name }) } : { text: t("選主題…"), warn: true };
    }
    case "show":
    case "hide": {
      const ids = then[kind] || [];
      if (!ids.length) return { text: t("選組件…"), warn: true };
      const what = ids.length === 1 ? t("「{name}」", { name: instName(ids[0]) }) : t("{n} 個組件", { n: ids.length });
      return { text: t(kind === "show" ? "這時才顯示{what}" : "這時隱藏{what}", { what }) };
    }
  }
  return { text: kind };
}

/** The kinds of action a rule has, filled in or still to be. */
function actKinds(r) {
  const th = r.then || {}, pending = auPending.get(r.id);
  return AU_ACTS.map(([k]) => k).filter((k) => (k === "layout" || k === "theme" ? !!th[k] : th[k]?.length > 0) || pending?.has(k));
}
function pend(id, kind, on) {
  const set = auPending.get(id) || new Set();
  if (on) set.add(kind); else set.delete(kind);
  auPending.set(id, set);
}

function chip(key, icon, { text, warn }, action, data, extra = "") {
  return `<button class="cchip${warn ? " warn" : ""}${extra}" data-key="${key}" data-action="${action}" ${data}>${auIcon(icon)}<span>${esc(text)}</span></button>`;
}

function ruleCard(r, i, n) {
  const on = S.automation.on && r.on;
  const holding = on && (S.automation.matching || []).includes(r.id);
  const conds = (r.when || []).map((c, ci) => {
    const join = ci > 0 ? `<button class="join" data-action="au:join" data-rule="${r.id}" title="${esc(t("點一下換成{other}", { other: t(r.match === "any" ? "且" : "或") }))}">${t(r.match === "any" ? "或" : "且")}</button>` : "";
    return join + chip(`c-${r.id}-${ci}`, c.kind, condText(c), "au:cond", `data-rule="${r.id}" data-i="${ci}"`);
  }).join("");
  const acts = actKinds(r).map((k) => chip(`a-${r.id}-${k}`, k, actText(k, r.then), "au:act", `data-rule="${r.id}" data-kind="${k}"`, " act")).join("");
  const del = `<button class="btn small quiet danger au-del" data-action="au:del" data-rule="${r.id}">${t("刪除")}</button>`;
  return `<section class="rule${on ? "" : " off"}${holding ? " holding" : ""}" data-key="rule-${r.id}" style="--i:${i}">
      <div class="rule-head">
        <input class="rule-name" data-rule="${r.id}" value="${esc(r.name || "")}" placeholder="${esc(t("規則名稱"))}" maxlength="40" spellcheck="false" aria-label="${esc(t("規則名稱"))}">
        ${holding ? `<span class="rule-state">${t("符合中")}</span>` : ""}
        <div class="rule-tools">
          <button class="btn quiet icon" data-action="au:move" data-rule="${r.id}" data-by="-1" ${i === 0 ? "disabled" : ""} title="${esc(t("上移：比下面的優先"))}" aria-label="${esc(t("上移"))}">${auIcon("up")}</button>
          <button class="btn quiet icon" data-action="au:move" data-rule="${r.id}" data-by="1" ${i === n - 1 ? "disabled" : ""} title="${esc(t("下移"))}" aria-label="${esc(t("下移"))}">${auIcon("down")}</button>
          ${del}
          <button class="switch" role="switch" aria-checked="${!!r.on}" aria-label="${esc(t("啟用這條規則"))}" data-action="au:on" data-rule="${r.id}"></button>
        </div>
      </div>
      <div class="rule-body">
        <span class="kw">${t("當")}</span>
        <div class="rule-line">${conds}<button class="cchip add" data-key="ca-${r.id}" data-action="au:condAdd" data-rule="${r.id}">${auIcon("plus")}<span>${t("條件")}</span></button></div>
        <span class="kw">${t("就")}</span>
        <div class="rule-line">${acts}<button class="cchip add" data-key="aa-${r.id}" data-action="au:actAdd" data-rule="${r.id}"${actKinds(r).length === AU_ACTS.length ? " hidden" : ""}>${auIcon("plus")}<span>${t("動作")}</span></button></div>
      </div>
    </section>`;
}

function auNow() {
  const f = S.automation.facts || {};
  const day = f.day ? t(AU_DAYS[f.day - 1]) + " " : "";
  const rows = [
    ["前景程式", f.app ? auProgramName(f.app) : "—"],
    ["時間", f.time ? day + f.time : "—"],
    ["螢幕", f.screens ? t("{n} 個", { n: f.screens }) : "—"],
    ["電源", t(f.battery ? "用電池" : "插著電")],
    ["媒體", t(f.playing ? "在播放" : "沒有")],
    ["全螢幕", t(f.fullscreen ? "有程式全螢幕" : "沒有")],
    ["網路", f.networks?.length ? f.networks.join(t("、")) : "—"],
  ];
  return `<aside class="panel au-now" data-key="au-now">
      <h2>${t("現在")}</h2>
      <dl>${rows.map(([k, v]) => `<dt>${t(k)}</dt><dd title="${esc(v)}">${esc(v)}</dd>`).join("")}</dl>
      <p class="fine">${t("條件變了，同樣的結果維持 3 秒才切換。規則不再符合時，切回原來的方案和主題；你自己換過的就不動。")}</p>
    </aside>`;
}

function auTemplates() {
  const of = (...ws) => S.instances.filter((i) => ws.includes(i.widget)).map((i) => i.id);
  // the dark built-in one, unless it's the one in use already: then the user picks
  const dark = S.themeId !== "instrument" && S.themes.find((x) => x.id === "instrument") ? "instrument" : null;
  return [
    { key: "game", icon: "app", title: "玩遊戲時換方案", desc: "前景是遊戲時切到遊戲用的佈局方案，關掉遊戲就切回來。",
      rule: { name: t("玩遊戲"), when: [{ kind: "app", apps: [] }], then: { layout: null } } },
    { key: "night", icon: "time", title: "晚上換成暗色主題", desc: "每天 22:00 到早上 7:00。",
      rule: { name: t("晚上"), when: [{ kind: "time", from: "22:00", to: "07:00" }], then: { theme: dark } } },
    { key: "music", icon: "media", title: "播放音樂時才顯示媒體組件", desc: "沒有在播放時收起來，桌面更安靜。",
      rule: { name: t("聽音樂"), when: [{ kind: "media" }], then: { show: of("fullwidget.media") } } },
    { key: "screens", icon: "screens", title: "接上外接螢幕時換方案", desc: "筆電單螢幕和接上螢幕各用一套。",
      rule: { name: t("外接螢幕"), when: [{ kind: "screens", value: "more" }], then: { layout: null } } },
    { key: "battery", icon: "power", title: "用電池時隱藏效能監控", desc: "拔掉電源時少一點東西在跑。",
      rule: { name: t("用電池"), when: [{ kind: "power", value: "battery" }], then: { hide: of("fullwidget.sysinfo", "fullwidget.usage") } } },
  ];
}

function pageAuto() {
  const A = S.automation || { on: true, rules: [] };
  const rules = A.rules || [];
  // the programs' own names, for the chips
  if (auPrograms == null && rules.some((r) => r.when?.some((c) => c.kind === "app"))) needPrograms();
  const live = A.on && rules.some((r) => r.on && r.when?.length);
  const head = `<div class="page-head" data-key="h-auto"><h1>${t("自動切換")}<span class="sub">${t("按情境換方案、主題，顯示或隱藏組件")}</span></h1>
      <div class="head-tools">
        <label class="au-master">${control({ key: "on", type: "toggle", label: "自動切換" }, A.on, "auto")}<span>${t(A.on ? "開著" : "關著")}</span></label>
        ${rules.length ? `<button class="btn tool" data-key="au-new" data-action="au:new">${auIcon("plus")}<span>${t("新增規則")}</span></button>` : ""}
      </div></div>`;
  if (!rules.length) {
    return head + `<div class="scroll au-body" data-key="au-body">
        <div class="au-empty stagger">
          <h2 style="--i:0">${t("讓桌面按情境自己變")}</h2>
          <p style="--i:1">${t("打開遊戲就換成遊戲的方案，晚上換暗色主題，播放音樂時才出現媒體組件。規則由你定，都在這台電腦上。從一個例子開始：")}</p>
          <div class="au-tpls" style="--i:2">${auTemplates().map((x) => `<button class="au-tpl" data-action="au:tpl" data-tpl="${x.key}">
              ${auIcon(x.icon)}<b>${t(x.title)}</b><small>${t(x.desc)}</small></button>`).join("")}
            <button class="au-tpl blank" data-action="au:blank">${auIcon("plus")}<b>${t("空白規則")}</b><small>${t("自己選條件和動作。")}</small></button>
          </div>
        </div></div>`;
  }
  return head + `<div class="scroll au-body" data-key="au-body">
      ${A.on ? "" : `<div class="notice au-offnote">${t("自動切換關著：規則都不會套用。")}</div>`}
      <div class="au-grid">
        <div class="au-rules stagger">${rules.map((r, i) => ruleCard(r, i, rules.length)).join("")}</div>
        ${live ? auNow() : ""}
      </div>
    </div>`;
}

// ───────────────────────── the editor beside a chip ─────────────────────────

function auPopHtml() {
  const p = aupop;
  const r = p.rule ? auRule(p.rule) : null;
  const opt = (action, on, body, data = "", dis = false) =>
    `<button class="opt${on ? " on" : ""}" data-action="${action}" ${data}${dis ? " disabled" : ""}>${body}</button>`;
  const segOf = (field, options, value) => `<div class="seg au-seg"><span class="seg-mark"></span>${options.map(([v, l]) =>
    `<button data-action="au:set" data-field="${field}" data-v="${esc(JSON.stringify(v))}" class="${v === value ? "on" : ""}">${esc(t(l))}</button>`).join("")}</div>`;
  switch (p.what) {
    case "new":
      return `<h3>${t("新增規則")}</h3>${auTemplates().map((x) => opt("au:tpl", false, `${auIcon(x.icon)}<span><b>${t(x.title)}</b><small>${t(x.desc)}</small></span>`, `data-tpl="${x.key}"`)).join("")}
        ${opt("au:blank", false, `${auIcon("plus")}<span><b>${t("空白規則")}</b><small>${t("自己選條件和動作。")}</small></span>`)}`;
    case "addCond":
      return `<h3>${t("加一個條件")}</h3>${AU_KINDS.map(([k, l, d]) => opt("au:condKind", false, `${auIcon(k)}<span><b>${t(l)}</b><small>${t(d)}</small></span>`, `data-kind="${k}"`)).join("")}`;
    case "addAct": {
      const have = actKinds(r);
      return `<h3>${t("加一個動作")}</h3>${AU_ACTS.map(([k, l, d]) => opt("au:actKind", false, `${auIcon(k)}<span><b>${t(l)}</b><small>${t(d)}</small></span>`, `data-kind="${k}"`, have.includes(k))).join("")}`;
    }
    case "cond": {
      const c = r.when[p.i];
      if (!c) return "";
      const foot = `<div class="au-pop-foot"><button class="link danger" data-action="au:condDel">${t("刪除這個條件")}</button></div>`;
      const head = `<h3>${auIcon(c.kind)}${t((AU_KINDS.find((k) => k[0] === c.kind) || [])[1] || c.kind)}</h3>`;
      switch (c.kind) {
        case "app": {
          const chosen = c.apps || [];
          const list = auPrograms == null ? `<div class="au-wait">${t("讀取開著的程式…")}</div>`
            : auPrograms.length ? auPrograms.map((x) => opt("au:appToggle", chosen.includes(x.program),
                `<span class="au-check"></span><span><b>${esc(x.name)}</b><small class="num">${esc(x.program)}</small></span>`, `data-v="${esc(x.program)}"`)).join("")
            : `<div class="au-wait">${t("沒有開著的程式")}</div>`;
          return head + `
            <div class="au-field">${segOf("running", [[false, "在前面"], [true, "開著就算"]], !!c.running)}${segOf("not", [[false, "是"], [true, "不是"]], !!c.not)}</div>
            ${chosen.length ? `<div class="au-tags">${chosen.map((x) => `<span class="au-tag">${esc(auProgramName(x))}<button data-action="au:appToggle" data-v="${esc(x)}" aria-label="${esc(t("移除"))}">×</button></span>`).join("")}</div>` : ""}
            <div class="au-add"><input class="field" id="au-app" placeholder="${esc(t("程式的檔名，例如 steam.exe"))}" spellcheck="false" autocomplete="off"><button class="btn small" data-action="au:appAdd">${t("加入")}</button></div>
            <div class="au-sub">${t("開著的程式")}</div><div class="au-list">${list}</div>${foot}`;
        }
        case "time": {
          const days = c.days || [];
          return head + `
            <div class="au-time"><input class="field num" id="au-from" value="${esc(c.from || "")}" maxlength="5" spellcheck="false" aria-label="${esc(t("從"))}">
              <span>–</span><input class="field num" id="au-to" value="${esc(c.to || "")}" maxlength="5" spellcheck="false" aria-label="${esc(t("到"))}">
              <span class="au-hint">${t("可以跨過半夜")}</span></div>
            <div class="au-days">${AU_DAYS.map((d, i) => `<button class="au-day${days.includes(i + 1) ? " on" : ""}" data-action="au:day" data-v="${i + 1}" aria-pressed="${days.includes(i + 1)}">${esc(t(d).replace(/^(週|周)/, ""))}</button>`).join("")}</div>
            <div class="au-presets"><button class="link" data-action="au:days" data-v="">${t("每天")}</button><button class="link" data-action="au:days" data-v="12345">${t("平日")}</button><button class="link" data-action="au:days" data-v="67">${t("週末")}</button></div>${foot}`;
        }
        case "screens": return head + `<div class="au-field">${segOf("value", [["one", "只有一個螢幕"], ["more", "兩個以上的螢幕"]], c.value || "more")}</div>${foot}`;
        case "power": return head + `<div class="au-field">${segOf("value", [["battery", "用電池"], ["plugged", "插著電"]], c.value || "battery")}</div>${foot}`;
        case "media": return head + `<div class="au-field">${segOf("not", [[false, "有東西在播放"], [true, "沒有東西在播放"]], !!c.not)}</div>
            <p class="au-hint">${t("和「正在播放」組件同一個來源：音樂、影片、瀏覽器裏播放的都算。")}</p>${foot}`;
        case "fullscreen": return head + `<div class="au-field">${segOf("not", [[false, "有程式全螢幕"], [true, "沒有"]], !!c.not)}</div>
            <p class="au-hint">${t("例如遊戲、全螢幕的影片和簡報。")}</p>${foot}`;
        case "network": {
          const chosen = c.networks || [];
          const list = auNetworks == null ? `<div class="au-wait">${t("讀取連著的網路…")}</div>`
            : auNetworks.length ? auNetworks.map((x) => opt("au:netToggle", chosen.includes(x), `<span class="au-check"></span><span><b>${esc(x)}</b></span>`, `data-v="${esc(x)}"`)).join("")
            : `<div class="au-wait">${t("現在沒有連著網路")}</div>`;
          return head + `
            <div class="au-field">${segOf("not", [[false, "連著"], [true, "沒連著"]], !!c.not)}</div>
            ${chosen.length ? `<div class="au-tags">${chosen.map((x) => `<span class="au-tag">${esc(x)}<button data-action="au:netToggle" data-v="${esc(x)}" aria-label="${esc(t("移除"))}">×</button></span>`).join("")}</div>` : ""}
            <div class="au-add"><input class="field" id="au-net" placeholder="${esc(t("網路名稱"))}" spellcheck="false" autocomplete="off"><button class="btn small" data-action="au:netAdd">${t("加入")}</button></div>
            <div class="au-sub">${t("現在連著的")}</div><div class="au-list">${list}</div>
            <p class="au-hint">${t("用 Windows 裏的網路名稱，Wi-Fi 一般就是它的名字。")}</p>${foot}`;
        }
      }
      return head + foot;
    }
    case "act": {
      const th = r.then || {};
      const foot = `<div class="au-pop-foot"><button class="link danger" data-action="au:actDel">${t("刪除這個動作")}</button></div>`;
      const head = `<h3>${auIcon(p.kind)}${t((AU_ACTS.find((k) => k[0] === p.kind) || [])[1])}</h3>`;
      if (p.kind === "layout") {
        const ls = S.layouts || [];
        if (!ls.length) return head + `<p class="au-hint">${t("還沒有佈局方案。先在「我的組件」上方把桌面存成一個方案。")}</p>
          <button class="btn small" data-action="au:goMine">${t("到我的組件")}</button>${foot}`;
        return head + ls.map((l) => opt("au:pick", th.layout === l.id, `<span class="au-radio"></span><span><b>${esc(l.name)}</b><small>${t("{n} 個組件", { n: l.on })}</small></span>`, `data-v="${esc(l.id)}"`)).join("") +
          `<p class="au-hint">${t("規則結束時切回原來的方案。")}</p>${foot}`;
      }
      if (p.kind === "theme") {
        return head + S.themes.map((x) => opt("au:pick", th.theme === x.id, `<span class="au-radio"></span><span><b>${esc(x.name)}</b></span>`, `data-v="${esc(x.id)}"`)).join("") +
          `<p class="au-hint">${t("規則結束時換回原來的主題，全局微調也回來。")}</p>${foot}`;
      }
      const chosen = th[p.kind] || [], nm = names();
      const list = [...S.instances].sort((a, b) => nm[a.id].localeCompare(nm[b.id])).map((i) => opt("au:widget", chosen.includes(i.id),
        `<span class="au-check"></span><span><b>${esc(nm[i.id])}</b>${i.off ? `<small>${t("已關閉")}</small>` : ""}</span>`, `data-v="${esc(i.id)}"`)).join("");
      return head + (S.instances.length ? `<div class="au-list tall">${list}</div>` : `<p class="au-hint">${t("桌面上還沒有組件。")}</p>`) +
        `<p class="au-hint">${t(p.kind === "show" ? "選的組件平常收起來，規則符合時才出現。" : "規則符合時收起來，結束後回來。")}</p>${foot}`;
    }
  }
  return "";
}

function openPop(spec) {
  closePop(true);
  const el = document.createElement("div");
  el.className = "au-pop";
  el.setAttribute("role", "dialog");
  document.body.append(el);
  aupop = { ...spec, el };
  // the programs and networks as they are now
  const c = spec.what === "cond" ? auRule(spec.rule)?.when[spec.i] : null;
  if (c?.kind === "app") needPrograms(true);
  if (c?.kind === "network") needNetworks(true);
  drawPop(true);
  requestAnimationFrame(() => el.classList.add("on"));
}

function closePop(now) {
  if (!aupop) return;
  const { el } = aupop;
  aupop = null;
  document.querySelectorAll(".cchip.open").forEach((c) => c.classList.remove("open"));
  if (now) el.remove();
  else { el.classList.remove("on"); setTimeout(() => el.remove(), 150); }
}

/** Draws the open editor again (after a change, or new state) and keeps it by its chip. */
function drawPop(first) {
  if (!aupop) return;
  const anchor = document.querySelector(`[data-key="${CSS.escape(aupop.key)}"]`);
  const html = auPopHtml();
  if (!anchor || !html) return closePop(true);
  document.querySelectorAll(".cchip.open").forEach((c) => c !== anchor && c.classList.remove("open"));
  if (anchor.classList.contains("cchip")) anchor.classList.add("open");
  morph(aupop.el, html);
  placeMarks();
  const r = anchor.getBoundingClientRect(), el = aupop.el;
  const w = Math.min(340, innerWidth - 16);
  el.style.width = `${w}px`;
  el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
  const below = innerHeight - r.bottom - 12, above = r.top - 12;
  const up = below < 280 && above > below;
  el.style.maxHeight = `${Math.max(160, Math.min(520, up ? above : below))}px`;
  el.style.top = up ? "" : `${r.bottom + 6}px`;
  el.style.bottom = up ? `${innerHeight - r.top + 6}px` : "";
  if (first) el.querySelector("input:not([type=hidden])")?.focus();
}

function needPrograms(fresh) {
  if (auPrograms != null && !fresh) return;
  if (fresh && auPrograms == null) auPrograms = undefined; // asking already
  api("automation.programs").then((list) => { auPrograms = list || []; render(); }).catch(() => { auPrograms = []; });
}
function needNetworks(fresh) {
  if (auNetworks != null && !fresh) return;
  api("automation.networks").then((list) => { auNetworks = list || []; render(); }).catch(() => { auNetworks = []; });
}

// close on a press elsewhere, Esc, or when the page scrolls under it
document.addEventListener("pointerdown", (e) => {
  if (aupop && !aupop.el.contains(e.target) && !e.target.closest(`[data-key="${CSS.escape(aupop.key)}"]`)) closePop();
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && aupop) { e.preventDefault(); e.stopPropagation(); closePop(); }
  if (e.key === "Enter" && !e.isComposing) {
    if (e.target.id === "au-app") { e.preventDefault(); auAction("appAdd"); }
    if (e.target.id === "au-net") { e.preventDefault(); auAction("netAdd"); }
    if (e.target.id === "au-from" || e.target.id === "au-to") { e.preventDefault(); auTime(); }
    if (e.target.classList?.contains("rule-name")) { e.preventDefault(); e.target.blur(); }
  }
}, true);
document.addEventListener("scroll", (e) => { if (aupop && e.target.classList?.contains("au-body")) drawPop(); }, true);
window.addEventListener("resize", () => drawPop());

// the name: kept a moment after typing stops, and when leaving the box
document.addEventListener("input", (e) => {
  if (!e.target.classList?.contains("rule-name")) return;
  const id = e.target.dataset.rule, el = e.target;
  clearTimeout(auSaving.get(id));
  auSaving.set(id, setTimeout(() => auEdit(id, (r) => { r.name = el.value; }), 500));
});
document.addEventListener("change", (e) => {
  if (e.target.id === "au-from" || e.target.id === "au-to") auTime();
});

// ───────────────────────── changes ─────────────────────────

/** Changes a rule here at once, then keeps it (the host cleans it and sends the state back). */
function auEdit(id, change) {
  const r = auRule(id);
  if (!r) return;
  change(r);
  render();
  const u = auUnsaved.get(id) || { n: 0 };
  u.n++;
  u.rule = structuredClone(r);
  auUnsaved.set(id, u);
  return api("rule.save", { rule: r }).then((clean) => {
    if (--u.n) return clean;
    auUnsaved.delete(id);
    // the host's own copy of it (cleaned: a program's name in small letters, …)
    const rules = auRules(), at = rules.findIndex((x) => x.id === id);
    if (clean && at >= 0) { rules[at] = clean; render(); }
    return clean;
  }, (e) => { if (!--u.n) auUnsaved.delete(id); throw e; });
}

// Rules changed here whose save hasn't come back yet. The host sends the whole state after every
// change, so a state sent for an earlier save (the name, kept a moment after typing) can arrive
// after the next change here (the switch, pressed right then): it mustn't show the rule as it was
// for an instant. Each state from the host passes through here (app.js) before it's drawn.
const auUnsaved = new Map(); // rule id → { n: saves on the way, rule: as it is here }
function auKeepUnsaved(state) {
  const rules = state?.automation?.rules;
  if (!auUnsaved.size || !rules) return;
  for (let i = 0; i < rules.length; i++) {
    const u = auUnsaved.get(rules[i].id);
    if (u) rules[i] = structuredClone(u.rule);
  }
}

function auNewRule(rule) {
  const r = { id: Math.random().toString(16).slice(2, 12), name: "", on: true, match: "all", when: [], then: {}, ...rule };
  for (const k of Object.keys(r.then)) pend(r.id, k, true);
  S.automation.rules = [...auRules(), r];
  closePop(true);
  render();
  api("rule.save", { rule: r });
  // straight on to whatever is still to choose
  const ci = r.when.findIndex((c) => condText(c).warn);
  const ak = actKinds(r).find((k) => actText(k, r.then).warn);
  requestAnimationFrame(() => {
    document.querySelector(`[data-key="rule-${r.id}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    if (ci >= 0) openPop({ what: "cond", rule: r.id, i: ci, key: `c-${r.id}-${ci}` });
    else if (ak) openPop({ what: "act", rule: r.id, kind: ak, key: `a-${r.id}-${ak}` });
    else if (!r.when.length) openPop({ what: "addCond", rule: r.id, key: `ca-${r.id}` });
  });
}

function auTime() {
  if (!aupop || aupop.what !== "cond") return;
  const fix = (s) => {
    const m = String(s).trim().match(/^(\d{1,2})[:：]?(\d{2})$/);
    if (!m || +m[1] > 23 || +m[2] > 59) return null;
    return `${m[1].padStart(2, "0")}:${m[2]}`;
  };
  const from = fix(document.getElementById("au-from")?.value), to = fix(document.getElementById("au-to")?.value);
  const { rule, i } = aupop;
  if (!from || !to) return toast(t("時間寫成 22:00 這樣"));
  auEdit(rule, (r) => { r.when[i].from = from; r.when[i].to = to; });
}

function autoAction(a) {
  return auAction(a.dataset.action.slice(3), a);
}

function auAction(act, a = null) {
  const d = a ? a.dataset : {};
  const p = aupop;
  const cond = (r) => r.when[p.i];
  switch (act) {
    case "new": return aupop?.what === "new" ? closePop() : openPop({ what: "new", key: "au-new" });
    case "tpl": return auNewRule(structuredClone(auTemplates().find((x) => x.key === d.tpl).rule));
    case "blank": return auNewRule({ name: t("新規則") });
    case "cond": return aupop?.key === a.dataset.key ? closePop() : openPop({ what: "cond", rule: d.rule, i: +d.i, key: a.dataset.key });
    case "condAdd": return aupop?.key === a.dataset.key ? closePop() : openPop({ what: "addCond", rule: d.rule, key: a.dataset.key });
    case "act": return aupop?.key === a.dataset.key ? closePop() : openPop({ what: "act", rule: d.rule, kind: d.kind, key: a.dataset.key });
    case "actAdd": return aupop?.key === a.dataset.key ? closePop() : openPop({ what: "addAct", rule: d.rule, key: a.dataset.key });
    case "condKind": {
      const c = { kind: d.kind };
      if (d.kind === "time") Object.assign(c, { from: "22:00", to: "07:00" });
      if (d.kind === "screens") c.value = "more";
      if (d.kind === "power") c.value = "battery";
      if (d.kind === "app") c.apps = [];
      if (d.kind === "network") c.networks = [];
      const id = p.rule;
      let i = 0;
      auEdit(id, (r) => { r.when.push(c); i = r.when.length - 1; });
      // the ones with nothing to choose are done; the others open their editor
      if (["media", "fullscreen"].includes(d.kind)) return closePop();
      return openPop({ what: "cond", rule: id, i, key: `c-${id}-${i}` });
    }
    case "condDel": {
      const { rule, i } = p;
      closePop();
      return auEdit(rule, (r) => { r.when.splice(i, 1); });
    }
    case "actKind": {
      const id = p.rule, k = d.kind;
      pend(id, k, true);
      auEdit(id, (r) => { r.then = r.then || {}; if (k === "layout" || k === "theme") r.then[k] = null; else r.then[k] = []; });
      return openPop({ what: "act", rule: id, kind: k, key: `a-${id}-${k}` });
    }
    case "actDel": {
      const { rule, kind } = p;
      pend(rule, kind, false);
      closePop();
      return auEdit(rule, (r) => { delete r.then[kind]; });
    }
    case "set": {
      const v = JSON.parse(d.v);
      return auEdit(p.rule, (r) => { cond(r)[d.field] = v; });
    }
    case "appToggle": return auEdit(p.rule, (r) => {
      const c = cond(r), x = d.v;
      c.apps = (c.apps || []).includes(x) ? c.apps.filter((y) => y !== x) : [...(c.apps || []), x];
    });
    case "appAdd": {
      const box = document.getElementById("au-app");
      let x = (box?.value || "").trim().split(/[\\/]/).pop().toLowerCase();
      if (!x) return;
      if (!x.endsWith(".exe")) x += ".exe";
      box.value = "";
      return auEdit(p.rule, (r) => { const c = cond(r); if (!(c.apps || []).includes(x)) c.apps = [...(c.apps || []), x]; });
    }
    case "netToggle": return auEdit(p.rule, (r) => {
      const c = cond(r), x = d.v;
      c.networks = (c.networks || []).includes(x) ? c.networks.filter((y) => y !== x) : [...(c.networks || []), x];
    });
    case "netAdd": {
      const box = document.getElementById("au-net");
      const x = (box?.value || "").trim();
      if (!x) return;
      box.value = "";
      return auEdit(p.rule, (r) => { const c = cond(r); if (!(c.networks || []).includes(x)) c.networks = [...(c.networks || []), x]; });
    }
    case "day": return auEdit(p.rule, (r) => {
      const c = cond(r), n = +d.v, days = c.days || [];
      c.days = days.includes(n) ? days.filter((x) => x !== n) : [...days, n].sort();
    });
    case "days": return auEdit(p.rule, (r) => { cond(r).days = d.v ? [...d.v].map(Number) : null; });
    case "pick": {
      const { rule, kind } = p;
      closePop();
      return auEdit(rule, (r) => { r.then[kind] = d.v; });
    }
    case "widget": return auEdit(p.rule, (r) => {
      const list = r.then[p.kind] || [];
      r.then[p.kind] = list.includes(d.v) ? list.filter((x) => x !== d.v) : [...list, d.v];
    });
    case "join": return auEdit(d.rule, (r) => { r.match = r.match === "any" ? "all" : "any"; });
    case "on": {
      a.setAttribute("aria-checked", String(a.getAttribute("aria-checked") !== "true"));
      return auEdit(d.rule, (r) => { r.on = !r.on; });
    }
    case "move": return api("rule.move", { id: d.rule, by: +d.by });
    case "del": {
      const r = auRule(d.rule);
      if (!armed(a, t("再按一次刪除"), "rule:" + d.rule)) return;
      closePop(true);
      S.automation.rules = auRules().filter((x) => x.id !== d.rule);
      render();
      return api("rule.delete", { id: d.rule }).then(() => toast(t("已刪除規則「{name}」", { name: r?.name || t("新規則") })));
    }
    case "goMine": closePop(true); return go("mine");
  }
}
