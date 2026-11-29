using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace FullWidget.Core;

static class Json
{
    /// For files we write (config, storage).
    public static readonly JsonSerializerOptions File = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping, // keep Chinese readable in files
    };

    /// For messages sent to web pages. The default encoder escapes &lt; &gt; &amp;,
    /// so the output is also safe to embed inside a &lt;script&gt; tag.
    public static readonly JsonSerializerOptions Web = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    public static JsonElement Element<T>(T value) => JsonSerializer.SerializeToElement(value, Web);

    /// Writes a file atomically so a crash never leaves half a config behind. The new text is on
    /// the disk before it takes the file's place (a power cut can't leave an empty file), and the
    /// copy it replaces is kept as NAME.bak for ReadRecovering. Another program (antivirus, backup,
    /// an editor) holding the file open makes the replace fail for a moment, so it retries, and as
    /// a last resort writes the file directly rather than lose the data.
    public static void WriteAtomic(string path, string text)
    {
        var tmp = path + ".tmp";
        WriteFlushed(tmp, text);
        for (int attempt = 0; ; attempt++)
        {
            try
            {
                if (System.IO.File.Exists(path)) System.IO.File.Replace(tmp, path, path + ".bak", ignoreMetadataErrors: true);
                else System.IO.File.Move(tmp, path);
                return;
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException && attempt < 5)
            {
                Thread.Sleep(40 * (attempt + 1));
            }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
            {
                Log.Warn($"Could not replace {Path.GetFileName(path)} ({ex.Message}); writing it directly");
                WriteFlushed(path, text);
                try { System.IO.File.Delete(tmp); } catch { /* harmless leftover */ }
                return;
            }
        }
    }

    static void WriteFlushed(string path, string text)
    {
        using var f = new FileStream(path, FileMode.Create, FileAccess.Write, FileShare.None);
        f.Write(new System.Text.UTF8Encoding(false).GetBytes(text));
        f.Flush(flushToDisk: true);
    }

    /// Reads a file that WriteAtomic wrote, or null when there is none. One that can't be read
    /// (cut short by a power cut, a disk error, a bad hand edit) is kept as NAME.broken-TIME, and
    /// the copy before it (NAME.bak) is used instead; so is the new copy (NAME.tmp) left by a
    /// replace that stopped halfway. Without either, null: the caller starts afresh, and the
    /// broken file is still there for the user.
    public static T? ReadRecovering<T>(string path, string what) where T : class
    {
        var candidates = new List<string>();
        if (System.IO.File.Exists(path))
        {
            try { return Parse<T>(path); }
            catch (Exception ex)
            {
                var kept = path + $".broken-{DateTime.Now:yyyyMMdd-HHmmss}";
                try { System.IO.File.Copy(path, kept, overwrite: true); } catch { kept = "(could not be copied)"; }
                Log.Error($"{what} unreadable, kept as {Path.GetFileName(kept)}", ex);
            }
        }
        else if (System.IO.File.Exists(path + ".tmp")) candidates.Add(path + ".tmp");
        else return null;
        candidates.Add(path + ".bak");

        foreach (var c in candidates.Where(System.IO.File.Exists))
        {
            try
            {
                var v = Parse<T>(c);
                Log.Warn($"{what}: using {Path.GetFileName(c)} instead");
                return v;
            }
            catch (Exception ex) { Log.Warn($"{what}: {Path.GetFileName(c)} unreadable too ({ex.Message})"); }
        }
        return null;
    }

    /// Parses a file, waiting out a moment when another program has it open.
    static T? Parse<T>(string path) where T : class
    {
        for (int attempt = 0; ; attempt++)
        {
            string text;
            try { text = System.IO.File.ReadAllText(path); }
            catch (IOException) when (attempt < 5) { Thread.Sleep(40 * (attempt + 1)); continue; }
            if (string.IsNullOrWhiteSpace(text)) throw new JsonException("the file is empty");
            return JsonSerializer.Deserialize<T>(text, File);
        }
    }
}
