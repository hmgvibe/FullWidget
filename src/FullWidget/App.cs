using System.Diagnostics;
using System.Globalization;
using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Native;
using FullWidget.Providers;
using FullWidget.Shell;
using FullWidget.Windows;
using Microsoft.Web.WebView2.Core;
using Microsoft.Win32;

namespace FullWidget;

/// The running application: owns config, the WebView2 environment, every widget window and the tray.
sealed partial class App : ApplicationContext
{
    /// "1.6.0", or with its pre-release part for a preview ("2.0.0-preview.1", see Core/Channel.cs).
    public static readonly string Version = Channel.Version;

    public ConfigStore Config { get; } = new();
    public Catalog Catalog { get; } = new();
    public StorageStore Storage { get; } = new();
    public SystemMonitor Monitor { get; } = new();
    public Notifier Notifier { get; }
    public AudioVolume Audio { get; }
    public MediaSession Media { get; }
    public Market Market { get; }
    /// The user's own plugins (Core/Plugins.cs) and the commands their widgets run (Providers/Commands.cs).
    public Plugins Plugins { get; }
    public Commands Commands { get; } = new();
    public Updater Updater { get; }
    /// Gives unused memory back to Windows after start and after big changes (Shell/MemoryTrim.cs).
    public MemoryTrim Trim { get; }
    public WidgetBridge Bridge { get; }
    public CoreWebView2Environment? Env { get; private set; }
    /// System-wide shortcuts; null until start-up has finished.
    public Hotkeys? Keys { get; private set; }

    readonly Dictionary<string, WidgetWindow> windows = new();
    readonly SynchronizationContext ui;
    readonly TrayIcon tray;
    public TrayIcon Tray => tray;
    readonly string? dataDirArg;
    /// The --data-dir this copy was started with, if any.
    public string? DataDirArg => dataDirArg;
    bool exiting;
    /// FullWidget is closing: its windows go one after another.
    public bool Exiting => exiting;

    public App(string pipeName, string? dataDirArg, string? startupCommand)
    {
        ui = SynchronizationContext.Current ?? throw new InvalidOperationException("no UI context");
        this.dataDirArg = dataDirArg;
        AutoStart.DataDirArg = dataDirArg;
        Bridge = new WidgetBridge(this);
        tray = new TrayIcon(this);
        Notifier = new Notifier(tray.Notify);
        Audio = new AudioVolume(this);
        Media = new MediaSession(this);
        Market = new Market(this);
        Plugins = new Plugins(this);
        Updater = new Updater(this);
        Trim = new MemoryTrim(() => Env);
        menuIdle.Tick += (_, _) => ReleaseMenu();
        CommandChannel.Listen(pipeName, cmd => Post(() => Execute(cmd)));
        SystemEvents.DisplaySettingsChanged += OnDisplayChanged;
        SystemEvents.SessionSwitch += OnSessionSwitch;
        SystemEvents.PowerModeChanged += OnPowerModeChanged;
        displaySettle.Tick += (_, _) => { displaySettle.Stop(); PlaceAll(); };
        SystemEvents.UserPreferenceChanged += OnUserPreferenceChanged;
        marginWatch.Tick += (_, _) => WatchMargins();
        marginWatch.Start();
        showDesktop = new Shell.ShowDesktop(shown =>
        {
            Log.Info(shown ? "Show desktop: widgets on top" : "Show desktop over: widgets back above the desktop");
            // from the bottom up: each one goes on top of the ones before, so the order stays
            foreach (var w in BottomUp(windows.Values)) w.SettleDesktopLayer();
        });
        wake = new Shell.Wake(OnWake);
        fullscreenWatch.Tick += (_, _) => { WatchFullscreen(); showDesktop.Check(); wake.Tick(); WatchScreens(); };
        fullscreenWatch.Start();
        _ = StartAsync(startupCommand);
    }

    // The invisible shadow margin around a card must not swallow clicks meant for what's behind.
    // Checked only when the mouse has moved, which costs next to nothing.
    readonly System.Windows.Forms.Timer marginWatch = new() { Interval = 30 };
    /// Places widgets again once monitors have settled after a change.
    readonly System.Windows.Forms.Timer displaySettle = new() { Interval = 2000 };
    Point lastCursor = new(int.MinValue, int.MinValue);

    void WatchMargins()
    {
        Win32.GetCursorPos(out var c);
        var p = new Point(c.X, c.Y);
        if (p == lastCursor) return;
        lastCursor = p;
        foreach (var w in windows.Values)
        {
            if (!w.HasMargin) continue;
            w.SetMarginPassThrough(w.WindowRect().Contains(p) && !w.CardRect().Contains(p));
        }
    }

    // ── full-screen pause ──
    // A game, video or slideshow filling a monitor: widgets there would either sit on top of it
    // (top layer) or keep drawing unseen underneath. Either way they hide and stop until it ends.
    readonly System.Windows.Forms.Timer fullscreenWatch = new() { Interval = 1500 };
    Shell.ShowDesktop? showDesktop;

    /// Show desktop (Win+D) has the desktop in front of every app: desktop-layer widgets go on top.
    public bool DesktopShown => showDesktop?.Shown == true;

    readonly Shell.Wake wake;

    /// The PC woke from sleep, or the internet came back: widgets that fetch things try again now
    /// (widget.onWake, widget.keepFresh), and so do the update checks that couldn't get through.
    void OnWake(string reason)
    {
        Log.Info($"Wake ({reason}): telling {windows.Count} widget(s)");
        Health?.Quiet(TimeSpan.FromMinutes(1)); // pages may take a moment after a wake
        foreach (var w in windows.Values) w.Send("wake", new { reason });
        Market.OnWake();
        Updater.OnWake();
    }

    /// The widgets in their stacking order on screen, lowest first.
    static List<WidgetWindow> BottomUp(IEnumerable<WidgetWindow> all)
    {
        var byHandle = all.Where(w => w.Handle != IntPtr.Zero).ToDictionary(w => w.Handle);
        var order = new List<WidgetWindow>();
        for (var h = Native.Win32.GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = Native.Win32.GetWindow(h, 2 /* GW_HWNDNEXT */))
            if (byHandle.Remove(h, out var w)) order.Add(w);
        order.Reverse();
        order.AddRange(byHandle.Values);
        return order;
    }
    Rectangle? fullscreen;
    static readonly HashSet<string> ShellClasses = new() { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };

    void WatchFullscreen()
    {
        Rectangle? now = Config.Data.PauseOnFullscreen ? FullscreenMonitor() : null;
        if (now == fullscreen) return;
        fullscreen = now;
        Log.Info(now is { } r ? $"Full-screen app on {r}; pausing widgets there" : "Full-screen app gone; widgets back");
        foreach (var w in windows.Values) w.SetPaused(now is { } m && m.Contains(Center(w.CardRect())));
    }

    static Point Center(Rectangle r) => new(r.X + r.Width / 2, r.Y + r.Height / 2);

    /// The monitor covered by the foreground window, if that window is another app's full-screen one.
    internal static Rectangle? FullscreenMonitor()
    {
        var fg = Win32.GetForegroundWindow();
        if (fg == IntPtr.Zero || !Win32.IsWindowVisible(fg) || Win32.IsIconic(fg)) return null;
        // A maximized window or one with a title bar is ordinary work, even when an auto-hiding
        // taskbar lets it cover the whole screen.
        const long WS_CAPTION = 0x00C00000;
        if (Win32.IsZoomed(fg) || (Win32.GetWindowLongPtr(fg, -16).ToInt64() & WS_CAPTION) == WS_CAPTION) return null;
        Win32.GetWindowThreadProcessId(fg, out uint pid);
        if (pid == Environment.ProcessId) return null;
        var cls = new System.Text.StringBuilder(64);
        Win32.GetClassName(fg, cls, 64);
        if (ShellClasses.Contains(cls.ToString())) return null; // the desktop itself covers the screen too
        if (!Win32.GetWindowRect(fg, out var wr)) return null;
        var rect = Rectangle.FromLTRB(wr.Left, wr.Top, wr.Right, wr.Bottom);
        var screen = Screen.FromHandle(fg).Bounds;
        return rect.Contains(screen) ? screen : null;
    }

    /// The user closed the first-start hint in the control center: it never comes back.
    public void DismissFirstRunHint()
    {
        Config.Data.FirstRunHint = false;
        Config.SaveSoon();
    }

    public void SetPauseOnFullscreen(bool on)
    {
        Config.Data.PauseOnFullscreen = on;
        Config.SaveSoon();
        WatchFullscreen();
    }

    /// The gap widgets are lined up with (AppConfig.SnapGap), in DIP; null puts back the default.
    /// Widgets already placed stay where they are: it's for the next time they're lined up.
    public void SetSnapGap(double? dip)
    {
        Config.Data.SnapGap = Math.Round(Math.Clamp(dip ?? AppConfig.DefaultSnapGap, 0, AppConfig.MaxSnapGap));
        Config.SaveSoon();
    }

    /// The colour of FullWidget's own windows (Windows/UiAccent.cs): "#rrggbb", "system", or null for
    /// the default.
    public void SetUiAccent(string? color)
    {
        Config.Data.UiAccent = UiAccent.Clean(color);
        UiAccent.Use(Config.Data.UiAccent);
        Config.SaveSoon();
    }

    /// All widget windows, in config order.
    public IEnumerable<WidgetWindow> Windows =>
        Config.Data.Instances.Select(i => windows.GetValueOrDefault(i.Id)).OfType<WidgetWindow>();

    /// Runs an action on the UI thread, after the current message is handled.
    public void Post(Action action) => ui.Post(_ =>
    {
        try { action(); }
        catch (Exception ex) { Log.Error("UI callback failed", ex); }
    }, null);

    async Task StartAsync(string? startupCommand)
    {
        try
        {
            // how long each stage takes, for the one "Startup:" line in the log
            var sinceLaunch = DateTime.Now - System.Diagnostics.Process.GetCurrentProcess().StartTime;
            var clock = System.Diagnostics.Stopwatch.StartNew();
            // a backup the user chose to restore, unpacked before the restart (Core/Backup.cs)
            var restored = Backup.ApplyStaged(out bool restoreFailed);
            Config.Load();
            ApplyLanguage();
            if (restored == Backup.FromStable)
            {
                // the stable copy's settings don't know this one asked already
                Config.Data.CopyFromStableAsked = true;
                Config.SaveSoon();
                Post(() => tray.Balloon(Strings.CopiedFromStable));
            }
            else if (restored != null) Post(() => tray.Balloon(Strings.Restored(restored)));
            else if (restoreFailed) Post(() => tray.Balloon(Strings.RestoreFailed));
            var configMs = clock.ElapsedMilliseconds;
            Themes.Load();
            UiAccent.Use(Config.Data.UiAccent);
            Part(Strings.PartThemes, WatchThemes);
            Part(null, Packages.CleanStaging);
            Part(Strings.PartAutoStart, AutoStart.Repair);
            Catalog.Scan();
            // Test profiles (--data-dir) never claim the file type for themselves, and a preview
            // only when the user turns it on there (Shell/FileAssociation.cs).
            if (Config.Data.FileAssociation && dataDirArg == null && !Channel.IsPreview) Part(Strings.PartFileType, () => FileAssociation.Register(null, takeOver: false));

            try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
            catch (WebView2RuntimeNotFoundException)
            {
                Log.Error("Startup failed: no WebView2 runtime");
                GiveUp(Strings.NoWebView2);
                return;
            }

            // WebView2 loads this the first time a screen reader or similar looks at a page, and
            // the whole app goes down if that fails (FullWidget#6). Load it from System32 now.
            if (Native.Win32.LoadLibraryEx("UIAutomationCore.dll", IntPtr.Zero, Native.Win32.LOAD_LIBRARY_SEARCH_SYSTEM32) == IntPtr.Zero)
                Log.Warn($"UIAutomationCore.dll could not be loaded (error {System.Runtime.InteropServices.Marshal.GetLastWin32Error()})");

            // One environment for all widgets. --process-per-site lets every widget share one
            // renderer process, since they all live under *.widgets.local.
            var setupMs = clock.ElapsedMilliseconds - configMs;
            LowResourceActive = Config.Data.LowResourceMode;
            var args = "--process-per-site" + (LowResourceActive ? " --disable-gpu" : "");
            Env = await CoreWebView2Environment.CreateAsync(null, Paths.WebViewDataDir, new CoreWebView2EnvironmentOptions(args));
            Env.BrowserProcessExited += (_, e) =>
            {
                if (!exiting) Log.Warn($"WebView2 browser process exited: {e.BrowserProcessExitKind}");
            };
            Log.Info($"WebView2 {Env.BrowserVersionString}, args: {args}");
            var envMs = clock.ElapsedMilliseconds - configMs - setupMs;

            if (!Config.Data.FirstRunDone)
            {
                CreateDefaultLayout();
                Config.Data.FirstRunDone = true;
                Config.Data.FirstRunHint = true;
                Config.SaveSoon();
                tray.Balloon(Strings.FirstRun);
                // the icon is usually hidden in the overflow on Windows 11: open the control center
                Post(() => OpenControlCenter(page: "mine"));
            }
            // a preview's first start next to a stable FullWidget: ask whether to copy its settings
            if (OfferCopyFromStable) Post(() => OpenControlCenter(page: "settings"));
            var widgetsFrom = clock.ElapsedMilliseconds;
            foreach (var inst in Config.Data.Instances.ToList()) Part(null, () => Open(inst), $"widget {inst.Id} ({inst.Widget})");
            Log.Info($"Started with {windows.Count} widget(s)");
            var widgetsMs = clock.ElapsedMilliseconds - widgetsFrom;
            Part(Strings.PartShortcuts, () => { Keys = new Hotkeys(RunShortcut); ApplyKeys(); });
            if (!Part(Strings.PartAutomation, StartAutomation)) autoTimer.Stop();

            if (Config.Data.DeveloperMode) Part(Strings.PartHotReload, StartHotReload);
            Part(null, StartHealthCheck, "the widgets' health check");

            Trim.Soon();

            Part(Strings.PartUpdates, Updater.Start);
            Part(Strings.PartMarket, Market.Start);
            if (!string.IsNullOrEmpty(startupCommand)) Part(null, () => Execute(startupCommand), "the start-up command");
            // one line per start: the stages add up to the total, which also counts the time before App started
            Log.Info($"Startup: launch {(long)sinceLaunch.TotalMilliseconds} ms, config {configMs} ms, themes and widget scan {setupMs} ms, WebView2 env {envMs} ms, "
                + $"widgets {widgetsMs} ms ({windows.Count}), the rest {clock.ElapsedMilliseconds - configMs - setupMs - envMs - widgetsMs} ms, total {(long)sinceLaunch.TotalMilliseconds + clock.ElapsedMilliseconds} ms");
            if (partsFailed.Count > 0) tray.Balloon(Strings.PartsFailed(string.Join(Strings.ListSep, partsFailed)));
        }
        catch (Exception ex)
        {
            Log.Error("Startup failed", ex);
            GiveUp(string.Format(Strings.StartFailed, ex.Message));
        }
    }

    readonly List<string> partsFailed = new();

    /// Checks that the widgets' pages still answer, and restarts FullWidget when none does (Shell/ChannelHealth.cs).
    public ChannelHealth? Health { get; private set; }

    void StartHealthCheck()
    {
        Health = new ChannelHealth(() => windows.Values, extra => Post(() => Restart(extra)), (text, click) => tray.Balloon(text, click));
        if (ChannelHealth.RecoveredAt != null)
        {
            Log.Info("Started again because the widgets had stopped answering");
            tray.Balloon(Strings.WidgetsRecovered);
        }
    }

    /// Starts a part FullWidget can do without: when it fails, that's written to the log, the
    /// user is told which part (named: null for housekeeping they wouldn't know of) and the rest
    /// starts anyway. False when it failed.
    bool Part(string? name, Action start, string? what = null)
    {
        try { start(); return true; }
        catch (Exception ex)
        {
            Log.Error($"Startup: {what ?? name ?? start.Method.Name} failed", ex);
            if (name != null && !partsFailed.Contains(name)) partsFailed.Add(name);
            return false;
        }
    }

    /// FullWidget can't start: says why and ends. From a message of its own, after the message
    /// loop is running: start-up runs partly before the loop starts (where ending the thread is
    /// lost) and partly inside WebView2's callback, whose own loop can swallow the quit message,
    /// which left a process with no windows that never ended. The quit is backed by
    /// ExitThreadCore's watchdog in any case.
    void GiveUp(string message) => Post(() =>
    {
        MessageBox.Show(message, Strings.AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
        ExitThread();
    });

    void CreateDefaultLayout()
    {
        foreach (var id in new[] { "fullwidget.clock", "fullwidget.weather", "fullwidget.sysinfo" })
            if (Catalog.Find(id) is { } m) AddInstance(m);
    }

    // ───────────────────────── instances ─────────────────────────

    WidgetWindow? Open(InstanceConfig inst)
    {
        if (inst.Off) return null;
        var m = Catalog.Find(inst.Widget);
        if (m == null)
        {
            Log.Warn(string.Format(Strings.WidgetMissing, inst.Widget));
            return null;
        }
        if (inst.Width <= 0) inst.Width = m.Size.Width;
        if (inst.Height <= 0) inst.Height = m.Size.Height;
        var w = new WidgetWindow(this, inst, m);
        w.ShowAt(StandIn(inst, null));
        w.Lost += OnWindowLost;
        windows[inst.Id] = w;
        w.Create();
        if (fullscreen is { } f && f.Contains(Center(w.CardRect()))) w.SetPaused(true);
        AutoOpened(w);
        if (Glancing) w.Glance(true);
        Trim.Soon();
        return w;
    }

    InstanceConfig AddInstance(WidgetManifest m)
    {
        var inst = new InstanceConfig
        {
            Widget = m.Id,
            Width = m.Size.Width,
            Height = m.Size.Height,
            Layer = m.Layer is "top" or "normal" ? m.Layer : "desktop",
        };
        var spot = FindFreeSpot(inst.Width, inst.Height);
        inst.X = spot.X;
        inst.Y = spot.Y;
        Config.Data.Instances.Add(inst);
        return inst;
    }

    /// Adding from a menu: a widget that still needs the user's OK for its permissions is shown
    /// in the control center first, where the user can read what it asks for.
    public void RequestAdd(WidgetManifest m)
    {
        if (Permissions.Pending(Config.Data, m).Count == 0) { AddWidget(m); return; }
        OpenControlCenter(page: "add");
        controlCenter?.Post("consent", new { widget = m.Id, then = "add" });
    }

    /// The user allowed what the widget declares. Running copies reload to pick it up.
    public void Grant(WidgetManifest m)
    {
        Permissions.Grant(Config.Data, m);
        Config.SaveSoon();
        Log.Info($"Allowed {m.Id}: {string.Join(", ", Config.Data.Grants[m.Id])}");
        foreach (var w in Windows.Where(w => w.Manifest.Id == m.Id)) w.Reload();
    }

    public InstanceConfig AddWidget(WidgetManifest m)
    {
        if (Config.Data.HideAll) SetHideAll(false);
        var inst = AddInstance(m);
        Open(inst);
        Config.SaveSoon();
        Log.Info($"Added {m.Id} as {inst.Id}");
        return inst;
    }

    /// A copy with the same settings, look and size, placed in a free spot. Stored data is not copied.
    public InstanceConfig Duplicate(InstanceConfig src)
    {
        var copy = new InstanceConfig
        {
            Widget = src.Widget,
            Width = src.Width,
            Height = src.Height,
            Layer = src.Layer,
            ThemeId = src.ThemeId,
            CustomCss = src.CustomCss,
            Settings = src.Settings.ToDictionary(kv => kv.Key, kv => kv.Value.Clone()),
            Appearance = src.Appearance.ToDictionary(kv => kv.Key, kv => kv.Value.Clone()),
        };
        var spot = FindFreeSpot(copy.Width, copy.Height);
        copy.X = spot.X;
        copy.Y = spot.Y;
        Config.Data.Instances.Add(copy);
        Open(copy);
        Config.SaveSoon();
        return copy;
    }

    /// Turns a widget off (it leaves the desktop and stops, its settings and content kept) or on
    /// again. Its booked notifications are cancelled, except when a layout turns it off: a to-do
    /// list's reminder should still come in the games layout.
    public void SetOff(InstanceConfig inst, bool off, bool keepNotifications = false)
    {
        if (inst.Off == off) return;
        inst.Off = off;
        if (off)
        {
            if (windows.TryGetValue(inst.Id, out var w)) { w.Close(); windows.Remove(inst.Id); }
            if (!keepNotifications) Notifier.Cancel(inst.Id, null);
            Trim.Soon();
        }
        else Open(inst);
        Config.SaveSoon();
        Log.Info($"{(off ? "Turned off" : "Turned on")} {inst.Id} ({inst.Widget})");
    }

    /// Removes an instance, including one whose widget is no longer installed.
    public void Remove(InstanceConfig inst)
    {
        if (windows.TryGetValue(inst.Id, out var w)) { w.Close(); windows.Remove(inst.Id); }
        Notifier.Cancel(inst.Id, null);
        Config.Data.Instances.Remove(inst);
        foreach (var l in Config.Data.Layouts) l.Widgets.Remove(inst.Id);
        Storage.DeleteInstance(inst.Id);
        Backdrop.Delete(inst.Id);
        Config.SaveSoon();
        AutoForget(widget: inst.Id);
        Trim.Soon();
        Log.Info($"Removed {inst.Id}");
    }

    public WidgetWindow? WindowOf(string instanceId) => windows.GetValueOrDefault(instanceId);

    /// Visible cards of all other widgets, for snapping.
    public IEnumerable<Rectangle> CardRects(WidgetWindow except) =>
        windows.Values.Where(w => w != except && !w.IsHidden).Select(w => w.CardRect());

    // ───────────────────────── arrange mode & control center ─────────────────────────

    /// Arrange mode: every widget shows an outline and can be moved, even if locked or click-through.
    public bool EditMode { get; private set; }

    public void SetEditMode(bool on)
    {
        if (EditMode == on) return;
        EditMode = on;
        // widgets whose monitor is missing show up in arrange mode, to be dragged somewhere else
        foreach (var w in Windows) { w.ApplyState(); w.RefreshVisibility(); }
        Config.SaveSoon(); // nothing to save, but tells listeners the state changed
    }

    ControlCenter? controlCenter;

    /// Opens (or brings back) the control center, optionally on one widget or page ("settings").
    public void OpenControlCenter(string? instanceId = null, string? page = null)
    {
        if (controlCenter == null || controlCenter.IsDisposed)
        {
            controlCenter = new ControlCenter(this);
            controlCenter.FormClosed += (_, _) =>
            {
                controlCenter = null;
                SetEditMode(false);
                // a desk being looked at goes with it (not the AI's: that's the workshop's)
                foreach (var t in pendingDesks.Keys.Where(t => deskAi?.Desk.Token != t).ToList()) CancelDesk(t);
                Trim.Soon();
            };
            controlCenter.Show();
        }
        else
        {
            if (deskOverlay is { Visible: true }) HideDeskOverlay();
            if (!controlCenter.Visible) controlCenter.Show();
            if (controlCenter.WindowState == FormWindowState.Minimized) controlCenter.WindowState = FormWindowState.Normal;
            controlCenter.Activate();
        }
        if (instanceId != null) controlCenter.Select(instanceId);
        else if (page != null) controlCenter.ShowPage(page);
    }

    static string[]? fontNames;
    public static string[] FontNames => fontNames ??= new System.Drawing.Text.InstalledFontCollection().Families
        .Select(f => f.Name).Where(n => !n.StartsWith('@')).Distinct().OrderBy(n => n, StringComparer.CurrentCulture).ToArray();

    void OnWindowLost(WidgetWindow w)
    {
        windows.Remove(w.Cfg.Id);
        if (exiting) return;
        // Typically Explorer restarted and took the desktop window with it. Retry shortly.
        var timer = new System.Windows.Forms.Timer { Interval = 1500 };
        timer.Tick += (_, _) =>
        {
            timer.Dispose();
            if (!exiting && Config.Data.Instances.Contains(w.Cfg) && !windows.ContainsKey(w.Cfg.Id)) Open(w.Cfg);
        };
        timer.Start();
    }

    // ───────────────────────── menus ─────────────────────────

    // The menu's page is made when a menu is wanted (or the mouse rests on the tray icon), and
    // let go after three idle minutes: kept around, it costs a renderer process (~18 MB) for
    // something used now and then. Made fresh it opens in about 0.3 s instead of 0.04 s.
    MenuPopup? menu;
    readonly System.Windows.Forms.Timer menuIdle = new() { Interval = 180_000 };

    public void ShowMenu(Func<List<PopItem>> build, Point at, bool fromTray)
    {
        if (Env == null) { Log.Warn("Menu not ready yet"); return; }
        menuIdle.Stop();
        WarmMenu().Open(build, at, fromTray);
    }

    /// The menu window, made now if it isn't there; it is let go again after three idle minutes.
    public MenuPopup WarmMenu()
    {
        if (menu == null || menu.IsDisposed)
        {
            var m = menu = new MenuPopup(this);
            m.Closed += () => { if (menu == m) { menuIdle.Stop(); menuIdle.Start(); } };
            _ = InitMenuAsync(m);
            menuIdle.Stop();
            menuIdle.Start();
        }
        return menu;
    }

    async Task InitMenuAsync(MenuPopup m)
    {
        try { await m.InitAsync(); }
        catch (Exception ex) { Log.Error("Menu: could not create its page", ex); if (menu == m) menu = null; m.Dispose(); }
    }

    void ReleaseMenu()
    {
        menuIdle.Stop();
        if (menu == null || menu.Visible) return;
        menu.Dispose();
        menu = null;
        Trim.Soon();
    }

    public void ShowInstanceMenu(WidgetWindow w) => ShowMenu(() => Menus.ForInstance(this, w), Cursor.Position, fromTray: false);

    // ───────────────────────── per-instance changes ─────────────────────────

    public void SetLocked(WidgetWindow w, bool locked)
    {
        w.Cfg.Locked = locked;
        w.ApplyState();
        Config.SaveSoon();
    }

    public void SetLayer(WidgetWindow w, string layer)
    {
        w.Cfg.Layer = layer is "top" or "normal" ? layer : "desktop";
        w.ApplyState();
        Config.SaveSoon();
    }

    public void SetClickThrough(WidgetWindow w, bool on)
    {
        w.Cfg.ClickThrough = on;
        w.ApplyState();
        Config.SaveSoon();
        if (on) tray.Balloon(string.Format(Strings.ClickThroughTip, w.Manifest.DisplayName));
    }

    /// null removes the override, so the theme's value applies again.
    public void SetAppearance(WidgetWindow w, string key, object? value)
    {
        if (!Appearance.Defaults.ContainsKey(key)) throw new BridgeException($"unknown appearance key '{key}'");
        if (value == null) w.Cfg.Appearance.Remove(key);
        else w.Cfg.Appearance[key] = value is JsonElement je ? je.Clone() : Json.Element(value);
        w.ApplyAppearance();
        Config.SaveSoon();
    }

    readonly HashSet<WidgetWindow> backdropQueue = new();
    System.Windows.Forms.Timer? backdropTimer;
    bool backdropBusy;

    /// Takes this snapshot card's picture in a moment (once the window has settled).
    public void BackdropSoon(WidgetWindow w)
    {
        backdropQueue.Add(w);
        if (backdropTimer == null)
        {
            backdropTimer = new System.Windows.Forms.Timer { Interval = 400 };
            backdropTimer.Tick += (_, _) =>
            {
                backdropTimer!.Stop();
                var list = backdropQueue.ToList();
                backdropQueue.Clear();
                RefreshBackdrops(list);
            };
        }
        backdropTimer.Stop();
        backdropTimer.Start();
    }

    /// Takes the picture behind snapshot-card widgets again: these, or all of them (null).
    public async void RefreshBackdrops(IEnumerable<WidgetWindow>? which = null)
    {
        var list = (which ?? Windows.Where(w => Appearance.Style(Appearance.Effective(Config.Data, w.Cfg)) == "snapshot"))
            .Where(w => windows.ContainsValue(w) && !w.IsHidden && w.Handle != IntPtr.Zero).Distinct().ToList();
        if (list.Count == 0) return;
        if (backdropBusy) { foreach (var w in list) BackdropSoon(w); return; }
        backdropBusy = true;
        try
        {
            if (!await Backdrop.CaptureAsync(list.Select(w => (w.Cfg.Id, w.WindowRect())).ToList()))
                tray.Balloon(Strings.BackdropUnsupported);
            foreach (var w in list.Where(w => windows.ContainsValue(w))) w.ApplyAppearance();
        }
        catch (Exception ex) { Log.Error("Snapshot card: taking the picture failed", ex); }
        finally { backdropBusy = false; }
    }

    public void SetCustomCss(WidgetWindow w, string? css)
    {
        w.Cfg.CustomCss = string.IsNullOrWhiteSpace(css) ? null : css;
        w.ApplyAppearance();
        Config.SaveSoon();
    }

    /// The user's global tweaks on top of the theme; null removes one.
    public void SetThemeOverride(string key, JsonElement? value)
    {
        if (!Appearance.Defaults.ContainsKey(key)) throw new BridgeException($"unknown appearance key '{key}'");
        if (value == null) Config.Data.Theme.Remove(key);
        else Config.Data.Theme[key] = value.Value.Clone();
        FollowGlobal(new[] { key });
        foreach (var w in Windows) w.ApplyAppearance();
        Config.SaveSoon();
    }

    public void ResetThemeOverrides()
    {
        var keys = Config.Data.Theme.Keys.ToList();
        Config.Data.Theme.Clear();
        FollowGlobal(keys);
        foreach (var w in Windows) w.ApplyAppearance();
        Config.SaveSoon();
    }

    /// A global tweak is for every widget on the global theme: the value a widget was given for
    /// that same key goes, so they all follow it again. A change on one widget lasts until the
    /// next global change of that key; its other keys, and widgets with a theme of their own,
    /// stay as they are.
    void FollowGlobal(IEnumerable<string> keys)
    {
        var global = Themes.Get(Config.Data.ThemeId).Id;
        foreach (var inst in Config.Data.Instances)
            if (inst.ThemeId == null || Themes.Get(inst.ThemeId).Id == global)
                foreach (var k in keys) inst.Appearance.Remove(k);
    }

    public void SetSetting(WidgetWindow w, string key, JsonElement value)
    {
        if (w.Manifest.Settings.All(s => s.Key != key))
            throw new BridgeException($"unknown setting '{key}' (declare it under settings in widget.json)");
        w.Cfg.Settings[key] = value.Clone();
        Config.SaveSoon();
        w.Send("settings", w.EffectiveSettings());
    }

    /// Switches every widget that follows the global theme. The user's global tweaks belong to
    /// the old theme, so they are dropped.
    public void SetGlobalTheme(string id)
    {
        Config.Data.ThemeId = Themes.Get(id).Id;
        Config.Data.Theme.Clear();
        foreach (var w in Windows) w.ApplyAppearance();
        Config.SaveSoon();
        TellWorkshops();
    }

    /// null = follow the global theme.
    public void SetInstanceTheme(WidgetWindow w, string? id)
    {
        w.Cfg.ThemeId = id == null ? null : Themes.Get(id).Id;
        w.ApplyAppearance();
        Config.SaveSoon();
    }

    /// Reads the themes again (one was installed, updated, edited or removed) and redraws the
    /// widgets; each theme's shortcut comes and goes with it.
    void ReloadThemes()
    {
        Themes.Load();
        if (!Themes.All.Any(t => t.Id == Config.Data.ThemeId)) { Config.Data.ThemeId = Themes.DefaultId; Config.Data.Theme.Clear(); Config.SaveSoon(); }
        foreach (var w in Windows) w.ApplyAppearance();
        ApplyKeys();
        Config.Notify();
        TellWorkshops();
    }

    /// The themes changed or another is in use: a theme open in a workshop may be saved no longer, or worn now.
    void TellWorkshops()
    {
        workshop?.ThemesChanged();
        handshop?.ThemesChanged();
    }

    /// The user's themes folder: a theme.css saved in an editor shows at once (the theme's href
    /// carries the file's time, so pages load it again). The app's own changes come through it
    /// too, a moment later: reading them again changes nothing.
    HotReload? themeWatch;
    void WatchThemes()
    {
        Directory.CreateDirectory(Paths.UserThemesDir);
        themeWatch = new HotReload(new[] { Paths.UserThemesDir }, _ => ReloadThemes());
    }

    /// A change the app makes to a theme of the user's: done, then shown at once.
    T ChangeTheme<T>(string? id, Func<ThemeInfo, T> change)
    {
        if (Themes.Find(id) is not { Builtin: false } t) throw new BridgeException(Strings.BadTheme);
        try { var r = change(t); ReloadThemes(); return r; }
        catch (ThemeStudio.StudioException ex) { throw new BridgeException(ex.Message); }
        catch (IOException ex) { throw new BridgeException(ex.Message); }
    }

    /// Saves the global theme with the user's tweaks as a new theme of theirs, and uses it: the
    /// tweaks are in it now, so they're cleared (switching away and back keeps the look).
    public ThemeInfo SaveThemeAs(string name, bool inherit)
    {
        ThemeInfo t;
        try { t = ThemeStudio.SaveAs(Themes.Get(Config.Data.ThemeId), Config.Data.Theme, name, inherit); }
        catch (ThemeStudio.StudioException ex) { throw new BridgeException(ex.Message); }
        Log.Info($"Theme {t.Id} saved from {Config.Data.ThemeId} ({(t.Base != null ? "built on " + t.Base : "on its own")})");
        Config.Data.ThemeId = t.Id;
        Config.Data.Theme.Clear();
        Config.SaveSoon();
        ReloadThemes();
        return t;
    }

    public ThemeInfo CopyTheme(string id, string? name) =>
        ChangeTheme(id, t => ThemeStudio.Copy(t, string.IsNullOrWhiteSpace(name) ? Strings.ThemeCopyName(t.DisplayName) : name));

    public void RenameTheme(string id, string name) => ChangeTheme(id, t => { ThemeStudio.Rename(t, name); return 0; });

    /// One change from the theme editor (Core/ThemeStudio.Edit); the widgets show it at once.
    public void EditTheme(string id, string key, JsonElement? value) => ChangeTheme(id, t => { ThemeStudio.Edit(t, key, value); return 0; });

    public void SetThemeTexture(string id, string file) => ChangeTheme(id, t => { ThemeStudio.SetTexture(t, file); return 0; });

    public void ExportTheme(string id, string file)
    {
        if (Themes.Find(id) is not { Builtin: false } t) throw new BridgeException(Strings.BadTheme);
        try { ThemeStudio.Export(t, file); }
        catch (Exception ex) when (ex is ThemeStudio.StudioException or IOException or UnauthorizedAccessException) { throw new BridgeException(ex.Message); }
    }

    /// The theme's folder in File Explorer, or its theme.css in Notepad ("進階" in the editor);
    /// saving it there shows at once (WatchThemes).
    public void OpenTheme(string id, bool css)
    {
        if (Themes.Find(id) is not { Builtin: false } t) throw new BridgeException(Strings.BadTheme);
        if (!css) { Process.Start("explorer.exe", $"\"{t.Dir}\""); return; }
        if (!File.Exists(t.CssFile)) File.WriteAllText(t.CssFile, "");
        Process.Start(new ProcessStartInfo("notepad.exe", $"\"{t.CssFile}\"") { UseShellExecute = false });
    }

    // ── .fwtheme files: shown first, installed when the user says so ──

    readonly Dictionary<string, (byte[] Bytes, string Id)> pendingThemes = new();

    /// A .fwtheme opened from a file (double-click, drop, the Themes page's button): what it is,
    /// in the control center, to install or not.
    public void OpenThemePackage(string file)
    {
        OpenControlCenter(page: "themes");
        try
        {
            var bytes = new FileInfo(file).Length > ThemePackages.MaxBytes * 2 ? throw new ThemePackages.BadThemeException("too large") : File.ReadAllBytes(file);
            var (t, preview) = ThemePackages.Inspect(bytes);
            string token = Guid.NewGuid().ToString("N");
            pendingThemes.Clear();
            pendingThemes[token] = (bytes, t.Id);
            var have = Themes.Find(t.Id);
            controlCenter?.Post("themeInstall", new
            {
                token, file = Path.GetFileName(file), id = t.Id, name = t.DisplayName, description = Text.Pick(t.Description),
                version = t.Version, author = t.Author, @base = t.Base,
                preview = preview != null ? "data:image/png;base64," + Convert.ToBase64String(preview) : null,
                look = Appearance.Of(t),
                update = have is { Builtin: false } ? new { from = have.Version, kind = Packages.CompareVersions(t.Version ?? "0", have.Version ?? "0") switch { > 0 => "newer", 0 => "same", _ => "older" } } : null,
            });
        }
        catch (Exception ex) when (ex is ThemePackages.BadThemeException or IOException or UnauthorizedAccessException)
        {
            Log.Warn($"Theme package {file} refused: {ex.Message}");
            controlCenter?.Post("installError", new { file = Path.GetFileName(file), message = Strings.BadTheme });
        }
    }

    public object InstallPendingTheme(string token)
    {
        if (!pendingThemes.Remove(token, out var p)) throw new BridgeException(Strings.BadTheme);
        var t = InstallTheme(p.Bytes, p.Id, null);
        return new { id = t.Id, name = t.DisplayName, version = t.Version };
    }

    public void CancelPendingTheme(string token) => pendingThemes.Remove(token);

    /// Installs or updates a theme from a package (the market's, checked against its list).
    public ThemeInfo InstallTheme(byte[] package, string id, byte[]? preview)
    {
        ThemeInfo t;
        try { t = ThemePackages.Install(package, id, preview); }
        catch (ThemePackages.BadThemeException ex)
        {
            Log.Warn($"Theme {id} not installed: {ex.Message}");
            throw new BridgeException(Strings.BadTheme);
        }
        ReloadThemes();
        return t;
    }

    /// Removes a theme of the user's (to the Recycle Bin). Widgets that used it go back to the
    /// global theme, and the global theme to the default; the global tweaks belonged to it.
    public void RemoveTheme(string id)
    {
        if (Themes.Find(id) is not { Builtin: false } t) throw new BridgeException(Strings.BadTheme);
        if (Config.Data.ThemeId == id) { Config.Data.ThemeId = Themes.DefaultId; Config.Data.Theme.Clear(); }
        foreach (var i in Config.Data.Instances.Where(i => i.ThemeId == id)) i.ThemeId = null;
        ThemePackages.Remove(t);
        Config.Data.WidgetUpdatesNotified.Remove("theme:" + id);
        Config.Data.Hotkeys.Remove(Hotkeys.ThemePrefix + id);
        foreach (var l in Config.Data.Layouts.Where(l => l.ThemeId == id)) l.ThemeId = null;
        Config.SaveSoon();
        ReloadThemes();
        AutoForget(theme: id);
    }

    /// Widgets, menus, the control center and messages all follow one language.
    void ApplyLanguage()
    {
        Text.Locale = Config.Data.Language == "auto" ? CultureInfo.CurrentUICulture.Name : Config.Data.Language;
        Strings.SetLanguage(Text.Locale);
    }

    /// "auto", "zh-TW", "zh-CN" or "en". Widgets reload to pick it up.
    public void SetLanguage(string lang)
    {
        Config.Data.Language = lang;
        Config.SaveNow();
        ApplyLanguage();
        Catalog.Scan(); // load errors are written in the UI language
        foreach (var w in Windows) w.Reload();
        if (controlCenter is { IsDisposed: false }) controlCenter.Text = $"{Strings.AppName} {Strings.ControlCenter}";
        if (workshop is { IsDisposed: false }) { workshop.Text = $"{Strings.AppName} {Strings.Workshop}"; workshop.PushState(); }
        if (docs is { IsDisposed: false }) docs.Close(); // the guide comes in another language
    }

    public void SetAllLocked(bool locked)
    {
        foreach (var w in Windows) { w.Cfg.Locked = locked; w.ApplyState(); }
        Config.SaveSoon();
    }

    // ───────────────────────── shortcuts ─────────────────────────

    void RunShortcut(string action)
    {
        if (action == Hotkeys.ToggleAll) SetHideAll(!Config.Data.HideAll);
        else if (action == Hotkeys.Glance) Glance();
        else if (action == Hotkeys.Notes) Summon("fullwidget.notes");
        else if (action == Hotkeys.Todo) Summon("fullwidget.todo");
        else if (action == Hotkeys.NextLayout) NextLayout();
        else if (action.StartsWith(Hotkeys.LayoutPrefix)) SwitchLayout(action[Hotkeys.LayoutPrefix.Length..]);
        else if (action == Hotkeys.NextTheme) NextTheme();
        else if (action.StartsWith(Hotkeys.ThemePrefix) && Themes.Find(action[Hotkeys.ThemePrefix.Length..]) is { } t) SetGlobalTheme(t.Id);
    }

    /// The theme after the global one, in the Themes page's order.
    void NextTheme()
    {
        var all = Themes.All;
        if (all.Count < 2) return;
        int i = all.ToList().FindIndex(t => t.Id == Config.Data.ThemeId);
        SetGlobalTheme(all[(i + 1) % all.Count].Id);
    }

    /// The shortcuts from the settings, with each layout's and each theme's own.
    void ApplyKeys() => Keys?.Apply(Config.Data.Hotkeys,
        Config.Data.Layouts.Select(l => Hotkeys.LayoutPrefix + l.Id).Concat(Themes.All.Select(t => Hotkeys.ThemePrefix + t.Id)));

    /// The notes and to-do shortcuts: the copy of the widget used last comes above everything,
    /// ready to type in; pressed again it goes back. With none on the desktop yet, one is added.
    void Summon(string widgetId)
    {
        var all = Windows.Where(w => w.Manifest.Id.Equals(widgetId, StringComparison.OrdinalIgnoreCase)).ToList();
        if (all.FirstOrDefault(w => w.Peeking) is { } up) { up.Peek(false, giveBack: true); return; }
        // only one widget up front at a time
        foreach (var other in Windows.Where(w => w.Peeking)) other.Peek(false);
        // one that was turned off is turned on again rather than adding another
        if (all.Count == 0 && Config.Data.Instances.LastOrDefault(i => i.Off && i.Widget.Equals(widgetId, StringComparison.OrdinalIgnoreCase)) is { } off)
        {
            SetOff(off, false);
            if (WindowOf(off.Id) is { } w) all.Add(w);
        }
        if (all.Count == 0)
        {
            if (Catalog.Find(widgetId) is not { } m) return;
            var inst = AddInstance(m);
            Config.SaveSoon();
            Log.Info($"Added {widgetId} as {inst.Id} for its shortcut");
            if (Open(inst) is not { } w) return;
            all.Add(w);
        }
        all.MaxBy(w => w.ActivatedAt)!.Peek(true);
    }

    /// Changes one shortcut; "" turns it off.
    public void SetShortcut(string action, string keys)
    {
        if (!Hotkeys.Actions.Contains(action) && Keys?.Knows(action) != true) throw new BridgeException($"unknown shortcut '{action}'");
        keys = keys.Trim();
        if (keys.Length > 0 && !Hotkeys.TryParse(keys, out _, out _)) throw new BridgeException(Strings.ShortcutInvalid);
        var other = Config.Data.Hotkeys.FirstOrDefault(kv => kv.Key != action && kv.Value.Equals(keys, StringComparison.OrdinalIgnoreCase));
        if (keys.Length > 0 && other.Key != null) throw new BridgeException(Strings.ShortcutInUse);
        Config.Data.Hotkeys[action] = keys;
        ApplyKeys();
        Config.SaveSoon();
    }

    // ───────────────────────── layouts ─────────────────────────
    // A layout is which widgets are on and where. The one in use takes in whatever changes on the
    // desktop (a widget turned on or off, moved, resized, added); switching to another one keeps
    // that, then puts that one's widgets out.

    LayoutConfig? Layout(string idOrName) =>
        Config.Data.Layouts.FirstOrDefault(l => l.Id == idOrName) ?? Config.Data.Layouts.FirstOrDefault(l => l.Name.Equals(idOrName, StringComparison.OrdinalIgnoreCase));

    /// How the desktop is now, as a layout's widgets.
    Dictionary<string, LayoutSpot> Snapshot() => Config.Data.Instances.ToDictionary(i => i.Id, i => new LayoutSpot
    {
        Off = i.Off, X = i.X, Y = i.Y, Width = i.Width, Height = i.Height,
    });

    string CheckLayoutName(string name, LayoutConfig? except = null)
    {
        name = name.Trim();
        if (name.Length == 0) throw new BridgeException(Strings.LayoutNameEmpty);
        if (name.Length > 24) name = name[..24];
        if (Config.Data.Layouts.Any(l => l != except && l.Name.Equals(name, StringComparison.OrdinalIgnoreCase))) throw new BridgeException(Strings.LayoutNameTaken);
        return name;
    }

    /// A new layout, starting as the desktop is now, and in use from now on.
    public LayoutConfig CreateLayout(string name)
    {
        name = CheckLayoutName(name);
        if (Layout(Config.Data.ActiveLayout ?? "") is { } was) was.Widgets = Snapshot();
        var l = new LayoutConfig { Name = name, Widgets = Snapshot() };
        Config.Data.Layouts.Add(l);
        Config.Data.ActiveLayout = l.Id;
        ApplyKeys();
        Config.SaveSoon();
        Log.Info($"Layout {l.Id} '{name}' made from the desktop");
        return l;
    }

    public void SwitchLayout(string idOrName)
    {
        if (Layout(idOrName) is not { } to) throw new BridgeException($"no layout '{idOrName}'");
        if (to.Id == Config.Data.ActiveLayout) return;
        var was = Layout(Config.Data.ActiveLayout ?? "");
        if (was != null) was.Widgets = Snapshot();
        Config.Data.ActiveLayout = to.Id;
        int on = 0;
        foreach (var inst in Config.Data.Instances.ToList())
        {
            // not in it (added since this layout was last used), or off in it
            if (!to.Widgets.TryGetValue(inst.Id, out var spot) || spot.Off) { SetOff(inst, true, keepNotifications: true); continue; }
            on++;
            if (windows.TryGetValue(inst.Id, out var w))
            {
                if (spot.Width > 0 && spot.Height > 0 && (spot.Width != inst.Width || spot.Height != inst.Height)) w.SetSizeDip(spot.Width, spot.Height);
                if (spot.X != inst.X || spot.Y != inst.Y) w.MoveCardTo(spot.X, spot.Y);
            }
            else
            {
                inst.X = spot.X; inst.Y = spot.Y;
                if (spot.Width > 0 && spot.Height > 0) { inst.Width = spot.Width; inst.Height = spot.Height; }
                SetOff(inst, false);
            }
        }
        if (Config.Data.HideAll && on > 0) SetHideAll(false);
        // a layout that comes with a theme brings it along, and its wallpaper (App.Desks.cs)
        if (to.ThemeId != null && Themes.Find(to.ThemeId) != null && to.ThemeId != Config.Data.ThemeId) SetGlobalTheme(to.ThemeId);
        SwitchWallpaper(was, to);
        Config.SaveSoon();
        Log.Info($"Layout: switched to {to.Id} '{to.Name}' ({on} on{(to.ThemeId != null ? ", theme " + to.ThemeId : "")}{(to.Wallpaper != null ? ", wallpaper " + to.Wallpaper.File : "")})");
    }

    /// The layout after the one in use (the first one, when none is).
    void NextLayout()
    {
        var all = Config.Data.Layouts;
        if (all.Count == 0) return;
        int i = all.FindIndex(l => l.Id == Config.Data.ActiveLayout);
        SwitchLayout(all[(i + 1) % all.Count].Id);
    }

    /// The theme a layout switches to (null: it leaves the theme alone).
    public void SetLayoutTheme(string id, string? themeId)
    {
        if (Layout(id) is not { } l) throw new BridgeException($"no layout '{id}'");
        l.ThemeId = string.IsNullOrEmpty(themeId) ? null : Themes.Find(themeId)?.Id ?? throw new BridgeException(Strings.BadTheme);
        if (l.ThemeId != null && l.Id == Config.Data.ActiveLayout && l.ThemeId != Config.Data.ThemeId) SetGlobalTheme(l.ThemeId);
        Config.SaveSoon();
    }

    public void RenameLayout(string id, string name)
    {
        if (Layout(id) is not { } l) throw new BridgeException($"no layout '{id}'");
        l.Name = CheckLayoutName(name, l);
        Config.SaveSoon();
    }

    /// Forgets a layout; the desktop stays as it is.
    public void DeleteLayout(string id)
    {
        if (Layout(id) is not { } l) return;
        Config.Data.Layouts.Remove(l);
        if (Config.Data.ActiveLayout == l.Id) Config.Data.ActiveLayout = null;
        Config.Data.Hotkeys.Remove(Hotkeys.LayoutPrefix + l.Id);
        ForgetWallpaper(l);
        ApplyKeys();
        Config.SaveSoon();
        AutoForget(layout: l.Id);
        Log.Info($"Layout {l.Id} '{l.Name}' deleted");
    }

    // ───────────────────────── backups (Core/Backup.cs) ─────────────────────────

    /// Everything that makes FullWidget yours, written to one file as it is right now.
    public void CreateBackup(string file)
    {
        Config.SaveNow();
        Storage.Flush();
        Backup.Create(file);
    }

    /// Unpacks a backup and restarts, which puts it in place of the current data.
    public void RestoreBackup(string file)
    {
        Backup.Stage(file);
        Log.Info($"Restoring {file}: restarting");
        Post(() => Restart());
    }

    // ── a preview copy next to the stable FullWidget (Core/Channel.cs) ──

    /// Still to ask whether to copy the stable copy's settings and widgets.
    public bool OfferCopyFromStable => Paths.StableDataDir != null && !Config.Data.CopyFromStableAsked;

    /// The user answered (either way): not asked again; the button in Settings stays.
    public void CopyFromStableAnswered()
    {
        if (Config.Data.CopyFromStableAsked) return;
        Config.Data.CopyFromStableAsked = true;
        Config.SaveSoon();
    }

    /// Copies the stable copy's settings, widgets and what they saved over this copy's, which is
    /// backed up first (like a restore), then restarts. The stable copy's folder is only read.
    public void CopyFromStable()
    {
        var from = Paths.StableDataDir ?? throw new BridgeException(Strings.NotABackup);
        CopyFromStableAnswered();
        Config.SaveNow();
        Backup.StageStable(from);
        Log.Info($"Copying the stable FullWidget's data from {from}: restarting");
        Post(() => Restart());
    }

    public void SetHideAll(bool hide)
    {
        Config.Data.HideAll = hide;
        foreach (var w in Windows) w.SetHidden(hide);
        Config.SaveSoon();
    }

    public void RescanWidgets()
    {
        Catalog.Scan();
        foreach (var w in windows.Values.ToList())
        {
            // Pick up edited manifests by reopening; plain file edits only need a reload.
            w.Close();
            windows.Remove(w.Cfg.Id);
        }
        foreach (var inst in Config.Data.Instances) Open(inst);
    }

    /// Closes and reopens the running copies of one widget, e.g. after its widget.json changed.
    void Reopen(string widgetId)
    {
        foreach (var w in windows.Values.Where(w => w.Manifest.Id.Equals(widgetId, StringComparison.OrdinalIgnoreCase)).ToList())
        {
            w.Close();
            windows.Remove(w.Cfg.Id);
        }
        foreach (var inst in Config.Data.Instances.Where(i => i.Widget.Equals(widgetId, StringComparison.OrdinalIgnoreCase) && !windows.ContainsKey(i.Id)))
            Open(inst);
    }

    public void ToggleDeveloperMode() => SetDeveloperMode(!Config.Data.DeveloperMode);

    public void SetDeveloperMode(bool on)
    {
        if (Config.Data.DeveloperMode == on) return;
        Config.Data.DeveloperMode = on;
        Config.SaveNow();
        if (on) StartHotReload(); else StopHotReload();
        RescanWidgets(); // re-creates the web views with the new settings
    }

    // ───────────────────────── developer: reload on save ─────────────────────────

    HotReload? hotReload;

    void StartHotReload()
    {
        StopHotReload();
        var roots = new List<string> { Paths.UserWidgetsDir };
        if (Paths.DevRoot) roots.AddRange(new[] { Paths.BuiltinWidgetsDir, Paths.SdkDir }); // working on FullWidget itself
        hotReload = new HotReload(roots, OnFilesChanged);
    }

    void StopHotReload()
    {
        hotReload?.Dispose();
        hotReload = null;
    }

    /// A saved file reloads the widgets that use it; a changed widget.json (or a new or removed
    /// widget folder) re-reads the catalog first.
    void OnFilesChanged(IReadOnlyCollection<string> paths)
    {
        var sdk = Path.GetFullPath(Paths.SdkDir) + Path.DirectorySeparatorChar;
        bool sdkChanged = false, rescan = false;
        var manifests = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var files = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var path in paths)
        {
            if (path.StartsWith(sdk, StringComparison.OrdinalIgnoreCase)) { sdkChanged = true; continue; }
            var m = Catalog.All.FirstOrDefault(x => path.StartsWith(x.Dir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                                                  || path.Equals(x.Dir, StringComparison.OrdinalIgnoreCase));
            if (m == null) { rescan = true; continue; } // a new folder, or one that didn't load before
            if (path.Equals(m.Dir, StringComparison.OrdinalIgnoreCase) || Path.GetFileName(path).Equals("widget.json", StringComparison.OrdinalIgnoreCase))
                manifests.Add(m.Id);
            else files.Add(m.Id);
        }

        if (rescan || manifests.Count > 0)
        {
            var before = Catalog.All.ToDictionary(m => m.Id, m => m, StringComparer.OrdinalIgnoreCase);
            Catalog.Scan();
            // reopen what changed, appeared or went away
            foreach (var m in Catalog.All)
                if (!before.TryGetValue(m.Id, out var old) || old.Dir != m.Dir || manifests.Contains(m.Id)) manifests.Add(m.Id);
            foreach (var id in before.Keys.Where(id => Catalog.Find(id) == null)) manifests.Add(id);
            foreach (var id in manifests) Reopen(id);
        }
        if (sdkChanged)
        {
            Themes.Load();
            foreach (var w in Windows) { w.ApplyAppearance(); w.Reload(); }
        }
        else
        {
            foreach (var w in Windows.Where(w => files.Contains(w.Manifest.Id) && !manifests.Contains(w.Manifest.Id))) w.Reload();
        }
        Log.Info($"Hot reload: {paths.Count} change(s); reloaded {string.Join(", ", files.Concat(manifests).Distinct())}{(sdkChanged ? ", sdk" : "")}");
        Config.Notify();
    }

    /// "新建組件": a new widget from the template, placed on the desktop. Developer mode turns on,
    /// so saving a file reloads the widget, and the folder opens in Explorer.
    public (InstanceConfig inst, string dir) CreateWidget(string name)
    {
        hotReload?.Mute(Paths.UserWidgetsDir); // before writing: the watcher reports from other threads
        var (id, dir) = Scaffold.Create(name, Catalog);
        Config.Data.OwnWidgets.Add(id);
        SetDeveloperMode(true);
        Catalog.Scan();
        var m = Catalog.Find(id) ?? throw new InvalidDataException(Strings.NotLoadedSeeLog);
        var inst = AddWidget(m);
        Process.Start("explorer.exe", $"\"{dir}\"");
        return (inst, dir);
    }

    // ───────────────────────── packages (.fwz) ─────────────────────────

    readonly Dictionary<string, PendingPackage> pendingPackages = new();

    /// Opens a package for installing: unpacks it and shows what it is and what it may do in the
    /// control center. Nothing is installed until the user says so there.
    /// `from`: what to show as its source instead of the file name (e.g. "from the FullWidget market").
    public void OpenPackage(string file, string? from = null)
    {
        // from the market: the control center stays on its page, where the user goes on (or back,
        // after a cancel)
        OpenControlCenter(page: from == null ? "add" : null);
        try
        {
            var p = Packages.Open(file);
            pendingPackages[p.Token] = p;
            var m = p.Manifest;
            var existing = Catalog.Find(m.Id);
            var before = existing == null ? new List<string>() : Permissions.Allowed(Config.Data, existing);
            controlCenter?.Post("install", new
            {
                token = p.Token,
                file = from ?? Path.GetFileName(file),
                id = m.Id,
                name = m.DisplayName,
                description = Text.Pick(m.Description),
                version = m.Version,
                author = m.Author,
                icon = Icons.For(m),
                permissions = m.Permissions.Where(Permissions.IsKnown).Distinct(StringComparer.OrdinalIgnoreCase),
                unknown = m.Permissions.Where(x => !Permissions.IsKnown(x)),
                newPermissions = m.Permissions.Where(x => Permissions.IsKnown(x) && !Permissions.Has(before, x)),
                update = existing == null ? null : new
                {
                    from = existing.Version,
                    count = Config.Data.Instances.Count(i => i.Widget == m.Id),
                    // "newer", "same" (reinstall) or "older" (going back)
                    kind = Packages.CompareVersions(m.Version, existing.Version) switch { > 0 => "newer", 0 => "same", _ => "older" },
                },
            });
        }
        catch (InvalidDataException ex)
        {
            Log.Warn($"Package {file} refused: {ex.Message}");
            controlCenter?.Post("installError", new { file = Path.GetFileName(file), message = ex.Message });
        }
    }

    /// The user said yes: install (or update), allow its permissions, and put a new widget on the desktop.
    public object InstallPackage(string token)
    {
        if (!pendingPackages.Remove(token, out var p)) throw new BridgeException(Strings.AlreadyHandled);
        bool update = Catalog.Find(p.Manifest.Id) != null;
        foreach (var w in windows.Values.Where(w => w.Manifest.Id == p.Manifest.Id).ToList()) { w.Close(); windows.Remove(w.Cfg.Id); }
        hotReload?.Mute(Paths.UserWidgetsDir);
        try { Packages.Install(p, Catalog); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            Packages.Cancel(p);
            Reopen(p.Manifest.Id);
            throw new BridgeException(string.Format(Strings.InstallFailed, ex.Message));
        }
        Catalog.Scan();
        var m = Catalog.Find(p.Manifest.Id) ?? throw new BridgeException(Strings.NotLoadedSeeLog);
        Permissions.Grant(Config.Data, m);
        Reopen(m.Id);
        string? instanceId = update ? null : AddWidget(m).Id;
        Config.SaveSoon();
        return new { id = m.Id, name = m.DisplayName, version = m.Version, update, instanceId };
    }

    public void CancelPackage(string token)
    {
        if (pendingPackages.Remove(token, out var p)) Packages.Cancel(p);
    }

    /// Removes a third-party widget: its copies on the desktop, their saved data, and its folder
    /// (to the Recycle Bin).
    public void Uninstall(WidgetManifest m)
    {
        if (m.Builtin) throw new BridgeException(Strings.BuiltinCantUninstall);
        foreach (var inst in Config.Data.Instances.Where(i => i.Widget == m.Id).ToList()) Remove(inst);
        hotReload?.Mute(m.Dir);
        Packages.Recycle(m.Dir);
        Config.Data.Grants.Remove(m.Id);
        Config.Data.OwnWidgets.RemoveAll(x => x.Equals(m.Id, StringComparison.OrdinalIgnoreCase));
        Catalog.Scan();
        Config.SaveSoon();
        Log.Info($"Uninstalled {m.Id}");
    }

    public void SetFileAssociation(bool on)
    {
        Config.Data.FileAssociation = on;
        if (on) FileAssociation.Register(dataDirArg); else FileAssociation.Unregister();
        Config.SaveSoon();
    }

    public bool FileAssociationActive => FileAssociation.IsRegistered(dataDirArg);

    DocsWindow? docs;

    /// A guide ("widget", "plugin" or "theme"), in its own window.
    public void OpenDeveloperGuide(string which = "widget")
    {
        if (which is not ("plugin" or "theme")) which = "widget"; // a guide's file by name comes only from links in the guide window
        if (!File.Exists(Paths.Guide(which))) throw new BridgeException(Strings.GuideMissing);
        if (docs == null || docs.IsDisposed)
        {
            docs = new DocsWindow(this, which);
            docs.FormClosed += (_, _) => { docs = null; Trim.Soon(); };
            docs.Show();
        }
        else
        {
            docs.ShowGuide(which);
            if (docs.WindowState == FormWindowState.Minimized) docs.WindowState = FormWindowState.Normal;
            docs.Activate();
        }
    }

    public void ToggleLowResource()
    {
        SetLowResource(!Config.Data.LowResourceMode);
        if (MessageBox.Show(Strings.RestartNeeded, Strings.AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Question) == DialogResult.Yes)
            Restart();
    }

    /// Takes effect after a restart.
    public void SetLowResource(bool on)
    {
        Config.Data.LowResourceMode = on;
        Config.SaveNow();
    }

    /// Whether the running WebView2 was started in low-resource mode.
    public bool LowResourceActive { get; private set; }

    /// `extra`: more arguments for the new copy (--recovered=…, from Shell/ChannelHealth.cs).
    public void Restart(string? extra = null)
    {
        var args = $"--wait-pid={Environment.ProcessId}" + (dataDirArg != null ? $" \"--data-dir={dataDirArg}\"" : "") + (extra != null ? " " + extra : "");
        Process.Start(Environment.ProcessPath!, args);
        ExitThread();
    }

    // ───────────────────────── placement ─────────────────────────

    /// Picks a spot on the primary screen that doesn't overlap other widgets, filling columns
    /// from the top-right corner.
    Point FindFreeSpot(double widthDip, double heightDip)
    {
        var wa = Screen.PrimaryScreen!.WorkingArea;
        double scale = Win32.DpiAt(wa.X + 1, wa.Y + 1) / 96.0;
        int w = (int)(widthDip * scale), h = (int)(heightDip * scale);
        int gap = (int)(20 * scale), step = (int)(20 * scale);
        // open widgets count where they show now (a stand-in spot, if their monitor is missing)
        var taken = Config.Data.Instances.Select(i =>
        {
            if (windows.TryGetValue(i.Id, out var open)) return Rectangle.Inflate(open.CardRect(), gap, gap);
            double s = Win32.DpiAt(i.X, i.Y) / 96.0;
            return Rectangle.Inflate(new Rectangle(i.X, i.Y, (int)(i.Width * s), (int)(i.Height * s)), gap, gap);
        }).ToList();

        // FullWidget's own windows open now (the control center the widget was added from, a
        // workshop): a widget put under one wouldn't be seen, nor its own setup if it shows one
        // (when they leave no such spot, the one they cover least)
        var ours = new Form?[] { controlCenter, workshop, handshop }
            .Where(f => f is { IsDisposed: false, Visible: true, WindowState: not FormWindowState.Minimized })
            .Select(f => f!.Bounds).ToList();
        Point? best = null;
        long least = long.MaxValue;
        for (int x = wa.Right - gap - w; x >= wa.Left + gap && least > 0; x -= step)
            for (int y = wa.Top + gap; y + h <= wa.Bottom - gap && least > 0; y += step)
            {
                var r = new Rectangle(x, y, w, h);
                if (taken.Any(t => t.IntersectsWith(r))) continue;
                long covered = ours.Sum(o => { var i = Rectangle.Intersect(o, r); return (long)i.Width * i.Height; });
                if (covered < least) { least = covered; best = r.Location; }
            }
        return best ?? new Point(wa.Left + (wa.Width - w) / 2, wa.Top + (wa.Height - h) / 2);
    }

    /// Moves a widget that sticks out of its monitor's work area back inside it, as little as
    /// that takes (after it was made bigger in the control center, or asked to show where it is).
    /// One whose monitor is missing stays where it is.
    public void KeepOnScreen(WidgetWindow w)
    {
        if (w.Away != null) return;
        var card = w.CardRect();
        var wa = Screen.FromRectangle(card).WorkingArea;
        int x = Math.Max(wa.Left, Math.Min(card.X, wa.Right - card.Width));
        int y = Math.Max(wa.Top, Math.Min(card.Y, wa.Bottom - card.Height));
        if (x == card.X && y == card.Y) return;
        Log.Info($"Instance {w.Cfg.Id}: moved into the screen, ({card.X},{card.Y}) → ({x},{y})");
        w.MoveCardTo(x, y);
    }

    /// Whether a card at (x, y) of this size would be usefully visible on some monitor now.
    static bool OnSomeScreen(int x, int y, double widthDip, double heightDip)
    {
        double scale = Win32.DpiAt(x, y) / 96.0;
        var card = new Rectangle(x, y, (int)(widthDip * scale), (int)(heightDip * scale));
        return Win32.WorkAreas().Any(wa =>
        {
            var i = Rectangle.Intersect(wa, card);
            return i.Width >= 40 && i.Height >= 40;
        });
    }

    /// Null while the monitor a widget was placed on is there. When it is missing (turned off,
    /// unplugged) the widget hides with it, and this is a spot on a monitor that is there, for
    /// arrange mode and the shortcuts (see WidgetWindow.Away). The saved place is never
    /// overwritten, so the widget shows there again once that monitor returns.
    Point? StandIn(InstanceConfig inst, Point? current)
    {
        if (OnSomeScreen(inst.X, inst.Y, inst.Width, inst.Height)) return null;
        if (current is { } c && OnSomeScreen(c.X, c.Y, inst.Width, inst.Height)) return c;
        var spot = FindFreeSpot(inst.Width, inst.Height);
        Log.Info($"Instance {inst.Id}: its monitor at ({inst.X},{inst.Y}) is missing; hidden until it is back");
        return spot;
    }

    /// Monitors came or went. Windows also shuffles windows around by itself then, so every
    /// widget is put back where it belongs. Monitors waking up can take a moment to settle, so
    /// this runs again a little later.
    void OnDisplayChanged(object? sender, EventArgs e) => Post(ScreensChanged);

    void ScreensChanged()
    {
        screensSeen = ScreensNow();
        PlaceAll();
        displaySettle.Stop();
        displaySettle.Start();
    }

    // The monitors as they are: each one's work area. Checked every second or two as well, for a
    // change .NET didn't pass on (it can miss one while the PC is locked).
    string screensSeen = "";
    static string ScreensNow() => string.Join(",", Win32.WorkAreas().Select(r => $"{r.X} {r.Y} {r.Width} {r.Height}").Order());
    void WatchScreens()
    {
        var now = ScreensNow();
        if (now == screensSeen) return;
        bool first = screensSeen.Length == 0;
        screensSeen = now;
        if (first) return;
        Log.Info($"Screens changed: {now}");
        ScreensChanged();
    }

    /// Unlocked, or back from sleep: the monitors may have come and gone meanwhile.
    void OnSessionSwitch(object? sender, SessionSwitchEventArgs e)
    {
        if (e.Reason is SessionSwitchReason.SessionUnlock or SessionSwitchReason.ConsoleConnect) Post(() => { Health?.Quiet(TimeSpan.FromMinutes(1)); ScreensChanged(); });
    }
    void OnPowerModeChanged(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Resume) Post(() => { Health?.Quiet(TimeSpan.FromMinutes(1)); ScreensChanged(); });
    }

    /// A widget window was moved by someone else (Windows, after a screen change): back to its
    /// place, or to its stand-in spot while its monitor is missing.
    public void PutBack(WidgetWindow w) => w.ShowAt(StandIn(w.Cfg, w.Away));

    void PlaceAll()
    {
        foreach (var w in Windows.ToList())
        {
            var was = w.Away;
            var now = StandIn(w.Cfg, was);
            if (was != null && now == null) Log.Info($"Instance {w.Cfg.Id}: back on its own monitor");
            w.ShowAt(now);
        }
    }

    void OnUserPreferenceChanged(object? sender, UserPreferenceChangedEventArgs e)
    {
        if (e.Category is not (UserPreferenceCategory.General or UserPreferenceCategory.Color or UserPreferenceCategory.VisualStyle)) return;
        Post(() =>
        {
            var accent = Themes.SystemAccent;
            Themes.RefreshSystemAccent();
            if (accent == Themes.SystemAccent) return;
            foreach (var w in Windows) w.ApplyAppearance();
            UiAccent.Use(Config.Data.UiAccent);
            Config.Notify(); // the settings page shows Windows' colour
        });
    }

    // ───────────────────────── command line ─────────────────────────

    WidgetWindow? FindWindow(string idOrWidget) =>
        windows.GetValueOrDefault(idOrWidget) ?? Windows.FirstOrDefault(w => w.Manifest.Id == idOrWidget);

    /// Commands from `FullWidget.exe --cmd "..."`; several may be joined with ';'.
    static int[] Rect(Rectangle r) => new[] { r.X, r.Y, r.Width, r.Height };

    void Execute(string line)
    {
        // A file path may contain spaces and ';', so "install" takes the whole rest of the line.
        if (line.StartsWith("install-desk ", StringComparison.Ordinal))
        {
            Log.Info($"Command: {line}");
            OpenDeskPackage(line["install-desk ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.StartsWith("desk-export ", StringComparison.Ordinal))
        {
            // for testing: "desk-export <request.json>", the export sheet's choices with "file" to write
            Log.Info($"Command: {line}");
            _ = ExportDeskForTestAsync(line["desk-export ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.StartsWith("install-theme ", StringComparison.Ordinal))
        {
            Log.Info($"Command: {line}");
            OpenThemePackage(line["install-theme ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.StartsWith("install ", StringComparison.Ordinal))
        {
            Log.Info($"Command: {line}");
            OpenPackage(line["install ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.Contains(';'))
        {
            foreach (var part in line.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)) Execute(part);
            return;
        }
        Log.Info($"Command: {line}");
        var a = line.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (a.Length == 0) return;
        string Arg(int i) => i < a.Length ? a[i] : throw new ArgumentException($"'{a[0]}' needs more arguments");
        WidgetWindow Target() => FindWindow(Arg(1)) ?? throw new ArgumentException($"no widget '{Arg(1)}'");
        WidgetManifest Widget() => Catalog.Find(Arg(1)) ?? throw new ArgumentException($"widget '{Arg(1)}' not installed");
        try
        {
            switch (a[0])
            {
                case "activate": tray.Balloon(Strings.AlreadyRunning); break;
                case "exit":
                    // asked again while already exiting: something is holding it up, end now
                    if (exiting) { Log.Warn("Exit asked again while exiting: ending the process"); Environment.Exit(0); }
                    ExitThread();
                    break;
                case "add": AddWidget(Catalog.Find(Arg(1)) ?? throw new ArgumentException($"widget '{Arg(1)}' not installed")); break;
                case "remove": Remove(Target().Cfg); break;
                case "control": OpenControlCenter(a.Length > 1 ? Target().Cfg.Id : null); break;
                case "page": OpenControlCenter(page: Arg(1)); break; // for testing: "page market", "page settings" ("online" is the market's old name)
                case "workshop": OpenWorkshop(a.Length > 1 ? string.Join(' ', a.Skip(1)) : null); break; // for testing: the AI workshop, with a request in its box
                case "handshop": OpenHandshop(a.Length > 1 ? a[1] : null); break; // for testing: the workshop by hand ("handshop desk": on arranging a desk)
                case "widget-updates": _ = Market.CheckUpdatesAsync(); break; // for testing: look for new widget versions now
                case "wake": OnWake(a.Length > 1 ? a[1] : "resume"); break; // for testing: as if the PC had just woken up
                case "layout-new": CreateLayout(string.Join(' ', a.Skip(1))); break;
                case "layout": SwitchLayout(string.Join(' ', a.Skip(1))); break;
                case "layout-next": NextLayout(); break;
                case "shortcut": RunShortcut(Arg(1)); break; // for testing: as if a shortcut was pressed
                case "layout-delete": DeleteLayout(Layout(string.Join(' ', a.Skip(1)))?.Id ?? ""); break;
                case "backup": CreateBackup(string.Join(' ', a.Skip(1)).Trim('"')); break;   // for testing: "backup <file>"
                case "restore": RestoreBackup(string.Join(' ', a.Skip(1)).Trim('"')); break; // for testing: "restore <file>"
                case "menu": // for testing: open a menu at a point; "menu tray x y" or "menu <widget> x y"; "menu close"
                {
                    if (Arg(1) == "close") { menu?.Dismiss(); break; }
                    var at = new Point(int.Parse(Arg(2)), int.Parse(Arg(3)));
                    if (Arg(1) == "tray") ShowMenu(() => Menus.ForTray(this), at, fromTray: true);
                    else { var w = Target(); ShowMenu(() => Menus.ForInstance(this, w), at, fromTray: false); }
                    break;
                }
                case "edit": SetEditMode(Arg(1) == "on"); break;
#if DEBUG
                case "test-channel": WidgetWindow.DropMessages = Arg(1) == "off"; break; // for testing the health check: "test-channel off" drops every widget's messages
                case "test-hang": // for testing the UI watchdog: "test-hang 8" keeps the UI thread busy for 8 s
                    using (Watchdog.Doing("test-hang")) Thread.Sleep(TimeSpan.FromSeconds(double.Parse(Arg(1), System.Globalization.CultureInfo.InvariantCulture)));
                    break;
#endif
                case "identify": Target().Identify(); break;
                case "autostart": AutoStart.Enabled = Arg(1) == "on"; Config.SaveSoon(); break; // for testing (the Store copy switches its startup task)
                case "dump-state": // for UI development: the control center's state as JSON
                    File.WriteAllText(Arg(1), System.Text.Json.JsonSerializer.Serialize(new ControlBridge(this).State(), Json.Web));
                    break;
                case "lyrics": // for testing: "lyrics <out.json> <app>|<title>|<artist>|<ms>" looks a song up
                {
                    var q = string.Join(' ', a.Skip(2)).Split('|');
                    string outFile = Arg(1);
                    _ = Task.Run(async () =>
                    {
                        var r = await Providers.Lyrics.FindAsync(q[0], q[1], q.Length > 2 ? q[2] : "", "", q.Length > 3 ? long.Parse(q[3]) : 0);
                        File.WriteAllText(outFile, System.Text.Json.JsonSerializer.Serialize(r, Json.Web));
                    });
                    break;
                }
                case "wall-look": // for testing: "wall-look <out.json> <fit> <picture>" looks at a picture as the main screen's wallpaper
                {
                    string outFile = Arg(1), fit = Arg(2), pic = string.Join(' ', a.Skip(3)).Trim('"');
                    var scr = Screen.PrimaryScreen!;
                    _ = Task.Run(async () =>
                    {
                        var look = await WallLooks.AnalyzeAsync(pic, fit, scr.Bounds, scr.WorkingArea, ScaleOf(scr));
                        File.WriteAllText(outFile, System.Text.Json.JsonSerializer.Serialize(look == null ? null : new
                        {
                            look.Detail, look.Light, look.Faces, look.FacesChecked, look.Colors, look.Accent, picture = look.Picture?.Length,
                            work = new { width = scr.WorkingArea.Width / ScaleOf(scr), height = scr.WorkingArea.Height / ScaleOf(scr) },
                        }, Json.Web));
                    });
                    break;
                }
                case "dump-windows": // for testing: each widget window as Windows has it (shown, above every window)
                    File.WriteAllText(Arg(1), System.Text.Json.JsonSerializer.Serialize(Windows.Select(w => new
                    {
                        id = w.Cfg.Id,
                        hwnd = w.Handle.ToInt64(),
                        rect = Native.Win32.GetWindowRect(w.Handle, out var r) ? new[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top } : null,
                        card = new[] { w.Cfg.X, w.Cfg.Y },
                        away = w.Away is { } a ? new[] { a.X, a.Y } : null,
                        locked = w.Cfg.Locked,
                        shown = Native.Win32.IsWindowVisible(w.Handle),
                        topmost = (Native.Win32.GetWindowLongPtr(w.Handle, Native.Win32.GWL_EXSTYLE).ToInt64() & Native.Win32.WS_EX_TOPMOST) != 0,
                        ruleHidden = w.RuleHidden,
                        cardRect = Rect(w.CardRect()),
                        workArea = Rect(Screen.FromRectangle(w.CardRect()).WorkingArea),
                    }), Json.Web));
                    break;
                case "dump-control": // for testing: where the control center is, if it's open
                    File.WriteAllText(Arg(1), System.Text.Json.JsonSerializer.Serialize(new
                    {
                        bounds = controlCenter is { IsDisposed: false, Visible: true } cc ? Rect(cc.Bounds) : null,
                    }, Json.Web));
                    break;
                case "rescan": RescanWidgets(); break;
                case "reload": Target().Reload(); break;
                case "lock": SetLocked(Target(), Arg(2) == "on"); break;
                case "layer": SetLayer(Target(), Arg(2)); break;
                case "clickthrough": SetClickThrough(Target(), Arg(2) == "on"); break;
                case "style": SetAppearance(Target(), "style", Arg(2)); break;
                case "shadow": SetAppearance(Target(), "shadow", Arg(2) == "on"); break;
                case "backdrop": RefreshBackdrops(a.Length > 1 ? new[] { Target() } : null); break; // retake snapshot-card pictures
                case "move": Target().MoveCardTo(int.Parse(Arg(2)), int.Parse(Arg(3))); break;
                case "size": Target().SetSizeDip(double.Parse(Arg(2), CultureInfo.InvariantCulture), double.Parse(Arg(3), CultureInfo.InvariantCulture)); break;
                case "lock-all": SetAllLocked(true); break;
                case "unlock-all": SetAllLocked(false); break;
                case "hide-all": SetHideAll(true); break;
                case "show-all": SetHideAll(false); break;
                case "devtools": Target().OpenDevTools(); break;
                case "theme": SetGlobalTheme(Arg(1)); break;
                case "theme-of": SetInstanceTheme(Target(), Arg(2) == "global" ? null : Arg(2)); break;
                case "lang": SetLanguage(Arg(1)); break;
                case "setting": SetSetting(Target(), Arg(2), ParseValue(string.Join(' ', a.Skip(3)))); break;
                case "devmode": SetDeveloperMode(Arg(1) == "on"); break;
                case "guide": OpenDeveloperGuide(a.Length > 1 ? a[1] : "widget"); break;
                case "new-widget": CreateWidget(string.Join(' ', a.Skip(1))); break;
                case "export": Packages.Export(Widget(), string.Join(' ', a.Skip(2)).Trim('"')); break;
                case "theme-export": ExportTheme(Arg(1), string.Join(' ', a.Skip(2)).Trim('"')); break; // for testing: "theme-export <id> <file>"
                case "uninstall": Uninstall(Widget()); break;
                default: Log.Warn($"Unknown command '{a[0]}'"); break;
            }
        }
        catch (Exception ex) when (ex is ArgumentException or FormatException or JsonException or BridgeException or InvalidDataException or IOException)
        {
            Log.Warn($"Command failed: {ex.Message}");
        }
    }

    /// JSON when it parses (true, 42, "text", [..]); otherwise the raw text.
    static JsonElement ParseValue(string raw)
    {
        try { return System.Text.Json.JsonSerializer.Deserialize<JsonElement>(raw); }
        catch (JsonException) { return Json.Element(raw); }
    }

    // ───────────────────────── shutdown ─────────────────────────

    protected override void ExitThreadCore()
    {
        if (exiting) return;
        exiting = true;
        Watchdog.Stop(); // closing every window keeps the UI thread busy, as it should
        Health?.Dispose();
        Log.Info("Exiting");
        // A watchdog: the process ends once the message loop does, a moment from now. If the quit
        // gets lost (a loop of someone else's swallowing it), nothing would end it and the next
        // start would only hand its "activate" to a copy with no windows. A background thread
        // doesn't keep the process alive, so on a normal exit it simply goes with it.
        new Thread(() =>
        {
            Thread.Sleep(10_000);
            Log.Warn("Still running 10 s after exiting: ending the process");
            Environment.Exit(0);
        }) { IsBackground = true, Name = "exit watchdog" }.Start();
        marginWatch.Stop();
        fullscreenWatch.Stop();
        autoTimer.Stop();
        glanceWatch.Stop();
        showDesktop?.Dispose();
        wake.Dispose();
        StopHotReload();
        foreach (var p in pendingPackages.Values) Packages.Cancel(p);
        foreach (var d in pendingDesks.Values) Desks.Drop(d);
        deskOverlay?.Dispose();
        menu?.Dispose();
        SystemEvents.DisplaySettingsChanged -= OnDisplayChanged;
        SystemEvents.SessionSwitch -= OnSessionSwitch;
        SystemEvents.PowerModeChanged -= OnPowerModeChanged;
        SystemEvents.UserPreferenceChanged -= OnUserPreferenceChanged;
        Config.SaveNow();
        Storage.Flush();
        foreach (var w in windows.Values.ToList()) w.Close();
        windows.Clear();
        Commands.StopAll();
        Plugins.StopAll();
        Notifier.Dispose();
        Audio.Dispose();
        Media.Dispose();
        Keys?.Dispose();
        tray.Dispose();
        base.ExitThreadCore();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            Monitor.Dispose();
            Storage.Dispose();
            Config.Dispose();
        }
        base.Dispose(disposing);
    }
}
