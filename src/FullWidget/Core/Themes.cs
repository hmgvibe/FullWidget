using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Microsoft.Win32;

namespace FullWidget.Core;

/// A global look: theme.json (name + appearance defaults the host needs to know, e.g. card style
/// and colours) plus theme.css (everything else, loaded by the page).
///
/// The built-in ones are in sdk/themes/&lt;id&gt;; the user's (from the market, or made later in the
/// theme editor) in DataDir\themes\&lt;id&gt;. A theme of the user's either builds on a built-in one
/// (base: its appearance comes first and its theme.css loads first, so what widgets do for that
/// theme still applies) or stands on its own (no base).
sealed class ThemeInfo
{
    public string Id { get; set; } = "";
    public JsonElement? Name { get; set; }
    public JsonElement? Description { get; set; }
    /// The built-in theme this one builds on; null for a built-in theme or one that stands alone.
    public string? Base { get; set; }
    public string? Version { get; set; }
    public string? Author { get; set; }
    public Dictionary<string, JsonElement> Appearance { get; set; } = new();
    /// What the theme editor set beyond the appearance values (fonts, texture, control shapes…);
    /// it writes them into theme.css as well (Core/ThemeStudio.cs), so the theme works anywhere.
    public Dictionary<string, JsonElement>? Editor { get; set; }

    /// Its folder.
    [JsonIgnore] public string Dir { get; set; } = "";
    [JsonIgnore] public bool Builtin { get; set; }
    [JsonIgnore] public string DisplayName => Text.Pick(Name, Id);
    /// With the file's time, so a page loads it again once it changed (the editor, or the user's own editor).
    [JsonIgnore] public string CssHref => $"/__fw/themes/{Id}/theme.css?v={(File.Exists(CssFile) ? File.GetLastWriteTimeUtc(CssFile).Ticks : 0)}";
    [JsonIgnore] public string CssFile => Path.Combine(Dir, "theme.css");
    /// Made here (the theme editor works on these); the market's are copied first.
    [JsonIgnore] public bool Mine => !Builtin && Id.StartsWith(ThemeStudio.MinePrefix, StringComparison.Ordinal);
    /// What data-theme and widget.theme say: the built-in theme it builds on, or its own id, so
    /// html[data-theme="paper"] keeps working in a theme made from paper.
    [JsonIgnore] public string PageTheme => Base ?? Id;
    /// data-theme-base: the built-in theme in use or built on; "" for one that stands alone.
    [JsonIgnore] public string PageThemeBase => Builtin ? Id : Base ?? "";
    /// A picture of it for the control center: preview.png in its folder, if there is one.
    [JsonIgnore] public string? PreviewFile => Builtin ? null : File.Exists(Path.Combine(Dir, "preview.png")) ? Path.Combine(Dir, "preview.png") : null;
}

static class Themes
{
    public const string DefaultId = "instrument";
    /// The built-in themes' ids: no theme of the user's may take them.
    public static readonly string[] BuiltinIds = ["instrument", "type", "paper"];
    /// Like widget ids: "hmgvibe.sakura" from the market, "my.sakura" made here.
    static readonly Regex IdPattern = new(@"^[a-z0-9][a-z0-9._-]{1,63}$", RegexOptions.Compiled);

    static readonly List<ThemeInfo> all = new();
    static readonly ThemeInfo Fallback = new() { Id = DefaultId, Builtin = true };

    public static IReadOnlyList<ThemeInfo> All => all;

    /// The Windows accent colour, in the lighter shade Windows itself uses on dark surfaces.
    public static string SystemAccent { get; private set; } = "#60cdff";

    public static ThemeInfo Get(string? id) =>
        all.FirstOrDefault(t => t.Id == id) ?? all.FirstOrDefault(t => t.Id == DefaultId) ?? Fallback;

    public static ThemeInfo? Find(string? id) => all.FirstOrDefault(t => t.Id == id);

    public static bool ValidId(string? id) => id != null && IdPattern.IsMatch(id) && !BuiltinIds.Contains(id);

    public static void Load()
    {
        all.Clear();
        var dir = Paths.ThemesDir;
        if (Directory.Exists(dir))
        {
            foreach (var file in Directory.GetFiles(dir, "theme.json", SearchOption.AllDirectories))
            {
                try
                {
                    var t = JsonSerializer.Deserialize<ThemeInfo>(File.ReadAllText(file), Json.File);
                    if (t == null || string.IsNullOrEmpty(t.Id)) continue;
                    t.Base = null;
                    t.Builtin = true;
                    t.Dir = Path.GetDirectoryName(file)!;
                    all.Add(t);
                }
                catch (Exception ex) { Log.Warn($"Theme {file} skipped: {ex.Message}"); }
            }
        }
        // Keep the default first, the rest in a stable order.
        all.Sort((a, b) => a.Id == DefaultId ? -1 : b.Id == DefaultId ? 1 : string.CompareOrdinal(a.Id, b.Id));
        var mine = new List<ThemeInfo>();
        if (Directory.Exists(Paths.UserThemesDir))
            foreach (var d in Directory.GetDirectories(Paths.UserThemesDir))
            {
                if (Path.GetFileName(d).StartsWith('.')) continue; // being installed
                if (ReadUserTheme(d, out var why) is { } t) mine.Add(t);
                else Log.Warn($"Theme {d} skipped: {why}");
            }
        all.AddRange(mine.OrderBy(t => t.DisplayName, StringComparer.CurrentCultureIgnoreCase));
        RefreshSystemAccent();
        Log.Info($"Themes: {string.Join(", ", all.Select(t => t.Id))}; system accent {SystemAccent}");
    }

    /// A theme folder of the user's (or one about to be installed), checked: its theme.json names
    /// the folder, a free id, and a built-in base if any. Null with the reason when it isn't one.
    public static ThemeInfo? ReadUserTheme(string dir, out string why, string? folderName = null)
    {
        why = "";
        var file = Path.Combine(dir, "theme.json");
        if (!File.Exists(file)) { why = "no theme.json"; return null; }
        ThemeInfo? t;
        try { t = JsonSerializer.Deserialize<ThemeInfo>(File.ReadAllText(file), Json.File); }
        catch (JsonException ex) { why = $"theme.json: {ex.Message}"; return null; }
        if (t == null || !ValidId(t.Id)) { why = $"id \"{t?.Id}\" isn't one a theme may have"; return null; }
        if (t.Id != (folderName ?? Path.GetFileName(dir))) { why = $"id {t.Id} doesn't match its folder"; return null; }
        if (t.Base != null && !BuiltinIds.Contains(t.Base)) { why = $"base \"{t.Base}\" isn't a built-in theme"; return null; }
        t.Dir = dir;
        t.Builtin = false;
        return t;
    }

    public static void RefreshSystemAccent()
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Explorer\Accent");
            // AccentPalette: 8 RGBA entries from lightest to darkest; entry 1 is "light 2".
            if (key?.GetValue("AccentPalette") is byte[] p && p.Length >= 8)
            {
                SystemAccent = $"#{p[4]:x2}{p[5]:x2}{p[6]:x2}";
                return;
            }
            using var dwm = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\DWM");
            if (dwm?.GetValue("AccentColor") is int abgr)
                SystemAccent = $"#{abgr & 0xFF:x2}{(abgr >> 8) & 0xFF:x2}{(abgr >> 16) & 0xFF:x2}";
        }
        catch (Exception ex) { Log.Warn($"System accent unreadable: {ex.Message}"); }
    }
}
