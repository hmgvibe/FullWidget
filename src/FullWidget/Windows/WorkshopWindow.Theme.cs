using System.IO.Compression;
using System.Text;
using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Workshop;

namespace FullWidget.Windows;

/// 設計主題, in both workshops: a theme made from scratch (no built-in theme under it), by the AI
/// or by hand. It is a draft like a widget's, with the same conversation, versions and editor; in
/// the middle a set of real widgets wears it (ui/workshop/themestage.html, on the stage's host), and
/// what is checked is the standard a theme standing on its own has to meet (Workshop/ThemeRules.cs).
sealed partial class WorkshopWindow
{
    /// The widgets that show a theme: everyone has them, and they need no internet. Together they
    /// use every variable and shared part of the standard.
    static readonly string[] ThemeWidgets =
        { "fullwidget.clock", "fullwidget.todo", "fullwidget.calendar", "fullwidget.sysinfo", "fullwidget.countdown", "fullwidget.pomodoro", "fullwidget.notes", "fullwidget.habits" };

    /// Two versions of a theme shown side by side (their folders are the draft's compare\a and b).
    (int A, int B)? themeCompare;

    Draft NewThemeDraft(string name)
    {
        name = name.Trim();
        if (name.Length == 0) name = Strings.WsThemeName;
        var d = Draft.Create(name, Draft.FreeWidgetId(name, id => Themes.Find(id) != null || Directory.Exists(Path.Combine(Paths.UserThemesDir, id)), Draft.ThemeKind), theme: true);
        OpenDraft(d.Id);
        return d;
    }

    /// The theme again, its files changed: the page draws it from State, and the standard is checked.
    void ReloadTheme()
    {
        EndCompare();
        pageErrors.Clear();
        CheckTheme();
        Push();
    }

    void CheckTheme()
    {
        var d = Current;
        if (ThemeRules.Folder.Read(d.WidgetDir).Info is { } t && FullWidget.Core.Text.Pick(t.Name).Trim() is { Length: > 0 } name)
        {
            // the draft is called what the theme is called
            name = name.Length > 40 ? name[..40] : name;
            if (d.Name != name) { d.Name = name; d.Save(); }
        }
        LastProblems = ThemeRules.Check(d.WidgetDir);
        Post("checked", new { problems = LastProblems, pending = Array.Empty<string>() });
    }

    /// One value changed in the 樣式 panel, as a version.
    void EditTheme(string key, JsonElement value)
    {
        var d = Current;
        NotWhileAnswering();
        if (!d.IsTheme) throw new BridgeException(Strings.NoDraft);
        CommitHand();
        Dictionary<string, string> files;
        try { files = ThemeRules.Set(d.WidgetDir, key, value); }
        catch (InvalidDataException ex) { throw new BridgeException(string.Format(Strings.ThemeJsonBad, ex.Message)); }
        catch (ArgumentException ex) { throw new BridgeException(ex.Message.StartsWith("bad ", StringComparison.Ordinal) ? Strings.WsCantStyle : ex.Message); }
        var now = d.TextFilesNow();
        foreach (var f in files.Keys.ToList()) if (now.TryGetValue(f, out var old) && old == files[f]) files.Remove(f);
        if (files.Count == 0) return;
        string shown = value.ValueKind == JsonValueKind.String ? value.GetString()! : value.ValueKind == JsonValueKind.Undefined ? "—" : value.GetRawText();
        try { d.Write(files, "edit", $"{key}: {(shown.Length > 60 ? shown[..60] + "…" : shown)}"); }
        catch (Draft.DraftException ex) { throw new BridgeException(ex.Message); }
        ReloadTheme();
    }

    void CompareTheme(int a, int b)
    {
        var d = Current;
        d.Extract(a, Path.Combine(d.Dir, "compare", "a"));
        d.Extract(b, Path.Combine(d.Dir, "compare", "b"));
        themeCompare = (a, b);
        Post("compare", new { a, b });
        Push();
    }

    // ───────────────────────── in use, on the market ─────────────────────────

    /// The theme the desktop had before this one was put on it, for 換回原來的.
    (string Id, Dictionary<string, JsonElement> Tweaks)? themeBefore;

    /// Puts the theme with the user's themes (or updates it there); use: on the desktop too.
    object InstallTheme(bool confirmed, bool use)
    {
        var d = Current;
        var t = ThemeRules.Folder.Read(d.WidgetDir) is { Info: { } info } ? info : throw new BridgeException(ThemeRules.Folder.Read(d.WidgetDir).Problem ?? Strings.BadTheme);
        bool have = Themes.Find(d.WidgetId) != null, inUse = app.Config.Data.ThemeId == d.WidgetId;
        if (!confirmed && !inUse)
            return new { ask = true, name = t.DisplayName, update = have, tweaks = app.Config.Data.Theme.Count > 0, now = Themes.Get(app.Config.Data.ThemeId).DisplayName };
        var before = (app.Config.Data.ThemeId, new Dictionary<string, JsonElement>(app.Config.Data.Theme));
        var done = app.InstallTheme(Zip(d.WidgetDir, null), d.WidgetId, null);
        bool changed = use && !inUse;
        if (changed) { app.SetGlobalTheme(done.Id); themeBefore = before; }
        d.Installed = true;
        d.Save();
        Log.Info($"Workshop: theme draft {d.Id} {(have ? "updated" : "installed")} as {done.Id}{(changed ? ", in use" : "")}");
        Push();
        return new { id = done.Id, name = done.DisplayName, update = have, used = changed || inUse, back = changed ? Themes.Get(before.ThemeId).DisplayName : null };
    }

    /// 換回原來的: the theme from before, with the tweaks the user had on it.
    void ThemeBack()
    {
        if (themeBefore is not { } was) return;
        themeBefore = null;
        app.SetGlobalTheme(was.Id);
        foreach (var (k, v) in was.Tweaks) app.SetThemeOverride(k, v);
        Push();
    }

    public void ThemesChanged()
    {
        if (!IsDisposed && draft is { IsTheme: true }) Push();
    }

    /// The Themes page has this draft as it is now: the same files, byte for byte (a picture of the
    /// theme there doesn't count).
    static bool ThemeSaved(Draft d)
    {
        if (Themes.Find(d.WidgetId) is not { Builtin: false, Dir: { } there } || !Directory.Exists(there)) return false;
        static Dictionary<string, string> Files(string dir) => Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories)
            .ToDictionary(f => Path.GetRelativePath(dir, f), f => f, StringComparer.OrdinalIgnoreCase);
        try
        {
            var mine = Files(d.WidgetDir);
            var kept = Files(there);
            if (!mine.ContainsKey("preview.png")) kept.Remove("preview.png");
            return mine.Count == kept.Count && mine.All(f => kept.TryGetValue(f.Key, out var k)
                && new FileInfo(k).Length == new FileInfo(f.Value).Length && File.ReadAllBytes(k).AsSpan().SequenceEqual(File.ReadAllBytes(f.Value)));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return false; } // being written: not yet
    }

    static byte[] Zip(string dir, string? id)
    {
        using var ms = new MemoryStream();
        using (var zip = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            foreach (var f in Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories))
            {
                var rel = Path.GetRelativePath(dir, f).Replace('\\', '/');
                using var s = zip.CreateEntry(rel, CompressionLevel.Optimal).Open();
                s.Write(id != null && rel.Equals("theme.json", StringComparison.OrdinalIgnoreCase)
                    ? new UTF8Encoding(false).GetBytes(ManifestText.SetString(File.ReadAllText(f), "id", id))
                    : File.ReadAllBytes(f));
            }
        return ms.ToArray();
    }

    /// A .fwtheme to share or submit, with the id it will have on the market.
    object? ExportThemeDraft(string? github)
    {
        var d = Current;
        string slug = d.WidgetId[(d.WidgetId.IndexOf('.') + 1)..];
        string id = github is { Length: > 0 } ? github.Trim().ToLowerInvariant() + "." + slug : d.WidgetId;
        if (ThemeRules.Folder.Read(d.WidgetDir) is { Problem: { } why }) throw new BridgeException(why);
        using var dlg = new SaveFileDialog
        {
            Title = Strings.ExportThemeTitle, Filter = Strings.ThemeFilter, FileName = slug + ThemePackages.Extension,
            InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.Desktop), OverwritePrompt = true,
        };
        if (dlg.ShowDialog(this) != DialogResult.OK) return null;
        try { File.WriteAllBytes(dlg.FileName, Zip(d.WidgetDir, id)); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { throw new BridgeException(ex.Message); }
        return new { path = dlg.FileName, name = Path.GetFileName(dlg.FileName), id };
    }

    // ───────────────────────── what the page shows ─────────────────────────

    /// The theme for the page: how the stage loads it, and its values for the 樣式 panel.
    object ThemeState(Draft d)
    {
        var f = ThemeRules.Folder.Read(d.WidgetDir);
        string[] colors = { "--w-fg-muted", "--w-fg-faint", "--w-on-accent", "--w-warn", "--w-danger", "--w-border", "--w-rule", "--w-track", "--w-control-bg", "--w-hover" };
        return new
        {
            ok = f.Info != null,
            problem = f.Problem,
            name = f.Info?.DisplayName, about = f.Info != null ? FullWidget.Core.Text.Pick(f.Info.Description) : null, version = f.Info?.Version,
            light = f.Light,
            appearance = Appearance.Defaults.Keys.ToDictionary(k => k, k => f.Info != null && f.Info.Appearance.TryGetValue(k, out var v) ? v : Appearance.Defaults[k]),
            vars = f.Vars.Where(kv => kv.Key.StartsWith("--w-", StringComparison.Ordinal)).ToDictionary(kv => kv.Key, kv => kv.Value),
            // the same colours worked out, for the swatches
            colors = colors.Where(c => f.Color(c) != null).ToDictionary(c => c, c => ThemeRules.Css(f.Color(c)!.Value)),
            shapes = ThemeRules.Shapes.ToDictionary(s => s.Key, s => CssEdit.Read(f.Css, s.Value).GetValueOrDefault("border-radius")),
            widgets = ThemeWidgets.Where(id => app.Catalog.Find(id) != null),
            pages = themeCompare != null
                ? new[] { ThemePage(d, "a", Path.Combine(d.Dir, "compare", "a")), ThemePage(d, "b", Path.Combine(d.Dir, "compare", "b")) }
                : new[] { ThemePage(d, "now", d.WidgetDir) },
            compare = themeCompare is { } c2 ? new { a = c2.A, b = c2.B } : null,
            shadowKind = !f.Flag("shadow") ? "none" : ThemeRules.Shadows.FirstOrDefault(s => f.Vars.GetValueOrDefault("--w-shadow") == s.Value).Key,
            inUse = app.Config.Data.ThemeId == d.WidgetId,
            saved = ThemeSaved(d),
        };
    }

    /// As widget-host.js takes a theme that stands alone; the file's time in its address loads it again once it changed.
    static object ThemePage(Draft d, string which, string dir)
    {
        var f = ThemeRules.Folder.Read(dir);
        long time = Directory.Exists(dir) ? Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Select(x => File.GetLastWriteTimeUtc(x).Ticks).DefaultIfEmpty(0).Max() : 0;
        return new { id = d.WidgetId, href = $"https://{StageHost}/draft/{d.Id}/{which}/theme.css?v={time}-{d.Current}", appearance = f.Info?.Appearance ?? new() };
    }

    /// "draft/&lt;id&gt;/&lt;now|a|b&gt;/…" on the stage's host: the open theme draft's files.
    string? DraftThemeRoot(string id, string which) =>
        draft is { IsTheme: true } d && d.Id == id ? which switch { "now" => d.WidgetDir, "a" or "b" => Path.Combine(d.Dir, "compare", which), _ => null } : null;
}
