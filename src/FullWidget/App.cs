using System.Diagnostics;
using System.Globalization;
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
        Covers = new Shell.CoverWatch(() => windows.Values, () => Config.Data.PauseWhenCovered);
        fullscreenWatch.Tick += (_, _) => { WatchFullscreen(); Covers.Check(); showDesktop.Check(); wake.Tick(); WatchScreens(); };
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

    /// Widgets under another app's window stop drawing (Shell/CoverWatch.cs).
    public Shell.CoverWatch? Covers { get; private set; }

    public void SetPauseWhenCovered(bool on)
    {
        Config.Data.PauseWhenCovered = on;
        Config.SaveSoon();
        if (!on) Covers?.UncoverAll();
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
        Covers?.Dispose();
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
