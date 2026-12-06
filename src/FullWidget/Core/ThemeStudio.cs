using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace FullWidget.Core;

/// Themes made here ("my.<name>" in DataDir\themes): saving the current look as one, copying,
/// renaming, the theme editor's changes, and .fwtheme files in and out.
///
/// The editor keeps its values in theme.json: the appearance values the host turns into CSS
/// variables, and "editor" for the rest (secondary text colour, fonts, border, shadow, texture,
/// the shape of check boxes and buttons). Those it also writes as CSS at the top of theme.css,
/// between two marked comments, so the theme looks the same wherever theme.css is loaded (another
/// PC, the market's pictures); what the user writes in theme.css outside that part stays theirs.
static class ThemeStudio
{
    public const string MinePrefix = "my.";
    const string Start = "/* ── 主題編輯器：這一段由編輯器產生，改這裏的值請用主題編輯器 ── */";
    const string End = "/* ── 主題編輯器產生的到這裏 ── */";

    /// The editor's own values and what each may be.
    public static readonly Dictionary<string, string[]?> EditorKeys = new()
    {
        ["muted"] = null,      // a colour
        ["fontTitle"] = null,  // a font name
        ["fontNum"] = null,
        ["border"] = null,     // a colour, or "none"
        ["shadowSize"] = ["soft", "strong"],
        ["texture"] = ["none", "paper", "image"],
        ["textureImage"] = null, // the picture's file name in the theme's folder
        ["check"] = ["round", "square"],
        ["button"] = ["rounded", "pill", "square"],
    };

    // the faint paper fibre of the built-in Paper theme
    const string Grain = "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 0.3  0 0 0 0 0.25  0 0 0 0 0.2  0 0 0 .07 0'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")";

    public sealed class StudioException(string message) : Exception(message);

    // ───────────────────────── new themes ─────────────────────────

    /// A free id for a new theme of the user's, from its name ("Sakura" → my.sakura, a Chinese
    /// name → my.theme, then -2, -3…).
    public static string NewId(string name)
    {
        var slug = Regex.Replace(name.Trim().ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        if (slug.Length == 0) slug = "theme";
        if (slug.Length > 40) slug = slug[..40].Trim('-');
        string id = MinePrefix + slug;
        for (int n = 2; Directory.Exists(Path.Combine(Paths.UserThemesDir, id)) || Themes.Find(id) != null; n++) id = $"{MinePrefix}{slug}-{n}";
        return id;
    }

    /// Saves a theme as it looks now (its values with the user's tweaks) as a new one of the
    /// user's. inherit: built on the same built-in theme (what widgets do for it still applies);
    /// otherwise standing alone, with that theme's CSS copied in so it looks the same.
    public static ThemeInfo SaveAs(ThemeInfo from, IReadOnlyDictionary<string, JsonElement> tweaks, string name, bool inherit)
    {
        name = CheckName(name);
        var basis = Themes.Find(from.Base);
        string? baseId = inherit ? (from.Builtin ? from.Id : from.Base) : null;
        var appearance = new Dictionary<string, JsonElement>();
        // standing alone, it needs the base's values itself
        if (!inherit && basis != null) foreach (var (k, v) in basis.Appearance) appearance[k] = v;
        if (!inherit || !from.Builtin) foreach (var (k, v) in from.Appearance) appearance[k] = v;
        foreach (var (k, v) in tweaks) if (Core.Appearance.Defaults.ContainsKey(k)) appearance[k] = v;

        var css = new StringBuilder();
        if (!inherit && from.Builtin) css.Append(ReadCss(from));
        else if (!inherit && basis != null) css.Append(ReadCss(basis)).Append('\n');
        if (!from.Builtin) css.Append(UserCss(ReadCss(from)));
        if (css.Length == 0) css.Append(Template(baseId));

        var t = new ThemeInfo
        {
            Id = NewId(name), Name = Json.Element(name), Version = "1.0.0", Base = baseId,
            Appearance = appearance, Editor = from.Editor is { Count: > 0 } e ? new(e) : null,
        };
        // a theme of the user's brings its fonts and pictures along
        if (!from.Builtin)
        {
            CopyDir(from.Dir, Path.Combine(Paths.UserThemesDir, t.Id));
            foreach (var f in new[] { "theme.json", "theme.css", "preview.png" }) File.Delete(Path.Combine(Paths.UserThemesDir, t.Id, f));
        }
        Write(t, css.ToString());
        return t;
    }

    /// A copy to change: a market theme can't be edited (an update would undo it), its copy can.
    public static ThemeInfo Copy(ThemeInfo from, string name)
    {
        if (from.Builtin) throw new StudioException("built in");
        name = CheckName(name);
        string id = NewId(name), to = Path.Combine(Paths.UserThemesDir, id);
        CopyDir(from.Dir, to);
        var t = Themes.ReadUserTheme(to, out var why, folderName: from.Id) ?? throw new StudioException(why);
        t.Id = id; t.Name = Json.Element(name); t.Version = "1.0.0"; t.Author = null; t.Dir = to;
        WriteJson(t);
        return t;
    }

    public static void Rename(ThemeInfo t, string name)
    {
        if (!t.Mine) throw new StudioException("not the user's");
        t.Name = Json.Element(CheckName(name));
        WriteJson(t);
    }

    static string CheckName(string name)
    {
        name = name.Trim();
        if (name.Length == 0) throw new StudioException(Shell.Strings.ThemeNameEmpty);
        return name.Length > 32 ? name[..32] : name;
    }

    static string Template(string? baseId) =>
        (baseId != null ? $"/* 這個主題在「{baseId}」的基礎上改：那套主題的 theme.css 先載入，這裏的寫在它後面。 */\n" : "/* 一套獨立的主題。 */\n") +
        "/* 只改一個組件：:root[data-widget=\"fullwidget.clock\"] .time { … } */\n";

    // ───────────────────────── the editor ─────────────────────────

    /// One change from the editor: an appearance value, one of its own (EditorKeys), the name, or
    /// the base ("" for none). null removes the value, so the base theme's shows through.
    public static void Edit(ThemeInfo t, string key, JsonElement? value)
    {
        if (!t.Mine) throw new StudioException("not the user's");
        bool clear = value is not { } v || v.ValueKind == JsonValueKind.Null;
        if (key == "name") { Rename(t, clear ? "" : value!.Value.GetString() ?? ""); return; }
        if (key == "base")
        {
            var b = clear ? null : value!.Value.GetString();
            t.Base = string.IsNullOrEmpty(b) ? null : Themes.BuiltinIds.Contains(b) ? b : throw new StudioException($"no theme {b}");
        }
        else if (Core.Appearance.Defaults.ContainsKey(key))
        {
            if (clear) t.Appearance.Remove(key); else t.Appearance[key] = value!.Value.Clone();
        }
        else if (EditorKeys.TryGetValue(key, out var allowed))
        {
            t.Editor ??= new();
            if (clear) t.Editor.Remove(key);
            else
            {
                if (value!.Value.ValueKind != JsonValueKind.String) throw new StudioException($"{key} takes text");
                var s = value.Value.GetString() ?? "";
                if (allowed != null && !allowed.Contains(s)) throw new StudioException($"{key} can't be {s}");
                t.Editor[key] = Json.Element(s);
            }
        }
        else throw new StudioException($"unknown {key}");
        Write(t, UserCss(ReadCss(t)));
    }

    /// A picture to tile on the cards: copied into the theme as texture.<ext>.
    public static void SetTexture(ThemeInfo t, string file)
    {
        if (!t.Mine) throw new StudioException("not the user's");
        var ext = Path.GetExtension(file).ToLowerInvariant();
        if (ext is not (".png" or ".jpg" or ".jpeg" or ".webp" or ".gif")) throw new StudioException(Shell.Strings.ThemePictureKind);
        long size = new FileInfo(file).Length;
        foreach (var old in Directory.GetFiles(t.Dir, "texture.*")) File.Delete(old);
        if (FolderBytes(t.Dir) + size > ThemePackages.MaxBytes) throw new StudioException(string.Format(Shell.Strings.ThemeTooLarge, Path.GetFileName(file)));
        File.Copy(file, Path.Combine(t.Dir, "texture" + ext), overwrite: true);
        t.Editor ??= new();
        t.Editor["texture"] = Json.Element("image");
        t.Editor["textureImage"] = Json.Element("texture" + ext);
        Write(t, UserCss(ReadCss(t)));
    }

    /// The CSS the editor's values make (empty when it set none).
    public static string EditorCss(ThemeInfo t)
    {
        var e = t.Editor ?? new();
        string? S(string k) => e.TryGetValue(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        var root = new List<string>();
        if (Color(S("muted")) is { } muted) root.Add($"--w-fg-muted: {muted};");
        if (Font(S("fontTitle")) is { } title) root.Add($"--w-font-title: {title}, var(--w-font);");
        if (Font(S("fontNum")) is { } num) root.Add($"--w-font-num: {num}, var(--w-font);");
        if (S("border") == "none") root.Add("--w-border: transparent;");
        else if (Color(S("border")) is { } border) root.Add($"--w-border: {border};");
        switch (S("shadowSize"))
        {
            case "soft": root.Add("--w-shadow: 0 calc(3px / var(--w-size-scale)) calc(10px / var(--w-size-scale)) rgba(0, 0, 0, 0.22);"); break;
            case "strong": root.Add("--w-shadow: 0 calc(2px / var(--w-size-scale)) calc(4px / var(--w-size-scale)) rgba(0, 0, 0, 0.28), 0 calc(5px / var(--w-size-scale)) calc(12px / var(--w-size-scale)) rgba(0, 0, 0, 0.46);"); break;
        }
        var sb = new StringBuilder();
        // :root:root: as strong as a theme's :root:lang(…) (Paper's fonts per language), and later
        if (root.Count > 0) sb.Append(":root:root {\n  ").Append(string.Join("\n  ", root)).Append("\n}\n");
        switch (S("texture"))
        {
            case "none": sb.Append("body { background: var(--w-bg); }\n"); break;
            case "paper": sb.Append($"body {{ background: {Grain}, var(--w-bg); }}\n"); break;
            case "image" when SafeFile(S("textureImage")) is { } pic && File.Exists(Path.Combine(t.Dir, pic)):
                sb.Append($"body {{ background: url(\"{pic}\") repeat, var(--w-bg); }}\n"); break;
        }
        switch (S("check"))
        {
            case "round": sb.Append(".w-check { border-radius: 50%; }\n"); break;
            case "square": sb.Append(".w-check { border-radius: 3px; }\n"); break;
        }
        switch (S("button"))
        {
            case "rounded": sb.Append(".w-btn { border-radius: 8px; }\n"); break;
            case "pill": sb.Append(".w-btn { border-radius: 99px; }\n"); break;
            case "square": sb.Append(".w-btn { border-radius: 2px; }\n"); break;
        }
        return sb.ToString();
    }

    static string? Color(string? s) =>
        s != null && s.Trim().StartsWith('#') && Core.Appearance.ParseColor(s) is { } c ? $"#{c.r:x2}{c.g:x2}{c.b:x2}" : null;
    static string? Font(string? s)
    {
        var name = new string((s ?? "").Where(c => c is not ('"' or '\'' or ';' or '{' or '}' or '<' or '>' or '\\')).ToArray()).Trim();
        return name.Length is > 0 and <= 64 ? $"\"{name}\"" : null;
    }
    static string? SafeFile(string? s) => s != null && Regex.IsMatch(s, @"^[a-z0-9._-]{1,40}$") ? s : null;

    // ───────────────────────── files ─────────────────────────

    static string ReadCss(ThemeInfo t) => File.Exists(t.CssFile) ? File.ReadAllText(t.CssFile) : "";

    /// theme.css without the editor's part: what the user wrote.
    public static string UserCss(string css)
    {
        int a = css.IndexOf(Start, StringComparison.Ordinal), b = css.IndexOf(End, StringComparison.Ordinal);
        return a >= 0 && b > a ? (css[..a] + css[(b + End.Length)..].TrimStart('\r', '\n')) : css;
    }

    /// The editor's part goes first, after any @charset / @import (they must lead the file), so
    /// what the user wrote comes later and wins.
    static string WithEditorCss(ThemeInfo t, string userCss)
    {
        string block = EditorCss(t);
        if (block.Length == 0) return userCss;
        var lead = Regex.Match(userCss, @"^(\s*@(charset|import)\b[^;]*;)*\s*");
        return userCss[..lead.Length] + Start + "\n" + block + End + "\n" + userCss[lead.Length..];
    }

    static void Write(ThemeInfo t, string userCss)
    {
        t.Dir = Path.Combine(Paths.UserThemesDir, t.Id);
        Directory.CreateDirectory(t.Dir);
        WriteJson(t);
        Json.WriteAtomic(t.CssFile, WithEditorCss(t, userCss));
    }

    static void WriteJson(ThemeInfo t)
    {
        if (t.Editor is { Count: 0 }) t.Editor = null;
        Json.WriteAtomic(Path.Combine(t.Dir, "theme.json"), JsonSerializer.Serialize(t, Json.File));
        foreach (var leftover in new[] { "theme.json.bak", "theme.css.bak" }) File.Delete(Path.Combine(t.Dir, leftover));
    }

    public static long FolderBytes(string dir) =>
        Directory.Exists(dir) ? Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length) : 0;

    static void CopyDir(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (var f in Directory.GetFiles(from)) if (!Path.GetFileName(f).StartsWith('.')) File.Copy(f, Path.Combine(to, Path.GetFileName(f)));
        foreach (var d in Directory.GetDirectories(from)) if (!Path.GetFileName(d).StartsWith('.')) CopyDir(d, Path.Combine(to, Path.GetFileName(d)));
    }

    /// A .fwtheme of a theme: its folder as a zip, hidden files left out.
    public static void Export(ThemeInfo t, string file)
    {
        if (t.Builtin) throw new StudioException("built in");
        if (FolderBytes(t.Dir) > ThemePackages.MaxBytes) throw new StudioException(string.Format(Shell.Strings.ThemeTooLarge, t.DisplayName));
        var tmp = file + ".tmp";
        File.Delete(tmp);
        using (var zip = ZipFile.Open(tmp, ZipArchiveMode.Create))
            foreach (var f in Directory.EnumerateFiles(t.Dir, "*", SearchOption.AllDirectories))
            {
                var rel = Path.GetRelativePath(t.Dir, f).Replace('\\', '/');
                if (rel.Split('/').Any(p => p.StartsWith('.')) || rel.EndsWith(".bak") || rel.EndsWith(".tmp")) continue;
                zip.CreateEntryFromFile(f, rel, CompressionLevel.Optimal);
            }
        File.Move(tmp, file, overwrite: true);
        Log.Info($"Exported theme {t.Id} to {file}");
    }

    /// The default name of its file: "my.sakura-1.0.0.fwtheme" → "sakura-1.0.0.fwtheme".
    public static string FileName(ThemeInfo t) =>
        string.Concat($"{(t.Id.StartsWith(MinePrefix) ? t.Id[MinePrefix.Length..] : t.Id)}-{t.Version ?? "1.0.0"}".Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '-' : c)) + ThemePackages.Extension;

    public static string Kb(long bytes) => bytes < 1 << 20 ? $"{Math.Max(1, bytes / 1024)} KB" : (bytes / 1048576.0).ToString("0.0", CultureInfo.InvariantCulture) + " MB";
}
