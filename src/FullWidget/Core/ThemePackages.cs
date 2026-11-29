using System.IO.Compression;

namespace FullWidget.Core;

/// .fwtheme: a theme folder as a zip (theme.json, theme.css, its fonts and pictures), as the
/// market hands them out. Installing checks every entry, unpacks next to the themes, and only then
/// puts it in place of an older version, which goes to the Recycle Bin.
static class ThemePackages
{
    public const string Extension = ".fwtheme";
    /// What a theme may hold: its description, styles, fonts, pictures, the font licence.
    static readonly HashSet<string> Allowed = new(StringComparer.OrdinalIgnoreCase)
        { ".json", ".css", ".woff2", ".woff", ".ttf", ".otf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".txt", ".md", "" };
    public const long MaxBytes = 10L << 20;
    const int MaxEntries = 500;

    public sealed class BadThemeException(string message) : Exception(message);

    /// Installs (or updates) the theme in a package. id: what the package must be (the market's
    /// entry); preview: a picture of it to keep as preview.png when the package has none.
    /// Throws BadThemeException when it isn't a theme that may be installed.
    public static ThemeInfo Install(byte[] package, string? id = null, byte[]? preview = null)
    {
        Directory.CreateDirectory(Paths.UserThemesDir);
        string stage = Path.Combine(Paths.UserThemesDir, $".install-{Guid.NewGuid():N}");
        try
        {
            Unpack(package, stage);
            var t = Themes.ReadUserTheme(stage, out var why, folderName: id ?? ReadId(stage))
                ?? throw new BadThemeException(why);
            if (preview != null && preview.Length > 0 && !File.Exists(Path.Combine(stage, "preview.png")))
                File.WriteAllBytes(Path.Combine(stage, "preview.png"), preview);

            string target = Path.Combine(Paths.UserThemesDir, t.Id);
            if (Directory.Exists(target))
            {
                // the old version, set aside and then recycled, so an update can be undone
                string old = Path.Combine(Paths.UserThemesDir, $".old-{Guid.NewGuid():N}");
                Directory.Move(target, old);
                Directory.Move(stage, target);
                try { Packages.Recycle(old); } catch (Exception ex) { Log.Warn($"Theme {t.Id}: the old version stays in {old} ({ex.Message})"); }
            }
            else Directory.Move(stage, target);
            Log.Info($"Installed theme {t.Id} {t.Version} to {target}");
            t.Dir = target;
            return t;
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException)
        {
            throw new BadThemeException(ex.Message);
        }
        finally
        {
            try { if (Directory.Exists(stage)) Directory.Delete(stage, true); } catch (IOException) { }
        }
    }

    /// What a package holds, checked as Install checks it, without installing: for the sheet that
    /// asks first (a .fwtheme opened from a file). Returns the theme and its picture, if it has one.
    public static (ThemeInfo Theme, byte[]? Preview) Inspect(byte[] package)
    {
        string stage = Path.Combine(Path.GetTempPath(), $"FullWidget-theme-{Guid.NewGuid():N}");
        try
        {
            Unpack(package, stage);
            var t = Themes.ReadUserTheme(stage, out var why, folderName: ReadId(stage)) ?? throw new BadThemeException(why);
            var pic = Path.Combine(stage, "preview.png");
            return (t, File.Exists(pic) ? File.ReadAllBytes(pic) : null);
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException) { throw new BadThemeException(ex.Message); }
        finally { try { if (Directory.Exists(stage)) Directory.Delete(stage, true); } catch (IOException) { } }
    }

    /// Unpacks a package to a folder of its own, checked as Install checks it, for a theme that
    /// isn't installed yet to be shown (a desk's, Core/Desks.cs). id: what it must be.
    public static ThemeInfo UnpackTo(byte[] package, string dir, string id)
    {
        try
        {
            Unpack(package, dir);
            return Themes.ReadUserTheme(dir, out var why, folderName: id) ?? throw new BadThemeException(why);
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException) { throw new BadThemeException(ex.Message); }
    }

    /// Removes a theme of the user's to the Recycle Bin.
    public static void Remove(ThemeInfo t)
    {
        if (t.Builtin) throw new BadThemeException("built in");
        Packages.Recycle(t.Dir);
        Log.Info($"Removed theme {t.Id}");
    }

    static string? ReadId(string dir)
    {
        try { return System.Text.Json.JsonSerializer.Deserialize<ThemeInfo>(File.ReadAllText(Path.Combine(dir, "theme.json")), Json.File)?.Id; }
        catch (Exception ex) when (ex is IOException or System.Text.Json.JsonException) { return null; }
    }

    /// Every entry checked before anything is written: a path inside the folder, a kind of file a
    /// theme holds, and not too much in all.
    static void Unpack(byte[] package, string to)
    {
        using var zip = new ZipArchive(new MemoryStream(package), ZipArchiveMode.Read);
        if (zip.Entries.Count > MaxEntries) throw new InvalidDataException("too many files");
        long total = 0;
        foreach (var e in zip.Entries)
        {
            total += e.Length;
            if (total > MaxBytes) throw new InvalidDataException("larger than 10 MB");
            if (e.FullName.EndsWith('/')) continue;
            if (!SafeName(e.FullName)) throw new InvalidDataException($"odd entry {e.FullName}");
            if (!Allowed.Contains(Path.GetExtension(e.FullName))) throw new InvalidDataException($"{e.FullName}: a theme doesn't hold such files");
        }
        Directory.CreateDirectory(to);
        string root = Path.GetFullPath(to) + Path.DirectorySeparatorChar;
        foreach (var e in zip.Entries)
        {
            if (e.FullName.EndsWith('/')) continue;
            var file = Path.GetFullPath(Path.Combine(to, e.FullName));
            if (!file.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("outside");
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            e.ExtractToFile(file);
        }
    }

    static bool SafeName(string name) =>
        !name.Contains('\\') && !name.Contains(':') && !name.StartsWith('/') && name.Split('/').All(p => p is not ("" or "." or ".."));
}
