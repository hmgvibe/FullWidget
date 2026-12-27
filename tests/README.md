# 測試

兩種：

- **`FullWidget.Tests/`**：測 FullWidget 自己的邏輯，不開視窗：設定格式升級和升級前的備份、版本號比較、更新器挑哪個版本、預覽版從正式版複製資料、主題、桌面方案的檔案和在各種螢幕上的排法、AI 工坊（讀回覆、寫 CSS、草稿的版本、key、和 AI 服務的往來、市場規則）。GitHub Actions 在每個 pull request 上跑（`.github/workflows/test.yml`），正式版和預覽版各跑一次。
- **`e2e/`**：在這台電腦上開真的 FullWidget，用 WebView2 的開發者協定（CDP）操作控制中心和組件頁。每次用一個測試設定檔（`--data-dir`，放在 `.tools/qa/e2e-*`，不進 git），不碰自己正在用的設定。要有桌面，所以不在 GitHub 上跑，改了相關的東西就手動跑一次。

## 跑法

```powershell
dotnet test tests/FullWidget.Tests
dotnet test tests/FullWidget.Tests -p:Version=2.0.0-preview.0   # 當成預覽版再跑一次
dotnet build src/FullWidget          # 再編回正式版：上一行把 e2e 用的 Debug 版也編成了預覽版
```

```powershell
dotnet build src/FullWidget          # e2e 用的是 Debug 版
node tests/e2e/upgrade-16.mjs        # 1.6 的設定和備份在這一版打開，和原來一樣，升級前自動備份
node tests/e2e/preview.mjs           # 預覽版和正式版並存：複製設定、同時運行、從正式版裝預覽版
node tests/e2e/themes.mjs            # 主題市場：安裝、套用、更新、備份、移除
node tests/e2e/theme-studio.mjs      # 自己的主題：另存、編輯器、手寫 theme.css、匯出匯入、佈局方案、快捷鍵
node tests/e2e/theme-widgets.mjs     # 市場上 7 個有主題專屬樣式的組件，在自訂主題下照樣套用
node tests/e2e/desks.mjs             # 桌面方案：一個設定檔匯出，另一個匯入、在螢幕上看、套用、切回原來的
node tests/e2e/desks-market.mjs      # 市場上的桌面方案：審核規則，從市場看看、裝缺的組件、套用
node tests/e2e/workshop.mjs          # AI 工坊：假的 AI 服務，自動修正、免費模式、屬性面板、版本、放上桌面、key 不留明文
node tests/e2e/workshop-edge.mjs     # AI 工坊出錯和被惡意利用時：惡意的回覆和組件、服務出錯、地址換了、用真的按鈕走一遍、英文
node tests/e2e/workshop-theme.mjs    # 設計主題：AI 工坊和手搓工坊從零做一套主題，檢查和自動修正、樣式頁、並排比較、換上和換回、英文
node tests/e2e/desk-ai.mjs           # 一句話排桌面：假的 AI 服務、帶人臉的替身桌布，在螢幕上看看再說一句、免費模式、缺的組件交給工坊、套用、出錯時
node tests/e2e/keyboard.mjs          # 控制中心用鍵盤：方向鍵在側欄、卡片、模型清單、對話框、分段按鈕裏移動焦點，輸入框的方向鍵不被搶走，三種語言
node tests/e2e/window-place.mjs      # 控制中心和手搓工坊記得自己的大小和位置：關掉再開、最大化、開着就結束程式
node tests/e2e/automation.mjs        # 自動切換：按情境切方案、換主題、顯示和隱藏組件，切回原來的；規則頁；一瞥
node tests/e2e/widget-place.mjs      # 組件被別的程式（或換螢幕時的 Windows）移走會自己回原位，鎖定的也是；自己拖的才算新位置；改大了超出螢幕會移回來，「定位」也會；新組件不放在控制中心底下
node tests/e2e/ui-accent.mjs         # 主題色：控制中心、兩個工坊、開發文檔和選單一起換，組件不變；太暗的調亮、跟隨 Windows、重開還在
node tests/e2e/startup.mjs           # 自動切換開著、讀真的網路照樣啟動；啟動失敗時按「確定」後程式真的結束
node tests/e2e/page-load.mjs         # 頁面第一次沒載入：加組件時換語言、重新載入撞在一起、導覽被中斷，組件和 FullWidget 自己的頁都會自己補上；組件去不了別的網址
node tests/e2e/lunar.mjs             # 農曆（sdk/lunar.js）：和香港天文台的日期比對、1901–2100 每一天；倒數日和月曆的 2027 春節；日期欄的年份
node tests/e2e/calculator.mjs        # 計算機：輸入法打的全形符號、不認得的字元、焦點不在輸入框時打字
node tests/e2e/recyclebin.mjs        # 回收站：只查本機固定磁碟、第一次讀取寫進記錄、同時查詢都有回應（issue #7）
```

- e2e 要 Node 22 以上。跑的時候組件會出現在桌面上，跑完自己關掉。
- `startup.mjs` 不用假的情境（`FULLWIDGET_TEST_FACTS`），讀這台電腦真的網路，只印網路的數量，不印名字。它還讓一個測試副本找不到 WebView2（`WEBVIEW2_BROWSER_EXECUTABLE_FOLDER` 指到不存在的資料夾），桌面上會跳出一個錯誤框，測試自己按「確定」。
- `upgrade-16.mjs` 要 1.6.0 的程式：在 `v1.6.0` 上跑 `build/publish.ps1` 會放到 `dist/FullWidget-1.6.0-win-x64`，或者用 `FW16` 指到它的 `FullWidget.exe`。
- `preview.mjs` 會把這份原始碼編成 `2.0.0-preview.0` 放在 `.tools/qa/e2e-build`，用本機的小伺服器假裝 GitHub 的版本清單。
- `themes.mjs` 要一份有 `themes/` 的FullWidget 市場：預設是 `market-test/`（私人的測試倉庫 hmgvibe/fullwidget-market-test），也可以把資料夾當參數傳進去。它會建置那份市場（用這份原始碼畫主題的預覽圖），在本機架起來給程式讀。移除主題的那一步會把主題資料夾丟進資源回收筒，和用戶按「移除」一樣。
- `theme-widgets.mjs` 也用 `market-test/`：從那裏把有主題專屬樣式的組件裝上（走安裝畫面）。`theme-studio.mjs` 會把一個 Windows 字體換個名字放進測試主題，只在測試設定檔裏用。
- `desks.mjs` 和 `desks-market.mjs` 不碰真的桌布：`FULLWIDGET_TEST_WALLPAPER` 指到測試設定檔裏的一個檔案，程式讀寫的「桌布」是它（`Shell/Wallpaper.cs`），圖片用 `build/preview-photos` 裏的。解壓和打包 .fwdesk 用 Windows 自帶的 `tar.exe`。`desks.mjs` 還把匯出的方案改成在 2560 × 1600（150%）上做的，再放到這台電腦的螢幕上；其他解析度在 `DeskLayoutTests` 裏測。`desks-market.mjs` 用 `market-test/` 裏的範例方案 `hmgvibe.sakura-study`。
- `workshop.mjs` 和 `workshop-edge.mjs` 在本機開一個假的 AI 服務（OpenAI 的 chat completions 格式，串流），key 是假的，不連任何真的服務。`workshop.mjs` 選 OpenRouter 的那段也不連 openrouter.ai：`FULLWIDGET_TEST_AI_MODELS` 指到測試設定檔裏的一份假模型清單。免費模式那一步會用到剪貼簿：測之前記下裏面的文字，測完放回去。`workshop-edge.mjs` 回答到一半時用 `WM_CLOSE` 關掉測試副本自己的工坊視窗（只找這個測試副本的程序）。`desk-ai.mjs` 也用假的 AI 服務和剪貼簿（一樣測完放回去）；替身桌布是 `build/preview-photos` 的風景加上 Windows 自帶的一張人像（設定裏帳戶頁用的那張，`C:\Windows\SystemApps\…\portrait-lighting.png`），用 PowerShell 合成在測試設定檔裏，不碰真的桌布。這台 Windows 沒有那張圖時，跳過人臉那幾項。單元測試 `DeskAiTests` 也用同一張圖測 Windows 的人臉偵測。
- `workshop-theme.mjs` 一樣用假的 AI 服務，桌布用 `FULLWIDGET_TEST_WALLPAPER` 指到測試設定檔裏的一張圖。不碰剪貼簿：「複製提示詞」會真的寫進剪貼簿，所以貼上回覆那一步直接呼叫 `ws.paste`。`--shots <資料夾>` 會把每一步的畫面存下來看。
- `window-place.mjs` 用 PowerShell 呼叫 Windows 的 API 移動、最大化和關掉視窗，只找這個測試副本的程序和標題，不碰別的視窗。
- `automation.mjs` 不讀真的前景程式、時間、電源和網路：`FULLWIDGET_TEST_FACTS` 指到測試設定檔裏的一個 JSON 檔案（app、running、now、screens、battery、playing、fullscreen、networks），測試改它來換情境；`FULLWIDGET_TEST_SETTLE_MS` 把「維持 3 秒才切換」縮成 0.8 秒。組件視窗的實際狀態用測試指令 `dump-windows <檔案>` 讀。一瞥那段會讓螢幕暗一下。
- `widget-place.mjs` 用 PowerShell 的 `SetWindowPos` 從別的程序移動組件視窗，像換螢幕時 Windows 做的那樣；「自己拖」是在前後送 `WM_ENTERSIZEMOVE`／`WM_EXITSIZEMOVE`。視窗的 handle 由測試副本自己的 `dump-windows` 給，不碰別的視窗。真的拔掉、關掉螢幕要在有兩個螢幕的電腦上手動試。
- `keyboard.mjs` 用 `Input.dispatchKeyEvent` 真的按鍵；OpenRouter 的模型清單一樣用 `FULLWIDGET_TEST_AI_MODELS` 指到測試設定檔裏的假清單，不連網。
- 腳本出錯停下時會關掉自己開的測試副本。還有沒關的話：`FullWidget.exe --data-dir=<那個設定檔> --exit`。

## 寫新的 e2e

`e2e/lib.mjs` 管開關程式和連頁面：

```js
import { Profile, check, finish, widgetHost } from "./lib.mjs";

const p = new Profile("mytest").reset();      // .tools/qa/e2e-mytest，清空
await p.start();                               // 等到組件都起來
p.cmd("add fullwidget.clock");                 // App.Execute 的測試命令
const cc = await p.control("settings");        // 控制中心，cc.call(...) 呼叫它的 API
const clock = await p.page(widgetHost("fullwidget.clock"));
check(await clock.eval("widget.theme") === "instrument", "預設主題");
await p.stop();
finish();
```

- 操作用 CDP 和 `--cmd`，不用真的滑鼠：桌面層的組件在別的視窗下面，點下去可能點到別的程式。
- 打字用 `page.insertText()`，不要用 SendKeys：中文輸入法會吃掉空格和 Enter。
- 設定改了以後 0.6 秒才存檔，讀 `config.json` 前用 `await p.savedConfig()`。
- 控制中心的狀態是在呼叫的回覆之後才送到頁面的，要等狀態變了再檢查。
- 截圖只截自己的測試頁面，看完就刪。
