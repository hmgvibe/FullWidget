using System.Text.Json;
using System.Text.Json.Serialization;

namespace FullWidget.Core;

sealed class AppConfig
{
    /// The format of config.json. 1.x wrote 1 (and ignores the number); 2.0 writes 2. An older one
    /// is backed up before it's brought up to date (ConfigStore.Upgrade).
    public const int CurrentVersion = 2;
    /// What a file without the number is taken to be: 1.x always wrote it, as 1.
    public int Version { get; set; } = 1;
    public bool FirstRunDone { get; set; }
    /// Set on the very first start only: the control center shows how to keep the tray icon on the
    /// taskbar until the user closes that hint. A config from an earlier version doesn't have it.
    public bool FirstRunHint { get; set; }
    /// "auto" follows Windows.
    public string Language { get; set; } = "auto";
    /// The colour of FullWidget's own windows (Windows/UiAccent.cs): null = its mint, "system" =
    /// Windows' accent colour, or "#rrggbb". Widgets have their theme's.
    public string? UiAccent { get; set; }
    /// Turns off GPU acceleration and asks WebView2 to use less memory. Needs a restart.
    public bool LowResourceMode { get; set; }
    /// Enables DevTools (F12), reload (F5) and reload-on-save in widgets.
    public bool DeveloperMode { get; set; }
    public bool HideAll { get; set; }
    /// While a full-screen app (game, video, slideshow) covers a monitor, its widgets hide and stop.
    public bool PauseOnFullscreen { get; set; } = true;
    /// While another app's window covers a widget entirely, the widget stops drawing (it keeps running).
    public bool PauseWhenCovered { get; set; } = true;
    /// The room left between widgets, and between a widget and the screen's edges, when they're
    /// lined up: dragged in arrange mode, arranged by hand in the workshop, or rearranged for
    /// another screen. In DIP; Gap is what's used.
    public double SnapGap { get; set; } = DefaultSnapGap;
    public const double DefaultSnapGap = 12, MaxSnapGap = 48;
    /// SnapGap within 0 … MaxSnapGap (config.json may say anything).
    [JsonIgnore] public double Gap => double.IsFinite(SnapGap) ? Math.Clamp(SnapGap, 0, MaxSnapGap) : DefaultSnapGap;
    /// The global theme (sdk/themes/&lt;id&gt;).
    public string ThemeId { get; set; } = Themes.DefaultId;
    /// The user's global appearance tweaks on top of the theme; cleared when the theme changes.
    public Dictionary<string, JsonElement> Theme { get; set; } = new();
    /// Permissions the user allowed, per third-party widget id. Built-in widgets need none.
    public Dictionary<string, List<string>> Grants { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    /// Widgets this user made with "新建組件": the user wrote them, so what they declare is allowed.
    public List<string> OwnWidgets { get; set; } = new();
    /// Lets Windows open .fwz files with FullWidget (double-click to install).
    public bool FileAssociation { get; set; } = true;
    /// The FullWidget market's index.json; empty = the default (Core/Market.cs).
    public string? MarketUrl { get; set; }
    /// Look for a new FullWidget now and then (Core/Updater.cs). Off unless the user turns it on:
    /// nothing goes online unasked.
    public bool AutoUpdateCheck { get; set; }
    /// The newest version the user was told about, so each one is announced once.
    public string? UpdateNotified { get; set; }
    /// The update check also looks at GitHub's preview versions, which install next to this copy
    /// (Core/Updater.cs). A preview copy always does.
    public bool PreviewUpdates { get; set; }
    /// A preview copy asked once whether to copy the stable FullWidget's settings and widgets.
    public bool CopyFromStableAsked { get; set; }
    /// Look in the FullWidget market now and then for new versions of the widgets the user installed
    /// (Core/Market.cs), and say so from the tray. Its own switch, off unless turned on.
    public bool WidgetUpdateCheck { get; set; }
    /// The newest version of each widget the user was told about, so each one is announced once.
    public Dictionary<string, string> WidgetUpdatesNotified { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    /// System-wide shortcuts by action (Shell/Hotkeys.cs), e.g. "notes": "Ctrl+Alt+N"; "" = off.
    public Dictionary<string, string> Hotkeys { get; set; } = FullWidget.Shell.Hotkeys.Defaults();
    /// Plugins the user allowed to run: name → SHA-256 of the plugin.json they saw (Core/Plugins.cs).
    public Dictionary<string, string> PluginApprovals { get; set; } = new(StringComparer.OrdinalIgnoreCase);
    /// The AI workshop's service (Workshop/Ai.cs). Its key isn't here: Workshop/AiKeys.cs.
    public AiSettings Ai { get; set; } = new();
    public List<InstanceConfig> Instances { get; set; } = new();
    /// Layouts ("work", "games", "clean"…): which widgets are on and where (App.SwitchLayout).
    public List<LayoutConfig> Layouts { get; set; } = new();
    /// The layout in use: what changes on the desktop belongs to it. Null when none is.
    public string? ActiveLayout { get; set; }
    /// Context automation (Core/Rules.cs, App.Automation.cs): its switch, and the rules, top first.
    public bool AutomationOn { get; set; } = true;
    public List<RuleConfig> Rules { get; set; } = new();
    /// What the rules switched to and from; null while they hold nothing.
    public AutoHeld? AutoHeld { get; set; }
}

sealed class AiSettings
{
    /// A provider's id (Workshop/AiProviders), or null before one is picked.
    public string? Provider { get; set; }
    /// The address, for "custom"; the others use their own unless this is set.
    public string? BaseUrl { get; set; }
    public string? Model { get; set; }
    /// Point-and-edit sends a picture of the part pointed at, when the model can see.
    public bool Screenshots { get; set; }
}

/// A layout: for each widget instance, on or off, and its place and size.
sealed class LayoutConfig
{
    public string Id { get; set; } = InstanceConfig.NewId();
    public string Name { get; set; } = "";
    /// The theme switching to this layout brings along; null leaves the theme as it is.
    public string? ThemeId { get; set; }
    /// The wallpaper switching to this layout brings along; null leaves it as it is. A desk applied
    /// with its wallpaper sets one, and the layout switched away from then keeps the wallpaper it
    /// had, so switching back brings that back.
    public LayoutWallpaper? Wallpaper { get; set; }
    /// By instance id. A widget added after the layout was last used isn't here: it's off in it.
    public Dictionary<string, LayoutSpot> Widgets { get; set; } = new();
}

sealed class LayoutWallpaper
{
    /// The picture's name in DataDir\wallpapers (Core/Desks.KeepWallpaper).
    public string File { get; set; } = "";
    /// Which screen (Screen.DeviceName, "\\.\DISPLAY1"); null for all of them.
    public string? Monitor { get; set; }
    /// fill, fit, stretch, center, tile or span.
    public string? Fit { get; set; }
}

sealed class LayoutSpot
{
    public bool Off { get; set; }
    public int X { get; set; }
    public int Y { get; set; }
    public double Width { get; set; }
    public double Height { get; set; }
}

/// One widget placed on the desktop. Several instances may share a widget type.
sealed class InstanceConfig
{
    public string Id { get; set; } = NewId();
    public string Widget { get; set; } = "";
    /// Top-left of the widget card in physical screen pixels (excludes the shadow margin).
    public int X { get; set; }
    public int Y { get; set; }
    /// Card size in device-independent pixels (96 DPI units).
    public double Width { get; set; }
    public double Height { get; set; }
    /// "desktop" | "normal" | "top"
    public string Layer { get; set; } = "desktop";
    /// Turned off: not on the desktop and not running, with its settings, place and saved
    /// content kept, so turning it on brings it back as it was (FullWidget#3).
    public bool Off { get; set; }
    public bool Locked { get; set; }
    public bool ClickThrough { get; set; }
    /// Overrides the global theme for this instance only; null follows the global theme.
    public string? ThemeId { get; set; }
    public Dictionary<string, JsonElement> Settings { get; set; } = new();
    public Dictionary<string, JsonElement> Appearance { get; set; } = new();
    public string? CustomCss { get; set; }

    public static string NewId() => Guid.NewGuid().ToString("N")[..10];
}

/// Loads and saves config.json. Saves are batched so dragging a widget doesn't hammer the disk.
sealed class ConfigStore : IDisposable
{
    readonly System.Windows.Forms.Timer saveTimer = new() { Interval = 600 };
    public AppConfig Data { get; private set; } = new();

    /// Raised on every change (each change schedules a save), e.g. so the control center can refresh.
    public event Action? Changed;

    public ConfigStore()
    {
        saveTimer.Tick += (_, _) => SaveNow();
    }

    public void Load()
    {
        // A broken file is kept for the user and the copy before it used; only without one, a fresh start.
        var read = Json.ReadRecovering<AppConfig>(Paths.ConfigFile, "Config");
        Data = read ?? new AppConfig { Version = AppConfig.CurrentVersion };
        if (read != null) Upgrade();
        MigrateIds();
    }

    /// Where the backup made before the last upgrade went (null when there was none).
    public string? UpgradeBackup { get; private set; }

    /// Settings an older FullWidget wrote: everything is backed up first (LocalDir\backups\
    /// before-&lt;version&gt;-….fwbackup, next to the copies made before a restore), then the
    /// settings are brought up to this format. Without that backup they stay as they are, and the
    /// next start tries again.
    void Upgrade()
    {
        int from = Data.Version;
        if (from > AppConfig.CurrentVersion) { Log.Warn($"Config: format {from} is from a newer FullWidget; reading what this one knows"); return; }
        if (from == AppConfig.CurrentVersion) return;
        try
        {
            Directory.CreateDirectory(Backup.SafetyDir);
            var file = Path.Combine(Backup.SafetyDir, $"before-{App.Version}-{DateTime.Now:yyyyMMdd-HHmmss}{Backup.Extension}");
            Backup.Create(file);
            UpgradeBackup = file;
        }
        catch (Exception ex)
        {
            Log.Error($"Config: couldn't back up the format {from} settings, so they stay as they are for now", ex);
            return;
        }
        // 1 → 2: nothing to convert yet; the stages of 2.0 that change the format add their steps here
        Data.Version = AppConfig.CurrentVersion;
        Log.Info($"Config: format {from} → {AppConfig.CurrentVersion}; the old settings are in {UpgradeBackup}");
        SaveNow();
    }

    /// Built-in widgets were "deskwidgets.*" before the app was renamed; they are "fullwidget.*" now.
    void MigrateIds()
    {
        bool changed = false;
        foreach (var i in Data.Instances)
            if (Catalog.Migrate(i.Widget) is var id && id != i.Widget) { i.Widget = id; changed = true; }
        if (Data.Grants.Keys.Any(k => Catalog.Migrate(k) != k))
        {
            var grants = new Dictionary<string, List<string>>(StringComparer.OrdinalIgnoreCase);
            foreach (var (k, v) in Data.Grants) grants[Catalog.Migrate(k)] = v;
            Data.Grants = grants;
            changed = true;
        }
        if (changed) { Log.Info("Config: built-in widget ids renamed to fullwidget.*"); SaveNow(); }
    }

    public void SaveSoon()
    {
        saveTimer.Stop();
        saveTimer.Start();
        Changed?.Invoke();
    }

    /// Tells listeners (the control center) that something changed, without saving.
    public void Notify() => Changed?.Invoke();

    public void SaveNow()
    {
        saveTimer.Stop();
        Changed?.Invoke();
        try { Json.WriteAtomic(Paths.ConfigFile, JsonSerializer.Serialize(Data, Json.File)); }
        catch (Exception ex) { Log.Error("Config save failed", ex); }
    }

    public void Dispose() => saveTimer.Dispose();
}
