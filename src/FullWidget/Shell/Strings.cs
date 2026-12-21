namespace FullWidget.Shell;

/// UI text in Traditional Chinese, Simplified Chinese and English, side by side.
/// The language follows the setting ("auto" = Windows' display language); other languages get English.
static class Strings
{
    /// "zh-TW", "zh-CN" or "en".
    public static string Lang { get; private set; } = "zh-TW";

    /// Takes a culture name such as "zh-HK", "zh-Hans-CN" or "de-DE".
    public static void SetLanguage(string culture)
    {
        var c = culture.ToLowerInvariant();
        Lang = !c.StartsWith("zh") ? "en"
            : c is "zh-cn" or "zh-sg" or "zh-hans" || c.StartsWith("zh-hans") ? "zh-CN"
            : "zh-TW";
    }

    static string T(string tw, string cn, string en) => Lang switch { "zh-CN" => cn, "en" => en, _ => tw };

    public const string AppName = "FullWidget";

    // ── tray & menus ──
    public static string AddWidget => T("添加組件", "添加组件", "Add widget");
    public static string NewWidgetEllipsis => T("新建組件…", "新建组件…", "New widget…");
    public static string MyWidgets => T("我的組件", "我的组件", "My widgets");
    public static string CategoryTime => T("時間", "时间", "Time");
    public static string CategoryWeather => T("天氣", "天气", "Weather");
    public static string CategorySystem => T("系統", "系统", "System");
    public static string CategoryProductivity => T("效率", "效率", "Productivity");
    public static string CategoryInfo => T("資訊", "资讯", "Info");
    public static string CategoryMedia => T("媒體與裝飾", "媒体与装饰", "Media & decor");
    public static string CategoryOther => T("其他", "其他", "Other");
    public static string LockAll => T("鎖定全部組件", "锁定全部组件", "Lock all widgets");
    public static string HideAll => T("隱藏全部組件", "隐藏全部组件", "Hide all widgets");
    public static string Exit => T("退出", "退出", "Quit");
    public static string ControlCenter => T("控制中心", "控制中心", "Control Center");
    public static string OpenControlCenter => T("打開控制中心", "打开控制中心", "Open Control Center");
    public static string WidgetSettings => T("設定…", "设置…", "Settings…");
    public static string SettingsEllipsis => T("設定…", "设置…", "Settings…");
    public static string ArrangeMode => T("排列模式", "排列模式", "Arrange mode");
    public static string Theme => T("主題", "主题", "Theme");
    public static string FollowGlobalShort => T("跟隨全局", "跟随全局", "Global theme");
    public static string Card => T("卡片", "卡片", "Card");
    public static string Locate => T("定位", "定位", "Locate");
    public static string RemoveConfirmShort => T("再按一次移除", "再按一次移除", "Click again to remove");
    public static string Lock => T("鎖定位置", "锁定位置", "Lock position");
    public static string Layer => T("層級", "层级", "Layer");
    public static string StyleTransparent => T("透明", "透明", "Clear");
    public static string StyleFrosted => T("毛玻璃", "毛玻璃", "Frosted");
    public static string StyleSnapshot => T("快照", "快照", "Snapshot");
    public static string RetakeBackdrop => T("重新截取背景", "重新截取背景", "Retake the background");
    public static string BackdropUnsupported => T("這台電腦的 Windows 太舊，快照卡片需要 Windows 10 2004 或更新版本。", "这台电脑的 Windows 太旧，快照卡片需要 Windows 10 2004 或更新版本。", "The snapshot card needs Windows 10 2004 or later.");
    public static string Shadow => T("陰影", "阴影", "Shadow");
    public static string ClickThrough => T("滑鼠穿透", "鼠标穿透", "Click-through");
    public static string Reload => T("重新載入", "重新加载", "Reload");
    public static string DevTools => T("開發者工具", "开发者工具", "Developer tools");
    public static string Remove => T("移除", "移除", "Remove");
    public static string TurnOff => T("關閉這個組件", "关闭这个组件", "Turn this widget off");
    public static string IsOff => T("已關閉", "已关闭", "Off");
    public static string LayerTopShort => T("置頂", "置顶", "Top");
    public static string LayerNormalShort => T("普通", "普通", "Normal");
    public static string LayerDesktopShort => T("桌面", "桌面", "Desktop");
    public static string LayerDesktop => T("桌面層", "桌面层", "Desktop");
    public static string AlreadyHave(int n) => string.Format(T("已有 {0}", "已有 {0}", "{0} placed"), n);
    public static string TrayHeader(string version, int n) =>
        string.Format(T("v{0} · 桌面上有 {1} 個組件", "v{0} · 桌面上有 {1} 个组件", "v{0} · {1} widgets on the desktop"), version, n);

    // ── notices ──
    public static string ClickThroughTip => T(
        "已開啟滑鼠穿透：點擊會穿過「{0}」。\n要關閉，請在托盤圖標 → 我的組件 中取消。",
        "已开启鼠标穿透：点击会穿过“{0}”。\n要关闭，请在托盘图标 → 我的组件 中取消。",
        "Click-through is on: clicks pass through \"{0}\".\nTo turn it off, use the tray icon → My widgets.");
    public static string AlreadyRunning => T("FullWidget 已在運行，可在系統托盤找到它。", "FullWidget 已在运行，可在系统托盘找到它。", "FullWidget is already running. You'll find it in the system tray.");
    public static string WidgetsRecovered => T("組件停止回應了，FullWidget 已自動重新啟動。", "组件停止响应了，FullWidget 已自动重新启动。", "The widgets stopped answering, so FullWidget restarted itself.");
    public static string WidgetsStoppedAgain => T("組件又停止回應了。為了不一直重啟，這次沒有自動重新啟動：點這則通知重新啟動 FullWidget。", "组件又停止响应了。为了不一直重启，这次没有自动重新启动：点这条通知重新启动 FullWidget。", "The widgets stopped answering again. So as not to keep restarting, FullWidget didn't restart itself this time: click here to restart it.");
    public static string FirstRun => T("FullWidget 在這裏。左鍵點圖標打開控制中心，右鍵打開選單。", "FullWidget 在这里。左键点图标打开控制中心，右键打开菜单。", "FullWidget lives here. Click the icon for the Control Center, right-click for the menu.");
    public static string RestartNeeded => T("此設定需要重新啟動 FullWidget 才會生效。現在重新啟動嗎？", "此设置需要重新启动 FullWidget 才会生效。现在重新启动吗？", "FullWidget needs to restart for this setting. Restart now?");
    public static string NoWebView2 => T(
        "找不到 Microsoft Edge WebView2 Runtime。\n請先安裝：https://go.microsoft.com/fwlink/p/?LinkId=2124703",
        "找不到 Microsoft Edge WebView2 Runtime。\n请先安装：https://go.microsoft.com/fwlink/p/?LinkId=2124703",
        "Microsoft Edge WebView2 Runtime was not found.\nInstall it first: https://go.microsoft.com/fwlink/p/?LinkId=2124703");
    public static string StartFailed => T("FullWidget 啟動失敗：{0}", "FullWidget 启动失败：{0}", "FullWidget could not start: {0}");
    /// Parts of FullWidget that failed to start while the rest did (App.StartAsync).
    public static string PartsFailed(string parts) => string.Format(T("這次沒有啟動：{0}。其他功能照常，詳情記在日誌裏。", "这次没有启动：{0}。其他功能照常，详情记在日志里。", "Not started this time: {0}. Everything else works; the log has the details."), parts);
    public static string PartThemes => T("自訂主題", "自定义主题", "your own themes");
    public static string PartAutoStart => T("開機啟動", "开机启动", "start with Windows");
    public static string PartFileType => T("檔案關聯", "文件关联", "file types");
    public static string PartShortcuts => T("快捷鍵", "快捷键", "shortcuts");
    public static string PartAutomation => T("自動切換", "自动切换", "automation");
    public static string PartHotReload => T("即時重載", "实时重载", "live reload");
    public static string PartUpdates => T("更新檢查", "更新检查", "update checks");
    public static string PartMarket => T("市場", "市场", "the market");
    public static string ListSep => T("、", "、", ", ");
    public static string WidgetMissing => T("組件「{0}」已不存在，對應的實例暫時不會顯示。", "组件“{0}”已不存在，对应的实例暂时不会显示。", "Widget \"{0}\" is missing; its copies won't show for now.");

    // ── windows & dialogs ──
    public static string DocsTitle => T("開發文檔", "开发文档", "Developer guide");
    public static string GuideMissing => T("找不到開發文檔", "找不到开发文档", "The developer guide is missing");
    public static string FilterPrograms => T("程式和捷徑|*.exe;*.lnk;*.url;*.appref-ms;*.bat;*.cmd|所有檔案|*.*", "程序和快捷方式|*.exe;*.lnk;*.url;*.appref-ms;*.bat;*.cmd|所有文件|*.*", "Programs and shortcuts|*.exe;*.lnk;*.url;*.appref-ms;*.bat;*.cmd|All files|*.*");
    public static string FilterImages => T("圖片|*.jpg;*.jpeg;*.png;*.gif;*.webp;*.bmp|所有檔案|*.*", "图片|*.jpg;*.jpeg;*.png;*.gif;*.webp;*.bmp|所有文件|*.*", "Pictures|*.jpg;*.jpeg;*.png;*.gif;*.webp;*.bmp|All files|*.*");
    public static string FilterAll => T("所有檔案|*.*", "所有文件|*.*", "All files|*.*");
    public static string UpdateAvailable(string v) => string.Format(T("FullWidget {0} 可以更新了，點這裏打開設定安裝。", "FullWidget {0} 可以更新了，点这里打开设置安装。", "FullWidget {0} is out. Click here to install it from Settings."), v);
    public static string WidgetUpdate(string name, string v) => string.Format(T("「{0}」有新版本 {1}，點這裏更新。", "“{0}”有新版本 {1}，点这里更新。", "{0} {1} is out. Click here to update it."), name, v);
    public static string WidgetUpdates(int n) => string.Format(T("{0} 個組件有新版本，點這裏更新。", "{0} 个组件有新版本，点这里更新。", "{0} of your widgets have new versions. Click here to update them."), n);
    public static string Updated(string v) => string.Format(T("FullWidget 已更新到 {0}。", "FullWidget 已更新到 {0}。", "FullWidget is now {0}."), v);
    public static string UpdateTo(string v) => string.Format(T("更新到 {0}…", "更新到 {0}…", "Update to {0}…"), v);
    public static string ShortcutInvalid => T("這個組合不能用，需要包含 Ctrl、Alt、Shift 或 Win（F1–F24 可單獨使用）", "这个组合不能用，需要包含 Ctrl、Alt、Shift 或 Win（F1–F24 可单独使用）", "That combination can't be used: include Ctrl, Alt, Shift or Win (F1–F24 work alone)");
    public static string TooManyRules => T("最多 50 條規則", "最多 50 条规则", "50 rules at most");
    public static string ShortcutInUse => T("這個組合已經用在另一個快捷鍵上", "这个组合已经用在另一个快捷键上", "That combination is already used by another shortcut");
    public static string PickPackageTitle => T("選擇要安裝的組件", "选择要安装的组件", "Choose a widget to install");
    public static string PackageFilter => T("FullWidget 組件 (*.fwz)|*.fwz;*.dwz|Zip 壓縮檔 (*.zip)|*.zip", "FullWidget 组件 (*.fwz)|*.fwz;*.dwz|Zip 压缩文件 (*.zip)|*.zip", "FullWidget widget (*.fwz)|*.fwz;*.dwz|Zip archive (*.zip)|*.zip");
    public static string ExportTitle => T("匯出組件", "导出组件", "Export widget");
    public static string ExportFilter => T("FullWidget 組件 (*.fwz)|*.fwz", "FullWidget 组件 (*.fwz)|*.fwz", "FullWidget widget (*.fwz)|*.fwz");

    // ── backups (Core/Backup.cs) ──
    public static string BackupTitle => T("備份到檔案", "备份到文件", "Back up to a file");
    public static string RestoreTitle => T("選擇要還原的備份", "选择要还原的备份", "Choose a backup to restore");
    public static string BackupFilter => T("FullWidget 備份 (*.fwbackup)|*.fwbackup", "FullWidget 备份 (*.fwbackup)|*.fwbackup", "FullWidget backup (*.fwbackup)|*.fwbackup");
    public static string NotABackup => T("這不是 FullWidget 的備份檔案，或者檔案壞了。", "这不是 FullWidget 的备份文件，或者文件坏了。", "That isn't a FullWidget backup, or the file is damaged.");
    public static string BackupFailed => T("沒有備份成功：{0}", "没有备份成功：{0}", "The backup didn't work: {0}");
    public static string Restored(string file) => string.Format(T("已從備份「{0}」還原。還原前的樣子也備份了一份，在控制中心的設定裏。", "已从备份“{0}”还原。还原前的样子也备份了一份，在控制中心的设置里。", "Restored from \"{0}\". What you had before was backed up too: see Settings in the Control Center."), file);
    public static string RestoreFailed => T("沒有還原成功，設定和組件都沒有改變。", "没有还原成功，设置和组件都没有改变。", "The restore didn't work; nothing was changed.");
    public static string ThemeNameEmpty => T("給主題取個名字吧", "给主题取个名字吧", "Give the theme a name");
    public static string ThemePictureKind => T("紋理要用 PNG、JPG、WebP 或 GIF 圖片。", "纹理要用 PNG、JPG、WebP 或 GIF 图片。", "A texture is a PNG, JPG, WebP or GIF picture.");
    public static string ThemeTooLarge => T("主題最大 10 MB，加上「{0}」就超過了。", "主题最大 10 MB，加上“{0}”就超过了。", "A theme can be 10 MB at most; \"{0}\" would take it over that.");
    public static string ThemeFilter => T("FullWidget 主題 (*.fwtheme)|*.fwtheme", "FullWidget 主题 (*.fwtheme)|*.fwtheme", "FullWidget theme (*.fwtheme)|*.fwtheme");
    public static string PictureFilter => T("圖片|*.png;*.jpg;*.jpeg;*.webp;*.gif", "图片|*.png;*.jpg;*.jpeg;*.webp;*.gif", "Pictures|*.png;*.jpg;*.jpeg;*.webp;*.gif");
    public static string FwthemeTypeName => T("FullWidget 主題", "FullWidget 主题", "FullWidget theme");
    public static string ThemeCopyName(string name) => string.Format(T("{0} 的副本", "{0} 的副本", "{0} copy"), name);
    public static string PickThemeTitle => T("選擇要安裝的主題", "选择要安装的主题", "Choose a theme to install");
    public static string ExportThemeTitle => T("匯出主題", "导出主题", "Export the theme");
    public static string PickTextureTitle => T("選擇紋理圖片", "选择纹理图片", "Choose a texture picture");
    public static string BadTheme => T("這個主題的檔案有問題，沒有安裝。", "这个主题的文件有问题，没有安装。", "Something's wrong with this theme's files, so it wasn't installed.");
    public static string CopiedFromStable => T("已複製正式版的設定和組件。正式版那邊沒有改變。", "已复制正式版的设置和组件。正式版那边没有改变。", "The stable FullWidget's settings and widgets are copied over. The stable copy itself is unchanged.");

    // ── layouts (App.SwitchLayout) ──
    public static string Layouts => T("佈局方案", "布局方案", "Layouts");
    public static string LayoutNameTaken => T("已經有同名的方案了", "已经有同名的方案了", "There's a layout with that name already");
    public static string LayoutNameEmpty => T("給方案取個名字吧", "给方案取个名字吧", "Give the layout a name");
    public static string FwzTypeName => T("FullWidget 組件", "FullWidget 组件", "FullWidget widget");
    public static string Allow => T("允許", "允许", "Allow");

    // ── the AI workshop (Workshop/, Windows/WorkshopWindow.cs) ──
    public static string Workshop => T("AI 工坊", "AI 工坊", "AI Workshop");
    public static string WsFixing => T("自動修正（第 {0} 次，最多 {1} 次）：", "自动修正（第 {0} 次，最多 {1} 次）：", "Fixing ({0} of {1}):");
    public static string WsStillWrong => T("還有問題：", "还有问题：", "Still not right:");
    public static string WsStopped => T("已停止。", "已停止。", "Stopped.");
    public static string WsCantStyle => T("這裏寫不進 CSS：選到的地方或填的值裏有 CSS 不能用的字", "这里写不进 CSS：选到的地方或填的值里有 CSS 不能用的字", "That can't go into the CSS: what was picked, or the value, has characters CSS can't take");
    public static string WsBusy => T("AI 正在回答：等它寫完，或者先按停止", "AI 正在回答：等它写完，或者先按停止", "The AI is answering: wait for it, or press Stop first");
    public static string WsFixRequest => T("修正 FullWidget 找到的問題。", "修正 FullWidget 找到的问题。", "Fix the problems FullWidget found.");
    public static string WsMine => T("{0}（我的）", "{0}（我的）", "{0} (mine)");
    public static string MakeWithAi => T("用 AI 做組件…", "用 AI 做组件…", "Make a widget with AI…");
    public static string ChangeWithAi => T("用 AI 改…", "用 AI 改…", "Change it with AI…");
    public static string AiBadAddress => T("AI 服務的地址不對，要是 https 開頭的網址", "AI 服务的地址不对，要是 https 开头的网址", "The AI service's address isn't right: it must start with https");
    public static string AiNoModel => T("還沒選模型", "还没选模型", "No model chosen yet");
    public static string AiKeyMoved => T("這個 AI 服務的地址換了：key 是給 {0} 填的。為了不把它送到別的地方，請在「設定 → AI 工坊」重新填一次", "这个 AI 服务的地址换了：key 是给 {0} 填的。为了不把它发到别的地方，请在“设置 → AI 工坊”重新填一次", "This AI service's address changed: the key was given for {0}. So it doesn't go anywhere else, enter it again under Settings → AI Workshop");
    public static string AiNoKey => T("還沒填這個服務的 key（控制中心 → 設定 → AI 工坊）", "还没填这个服务的 key（控制中心 → 设置 → AI 工坊）", "No key for this service yet (Control Center → Settings → AI Workshop)");
    public static string AiUnreachable => T("連不上 AI 服務：{0}", "连不上 AI 服务：{0}", "Can't reach the AI service: {0}");
    public static string AiTimeout => T("AI 服務太久沒有回應", "AI 服务太久没有回应", "The AI service took too long to answer");
    public static string AiOddAnswer => T("AI 服務的回覆看不懂", "AI 服务的回复看不懂", "The AI service's answer couldn't be read");
    public static string AiBadKey => T("key 不對，或者沒有權限用這個模型", "key 不对，或者没有权限用这个模型", "The key isn't right, or it may not use this model");
    public static string AiNotFound => T("找不到這個模型或地址", "找不到这个模型或地址", "That model or address wasn't found");
    public static string AiLimit => T("帳戶餘額不足，或者 key 的額度用完了", "账户余额不足，或者 key 的额度用完了", "The account is out of credit, or the key's limit is used up");
    public static string AiBusy => T("請求太多，服務暫時不接：免費模型常常這樣，等一會兒再試，或者換一個模型", "请求太多，服务暂时不接：免费模型常常这样，等一会儿再试，或者换一个模型", "Too many requests, so the service is turning them away for now (common with free models): try again in a while, or pick another model");
    public static string AiServer => T("AI 服務那邊出了問題，等一下再試", "AI 服务那边出了问题，等一下再试", "Something's wrong at the AI service; try again later");
    public static string AiCutShort => T("AI 服務還沒寫出回答就到了長度上限：這個模型會先思考，字數不夠用", "AI 服务还没写出回答就到了长度上限：这个模型会先思考，字数不够用", "The AI service reached its length limit before writing an answer: this model thinks first, and ran out of room");
    public static string AiFailed => T("AI 服務沒有成功回覆", "AI 服务没有成功回复", "The AI service didn't answer");
    public static string AiTooLong => T("AI 的回覆太長了（超過 200 萬字），停下來了", "AI 的回复太长了（超过 200 万字），停下来了", "The AI's answer was too long (over 2 million characters), so it was stopped");
    public static string DraftTooBig => T("組件會超過 5 MB，沒有寫進去", "组件会超过 5 MB，没有写进去", "The widget would be over 5 MB, so nothing was written");
    public static string NoDraft => T("這個草稿已經不在了", "这个草稿已经不在了", "That draft is gone");
    public static string NothingInReply => T("回覆裏沒有找到檔案：每個檔案要放在一段程式碼區塊裏，區塊開頭寫檔名，例如 ```js main.js", "回复里没有找到文件：每个文件要放在一段代码块里，代码块开头写文件名，例如 ```js main.js", "No files found in the reply: each file goes in a code block that names it, like ```js main.js");
    public static string ExportFwzTitle => T("匯出組件", "导出组件", "Export the widget");
    public static string MarketRuleId => T("id 要寫成「你的 GitHub 帳號.組件名」，不能用 fullwidget.、user.、my. 開頭", "id 要写成“你的 GitHub 账号.组件名”，不能用 fullwidget.、user.、my. 开头", "The id must look like <github-name>.<widget>, not starting with fullwidget., user. or my.");
    public static string MarketRuleVersion => T("version 要像 1.0.0", "version 要像 1.0.0", "version must look like 1.0.0");
    public static string MarketRuleDescription => T("沒有 description，市場的卡片上會是空白", "没有 description，市场的卡片上会是空白", "No description: its card on the market will be blank");
    public static string MarketRuleAnyHost => T("network:* 可以連到任何網站，審核時會被問", "network:* 可以连到任何网站，审核时会被问", "network:* may reach any website; the reviewer will ask about it");
    public static string MarketRuleLocal => T("{0} 只給自己用的組件，市場不收", "{0} 只给自己用的组件，市场不收", "{0} is only for widgets people keep for themselves; the market doesn't take it");
    public static string MarketRuleUnknown => T("FullWidget 不認識的權限「{0}」", "FullWidget 不认识的权限“{0}”", "Unknown permission \"{0}\"");
    public static string MarketRuleFiles => T("檔案太多（{0} 個，最多 {1}）", "文件太多（{0} 个，最多 {1}）", "Too many files ({0}, at most {1})");
    public static string MarketRuleSize => T("太大（{0} MB，最多 5 MB）", "太大（{0} MB，最多 5 MB）", "Too large ({0} MB, at most 5 MB)");
    public static string MarketRuleFileKind => T("{0}：組件裏不能放這種檔案", "{0}：组件里不能放这种文件", "{0}: a widget can't hold this kind of file");
    public static string MarketRuleRemote => T("{0}：從網上載入程式碼或樣式，市場不收，要把檔案放進組件裏", "{0}：从网上加载代码或样式，市场不收，要把文件放进组件里", "{0}: loads code or styles from the web, which the market doesn't take; put the file in the widget");
    public static string MarketRuleEval => T("{0}：用了 eval 或 new Function，審核時會被問", "{0}：用了 eval 或 new Function，审核时会被问", "{0}: uses eval or new Function; the reviewer will ask about it");
    public static string MarketRuleIcon => T("沒有圖標，市場上會顯示名稱的第一個字", "没有图标，市场上会显示名称的第一个字", "No icon: the market shows the name's first letter");
    public static string MarketRuleGrow => T("size 裏沒有 grow，拉大時內容不會跟著變大", "size 里没有 grow，拉大时内容不会跟着变大", "No grow in size: the content won't grow with the card");

    // ── desks (.fwdesk, Core/Desks.cs) ──
    public static string FwdeskTypeName => T("FullWidget 桌面方案", "FullWidget 桌面方案", "FullWidget desk");
    public static string DeskFilter => T("FullWidget 桌面方案 (*.fwdesk)|*.fwdesk", "FullWidget 桌面方案 (*.fwdesk)|*.fwdesk", "FullWidget desk (*.fwdesk)|*.fwdesk");
    public static string PickDeskTitle => T("選擇要匯入的桌面方案", "选择要导入的桌面方案", "Choose a desk to import");
    public static string ExportDeskTitle => T("匯出桌面方案", "导出桌面方案", "Export the desk");
    public static string DeskNow => T("現在的桌面", "现在的桌面", "The desktop now");
    public static string DeskDefaultName => T("我的桌面", "我的桌面", "My desk");
    public static string DeskBefore => T("原來的桌面", "原来的桌面", "My desktop before");
    public static string BadDesk => T("這不是能用的桌面方案檔案，或者檔案壞了。", "这不是能用的桌面方案文件，或者文件坏了。", "That isn't a desk file FullWidget can use, or the file is damaged.");
    public static string DeskEmpty => T("這個螢幕上沒有組件可以匯出", "这个屏幕上没有组件可以导出", "There are no widgets on this screen to export");
    public static string DeskNoWallpaper => T("讀不到這個螢幕的桌布（純色、幻燈片和 Windows 聚焦沒有圖片檔案）", "读不到这个屏幕的壁纸（纯色、幻灯片和 Windows 聚焦没有图片文件）", "Can't read this screen's wallpaper (a solid colour, a slideshow or Windows Spotlight has no picture file)");
    public static string DeskWallpaperShare => T("附上桌布前，要先確認你有權分享這張圖", "附上壁纸前，要先确认你有权分享这张图", "Before attaching the wallpaper, confirm you may share the picture");
    public static string DeskWallpaperLink => T("來源連結要是 http 或 https 開頭的網址", "来源链接要是 http 或 https 开头的网址", "The source link must be a web address starting with http or https");
    public static string DeskOn => T("開", "开", "On");
    public static string DeskOff => T("關", "关", "Off");
    public static string ScreenName(int n, bool primary) => primary ? string.Format(T("螢幕 {0}（主螢幕）", "屏幕 {0}（主屏幕）", "Screen {0} (main)"), n) : string.Format(T("螢幕 {0}", "屏幕 {0}", "Screen {0}"), n);
    public static string DeskLookTitle(string name) => string.Format(T("「{0}」放在這個螢幕上的樣子", "“{0}”放在这个屏幕上的样子", "\"{0}\" on this screen"), name);
    public static string DeskLookText => T("虛線框是方案裏的組件，現在桌面上的組件不會動。", "虚线框是方案里的组件，现在桌面上的组件不会动。", "Dashed outlines are the desk's widgets; the ones on your desktop stay as they are.");
    public static string DeskApply => T("套用", "应用", "Apply");
    public static string DeskBack => T("回到控制中心", "回到控制中心", "Back to the Control Center");
    public static string DeskBackToWorkshop => T("回到 AI 工坊", "回到 AI 工坊", "Back to the AI Workshop");
    public static string DeskBackToHandshop => T("回到手搓工坊", "回到手搓工坊", "Back to the Workbench");

    // ── the workshop by hand (App.Handshop.cs) ──
    public static string Handshop => T("手搓工坊", "手搓工坊", "Workbench");
    public static string DeskHandName => T("我排的桌面", "我排的桌面", "My desk");
    public static string DeskHandCopy => T("{0}（新排法）", "{0}（新排法）", "{0} (new)");
    public static string DeskHandLookText => T("虛線框是你排的組件，現在桌面上的組件不會動。", "虚线框是你排的组件，现在桌面上的组件不会动。", "Dashed outlines are the widgets you arranged; the ones on your desktop stay as they are.");
    public static string DeskHandEmpty => T("桌面上還沒有組件：從左邊拖一個進來", "桌面上还没有组件：从左边拖一个进来", "No widgets on it yet: drag one in from the left");
    public static string HandWidgetName => T("我的組件", "我的组件", "My widget");
    public static string WsBadFile => T("檔名只能用英文字母、數字、- 和 _，副檔名是 .html、.css、.js、.json、.svg、.md 或 .txt", "文件名只能用英文字母、数字、- 和 _，扩展名是 .html、.css、.js、.json、.svg、.md 或 .txt", "A file name may use letters, digits, - and _, ending in .html, .css, .js, .json, .svg, .md or .txt");
    public static string WsFileThere => T("已經有這個檔案了", "已经有这个文件了", "There is a file by that name already");
    public static string WsCantRemove => T("widget.json 和組件的入口頁不能刪", "widget.json 和组件的入口页不能删", "widget.json and the widget's entry page can't be deleted");

    // ── themes designed in the workshops (Windows/WorkshopWindow.Theme.cs, Workshop/ThemeRules.cs) ──
    public static string WsThemeName => T("我的主題", "我的主题", "My theme");
    public static string DraftThemeTooBig => T("主題會超過 10 MB，沒有寫進去", "主题会超过 10 MB，没有写进去", "The theme would be over 10 MB, so nothing was written");
    public static string WsBadThemeFile => T("檔名只能用英文字母、數字、- 和 _，副檔名是 .css、.json、.svg、.md 或 .txt", "文件名只能用英文字母、数字、- 和 _，扩展名是 .css、.json、.svg、.md 或 .txt", "A file name may use letters, digits, - and _, ending in .css, .json, .svg, .md or .txt");
    public static string WsCantRemoveTheme => T("theme.json 和 theme.css 不能刪", "theme.json 和 theme.css 不能删", "theme.json and theme.css can't be deleted");
    public static string ThemeJsonBad => T("theme.json：{0}", "theme.json：{0}", "theme.json: {0}");
    public static string ThemeHasBase => T("theme.json 寫了 base「{0}」：這裏做的是從零開始的主題，把 base 拿掉", "theme.json 写了 base“{0}”：这里做的是从零开始的主题，把 base 拿掉", "theme.json has a base (\"{0}\"): a theme made here stands on its own, so take base out");
    public static string ThemeBadColor => T("theme.json 的 {0} 要寫成 #rrggbb", "theme.json 的 {0} 要写成 #rrggbb", "theme.json: {0} has to look like #rrggbb");
    public static string ThemeBadNumber => T("theme.json 的 {0} 要是 {1} 到 {2} 的數字", "theme.json 的 {0} 要是 {1} 到 {2} 的数字", "theme.json: {0} has to be a number from {1} to {2}");
    public static string ThemeBadValue => T("theme.json 的 {0} 只能是 {1}", "theme.json 的 {0} 只能是 {1}", "theme.json: {0} can only be {1}");
    public static string ThemeUnknownKey => T("theme.json 的 appearance 裏沒有「{0}」這一項", "theme.json 的 appearance 里没有“{0}”这一项", "theme.json: appearance has no \"{0}\"");
    public static string ThemeMissingColors => T("theme.json 的 appearance 還沒寫：{0}", "theme.json 的 appearance 还没写：{0}", "theme.json: appearance still needs {0}");
    public static string ThemeBraces => T("{0} 的大括號沒有成對，後面的樣式會失效", "{0} 的大括号没有成对，后面的样式会失效", "{0}: its braces don't match, so the rules after that don't work");
    public static string ThemeOutside => T("{0} 連到外面的網址 {1}：字體和圖片要放進主題裏", "{0} 连到外面的网址 {1}：字体和图片要放进主题里", "{0} points to an outside address, {1}: fonts and pictures go inside the theme");
    public static string ThemeNoFile => T("{0} 用到的 {1} 不在主題裏", "{0} 用到的 {1} 不在主题里", "{0} uses {1}, which isn't in the theme");
    public static string ThemeEndless => T("{0} 有無限循環的動畫（infinite）：組件整天開著，會一直耗電", "{0} 有无限循环的动画（infinite）：组件整天开着，会一直耗电", "{0} has an endless animation (infinite): widgets run all day and it would keep using power");
    public static string ThemeReserved => T("{0} 設了 {1}：這個由 FullWidget 給，拿掉它{2}", "{0} 设了 {1}：这个由 FullWidget 给，拿掉它{2}", "{0} sets {1}, which FullWidget gives: take it out{2}");
    public static string ThemeReservedJson => T("，改 theme.json 的 {0}", "，改 theme.json 的 {0}", " and change {0} in theme.json");
    public static string ThemeLightMissing => T("淺色卡片還要在 :root 設好：{0}。預設值是給深色卡片的白線，在淺色上看不見", "浅色卡片还要在 :root 设好：{0}。默认值是给深色卡片的白线，在浅色上看不见", "A light card also has to set, in :root: {0}. Their defaults are white lines for a dark card and can't be seen on a light one");
    public static string ThemeScheme => T("{0}色卡片要在 :root 寫 color-scheme: {1}", "{0}色卡片要在 :root 写 color-scheme: {1}", "A {0} card needs color-scheme: {1} in :root");
    public static string ThemeSchemeLight => T("淺", "浅", "light");
    public static string ThemeSchemeDark => T("深", "深", "dark");
    public static string ThemeShadowCut => T("--w-shadow 伸到卡片外 {0}px：超過 20px 的部分會被視窗切平，縮小偏移或模糊", "--w-shadow 伸到卡片外 {0}px：超过 20px 的部分会被窗口切平，缩小偏移或模糊", "--w-shadow reaches {0}px out of the card: what goes past 20px is cut off straight by the window, so make its offset or blur smaller");
    public static string ThemeLinesHidden => T("{0} 和卡片幾乎同色，看不見：深色卡片用淺色的線，淺色卡片用深色的線", "{0} 和卡片几乎同色，看不见：深色卡片用浅色的线，浅色卡片用深色的线", "{0} can't be told from the card: use light lines on a dark card and dark ones on a light card");
    public static string ThemeLowContrast => T("{0}看不清楚：對比只有 {1}，至少要 {2}", "{0}看不清楚：对比只有 {1}，至少要 {2}", "{0} is hard to see: the contrast is {1} and has to be at least {2}");
    public static string ThemePairText => T("卡片上的文字（textColor）", "卡片上的文字（textColor）", "Text on the card (textColor)");
    public static string ThemePairMuted => T("卡片上的次要文字（--w-fg-muted）", "卡片上的次要文字（--w-fg-muted）", "Secondary text on the card (--w-fg-muted)");
    public static string ThemePairOnAccent => T("強調色上面的字（--w-on-accent）", "强调色上面的字（--w-on-accent）", "Text on the accent colour (--w-on-accent)");
    public static string ThemePairAccent => T("卡片上的強調色（accentColor）", "卡片上的强调色（accentColor）", "The accent colour on the card (accentColor)");
    public static string ThemeClearCard => T("卡片幾乎透明（backgroundOpacity {0}），字會直接落在桌布上：設 --w-text-shadow，或把不透明度調到 0.4 以上", "卡片几乎透明（backgroundOpacity {0}），字会直接落在壁纸上：设 --w-text-shadow，或把不透明度调到 0.4 以上", "The card is almost clear (backgroundOpacity {0}), so text lies right on the wallpaper: set --w-text-shadow, or raise the opacity to 0.4 or more");
    public static string MarketThemeId => T("id 要寫成「你的 GitHub 帳號.主題名」，不能用 fullwidget.、user.、my. 開頭", "id 要写成“你的 GitHub 账号.主题名”，不能用 fullwidget.、user.、my. 开头", "The id must look like <github-name>.<theme>, not starting with fullwidget., user. or my.");
    public static string MarketThemeFont => T("帶了字體就要附上它的授權檔（例如 fonts/OFL.txt）", "带了字体就要附上它的授权文件（例如 fonts/OFL.txt）", "Fonts must come with their licence file (such as fonts/OFL.txt)");
    public static string MarketThemeFileKind => T("{0}：主題裏只放 CSS、字體、圖片和說明", "{0}：主题里只放 CSS、字体、图片和说明", "{0}: a theme holds CSS, fonts, pictures and text only");
    public static string MarketThemeSize => T("太大（{0} MB，最多 10 MB）", "太大（{0} MB，最多 10 MB）", "Too large ({0} MB, at most 10 MB)");
    public static string MarketThemeContent => T("{0} 用 content: 放了字：審核時會看有沒有改掉組件的文字", "{0} 用 content: 放了字：审核时会看有没有改掉组件的文字", "{0} puts words in with content: the reviewer will look at whether it changes a widget's text");

    // ── one sentence, a whole desk (App.DeskAi.cs) ──
    public static string DeskAiName => T("AI 排的桌面", "AI 排的桌面", "AI desk");
    public static string DeskAiLookText => T("虛線框是 AI 排的組件，現在桌面上的組件不會動。", "虚线框是 AI 排的组件，现在桌面上的组件不会动。", "Dashed outlines are the widgets the AI chose; the ones on your desktop stay as they are.");
    public static string DeskAiSayHint => T("再說一句來改，例如「時鐘大一點」", "再说一句来改，例如“时钟大一点”", "Say what to change, e.g. \"a bigger clock\"");
    public static string DeskAiSay => T("改", "改", "Change");
    public static string DeskAiChanging => T("AI 正在改…", "AI 正在改…", "The AI is changing it…");
    public static string DeskAiNoPlan => T("AI 的回答裏沒有能用的桌面。再試一次，或者換個說法。", "AI 的回答里没有能用的桌面。再试一次，或者换个说法。", "The AI's answer had no desk FullWidget can use. Try again, or say it another way.");
    public static string DeskAiNoRequest => T("先說說想要什麼樣的桌面", "先说说想要什么样的桌面", "Say what kind of desk you want first");
    public static string DeskNotInstalled => T("還沒安裝", "还没安装", "Not installed yet");

    // ── errors shown in the control center ──
    public static string NotInstalled => T("這個組件沒有安裝", "这个组件没有安装", "This widget isn't installed");
    public static string NeedsPermission => T("這個組件需要先允許權限", "这个组件需要先允许权限", "This widget's permissions must be allowed first");
    public static string BuiltinCantExport => T("內建組件不能匯出", "内置组件不能导出", "Built-in widgets can't be exported");
    public static string BuiltinCantUninstall => T("內建組件不能解除安裝", "内置组件不能卸载", "Built-in widgets can't be uninstalled");
    public static string ExportFailed => T("匯出失敗：{0}", "导出失败：{0}", "Export failed: {0}");
    public static string CreateFailed => T("建立失敗：{0}", "创建失败：{0}", "Could not create it: {0}");
    public static string InstallFailed => T("安裝失敗：{0}", "安装失败：{0}", "Install failed: {0}");
    public static string ReportAiTitle => T("AI 做出的內容有問題", "AI 做出的内容有问题", "Something an AI made isn't right");
    public static string ReportAiBody => T(
        "用的是哪個 AI 服務和模型：\n你請它做什麼：\nAI 做出了什麼、哪裏不妥：\n\n（請不要貼上 key 或其他私人資料。）",
        "用的是哪个 AI 服务和模型：\n你请它做什么：\nAI 做出了什么、哪里不妥：\n\n（请不要贴上 key 或其他私人资料。）",
        "Which AI service and model:\nWhat you asked for:\nWhat the AI made, and what's wrong with it:\n\n(Please don't paste your key or anything private.)");
    public static string FromMarket => T("來自 FullWidget 市場", "来自 FullWidget 市场", "From the FullWidget Market");
    public static string MarketUnreachable => T("連不上 FullWidget 市場，請檢查網路後再試", "连不上 FullWidget 市场，请检查网络后再试", "Can't reach the FullWidget Market. Check the network and try again");
    public static string MarketNoSuchWidget => T("FullWidget 市場裏沒有這個了，請重新整理", "FullWidget 市场里没有这个了，请刷新", "That's no longer on the FullWidget Market. Refresh the list");
    public static string MarketBadPackage => T("下載的組件和市場清單對不上，為了安全沒有安裝", "下载的组件和市场列表对不上，为了安全没有安装", "The downloaded widget doesn't match the market's list, so it wasn't installed");
    public static string AlreadyHandled => T("這個安裝已經處理過了", "这个安装已经处理过了", "This install was already handled");
    public static string NotLoadedSeeLog => T("組件沒有載入，請查看日誌", "组件没有加载，请查看日志", "The widget didn't load; see the log");

    // ── widget folders that don't load (catalog) ──
    public static string ReservedId => T("id「{0}」以 {1} 開頭，這是內建組件專用的", "id“{0}”以 {1} 开头，这是内置组件专用的", "id \"{0}\" starts with {1}, which is reserved for built-in widgets");
    public static string DuplicateId => T("id「{0}」和「{1}」重複了，每個組件的 id 要不一樣", "id“{0}”和“{1}”重复了，每个组件的 id 要不一样", "id \"{0}\" is also used by \"{1}\"; every widget needs its own id");
    public static string JsonError => T("widget.json {0}格式有誤{1}：{2}", "widget.json {0}格式有误{1}：{2}", "widget.json {0}is not valid JSON{1}: {2}");
    public static string LineN => T("第 {0} 行", "第 {0} 行", "line {0} ");
    public static string HintComma => T("（多半是上一行結尾少了逗號）", "（多半是上一行结尾少了逗号）", " (probably a missing comma at the end of the line above)");
    public static string HintColon => T("（名稱後面要有冒號）", "（名称后面要有冒号）", " (a name needs a colon after it)");
    public static string HintQuotes => T("（文字要用英文雙引號包起來）", "（文字要用英文双引号包起来）", " (text needs straight double quotes)");
    public static string HintType => T("（這一項的類型不對，例如該用 [ ] 的地方用了文字）", "（这一项的类型不对，例如该用 [ ] 的地方用了文字）", " (wrong kind of value, e.g. text where a [ ] list belongs)");
    public static string HintBrackets => T("（大括號或中括號沒有成對）", "（大括号或中括号没有成对）", " (unbalanced braces or brackets)");
    public static string CantRead => T("讀不到 widget.json：{0}", "读不到 widget.json：{0}", "Can't read widget.json: {0}");
    public static string EmptyManifest => T("widget.json 是空的", "widget.json 是空的", "widget.json is empty");
    public static string MissingId => T("widget.json 缺少 id", "widget.json 缺少 id", "widget.json has no id");
    public static string BadId => T("id「{0}」不符合規則：只能用小寫英文字母、數字和 . _ -，長 2–64 個字元", "id“{0}”不符合规则：只能用小写英文字母、数字和 . _ -，长 2–64 个字符", "id \"{0}\" isn't valid: use lowercase letters, digits and . _ -, 2–64 characters");
    public static string NoEntry => T("找不到入口檔案「{0}」（widget.json 的 entry）", "找不到入口文件“{0}”（widget.json 的 entry）", "Entry file \"{0}\" not found (\"entry\" in widget.json)");
    public static string SettingNoKey => T("settings 裏有一項沒有 key", "settings 里有一项没有 key", "A setting has no key");
    public static string SettingDupKey => T("settings 裏的 key「{0}」重複了", "settings 里的 key“{0}”重复了", "Setting key \"{0}\" appears twice");

    // ── packages ──
    public static string FileNotFound => T("找不到這個檔案", "找不到这个文件", "File not found");
    public static string PackageTooLarge => T("檔案太大（上限 64 MB）", "文件太大（上限 64 MB）", "The file is too large (64 MB limit)");
    public static string NotAWidget => T("裏面沒有 widget.json，不是 FullWidget 組件", "里面没有 widget.json，不是 FullWidget 组件", "There's no widget.json inside; it isn't a FullWidget widget");
    public static string ReservedInstall => T("id「{0}」是內建組件專用的，不能安裝", "id“{0}”是内置组件专用的，不能安装", "id \"{0}\" is reserved for built-in widgets");
    public static string Corrupt => T("檔案已損壞，或不是 zip 格式", "文件已损坏，或不是 zip 格式", "The file is damaged or isn't a zip file");
    public static string TooManyFiles => T("檔案數量太多（上限 {0} 個）", "文件数量太多（上限 {0} 个）", "Too many files (limit {0})");
    public static string UnpackedTooLarge => T("解壓後太大（上限 256 MB）", "解压后太大（上限 256 MB）", "Too large when unpacked (256 MB limit)");
    public static string UnsafePath => T("檔案路徑不安全：{0}", "文件路径不安全：{0}", "Unsafe file path: {0}");
    public static string CantOverwriteBuiltin => T("不能覆蓋內建組件", "不能覆盖内置组件", "A built-in widget can't be replaced");

    // ── new widget ──
    public static string EnterName => T("請輸入名稱", "请输入名称", "Enter a name");
    public static string NameTooLong => T("名稱太長（最多 40 個字）", "名称太长（最多 40 个字）", "The name is too long (40 characters at most)");
    public static string PluginNameRequired => T("給插件起個名字", "给插件起个名字", "Give the plugin a name");
    public static string PackageLocalOnly => T("這個組件要求「{0}」：執行本機命令和使用插件只給你自己寫的組件，不能從安裝包或 FullWidget 市場安裝。", "这个组件要求“{0}”：执行本机命令和使用插件只给你自己写的组件，不能从安装包或 FullWidget 市场安装。", "This widget asks for \"{0}\": running commands and using plugins is only for widgets you write yourself, not ones installed from a package or the FullWidget Market.");
    public static string NoTemplate => T("找不到組件模板", "找不到组件模板", "The widget template is missing");
}
