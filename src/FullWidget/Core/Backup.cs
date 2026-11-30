using System.IO.Compression;
using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Shell;

namespace FullWidget.Core;

/// Backups: everything that makes FullWidget yours, in one .fwbackup file (a zip): config.json
/// (widgets on the desktop, their settings and places, themes, shortcuts, layouts), what each
/// widget saved (storage/: notes, to-dos, habits…), the widgets you installed or wrote
/// (widgets/), your plugins (plugins/), your themes (themes/) and the wallpapers your layouts
/// bring along (wallpapers/: a desk's, and the one to go back to), and the AI workshop's drafts
/// (workshop/; the keys of the AI services are in LocalDir and never go in a backup).
///
/// Restoring puts a backup in place of all that. The file is checked and unpacked next to the
/// data; FullWidget restarts and swaps it in before anything is loaded (ApplyStaged), after
/// saving what was there as a backup of its own, so a restore can be undone.
static class Backup
{
    public const string Extension = ".fwbackup";
    const string ManifestName = "fullwidget-backup.json";
    const int Format = 1;
    /// themes/, wallpapers/ and workshop/ since 2.0 (a 1.x copy can't restore a backup that has them, and says it can't).
    static readonly string[] Folders = { "storage", "widgets", "plugins", "themes", "wallpapers", "workshop" };
    const long MaxUnpacked = 1L << 30;
    const int MaxEntries = 50_000;

    static string Staging => Path.Combine(Paths.DataDir, ".restore");
    static string Aside => Path.Combine(Paths.DataDir, ".restore-old");
    /// Where the copies made before each restore are kept.
    public static string SafetyDir => Path.Combine(Paths.LocalDir, "backups");

    public static string DefaultName() =>
        $"{(Strings.Lang == "en" ? "FullWidget-backup" : Strings.Lang == "zh-CN" ? "FullWidget-备份" : "FullWidget-備份")}-{DateTime.Now:yyyy-MM-dd}{Extension}";

    // ───────────────────────── making one ─────────────────────────

    /// Writes a backup of the data as it is on disk now (save config and storage first), or of
    /// another data folder (a preview copying the stable FullWidget's).
    public static void Create(string file, string? fromDir = null)
    {
        fromDir ??= Paths.DataDir;
        var tmp = file + ".tmp";
        File.Delete(tmp);
        using (var zip = ZipFile.Open(tmp, ZipArchiveMode.Create))
        {
            var manifest = zip.CreateEntry(ManifestName);
            using (var s = manifest.Open())
                JsonSerializer.Serialize(s, new { app = "FullWidget", format = Format, version = App.Version, created = DateTimeOffset.Now }, Json.File);
            var config = Path.Combine(fromDir, "config.json");
            if (File.Exists(config)) Add(zip, config, "config.json");
            foreach (var folder in Folders)
            {
                var dir = Path.Combine(fromDir, folder);
                if (!Directory.Exists(dir)) continue;
                foreach (var f in Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories))
                {
                    var name = Path.GetFileName(f);
                    // the copies kept for recovering from a broken file (Json.WriteAtomic)
                    if (folder == "storage" && (name.EndsWith(".bak") || name.EndsWith(".tmp") || name.Contains(".broken-"))) continue;
                    Add(zip, f, folder + "/" + Path.GetRelativePath(dir, f).Replace('\\', '/'));
                }
            }
        }
        File.Move(tmp, file, overwrite: true);
        Log.Info($"Backup: wrote {file} ({new FileInfo(file).Length / 1024} KB)");
    }

    /// Copies a file into the zip, even one another program has open (a plugin's log, say).
    static void Add(ZipArchive zip, string path, string name)
    {
        using var from = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var e = zip.CreateEntry(name, CompressionLevel.Optimal);
        e.LastWriteTime = File.GetLastWriteTime(path);
        using var to = e.Open();
        from.CopyTo(to);
    }

    // ───────────────────────── looking at one ─────────────────────────

    public sealed record Summary(string File, DateTimeOffset Created, string Version, int Widgets, int Off,
        List<string> Names, int Saved, int OwnWidgets, int Plugins, long Bytes);

    /// What a backup holds, for the user to confirm; throws BridgeException when it isn't one.
    public static Summary Inspect(string file, Func<string, string?> nameOf)
    {
        try
        {
            using var zip = ZipFile.OpenRead(file);
            var (manifest, config) = Check(zip);
            var instances = config.Instances;
            var names = instances.Where(i => !i.Off).Select(i => nameOf(i.Widget) ?? i.Widget).Distinct().Take(8).ToList();
            int TopDirs(string folder) => zip.Entries.Select(e => e.FullName.Split('/'))
                .Where(p => p.Length > 2 && p[0] == folder).Select(p => p[1]).Distinct().Count();
            return new Summary(
                File: file,
                Created: manifest.TryGetProperty("created", out var c) && c.TryGetDateTimeOffset(out var at) ? at : File.GetLastWriteTime(file),
                Version: manifest.TryGetProperty("version", out var v) ? v.GetString() ?? "" : "",
                Widgets: instances.Count,
                Off: instances.Count(i => i.Off),
                Names: names,
                Saved: zip.Entries.Count(e => e.FullName.StartsWith("storage/") && e.FullName.EndsWith(".json") && e.Length > 2),
                OwnWidgets: TopDirs("widgets"),
                Plugins: TopDirs("plugins"),
                Bytes: new FileInfo(file).Length);
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException or JsonException)
        {
            Log.Warn($"Backup: {file} can't be used: {ex.Message}");
            throw new BridgeException(Strings.NotABackup);
        }
    }

    /// The manifest and config of a backup, after checking every entry is one of ours and stays
    /// inside its folder.
    static (JsonElement manifest, AppConfig config) Check(ZipArchive zip)
    {
        if (zip.Entries.Count > MaxEntries) throw new InvalidDataException("too many files");
        long total = 0;
        foreach (var e in zip.Entries)
        {
            total += e.Length;
            if (total > MaxUnpacked) throw new InvalidDataException("too big");
            if (SafeName(e.FullName) == null) throw new InvalidDataException($"odd entry {e.FullName}");
        }
        var m = zip.GetEntry(ManifestName) ?? throw new InvalidDataException("no manifest");
        JsonElement manifest;
        using (var s = m.Open()) manifest = JsonDocument.Parse(s).RootElement.Clone();
        if (!manifest.TryGetProperty("app", out var app) || app.GetString() != "FullWidget") throw new InvalidDataException("not FullWidget's");
        if (manifest.TryGetProperty("format", out var f) && f.TryGetInt32(out var n) && n > Format) throw new InvalidDataException("from a newer FullWidget");
        var c = zip.GetEntry("config.json") ?? throw new InvalidDataException("no config.json");
        AppConfig config;
        using (var s = c.Open()) config = JsonSerializer.Deserialize<AppConfig>(s, Json.File) ?? throw new InvalidDataException("empty config.json");
        return (manifest, config);
    }

    /// The entry's path inside the data folder, or null when it doesn't belong in a backup.
    static string? SafeName(string name)
    {
        if (name.EndsWith('/')) return name; // a folder
        if (name.Contains('\\') || name.Contains(':') || name.StartsWith('/')) return null;
        var parts = name.Split('/');
        if (parts.Any(p => p is "" or "." or "..")) return null;
        if (parts.Length == 1) return name is ManifestName or "config.json" ? name : null;
        return Folders.Contains(parts[0]) ? name : null;
    }

    // ───────────────────────── restoring one ─────────────────────────

    /// What ApplyStaged returns when the data came from the stable FullWidget (StageStable).
    public const string FromStable = "<stable>";

    /// A preview copy: the stable FullWidget's data, packed the way a backup is and unpacked next
    /// to this copy's, to be swapped in at the next start like a restore. The stable copy's own
    /// folder is only read.
    public static void StageStable(string stableDir)
    {
        Directory.CreateDirectory(SafetyDir);
        var file = Path.Combine(SafetyDir, $"from-stable-{DateTime.Now:yyyyMMdd-HHmmss}{Extension}");
        try
        {
            Create(file, stableDir);
            Stage(file, FromStable);
        }
        finally { try { File.Delete(file); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } }
    }

    /// What the stable FullWidget's data folder holds, for the user to confirm copying it.
    public static Summary InspectStable(string stableDir, Func<string, string?> nameOf)
    {
        var tmp = Path.Combine(Path.GetTempPath(), $"FullWidget-stable-{Environment.ProcessId}{Extension}");
        try
        {
            Create(tmp, stableDir);
            return Inspect(tmp, nameOf) with { File = stableDir, Version = "", Created = File.GetLastWriteTime(Path.Combine(stableDir, "config.json")) };
        }
        finally { try { File.Delete(tmp); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { } }
    }

    /// Checks and unpacks a backup next to the data, to be swapped in at the next start.
    /// label: what ApplyStaged returns afterwards (the file's name unless given).
    public static void Stage(string file, string? label = null)
    {
        try
        {
            if (Directory.Exists(Staging)) Directory.Delete(Staging, true);
            Directory.CreateDirectory(Staging);
            using (var zip = ZipFile.OpenRead(file))
            {
                Check(zip);
                foreach (var e in zip.Entries)
                {
                    if (e.FullName.EndsWith('/') || e.FullName == ManifestName) continue;
                    var to = Path.GetFullPath(Path.Combine(Staging, e.FullName));
                    if (!to.StartsWith(Staging + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) throw new InvalidDataException("outside");
                    Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                    e.ExtractToFile(to, overwrite: true);
                }
            }
            File.WriteAllText(Path.Combine(Staging, ".ready"), label ?? Path.GetFileName(file));
            Log.Info($"Backup: {file} unpacked, to be restored at the next start");
        }
        catch (Exception ex) when (ex is InvalidDataException or IOException or UnauthorizedAccessException or JsonException)
        {
            try { Directory.Delete(Staging, true); } catch { /* leave it; the next start clears it */ }
            Log.Warn($"Backup: {file} can't be restored: {ex.Message}");
            throw new BridgeException(Strings.NotABackup);
        }
    }

    /// At start, before anything is loaded: swaps in a backup unpacked by Stage. Returns the
    /// backup's file name when it was restored, null when there was none or it failed (failed
    /// is then true, and what was there stays).
    public static string? ApplyStaged(out bool failed)
    {
        failed = false;
        var ready = Path.Combine(Staging, ".ready");
        if (!File.Exists(ready))
        {
            if (Directory.Exists(Staging)) try { Directory.Delete(Staging, true); } catch { /* next time */ }
            return null;
        }
        failed = true;
        string from = File.ReadAllText(ready).Trim();
        // what is here now, kept so the restore can be undone; without that copy, no restore
        try
        {
            Directory.CreateDirectory(SafetyDir);
            Create(Path.Combine(SafetyDir, $"before-restore-{DateTime.Now:yyyyMMdd-HHmmss}{Extension}"));
        }
        catch (Exception ex)
        {
            Log.Error("Backup: couldn't keep a copy of the current data, so nothing was restored", ex);
            try { Directory.Delete(Staging, true); } catch { }
            return null;
        }

        var names = Folders.Append("config.json").ToList();
        var asideDone = new List<string>();
        var inDone = new List<string>();
        try
        {
            if (Directory.Exists(Aside)) Directory.Delete(Aside, true);
            Directory.CreateDirectory(Aside);
            foreach (var n in names)
                if (Exists(Path.Combine(Paths.DataDir, n))) { Move(Path.Combine(Paths.DataDir, n), Path.Combine(Aside, n)); asideDone.Add(n); }
            foreach (var n in names)
                if (Exists(Path.Combine(Staging, n))) { Move(Path.Combine(Staging, n), Path.Combine(Paths.DataDir, n)); inDone.Add(n); }
        }
        catch (Exception ex)
        {
            Log.Error("Backup: restoring failed; putting the data back", ex);
            foreach (var n in inDone) try { Move(Path.Combine(Paths.DataDir, n), Path.Combine(Staging, n)); } catch { }
            foreach (var n in asideDone) try { Move(Path.Combine(Aside, n), Path.Combine(Paths.DataDir, n)); } catch { }
            return null;
        }
        foreach (var f in new[] { "config.json.bak", "config.json.tmp" })
            try { File.Delete(Path.Combine(Paths.DataDir, f)); } catch { }
        foreach (var folder in Folders) Directory.CreateDirectory(Path.Combine(Paths.DataDir, folder));
        try { Directory.Delete(Aside, true); } catch (Exception ex) { Log.Warn($"Backup: {Aside} left behind ({ex.Message})"); }
        try { Directory.Delete(Staging, true); } catch (Exception ex) { Log.Warn($"Backup: {Staging} left behind ({ex.Message})"); }
        Log.Info($"Backup: restored {from}");
        failed = false;
        return from;
    }

    static bool Exists(string path) => File.Exists(path) || Directory.Exists(path);

    static void Move(string from, string to)
    {
        if (Directory.Exists(from)) Directory.Move(from, to);
        else File.Move(from, to);
    }
}
