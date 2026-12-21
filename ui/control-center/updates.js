"use strict";

// ───────────────────────── updates ─────────────────────────

const UPDATE_ERRORS = {
  offline: "連不上 GitHub，稍後再試。",
  download: "下載中斷了，再試一次吧。",
  verify: "下載的檔案和發佈的不一致，沒有安裝。再試一次吧。",
  signature: "新版本的簽章不對，沒有安裝。",
  noAsset: "這個版本沒有適合這份 FullWidget 的檔案。",
  readonly: "FullWidget 所在的資料夾不能寫入，請到網站下載新版本。",
  dev: "開發用的副本不會自己更新。",
  failed: "沒有安裝成功，請到網站下載新版本。",
};

/** The line under "版本": where the update stands. */
function updateNote() {
  const u = S.update;
  if (S.store) return t("由 Microsoft Store 更新。");
  if (!u) return "";
  switch (u.status) {
    case "checking": return "正在檢查更新…";
    case "latest": return t("已是最新版本") + (u.checkedAt ? t("（{time}檢查）", { time: ago(u.checkedAt) }) : "");
    case "available":
      // a preview goes next to this copy; a stable version found by a preview is installed on its own
      if (u.cross === "preview") return t("預覽版 v{v} 可以安裝了，下載約 {size}。它裝在另一個資料夾、用另一份設定；裝好後打開預覽版，這份先關掉。", { v: u.latest, size: kb(u.size) });
      if (u.cross === "stable") return t("正式版 v{v} 發佈了。正式版要另外安裝，預覽版的設定留在這裏。", { v: u.latest });
      return t("v{v} 可以更新了。下載約 {size}，裝好後自動重新打開。", { v: u.latest, size: kb(u.size) });
    case "downloading": return t("正在下載 v{v}…", { v: u.latest });
    case "applying": return "正在安裝，FullWidget 會自動關閉再重新打開…";
    case "error": return UPDATE_ERRORS[u.error] || UPDATE_ERRORS.failed;
    default: return "";
  }
}

function updateCtl() {
  const u = S.update || { status: "idle", current: S.version };
  const ver = `<span class="num upd-ver">FullWidget ${esc(S.version)}</span>`;
  if (S.store) return ver;
  // a preview beside this copy needs the folder beside it, not this one: only a source build stops it
  const blocked = u.blocked && (u.status === "available" || u.blocked !== "dev") && (u.cross !== "preview" || u.blocked === "dev");
  switch (u.status) {
    case "checking":
      return `${ver}<button class="btn small" disabled>${t("檢查中…")}</button>`;
    case "available":
      if (u.cross === "stable") return `${ver}<button class="btn small primary" data-action="updatePage">${t("到網站下載")}</button>`;
      if (u.cross === "preview" && !blocked)
        return `${ver}<button class="link" data-action="updatePage">${t("預覽版說明")}</button><button class="btn small primary" data-action="updateInstall">${t("安裝預覽版 v{v}", { v: esc(u.latest) })}</button>`;
      return blocked
        ? `${ver}<button class="btn small primary" data-action="updatePage">${t("到網站下載")}</button>`
        : `${ver}<button class="link" data-action="updatePage">${t("新版本說明")}</button><button class="btn small primary" data-action="updateInstall">${t("更新到 v{v}", { v: esc(u.latest) })}</button>`;
    case "downloading": {
      const pct = Math.round((u.progress || 0) * 100);
      return `<div class="upd-bar" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
        <span class="num upd-pct">${pct}%</span><button class="btn small quiet" data-action="updateCancel">${t("取消")}</button>`;
    }
    case "applying":
      return `${ver}<button class="btn small" disabled>${t("安裝中…")}</button>`;
    case "error":
      return u.error === "readonly" || u.error === "failed" || u.error === "noAsset" || u.error === "signature"
        ? `${ver}<button class="btn small" data-action="updatePage">${t("到網站下載")}</button>`
        : u.error === "dev" ? ver
        : `${ver}<button class="btn small" data-action="${u.latest && u.latest !== S.version && u.error !== "offline" ? "updateInstall" : "updateCheck"}">${t("再試一次")}</button>`;
    default:
      return `${ver}<button class="btn small" data-action="updateCheck">${t("檢查更新")}</button>`;
  }
}

/** "剛剛", "5 分鐘前", "3 小時前", or the date. */
function ago(ms) {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return t("剛剛");
  if (m < 60) return t("{n} 分鐘前", { n: m });
  if (m < 1440) return t("{n} 小時前", { n: Math.round(m / 60) });
  return new Date(ms).toLocaleDateString(LANG === "en" ? "en" : LANG === "zh-CN" ? "zh-CN" : "zh-TW");
}
