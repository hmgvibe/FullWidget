using System.Diagnostics;
using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// Themes: the global one, a widget's own, editing, saving, .fwtheme packages.
sealed partial class App
{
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
}
