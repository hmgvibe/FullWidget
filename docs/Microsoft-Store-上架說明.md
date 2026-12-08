# Microsoft Store 上架說明

已上架：<https://apps.microsoft.com/detail/9PGQNBS2R0CZ>

FullWidget 以 MSIX 套件上架 Microsoft Store。Store 會用微軟的證書替套件簽名，不用自己買證書；從 Store 安裝的用戶也不會看到「未知的發行者」警告。

GitHub 上的版本照舊（安裝程式和兩個 zip，有自己的更新器）。兩種版本可以並存。

## Store 版和 GitHub 版的差別

程式碼只有一份，程式啟動時自己判斷是不是從 Store 安裝的（`Shell/StorePackage.cs`）。

| | GitHub 版 | Store 版 |
|---|---|---|
| 更新 | 程式內的更新器（設定 → 關於） | Store 自動更新；設定頁只顯示「由 Microsoft Store 更新。」，沒有「檢查更新」和「自動檢查更新」 |
| 開機自動啟動 | 登錄檔的 Run 項目 | 套件裏的啟動工作，由 Windows 開關，也會出現在「設定 → 應用 → 啟動」。預設關閉 |
| 雙擊 .fwz 安裝 | 設定裏的開關，寫到登錄檔 | 套件自帶，設定頁不顯示這一項 |
| 資料位置 | `%APPDATA%\FullWidget` | `%LOCALAPPDATA%\Packages\<套件名>\LocalCache\Roaming\FullWidget`。設定頁的「資料位置 → 打開」照樣能用 |
| 解除安裝 | 資料留着 | 資料跟着刪掉（Windows 對 Store 應用的規定） |

- **第一次啟動 Store 版**：如果這台電腦裝過 GitHub 版，會把它的設定、組件和插件複製一份過來；GitHub 版的資料不動。
- **用戶在 Windows 的「啟動」設定裏關掉了自動啟動**：程式不能自己打開，設定頁會改成提示，並提供「打開設定」按鈕。

## 打包

```bash
powershell -ExecutionPolicy Bypass -File build/msix/make-msix.ps1
```

- 會打包自帶 .NET 的版本（跟 `-full` zip 一樣），輸出到 `dist\FullWidget-<版本>-x64.msix`，約 49 MB。還沒建置時會先建置。
- 需要 Windows SDK（`makeappx.exe`、`makepri.exe`）。
- 套件的身分從 `build/msix/identity.json` 讀取。這個檔案要等 Partner Center 給了身分後才建（見下一節）。
- 版本號取自 `FullWidget.csproj`，後面補 `.0`。例如 1.4.1 會寫成 `1.4.1.0`，Store 要求最後一位是 0。
- 圖標由 `build/make-icon.ps1 -Msix` 從 logo 畫出來，包括工作列、開始選單、磁貼和啟動畫面各種尺寸。

### 在自己電腦上試

```bash
powershell -ExecutionPolicy Bypass -File build/msix/make-msix.ps1 -Test
```

- 這會用測試身分 `FullWidget.Test` 打包。
- 未簽名的套件不能直接安裝。開了 Windows 的開發人員模式後，可以登記資料夾來安裝：

```powershell
Add-AppxPackage -Register D:\Claude\Widget\dist\msix\package\AppxManifest.xml
```

- 從開始選單打開「FullWidget」就是 Store 版的行為。
- 試完用 `Get-AppxPackage FullWidget.Test | Remove-AppxPackage` 移除，它的資料會一起刪掉。

2026-11-17 測過（測試身分）：
- 資料寫在套件資料夾，檔案總管看得到。
- 原有的設定和組件複製過來了，組件照常啟動。
- 設定頁正確：沒有更新項目，也沒有 .fwz 開關。
- 開機自動啟動能打開和關閉，重新啟動後狀態正確。

## 上架步驟

### 1. 開發者帳號（只做一次）

1. 到 <https://storedeveloper.microsoft.com> 註冊個人帳號。免費，用個人的 Microsoft 帳號登入。
2. 用身分證件和自拍完成身分驗證。
3. 「發行者顯示名稱」填 **hmgvibe**。這會顯示在 Store 頁面上，取代真名。

### 2. 保留名稱，拿到套件身分（只做一次）

1. Partner Center → **Apps and games → New product → MSIX or PWA app**，保留名稱 **FullWidget**。
2. 進入這個應用 → **Product management → Product identity**，抄下三個值，存成 `build/msix/identity.json`：

```json
{
  "Name": "Package/Identity/Name 的值",
  "Publisher": "Package/Identity/Publisher 的值，例如 CN=XXXXXXXX-XXXX-…",
  "PublisherDisplayName": "Package/Properties/PublisherDisplayName 的值"
}
```

這三個值不是秘密，可以提交到倉庫。

### 3. 打包

執行上面「打包」一節的指令，得到 `dist\FullWidget-<版本>-x64.msix`。

### 4. 建立提交（Submission）

| 欄位 | 填什麼 |
|---|---|
| Pricing and availability | 免費（Free）；市場選全部 |
| Properties → Category | Personalization（個人化） |
| Properties → Privacy policy | `https://github.com/hmgvibe/FullWidget#privacy`（README 的隱私一節） |
| Properties → Website / Support | `https://hmgvibe.github.io/FullWidget/`；支援填 `https://github.com/hmgvibe/FullWidget/issues` |
| Properties → System requirements | 不用填 |
| Age ratings | 填問卷：沒有暴力等內容；**會**連網（天氣等），**沒有**用戶之間的交流；**不**收集個人資料。結果應該是 3+ / Everyone |
| Packages | 上傳 `.msix` |
| Store listings | 加三種語言：繁體中文（zh-TW）、簡體中文（zh-CN）、英文（en-US），內容見下面 |
| Submission options → Notes for certification | 見最後一節。會用到 `runFullTrust`，也有插件和線上組件，**一定要寫**，審核比較容易過 |

### 5. 送審

送出後通常幾小時到三個工作天會有結果。沒通過的話，Partner Center 會寫出原因。

### 以後每次發新版本

1. 照常發佈 GitHub 版本（改 csproj 版本號、打標籤）。
2. 執行 `make-msix.ps1`。
3. Partner Center → **Update** 一個新的提交，換 Packages 裏的 `.msix`，在每種語言的 Store listings 填「此版本的新增功能」；其他欄位會沿用。

## 商店頁面文字

### 繁體中文（zh-TW）

**描述**

FullWidget 是一個不一樣的 Windows 桌面小組件：免費、開源，沒有帳號、廣告和統計。

裝好就有 38 個組件：時鐘、日曆、天氣、系統監控、網速、待辦清單、便籤、倒數日、番茄鐘、媒體控制、相框、新聞訂閱、匯率……點一下就放上桌面，拖動時會自動對齊。

想改多深就改多深：三套主題一鍵換掉整個桌面；顏色、透明度、圓角、字體在控制中心邊調邊看；表單不夠用時，直接寫 CSS。每個組件可以置頂、普通或沉到桌面層，可以鎖定、滑鼠穿透，底可以是卡片、毛玻璃或完全透明。

不夠用就自己加：一個組件就是一個小網頁（HTML、CSS、JS），附完整的開發文檔，可以整份交給 AI 幫你寫。還可以接插件，或從組件市場安裝別人做的組件；別人的組件安裝前會列出它要用的權限，你同意才裝。

所有組件共用一個網頁引擎；全螢幕玩遊戲或看影片時自動暫停，不搶效能。

**簡短描述**

免費、開源的 Windows 桌面小組件。裝好就有 38 個組件，外觀隨你改，功能隨你加。

**功能（Features）**

- 38 個內建組件：時鐘、天氣、系統監控、待辦、便籤、媒體控制等
- 三套主題，一鍵換掉整個桌面
- 顏色、透明度、圓角、字體可調，也能直接寫 CSS
- 拖動自動對齊；置頂、普通或放在桌面層
- 組件市場：一鍵安裝別人做的組件
- 用 HTML、CSS、JS 寫自己的組件，可以接插件
- 全螢幕時自動暫停，不搶效能
- 沒有帳號、廣告和統計

**搜尋詞**：小組件、桌面美化、時鐘、天氣、系統監控、widget、桌面

### 簡體中文（zh-CN）

**描述**

FullWidget 是一个不一样的 Windows 桌面小组件：免费、开源，没有账号、广告和统计。

装好就有 38 个组件：时钟、日历、天气、系统监控、网速、待办清单、便签、倒数日、番茄钟、媒体控制、相框、新闻订阅、汇率……点一下就放上桌面，拖动时会自动对齐。

想改多深就改多深：三套主题一键换掉整个桌面；颜色、透明度、圆角、字体在控制中心边调边看；表单不够用时，直接写 CSS。每个组件可以置顶、普通或沉到桌面层，可以锁定、鼠标穿透，底可以是卡片、毛玻璃或完全透明。

不够用就自己加：一个组件就是一个小网页（HTML、CSS、JS），附完整的开发文档，可以整份交给 AI 帮你写。还可以接插件，或从组件市场安装别人做的组件；别人的组件安装前会列出它要用的权限，你同意才装。

所有组件共用一个网页引擎；全屏玩游戏或看视频时自动暂停，不抢性能。

**简短描述**

免费、开源的 Windows 桌面小组件。装好就有 38 个组件，外观随你改，功能随你加。

**功能（Features）**

- 38 个内置组件：时钟、天气、系统监控、待办、便签、媒体控制等
- 三套主题，一键换掉整个桌面
- 颜色、透明度、圆角、字体可调，也能直接写 CSS
- 拖动自动对齐；置顶、普通或放在桌面层
- 组件市场：一键安装别人做的组件
- 用 HTML、CSS、JS 写自己的组件，可以接插件
- 全屏时自动暂停，不抢性能
- 没有账号、广告和统计

**搜索词**：小组件、桌面美化、时钟、天气、系统监控、widget、桌面

### English (en-US)

**Description**

FullWidget is a different kind of desktop widget for Windows: free, open source, with no account, no ads and no tracking.

38 widgets are ready the moment it's installed: clocks, calendar, weather, system monitor, network speed, to-do list, notes, countdowns, Pomodoro timer, media controls, photo frame, news feeds, exchange rates and more. One click puts one on your desktop, and widgets snap into line as you drag them.

Change as much as you like: three themes restyle the whole desktop at once; colors, opacity, corners and fonts are adjusted live in the Control Center; and when that isn't enough, write CSS. Each widget can stay on top, sit with your windows or sink to the desktop, and can be locked or made click-through, on a card, frosted glass or no background at all.

Add what's missing: a widget is a small web page (HTML, CSS, JS), with a complete guide you can hand to an AI to write one for you. Connect plugins, or install widgets other people made from the widget market; before installing, each one lists what it needs, and nothing is installed without your OK.

All widgets share one web engine, and they pause while a game or video is full screen.

**Short description**

Free, open-source desktop widgets for Windows. 38 widgets the moment it's installed; change how they look, add what's missing.

**Features**

- 38 built-in widgets: clocks, weather, system monitor, to-do, notes, media controls and more
- Three themes that restyle the whole desktop at once
- Adjust colors, opacity, corners and fonts, or write CSS
- Snap-to-align dragging; always on top, normal, or on the desktop layer
- Widget market: install widgets other people made in one click
- Write your own widgets in HTML, CSS and JS, and connect plugins
- Pauses during full-screen games and videos
- No account, no ads, no tracking

**Search terms**: widgets, desktop widgets, clock, weather, system monitor, customization, desktop

### 截圖

- 至少 1 張，建議 4–6 張。PNG，1366×768 或更大（建議 1920×1080 或 2560×1440）。
- 三種語言可以共用一組，也可以各放一組。
- 建議內容：桌面上的一組組件、三套主題對比、控制中心的外觀設定、添加組件頁、組件市場。

## Notes for certification（貼到提交的「Notes for certification」欄）

```
FullWidget is a desktop widget host: a full-trust WinForms app that shows widgets (small HTML pages in WebView2) on the desktop.

Why runFullTrust: widgets are placed on the desktop layer next to the wallpaper, and show system information (CPU, memory, disks, network, battery, media sessions), which needs Win32 APIs.

No account or sign-in is needed. There are no ads, no analytics and no tracking. The privacy policy lists every network connection: https://github.com/hmgvibe/FullWidget#privacy

How to test: start FullWidget; a clock, weather and system monitor widget appear on the desktop. Click the FullWidget icon in the notification area to open the Control Center, where widgets are added, themed and configured.

Community widgets and plugins are a core, described feature. They are only installed when the user chooses to, from the in-app widget market (Control Center > Add widgets > Online) or from a .fwz file. Before installing, the app lists the websites and system features a widget asks for, and installs it only after the user agrees. Widgets run isolated in WebView2. Plugins (local helper programs, e.g. for GPU temperature) can only be used by widgets the user wrote themselves, not by downloaded widgets.

The Store version does not update itself: its built-in updater is turned off, and updates come through the Store. Starting with Windows uses the package's startup task and is off until the user turns it on.
```

## 2.0：送審前要多做的

查於 2026-12-07，依據 [Microsoft Store Policies 7.20](https://learn.microsoft.com/en-us/windows/apps/publish/store-policies)（2026-09-15 版）。

### 政策

| 政策 | 要求 | FullWidget 2.0 |
|---|---|---|
| **11.16 Live Generative AI Content** | 在商店頁面（metadata）寫明用了生成式 AI；送審時在 Partner Center 註明用了生成式 AI；AI 生成的內容要符合所有商店政策；**給用戶一個回報不當內容的管道**，並處理回報 | 描述裏寫明（見下面的新文字）。Partner Center 沒有專門的勾選框（2026-12-08 查過：提交流程和 Microsoft Learn 的 MSIX 提交說明都沒有這一項），所以寫在「提交選項 → Notes for certification」（見下面 2.0 的那份，有一段 Live generative AI）；年齡分級問卷問到的話照實填。回報管道：AI 工坊的選單「回報 AI 做出的不當內容…」和「設定 → AI 工坊 → 回報不當內容」，都打開 GitHub 的回報頁（標籤 `ai-content`），由用戶自己填，什麼都不會自動送出。**收到回報要處理**：看 GitHub 上 `ai-content` 的 issue |
| 10.2.2 動態載入的程式碼 | 不能下載程式碼來改變或擴充已描述的功能 | AI 做的組件和市場上的組件一樣，是描述裏寫明的功能，在 WebView2 的沙盒裏跑，要用的網站和功能先列給用戶同意。Notes for certification 裏說明 |
| 10.2.4 依賴其他軟體 | 主要功能依賴別的服務時，要在描述開頭寫明 | 主要功能（組件）不依賴 AI。AI 功能用的是用戶自己的 AI 服務和 key，或免費模式（複製給任何 AI 聊天）：描述裏寫明，不用放開頭 |
| 10.5.1 隱私政策 | 收集或傳送個人資料就要有隱私政策 | 照舊用 README 的隱私一節，已經寫了 AI 工坊和一句話排桌面送什麼、送去哪 |
| 10.5.2 把個人資料交給第三方 | 先取得用戶同意 | API 模式要用戶自己選服務、填自己的 key 才會送；截圖要另外打開「附上截圖」。設定頁寫明送什麼。免費模式什麼都不送 |
| 年齡分級問卷 | | 照舊；問到生成式 AI 時照實填「會，由用戶自己的 AI 服務產生組件的程式碼和外觀」 |

### 商店頁面文字（2.0 起換上）

#### 繁體中文（zh-TW）

**描述**

FullWidget 是一個不一樣的 Windows 桌面小組件：免費、開源，沒有帳號、廣告和統計。

裝好就有 38 個組件：時鐘、日曆、天氣、系統監控、網速、待辦清單、便籤、倒數日、番茄鐘、媒體控制、相框、新聞訂閱、匯率……點一下就放上桌面，拖動時會自動對齊。

說一句話，做出你要的組件：AI 工坊照你的話寫好組件，在旁邊跑起來；點一下想改的地方，再說一句就只改那裏。也能說一句話排好整套桌面：AI 挑組件、填設定、選主題，照著你的桌布排好，看過滿意再套用。AI 工坊用的是生成式 AI：你自己選的 AI 服務、你自己的 key；不想填 key，也可以把需求複製給任何 AI 聊天，再把回覆貼回來。AI 做出的東西有問題，可以在工坊裏回報。

不用 AI 也行：人工工坊左邊寫程式、中間馬上跑起來，顏色和間距點了就能調；排桌面用拖的。

整套桌面可以打包成一個檔案分享給別人，別人先在自己的螢幕上看，滿意一鍵套用。主題也能自己做：從現在的樣子另存，用編輯器調顏色、字型、圓角和紋理，匯出分享。還有自動切換：打開遊戲就換成遊戲的方案、晚上換暗色主題、放音樂時才出現「正在播放」，規則由你定，全在這台電腦上判斷。

從 FullWidget 市場安裝別人做的組件、主題和桌面方案；組件安裝前會列出它要用的權限，你同意才裝。全螢幕玩遊戲或看影片時，組件自動暫停，不搶效能。

**簡短描述**

免費、開源的 Windows 桌面小組件。38 個組件裝好就有；說一句話，AI 做出你要的組件、排好整套桌面。

**功能（Features）**

- 38 個內建組件：時鐘、天氣、系統監控、待辦、便籤、媒體控制等
- AI 工坊：說一句話做出組件，指哪改哪（用你自己的 AI 服務，或免費複製給任何 AI）
- 一句話排好整套桌面，照著你的桌布排
- 人工工坊：自己寫組件、用拖的排桌面
- 桌面方案：整套桌面打包分享，一鍵套用
- 自己做主題：主題編輯器、匯出匯入
- 自動切換：按程式、時間、螢幕、網路換方案和主題
- FullWidget 市場：組件、主題、桌面方案、插件
- 全螢幕時自動暫停；沒有帳號、廣告和統計

**搜尋詞**：小組件、桌面美化、AI、時鐘、天氣、widget、桌面

#### 簡體中文（zh-CN）

**描述**

FullWidget 是一个不一样的 Windows 桌面小组件：免费、开源，没有账号、广告和统计。

装好就有 38 个组件：时钟、日历、天气、系统监控、网速、待办清单、便签、倒数日、番茄钟、媒体控制、相框、新闻订阅、汇率……点一下就放上桌面，拖动时会自动对齐。

说一句话，做出你要的组件：AI 工坊照你的话写好组件，在旁边跑起来；点一下想改的地方，再说一句就只改那里。也能说一句话排好整套桌面：AI 挑组件、填设置、选主题，照着你的壁纸排好，看过满意再应用。AI 工坊用的是生成式 AI：你自己选的 AI 服务、你自己的 key；不想填 key，也可以把需求复制给任何 AI 聊天，再把回复粘贴回来。AI 做出的东西有问题，可以在工坊里举报。

不用 AI 也行：人工工坊左边写代码、中间马上跑起来，颜色和间距点了就能调；排桌面用拖的。

整套桌面可以打包成一个文件分享给别人，别人先在自己的屏幕上看，满意一键应用。主题也能自己做：从现在的样子另存，用编辑器调颜色、字体、圆角和纹理，导出分享。还有自动切换：打开游戏就换成游戏的方案、晚上换暗色主题、放音乐时才出现“正在播放”，规则由你定，全在这台电脑上判断。

从 FullWidget 市场安装别人做的组件、主题和桌面方案；组件安装前会列出它要用的权限，你同意才装。全屏玩游戏或看视频时，组件自动暂停，不抢性能。

**简短描述**

免费、开源的 Windows 桌面小组件。38 个组件装好就有；说一句话，AI 做出你要的组件、排好整套桌面。

**功能（Features）**

- 38 个内置组件：时钟、天气、系统监控、待办、便签、媒体控制等
- AI 工坊：说一句话做出组件，指哪改哪（用你自己的 AI 服务，或免费复制给任何 AI）
- 一句话排好整套桌面，照着你的壁纸排
- 人工工坊：自己写组件、用拖的排桌面
- 桌面方案：整套桌面打包分享，一键应用
- 自己做主题：主题编辑器、导出导入
- 自动切换：按程序、时间、屏幕、网络换方案和主题
- FullWidget 市场：组件、主题、桌面方案、插件
- 全屏时自动暂停；没有账号、广告和统计

**搜索词**：小组件、桌面美化、AI、时钟、天气、widget、桌面

#### English (en-US)

**Description**

FullWidget is a different kind of desktop widget for Windows: free, open source, with no account, no ads and no tracking.

38 widgets are ready the moment it's installed: clocks, calendar, weather, system monitor, network speed, to-do list, notes, countdowns, Pomodoro timer, media controls, photo frame, news feeds, exchange rates and more. One click puts one on your desktop, and widgets snap into line as you drag them.

Say what widget you want, and the AI Workshop writes it and runs it beside you; click the part you'd change and say one more thing to change just that. Or describe a whole desk in one sentence: the AI picks widgets, fills in their settings and chooses a theme, laid out around your wallpaper, and you apply it once you've seen it. The AI Workshop uses generative AI: the AI service you choose, with your own key; without a key, copy the request to any AI chat and paste the answer back. If something the AI made isn't right, you can report it from the workshop.

No AI needed either: in the Workbench, write a widget on the left and it runs in the middle as you type, with colours and spacing you can just click and change; arrange a desk by dragging.

Pack a whole desktop into one file to share; others see it on their own screen first, then apply it in one go. Make your own themes: save the current look, adjust colours, fonts, corners and textures in the theme editor, and export them. And let the desktop follow what you do: a gaming layout when a game is in front, a dark theme at night, the music widget only while music plays; you set the rules, and it's all worked out on your PC.

Install widgets, themes and desks other people made from the FullWidget Market; before a widget is installed, it lists what it needs, and nothing is installed without your OK. Widgets pause while a game or video is full screen.

**Short description**

Free, open-source desktop widgets for Windows. 38 widgets ready to go; say what you want, and AI makes the widget or arranges the whole desk.

**Features**

- 38 built-in widgets: clocks, weather, system monitor, to-do, notes, media controls and more
- AI Workshop: a widget from a sentence; point at a part to change it (your own AI service, or copy to any AI for free)
- A whole desk from one sentence, laid out around your wallpaper
- Workbench: write widgets yourself, arrange desks by dragging
- Desks: share a whole desktop as one file, apply one in one go
- Themes of your own: a theme editor, export and import
- Automation: switch layouts and themes by program, time, screens and network
- FullWidget Market: widgets, themes, desks and plugins
- Pauses during full-screen games and videos; no account, no ads, no tracking

**Search terms**: widgets, desktop widgets, AI, clock, weather, customization, desktop

### 此版本的新增功能（2.0）

這次是更新，不是第一次上架：除了換上面的商店頁面文字，還要填「此版本的新增功能」。Partner Center → 這次的提交 → Store listings → 每種語言的「此版本的新增功能」（純文字，最多 1500 字），貼下面的文字（和[發布文案](發布文案/2.0-發布文案.md)裏的一樣）。

#### 繁體中文（zh-TW）

```
FullWidget 更新到 2.0：加入 AI，說一句話就能做組件、排桌面。

此版本的新增功能：

・AI 工坊：說一句話做出組件，旁邊馬上跑起來；點一下想改的地方，再說一句只改那裏。用你自己選的 AI 服務和 key；不想填 key，也可以把需求複製給任何 AI 聊天。AI 做出的東西有問題，可以在工坊裏回報。
・一句話排整個桌面：AI 挑組件、填設定、選主題，照著你的桌布排好，先蓋在螢幕上看，滿意再套用。
・人工工坊：自己寫組件、用拖的排桌面，不用 AI。
・桌面方案：整套桌面打包成一個檔案分享，別人一鍵照著用。
・自己的主題：另存新主題、主題編輯器、匯出匯入。
・FullWidget 市場：組件、插件、桌面方案、主題。
・自動切換：打開遊戲換遊戲方案、晚上換暗色主題、放音樂時才顯示「正在播放」，全在這台電腦上判斷。
・一瞥：按 Ctrl+Alt+G，所有組件浮到最上面看一眼。

更新後第一次打開，會先把舊設定備份一份再轉換；原本的組件、設定和佈局方案都保留。
```

#### 简体中文（zh-CN）

```
FullWidget 更新到 2.0：加入 AI，说一句话就能做组件、排桌面。

此版本的新增功能：

・AI 工坊：说一句话做出组件，旁边马上跑起来；点一下想改的地方，再说一句只改那里。用你自己选的 AI 服务和 key；不想填 key，也可以把需求复制给任何 AI 聊天。AI 做出的东西有问题，可以在工坊里举报。
・一句话排整个桌面：AI 挑组件、填设置、选主题，照着你的壁纸排好，先盖在屏幕上看，满意再应用。
・人工工坊：自己写组件、用拖的排桌面，不用 AI。
・桌面方案：整套桌面打包成一个文件分享，别人一键照着用。
・自己的主题：另存新主题、主题编辑器、导出导入。
・FullWidget 市场：组件、插件、桌面方案、主题。
・自动切换：打开游戏换游戏方案、晚上换暗色主题、放音乐时才显示“正在播放”，全在这台电脑上判断。
・一瞥：按 Ctrl+Alt+G，所有组件浮到最上面看一眼。

更新后第一次打开，会先把旧设置备份一份再转换；原来的组件、设置和布局方案都保留。
```

#### English (en-US)

```
FullWidget is updated to 2.0, with AI: say it, and widgets and whole desks are made for you.

New in this version:

- AI Workshop: say what widget you want and it runs beside you as it's made; click a part and say one more thing to change just that. It uses the AI service and key you choose, or copy the request to any AI chat without a key. If something the AI made isn't right, report it from the workshop.
- A whole desk from one sentence: the AI picks widgets, settings and a theme around your wallpaper; see it on your screen, then apply it.
- Workbench: write widgets and arrange desks yourself, no AI needed.
- Desks: share a whole desktop as one file; others apply it in one go.
- Themes of your own: save a new theme, a theme editor, export and import.
- FullWidget Market: widgets, plugins, desks and themes.
- Automation: a gaming layout while a game is in front, a dark theme at night, the music widget only while music plays, all worked out on your PC.
- Glance: press Ctrl+Alt+G to bring every widget to the top for a look.

The first time you open it after updating, your old settings are backed up before they're converted; your widgets, settings and layouts stay.
```

### 截圖（2.0）

已經做好一組（2026-12-07）：`dist\store-shots-2.0\<語言>\` 每種語言 6 張，1920 × 1080：

1. `1-night`：夜海桌布，「量被畫出來」的時鐘、天氣、月曆、系統監控、網速、待辦。
2. `2-paper`：綠色山丘，「書桌上的紙」的指針時鐘、月曆（農曆）、倒數日、天氣、便利貼、待辦。
3. `3-dusk`：黃昏山景，「玻璃上的字」的大時鐘、一週天氣、番茄鐘、網速。
4. `4-workshop`：AI 工坊剛做好一個喝水提醒，組件在旁邊跑。
5. `5-themes`：主題編輯器在編自己的主題「黃昏」，左邊的組件用著它。
6. `6-auto`：自動切換頁，三條規則正在符合，旁邊是「現在」。

每張左上角有一行大標題和一行小字，跟 1.x 的截圖一樣（三種語言，寫在 `build/store-shots.mjs` 的 `HEADLINES`；淺色桌布用深色字）。

都不是自己桌面的截圖：組件是真的組件，在無頭 Edge 裏跑在示範桌布（`build/preview-photos`）上，內容是 `build/previews.json` 的範例，天氣是範例城市（台北、上海、倫敦）的真實天氣；視窗是測試設定檔（`.tools/qa/e2e-store-app`）裏的真頁面，AI 是本機的假服務。重做：

```
dotnet build src/FullWidget -p:Version=2.0.0      # 側欄顯示 v2.0.0
node build/store-app-shots.mjs --out <暫存資料夾>  # 三種語言的視窗頁面（會在螢幕上開視窗，別動滑鼠）
node build/store-shots.mjs --out dist/store-shots-2.0 --app <暫存資料夾>
dotnet build src/FullWidget                         # 編回原來的版本
```

還可以加的：一句話排桌面蓋在螢幕上、桌面方案的匯入畫面、市場的主題和桌面方案分頁。

### Notes for certification（2.0）

```
FullWidget is a desktop widget host: a full-trust WinForms app that shows widgets (small HTML pages in WebView2) on the desktop.

Why runFullTrust: widgets are placed on the desktop layer next to the wallpaper, and show system information (CPU, memory, disks, network, battery, media sessions), which needs Win32 APIs.

No account or sign-in is needed. There are no ads, no analytics and no tracking. The privacy policy lists every network connection: https://github.com/hmgvibe/FullWidget#privacy

How to test: start FullWidget; a clock, weather and system monitor widget appear on the desktop. Click the FullWidget icon in the notification area to open the Control Center, where widgets are added, themed and configured.

Live generative AI (policy 11.16), new in 2.0: the AI Workshop (Control Center sidebar) writes widgets, and arranges whole desks, from what the user asks. It uses the AI service and API key the user enters (Settings > AI Workshop); FullWidget has no AI service or server of its own. Without a key, "Free mode" only copies a prompt to the clipboard for the user to paste into any AI chat, and reads the answer the user pastes back. The use of generative AI is stated in the description. Users report inappropriate AI output from the workshop's menu ("Report something the AI made...") or Settings > AI Workshop > Report harmful content; this opens a GitHub issue form, and reports are handled there.

A widget the AI writes is the same as any widget, a described core feature: it runs isolated in WebView2, and before it is put on the desktop the app lists the websites and system features it asks for and puts it up only after the user agrees.

Community widgets, themes, desks and plugins are a core, described feature. They are only installed when the user chooses to, from the in-app FullWidget Market or from a file (.fwz, .fwtheme, .fwdesk). Before installing, the app lists the websites and system features a widget asks for, and installs it only after the user agrees. Themes are CSS and cannot reach the network. Plugins (local helper programs) can only be used by widgets the user wrote themselves, not by downloaded widgets.

The Store version does not update itself: its built-in updater is turned off, and updates come through the Store. Starting with Windows uses the package's startup task and is off until the user turns it on.
```

### 打包（2.0）

- 版本號 `2.0.0`，套件寫成 `2.0.0.0`。`make-msix.ps1` 不收預覽版的版本號，所以要等 csproj 改成 `2.0.0` 才能打包。
- 清單裏的 `.fwtheme` 和 `.fwdesk` 檔案類型這次第一次打包，裝上後雙擊各試一次。
- Store 版的用戶第一次打開 2.0 會先備份舊設定再轉換（和 GitHub 版一樣）。已經在一份真實的 Store 版 1.x 設定副本上試過（2026-12-07）：14 個組件的位置、大小、設定和外觀都沒變。
