# FullWidget

Windows 桌面小組件，自帶 38 個：時鐘（數字、指針、翻頁、世界時鐘）、日曆、倒數日、番茄鐘、計時器、時間進度、天氣、一週天氣、空氣品質、日出日落、系統監控、使用曲線、網速、磁碟、電池、網路狀態、電腦資訊、資源回收筒、音量、電源、便利貼、待辦清單、快捷啟動、習慣打卡、計算機、搜尋框、自訂資訊卡、新聞訂閱、匯率、每日圖片、歷史上的今天、媒體控制、相框、白噪音、文字標籤。可以換主題、調外觀，也可以用 HTML/CSS/JS 自己寫組件。
**官網：<https://hmgvibe.github.io/FullWidget/>**　·　[Microsoft Store](https://apps.microsoft.com/detail/9PGQNBS2R0CZ)　·　[GitHub 下載](https://github.com/hmgvibe/FullWidget/releases/latest)

Desktop widgets for Windows — [English below](#english).

## 開始使用

1. 從 [Microsoft Store](https://apps.microsoft.com/detail/9PGQNBS2R0CZ) 安裝，會自動更新，也不會跳出安全警告。
   也可以從 [GitHub](https://github.com/hmgvibe/FullWidget/releases/latest) 下載 `FullWidget-版本-setup.exe` 執行安裝（不用管理員權限，可以選擇建立桌面捷徑和開機啟動）。
   不想安裝的話，下載 zip 解壓到任何資料夾（例如 `D:\FullWidget`），雙擊 `FullWidget.exe`。
2. 桌面上會出現時鐘、天氣和系統監控。拖動就能移動，右鍵有選單。
3. 左鍵點系統托盤裏的 FullWidget 圖標（三張彩色卡片拼成的 F），打開**控制中心**：添加組件、改外觀、換主題、設定開機自動啟動。

**需要：** Windows 11（Windows 10 沒有測試過），以及 Microsoft Edge WebView2 Runtime（Windows 11 已內建）。
安裝程式和檔名有 `full` 的 zip 不需要另外安裝任何東西；小的那個 zip 還需要 [.NET 9 桌面執行階段](https://dotnet.microsoft.com/download/dotnet/9.0)，沒有的話第一次打開時 Windows 會提示下載。
**GitHub 版第一次打開時：** 程式沒有數位簽章，Windows 可能會顯示「Windows 已保護您的電腦」。按「其他資訊」→「仍要執行」就能打開，之後不會再問。

**資料放在哪：** 設定和組件保存的內容在 `%AppData%\FullWidget`；Store 版有自己的資料夾，在「設定 → 資料位置」可以打開。想把資料和程式放在一起（例如放在隨身碟）：在 `FullWidget.exe` 旁邊建一個名為 `portable` 的空檔案，資料就會存在旁邊的 `data` 資料夾。

**記憶體用量：** 在 Windows 11 上實測，數字是工作管理員「記憶體」欄（私人工作集）加總 FullWidget.exe 和它啟動的所有 msedgewebview2.exe；啟動後等 20 秒，三次取中位數（用的是時鐘、天氣、日曆、待辦、系統監控、網速、便利貼等常見組件，20 個都不重複）。其他程式自己的 WebView2 不算在內。

| 組件數 | 記憶體 |
|---|---|
| 0 | 約 12 MB |
| 5 | 約 163 MB |
| 10 | 約 207 MB |
| 20 | 約 258 MB |

數字會隨組件種類和電腦而不同，只當參考；想重新量，執行 `node tests/e2e/memory.mjs`。

**自己寫組件：** 控制中心側欄的「手搓工坊」：左邊寫 HTML、CSS 和 JavaScript，旁邊馬上跑起來，顏色、大小和間距點選了就能調；那裏也能用拖的排一整套桌面，看滿意了再套用，或者從零設計一套主題。想用自己的編輯器：右鍵系統匣圖標 →「添加組件」→「新建組件…」，或在控制中心「添加組件」頁右上角按「新建組件…」。說明在「開發文檔」。

**2.0 的新功能怎麼用：** AI 工坊、一句話排桌面、桌面方案、自己的主題、自動切換和一瞥，見[使用說明](docs/使用說明.md)（[简体](docs/使用说明.md)）；想用 CSS 做主題，見[主題製作指南](docs/主題製作指南.md)。

**移除：** Store 版到 Windows「設定 → 應用程式」解除安裝，它的組件和設定會一起刪除。用安裝程式裝的，到 Windows「設定 → 應用程式」解除安裝即可，你的組件和設定會保留。用 zip 的：先退出 FullWidget，在命令列執行 `FullWidget.exe --cleanup`（從開機啟動和 .fwz 檔案類型中移除），再刪掉程式資料夾；資料在 `%AppData%\FullWidget` 和 `%LocalAppData%\FullWidget`。


## 授權

- FullWidget 以 [GNU GPL 3.0](LICENSE) 授權：可以自由使用、修改和再發佈，但發佈修改過的版本時，也必須以 GPL 3.0 公開原始碼。
- `sdk/` 和 `templates/` 以 [MIT](sdk/LICENSE) 授權：自己寫的組件可以用任何授權，包括不開源。
- **名字和 logo**：「FullWidget」這個名字和 logo 不在上面的授權範圍內。修改過的版本請改用別的名字和圖標，不要讓人以為是官方版本。

## Code signing policy（程式簽章政策）

GitHub 上發佈的 `FullWidget.exe` 和 `FullWidget.dll` 由 SignPath 簽章（正在申請，通過前發佈的版本沒有簽章）：

- 免費簽章服務由 [SignPath.io](https://about.signpath.io/) 提供，證書由 [SignPath Foundation](https://signpath.org/) 提供。
- 只簽由這個儲存庫的原始碼、經 GitHub Actions 建置出來的檔案；每次發佈都要由核准者手動批准。
- 成員和角色：
  - 提交與審核（Committers and reviewers）：[hmgvibe](https://github.com/hmgvibe)
  - 核准（Approvers）：[hmgvibe](https://github.com/hmgvibe)
- 隱私：見下面的[隱私](#隱私)一節。

Microsoft Store 版由 Microsoft Store 簽章。

## 隱私

除非你自己要求，或是你放上桌面的組件需要，FullWidget 不會把任何資料傳到網路上。沒有統計、沒有追蹤、沒有帳號。會連網的只有：

- **天氣、一週天氣、空氣品質、日出日落**：[Open-Meteo](https://open-meteo.com/)（天氣和地名）；沒設定城市時，用 [GeoJS](https://www.geojs.io/) 從 IP 位址估計所在城市。第一次啟動時桌面上就有天氣組件，所以會連一次。
- **匯率**：[ExchangeRate-API](https://www.exchangerate-api.com/)；選了中國銀行時是[中國銀行外匯牌價](https://www.boc.cn/sourcedb/whpj/)。
- **媒體控制的歌詞**：用正在播放的歌名、歌手和長度，在網易雲音樂、QQ 音樂、酷狗的歌詞服務上查找；可以在組件設定裏關掉。
- **每日圖片**：Bing。**歷史上的今天**：維基百科。**新聞訂閱**：你填的 RSS 網址。
- **FullWidget 市場**：打開控制中心的「FullWidget 市場」時，讀取 `hmgvibe.github.io/fullwidget-market` 的清單。
- **檢查更新**：在「設定 → 關於」按「檢查更新」時，向 GitHub 查詢最新版本號（只送出目前的版本號，放在連線的 User-Agent 裏）；按「更新」才會下載新版本。打開「自動檢查更新」後（預設關閉），啟動一分鐘後和之後每 12 小時也會查一次。
- **第三方組件**：只能連到它安裝時列出、你同意過的網站。
- **AI 工坊**：用 API 模式時，你寫的需求和正在做的那個組件的檔案（指了組件的某一塊時，還有那一塊的 HTML 和樣式；勾了「附上截圖」時，還有那一塊的截圖）會送到**你自己在「設定 → AI 工坊」選的服務**，用你自己的 key。組件保存的內容（便籤、待辦……）和其他組件都不送。設計主題時，送的是你寫的需求和那套主題的 `theme.json`、`theme.css`。key 用 Windows 的加密存在這台電腦上，不進設定檔、備份和記錄檔。免費模式什麼都不送：提示詞放進剪貼簿，由你自己貼到 AI 聊天裏。選了 OpenRouter 時，還會讀它公開的模型清單（`openrouter.ai/api/v1/models`，不帶 key，每隔幾小時一次），用來列出模型、知道哪個看得了圖。
- **一句話排桌面**：用 API 模式時，你說的話、可以用的組件和主題（名稱、說明、設定項）、螢幕的大小，以及 FullWidget 在這台電腦上看桌布得到的結果（哪裏空、哪裏熱鬧、哪裏有人臉、主要的顏色）會送到同一個服務。桌布本身只在模型能看圖、你又開著「附上截圖」時，送一張縮小的（加上格線，讓 AI 自己決定每個組件放哪裏；再說一句來改時，另送一張畫著組件現在位置的），這時上面說的桌布分析就不送；看人臉用的是 Windows 自己的人臉偵測，在這台電腦上做。組件的設定值和保存的內容都不送。免費模式同樣什麼都不送。

這些服務只會收到查詢需要的內容（例如城市名稱），以及連線本身帶的 IP 位址。

**自動切換**不連網：規則看的前景程式、時間、電源、媒體、網路名稱，都只在這台電腦上讀，不會送出。

---

## English

Desktop widgets for Windows, 38 built in: clocks (digital, analog, flip, world), calendar, countdown, Pomodoro, timer, time progress, weather, 7-day forecast, air quality, sun & moon, system monitor, usage graph, network speed, drives, battery, network status, PC info, Recycle Bin, volume, power, notes, to-do list, launcher, habits, calculator, search box, custom info card, news feed, exchange rates, picture of the day, on this day, now playing, photo frame, ambient sounds and text label. Change themes and looks, or write your own widgets in HTML/CSS/JS.

**Website: <https://hmgvibe.github.io/FullWidget/?lang=en>** · [Microsoft Store](https://apps.microsoft.com/detail/9PGQNBS2R0CZ) · [GitHub download](https://github.com/hmgvibe/FullWidget/releases/latest)

1. Install it from [Microsoft Store](https://apps.microsoft.com/detail/9PGQNBS2R0CZ): it stays up to date and shows no security warning.
   Or download `FullWidget-<version>-setup.exe` from [GitHub](https://github.com/hmgvibe/FullWidget/releases/latest) and run it (no admin rights needed; a desktop shortcut and starting with Windows are optional).
   Or unzip a zip anywhere (e.g. `D:\FullWidget`) and run `FullWidget.exe`.
2. A clock, the weather and a system monitor appear on the desktop. Drag to move them; right-click for a menu.
3. Click the FullWidget icon (an F made of colored cards) in the system tray to open the **Control Center**: add widgets, change their look, switch themes, start with Windows. The language follows Windows (English, 繁體中文 or 简体中文) and can be changed under Settings.

**Needs:** Windows 11 (Windows 10 is untested) and the Microsoft Edge WebView2 Runtime (built into Windows 11).
The installer and the `full` zip need nothing else; the smaller zip also needs the [.NET 9 Desktop Runtime](https://dotnet.microsoft.com/download/dotnet/9.0), which Windows offers to download on first start.
**First start of the GitHub version:** the app isn't code-signed, so Windows may show "Windows protected your PC". Click "More info" → "Run anyway"; it won't ask again.

**Where data goes:** settings and what widgets save live in `%AppData%\FullWidget`; the Store version has its own folder, which Settings → Data location opens. To keep data next to the app (on a USB stick, say), create an empty file named `portable` next to `FullWidget.exe`; data then goes into the `data` folder beside it.

**Memory use:** measured on Windows 11 as Task Manager's Memory column (private working set), adding FullWidget.exe and every msedgewebview2.exe it started; 20 seconds after start, median of three runs (the widgets are common ones: clock, weather, calendar, to-do, system monitor, network speed, notes and so on). WebView2 processes of other programs are not counted.

| Widgets | Memory |
|---|---|
| 0 | about 12 MB |
| 5 | about 163 MB |
| 10 | about 207 MB |
| 20 | about 258 MB |

Numbers vary with the kind of widgets and the PC, so take them as a guide; to measure again, run `node tests/e2e/memory.mjs`.

**Make your own widget:** open the Workbench in the Control Center's sidebar: write HTML, CSS and JavaScript on the left and it runs beside them as you type; colors, sizes and spacing can be picked and changed without code. A whole desk can be arranged there too, by dragging, and applied once it looks right. To use your own editor: right-click the tray icon → Add widget → New widget…, or press New widget… at the top right of the Control Center's Add widgets page. See the Developer guide.

**What 2.0 adds and how to use it:** the AI Workshop, a whole desk from one sentence, desks to share, themes of your own, Automation and Glance are in the [user guide](docs/user-guide.en.md); to make a theme in CSS, see the [theme guide](docs/theme-guide.en.md).

**Removing it:** uninstall the Store version under Windows Settings → Apps; its widgets and settings go with it. Installed with the installer, uninstall it under Windows Settings → Apps; your widgets and settings stay. From a zip: quit FullWidget, run `FullWidget.exe --cleanup` from a command prompt (takes it out of startup and the .fwz file type), then delete the app folder. Data is in `%AppData%\FullWidget` and `%LocalAppData%\FullWidget`.

**License:** FullWidget is licensed under the [GNU GPL 3.0](LICENSE): use, change and share it freely, but modified versions you distribute must also be GPL 3.0 with their source. `sdk/` and `templates/` are [MIT](sdk/LICENSE), so your own widgets can use any license, closed ones included. The name "FullWidget" and its logo are not covered by these licenses: please give modified versions another name and icon.

### Code signing policy

The `FullWidget.exe` and `FullWidget.dll` released on GitHub are signed with SignPath (applied for; releases before that are unsigned). Free code signing is provided by [SignPath.io](https://about.signpath.io/), certificate by [SignPath Foundation](https://signpath.org/). Only files built from this repository by GitHub Actions are signed, and every release is approved by hand.

- Committers and reviewers: [hmgvibe](https://github.com/hmgvibe)
- Approvers: [hmgvibe](https://github.com/hmgvibe)
- Privacy: see [Privacy](#privacy) below.

The Microsoft Store version is signed by the Microsoft Store.

### Privacy

This program will not transfer any information to other networked systems unless specifically requested by the user or needed by a widget the user put on the desktop. There is no telemetry, tracking or account. Only these connect to the internet:

- **Weather, forecast, air quality, sun & moon:** [Open-Meteo](https://open-meteo.com/) (weather and place names); without a city set, [GeoJS](https://www.geojs.io/) guesses the city from your IP address. The weather widget is on the desktop at first start, so this happens once right away.
- **Exchange rates:** [ExchangeRate-API](https://www.exchangerate-api.com/), or [Bank of China](https://www.boc.cn/sourcedb/whpj/) when chosen. **Picture of the day:** Bing. **On this day:** Wikipedia. **News feed:** the RSS address you enter.
- **Lyrics in Now playing:** the title, artist and length of the song playing are looked up on the lyric services of NetEase Cloud Music, QQ Music and Kugou; this can be turned off in the widget's settings.
- **FullWidget Market:** the list at `hmgvibe.github.io/fullwidget-market`, when you open the FullWidget Market.
- **Update check:** when you press Check now under Settings → About, GitHub is asked for the latest version (only the current version number is sent, in the connection's User-Agent); the new version is downloaded only when you press Update. With "Check for updates" turned on (off by default), this also happens a minute after start and every 12 hours.
- **Third-party widgets:** only the sites listed when they were installed, which you agreed to.
- **AI Workshop:** in API mode, what you ask for and the files of the widget you're making (when you point at part of it, that part's HTML and style too; with "send a screenshot" on, a picture of that part) go to **the service you chose under Settings → AI Workshop**, with your own key. What widgets keep (notes, to-dos…) and your other widgets aren't sent. When designing a theme, it's what you ask for and that theme's `theme.json` and `theme.css`. The key is kept on this PC with Windows encryption and never goes into settings, backups or logs. Free mode sends nothing: the prompt goes to the clipboard and you paste it into an AI chat yourself. With OpenRouter chosen, FullWidget also reads its public list of models (`openrouter.ai/api/v1/models`, without the key, every few hours) to list them and know which can see pictures.
- **One sentence, a whole desk:** in API mode, what you say, the widgets and themes you can use (their names, descriptions and settings), the screen's size, and what FullWidget found when it looked at your wallpaper on this PC (where it's calm or busy, where faces are, its main colours) go to the same service. The wallpaper itself only goes, made small, when the model can see pictures and "send a screenshot" is on; faces are found by Windows' own face detection, on this PC. Your widgets' settings and what they keep aren't sent. Free mode sends nothing here either.

These services receive only what the request needs (such as a city name) and the IP address any connection carries.

**Automation** doesn't connect: what its rules look at (the program in front, the time, power, media, network names) is read on this PC and never sent.
