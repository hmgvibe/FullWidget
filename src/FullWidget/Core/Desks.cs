using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace FullWidget.Core;

/// desk.json, the heart of a .fwdesk: a desktop to share. Which widgets, set up how, how big and
/// where on the screen it was made on, with which theme and wallpaper. What the widgets keep
/// (notes, to-dos…) is never in it, and settings that are someone's own (a city, a feed's
/// address) only when the one sharing it ticked them.
sealed class DeskFile
{
    public const int CurrentFormat = 1;
    public int Format { get; set; } = CurrentFormat;
    /// For the market: "author.name" and a version. A file made to share needs neither.
    public string? Id { get; set; }
    public string? Version { get; set; }
    public string Name { get; set; } = "";
    public string? Author { get; set; }
    public string? Description { get; set; }
    /// The FullWidget that made it.
    public string? App { get; set; }
    public DateTimeOffset? Created { get; set; }
    public DeskScreen Screen { get; set; } = new();
    public DeskTheme? Theme { get; set; }
    public DeskWallpaper? Wallpaper { get; set; }
    public List<DeskWidget> Widgets { get; set; } = new();
}

/// The screen it was made on.
sealed class DeskScreen
{
    /// Its work area (the screen less the taskbar) in DIP.
    public double Width { get; set; }
    public double Height { get; set; }
    /// Windows' scale there: 1.5 for 150%.
    public double Scale { get; set; } = 1;
    /// The whole screen in pixels, for people to read.
    public int PixelWidth { get; set; }
    public int PixelHeight { get; set; }
}

sealed class DeskTheme
{
    /// A built-in theme, one whose .fwtheme is in the file (themes/&lt;id&gt;.fwtheme), or one
    /// from the FullWidget market.
    public string Id { get; set; } = Themes.DefaultId;
    public string? Name { get; set; }
    public string? Version { get; set; }
    /// The global tweaks on top of it.
    public Dictionary<string, JsonElement>? Tweaks { get; set; }
}

sealed class DeskWallpaper
{
    /// The picture in the file ("wallpaper.jpg"); null when only where it comes from is given.
    public string? File { get; set; }
    /// The web page it comes from, and who made it or under what licence.
    public string? Source { get; set; }
    public string? Credit { get; set; }
    /// The one sharing it said they may share the picture (a picture in the file needs this).
    public bool Shared { get; set; }
    /// How Windows shows it: fill, fit, stretch, center, tile, span.
    public string? Fit { get; set; }
}

sealed class DeskWidget
{
    public string Widget { get; set; } = "";
    public string? Version { get; set; }
    /// "builtin", "market", or "file": its .fwz is in the desk (widgets/&lt;id&gt;.fwz).
    public string From { get; set; } = "builtin";
    /// Its name, shown while it isn't installed.
    public JsonElement? Name { get; set; }
    /// The card's size in DIP.
    public double Width { get; set; }
    public double Height { get; set; }
    public DeskPlace Place { get; set; } = new();
    public Dictionary<string, JsonElement>? Settings { get; set; }
    public Dictionary<string, JsonElement>? Appearance { get; set; }
    /// A theme of its own (one of the desk's, or built in).
    public string? Theme { get; set; }
    public string? Css { get; set; }
    public string? Layer { get; set; }
    public bool Locked { get; set; }
    public bool ClickThrough { get; set; }
}

/// Where a card was (Core/DeskLayout.cs): from its nearest anchor — left, center or right across,
/// top, middle or bottom down — how far in DIP; and its centre as a share of the work area.
sealed class DeskPlace
{
    public string H { get; set; } = "left";
    public double X { get; set; }
    public string V { get; set; } = "top";
    public double Y { get; set; }
    public double Fx { get; set; } = 0.5;
    public double Fy { get; set; } = 0.5;
}

/// A .fwdesk opened for importing: unpacked to the staging folder until it is applied or dropped.
sealed class PendingDesk
{
    public string Token { get; } = Guid.NewGuid().ToString("N")[..12];
    public required string File { get; init; }
    public required string Dir { get; init; }
    public required DeskFile Desk { get; init; }
    /// It came from the FullWidget market (its widgets come from there too).
    public bool FromMarket { get; init; }
    public string? Preview => Existing("preview.png");
    public string? WallpaperFile => Desk.Wallpaper?.File is { } f ? Existing(f) : null;
    /// The themes and widgets in it, by id: their packages.
    public Dictionary<string, string> Themes { get; } = new();
    public Dictionary<string, string> Widgets { get; } = new(StringComparer.OrdinalIgnoreCase);
    /// The themes in it unpacked, for the preview: by id, their folders and what they are.
    public Dictionary<string, ThemeInfo> ThemeInfos { get; } = new();
    /// The widgets in it unpacked to be installed, once looked at (Packages.Open).
    public Dictionary<string, PendingPackage> Packages { get; } = new(StringComparer.OrdinalIgnoreCase);

    string? Existing(string name) => System.IO.File.Exists(Path.Combine(Dir, name)) ? Path.Combine(Dir, name) : null;
}

/// .fwdesk files: a zip of desk.json, preview.png (drawn by FullWidget, never a screenshot),
/// the wallpaper if it may be shared, the themes it uses that aren't built in, and widgets that
/// aren't built in or on the market (in a file only; a desk on the market can't carry widgets).
static class Desks
{
    public const string Extension = ".fwdesk";
    /// A file to share: widgets and a wallpaper may make it big.
    public const long MaxBytes = 64L << 20;
    /// On the market, with its wallpaper.
    public const long MarketMaxBytes = 20L << 20;
    public const int MaxWidgets = 100;
    const int MaxEntries = 300;

    public sealed class BadDeskException(string message) : Exception(message);

    static readonly Regex EntryName = new(@"^(desk\.json|preview\.png|wallpaper\.(jpg|jpeg|png|webp|bmp)|themes/[a-z0-9][a-z0-9._-]{1,63}\.fwtheme|widgets/[a-z0-9][a-z0-9._-]{1,63}\.fwz)$", RegexOptions.IgnoreCase);
    static readonly string[] Fits = { "fill", "fit", "stretch", "center", "tile", "span" };

    /// Settings that are someone's own: marked "private" in widget.json, and any folder or file.
    public static bool IsPrivate(SettingSpec s) => s.Private || s.Type is "folder" or "file";

    // ───────────────────────── writing ─────────────────────────

    /// Writes a desk: desk.json, its picture, and the files given (entry name → file on disk).
    public static void Write(string file, DeskFile desk, IReadOnlyDictionary<string, string> files, byte[]? preview)
    {
        var tmp = file + ".tmp";
        File.Delete(tmp);
        using (var zip = ZipFile.Open(tmp, ZipArchiveMode.Create))
        {
            using (var s = zip.CreateEntry("desk.json", CompressionLevel.Optimal).Open())
                JsonSerializer.Serialize(s, desk, Json.File);
            if (preview != null)
                using (var s = zip.CreateEntry("preview.png", CompressionLevel.NoCompression).Open()) s.Write(preview);
            foreach (var (name, path) in files)
                if (EntryName.IsMatch(name)) zip.CreateEntryFromFile(path, name, CompressionLevel.Optimal);
        }
        if (new FileInfo(tmp).Length > MaxBytes) { File.Delete(tmp); throw new BadDeskException("larger than 64 MB"); }
        File.Move(tmp, file, overwrite: true);
        Log.Info($"Desk: wrote {file} ({new FileInfo(file).Length / 1024} KB, {desk.Widgets.Count} widget(s))");
    }

    /// "我的桌面.fwdesk".
    public static string FileName(string name) =>
        string.Concat(name.Trim().Select(c => Path.GetInvalidFileNameChars().Contains(c) ? '-' : c)) is { Length: > 0 } n ? n + Extension : "desk" + Extension;

    // ───────────────────────── opening ─────────────────────────

    /// Checks a desk and unpacks it to the staging folder. Nothing is installed or changed.
    public static PendingDesk Open(string file, bool fromMarket = false)
    {
        var info = new FileInfo(file);
        if (!info.Exists) throw new BadDeskException("no such file");
        if (info.Length > MaxBytes) throw new BadDeskException("larger than 64 MB");
        var dir = Path.Combine(Paths.StagingDir, "desk-" + Guid.NewGuid().ToString("N")[..12]);
        try
        {
            Unpack(file, dir);
            var json = Path.Combine(dir, "desk.json");
            if (!File.Exists(json) || new FileInfo(json).Length > 2 << 20) throw new BadDeskException("no desk.json");
            DeskFile desk;
            try { desk = JsonSerializer.Deserialize<DeskFile>(File.ReadAllText(json), Json.File) ?? throw new BadDeskException("empty desk.json"); }
            catch (JsonException ex) { throw new BadDeskException("desk.json: " + ex.Message.Split(" Path:")[0]); }
            if (desk.Format > DeskFile.CurrentFormat) throw new BadDeskException("made by a newer FullWidget");
            var p = new PendingDesk { File = Path.GetFullPath(file), Dir = dir, Desk = desk, FromMarket = fromMarket };
            foreach (var f in Directory.EnumerateFiles(Path.Combine(dir, "themes"))) p.Themes[Path.GetFileNameWithoutExtension(f).ToLowerInvariant()] = f;
            foreach (var f in Directory.EnumerateFiles(Path.Combine(dir, "widgets"))) p.Widgets[Path.GetFileNameWithoutExtension(f)] = f;
            Clean(desk, p, Path.GetFileNameWithoutExtension(file));
            return p;
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException)
        {
            TryDelete(dir);
            throw new BadDeskException(ex.Message);
        }
        catch
        {
            TryDelete(dir);
            throw;
        }
    }

    /// Every entry is checked before anything is written: one of the names a desk holds, and not
    /// too much in all.
    static void Unpack(string file, string to)
    {
        ZipArchive zip;
        try { zip = ZipFile.OpenRead(file); }
        catch (InvalidDataException) { throw new BadDeskException("not a zip"); }
        using (zip)
        {
            if (zip.Entries.Count > MaxEntries) throw new BadDeskException("too many files");
            long total = 0;
            foreach (var e in zip.Entries)
            {
                total += e.Length;
                if (total > MaxBytes * 2) throw new BadDeskException("too large unpacked");
                if (e.FullName.EndsWith('/')) continue;
                if (!EntryName.IsMatch(e.FullName)) throw new BadDeskException($"a desk doesn't hold {e.FullName}");
            }
            Directory.CreateDirectory(Path.Combine(to, "themes"));
            Directory.CreateDirectory(Path.Combine(to, "widgets"));
            string root = Path.GetFullPath(to) + Path.DirectorySeparatorChar;
            foreach (var e in zip.Entries)
            {
                if (e.FullName.EndsWith('/')) continue;
                var target = Path.GetFullPath(Path.Combine(to, e.FullName));
                if (!target.StartsWith(root, StringComparison.OrdinalIgnoreCase)) throw new BadDeskException("outside");
                e.ExtractToFile(target, overwrite: true);
            }
        }
    }

    /// What a desk says, kept to what may be used: known ids and kinds, sizes and places within
    /// reason, settings and CSS of a sensible size; a wallpaper only with its file and the say-so.
    static void Clean(DeskFile d, PendingDesk p, string fileName)
    {
        d.Name = Short(d.Name, 60) ?? Short(fileName, 60) ?? "Desk";
        d.Author = Short(d.Author, 60);
        d.Description = Short(d.Description, 600);
        d.Id = d.Id is { } id && WidgetManifest.IdPattern.IsMatch(id) ? id : null;
        d.Version = Short(d.Version, 20);
        d.App = Short(d.App, 40);
        d.Screen ??= new DeskScreen();
        d.Screen.Width = Num(d.Screen.Width, 320, 20000, 1920);
        d.Screen.Height = Num(d.Screen.Height, 240, 20000, 1032);
        d.Screen.Scale = Num(d.Screen.Scale, 0.5, 5, 1);
        d.Screen.PixelWidth = (int)Num(d.Screen.PixelWidth, 0, 40000, 0);
        d.Screen.PixelHeight = (int)Num(d.Screen.PixelHeight, 0, 40000, 0);

        if (d.Theme != null)
        {
            if (!ThemeAllowed(d.Theme.Id, p)) d.Theme = null;
            else
            {
                d.Theme.Name = Short(d.Theme.Name, 60);
                d.Theme.Version = Short(d.Theme.Version, 20);
                d.Theme.Tweaks = Look(d.Theme.Tweaks);
            }
        }

        if (d.Wallpaper is { } w)
        {
            if (w.File != null && (!w.Shared || !Regex.IsMatch(w.File, @"^wallpaper\.(jpg|jpeg|png|webp|bmp)$", RegexOptions.IgnoreCase) || !File.Exists(Path.Combine(p.Dir, w.File))))
                w.File = null;
            w.Source = w.Source is { } s && Uri.TryCreate(s.Trim(), UriKind.Absolute, out var u) && u.Scheme is "https" or "http" ? u.ToString() : null;
            w.Credit = Short(w.Credit, 200);
            w.Fit = Fits.Contains(w.Fit) ? w.Fit : "fill";
            if (w.File == null && w.Source == null) d.Wallpaper = null;
        }

        var kept = new List<DeskWidget>();
        foreach (var x in d.Widgets ?? new())
        {
            if (kept.Count >= MaxWidgets) break;
            if (x == null || string.IsNullOrEmpty(x.Widget)) continue;
            x.Widget = Catalog.Migrate(x.Widget.Trim().ToLowerInvariant());
            if (!WidgetManifest.IdPattern.IsMatch(x.Widget)) continue;
            x.From = Catalog.IsReserved(x.Widget) ? "builtin"
                : x.From == "file" && p.Widgets.ContainsKey(x.Widget) && !p.FromMarket ? "file" : "market";
            x.Version = Short(x.Version, 20);
            x.Width = Num(x.Width, 32, 4000, 200);
            x.Height = Num(x.Height, 32, 4000, 120);
            x.Place ??= new DeskPlace();
            x.Place.H = x.Place.H is "left" or "center" or "right" ? x.Place.H : "";
            x.Place.V = x.Place.V is "top" or "middle" or "bottom" ? x.Place.V : "";
            x.Place.X = Num(x.Place.X, -20000, 20000, 0);
            x.Place.Y = Num(x.Place.Y, -20000, 20000, 0);
            x.Place.Fx = Num(x.Place.Fx, 0, 1, 0.5);
            x.Place.Fy = Num(x.Place.Fy, 0, 1, 0.5);
            x.Settings = Values(x.Settings);
            x.Appearance = Look(x.Appearance);
            x.Theme = x.Theme != null && ThemeAllowed(x.Theme, p) ? x.Theme : null;
            x.Css = x.Css is { Length: > 0 and <= 64 * 1024 } css ? css : null;
            x.Layer = x.Layer is "top" or "normal" ? x.Layer : "desktop";
            kept.Add(x);
        }
        d.Widgets = kept;
    }

    /// A built-in theme, one the desk brings along, or one the market has (a desk on the market
    /// doesn't carry its theme; it is installed from the market when the desk is applied).
    static bool ThemeAllowed(string? id, PendingDesk p) => id != null && (Themes.BuiltinIds.Contains(id) || Themes.ValidId(id));

    static string? Short(string? s, int max) => string.IsNullOrWhiteSpace(s) ? null : s.Trim() is var t && t.Length > max ? t[..max] : s.Trim();

    static double Num(double v, double min, double max, double fallback) => double.IsFinite(v) ? Math.Clamp(v, min, max) : fallback;

    /// Settings values: plain JSON, not too many and not too big.
    static Dictionary<string, JsonElement>? Values(Dictionary<string, JsonElement>? from)
    {
        if (from == null) return null;
        var to = new Dictionary<string, JsonElement>();
        foreach (var (k, v) in from)
        {
            if (to.Count >= 200 || k.Length is 0 or > 64) continue;
            if (v.GetRawText().Length > 32 * 1024) continue;
            to[k] = v.Clone();
        }
        return to.Count > 0 ? to : null;
    }

    /// Appearance values: only the keys FullWidget knows.
    static Dictionary<string, JsonElement>? Look(Dictionary<string, JsonElement>? from)
    {
        if (from == null) return null;
        var to = from.Where(kv => Core.Appearance.Defaults.ContainsKey(kv.Key) && kv.Value.GetRawText().Length < 512)
            .ToDictionary(kv => kv.Key, kv => kv.Value.Clone());
        return to.Count > 0 ? to : null;
    }

    /// The desk's staging folder goes (its widgets' too).
    public static void Drop(PendingDesk p)
    {
        foreach (var pk in p.Packages.Values) FullWidget.Core.Packages.Cancel(pk);
        TryDelete(p.Dir);
    }

    static void TryDelete(string dir)
    {
        try { if (Directory.Exists(dir)) Directory.Delete(dir, recursive: true); }
        catch (Exception ex) { Log.Warn($"Could not delete {dir}: {ex.Message}"); }
    }

    // ───────────────────────── wallpapers kept with layouts ─────────────────────────

    /// The picture's kind from its first bytes ("jpg", "png", "webp", "bmp"), or null.
    public static string? ImageKind(string file)
    {
        try
        {
            var b = new byte[12];
            using (var f = File.OpenRead(file)) { if (f.Read(b, 0, b.Length) < b.Length) return null; }
            if (b[0] == 0xFF && b[1] == 0xD8) return "jpg";
            if (b[0] == 0x89 && b[1] == 'P' && b[2] == 'N' && b[3] == 'G') return "png";
            if (b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return "webp";
            if (b[0] == 'B' && b[1] == 'M') return "bmp";
            return null;
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { return null; }
    }

    /// A copy of a picture in DataDir\wallpapers (named by its contents, so the same picture is
    /// kept once); returns its file name there, or null when it isn't a picture we can use.
    public static string? KeepWallpaper(string file)
    {
        if (ImageKind(file) is not { } kind) return null;
        Directory.CreateDirectory(Paths.WallpapersDir);
        string hash;
        using (var f = File.OpenRead(file)) hash = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(f))[..16].ToLowerInvariant();
        var name = $"{hash}.{kind}";
        var to = Path.Combine(Paths.WallpapersDir, name);
        if (!File.Exists(to)) File.Copy(file, to);
        return name;
    }
}
