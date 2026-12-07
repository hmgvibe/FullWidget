/* FullWidget 2.0 website: three languages; the hero's prompt that grows into the AI workshop as you
   scroll (each frame a function of the scroll position, so scrolling back plays it backwards); one
   entrance per chapter; a real clock widget whose theme you can switch; the built-in widgets. */
(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, p) => a + (b - a) * p;
  const easeInOut = (p) => (p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2);
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const M = window.Motion;
  // "reduce motion" (or ?still, to check that version): no pinned story, nothing moves in, everything in place
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(location.search).has("still");

  // ───────────────────────── languages ─────────────────────────
  // The page is written in zh-TW; these are the other two, and the words only this script shows.
  const T = {
    "zh-CN": {
      title: "FullWidget 2.0 — 一句话，AI 做出你的桌面",
      skip: "跳到内容", navLabel: "页面", navWorkshop: "工坊", navDesk: "桌面", navTheme: "主题", navMarket: "市场", navWidgets: "组件", navDownload: "下载", langLabel: "语言",
      heroH1: "<span>一句话，</span><span><em>AI</em> 做出你的桌面</span>", ctaStore: "从 Microsoft Store 安装", heroMeta: "免费 · 开源 · Windows 11",
      capA1: "说出你想要的组件", capA2: "用你自己选的 AI 服务，也可以把需求免费复制给任何 AI。",
      capB1: "它写好、检查好", capB2: "写好文件、检查没有错误，做好的组件就在旁边跑起来。",
      capC1: "指哪，改哪", capC2: "点一下数字，就能改它的颜色、字号和字重。不用写代码。", writing: "正在写 index.html…",
      demoNote: "演示画面，生成结果因模型而异",
      winName: "B站粉丝数", modeFree: "免费模式", modeApi: "API 模式", putOnDesk: "放上桌面", req: "做一个 B 站粉丝数组件，涨粉的时候闪一下",
      ai1: "写好了 4 个文件", ai2: "检查过，没有错误", ai3: "粉丝变多时，数字会闪一下", cardHd: "B站粉丝", cardUp: "▲ 313 今天",
      panelText: "文字", panelColor: "颜色", panelSize: "字号", panelWeight: "字重", wThin: "细", wReg: "常规", wBold: "粗",
      deskH: "<span>一句话，</span><span>排好<em>一整套桌面</em></span>", deskP: "它先看懂你的桌布：哪里空、哪里热闹，强调色从桌布里取。组件落在空的地方；原来的桌面存成布局，随时切回来。",
      ask: "帮我排一套写论文用的桌面，暗色、简洁", clockTitle: "时钟",
      shareH: "<span>看到喜欢的桌面，</span><span><em>一键</em>就是你的</span>", shareP: "桌面方案把组件、它们的位置、主题和桌布打包成一个文件。分享给朋友，或放上 FullWidget 市场。",
      themeH: "<span>主题，</span><span>也<em>自己做</em></span>", themeP: "强调色、底色、圆角、字体，一次换掉全部组件；存成新主题，也能分享出去。这个时钟是真的组件，换个主题试试。",
      stillLabel: "AI 组件工坊", themeLabel: "主题", thInstrument: "量被画出来", thPaper: "书桌上的纸", thType: "玻璃上的字", thDusk: "黄昏 · 自己做的",
      marketH: "FullWidget <em>市场</em>", marketP: "别人做好的组件、插件、桌面方案和主题，都是开源的。挑一个，按“安装”看看。", mkName: "FullWidget 市场", mkKinds: "种类",
      kWidgets: "组件", kPlugins: "插件", kDesks: "桌面方案", kThemes: "主题", kPluginCode: "// 性能数据", marketLink: "打开 FullWidget 市场 ↗",
      kWidgetsP: "B站粉丝数、桌面小植物、GitHub 贡献墙……别人做好的组件，装上就能用。", kPluginsP: "把电脑上的数据接给组件：CPU、GPU、任何程序的输出。用任何语言写。",
      kDesksP: "别人排好的整套桌面：组件、位置、主题和桌布，一键套用。", kThemesP: "一套颜色、圆角和字体，全部组件一起换。",
      permH: "<span>装之前，</span><span>先告诉你它要做什么</span>", permP: "每个组件都写明它要用的权限，你同意了才会装上。市场上的东西都开源，谁都能看代码。",
      permName: "护眼提醒", permMeta: "hmgvibe · v1.0.0 · 来自 FullWidget 市场", permDesc: "每 20 分钟提醒你看远处 20 秒（20-20-20 法则）", permWants: "它要：", permNotify: "显示通知", permCancel: "取消", permInstall: "安装并放到桌面",
      builtA: "装好就有", builtB: "个组件", builtP: "时钟、天气、日历、待办、番茄钟、系统监控……三套主题随你换。", catLabel: "分类",
      devH: "<span>一个组件，</span><span>就是<em>一个小网页</em></span>", devP: "HTML、CSS、JavaScript，加一个 widget.json。控制中心的人工工坊左边写、中间马上跑起来；插件可以用任何语言写，把电脑上的数据接进来。开发文档和主题制作指南，都可以整份交给 AI。",
      devWidget: "组件开发指南 ↗", devPlugin: "插件开发指南 ↗", devTheme: "主题制作指南 ↗", codeLabel: "时钟组件的文件",
      autoH: "<span>桌面，</span><span>跟着<em>你在做的事</em>变</span>", autoP: "打开游戏就换成游戏的方案，晚上换暗色主题，放音乐时才出现“正在播放”。规则你自己定，全在这台电脑上判断，不联网。",
      glanceP: "一瞥：所有组件浮到最上面，看一眼，再按一次就回去。", ruleWhen: "当", ruleThen: "就", ruleOn: "正在符合",
      r1a: "Steam 在前台", r1b: "切到“游戏”方案", r2a: "晚上 10 点到早上 7 点", r2b: "换成暗色主题", r3a: "有音乐在播放", r3b: "显示“正在播放”", r4a: "接上第二个屏幕", r4b: "切到“工作”方案",
      v1: "免费。", v2: "开源。", v3: "不收集任何数据。", valuesP: "没有账号、没有广告、没有统计。GPL-3.0，所有代码都在 GitHub 上。", valuesLink: "隐私说明 ↗",
      dlH: "下载 FullWidget", betaTag: "2.0 测试中", betaP: "FullWidget 2.0 还在测试中。Microsoft Store 上是目前的稳定版；想先试 2.0，可以从 GitHub 下载预览版。",
      dlMeta: "稳定版 · Windows 11 · 64 位", dlOr: "先试 2.0 预览版", dlPreview: "预览版用自己的文件夹，和稳定版装在一起也不会互相影响；第一次打开时会问要不要复制稳定版的设置和组件。可能还有问题。", dlFull: "免安装版 zip", dlFullNote: "解压就能用，可以放U盘",
      dlSlim: "精简版 zip", dlSlimNote: "要先装 .NET 9 桌面运行时", dlAll: "预览版的说明 ↗",
      dlSS: "zip 版第一次打开时，Windows 可能提示“Windows 已保护你的电脑”：点“更多信息”，再点“仍要运行”。",
      mobileNote: "FullWidget 是 Windows 电脑软件。复制链接，到电脑上打开。", copyLink: "复制链接",
      footLabel: "页脚", footGuide: "开发文档", footPrivacy: "隐私", footNote: "© 2026 hmgvibe。“FullWidget”名称和标志不在开源许可范围内。",
    },
    en: {
      title: "FullWidget 2.0 — Say it, and AI builds your desktop",
      skip: "Skip to content", navLabel: "Page", navWorkshop: "Workshop", navDesk: "Desktops", navTheme: "Themes", navMarket: "Market", navWidgets: "Widgets", navDownload: "Download", langLabel: "Language",
      heroH1: "<span>Say it, and</span> <span><em>AI</em> builds your desktop</span>", ctaStore: "Get it from Microsoft Store", heroMeta: "Free · Open source · Windows 11",
      capA1: "Say what widget you want", capA2: "With the AI service you choose, or copy the request to any AI for free.",
      capB1: "It writes it and checks it", capB2: "The files are written and checked, and the widget runs right there.",
      capC1: "Point at it, change it", capC2: "Click the number to change its colour, size and weight. No code.", writing: "Writing index.html…",
      demoNote: "Demo. What you get depends on the model.",
      winName: "Bilibili followers", modeFree: "Free", modeApi: "API", putOnDesk: "Put on desktop", req: "Make a Bilibili follower counter that flashes when it goes up",
      ai1: "Wrote 4 files", ai2: "Checked, no errors", ai3: "The number flashes when it goes up", cardHd: "Followers", cardUp: "▲ 313 today",
      panelText: "Text", panelColor: "Colour", panelSize: "Size", panelWeight: "Weight", wThin: "Light", wReg: "Regular", wBold: "Bold",
      deskH: "One sentence, <em>a whole desktop</em>", deskP: "It reads your wallpaper first: where it's empty, where it's busy, and takes an accent colour from it. Widgets go in the empty places, and your old desktop is kept as a layout to switch back to.",
      ask: "A desktop for writing my thesis, dark and simple", clockTitle: "Clock",
      shareH: "See a desktop you like? <em>One click</em>, it's yours", shareP: "A desktop plan packs the widgets, where they sit, the theme and the wallpaper into one file. Send it to a friend, or put it on the FullWidget Market.",
      themeH: "Make a theme of <em>your own</em>", themeP: "Accent, background, corners and font, for every widget at once; save it as your own theme and share it. The clock is the real widget: try another theme.",
      stillLabel: "The AI workshop", themeLabel: "Theme", thInstrument: "Instrument", thPaper: "Paper", thType: "Type", thDusk: "Dusk · your own",
      marketH: "The FullWidget <em>Market</em>", marketP: "Widgets, plugins, desktop plans and themes other people made, all open source. Pick one and press Install.", mkName: "FullWidget Market", mkKinds: "Kind",
      kWidgets: "Widgets", kPlugins: "Plugins", kDesks: "Desktop plans", kThemes: "Themes", kPluginCode: "// performance data", marketLink: "Open the FullWidget Market ↗",
      kWidgetsP: "Bilibili followers, a desk plant, a GitHub contribution wall… widgets other people made, ready to use.", kPluginsP: "Bring your PC's data to widgets: CPU, GPU, the output of any program. Write them in any language.",
      kDesksP: "Whole desktops other people arranged: widgets, places, theme and wallpaper, in one click.", kThemesP: "One set of colours, corners and fonts, for every widget at once.",
      permH: "<span>Before it installs,</span> <span>it tells you what it will do</span>", permP: "Every widget lists the permissions it uses and installs only when you agree. Everything on the market is open source, so anyone can read the code.",
      permName: "Eye break", permMeta: "hmgvibe · v1.0.0 · from the FullWidget Market", permDesc: "Every 20 minutes, a reminder to look into the distance for 20 seconds (the 20-20-20 rule)", permWants: "It wants to:", permNotify: "Show notifications", permCancel: "Cancel", permInstall: "Install and put on desktop",
      builtA: "", builtB: "widgets, ready when you install", builtP: "Clocks, weather, calendar, to-dos, a focus timer, system monitors… in three themes.", catLabel: "Category",
      devH: "A widget is <em>a small web page</em>", devP: "HTML, CSS and JavaScript, plus a widget.json. The Control Center's Workbench runs it beside your code as you type; plugins can be written in any language and bring in data from your PC. Hand the whole widget or theme guide to an AI, and it can write one for you.",
      devWidget: "Widget guide ↗", devPlugin: "Plugin guide ↗", devTheme: "Theme guide ↗", codeLabel: "The clock widget's files",
      autoH: "A desktop that <em>follows what you do</em>", autoP: "A game in front brings up your gaming layout, night brings a dark theme, the music widget shows only while music plays. You set the rules, and it's all worked out on your PC, offline.",
      glanceP: "Glance: every widget comes to the top for a look; press again and they go back.", ruleWhen: "When", ruleThen: "then", ruleOn: "Holds now",
      r1a: "Steam is in front", r1b: "switch to the Gaming layout", r2a: "it's 22:00 to 07:00", r2b: "use a dark theme", r3a: "music is playing", r3b: "show Now playing", r4a: "a second screen is plugged in", r4b: "switch to the Work layout",
      v1: "Free.", v2: "Open source.", v3: "Collects nothing.", valuesP: "No account, no ads, no analytics. GPL-3.0, with all the code on GitHub.", valuesLink: "Privacy ↗",
      dlH: "Get FullWidget", betaTag: "2.0 in testing", betaP: "FullWidget 2.0 is still being tested. Microsoft Store has the current stable version; to try 2.0 now, download the preview from GitHub.",
      dlMeta: "Stable · Windows 11 · 64-bit", dlOr: "Try the 2.0 preview", dlPreview: "The preview keeps its own folder, so it sits alongside the stable version without touching it; the first time it opens, it asks whether to copy the stable version's settings and widgets. It may still have problems.", dlFull: "Portable zip", dlFullNote: "Unzip and run, even from a USB stick",
      dlSlim: "Slim zip", dlSlimNote: "Needs the .NET 9 Desktop Runtime", dlAll: "About this preview ↗",
      dlSS: "The first time you open the zip version, Windows may say \"Windows protected your PC\": click More info, then Run anyway.",
      mobileNote: "FullWidget is for Windows PCs. Copy the link and open it on your computer.", copyLink: "Copy link",
      footLabel: "Footer", footGuide: "Docs", footPrivacy: "Privacy", footNote: "© 2026 hmgvibe. The FullWidget name and logo aren't covered by the open-source licence.",
    },
  };
  // words only this script puts on the page, in all three languages
  const J = {
    "zh-TW": { heroAsk: "幫我排一套上班用的桌面：日曆、待辦、番茄鐘", empty: "空", busy: "熱鬧", sheetName: "黃昏工作台", sheetMeta: "4 個組件・附桌布・一鍵套用",
      install: "安裝", fromMarket: "來自 FullWidget 市場", deskN: (n) => `${n} 個組件，附桌布`,
      mkAll: (k, n) => `市場上共 ${n} 個${{ widgets: "組件", plugins: "插件", desks: "桌面方案", themes: "主題" }[k]} ↗`,
      noPerm: "它不需要任何權限：只顯示自己的內容，不能連網，也讀不到你電腦上的資訊。", pluginNote: "FullWidget 官方插件。裝好以後，組件就能用它提供的資料。",
      themeNote: "主題只改外觀，不需要任何權限。", deskNote: "套用之前，你原來的桌面會存成佈局，隨時切回來。",
      mkToast: "這是官網上的示範。裝好 FullWidget，在控制中心的 FullWidget 市場裏就能裝它。",
      perm: { notify: "顯示通知", system: "讀取系統資訊", launch: "打開程式和檔案", open: "打開網址", plugin: (n) => `使用官方插件「${n}」`, host: (h) => `連到 ${h}`, sub: (h) => `連到 ${h} 和它的子網域` }, showAll: (n) => `顯示全部 ${n} 個`, showLess: "收起",
      copied: "已複製：", copyFail: "沒能複製，請手動複製：", all: "全部", codeNote: "節錄自內建的時鐘組件",
      cats: { time: "時間", weather: "天氣", productivity: "效率", system: "系統", info: "資訊", media: "媒體" } },
    "zh-CN": { heroAsk: "帮我排一套上班用的桌面：日程、待办、番茄钟", empty: "空", busy: "热闹", sheetName: "黄昏工作台", sheetMeta: "4 个组件 · 附桌布 · 一键套用",
      install: "安装", fromMarket: "来自 FullWidget 市场", deskN: (n) => `${n} 个组件，附桌布`,
      mkAll: (k, n) => `市场上共 ${n} 个${{ widgets: "组件", plugins: "插件", desks: "桌面方案", themes: "主题" }[k]} ↗`,
      noPerm: "它不需要任何权限：只显示自己的内容，不能联网，也读不到你电脑上的信息。", pluginNote: "FullWidget 官方插件。装好以后，组件就能用它提供的数据。",
      themeNote: "主题只改外观，不需要任何权限。", deskNote: "套用之前，你原来的桌面会存成布局，随时切回来。",
      mkToast: "这是官网上的演示。装好 FullWidget，在控制中心的 FullWidget 市场里就能装它。",
      perm: { notify: "显示通知", system: "读取系统信息", launch: "打开程序和文件", open: "打开网址", plugin: (n) => `使用官方插件「${n}」`, host: (h) => `连到 ${h}`, sub: (h) => `连到 ${h} 和它的子域名` }, showAll: (n) => `显示全部 ${n} 个`, showLess: "收起",
      copied: "已复制：", copyFail: "没能复制，请手动复制：", all: "全部", codeNote: "节选自内置的时钟组件",
      cats: { time: "时间", weather: "天气", productivity: "效率", system: "系统", info: "资讯", media: "媒体" } },
    en: { heroAsk: "A desktop for work: calendar, to-dos and a focus timer", empty: "Empty", busy: "Busy", sheetName: "Dusk desk", sheetMeta: "4 widgets · wallpaper · one click to apply",
      install: "Install", fromMarket: "from the FullWidget Market", deskN: (n) => `${n} widgets and a wallpaper`,
      mkAll: (k, n) => `All ${n} ${{ widgets: "widgets", plugins: "plugins", desks: n === 1 ? "desktop plan" : "desktop plans", themes: "themes" }[k]} on the market ↗`,
      noPerm: "It needs no permissions: it only shows its own content, can't go online and can't read anything on your PC.", pluginNote: "An official FullWidget plugin. Once it's installed, widgets can use the data it provides.",
      themeNote: "A theme only changes how things look. It needs no permissions.", deskNote: "Before it's applied, your desktop is saved as a layout you can switch back to.",
      mkToast: "This is a demo on the website. Get FullWidget and install it from the FullWidget Market in the Control Center.",
      perm: { notify: "Show notifications", system: "Read system info", launch: "Open programs and files", open: "Open links", plugin: (n) => `Use the official plugin "${n}"`, host: (h) => `Connect to ${h}`, sub: (h) => `Connect to ${h} and its subdomains` }, showAll: (n) => `Show all ${n}`, showLess: "Show fewer",
      copied: "Copied: ", copyFail: "Couldn't copy. Here's the link: ", all: "All", codeNote: "From the built-in clock widget, shortened",
      cats: { time: "Time", weather: "Weather", productivity: "Productivity", system: "System", info: "Info", media: "Media" } },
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
    if (new URLSearchParams(location.search).has("lang")) { const c = $('link[rel="canonical"]'); if (c) c.href = `${location.origin}${location.pathname}?lang=${lang}`; }
    langHooks.forEach((f) => f());
  }
  for (const b of $$(".langs button")) b.addEventListener("click", () => {
    if (b.dataset.lang === lang) return;
    lang = b.dataset.lang;
    try { localStorage.setItem("fw-lang", lang); } catch { /* storage blocked */ }
    applyLang();
  });
  const pic = (folder, theme) => `assets/widgets/${folder}/${theme}.${lang}.webp`;

  // ───────────────────────── the bar at the top ─────────────────────────
  const nav = $(".nav");
  const onScroll = () => nav.classList.toggle("scrolled", scrollY > 8);
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // ───────────────────────── the hero: the sentence is typed and sent, then the desk grows ─────────────────────────
  const askEl = $("#ask"), send = $(".send"), prompt = $("#prompt"), heroDesk = $(".hero-desk"), heroWs = $$(".hero-desk .d-w");
  let typedAt = 0, typed = false, landed = false, lastP = 0;
  const press = () => { send.classList.add("pressed"); setTimeout(() => send.classList.remove("pressed"), 180); };
  // the widgets land on the desk one after another, with weight
  function land(instant) {
    landed = true;
    heroDesk.classList.add("lit");
    heroWs.forEach((w, i) => {
      if (instant || reduce || !M) { w.style.opacity = 1; return; }
      M.animate(w, { opacity: [0, 1] }, { delay: 0.15 + i * 0.12, duration: 0.25, ease: "linear" });
      M.animate(w, { y: [-60, 0], scale: [0.9, 1] }, { delay: 0.15 + i * 0.12, type: "spring", stiffness: 420, damping: 17 });
    });
  }
  function typeAsk(instant) {
    const text = j("heroAsk"), run = ++typedAt;
    if (instant || reduce) { askEl.textContent = text; typed = true; land(true); return; }
    typed = false; landed = false;
    heroDesk.classList.remove("lit");
    heroWs.forEach((w) => { w.style.opacity = 0; });
    let i = 0;
    askEl.textContent = "";
    const step = () => {
      if (run !== typedAt) return;
      askEl.textContent = text.slice(0, ++i);
      askEl.parentElement.scrollLeft = askEl.parentElement.scrollWidth; // like an input: the end stays in view
      if (i < text.length) setTimeout(step, Math.min(46, 1500 / text.length) + (i % 4 === 0 ? 30 : 0)); // a long sentence types faster
      else setTimeout(() => { if (run === typedAt) { press(); typed = true; land(false); } }, 380);
    };
    setTimeout(step, 600);
  }
  // clicking the sentence plays it again
  prompt.addEventListener("click", () => { if (lastP < 0.015) typeAsk(false); });
  langHooks.push(() => typeAsk(true));

  // ───────────────────────── the story: the prompt becomes the workshop ─────────────────────────
  const story = $(".story"), stage = $(".stage"), win = $("#win"), winIn = $(".win-in"), ring = $(".win-ring");
  const hero = $(".hero"), heroCopy = $(".hero-copy"), heroCta = $(".hero-cta"), caps = $$(".cap"), note = $(".demo-note");
  const status = $(".w-status"), me = $(".me"), aiLines = $$(".ai li"), card = $(".card"), skel = $(".c-skel"), cardParts = [$(".c-hd"), $(".c-num"), $(".c-up"), $(".c-spark")];
  const pick = $(".pick"), side = $(".w-side"), chat = $(".w-chat"), wStage = $(".w-stage"), sws = $$(".w-side .sw i"), slU = $(".slider u"), slB = $(".slider b"), sizeVal = $("#size-val");
  const odo = $("#odo");
  odo.innerHTML = Array.from("128,406").map((ch) => (ch === "," ? "<span>,</span>" : `<span class="dg"><span class="col">${"01234567890".split("").join("<br>")}</span></span>`)).join("");
  const cols = $$(".col", odo), dgs = $$(".dg", odo);
  let G = null;
  // when things happen, as a share of the story's scroll
  // (think: the request is sent and the AI thinks, a spinner in the send key, before the prompt opens into the window)
  const AT = { out: [0.015, 0.07], erase: [0.022, 0.024], type: [0.048, 0.036], think: [0.09, 0.14], morph: [0.23, 0.11], caps: [[0.335, 0.46], [0.46, 0.66], [0.66, Infinity]],
    write: 0.325, card: 0.44, ai: 0.455, roll: [0.47, 0.09], plus: 0.58, pick: 0.685, panel: [0.7, 0.05], pink: 0.78, size: [0.815, 0.08] };

  function measure() {
    const sw = stage.clientWidth, sh = stage.clientHeight, mobile = sw < 700;
    winIn.classList.toggle("m", mobile);
    const cw = mobile ? 400 : 1120, ch = mobile ? 620 : 630;
    const top = (mobile ? 56 : 64) + 18 + (mobile ? 128 : 120) + 10;
    const availW = sw - (mobile ? 24 : 96), availH = sh - top - (mobile ? 40 : 44);
    const s = Math.min(availW / cw, availH / ch, 1);
    const W = cw * s, H = ch * s, L = (sw - W) / 2, Tp = top + Math.max(0, (availH - H) / 2);
    Object.assign(win.style, { left: `${L}px`, top: `${Tp}px`, width: `${W}px`, height: `${H}px` });
    winIn.style.transform = `scale(${s})`;
    // the note that this is a demo sits just under the window's corner
    Object.assign(note.style, { top: `${Tp + H + 10}px`, right: `${sw - L - W + 4}px`, bottom: "auto" });
    // the hero's desk: under the button, as big as fits whole on the screen
    const deskTop = hero.offsetTop + heroCta.offsetTop + heroCta.offsetHeight + (mobile ? 30 : 36);
    const maxW = Math.min(1080, sw - 2 * (mobile ? 20 : 24)), fitW = ((sh - deskTop - (mobile ? 20 : 26)) * 16) / 9;
    Object.assign(heroDesk.style, { top: `${deskTop}px`, width: `${Math.round(Math.max(Math.min(maxW, fitW), Math.min(maxW, 520)))}px` });
    fitAll();
    G = { W, H, L, T: Tp, px: hero.offsetLeft + prompt.offsetLeft, py: hero.offsetTop + prompt.offsetTop, pw: prompt.offsetWidth, ph: prompt.offsetHeight, mobile };
  }

  const at = (p, a, d = 0.02) => clamp((p - a) / d);
  function renderInner(p) {
    const m = easeInOut(at(p, ...AT.morph));
    // the request lands as the first message while the window opens
    const q = clamp((m - 0.5) / 0.3);
    me.style.opacity = q; me.style.transform = `translateY(${12 * (1 - q)}px)`;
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
    const pinkQ = at(p, AT.pink, 0.015), sz = lerp(0.4, 0.78, easeInOut(at(p, ...AT.size))), sc = 1 + (sz - 0.4) * 0.55;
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
    if (G && G.mobile) {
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

  function render(p) {
    lastP = p;
    if (!G) measure();
    // the words and the desk make way; the prompt stays
    const out = at(p, ...AT.out);
    heroCopy.style.opacity = 1 - out; heroCopy.style.transform = `translateY(${-50 * out}px)`;
    heroCta.style.opacity = 1 - clamp(out * 1.6); heroCta.style.transform = `translateY(${-30 * out}px)`;
    heroCta.style.visibility = out >= 0.6 ? "hidden" : "";
    heroDesk.style.opacity = 1 - out; heroDesk.style.transform = `translateX(-50%) translateY(${120 * out}px)`;
    // the sentence in the prompt becomes the widget request: erased and typed again as you scroll, then sent
    if (p > 0.012) {
      if (!typed || !landed) { typedAt++; typed = true; if (!landed) land(true); } // scrolling takes over from the typing on a timer
      const full = j("heroAsk"), req = tr("req"), e = at(p, ...AT.erase), t = at(p, ...AT.type);
      askEl.textContent = t > 0 ? req.slice(0, Math.round(req.length * t)) : full.slice(0, Math.round(full.length * (1 - e)));
      askEl.parentElement.scrollLeft = askEl.parentElement.scrollWidth;
      send.classList.toggle("pressed", p > AT.think[0] - 0.004 && p < AT.think[0] + 0.004);
      const thinking = p >= AT.think[0] && p < AT.morph[0] + 0.03;
      send.classList.toggle("thinking", thinking);
      prompt.classList.toggle("thinking", thinking);
    } else {
      if (typed) askEl.textContent = j("heroAsk");
      send.classList.remove("thinking"); prompt.classList.remove("thinking");
    }
    // the prompt grows into the window: the window sits where it ends up, clipped to the prompt's shape and moved onto it,
    // and the prompt's edge light goes with it
    const m = easeInOut(at(p, ...AT.morph));
    const w = lerp(G.pw, G.W, m), h = lerp(G.ph, G.H, m);
    const tx = (G.px + G.pw / 2 - (G.L + G.W / 2)) * (1 - m), ty = (G.py + G.ph / 2 - (G.T + G.H / 2)) * (1 - m);
    const r = lerp(G.ph / 2, 24, m), on = p > AT.morph[0];
    win.style.opacity = on ? 1 : 0;
    win.style.transform = `translate(${tx}px, ${ty}px)`;
    win.style.clipPath = `inset(${(G.H - h) / 2}px ${(G.W - w) / 2}px round ${r}px)`;
    Object.assign(ring.style, { opacity: on ? 1 - 0.65 * clamp((m - 0.8) / 0.2) : 0, width: `${w}px`, height: `${h}px`, borderRadius: `${r}px`,
      transform: `translate(${G.L + (G.W - w) / 2 + tx}px, ${G.T + (G.H - h) / 2 + ty}px)` });
    prompt.style.opacity = 1 - clamp((m - 0.12) / 0.25);
    winIn.style.opacity = clamp((m - 0.35) / 0.35);
    // the words for each step appear while the picture holds still
    caps.forEach((cap, i) => {
      const [a, b] = AT.caps[i], o = at(p, a) * (1 - at(p, b - 0.02));
      cap.style.opacity = o; cap.style.transform = `translateY(${12 * (1 - at(p, a))}px)`;
    });
    note.style.opacity = at(p, AT.caps[0][0]);
    renderInner(p);
  }

  // ───────────────────────── canvases at their real size, fitted to their box ─────────────────────────
  const fitAll = () => {
    for (const f of $$(".fit")) f.style.setProperty("--k", f.clientWidth / Number(f.dataset.w));
    const ts = $(".theme-stage");
    if (ts) $(".t-clock").style.setProperty("--tk", Math.min(1, (ts.clientWidth * 0.66) / 570));
  };
  new ResizeObserver(fitAll).observe(document.body);

  // ───────────────────────── chapters ─────────────────────────
  // the desk: the grid is drawn, the tags pop, the widgets drop in
  const tagsBox = $(".tags"), BUSY = new Set(["2,0", "2,1", "2,2", "0,2"]) // the moon and its reflection; the hill;
  function drawTags() {
    tagsBox.innerHTML = "";
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const busy = BUSY.has(`${c},${r}`), b = document.createElement("b");
      b.className = busy ? "busy" : "calm"; b.textContent = j(busy ? "busy" : "empty");
      b.style.left = `${c * 400 + 16}px`; b.style.top = `${r * 225 + 14}px`;
      tagsBox.append(b);
    }
  }
  drawTags();
  langHooks.push(drawTags);

  // the wall of desks to share
  const WALL = [
    ["1-mountain-dusk", "type", [["flipclock", 22, 22, 150], ["todo", 300, 120, 80]]],
    ["2-dawn-lake", "instrument", [["clock", 23, 20, 103], ["todo", 23, 83, 76], ["calendar", 108, 83, 81], ["pomodoro", 133, 20, 81]], true],
    ["3-green-hills", "paper", [["weather", 22, 22, 140], ["calendar", 300, 22, 78]]],
    ["6-snow-peak", "paper", [["clock", 22, 26, 150], ["notes", 300, 30, 80]]],
    ["4-night-sea", "type", [["analogclock", 26, 30, 110], ["forecast", 200, 140, 170]]],
    ["5-desert", "instrument", [["sysinfo", 230, 20, 150], ["usage", 230, 125, 150]]],
  ];
  const wall = $("#wall");
  wall.innerHTML = WALL.map(([wp, th, ws, hl]) => `<div class="tile-w${hl ? " hl" : ""}"><div class="tile fit" data-w="400" data-h="225"><div class="fit-in">
      <img class="wp" src="assets/wallpapers/${wp}.jpg" alt="" loading="lazy">${ws.map(([n, x, y, w]) => `<img data-pic="${n}" data-theme="${th}" style="left:${x}px;top:${y}px;width:${w}px" alt="" loading="lazy">`).join("")}
    </div></div>${hl ? `<div class="sheet"><h5 data-j="sheetName"></h5><p data-j="sheetMeta"></p></div>` : ""}</div>`).join("");
  const fillJ = () => { for (const el of $$("[data-j]")) el.textContent = j(el.dataset.j); };
  langHooks.push(fillJ);

  // ───────────────────────── a real clock, and themes for it ─────────────────────────
  const THEME_ON = { instrument: "instrument", paper: "paper", type: "type",
    dusk: { id: "my.dusk", base: "instrument", appearance: { accentColor: "#ff8fb1", background: "#3b2350", backgroundOpacity: 0.78, radius: 30 } } };
  const clocks = {};
  let themeNow = "instrument";
  // the clocks show the launch film's moment, 9:41 on 3 November 2026, and keep ticking from there
  const FIXED_NOW = '<script>(function(){var R=Date,o=new R(2026,10,3,9,41,0).getTime()-R.now();function D(){return arguments.length?new (Function.prototype.bind.apply(R,[null].concat([].slice.call(arguments))))():new R(R.now()+o);}D.now=function(){return R.now()+o};D.parse=R.parse;D.UTC=R.UTC;D.prototype=R.prototype;window.Date=D;})();<\/script>';
  const scheme = () => { $("#theme-clock").style.colorScheme = themeNow === "paper" ? "light" : ""; };
  async function mountClocks() {
    if (!window.FWHost) return;
    scheme();
    try {
      clocks.hero = await FWHost.mount($("#hero-clock"), { folder: "clock", locale: lang, head: FIXED_NOW, size: { width: 300, height: 150 }, theme: "instrument" });
      clocks.desk = await FWHost.mount($("#desk-clock"), { folder: "clock", locale: lang, size: { width: 300, height: 150 }, head: FIXED_NOW, settings: { showSeconds: false },
        theme: { id: "night", base: "type", appearance: { accentColor: "#9db8ff" } } });
      clocks.theme = await FWHost.mount($("#theme-clock"), { folder: "clock", locale: lang, head: FIXED_NOW, size: { width: 300, height: 150 }, theme: THEME_ON[themeNow] });
    } catch (e) { console.warn("the live clock could not start", e); }
  }
  langHooks.push(() => { if (clocks.theme) mountClocks(); });

  // segmented choices: a block slides to the chosen one
  function segmented(group, onPick) {
    const bg = $(".chip-bg, .tab-bg", group), buttons = $$("button", group);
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
    document.fonts && document.fonts.ready.then(again);
    return again;
  }
  for (const b of $$("#theme-chips button")) b.setAttribute("aria-checked", String(b.dataset.theme === themeNow));
  const flip = $(".t-flip");
  let flipping = 0;
  segmented($("#theme-chips"), (b) => {
    themeNow = b.dataset.theme;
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
  });

  // ───────────────────────── the built-in widgets ─────────────────────────
  let widgets = [], cat = "all", picTheme = "instrument", showAll = false;
  const gallery = $("#gallery"), catsBox = $("#cats"), more = $("#show-all"), count = $("#count");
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
    more.textContent = showAll ? j("showLess") : j("showAll")(widgets.length);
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
    count.textContent = widgets.length;
    drawCats(); drawGallery(false);
  }).catch(() => { $("#widgets").hidden = true; });
  langHooks.push(() => { if (widgets.length) { drawCats(); drawGallery(false); } });

  // ───────────────────────── a widget's own files ─────────────────────────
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
  const drawCode = () => { const [src, rules] = FILES[fileNow]; code.innerHTML = `${hl(src, rules)}\n\n<span class="c">// ${esc(j("codeNote"))}</span>`; };
  segmented($(".tabs"), (b) => { fileNow = Number(b.dataset.file); drawCode(); });
  drawCode();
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

  // ───────────────────────── the market: real things from the FullWidget Market (market.json) ─────────────────────────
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
  fetch("market.json").then((r) => r.json()).then((d) => { market = d; drawMarket(false); }).catch(() => { mk.hidden = true; });
  langHooks.push(() => { closeSheet(); drawMarket(false); });

  // ───────────────────────── automation: one rule after another holds, as a day goes by ─────────────────────────
  const rules = $$("#rules .rule");
  if (rules.length && !reduce) {
    let at = 0, timer = 0;
    new IntersectionObserver(([e]) => {
      clearInterval(timer);
      if (e.isIntersecting) timer = setInterval(() => { at = (at + 1) % rules.length; rules.forEach((r, k) => r.classList.toggle("on", k === at)); }, 2600);
    }, { threshold: 0.3 }).observe($("#rules"));
  }

  // ───────────────────────── entrances (once each), and the story's scroll ─────────────────────────
  function entrances() {
    if (reduce) { tagsBox.hidden = true; $$(".grid").forEach((g) => { g.hidden = true; }); } // the desk as it ends up
    if (!M || reduce) return;
    const { animate, inView } = M;
    const once = (el, fn, amount = 0.3) => { if (el) inView(el, () => { fn(); return undefined; }, { amount }); };
    const spring = (stiffness, damping) => ({ type: "spring", stiffness, damping });
    const EASE = [0.16, 1, 0.3, 1];
    // one thing comes in: it fades in quickly while it moves the way `move` says (a spring, or a tween)
    const enter = (el, from, delay, move) => {
      animate(el, { opacity: [0, 1] }, { delay, duration: 0.25, ease: "linear" });
      animate(el, from, { delay, ...move });
    };
    // headings rise from below, the line after them is pulled along
    for (const head of $$(".chapter .head")) {
      const parts = [...head.querySelectorAll("h2, p, .kinds, .chips, .links")];
      parts.forEach((p) => { p.style.opacity = 0; });
      once(head, () => parts.forEach((p, i) => enter(p, { y: [28, 0] }, i * 0.07, { duration: 0.7, ease: EASE })), 0.15);
    }
    // the desk: drawn, read, then the widgets land with weight
    const screen = $("#desk-screen"), gl = $$(".gl", screen), dws = $$(".d-w", screen), ask = $(".d-ask", screen);
    gl.forEach((g) => { g.style.transform = g.classList.contains("v") ? "scaleY(0)" : "scaleX(0)"; });
    dws.forEach((d) => { d.style.opacity = 0; });
    tagsBox.style.opacity = 0; ask.style.opacity = 0;
    once(screen, () => {
      enter(ask, { y: [16, 0] }, 0, { duration: 0.4, ease: EASE });
      gl.forEach((g, i) => animate(g, g.classList.contains("v") ? { scaleY: [0, 1] } : { scaleX: [0, 1] }, { delay: 0.25 + i * 0.06, duration: 0.45, ease: EASE }));
      tagsBox.style.opacity = 1;
      $$(".tags b", screen).forEach((t, i) => animate(t, { scale: [0, 1] }, { delay: 0.45 + i * 0.04, ...spring(420, 16) }));
      dws.forEach((d, i) => enter(d, { y: [-110, 0] }, 1.9 + i * 0.12, spring(460, 15)));
      [tagsBox, ...gl].forEach((n) => animate(n, { opacity: [1, 0] }, { delay: 2.7, duration: 0.5 }));
    }, 0.35);
    // the wall: dealt like cards, each one pulling the next
    const tilesW = $$(".tile-w", wall);
    tilesW.forEach((t) => { t.style.opacity = 0; });
    once(wall, () => tilesW.forEach((t, i) => enter(t, { y: [60, 0], rotate: [3, 0] }, i * 0.07, spring(300, 22))), 0.1);
    // the rules come in one under another
    rules.forEach((r) => { r.style.opacity = 0; });
    once($("#rules"), () => rules.forEach((r, i) => enter(r, { x: [-26, 0] }, i * 0.08, spring(380, 26))), 0.3);
    // the market window opens with its shelves filled one after another
    once(mk, () => { mk.style.opacity = 1; drawMarket(true); }, 0.25);
    mk.style.opacity = 0;
    // the number of widgets rolls up to its value
    once(count, () => { const n = widgets.length || 38; animate(0, n, { duration: 0.9, ease: EASE, onUpdate: (v) => { count.textContent = Math.round(v); } }); }, 0.8);
    // free. open. nothing collected.: one line at a time, landing hard
    const vs = $$(".values .v");
    vs.forEach((v) => { v.style.opacity = 0; });
    once($(".values"), () => vs.forEach((v, i) => enter(v, { y: [50, 0], scale: [1.06, 1] }, i * 0.14, spring(420, 26))), 0.35);
  }

  function startStory() {
    if (reduce || !M) {
      // still: the hero on its own, then the three steps and the finished window, one under another
      story.style.height = "100vh";
      const still = $(".story-still");
      still.hidden = false;
      const steps = document.createElement("div");
      steps.className = "steps";
      for (const cap of caps) { cap.style.opacity = 1; cap.style.transform = "none"; cap.style.position = "static"; steps.append(cap); }
      still.append(steps);
      measure();
      still.append(win);
      Object.assign(win.style, { left: "auto", top: "auto", opacity: 1, transform: "none", clipPath: "none" });
      winIn.style.opacity = 1;
      renderInner(1);
      prompt.style.opacity = 1;
      still.append(note); // the demo note right under the window's corner
      Object.assign(note.style, { position: "static", opacity: 1, textAlign: "right", width: win.style.width, margin: "10px auto 0" });
      return;
    }
    M.scroll((p) => render(p), { target: story, offset: ["start start", "end end"] });
    addEventListener("resize", () => { measure(); render(lastP); });
  }

  // ───────────────────────── start ─────────────────────────
  applyLang();
  fillJ();
  document.documentElement.classList.remove("lang-wait");
  typeAsk(false);
  measure();
  render(0);
  fitAll();
  startStory();
  entrances();
  mountClocks();
})();
