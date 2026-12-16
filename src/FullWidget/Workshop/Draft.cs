using System.IO.Compression;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// One widget, or one theme (Kind), being made in the workshops (Windows/WorkshopWindow.cs): DataDir\workshop\&lt;id&gt;\
/// with the widget's folder (widget\), a snapshot of it after every change (history\&lt;n&gt;.zip),
/// the conversation (chat.json) and what this file says (draft.json).
sealed class Draft
{
    public string Id { get; set; } = "";
    public string Name { get; set; } = "";
    /// What it is: null for a widget, "theme" for a theme (theme.json and theme.css in the folder
    /// where a widget's files are; Workshop/ThemeRules.cs says what it has to meet).
    public string? Kind { get; set; }
    /// The id the widget (or theme) has, here and once it is on the desktop: my.&lt;name&gt;.
    public string WidgetId { get; set; } = "";
    public DateTimeOffset Created { get; set; }
    public DateTimeOffset Updated { get; set; }
    /// The widget it was copied from (a built-in or market one), if any.
    public string? From { get; set; }
    /// Started from FullWidget's template: until the first change, the AI makes it from scratch.
    public bool FromTemplate { get; set; }
    /// Made for a desk the AI planned ("desk:&lt;token&gt;:&lt;key&gt;", App.DeskAi.cs): once done it goes
    /// into that desk instead of onto the desktop, while the desk is still there.
    public string? For { get; set; }
    /// Permissions the user allowed in the preview.
    public List<string> Grants { get; set; } = new();
    /// On the desktop: the permissions it had when the user put it there (more need asking again).
    public bool Installed { get; set; }
    public List<string> InstalledPermissions { get; set; } = new();
    public List<DraftVersion> Versions { get; set; } = new();
    /// The version the widget folder holds now (undo goes back from it, redo forward).
    public int Current { get; set; }

    [JsonIgnore] public string Dir { get; set; } = "";
    [JsonIgnore] public string WidgetDir => Path.Combine(Dir, "widget");
    [JsonIgnore] public bool IsTheme => Kind == ThemeKind;
    /// The file that says what it is, and keeps its id.
    [JsonIgnore] public string MainFile => IsTheme ? "theme.json" : "widget.json";
    [JsonIgnore] string HistoryDir => Path.Combine(Dir, "history");
    [JsonIgnore] string ChatFile => Path.Combine(Dir, "chat.json");
    /// The widget's storage while it runs in the preview (StorageStore, by instance id).
    [JsonIgnore] public string InstanceId => "draft-" + Id;

    public const string Prefix = "my.";
    public const string ThemeKind = "theme";
    /// What a widget made here may hold: what the reply parser writes, and pictures copied in.
    public static readonly HashSet<string> TextFiles = new(StringComparer.OrdinalIgnoreCase) { ".html", ".htm", ".css", ".js", ".mjs", ".json", ".svg", ".md", ".txt" };
    /// The same for a theme: no pages and no scripts.
    static readonly HashSet<string> ThemeTextFiles = new(StringComparer.OrdinalIgnoreCase) { ".css", ".json", ".svg", ".md", ".txt" };
    public const long MaxBytes = 5L << 20;
    long Limit => IsTheme ? ThemePackages.MaxBytes : MaxBytes;
    string TooBig => IsTheme ? Shell.Strings.DraftThemeTooBig : Shell.Strings.DraftTooBig;
    string BadFile => IsTheme ? Shell.Strings.WsBadThemeFile : Shell.Strings.WsBadFile;

    /// Whether a file of this name may be in it (a theme holds no page and no script).
    public bool Holds(string path) => !IsTheme || ThemeTextFiles.Contains(Path.GetExtension(path))
        && (!path.EndsWith(".json", StringComparison.OrdinalIgnoreCase) || Path.GetFileName(path).Equals("theme.json", StringComparison.OrdinalIgnoreCase));

    public sealed class DraftException(string message) : Exception(message);

    // ───────────────────────── the drafts ─────────────────────────

    static string Root => Paths.WorkshopDir;

    public static List<Draft> All()
    {
        var list = new List<Draft>();
        if (!Directory.Exists(Root)) return list;
        foreach (var dir in Directory.GetDirectories(Root))
            if (Load(Path.GetFileName(dir)) is { } d) list.Add(d);
        return list.OrderByDescending(d => d.Updated).ToList();
    }

    public static Draft? Load(string id)
    {
        if (!IdOk(id)) return null;
        var file = Path.Combine(Root, id, "draft.json");
        if (!File.Exists(file)) return null;
        try
        {
            var d = JsonSerializer.Deserialize<Draft>(File.ReadAllText(file), Json.File);
            if (d == null || d.Id != id) return null;
            d.Dir = Path.Combine(Root, id);
            return d;
        }
        catch (Exception ex) when (ex is JsonException or IOException) { Log.Warn($"Workshop: draft {id} unreadable ({ex.Message})"); return null; }
    }

    static bool IdOk(string id) => id.Length is > 0 and <= 16 && id.All(c => c is >= 'a' and <= 'z' or >= '0' and <= '9');

    public void Save()
    {
        Updated = DateTimeOffset.Now;
        Json.WriteAtomic(Path.Combine(Dir, "draft.json"), JsonSerializer.Serialize(this, Json.File));
    }

    /// A free widget id from a name: "Water" → my.water; a Chinese name → my.widget; then -2, -3…
    /// Not one installed, nor another draft's.
    public static string FreeWidgetId(string name, Func<string, bool> taken, string fallback = "widget")
    {
        var slug = System.Text.RegularExpressions.Regex.Replace(name.Trim().ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        if (slug.Length < 2) slug = fallback;
        if (slug.Length > 40) slug = slug[..40].Trim('-');
        string id = Prefix + slug;
        var drafts = All().Select(d => d.WidgetId).ToHashSet(StringComparer.OrdinalIgnoreCase);
        for (int n = 2; taken(id) || drafts.Contains(id); n++) id = $"{Prefix}{slug}-{n}";
        return id;
    }

    /// A new draft from FullWidget's template of a widget (or of a theme made from scratch), or a
    /// copy of a widget's folder.
    public static Draft Create(string name, string widgetId, string? copyFrom = null, string? fromId = null, bool theme = false)
    {
        name = name.Trim();
        if (name.Length == 0) throw new DraftException(Shell.Strings.EnterName);
        if (name.Length > 40) name = name[..40];
        var d = new Draft
        {
            Id = Guid.NewGuid().ToString("N")[..10], Name = name, WidgetId = widgetId, From = fromId, FromTemplate = copyFrom == null,
            Kind = theme ? ThemeKind : null,
            Created = DateTimeOffset.Now,
        };
        d.Dir = Path.Combine(Root, d.Id);
        Directory.CreateDirectory(d.WidgetDir);
        if (copyFrom != null) CopyDir(copyFrom, d.WidgetDir);
        else
        {
            string template = theme ? "hello-theme" : Scaffold.Template;
            var src = Path.Combine(Paths.TemplatesDir, $"{template}.{Shell.Strings.Lang}");
            if (!Directory.Exists(src)) src = Path.Combine(Paths.TemplatesDir, template);
            if (!Directory.Exists(src)) throw new DraftException(Shell.Strings.NoTemplate);
            CopyDir(src, d.WidgetDir);
        }
        d.Rewrite(d.MainFile, text => SetIdAndName(text, widgetId, copyFrom == null ? name : null));
        foreach (var f in new[] { "index.html", "main.js" })
            d.Rewrite(f, text => text.Replace("{{id}}", widgetId).Replace("{{name}}", System.Net.WebUtility.HtmlEncode(name)));
        d.Snapshot("start", copyFrom != null ? fromId : null);
        Log.Info($"Workshop: {(theme ? "theme " : "")}draft {d.Id} '{name}' ({widgetId}){(fromId != null ? " from " + fromId : "")}");
        return d;
    }

    void Rewrite(string file, Func<string, string> change)
    {
        var path = Path.Combine(WidgetDir, file);
        if (File.Exists(path)) File.WriteAllText(path, change(File.ReadAllText(path)), new UTF8Encoding(false));
    }

    /// widget.json with this id (and name), its comments and layout kept as far as possible.
    static string SetIdAndName(string text, string id, string? name)
    {
        text = text.Replace("{{id}}", id);
        text = System.Text.RegularExpressions.Regex.Replace(text, "(\"id\"\\s*:\\s*)\"[^\"]*\"", m => m.Groups[1].Value + JsonSerializer.Serialize(id), System.Text.RegularExpressions.RegexOptions.None, TimeSpan.FromSeconds(1));
        if (name != null) text = text.Replace("{{name}}", JsonEncodedText.Encode(name, System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping).ToString());
        return text;
    }

    public void Delete()
    {
        try { Directory.Delete(Dir, true); }
        catch (IOException ex) { Log.Warn($"Workshop: {Dir} left behind ({ex.Message})"); }
    }

    // ───────────────────────── files ─────────────────────────

    /// The widget's files, by path relative to its folder ("/" separated).
    public Dictionary<string, string> TextFilesNow()
    {
        var all = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var f in Directory.EnumerateFiles(WidgetDir, "*", SearchOption.AllDirectories))
        {
            var rel = Path.GetRelativePath(WidgetDir, f).Replace('\\', '/');
            if (rel == "widget.d.ts" || rel == "jsconfig.json" || !TextFiles.Contains(Path.GetExtension(f)) || new FileInfo(f).Length > 512 * 1024) continue;
            all[rel] = File.ReadAllText(f);
        }
        return all;
    }

    /// A path a reply may write: inside the folder, a kind of file a widget holds as text.
    public static string? SafePath(string rel)
    {
        rel = rel.Trim().Trim('`', '"', '\'').Replace('\\', '/').TrimStart('/');
        if (rel.StartsWith("./")) rel = rel[2..];
        if (rel.Length is 0 or > 120 || rel.Contains(':') || rel.Split('/').Any(p => p is "" or "." or "..")) return null;
        return TextFiles.Contains(Path.GetExtension(rel)) ? rel : null;
    }

    /// Writes files into the widget's folder (whole files) and keeps a snapshot. widget.json (theme.json) keeps
    /// this draft's id whatever the reply says. Returns the paths written.
    public List<string> Write(IReadOnlyDictionary<string, string> files, string kind, string? note, IEnumerable<string>? remove = null)
    {
        // every path checked and the size known before anything is written
        var plan = new List<(string Rel, string Full, string Content)>();
        long size = FolderBytes();
        foreach (var (path, text) in files)
        {
            var rel = SafePath(path) is { } ok && Holds(ok) ? ok : throw new DraftException($"{path}: not a file a {(IsTheme ? "theme" : "widget")} may hold");
            var full = Path.GetFullPath(Path.Combine(WidgetDir, rel));
            if (!full.StartsWith(Path.GetFullPath(WidgetDir) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new DraftException($"{path}: outside");
            var content = KeepId(rel, text);
            size += Encoding.UTF8.GetByteCount(content) - (File.Exists(full) ? new FileInfo(full).Length : 0);
            plan.Add((rel, full, content));
        }
        if (size > Limit) throw new DraftException(TooBig);
        var written = new List<string>();
        foreach (var (rel, full, content) in plan)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(full)!);
            File.WriteAllText(full, content, new UTF8Encoding(false));
            written.Add(rel);
        }
        foreach (var path in remove ?? Enumerable.Empty<string>())
            if (SafePath(path) is { } rel && File.Exists(Path.Combine(WidgetDir, rel))) File.Delete(Path.Combine(WidgetDir, rel));
        Snapshot(kind, note);
        return written;
    }

    /// One file as the workshop's code editor has it now, written at once without a version
    /// (Snapshot makes one when the user pauses). widget.json keeps this draft's id. Returns its path.
    public string WriteLive(string path, string text)
    {
        var rel = SafePath(path) is { } ok && Holds(ok) ? ok : throw new DraftException(BadFile);
        var full = Path.GetFullPath(Path.Combine(WidgetDir, rel));
        if (!full.StartsWith(Path.GetFullPath(WidgetDir) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new DraftException($"{path}: outside");
        var content = KeepId(rel, text);
        long size = FolderBytes() + Encoding.UTF8.GetByteCount(content) - (File.Exists(full) ? new FileInfo(full).Length : 0);
        if (size > Limit) throw new DraftException(TooBig);
        Directory.CreateDirectory(Path.GetDirectoryName(full)!);
        File.WriteAllText(full, content, new UTF8Encoding(false));
        return rel;
    }

    /// widget.json (theme.json) keeps this draft's id, whatever was written.
    string KeepId(string rel, string text)
    {
        if (!rel.Equals(MainFile, StringComparison.OrdinalIgnoreCase)) return text;
        if (!IsTheme) return SetIdAndName(text, WidgetId, null);
        // half typed, it stays as it is: the check says what's wrong
        try { ManifestText.Check(text); return ManifestText.SetString(text, "id", WidgetId); }
        catch (InvalidDataException) { return text; }
    }

    public long FolderBytes() => Directory.EnumerateFiles(WidgetDir, "*", SearchOption.AllDirectories).Sum(f => new FileInfo(f).Length);

    // ───────────────────────── versions ─────────────────────────

    /// The folder as it is now becomes the next version; versions after the current one (undone
    /// ones) are dropped, as after an undo in any editor.
    public void Snapshot(string kind, string? note)
    {
        Directory.CreateDirectory(HistoryDir);
        foreach (var v in Versions.Where(v => v.N > Current).ToList())
        {
            Versions.Remove(v);
            try { File.Delete(Path.Combine(HistoryDir, $"{v.N}.zip")); } catch (IOException) { }
        }
        int n = Versions.Count == 0 ? 1 : Versions.Max(v => v.N) + 1;
        var file = Path.Combine(HistoryDir, $"{n}.zip");
        File.Delete(file);
        using (var zip = ZipFile.Open(file, ZipArchiveMode.Create))
            foreach (var f in Directory.EnumerateFiles(WidgetDir, "*", SearchOption.AllDirectories))
                zip.CreateEntryFromFile(f, Path.GetRelativePath(WidgetDir, f).Replace('\\', '/'), CompressionLevel.Fastest);
        Versions.Add(new DraftVersion { N = n, Time = DateTimeOffset.Now, Kind = kind, Note = note?.Length > 120 ? note[..120] + "…" : note });
        Current = n;
        Save();
    }

    public bool CanUndo => Versions.Any(v => v.N < Current);
    public bool CanRedo => Versions.Any(v => v.N > Current);

    public void Undo() { if (Versions.Where(v => v.N < Current).MaxBy(v => v.N) is { } v) Restore(v.N); }
    public void Redo() { if (Versions.Where(v => v.N > Current).MinBy(v => v.N) is { } v) Restore(v.N); }

    /// Puts a version back in the widget's folder.
    public void Restore(int n)
    {
        if (Versions.All(v => v.N != n)) throw new DraftException("no such version");
        Extract(n, WidgetDir);
        Current = n;
        Save();
    }

    /// A version's files into a folder (emptied first), e.g. to show two versions side by side.
    public void Extract(int n, string to)
    {
        var file = Path.Combine(HistoryDir, $"{n}.zip");
        if (!File.Exists(file)) throw new DraftException("no such version");
        if (Directory.Exists(to)) Directory.Delete(to, true);
        Directory.CreateDirectory(to);
        ZipFile.ExtractToDirectory(file, to);
    }

    // ───────────────────────── the conversation ─────────────────────────

    public List<ChatMessage> Chat()
    {
        try { return File.Exists(ChatFile) ? JsonSerializer.Deserialize<List<ChatMessage>>(File.ReadAllText(ChatFile), Json.File) ?? new() : new(); }
        catch (JsonException) { return new(); }
    }

    public void AddChat(ChatMessage m)
    {
        var all = Chat();
        m.Time = DateTimeOffset.Now;
        all.Add(m);
        if (all.Count > 400) all.RemoveRange(0, all.Count - 400);
        Json.WriteAtomic(ChatFile, JsonSerializer.Serialize(all, Json.File));
    }

    static void CopyDir(string from, string to)
    {
        Directory.CreateDirectory(to);
        foreach (var f in Directory.GetFiles(from))
        {
            var name = Path.GetFileName(f);
            if (name.StartsWith('.') || name.EndsWith(".bak") || name.EndsWith(".tmp")) continue;
            File.Copy(f, Path.Combine(to, name), overwrite: true);
        }
        foreach (var d in Directory.GetDirectories(from))
            if (!Path.GetFileName(d).StartsWith('.') && Path.GetFileName(d) != "node_modules") CopyDir(d, Path.Combine(to, Path.GetFileName(d)));
    }
}

sealed class DraftVersion
{
    public int N { get; set; }
    public DateTimeOffset Time { get; set; }
    /// "start", "ai", "paste", "edit" (the property panel), "fix", "restore", "hand" (the code editor).
    public string Kind { get; set; } = "";
    public string? Note { get; set; }
}

sealed class ChatMessage
{
    /// "user", "ai", "note" (FullWidget saying what it did or found).
    public string Role { get; set; } = "";
    public string Text { get; set; } = "";
    public DateTimeOffset Time { get; set; }
    /// The version the message made, if it made one.
    public int? Version { get; set; }
    /// Tokens the request used, when the service said.
    public int? Tokens { get; set; }
}
