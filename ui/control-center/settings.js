"use strict";
/* The 設定 page: its parts and the index beside them, the AI model list, the accent colour. */

function aiRows() {
  const a = S.ai || { providers: [] };
  const p = a.providers.find((x) => x.id === a.provider);
  const name = (x) => x.id === "custom" ? t("其他（自己填地址）") : t(x.name); // the built-in names are written in Traditional Chinese
  let html = row("AI 服務", "API 模式用它：FullWidget 直接把你的需求和組件的檔案送過去，拿回改好的組件。用你自己的帳號和 key；不想填 key，工坊裏用免費模式就好。",
    `<select class="select wide" data-scope="ai" data-k="provider">${p ? "" : `<option value="null" selected>${esc(t("還沒選"))}</option>`}${a.providers.map((x) =>
      `<option value="${esc(JSON.stringify(x.id))}"${x.id === a.provider ? " selected" : ""}>${esc(name(x))}</option>`).join("")}</select>`, { key: "ai-provider" });
  if (!p) return html;
  if (p.id === "custom" || a.baseUrl)
    html += row("地址", "OpenAI 相容的接口地址，例如 https://api.example.com/v1。", `<input class="field wide" data-scope="ai" data-k="baseUrl" value="${esc(a.baseUrl || p.baseUrl || "")}" placeholder="https://…/v1" spellcheck="false">`, { key: "ai-url" });
  // the service's own list of its models (read with the key; OpenRouter's without): all of them to pick from
  const service = p.id === "custom" ? t("這個服務") : t(p.name);
  const hint = a.modelFound === false ? t("{service} 上沒有這個模型，點「選擇」從它的模型裏挑一個。", { service })
    : a.models?.length ? t("{service} 有 {n} 個模型，點「選擇」挑一個，也可以直接填名稱。", { service, n: a.models.length })
    : !a.hasKey && p.id !== "openrouter" ? t("存好 key 之後，這裏會列出 {service} 所有的模型。", { service }) + (p.models.length ? t("建議：{list}。", { list: p.models.join(t("、")) }) : "")
    : p.models.length ? t("建議：{list}。也可以填別的模型名稱。", { list: p.models.join(t("、")) }) : "";
  html += row("模型", hint, `<div class="model-field"><input class="field wide" data-scope="ai" data-k="model" value="${esc(a.model || p.model || "")}" spellcheck="false" autocomplete="off">${a.models?.length
      ? `<button class="btn small" data-action="aiModelPick" aria-haspopup="listbox">${t("選擇")}</button>` : ""}</div>`, { key: "ai-model", warn: a.modelFound === false });
  html += row("Key", a.hasKey ? "已經加密存在這台電腦上，只有 FullWidget 用它向這個服務發請求。不會出現在設定檔、備份和記錄裏。"
    : a.keyElsewhere ? t("地址換了：之前的 key 是給 {host} 填的，不會送到新的地址。要用的話在這裏重新填一次。", { host: a.keyElsewhere })
    : "key 會用 Windows 的加密存在這台電腦上，只有這個 Windows 帳號解得開。",
    a.hasKey ? `<span class="have-key">${t("已保存")} ••••••••</span><button class="btn small" data-action="aiKeyNew">${t("換一個")}</button><button class="btn small quiet danger" data-action="aiKeyDelete">${t("刪除")}</button>`
      : `<input class="field" type="password" id="ai-key" placeholder="${esc(t("貼上 key"))}" autocomplete="off" spellcheck="false"><button class="btn small primary" data-action="aiKeySave">${t("保存")}</button>${p.keyPage ? `<button class="link" data-action="aiKeyPage">${t("去哪裏拿？")}</button>` : ""}`, { key: "ai-key" });
  html += row("回報不當內容", "AI 做出的東西冒犯人、違法或有害，請告訴我們：會在瀏覽器裏打開 GitHub 的回報頁，由你自己填寫。", `<button class="btn small" data-action="aiReport">${t("回報…")}</button>`, { key: "ai-report" });
  html += row("測試連線", aiTest ? aiTest : "問它一句話，看看地址、key 和模型都對。", `<button class="btn small" data-action="aiTest"${a.hasKey ? "" : " disabled"}>${t("測試")}</button>`, { key: "ai-test" });
  const sees = a.canSee ?? p.vision;
  html += row("附上截圖", sees ? "在工坊裏選了組件的一部分再問 AI 時，附上那一塊的截圖；排整個桌面時，附上一張縮小的桌布，讓 AI 看著它決定每個組件放哪裏。"
    : a.models ? "這個模型看不了圖。要附截圖，換一個標著「看得了圖」的模型。" : "這個服務的模型看不了圖。",
    control({ key: "screenshots", type: "toggle", label: "附上截圖" }, a.screenshots && sees, "ai"), { key: "ai-shots", off: !sees });
  return html;
}
let aiTest = "";

/** The service's models to pick from: a drawn list under the model box, with a search line on top.
    It lives outside the page (morph leaves it alone) and follows the box when the page redraws. */
let modelPick = null; // { el, anchor, i } while open
const PICK_MAX = 200;

function openModelPick(btn) {
  closeModelPick();
  const el = document.createElement("div");
  el.className = "model-pick";
  el.innerHTML = `<input class="field" type="search" spellcheck="false" autocomplete="off" placeholder="${esc(t("搜尋模型"))}" aria-label="${esc(t("搜尋模型"))}">
    <div class="pick-list" role="listbox"></div><div class="pick-foot num"></div>`;
  document.body.append(el);
  modelPick = { el, anchor: btn.closest(".model-field"), i: -1 };
  const q = el.querySelector("input");
  q.addEventListener("input", () => { modelPick.i = -1; fillModelPick(); });
  q.addEventListener("keydown", pickKeys);
  // Esc from a row (reached with Tab, gone through with the arrows) closes it too
  el.addEventListener("keydown", (e) => { if (e.key === "Escape" && e.target !== q) pickKeys(e); });
  el.addEventListener("click", (e) => { const b = e.target.closest("[data-model]"); if (b) chooseModel(b.dataset.model); });
  // pressing a row keeps the typing in the search line (and the page doesn't redraw under the press)
  el.addEventListener("mousedown", (e) => { if (e.target.closest(".pick-row")) e.preventDefault(); });
  fillModelPick(true);
  placeModelPick();
  requestAnimationFrame(() => { el.classList.add("on"); q.focus(); });
}

function closeModelPick() {
  if (!modelPick) return;
  const { el } = modelPick;
  modelPick = null;
  el.classList.remove("on");
  setTimeout(() => el.remove(), 160);
}

function pickedNow() { const p = S.ai?.providers.find((x) => x.id === S.ai.provider); return S.ai?.model || p?.model || ""; }

function fillModelPick(first) {
  if (!modelPick) return;
  const { el } = modelPick;
  const words = el.querySelector("input").value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const cur = pickedNow();
  const hit = (S.ai?.models || []).filter((m) => words.every((w) => `${m.id} ${m.name || ""}`.toLowerCase().includes(w)));
  const shown = hit.slice(0, PICK_MAX);
  // drawn again only when something in it changed: a row replaced under a press loses the click
  const sig = JSON.stringify([shown, cur, modelPick.i, LANG]);
  if (sig === modelPick.sig) return;
  modelPick.sig = sig;
  modelPick.shown = shown.map((m) => m.id);
  el.querySelector(".pick-list").innerHTML = shown.length ? shown.map((m, i) => `<button class="pick-row${m.id === cur ? " cur" : ""}${i === modelPick.i ? " hi" : ""}" role="option" aria-selected="${m.id === cur}" data-model="${esc(m.id)}">
      <span class="pick-id">${esc(m.id)}</span>${m.name && m.name !== m.id ? `<span class="pick-name">${esc(m.name)}</span>` : ""}
      <span class="pick-tags">${m.vision ? `<span class="pick-tag">${t("看得了圖")}</span>` : ""}${m.free ? `<span class="pick-tag free">${t("免費")}</span>` : ""}</span></button>`).join("")
    : `<div class="pick-none">${t("沒有符合的模型")}</div>`;
  el.querySelector(".pick-foot").textContent = hit.length > PICK_MAX ? t("還有 {n} 個，多打幾個字", { n: hit.length - PICK_MAX }) : t("{n} 個模型", { n: hit.length });
  if (first) el.querySelector(".pick-row.cur")?.scrollIntoView({ block: "center" });
  else el.querySelector(".pick-row.hi")?.scrollIntoView({ block: "nearest" });
}

function placeModelPick() {
  if (!modelPick) return;
  const { el, anchor } = modelPick;
  const r = anchor.getBoundingClientRect();
  const below = innerHeight - r.bottom - 12, above = r.top - 12;
  const up = below < 260 && above > below;
  el.style.left = `${Math.max(8, r.left)}px`;
  el.style.width = `${Math.min(r.width, innerWidth - 16)}px`;
  el.style.maxHeight = `${Math.min(420, up ? above : below)}px`;
  el.style.top = up ? "" : `${r.bottom + 6}px`;
  el.style.bottom = up ? `${innerHeight - r.top + 6}px` : "";
  el.classList.toggle("up", up);
}

function pickKeys(e) {
  if (e.isComposing || !modelPick) return;
  const n = modelPick.shown?.length || 0;
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); const a = modelPick.anchor; closeModelPick(); a.querySelector("button")?.focus(); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    if (!n) return;
    modelPick.i = e.key === "ArrowDown" ? (modelPick.i + 1) % n : (modelPick.i <= 0 ? n - 1 : modelPick.i - 1);
    fillModelPick();
  } else if (e.key === "Enter") {
    e.preventDefault();
    const id = modelPick.shown?.[modelPick.i >= 0 ? modelPick.i : n === 1 ? 0 : -1];
    if (id) chooseModel(id);
  }
}

function chooseModel(id) {
  const a = modelPick?.anchor;
  closeModelPick();
  const box = a?.querySelector("input");
  if (box) box.value = id;
  aiTest = "";
  api("ai.set", { model: id }).then(() => toast(t("模型換成 {model}", { model: id })));
}

// the list closes on a press anywhere else, and follows the box when the page scrolls or the window resizes
document.addEventListener("pointerdown", (e) => {
  if (modelPick && !modelPick.el.contains(e.target) && !e.target.closest('[data-action="aiModelPick"]')) closeModelPick();
}, true);
document.addEventListener("scroll", () => placeModelPick(), true);
window.addEventListener("resize", () => placeModelPick());

/** Settings: a card for each part, and beside them an index of the parts that follows the scrolling. */
/** FullWidget's own colour (Windows/UiAccent.cs): some that go well with graphite, Windows' own, or any. */
const ACCENTS = [["#7de2c4", "薄荷"], ["#7cc7ff", "天藍"], ["#9db2ff", "靛藍"], ["#c3a8ff", "薰衣草"], ["#ff9fc6", "櫻粉"], ["#ffa07e", "珊瑚"], ["#ffd071", "琥珀"], ["#aedd7c", "青草"], ["#dfe4ea", "月白"]];
function accentCtl() {
  const now = S.uiAccent || ACCENTS[0][0], sys = now === "system";
  return `<div class="accents" role="radiogroup" aria-label="${esc(t("主題色"))}">${ACCENTS.map(([c, name]) =>
      `<button class="ac-dot${c === now ? " on" : ""}" role="radio" aria-checked="${c === now}" data-action="accent" data-v="${c}" style="--c:${c}" title="${esc(t(name))}" aria-label="${esc(t(name))}"></button>`).join("")}</div>
    <div class="ac-more"><button class="chip${sys ? " on" : ""}" aria-pressed="${sys}" data-action="accent" data-v="system"><i class="ac-sys" style="background:${esc(S.systemAccent)}"></i>${t("跟隨 Windows")}</button>
      ${control({ key: "uiAccent", type: "color" }, sys ? S.systemAccent : now, "app")}</div>`;
}

function pageSettings() {
  const langs = [["auto", "跟隨系統"], ["zh-TW", "繁體中文"], ["zh-CN", "简体中文"], ["en", "English"]];
  const restart = S.lowResource !== S.lowResourceActive
    ? `<div class="notice"><span>${t("重新啟動後生效")}</span><button class="btn small" data-action="restart">${t("立即重新啟動")}</button></div>` : "";
  const sections = [
    ["general", "一般", `
        ${row("語言", "介面、組件裏的文字和日期格式。", control({ key: "language", type: "select", options: langs }, S.language, "app"), { key: "lang" })}
        ${row("主題色", "控制中心、兩個工坊、開發文檔和選單的顏色，不影響桌面上的組件。太暗的顏色會自動調亮，保證看得清楚。", accentCtl(), { key: "accent", stack: true, mark: !!S.uiAccent })}
        ${S.autostartBlocked
          ? row("開機自動啟動", "已在 Windows 的「啟動」設定裏關掉，要到那裏打開。", `<button class="btn small" data-action="startupSettings">${t("打開設定")}</button>`, { key: "auto" })
          : row("開機自動啟動", "登入 Windows 後自動打開 FullWidget。", control({ key: "autostart", type: "toggle", label: "開機自動啟動" }, S.autostart, "app"), { key: "auto" })}
        ${S.store ? "" : row("雙擊 .fwz 安裝", S.preview && !S.fileAssociation ? "讓 Windows 用 FullWidget 打開下載的組件檔案。預覽版不會自己接手，正式版在用的話照舊由它打開；打開這個開關就改由預覽版打開。" : "讓 Windows 用 FullWidget 打開下載的組件檔案。", control({ key: "fileAssociation", type: "toggle", label: "雙擊 .fwz 安裝" }, S.fileAssociation, "app"), { key: "assoc" })}`],
    ["desktop", "桌面", `
        ${row("隱藏全部組件", "暫時收起所有組件；它們會停止更新，不佔用處理器。", control({ key: "hideAll", type: "toggle", label: "隱藏全部組件" }, S.hideAll, "app"), { key: "hide" })}
        ${row("鎖定位置", "一次鎖定或解鎖所有組件。", `<button class="btn small" data-action="lockAll" data-on="true">${t("全部鎖定")}</button><button class="btn small" data-action="lockAll" data-on="false">${t("全部解鎖")}</button>`, { key: "lock" })}
        ${row("組件間距", "拖動組件對齊時，組件之間和離螢幕邊緣留的距離。手搓工坊排桌面、換螢幕重排時也照這個。已經放好的組件不會移動。",
          control({ key: "snapGap", type: "range", min: 0, max: 40, step: 2, unit: "px" }, S.snapGap ?? 12, "app"),
          { key: "gap", mark: S.snapGap != null && S.snapGap !== 12, reset: S.snapGap != null && S.snapGap !== 12 ? at("app", "snapGap") : "" })}`],
    ["perf", "效能", `
        ${row("全螢幕時暫停", "玩遊戲、看全螢幕影片或簡報時，那個螢幕上的組件會隱藏並停止更新。", control({ key: "pauseFullscreen", type: "toggle", label: "全螢幕時暫停" }, S.pauseFullscreen, "app"), { key: "pausefs" })}
        ${row("被其他視窗蓋住時暫停", "組件被其他程式的視窗完全蓋住時停止繪製，省下電腦資源；計時、聲音和提醒照常，視窗一移開就馬上回來。", control({ key: "pauseCovered", type: "toggle", label: "被其他視窗蓋住時暫停" }, S.pauseCovered, "app"), { key: "pausecv" })}
        ${row("低資源模式", "關閉 GPU 加速並降低記憶體目標，約省 15 MB；複雜動畫會改由處理器繪製。", control({ key: "lowResource", type: "toggle", label: "低資源模式" }, S.lowResource, "app") , { key: "low" })}
        ${restart}`],
    ["keys", "快捷鍵", `
        ${row("顯示／隱藏全部組件", "在任何地方按下都能切換。", hotkeyCtl("toggleAll"), { key: "hk-all", stack: true })}
        ${row("一瞥", "所有組件浮到所有視窗上面看一眼，隱藏的也出來；再按一次、按 Esc 或點別處就回去。", hotkeyCtl("glance"), { key: "hk-glance", stack: true })}
        ${row("叫出便籤", "便籤會來到最前面，直接打字；再按一次或點別處就回去。桌面上沒有便籤時會新增一張。", hotkeyCtl("notes"), { key: "hk-notes", stack: true })}
        ${row("叫出待辦清單", "待辦清單會來到最前面，直接輸入新的一項；再按一次或點別處就回去。桌面上沒有待辦清單時會新增一個。", hotkeyCtl("todo"), { key: "hk-todo", stack: true })}
        ${(S.layouts || []).length ? row("切換到下一個佈局方案", "依次換到下一個方案。", hotkeyCtl("nextLayout"), { key: "hk-next", stack: true }) : ""}
        ${(S.layouts || []).map((l) => row(t("切換到「{name}」", { name: l.name }), "", hotkeyCtl("layout:" + l.id), { key: "hk-" + l.id, stack: true })).join("")}
        ${row("換主題", "每個主題的快捷鍵和「切換到下一個主題」在「主題」頁。", `<button class="btn small" data-action="themeKeys">${t("打開")}</button>`, { key: "hk-themes" })}`],
    ["backup", "備份與還原", `
        ${row("備份", S.store
          ? "把設定、桌面上的組件和它們保存的內容（便籤、待辦……），連同你裝的組件和插件，存成一個檔案。Microsoft Store 版解除安裝時資料會一起刪掉，換電腦或重裝前先備份。"
          : "把設定、桌面上的組件和它們保存的內容（便籤、待辦……），連同你裝的組件和插件，存成一個檔案。換電腦或重裝時用它還原。",
          `<button class="btn small" data-action="backupCreate">${t("備份到檔案…")}</button>`, { key: "backup" })}
        ${row("還原", "用備份檔案換掉現在的設定和組件，FullWidget 會重新啟動。換掉之前，現在的樣子會先自動備份一份。",
          `<button class="btn small quiet" data-action="backupFolder">${t("自動備份")}</button><button class="btn small" data-action="backupRestore">${t("從檔案還原…")}</button>`, { key: "restore" })}`],
    ["ai", "AI 工坊", aiRows()],
    ["dev", "開發者", `
        ${row("開發者模式", "存檔後組件自動重新載入；組件出錯時在卡片上顯示；按 F12 打開開發者工具。", control({ key: "developer", type: "toggle", label: "開發者模式" }, S.developer, "app"), { key: "dev" })}
        ${row("開發文檔", "怎樣寫組件，以及 widget.json 和 API 的完整說明。", `<button class="btn small" data-action="guide">${t("打開")}</button>`, { key: "guide" })}
        ${row("組件目錄", "放自己寫的或下載的組件。", `<span class="path" title="${esc(S.widgetsDir)}">${esc(S.widgetsDir)}</span><button class="btn small" data-action="openFolder" data-which="widgets">${t("打開")}</button>`, { key: "wdir" })}
        ${row("資料位置", S.portable ? "便攜模式：資料存在程式資料夾裏。" : "設定與組件保存的內容。", `<span class="path" title="${esc(S.dataDir)}">${esc(S.dataDir)}</span><button class="btn small" data-action="openFolder" data-which="data">${t("打開")}</button>`, { key: "ddir" })}`],
    ["plugins", "插件", pluginRows()],
    ["about", "關於", `
        ${row("版本", updateNote(), updateCtl(), { key: "ver" })}
        ${S.store ? "" : row("自動檢查更新", "每天看一兩次有沒有新版本，有的話在托盤提示。只連 GitHub，不會自己安裝。", control({ key: "updateAuto", type: "toggle", label: "自動檢查更新" }, S.update?.auto === true, "app"), { key: "upd-auto" })}
        ${S.store || S.preview ? "" : row("收到預覽版", "檢查更新時也看 GitHub 上的預覽版。預覽版裝在另一個資料夾，設定也是另一份，不影響這份 FullWidget。", control({ key: "updatePreviews", type: "toggle", label: "收到預覽版" }, S.update?.previews === true, "app"), { key: "upd-pre" })}
        ${S.preview ? row("預覽版", S.preview.stable ? "這是預覽版，設定和組件與正式版分開放，互不影響。想用正式版的，可以複製一份過來。" : "這是預覽版，設定和組件與正式版分開放，互不影響。",
          S.preview.stable ? `<button class="btn small" data-action="copyStable">${t("從正式版複製…")}</button>` : "", { key: "preview" }) : ""}
        ${row("組件更新提醒", "每天看一兩次你裝的組件在市場上有沒有新版本，有的話在托盤提示。只連 FullWidget 市場，不會自己更新。", control({ key: "widgetUpdateAuto", type: "toggle", label: "組件更新提醒" }, S.widgetUpdateAuto === true, "app"), { key: "wupd-auto" })}`],
  ];
  const cur = Math.max(0, sections.findIndex(([id]) => id === setSecId));
  return `<div class="page-head" data-key="h-settings"><h1>${t("設定")}</h1></div>
    <div class="settings scroll" data-key="settings-body">
      <div class="set-cards stagger">${sections.map(([id, title, body], i) => `
        <section class="panel set-sec" id="set-${id}" data-sec="${id}" data-key="sec-${id}" style="--i:${i}">
          <h2 class="set-title">${t(title)}</h2>
          <div class="form prefs">${body}</div>
        </section>`).join("")}
      </div>
      <nav class="set-toc" aria-label="${esc(t("設定"))}">
        <i class="toc-mark" style="transform: translateY(${cur * TOC_ROW}px)"></i>
        ${sections.map(([id, title], i) => `<button class="${i === cur ? "on" : ""}" data-action="setSec" data-sec="${id}"${i === cur ? ' aria-current="true"' : ""}>${t(title)}</button>`).join("")}
      </nav>
    </div>`;
}

/** The index beside the settings: which part is at the top, and going to one. */
const TOC_ROW = 32; // each entry's height (style.css, .set-toc button)
let setSecId = null; // the part marked in the index (not remembered: the page opens at the top)
let spyHold = 0;    // a click in the index scrolls smoothly: the index waits for it to arrive

function markSec(id) {
  if (setSecId === id) return;
  setSecId = id;
  const toc = document.querySelector(".set-toc");
  if (!toc) return;
  const btns = [...toc.querySelectorAll("button")];
  for (const b of btns) {
    b.classList.toggle("on", b.dataset.sec === id);
    if (b.dataset.sec === id) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
  }
  toc.querySelector(".toc-mark").style.transform = `translateY(${Math.max(0, btns.findIndex((b) => b.dataset.sec === id)) * TOC_ROW}px)`;
  keyNavRefresh();
}

function goSec(id) {
  markSec(id);
  const box = document.querySelector(".settings"), sec = document.getElementById("set-" + id);
  if (!box || !sec) return;
  spyHold = performance.now() + 900;
  const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
  box.scrollTo({ top: sec.offsetTop - box.firstElementChild.offsetTop, behavior: smooth ? "smooth" : "auto" });
}

/** The part whose card is at the top of the page; the last one once the page can't go further. */
function spySec(box) {
  if (performance.now() < spyHold) return;
  const secs = [...box.querySelectorAll(".set-sec")];
  if (!secs.length) return;
  let cur = secs[0];
  if (box.scrollTop + box.clientHeight >= box.scrollHeight - 2) cur = secs[secs.length - 1];
  else {
    const top = box.getBoundingClientRect().top + 48;
    for (const s of secs) if (s.getBoundingClientRect().top <= top) cur = s;
  }
  markSec(cur.dataset.sec);
}

document.addEventListener("scroll", (e) => { if (e.target.classList?.contains("settings")) spySec(e.target); }, true);
document.addEventListener("scrollend", (e) => { if (e.target.classList?.contains("settings")) spyHold = 0; }, true);
