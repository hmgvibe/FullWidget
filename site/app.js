/* FullWidget website, the lime edition: three languages; the box in the first screen that opens as you scroll; the
   AI workshop played by the scroll (each frame a function of the scroll position, so scrolling back plays it
   backwards); the section numbers and the bar that take the colour of the section under them; a real clock widget
   that wears the theme you pick; pixel numbers; the built-in widgets; the market with its permission sheet. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const ease = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const M = window.Motion;
  // "reduce motion" (or ?still, to check that version): nothing pinned, nothing moves in, everything in place
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(location.search).has("still");
  if (reduce) document.documentElement.classList.add("still");

  // ───────────────────────── languages ─────────────────────────
  // The page is written in zh-TW; these are the other two. No full stop at the end of a line, and none where a line breaks.
  const T = {
    "zh-CN": {
      title: "FullWidget 2.2 — 一句话，AI 做出你的桌面", skip: "跳到内容",
      navLabel: "页面", navWorkshop: "AI 工坊", navDesk: "桌面", navTheme: "主题", navWidgets: "组件", navMarket: "市场", navDev: "开发",
      clockLabel: "你的时间", langLabel: "语言", navDownload: "下载 2.2",
      lay1: "主题", lay2: "组件", lay3: "AI 工坊", lay4: "桌面布局",
      eyebrow: "桌面组件 · Windows 11", heroH1: "一句话<br>AI 做出你的桌面", heroSub: "时间、天气、电脑状态、待办，直接放在桌面壁纸上，免费、开源，不收集任何数据",
      ctaStore: "从 Microsoft Store 安装", ctaSee: "看它怎么做", chip: "2.2 已发布",
      wsT: "AI 工坊", demoNote: "演示画面，生成结果因模型而异",
      winName: "B站粉丝数", modeFree: "免费模式", modeApi: "API 模式", putOnDesk: "放上桌面", req: "做一个 B 站粉丝数组件，涨粉的时候闪一下",
      ai1: "写好了 4 个文件", ai2: "检查过，没有错误", ai3: "粉丝变多时，数字会闪一下", writing: "正在写 index.html…", cardHd: "B站粉丝", cardUp: "▲ 313 今天",
      panelText: "文字", panelColor: "颜色", panelSize: "字号", panelWeight: "字重", wThin: "细", wReg: "常规", wBold: "粗",
      capA1: "说出你想要的组件", capA2: "用你自己选的 AI 服务，也可以把需求免费复制给任何 AI",
      capB1: "它写好、检查好", capB2: "写好文件、检查没有错误，做好的组件就在旁边跑起来",
      capC1: "指哪，改哪", capC2: "点一下数字，就能改它的颜色、字号和字重，不用写代码",
      deskT: "一句话排桌面", ask: "帮我排一套写论文用的桌面，暗色、简洁",
      deskH: "一句话<br>排好一整套桌面", deskP: "它先看懂你的壁纸，强调色从壁纸里取，组件落在空的地方；原来的桌面存成布局，随时切回来",
      deskSees: "它会看", see1: "哪里空", see2: "哪里热闹", see3: "哪里有人脸", see4: "主要的颜色",
      deskDoes: "它会做", do1: "挑组件", do2: "排位置", do3: "配主题", do4: "存好原来的桌面",
      shareH: "看到喜欢的桌面，一键就是你的", shareP: "桌面方案把组件、它们的位置、主题和壁纸打包成一个文件，分享给朋友，或放上 FullWidget 市场",
      kWidgets: "组件", pack2: "位置", kThemes: "主题", pack4: "壁纸",
      ruleWhen: "当", ruleThen: "就", ruleOn: "正在符合",
      r1a: "Steam 在前台", r1b: "切到“游戏”方案", r2a: "晚上 10 点到早上 7 点", r2b: "换成暗色主题", r3a: "有音乐在播放", r3b: "显示“正在播放”", r4a: "接上第二个屏幕", r4b: "切到“工作”方案",
      autoH: "桌面，跟着你在做的事变", autoP: "打开游戏就换成游戏的方案，晚上换暗色主题，放音乐时才出现“正在播放”；规则你自己定，全在这台电脑上判断，不联网",
      glanceP: "一瞥：所有组件浮到最上面，看一眼，再按一次就回去",
      themeT: "主题", themeMeta: "强调色、底色、圆角、字体，一次换掉全部组件",
      thInstrument: "量被画出来", thInstrumentP: "烟熏石墨玻璃卡片，数字画成看得见的量", thInstrumentCard: "半透明的石墨色", thInstrumentAccent: "薄荷绿",
      thPaper: "书桌上的纸", thPaperP: "米白纸卡、墨色字与朱红印章色", thPaperCard: "米白的纸，小圆角", thPaperAccent: "朱红",
      thType: "玻璃上的字", thTypeP: "没有卡片，超大细体数字直接浮在壁纸上", thTypeCard: "没有", thTypeAccent: "跟着 Windows",
      thDusk: "黄昏・自己做的", thDuskP: "在 AI 工坊说一句想要的样子，或在手搓工坊自己写，从零设计一套主题，存起来也能分享出去", thDuskCard: "紫色，大圆角", thDuskAccent: "粉红",
      rowCard: "卡片", rowAccent: "强调色", themeTip: "这个时钟是真的组件，选一个主题试试", clockTitle: "时钟",
      builtT: "内置组件", builtB: "个组件，装好就有", builtP: "时钟、天气、日历、待办、番茄钟、系统监控……三套主题随你换", catLabel: "分类", themeLabel: "主题",
      factsT: "一些数字", factsNote: "FullWidget 免费、开源，不要账号，没有广告，也没有统计",
      f1u: "个组件", f1: "装好就有：时间、天气、效率、系统、资讯、媒体", f1s: "看全部组件",
      f2u: "条", f2: "FullWidget 收集的数据：没有账号、没有广告、没有统计", f2s: "隐私说明 ↗",
      f3u: "件", f3: "FullWidget 市场上的组件、插件、桌面方案和主题，全部开源", f3s: "打开 FullWidget 市场 ↗",
      f4u: "种语言", f4: "界面和组件都有繁體中文、简体中文和 English",
      f5: "开源许可，所有代码都在 GitHub 上，谁都能看、能改", f5s: "GitHub ↗", factsQ: "你的桌面，想变成什么样",
      devT: "自己做组件", codeLabel: "时钟组件的文件", pin1: "名字、大小、权限、设置项", pin2: "画面和逻辑，就是网页",
      devH: "一个组件<br>就是一个小网页", devP: "控制中心的手搓工坊左边写、中间马上跑起来；插件可以用任何语言写，把电脑上的数据接进来；开发文档和主题制作指南，都可以整份交给 AI",
      devWidget: "组件开发指南", devPlugin: "插件开发指南", devTheme: "主题制作指南",
      marketT: "FullWidget 市场", marketSub: "别人做好的，全部开源", marketP: "组件、插件、桌面方案和主题，挑一个，按“安装”看看", marketLink: "打开 FullWidget 市场",
      mkName: "FullWidget 市场", mkKinds: "种类", kPlugins: "插件", kDesks: "桌面方案",
      permWants: "它要：", permCancel: "取消", permInstall: "安装并放到桌面",
      permH: "装之前<br>先告诉你它要做什么", permP: "每个组件都写明它要用的权限，你同意了才会装上；市场上的东西都开源，谁都能看代码",
      faqT: "常见问题",
      q1: "要付钱吗？", a1: "不用，FullWidget 免费、开源；AI 工坊用的是你自己选的 AI 服务，要不要钱看那个服务，也可以用免费模式，把需求复制给任何 AI",
      q2: "会收集我的数据吗？", a2: "不会，没有账号、没有广告、没有统计；用 API 模式时，你写的需求和正在做的那个组件会送到你自己选的 AI 服务，其他组件和它们保存的内容都不送", valuesLink: "隐私说明 ↗",
      q3: "AI 一定要有 key 吗？", a3: "不用，免费模式什么都不送：提示词放进剪贴板，由你自己贴到 AI 聊天里；API 模式才要 key，它用 Windows 的加密存在这台电脑上，不进设置文件、备份和日志",
      q4: "Windows 10 能用吗？", a4: "FullWidget 是为 Windows 11 做的，Windows 10 没有测试过；它还要 Microsoft Edge WebView2 Runtime，Windows 11 已内置",
      q5: "从 1.x 更新，设置会不见吗？", a5: "不会，更新后第一次打开，会先把旧设置备份一份再转换；原本的组件、设置和布局方案都保留",
      q6: "打开 zip 版时，Windows 说“已保护你的电脑”", a6: "点“更多信息”，再点“仍要运行”；从 Microsoft Store 安装就不会看到这个提示",
      q7: "控制中心可以换颜色吗？", a7: "可以，在“设置 → 常规 → 主题色”挑 9 个现成的颜色、跟随 Windows，或自己选；控制中心、两个工坊和菜单一起换，桌面上的组件还是跟着自己的主题",
      dlT: "下载 2.2", dlVer: "版本", dlSys: "系统", dlSysV: "Windows 11 · 64 位", dlPrice: "价格", dlFree: "免费", dlCode: "源代码",
      dlRec: "推荐", dlStoreP: "自动更新，装好就能用", mobileNote: "FullWidget 是 Windows 电脑软件，复制链接，到电脑上打开", copyLink: "复制链接",
      dlOr: "或者下载 zip", dlFull: "免安装版 zip", dlFullNote: "解压就能用，可以放U盘", dlSlim: "精简版 zip", dlSlimNote: "要先装 .NET 9 桌面运行时", dlAll: "2.2 的更新说明",
      dlSS: "zip 版第一次打开时，Windows 可能提示“Windows 已保护你的电脑”：点“更多信息”，再点“仍要运行”",
      ftMarket: "市场", ftLicense: "许可", ftPages: "页面", ftDev: "开发文档", ftGet: "下载",
      footNote: "© 2026 hmgvibe ·“FullWidget”名称和标志不在开源许可范围内", footPrivacy: "隐私",
    },
    en: {
      title: "FullWidget 2.2 — Say it, and AI builds your desktop", skip: "Skip to content",
      navLabel: "Page", navWorkshop: "AI Workshop", navDesk: "Desks", navTheme: "Themes", navWidgets: "Widgets", navMarket: "Market", navDev: "Build",
      clockLabel: "Your time", langLabel: "Language", navDownload: "Get 2.2",
      lay1: "Themes", lay2: "Widgets", lay3: "AI Workshop", lay4: "Desk layouts",
      eyebrow: "Desktop widgets · Windows 11", heroH1: "Say it, and AI<br>builds your desktop", heroSub: "Clocks, weather, PC stats and to-dos, right on your wallpaper; free, open source, and it collects nothing",
      ctaStore: "Get it from Microsoft Store", ctaSee: "See how it works", chip: "2.2 is out",
      wsT: "AI Workshop", demoNote: "Demo; what you get depends on the model",
      winName: "Bilibili followers", modeFree: "Free", modeApi: "API", putOnDesk: "Put on desktop", req: "Make a Bilibili follower counter that flashes when it goes up",
      ai1: "Wrote 4 files", ai2: "Checked, no errors", ai3: "The number flashes when it goes up", writing: "Writing index.html…", cardHd: "Followers", cardUp: "▲ 313 today",
      panelText: "Text", panelColor: "Colour", panelSize: "Size", panelWeight: "Weight", wThin: "Light", wReg: "Regular", wBold: "Bold",
      capA1: "Say what widget you want", capA2: "With the AI service you choose, or copy the request to any AI for free",
      capB1: "It writes it and checks it", capB2: "The files are written and checked, and the widget runs right there",
      capC1: "Point at it, change it", capC2: "Click the number to change its colour, size and weight, no code needed",
      deskT: "One-line desks", ask: "A desktop for writing my thesis, dark and simple",
      deskH: "One sentence<br>a whole desktop", deskP: "It reads your wallpaper first and takes an accent colour from it; widgets go in the empty places, and your old desktop is kept as a layout to switch back to",
      deskSees: "It looks at", see1: "Empty space", see2: "Busy parts", see3: "Faces", see4: "Main colours",
      deskDoes: "It does", do1: "Picks widgets", do2: "Places them", do3: "Matches a theme", do4: "Keeps your old desk",
      shareH: "See a desktop you like? One click, it's yours", shareP: "A desktop plan packs the widgets, where they sit, the theme and the wallpaper into one file, to send to a friend or put on the FullWidget Market",
      kWidgets: "Widgets", pack2: "Places", kThemes: "Themes", pack4: "Wallpaper",
      ruleWhen: "When", ruleThen: "then", ruleOn: "Holds now",
      r1a: "Steam is in front", r1b: "switch to the Gaming layout", r2a: "it's 22:00 to 07:00", r2b: "use a dark theme", r3a: "music is playing", r3b: "show Now playing", r4a: "a second screen is plugged in", r4b: "switch to the Work layout",
      autoH: "A desktop that follows what you do", autoP: "A game in front brings up your gaming layout, night brings a dark theme, and Now playing shows only while music plays; you set the rules, and it's all worked out on your PC, offline",
      glanceP: "Glance: every widget comes to the top for a look; press again and they go back",
      themeT: "Themes", themeMeta: "Accent, background, corners and font, for every widget at once",
      thInstrument: "Instrument", thInstrumentP: "Smoked graphite glass cards, with numbers drawn as amounts you can see", thInstrumentCard: "See-through graphite", thInstrumentAccent: "Mint",
      thPaper: "Paper", thPaperP: "Off-white paper cards, ink-coloured type and a vermilion seal red", thPaperCard: "Off-white paper, small corners", thPaperAccent: "Vermilion",
      thType: "Type", thTypeP: "No cards: big, thin numbers float right on the wallpaper", thTypeCard: "None", thTypeAccent: "From Windows",
      thDusk: "Dusk · your own", thDuskP: "Describe it in the AI Workshop or write it in the Workbench: a theme of your own from scratch, to keep and to share", thDuskCard: "Purple, big corners", thDuskAccent: "Pink",
      rowCard: "Card", rowAccent: "Accent", themeTip: "This clock is the real widget; pick a theme to try it", clockTitle: "Clock",
      builtT: "Built-in widgets", builtB: "widgets, ready when you install", builtP: "Clocks, weather, calendar, to-dos, a focus timer, system monitors… in three themes", catLabel: "Category", themeLabel: "Theme",
      factsT: "In numbers", factsNote: "FullWidget is free and open source, with no account, no ads and no analytics",
      f1u: "widgets", f1: "Ready when you install: time, weather, productivity, system, info and media", f1s: "See them all",
      f2u: "", f2: "Pieces of your data FullWidget collects; no account, no ads, no analytics", f2s: "Privacy ↗",
      f3u: "items", f3: "Widgets, plugins, desktop plans and themes on the FullWidget Market, all open source", f3s: "Open the FullWidget Market ↗",
      f4u: "languages", f4: "The app and its widgets speak 繁體中文, 简体中文 and English",
      f5: "Open-source licence; all the code is on GitHub for anyone to read and change", f5s: "GitHub ↗", factsQ: "What do you want your desktop to be",
      devT: "Make your own", codeLabel: "The clock widget's files", pin1: "Name, size, permissions, settings", pin2: "Look and logic, just a web page",
      devH: "A widget is<br>a small web page", devP: "Write it on the left of the Control Center's Workbench and it runs in the middle as you type; plugins can be written in any language and bring in data from your PC; hand a whole guide to an AI and it can write one for you",
      devWidget: "Widget guide", devPlugin: "Plugin guide", devTheme: "Theme guide",
      marketT: "FullWidget Market", marketSub: "Made by others, all open source", marketP: "Widgets, plugins, desktop plans and themes; pick one and press Install", marketLink: "Open the FullWidget Market",
      mkName: "FullWidget Market", mkKinds: "Kind", kPlugins: "Plugins", kDesks: "Desktop plans",
      permWants: "It wants to:", permCancel: "Cancel", permInstall: "Install and put on desktop",
      permH: "Before it installs<br>it tells you what it will do", permP: "Every widget lists the permissions it uses and installs only when you agree; everything on the market is open source, so anyone can read the code",
      faqT: "Questions",
      q1: "Does it cost anything?", a1: "No, FullWidget is free and open source; the AI Workshop uses the AI service you choose, so any cost is that service's, or use Free mode and copy the request to any AI",
      q2: "Does it collect my data?", a2: "No: no account, no ads, no analytics; in API mode, your request and the widget you're making go to the AI service you chose, and nothing else, not your other widgets or what they keep", valuesLink: "Privacy ↗",
      q3: "Do I need an AI key?", a3: "No; Free mode sends nothing: the prompt goes to your clipboard for you to paste into any AI chat; only API mode needs a key, kept on this PC with Windows encryption and never in settings files, backups or logs",
      q4: "Does it work on Windows 10?", a4: "FullWidget is made for Windows 11 and hasn't been tested on Windows 10; it also needs the Microsoft Edge WebView2 Runtime, which Windows 11 has built in",
      q5: "Will updating from 1.x lose my settings?", a5: "No; the first time it opens after the update, it backs up your old settings before converting them, and your widgets, settings and layouts stay",
      q6: "Windows says it protected my PC when I open the zip", a6: "Click More info, then Run anyway; installing from Microsoft Store avoids this",
      q7: "Can the Control Center be another colour?", a7: "Yes: in Settings → General → Accent colour, pick one of nine colours, follow Windows, or choose your own; the Control Center, both workshops and the menus change together, and widgets on the desktop keep their theme's",
      dlT: "Get 2.2", dlVer: "Version", dlSys: "System", dlSysV: "Windows 11 · 64-bit", dlPrice: "Price", dlFree: "Free", dlCode: "Source",
      dlRec: "Recommended", dlStoreP: "Updates itself, ready once installed", mobileNote: "FullWidget is for Windows PCs; copy the link and open it on your computer", copyLink: "Copy link",
      dlOr: "Or get a zip", dlFull: "Portable zip", dlFullNote: "Unzip and run, even from a USB stick", dlSlim: "Slim zip", dlSlimNote: "Needs the .NET 9 Desktop Runtime", dlAll: "What's new in 2.2",
      dlSS: "The first time you open the zip version, Windows may say \"Windows protected your PC\": click More info, then Run anyway",
      ftMarket: "Market", ftLicense: "Licence", ftPages: "Pages", ftDev: "Docs", ftGet: "Download",
      footNote: "© 2026 hmgvibe · The FullWidget name and logo aren't covered by the open-source licence", footPrivacy: "Privacy",
    },
  };
  // words only this script puts on the page, in all three languages
  const J = {
    "zh-TW": { empty: "空", busy: "熱鬧", palLabel: "從桌布取色", deskDate: "2026/11/3", apply: "套用", thStep: (n) => `主題 ${n} / 4`,
      plans: [["黃昏工作台", "3 個組件・附桌布"], ["晴天書桌", "2 個組件・附桌布"], ["沙丘", "2 個組件・附桌布"]],
      install: "安裝", fromMarket: "來自 FullWidget 市場", deskN: (n) => `${n} 個組件，附桌布`,
      mkAll: (k, n) => `市場上共 ${n} 個${{ widgets: "組件", plugins: "插件", desks: "桌面方案", themes: "主題" }[k]} ↗`,
      noPerm: "它不需要任何權限：只顯示自己的內容，不能連網，也讀不到你電腦上的資訊", pluginNote: "FullWidget 官方插件，裝好以後，組件就能用它提供的資料",
      themeNote: "主題只改外觀，不需要任何權限", deskNote: "套用之前，你原來的桌面會存成佈局，隨時切回來",
      mkToast: "這是官網上的示範；裝好 FullWidget，在控制中心的 FullWidget 市場裏就能裝它",
      perm: { notify: "顯示通知", system: "讀取系統資訊", launch: "打開程式和檔案", open: "打開網址", plugin: (n) => `使用官方插件「${n}」`, host: (h) => `連到 ${h}`, sub: (h) => `連到 ${h} 和它的子網域` },
      showAll: (n) => `顯示全部 ${n} 個`, showLess: "收起", copied: "已複製：", copyFail: "沒能複製，請手動複製：", all: "全部", codeNote: "節錄自內建的時鐘組件",
      cats: { time: "時間", weather: "天氣", productivity: "效率", system: "系統", info: "資訊", media: "媒體" } },
    "zh-CN": { empty: "空", busy: "热闹", palLabel: "从壁纸取色", deskDate: "2026/11/3", apply: "套用", thStep: (n) => `主题 ${n} / 4`,
      plans: [["黄昏工作台", "3 个组件・附壁纸"], ["晴天书桌", "2 个组件・附壁纸"], ["沙丘", "2 个组件・附壁纸"]],
      install: "安装", fromMarket: "来自 FullWidget 市场", deskN: (n) => `${n} 个组件，附壁纸`,
      mkAll: (k, n) => `市场上共 ${n} 个${{ widgets: "组件", plugins: "插件", desks: "桌面方案", themes: "主题" }[k]} ↗`,
      noPerm: "它不需要任何权限：只显示自己的内容，不能联网，也读不到你电脑上的信息", pluginNote: "FullWidget 官方插件，装好以后，组件就能用它提供的数据",
      themeNote: "主题只改外观，不需要任何权限", deskNote: "套用之前，你原来的桌面会存成布局，随时切回来",
      mkToast: "这是官网上的演示；装好 FullWidget，在控制中心的 FullWidget 市场里就能装它",
      perm: { notify: "显示通知", system: "读取系统信息", launch: "打开程序和文件", open: "打开网址", plugin: (n) => `使用官方插件「${n}」`, host: (h) => `连到 ${h}`, sub: (h) => `连到 ${h} 和它的子域名` },
      showAll: (n) => `显示全部 ${n} 个`, showLess: "收起", copied: "已复制：", copyFail: "没能复制，请手动复制：", all: "全部", codeNote: "节选自内置的时钟组件",
      cats: { time: "时间", weather: "天气", productivity: "效率", system: "系统", info: "资讯", media: "媒体" } },
    en: { empty: "Empty", busy: "Busy", palLabel: "Colours from the wallpaper", deskDate: "11/3/2026", apply: "Apply", thStep: (n) => `Theme ${n} / 4`,
      plans: [["Dusk desk", "3 widgets · wallpaper"], ["Sunny desk", "2 widgets · wallpaper"], ["Dunes", "2 widgets · wallpaper"]],
      install: "Install", fromMarket: "from the FullWidget Market", deskN: (n) => `${n} widgets and a wallpaper`,
      mkAll: (k, n) => `All ${n} ${{ widgets: "widgets", plugins: "plugins", desks: n === 1 ? "desktop plan" : "desktop plans", themes: "themes" }[k]} on the market ↗`,
      noPerm: "It needs no permissions: it only shows its own content, can't go online and can't read anything on your PC", pluginNote: "An official FullWidget plugin; once it's installed, widgets can use the data it provides",
      themeNote: "A theme only changes how things look, so it needs no permissions", deskNote: "Before it's applied, your desktop is saved as a layout you can switch back to",
      mkToast: "This is a demo on the website; get FullWidget and install it from the FullWidget Market in the Control Center",
      perm: { notify: "Show notifications", system: "Read system info", launch: "Open programs and files", open: "Open links", plugin: (n) => `Use the official plugin "${n}"`, host: (h) => `Connect to ${h}`, sub: (h) => `Connect to ${h} and its subdomains` },
      showAll: (n) => `Show all ${n}`, showLess: "Show fewer", copied: "Copied: ", copyFail: "Couldn't copy; here's the link: ", all: "All", codeNote: "From the built-in clock widget, shortened",
      cats: { time: "Time", weather: "Weather", productivity: "Productivity", system: "System", info: "Info", media: "Media" } },
  };
  const BAND = {
    "zh-TW": ["AI 工坊", "一句話排桌面", "主題", "市場", "自動切換", "組件", "開源"],
    "zh-CN": ["AI 工坊", "一句话排桌面", "主题", "市场", "自动切换", "组件", "开源"],
    en: ["AI Workshop", "One-line desks", "Themes", "Market", "Auto switch", "Widgets", "Open source"],
  };
  const supported = ["zh-TW", "zh-CN", "en"];
  function pickLang() {
    const asked = new URLSearchParams(location.search).get("lang");
    if (supported.includes(asked)) return asked;
    try { const saved = localStorage.getItem("fw-lang"); if (supported.includes(saved)) return saved; } catch { /* storage blocked */ }
    for (const l of navigator.languages || [navigator.language]) {
      const x = (l || "").toLowerCase();
      if (/^zh-(cn|sg|hans)/.test(x)) return "zh-CN";
      if (x.startsWith("zh")) return "zh-TW";
      if (x.startsWith("en")) return "en";
    }
    return "zh-TW";
  }
  let lang = pickLang();
  const orig = { title: document.title };
  for (const el of $$("[data-t]")) orig[el.dataset.t] = el.textContent;
  for (const el of $$("[data-t-html]")) orig[el.dataset.tHtml] = el.innerHTML;
  for (const el of $$("[data-t-aria]")) orig[el.dataset.tAria] = el.getAttribute("aria-label");
  for (const el of $$("[data-t-title]")) orig[el.dataset.tTitle] = el.getAttribute("title");
  const tr = (key) => (lang === "zh-TW" ? orig[key] : T[lang][key] ?? orig[key]) ?? "";
  const j = (key) => J[lang][key];
  const GUIDES = { widget: { "zh-TW": "組件開發指南.md", "zh-CN": "组件开发指南.md", en: "widget-guide.en.md" }, plugin: { "zh-TW": "插件開發指南.md", "zh-CN": "插件开发指南.md", en: "plugin-guide.en.md" },
    theme: { "zh-TW": "主題製作指南.md", "zh-CN": "主题制作指南.md", en: "theme-guide.en.md" } };
  const pic = (folder, theme) => `assets/widgets/${folder}/${theme}.${lang}.webp`;
  const langHooks = [];

  function applyLang() {
    document.documentElement.lang = lang === "zh-TW" ? "zh-Hant" : lang === "zh-CN" ? "zh-CN" : "en";
    document.title = tr("title");
    for (const el of $$("[data-t]")) el.textContent = tr(el.dataset.t);
    for (const el of $$("[data-t-html]")) el.innerHTML = tr(el.dataset.tHtml);
    for (const el of $$("[data-t-aria]")) el.setAttribute("aria-label", tr(el.dataset.tAria));
    for (const el of $$("[data-t-title]")) el.setAttribute("title", tr(el.dataset.tTitle));
    for (const a of $$("[data-guide]")) a.href = a.href.replace(/docs\/.*$/, "docs/" + GUIDES[a.dataset.guide][lang]);
    for (const b of $$(".langs button")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
    for (const img of $$("img[data-pic]")) img.src = pic(img.dataset.pic, img.dataset.theme);
    for (const el of $$("[data-j]")) el.textContent = j(el.dataset.j);
    if (new URLSearchParams(location.search).has("lang")) { const c = $('link[rel="canonical"]'); if (c) c.href = `${location.origin}${location.pathname}?lang=${lang}`; }
    langHooks.forEach((f) => f());
  }
  for (const b of $$(".langs button")) b.addEventListener("click", () => {
    if (b.dataset.lang === lang) return;
    lang = b.dataset.lang;
    try { localStorage.setItem("fw-lang", lang); } catch { /* storage blocked */ }
    applyLang();
  });

  // ───────────────────────── the visitor's own time, in the bar and the footer ─────────────────────────
  const clocksEl = $$(".clock");
  function tick() {
    const s = new Date().toLocaleTimeString(lang === "en" ? "en-US" : lang, { hour: "2-digit", minute: "2-digit", hour12: lang === "en" });
    clocksEl.forEach((c) => { c.textContent = s; });
  }
  langHooks.push(tick);
  setInterval(tick, 5000);

  // ───────────────────────── the lime band ─────────────────────────
  const bandTrack = $(".band-track");
  function drawBand() {
    const one = BAND[lang].map((w) => `<span>${w}<svg><use href="#i-star"/></svg></span>`).join("");
    bandTrack.innerHTML = one + one;
  }
  langHooks.push(drawBand);

  // ───────────────────────── pixel numbers: 5 × 7 dots a digit ─────────────────────────
  const GLYPH = {
    0: "01110100011000110001100011000101110", 1: "00100011000010000100001000010001110", 2: "01110100010000100010001000100011111",
    3: "11111000100010000010000011000101110", 4: "00010001100101010010111110001000010", 5: "11111100001111000001000011000101110",
    6: "00110010001000011110100011000101110", 7: "11111000010001000100010000100001000", 8: "01110100011000101110100011000101110",
    9: "01110100011000101111000010001001100",
  };
  function pixSVG(str) {
    const chars = String(str).split(""), w = chars.length * 6 - 1;
    let dots = "";
    chars.forEach((ch, n) => {
      const g = GLYPH[ch];
      if (!g) return;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) {
        const on = g[r * 5 + c] === "1";
        dots += on ? `<circle cx="${n * 6 + c + 0.5}" cy="${r + 0.5}" r=".43"/>` : `<circle cx="${n * 6 + c + 0.5}" cy="${r + 0.5}" r=".17" opacity=".22"/>`;
      }
    });
    return `<svg viewBox="0 0 ${w} 7" width="${w * 10}" height="70" style="aspect-ratio:${w}/7" aria-hidden="true">${dots}</svg>`;
  }
  const pixTarget = new Map(); // a number's element → the value it counts up to
  function setPix(el, value) {
    el.innerHTML = pixSVG(value);
    if (el.classList.contains("pix-w")) { el.setAttribute("role", "img"); el.setAttribute("aria-label", String(value)); }
  }
  for (const el of $$("[data-pix]")) { pixTarget.set(el, el.dataset.pix); setPix(el, el.dataset.pix); }
  const countTo = (el, n) => { pixTarget.set(el, String(n)); if (!el.dataset.counting) setPix(el, n); };

  // ───────────────────────── the section numbers, the bar, and the colour of what's under them ─────────────────────────
  const rail = $(".rail"), secs = $$("[data-rail]"), toned = $$("[data-tone]");
  rail.innerHTML = secs.map((s, i) => `<a href="#${s.id}" tabindex="-1">${String(i + 1).padStart(2, "0")}</a>`).join("");
  const railLinks = $$("a", rail), bar = $(".progress i"), root = document.documentElement;
  const toneAt = (y) => { for (const s of toned) { const r = s.getBoundingClientRect(); if (r.top <= y && r.bottom > y) return s.dataset.tone; } return "dark"; };
  function chrome() {
    const max = root.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? scrollY / max : 0})`;
    const mid = innerHeight / 2;
    secs.forEach((s, i) => { const r = s.getBoundingClientRect(); railLinks[i].classList.toggle("on", r.top <= mid && r.bottom > mid); });
    const top = toneAt(30), md = toneAt(mid);
    if (root.dataset.top !== top) root.dataset.top = top;
    if (root.dataset.mid !== md) root.dataset.mid = md;
    root.toggleAttribute("data-attop", scrollY < 8);
  }

  // ───────────────────────── 01 the box ─────────────────────────
  // Rig units: the box is 400 × 400 and 270 tall; each slab's centre on the y axis, closed.
  const BW = 400, BD = 400, PERS = 1700;
  const HS = [56, 60, 88, 66];
  const Y0 = []; { let y = -HS.reduce((a, b) => a + b) / 2; for (const h of HS) { Y0.push(y + h / 2); y += h; } }
  const intro = $(".intro"), stage = $(".intro .stage"), obj = $(".intro .obj");
  const miniObj = obj.cloneNode(true); // the small one in the download card, before this one gets its inline styles
  const cam = $(".cam", obj), rig = $(".rig", obj), slabs = $$(".slab", obj), labels = $$(".labels li"), halo = $(".halo");
  const wmL = $(".wm-l"), wmR = $(".wm-r"), slot = $(".slot"), heroCopy = $(".hero-copy"), chip = $(".intro .chip"), outro = $(".outro");

  // where a point of the rig lands on the screen (before the box's own scale), for rotateX(rx) rotateY(ry) and the perspective
  function proj(x, y, z, rx, ry) {
    const a = (ry * Math.PI) / 180, b = (rx * Math.PI) / 180;
    const x1 = x * Math.cos(a) + z * Math.sin(a), z1 = -x * Math.sin(a) + z * Math.cos(a);
    const y2 = y * Math.cos(b) - z1 * Math.sin(b), z2 = y * Math.sin(b) + z1 * Math.cos(b);
    const s = PERS / (PERS - z2);
    return [x1 * s, y2 * s];
  }
  // the box's outline on the screen, for a tilt and a gap between the slabs
  function bounds(rx, ry, gap) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    HS.forEach((h, i) => {
      const yc = Y0[i] + (i - 1.5) * gap;
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
        const [px, py] = proj((sx * BW) / 2, yc + (sy * h) / 2, (sz * BD) / 2, rx, ry);
        x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
      }
    });
    return { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
  }

  const RX0 = -17, RX1 = -15, RX2 = -30, RX3 = -38, GAP = 74;
  let L = null;
  function measureIntro() {
    const s = stage.getBoundingClientRect(), r = slot.getBoundingClientRect();
    const vw = s.width, vh = s.height, narrow = vw < 700;
    const b0 = bounds(RX0, 0, 0), b1 = bounds(RX1, 0, GAP);
    // the shut box fills the gap in the name; open, it takes most of the height, a little left of the middle
    const k0 = r.width / b0.w;
    const k1 = Math.min(narrow ? 0.62 : 1.25, (vh * 0.64) / b1.h, (vw * (narrow ? 0.5 : 0.34)) / b1.w);
    L = { vw, vh, narrow, k0, k1, k3: k1 * 0.72,
      x0: r.left - s.left + r.width / 2, y0: r.top - s.top + r.height / 2, x1: vw * (narrow ? 0.36 : 0.43), y1: vh * 0.53, x3: vw / 2, y3: vh * 0.12 };
  }

  function renderIntro(p) {
    if (!L) return;
    const a = ease(clamp(p / 0.16)); // the name parts, the box comes to the middle
    const b = ease(clamp((p - 0.16) / 0.26)); // the slabs part
    const c = ease(clamp((p - 0.56) / 0.16)); // and close again
    const d = ease(clamp((p - 0.72) / 0.28)); // the box rises, the sentence comes
    const gap = GAP * (b - c);
    let rx = lerp(RX0, RX1, a); rx = lerp(rx, RX2, c); rx = lerp(rx, RX3, d);
    const ry = Math.sin(p * Math.PI * 2) * 4 * a * (1 - d); // a slow turn while it is open, so it reads as solid
    const k = lerp(lerp(L.k0, L.k1, a), L.k3, d);
    const bb = bounds(rx, ry, gap);
    const cx = lerp(lerp(L.x0, L.x1, a), L.x3, d), cy = lerp(lerp(L.y0, L.y1, a), L.y3, d);
    // the box's element is its outline, so the reflection under it starts at its foot
    const ox = cx - bb.cx * k, oy = cy - bb.cy * k;
    obj.style.transform = `translate(${ox + bb.x0 * k}px, ${oy + bb.y0 * k}px) scale(${k})`;
    obj.style.width = `${bb.w}px`; obj.style.height = `${bb.h}px`;
    cam.style.transform = `translate(${-bb.x0}px, ${-bb.y0}px)`;
    rig.style.transform = `rotateX(${rx}deg) rotateY(${ry}deg)`;
    slabs.forEach((s, i) => { s.style.transform = `translateY(${Y0[i] + (i - 1.5) * gap}px)`; });
    halo.style.transform = `translate(${cx}px, ${cy + 30}px) scale(${lerp(0.8, 1.05, a) * lerp(1, 1.25, d)})`;
    halo.style.opacity = lerp(0.85, 1, a);
    obj.classList.toggle("high", d > 0.25); // up at the top, the box has no floor to mirror it

    wmL.style.transform = `translateX(${-a * 18}vw)`; wmR.style.transform = `translateX(${a * 18}vw)`;
    wmL.style.opacity = wmR.style.opacity = clamp(1 - a * 1.6);
    heroCopy.style.transform = `translateY(${a * 60}px)`; heroCopy.style.opacity = clamp(1 - a * 1.8);
    heroCopy.style.visibility = a < 0.98 ? "" : "hidden";
    chip.style.opacity = clamp(1 - a * 2);

    // the labels: each comes in as its slab moves away, beside the right edge of the slab's front
    const lx = ox + bb.x1 * k + (L.narrow ? 12 : 44);
    labels.forEach((el, i) => {
      const [, py] = proj(BW / 2, Y0[i] + (i - 1.5) * gap, BD / 2, rx, ry);
      const o = clamp((b - i * 0.14) / 0.42) * clamp(1 - c * 2.2);
      el.style.opacity = o;
      el.style.transform = `translate(${lx + (1 - o) * 24}px, ${oy + py * k}px) translateY(-50%)`;
    });

    const o = clamp((d - 0.35) / 0.5);
    outro.style.opacity = o;
    outro.style.transform = `translateY(${(1 - o) * 50}px)`;
    outro.classList.toggle("on", o > 0.6);
    outro.style.visibility = o > 0.01 ? "" : "hidden";
  }

  // the small box in the download card: a little open, turning slowly (CSS turns it)
  const mini = $(".mini");
  mini.append(miniObj);
  const MGAP = 22;
  $$(".slab", miniObj).forEach((s, i) => { s.style.transform = `translateY(${Y0[i] + (i - 1.5) * MGAP}px)`; });
  function placeMini() {
    const bb = bounds(-24, 0, MGAP), k = (mini.clientHeight * 0.74) / bb.h;
    const left = (mini.clientWidth - bb.w * k) / 2, top = (mini.clientHeight - bb.h * k) / 2 - 12;
    Object.assign(miniObj.style, { transform: `translate(${left}px, ${top}px) scale(${k})`, width: `${bb.w}px`, height: `${bb.h}px` });
    $(".cam", miniObj).style.transform = `translate(${-bb.x0}px, ${-bb.y0}px)`;
  }

  // ───────────────────────── 02 the workshop: one widget in three steps ─────────────────────────
  const works = $(".works"), wsStage = $(".works-stage"), wsHd = $(".works-hd"), wsFt = $(".works-ft"), ghost = $(".ghost");
  const win = $("#win"), winIn = $(".win-in", win), caps = $$(".cap"), dots = $$(".dots i");
  const status = $(".w-status"), me = $(".me"), aiLines = $$(".ai li"), card = $(".card"), skel = $(".c-skel"), cardParts = [$(".c-hd"), $(".c-num"), $(".c-up"), $(".c-spark")];
  const pick = $(".pick"), side = $(".w-side"), chat = $(".w-chat"), wStage = $(".w-stage"), sws = $$(".w-side .sw i"), slU = $(".slider u"), slB = $(".slider b"), sizeVal = $("#size-val");
  const odo = $("#odo");
  odo.innerHTML = Array.from("128,406").map((ch) => (ch === "," ? "<span>,</span>" : `<span class="dg"><span class="col">${"01234567890".split("").join("<br>")}</span></span>`)).join("");
  const cols = $$(".col", odo), dgs = $$(".dg", odo);
  // when things happen, as a share of the section's pinned scroll
  const AT = { caps: [[0, 0.34], [0.34, 0.62], [0.62, Infinity]], write: 0.04, card: 0.2, ai: 0.215, roll: [0.23, 0.1], plus: 0.36,
    pick: 0.64, panel: [0.66, 0.06], pink: 0.76, size: [0.8, 0.1] };
  let mobileWin = false;

  function measureWorks() {
    const sw = wsStage.clientWidth, mobile = sw < 700;
    mobileWin = mobile;
    winIn.classList.toggle("m", mobile);
    const cw = mobile ? 400 : 1120, ch = mobile ? 620 : 630;
    let s, left, top;
    if (reduce) {
      s = Math.min((sw - (mobile ? 24 : 116)) / cw, (innerHeight * 0.8) / ch, 1);
      Object.assign(win.style, { left: "", top: "" });
    } else {
      const gap = mobile ? 12 : 22;
      const y0 = wsHd.offsetTop + wsHd.offsetHeight + gap, y1 = wsFt.offsetTop - gap;
      s = Math.min((sw - (mobile ? 24 : 116)) / cw, (y1 - y0) / ch, 1);
      left = (sw - cw * s) / 2; top = y0 + Math.max(0, (y1 - y0 - ch * s) / 2);
      Object.assign(win.style, { left: `${left}px`, top: `${top}px` });
    }
    Object.assign(win.style, { width: `${cw * s}px`, height: `${ch * s}px` });
    winIn.style.transform = `scale(${s})`;
  }

  const at = (p, a, d = 0.02) => clamp((p - a) / d);
  function renderInner(p) {
    me.style.opacity = 1;
    aiLines.forEach((li, i) => { const k = at(p, AT.ai + i * 0.025); li.style.opacity = k; li.style.transform = `translateX(${-8 * (1 - k)}px)`; });
    // it writes: a shimmering outline of the widget, then the widget; the number rolls like an odometer
    const ci = at(p, AT.write), done = at(p, AT.card);
    skel.style.opacity = ci * (1 - done);
    status.style.opacity = ci * (1 - done);
    cardParts.forEach((n) => { n.style.opacity = done; });
    const N = 128406 * easeOut(at(p, ...AT.roll)), plus = at(p, AT.plus, 0.015);
    cols.forEach((col, i) => {
      const p10 = 10 ** (5 - i);
      let v = (Math.floor(N / p10) % 10) + Math.max(0, ((N % p10) / p10) * 10 - 9); // a place turns only while the ones below it roll over
      if (i === 5 && p >= AT.plus) v = 6 + plus;
      col.style.transform = `translateY(${-v}em)`;
      dgs[i].style.opacity = i === 5 || N >= p10 ? 1 : 0;
    });
    const fl = Math.sin(Math.PI * at(p, AT.plus, 0.04));
    // point at the number: the frame snaps on, the panel comes in, pink, bigger
    const pk = at(p, AT.pick, 0.015), k = easeOut(at(p, ...AT.panel));
    const pinkQ = at(p, AT.pink, 0.015), sz = lerp(0.4, 0.78, ease(at(p, ...AT.size))), sc = 1 + (sz - 0.4) * 0.55;
    const c = [lerp(238, 255, pinkQ), lerp(241, 143, pinkQ), lerp(244, 177, pinkQ)].map(Math.round);
    const num = cardParts[1];
    num.style.color = `rgb(${c})`;
    num.style.transform = `scale(${sc})`;
    num.style.filter = fl > 0.01 ? `drop-shadow(0 0 ${14 * fl}px rgba(125,226,196,${0.85 * fl}))` : "none";
    // the frame follows the number: it scales about its left middle (26, 94)
    Object.assign(pick.style, { left: "16px", top: `${94 - 32 * sc - 10}px`, width: `${num.offsetWidth * sc + 20}px`, height: `${64 * sc + 20}px` });
    pick.style.opacity = pk; pick.style.transform = `scale(${lerp(1.15, 1, pk)})`;
    sws.forEach((s, i) => s.classList.toggle("on", i === (pinkQ > 0.5 ? 2 : 0)));
    slU.style.width = `${sz * 100}%`; slB.style.left = `${sz * 100}%`;
    sizeVal.textContent = `${Math.round(64 * sc)} px`;
    if (mobileWin) {
      // the panel comes up from below; the conversation makes way, and the widget rises above the panel
      side.style.transform = `translateY(${(1 - k) * 100}%)`;
      chat.style.opacity = 1 - k;
      wStage.style.top = `${lerp(246, 56, k)}px`;
      card.style.transform = `translateY(${-150 * k}px) scale(0.82)`;
    } else {
      side.style.transform = `translateX(${(1 - k) * 100}%)`;
      chat.style.opacity = 1;
      wStage.style.top = "";
      card.style.transform = `translateX(${-150 * k}px)`;
    }
    card.style.opacity = ci;
  }
  function renderWorks(p) {
    renderInner(p);
    let now = 0;
    caps.forEach((cap, i) => {
      const [a, b] = AT.caps[i], inn = i === 0 ? 1 : at(p, a), o = inn * (1 - at(p, b - 0.02));
      cap.style.opacity = o; cap.style.transform = `translateY(${14 * (1 - inn)}px)`;
      cap.style.visibility = o > 0.01 ? "" : "hidden";
      if (p >= a) now = i;
    });
    dots.forEach((d, i) => d.classList.toggle("on", i === now));
    ghost.style.transform = `translate(calc(-50% + ${(0.5 - p) * 16}vw), -50%)`;
  }

  // ───────────────────────── the scroll drives both pinned sections ─────────────────────────
  const progressOf = (sec, st) => { const r = sec.getBoundingClientRect(), total = sec.offsetHeight - st.offsetHeight; return total > 0 ? clamp(-r.top / total) : 0; };
  let queued = false;
  function frame() {
    queued = false;
    if (!reduce) {
      const ir = intro.getBoundingClientRect();
      if (ir.bottom > -50) renderIntro(progressOf(intro, stage));
      const wr = works.getBoundingClientRect();
      if (wr.bottom > -50 && wr.top < innerHeight + 50) renderWorks(progressOf(works, wsStage));
    }
    chrome();
  }
  const askFrame = () => { if (!queued) { queued = true; requestAnimationFrame(frame); } };

  // ───────────────────────── canvases at their real size, fitted to their box ─────────────────────────
  function fitAll() {
    for (const f of $$(".fit")) f.style.setProperty("--k", f.clientWidth / Number(f.dataset.w));
    const ts = $(".theme-stage");
    if (ts) $(".t-clock").style.setProperty("--tk", Math.min(1, (ts.clientWidth * 0.72) / 570));
  }

  // ───────────────────────── 03 desks ─────────────────────────
  // the desk: the grid is drawn, the tags pop, the widgets drop in
  const tagsBox = $(".tags"), BUSY = new Set(["2,0", "2,1", "2,2", "0,2"]); // the moon and its reflection; the hill
  function drawTags() {
    tagsBox.innerHTML = "";
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const busy = BUSY.has(`${c},${r}`), b = document.createElement("b");
      b.className = busy ? "busy" : "calm"; b.textContent = j(busy ? "busy" : "empty");
      b.style.left = `${c * 400 + 16}px`; b.style.top = `${r * 225 + 14}px`;
      tagsBox.append(b);
    }
  }
  langHooks.push(drawTags);

  // desk plans to share: a hand of three. Each is a desk of its own (a wallpaper, a theme, widgets on one grid, clear of
  // the sun); the side ones show only their outer edge, so their widgets sit on that side.
  const PLANS = [
    ["1-mountain-dusk", "instrument", [["pomodoro", 16, 16, 166], ["calendar", 188, 16, 94], ["todo", 288, 16, 88]]],
    ["3-green-hills", "paper", [["weather", 16, 16, 150], ["notes", 172, 16, 106]]],
    ["5-desert", "instrument", [["sunmoon", 234, 16, 150], ["countdown", 234, 117, 150]]],
  ];
  const plansBox = $("#plans");
  plansBox.innerHTML = PLANS.map(([wp, th, ws], i) => `<div class="plan" data-i="${i}"><div class="plan-pic fit" data-w="400" data-h="225"><div class="fit-in">
      <img class="wp" src="assets/wallpapers/${wp}.jpg" alt="" loading="lazy">${ws.map(([n, x, y, w]) => `<img data-pic="${n}" data-theme="${th}" style="left:${x}px;top:${y}px;width:${w}px" alt="" loading="lazy">`).join("")}
    </div></div><div class="plan-info"><div><b data-plan="${i}-0"></b><small data-plan="${i}-1"></small></div><span class="plan-go" data-j="apply"></span></div></div>`).join("");
  const plans = $$(".plan", plansBox), POS = ["at-c", "at-l", "at-r"];
  let front = 0;
  const placePlans = () => plans.forEach((pl, i) => { pl.className = `plan ${POS[(i - front + 3) % 3]}`; });
  placePlans();
  langHooks.push(() => { for (const el of $$("[data-plan]", plansBox)) { const [i, k] = el.dataset.plan.split("-"); el.textContent = j("plans")[i][k]; } });
  // a card at the back comes to the front when you click it; while the hand is on screen, the next one comes up by itself
  plans.forEach((pl, i) => pl.addEventListener("click", () => { front = i; placePlans(); }));
  if (!reduce) {
    let timer = 0, seen = false, held = false;
    const run = () => { clearInterval(timer); if (seen && !held) timer = setInterval(() => { front = (front + 2) % 3; placePlans(); }, 3600); };
    new IntersectionObserver(([e]) => { seen = e.isIntersecting; run(); }, { threshold: 0.4 }).observe(plansBox);
    plansBox.addEventListener("pointerenter", () => { held = true; run(); });
    plansBox.addEventListener("pointerleave", () => { held = false; run(); });
  }

  // automation: one rule after another holds, as a day goes by
  const rules = $$("#rules .rule");
  if (rules.length && !reduce) {
    let on = 0, timer = 0;
    new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (e.isIntersecting) timer = setInterval(() => { on = (on + 1) % rules.length; rules.forEach((r, k) => r.classList.toggle("on", k === on)); }, 2600);
    }, { threshold: 0.3 }).observe($("#rules"));
  }

  // ───────────────────────── 04 themes: a real clock that wears the one you're on ─────────────────────────
  const THEME_ON = { instrument: "instrument", paper: "paper", type: "type",
    dusk: { id: "my.dusk", base: "instrument", appearance: { accentColor: "#ff8fb1", background: "#3b2350", backgroundOpacity: 0.78, radius: 30 } } };
  const THEME_KEY = { instrument: "thInstrument", paper: "thPaper", type: "thType", dusk: "thDusk" };
  const clocks = {};
  let themeNow = "instrument";
  // the clocks show the launch film's moment, 9:41 on 3 November 2026, and keep ticking from there
  const FIXED_NOW = '<script>(function(){var R=Date,o=new R(2026,10,3,9,41,0).getTime()-R.now();function D(){return arguments.length?new (Function.prototype.bind.apply(R,[null].concat([].slice.call(arguments))))():new R(R.now()+o);}D.now=function(){return R.now()+o};D.parse=R.parse;D.UTC=R.UTC;D.prototype=R.prototype;window.Date=D;})();<\/script>';
  const scheme = () => { $("#theme-clock").style.colorScheme = themeNow === "paper" ? "light" : ""; };
  async function mountClocks() {
    if (!window.FWHost) return;
    scheme();
    try {
      clocks.desk = await FWHost.mount($("#desk-clock"), { folder: "clock", locale: lang, size: { width: 300, height: 150 }, head: FIXED_NOW, settings: { showSeconds: false },
        theme: { id: "night", base: "instrument", appearance: { accentColor: "#9db8ff" } } });
      clocks.theme = await FWHost.mount($("#theme-clock"), { folder: "clock", locale: lang, head: FIXED_NOW, size: { width: 300, height: 150 }, theme: THEME_ON[themeNow] });
    } catch (e) { console.warn("the live clock could not start", e); }
  }
  langHooks.push(() => { if (clocks.theme) mountClocks(); });

  const steps = $$("#theme-steps .step"), trackU = $(".track u"), trackI = $$(".track i"), thStep = $("#th-step"), thName = $("#th-name");
  const flip = $(".t-flip");
  let flipping = 0;
  function themeLabels() {
    const i = steps.findIndex((s) => s.dataset.theme === themeNow);
    thStep.textContent = j("thStep")(i + 1);
    thName.textContent = tr(THEME_KEY[themeNow]);
  }
  langHooks.push(themeLabels);
  function setTheme(name, first) {
    if (name === themeNow && !first) return;
    themeNow = name;
    const i = steps.findIndex((s) => s.dataset.theme === name);
    steps.forEach((s, k) => { s.classList.toggle("on", k === i); $("button", s).setAttribute("aria-pressed", String(k === i)); });
    trackU.style.width = `calc(${(i / 3) * 100}% - ${(i / 3) * 12 - 6}px)`;
    trackI.forEach((d, k) => { d.classList.toggle("done", k < i); d.classList.toggle("on", k === i); });
    themeLabels();
    if (first) return;
    const apply = () => {
      scheme();
      $("#theme-wp").src = `assets/wallpapers/${themeNow === "dusk" ? "1-mountain-dusk" : "6-snow-peak"}.jpg`;
      if (clocks.theme) clocks.theme.setTheme(THEME_ON[themeNow]);
    };
    if (!M || reduce) { apply(); return; }
    const run = ++flipping;
    M.animate(flip, { rotateY: [0, 90] }, { duration: 0.16, ease: [0.5, 0, 1, 0.6] }).then(() => {
      if (run !== flipping) return;
      apply();
      M.animate(flip, { rotateY: [-90, 0] }, { type: "spring", stiffness: 260, damping: 20 });
    });
  }
  steps.forEach((s) => $("button", s).addEventListener("click", () => setTheme(s.dataset.theme)));
  setTheme("instrument", true);
  // on a wide screen, the step that passes the middle of the screen is the one the clock wears
  if (!reduce) {
    const wide = matchMedia("(min-width: 981px)");
    const io = new IntersectionObserver((es) => { if (wide.matches) for (const e of es) if (e.isIntersecting) setTheme(e.target.dataset.theme); }, { rootMargin: "-46% 0px -46% 0px" });
    steps.forEach((s) => io.observe(s));
  }

  // segmented choices: a block slides to the chosen one
  function segmented(group, onPick) {
    const bg = $(".seg-bg, .tab-bg", group), buttons = $$("button", group);
    const place = (b, instant) => {
      if (!bg || !b) return;
      if (instant) bg.style.transition = "none";
      bg.style.width = `${b.offsetWidth}px`;
      bg.style.transform = `translate(${b.offsetLeft}px, ${b.offsetTop - (bg.classList.contains("tab-bg") ? 8 : 0)}px)`;
      if (instant) requestAnimationFrame(() => { bg.style.transition = ""; });
    };
    const on = () => buttons.find((b) => b.getAttribute("aria-checked") === "true" || b.getAttribute("aria-selected") === "true");
    buttons.forEach((b) => b.addEventListener("click", () => {
      for (const x of buttons) x.setAttribute(x.getAttribute("role") === "tab" ? "aria-selected" : "aria-checked", String(x === b));
      place(b);
      onPick(b);
    }));
    const again = () => place(on(), true);
    new ResizeObserver(again).observe(group);
    langHooks.push(() => requestAnimationFrame(again));
    if (document.fonts) document.fonts.ready.then(again);
    return again;
  }

  // ───────────────────────── 05 the built-in widgets ─────────────────────────
  let widgets = [], cat = "all", picTheme = "instrument", showAll = false;
  const gallery = $("#gallery"), catsBox = $("#cats"), more = $("#show-all"), count = $("#count"), fWidgets = $("#f-widgets");
  const CAT_ORDER = ["time", "weather", "productivity", "system", "info", "media"];
  const text = (o) => (o ? o[lang] || o.en || "" : "");
  function drawCats() {
    catsBox.innerHTML = [["all", j("all")], ...CAT_ORDER.filter((c) => widgets.some((w) => w.category === c)).map((c) => [c, j("cats")[c]])]
      .map(([c, label]) => `<button type="button" role="radio" aria-checked="${c === cat}" data-cat="${c}">${label}</button>`).join("");
    for (const b of $$("button", catsBox)) b.addEventListener("click", () => { cat = b.dataset.cat; drawCats(); drawGallery(true); });
  }
  function drawGallery(animated) {
    const list = widgets.filter((w) => cat === "all" || w.category === cat);
    const limit = cat === "all" && !showAll ? 12 : list.length;
    gallery.innerHTML = list.slice(0, limit).map((w) => `<li><div class="g-pic ${picTheme}"><img src="${pic(w.folder, picTheme)}" alt="" loading="lazy" width="${w.w}" height="${w.h}"></div><h3>${text(w.name)}</h3><p>${text(w.description)}</p></li>`).join("");
    more.hidden = cat !== "all";
    $("span", more).textContent = showAll ? j("showLess") : j("showAll")(widgets.length);
    more.classList.toggle("less", showAll);
    if (animated && M && !reduce) $$("li", gallery).forEach((li, i) => M.animate(li, { opacity: [0, 1], y: [14, 0] }, { delay: Math.min(i, 12) * 0.025, duration: 0.35, ease: [0.16, 1, 0.3, 1] }));
  }
  more.addEventListener("click", () => {
    showAll = !showAll;
    drawGallery(showAll);
    if (!showAll) $("#widgets").scrollIntoView({ behavior: reduce ? "auto" : "smooth" });
  });
  for (const b of $$("#pic-theme button")) b.setAttribute("aria-checked", String(b.dataset.theme === picTheme));
  segmented($("#pic-theme"), (b) => { picTheme = b.dataset.theme; drawGallery(false); });
  fetch("widgets.json").then((r) => r.json()).then((list) => {
    widgets = list;
    countTo(count, widgets.length); countTo(fWidgets, widgets.length);
    drawCats(); drawGallery(false);
  }).catch(() => { $("#widgets").hidden = true; });
  langHooks.push(() => { if (widgets.length) { drawCats(); drawGallery(false); } });

  // ───────────────────────── 07 a widget's own files ─────────────────────────
  const esc = (s) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
  const hl = (src, rules) => rules.reduce((s, [re, cls]) => s.replace(re, (m) => `\u0001${cls}\u0002${m}\u0003`), esc(src)).replace(/\u0001(\w)\u0002/g, '<span class="$1">').replace(/\u0003/g, "</span>");
  const FILES = [
    [`{
  "id": "fullwidget.clock",
  "name": { "zh-TW": "時鐘", "en": "Clock" },
  "entry": "index.html",
  "size": { "width": 300, "height": 150 },
  "permissions": [],
  "settings": [
    { "key": "showSeconds", "type": "toggle", "default": true }
  ]
}`, [[/"[^"]*"(?=\s*:)/g, "k"], [/: "[^"]*"/g, "s"]]],
    [`<!doctype html>
<link rel="stylesheet" href="style.css">
<main class="clock">
  <span class="date" id="date"></span>
  <span class="w-display" id="time"></span>
</main>
<script src="main.js"></script>`, [[/&lt;\/?[a-z!]+/g, "t"], [/"[^"]*"/g, "s"]]],
    [`let opts = widget.settings.get();

function render() {
  time.textContent = new Date().toLocaleTimeString(widget.locale, {
    hour: "2-digit", minute: "2-digit",
    second: opts.showSeconds ? "2-digit" : undefined,
  });
}

widget.settings.onChange((s) => { opts = s; render(); });
widget.appearance.onChange(render);
setInterval(render, 1000);`, [[/\b(let|function|new|undefined)\b/g, "k"], [/"[^"]*"/g, "s"], [/\bwidget\b/g, "t"]]],
  ];
  const code = $("#code");
  let fileNow = 0;
  const drawCode = () => { const [src, rx] = FILES[fileNow]; code.innerHTML = `${hl(src, rx)}\n\n<span class="c">// ${esc(j("codeNote"))}</span>`; };
  segmented($(".tabs"), (b) => { fileNow = Number(b.dataset.file); drawCode(); });
  langHooks.push(drawCode);

  // ───────────────────────── download on a phone, copying the link ─────────────────────────
  const toastEl = $("#toast");
  let toastTimer = 0;
  const toast = (msg) => { toastEl.textContent = msg; toastEl.classList.add("on"); clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove("on"), 3200); };
  if (matchMedia("(pointer: coarse)").matches && !/Windows NT/.test(navigator.userAgent)) $(".mobile-note").hidden = false;
  $("#copy-link").addEventListener("click", async () => {
    const url = `${location.origin}${location.pathname}`;
    try { await navigator.clipboard.writeText(url); toast(j("copied") + url); } catch { toast(j("copyFail") + url); }
  });

  // ───────────────────────── 08 the market: real things from the FullWidget Market (market.json) ─────────────────────────
  // "Install" asks first, the way the app does: what it is, who made it, and what it will be allowed to do.
  const MARKET_URL = "https://hmgvibe.github.io/fullwidget-market/";
  const SHOW = ["alanblxc.grouped-launcher", "hmgvibe.bili-fans", "lizhichao008.stock-watch", "hmgvibe.plant",
    "huantuoshen-prog.class-timetable", "hmgvibe.eyebreak", "zhangyeercj.hourly-weather", "lizhichao008.cloudbreak"];
  const ICON = {
    bell: '<path d="M6.5 16.5V11a5.5 5.5 0 0 1 11 0v5.5l1.5 2h-14z"/><path d="M10 20.5h4"/>',
    chip: '<path d="M6 6h12v12H6z"/><path d="M9.5 9.5h5v5h-5zM9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.4 3.6 5.2 3.6 8.5s-1 6.1-3.6 8.5c-2.6-2.4-3.6-5.2-3.6-8.5s1-6.1 3.6-8.5z"/>',
    open: '<path d="M13 4.5h6.5V11M19.5 4.5 11 13"/><path d="M10 6.5H4.5v13h13V14"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
  const nb = (s) => s.replace(/(\d)-(?=\d)/g, "$1‑"); // "20-20-20" never breaks
  const escA = (t) => esc(t).replace(/"/g, "&quot;");
  let market = null, kind = "widgets", shown = [], opener = null;
  const mk = $("#mk"), mkGrid = $("#mk-grid"), mkAll = $("#mk-all"), sheet = $("#mk-sheet"), pcCard = $(".perm-card", sheet);
  const mkPic = (it) => (kind === "widgets" ? `assets/market/${it.id}${it.pic === "lang" ? `.${lang}` : ""}.webp`
    : kind === "themes" ? `assets/market/theme.${it.id}.${lang}.webp` : kind === "desks" ? `assets/market/desk.${it.id}.webp` : "");
  function permRow(p) {
    const P = j("perm");
    if (p === "notify") return ["bell", P.notify];
    if (p === "system") return ["chip", P.system];
    if (p === "shell.launch") return ["open", P.launch];
    if (p === "shell.open") return ["open", P.open];
    if (p.startsWith("plugin:")) { const pl = market.plugins.find((x) => x.id === p.slice(7)); return ["chip", P.plugin(pl ? pl.name[lang] : p.slice(7))]; }
    if (p.startsWith("network:")) { const h = p.slice(8); return ["globe", h.startsWith("*.") ? P.sub(h.slice(2)) : P.host(h)]; }
    return ["chip", p];
  }
  function drawMarket(animated) {
    if (!market) return;
    const list = market[kind];
    shown = kind === "widgets" ? SHOW.map((id) => list.find((w) => w.id === id)).filter(Boolean) : list;
    mkGrid.className = `mk-grid g-${kind}`;
    mkAll.textContent = j("mkAll")(kind, list.length);
    mkAll.href = MARKET_URL;
    const get = (i) => `<button type="button" class="mk-get" data-i="${i}" aria-label="${escA(j("install"))}: ${escA(shown[i].name[lang])}">${esc(j("install"))}</button>`;
    const who = (it) => `<b>${esc(it.name[lang])}</b><small>${esc(it.author)}</small>`;
    mkGrid.innerHTML = shown.map((it, i) => {
      if (kind === "plugins") return `<li><div class="mk-pic">${svg("chip")}</div><p class="mk-desc">${esc(it.desc[lang])}</p><div class="mk-t"><div>${who(it)}</div>${get(i)}</div></li>`;
      if (kind === "desks") return `<li><div class="mk-pic"><img src="${mkPic(it)}" alt="" loading="lazy"></div><div class="mk-side">${who(it)}<p class="mk-desc">${esc(it.desc[lang])}</p><p class="mk-desc">${esc(j("deskN")(it.count))}</p><div class="mk-t">${get(i)}</div></div></li>`;
      if (kind === "themes") return `<li><div class="mk-pic"><img src="${mkPic(it)}" alt="" loading="lazy"></div><p class="mk-desc">${esc(it.desc[lang])}</p><div class="mk-t"><div>${who(it)}</div>${get(i)}</div></li>`;
      return `<li><div class="mk-pic"><img src="${mkPic(it)}" alt="" loading="lazy"></div><div class="mk-t"><div>${who(it)}</div>${get(i)}</div></li>`;
    }).join("");
    for (const b of $$(".mk-get", mkGrid)) b.addEventListener("click", () => openSheet(shown[Number(b.dataset.i)], b));
    if (animated && M && !reduce) $$("li", mkGrid).forEach((li, i) => {
      M.animate(li, { opacity: [0, 1] }, { delay: i * 0.04, duration: 0.2 });
      M.animate(li, { y: [24, 0] }, { delay: i * 0.04, type: "spring", stiffness: 380, damping: 26 });
    });
  }
  function openSheet(it, from) {
    opener = from;
    $("#pc-pic").innerHTML = kind === "plugins" ? svg("chip") : `<img src="${mkPic(it)}" alt="">`;
    $("#pc-name").textContent = it.name[lang];
    $("#pc-meta").textContent = `${it.author} · ${j("fromMarket")}`;
    $("#pc-desc").textContent = nb(it.desc[lang]);
    const perms = kind === "widgets" ? it.perms : [];
    $("#pc-q").hidden = !perms.length;
    $("#pc-perms").hidden = !perms.length;
    $("#pc-perms").innerHTML = perms.map((p) => { const [icon, label] = permRow(p); return `<li>${svg(icon)}<span>${esc(label)}</span></li>`; }).join("");
    const noteText = kind === "widgets" ? (perms.length ? "" : j("noPerm")) : kind === "plugins" ? j("pluginNote") : kind === "themes" ? j("themeNote") : j("deskNote");
    $("#pc-note").hidden = !noteText;
    $("#pc-note").textContent = noteText;
    sheet.hidden = false;
    if (M && !reduce) {
      M.animate(sheet, { opacity: [0, 1] }, { duration: 0.18 });
      M.animate(pcCard, { y: [30, 0], scale: [0.94, 1] }, { type: "spring", stiffness: 420, damping: 26 });
    }
    $("#pc-install").focus();
  }
  function closeSheet() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    if (opener) opener.focus();
  }
  $("#pc-cancel").addEventListener("click", closeSheet);
  $("#pc-install").addEventListener("click", () => { closeSheet(); toast(j("mkToast")); });
  sheet.addEventListener("click", (e) => { if (e.target === sheet) closeSheet(); });
  sheet.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeSheet();
    if (e.key === "Tab") { // keep the keyboard on the two buttons while it asks
      const a = $("#pc-cancel"), b = $("#pc-install");
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); } else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    }
  });
  for (const b of $$("#mk-kinds button")) b.setAttribute("aria-checked", String(b.dataset.kind === kind));
  segmented($("#mk-kinds"), (b) => { kind = b.dataset.kind; closeSheet(); drawMarket(true); });
  fetch("market.json").then((r) => r.json()).then((d) => {
    market = d;
    countTo($("#f-market"), ["widgets", "plugins", "desks", "themes"].reduce((n, k) => n + (d[k] ? d[k].length : 0), 0));
    drawMarket(false);
  }).catch(() => { mk.hidden = true; });
  langHooks.push(() => { closeSheet(); drawMarket(false); });

  // ───────────────────────── 09 questions ─────────────────────────
  const faqItems = $$("#faq-list > li"), faqN = $("#faq-n");
  const faqNum = (i) => { faqN.innerHTML = pixSVG(String(i + 1).padStart(2, "0")); };
  faqItems.forEach((li, i) => {
    const b = $("button", li), a = $(".faq-a", li);
    a.inert = !li.classList.contains("open");
    b.addEventListener("click", () => {
      const open = !li.classList.contains("open");
      li.classList.toggle("open", open);
      b.setAttribute("aria-expanded", String(open));
      a.inert = !open;
      if (open) faqNum(i);
    });
  });
  faqNum(0);

  // ───────────────────────── entrances (once each) ─────────────────────────
  function entrances() {
    if (reduce) { tagsBox.hidden = true; $$(".grid, .d-pal").forEach((g) => { g.hidden = true; }); } // the desk as it ends up
    if (!M || reduce) return;
    const { animate, inView } = M;
    const once = (el, fn, amount = 0.3) => { if (el) inView(el, () => { fn(); return undefined; }, { amount }); };
    const spring = (stiffness, damping) => ({ type: "spring", stiffness, damping });
    const EASE = [0.16, 1, 0.3, 1];
    const enter = (el, from, delay, move) => {
      animate(el, { opacity: [0, 1] }, { delay, duration: 0.3, ease: "linear" });
      animate(el, from, { delay, ...move });
    };
    // things rise into place; the ones beside each other follow one another
    const RISE = [".svc .title", ".svc-main", ".svc-card", ".proc-hd > *", ".step", ".proc-card", ".gal-hd > *", ".gal .lede", ".gal-bar",
      ".facts-hd > *", ".facts-grid > li", ".facts-ft", ".about .title", ".about-stage", ".about-ft > *", ".mkt-hd > div > *", ".mkt-side",
      ".perm-note > *", ".faq-l > .title", ".faq-list > li", ".final .title", ".final-l > div", ".final-card", ".ft-top > *", ".acc details"];
    const all = new Set(RISE.flatMap((s) => $$(s)));
    for (const el of all) {
      const sibs = [...el.parentElement.children].filter((c) => all.has(c)), i = Math.max(0, sibs.indexOf(el));
      el.style.opacity = 0;
      once(el, () => enter(el, { y: [40, 0] }, Math.min(i, 6) * 0.07, { duration: 0.8, ease: EASE }), 0.15);
    }
    // the workshop's window comes up as the section arrives
    win.style.opacity = 0;
    once(win, () => enter(win, { scale: [0.94, 1] }, 0, { duration: 0.8, ease: EASE }), 0.2);
    // the desk: the request is typed, the wallpaper is read (where it's empty, where it's busy, its colours),
    // then the widgets land with weight, wearing the colour it took
    const screen = $("#desk-screen"), gl = $$(".gl", screen), dws = $$(".d-w", screen), ask = $(".d-ask"), askText = $("span", ask);
    const pal = $(".d-pal", screen), sws2 = $$(".d-pal i", screen);
    gl.forEach((g) => { g.style.transform = g.classList.contains("v") ? "scaleY(0)" : "scaleX(0)"; });
    dws.forEach((d) => { d.style.opacity = 0; });
    tagsBox.style.opacity = 0; pal.style.opacity = 0;
    once(screen, () => {
      const said = tr("ask"), typedIn = lang, typing = Math.min(1.1, said.length * 0.045);
      ask.classList.add("typing");
      askText.textContent = "";
      animate(0, 1, { duration: typing, ease: "linear",
        onUpdate: (v) => { if (lang === typedIn) askText.textContent = said.slice(0, Math.round(v * said.length)); },
        onComplete: () => { ask.classList.remove("typing"); if (lang === typedIn) askText.textContent = said; } });
      const t0 = typing + 0.2;
      gl.forEach((g, i) => animate(g, g.classList.contains("v") ? { scaleY: [0, 1] } : { scaleX: [0, 1] }, { delay: t0 + i * 0.05, duration: 0.45, ease: EASE }));
      tagsBox.style.opacity = 1;
      $$(".tags b", screen).forEach((t, i) => animate(t, { scale: [0, 1] }, { delay: t0 + 0.15 + i * 0.035, ...spring(420, 16) }));
      enter(pal, { y: [14, 0] }, t0 + 0.55, { duration: 0.45, ease: EASE });
      sws2.forEach((sw, i) => animate(sw, { scale: [0, 1] }, { delay: t0 + 0.65 + i * 0.07, ...spring(420, 15) }));
      [tagsBox, pal, ...gl].forEach((n) => animate(n, { opacity: [1, 0] }, { delay: t0 + 1.6, duration: 0.45 }));
      dws.forEach((d, i) => enter(d, { y: [-110, 0] }, t0 + 1.75 + i * 0.1, spring(460, 15)));
    }, 0.4);
    // the hand of desk plans is dealt from one pile
    plansBox.classList.add("pre");
    once(plansBox, () => {
      plans.forEach((pl, i) => { pl.style.transitionDelay = `${0.15 + ((i - front + 3) % 3) * 0.09}s`; });
      plansBox.classList.remove("pre");
      setTimeout(() => plans.forEach((pl) => { pl.style.transitionDelay = ""; }), 1200);
    }, 0.3);
    // the rules come in one under another
    rules.forEach((r) => { r.style.opacity = 0; });
    once($("#rules"), () => rules.forEach((r, i) => enter(r, { x: [-26, 0] }, 0.2 + i * 0.08, spring(380, 26))), 0.3);
    // the market's shelves fill one after another
    once(mk, () => drawMarket(true), 0.25);
    // the numbers count up to their value, dot by dot
    for (const el of $$(".pix-w")) {
      once(el, () => {
        el.dataset.counting = "1";
        animate(0, 1, { duration: 1.1, ease: EASE, onUpdate: (v) => setPix(el, Math.round(v * Number(pixTarget.get(el)))),
          onComplete: () => { delete el.dataset.counting; setPix(el, pixTarget.get(el)); } });
      }, 0.6);
    }
  }

  // ───────────────────────── start ─────────────────────────
  applyLang();
  drawCode();
  root.classList.remove("lang-wait");
  const relayout = () => {
    fitAll();
    measureIntro();
    if (reduce) renderIntro(0);
    measureWorks();
    placeMini();
    frame();
  };
  if (reduce) {
    renderInner(1);
    caps.forEach((c) => { c.style.opacity = 1; c.style.transform = "none"; c.style.visibility = ""; });
  }
  addEventListener("resize", relayout);
  addEventListener("scroll", askFrame, { passive: true });
  langHooks.push(() => requestAnimationFrame(relayout));
  (document.fonts ? document.fonts.ready : Promise.resolve()).then(relayout);
  new ResizeObserver(() => { fitAll(); placeMini(); }).observe(document.body);
  relayout();
  entrances();
  mountClocks();
})();
