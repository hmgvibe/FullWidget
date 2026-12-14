using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace FullWidget.Workshop;

/// widget.json changed by the workshop by hand's 組件 panel (Windows/WorkshopWindow.cs): one value
/// at a time, the rest of the text as the user wrote it, comments and all.
static class ManifestText
{
    static readonly JsonSerializerOptions Out = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
    static readonly JsonDocumentOptions Read = new() { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true };

    /// A top-level property's value as a string ("name", "description").
    public static string SetString(string text, string key, string value) => SetRaw(text, key, JsonSerializer.Serialize(value, Out));

    /// Values in the top-level "size" object (width, height, minWidth…, resizable), the others
    /// in it kept; the object is written on one line.
    public static string SetSize(string text, IReadOnlyDictionary<string, object> values)
    {
        JsonObject size = new();
        if (Find(text, "size") is { } at)
            try { size = JsonNode.Parse(text[at.Start..at.End], documentOptions: Read) as JsonObject ?? new(); }
            catch (JsonException) { }
        foreach (var (k, v) in values)
            size[k] = v switch { bool b => JsonValue.Create(b), double d => JsonValue.Create(d), int i => JsonValue.Create(i), _ => JsonValue.Create(v.ToString()) };
        var parts = size.Select(kv => JsonSerializer.Serialize(kv.Key, Out) + ": " + (kv.Value?.ToJsonString(Out) ?? "null"));
        return SetRaw(text, "size", "{ " + string.Join(", ", parts) + " }");
    }

    /// One value in the top-level object `name` (a theme's "appearance"), the others in it kept;
    /// null takes it away. The object is written a value to a line.
    public static string SetIn(string text, string name, string key, object? value)
    {
        JsonObject o = new();
        if (Find(text, name) is { } at)
            try { o = JsonNode.Parse(text[at.Start..at.End], documentOptions: Read) as JsonObject ?? new(); }
            catch (JsonException) { }
        if (value == null) o.Remove(key);
        else o[key] = JsonSerializer.SerializeToNode(value, Out);
        string nl = text.Contains("\r\n") ? "\r\n" : "\n";
        var lines = o.Select(kv => "    " + JsonSerializer.Serialize(kv.Key, Out) + ": " + (kv.Value?.ToJsonString(Out) ?? "null"));
        return SetRaw(text, name, o.Count == 0 ? "{}" : "{" + nl + string.Join("," + nl, lines) + nl + "  }");
    }

    /// Throws InvalidDataException when the text isn't JSON (comments and trailing commas allowed).
    public static void Check(string text)
    {
        try { using var _ = JsonDocument.Parse(text, Read); }
        catch (JsonException ex) { throw new InvalidDataException(ex.Message.Split(" Path:", 2)[0].Split(" LineNumber:", 2)[0].Trim()); }
    }

    /// A top-level property's value replaced by `raw` (JSON), or the property added at the top.
    static string SetRaw(string text, string key, string raw)
    {
        if (Find(text, key) is { } at) return text[..at.Start] + raw + text[at.End..];
        int open = text.IndexOf('{');
        if (open < 0) return "{ " + JsonSerializer.Serialize(key, Out) + ": " + raw + " }";
        string rest = text[(open + 1)..];
        bool more = rest.TrimStart().Length > 0 && rest.TrimStart()[0] != '}';
        string nl = text.Contains("\r\n") ? "\r\n" : "\n";
        return text[..(open + 1)] + nl + "  " + JsonSerializer.Serialize(key, Out) + ": " + raw + (more ? "," : rest.StartsWith('\n') || rest.StartsWith('\r') ? "" : nl) + rest;
    }

    /// Where the value of a top-level property is in the text: from its first character to just
    /// after its last. Strings, comments and what's nested deeper are stepped over.
    static (int Start, int End)? Find(string text, string key)
    {
        int depth = 0, i = 0;
        string? lastKey = null;
        while (i < text.Length)
        {
            char c = text[i];
            if (c == '/' && i + 1 < text.Length && text[i + 1] is '/' or '*') { i = SkipSpace(text, i); continue; }
            if (c == '"')
            {
                int end = StringEnd(text, i);
                if (depth == 1)
                {
                    // a key when a colon follows
                    int j = SkipSpace(text, end);
                    if (j < text.Length && text[j] == ':')
                    {
                        lastKey = JsonSerializer.Deserialize<string>(text[i..end]);
                        if (lastKey == key)
                        {
                            int start = SkipSpace(text, j + 1);
                            return (start, ValueEnd(text, start));
                        }
                        i = j + 1;
                        continue;
                    }
                }
                i = end;
                continue;
            }
            if (c is '{' or '[') depth++;
            else if (c is '}' or ']') depth--;
            i++;
        }
        return null;
    }

    static int StringEnd(string text, int i)
    {
        for (int j = i + 1; j < text.Length; j++)
        {
            if (text[j] == '\\') { j++; continue; }
            if (text[j] == '"') return j + 1;
        }
        return text.Length;
    }

    static int SkipSpace(string text, int i)
    {
        while (i < text.Length)
        {
            if (char.IsWhiteSpace(text[i])) { i++; continue; }
            if (text[i] == '/' && i + 1 < text.Length && text[i + 1] == '/') { int n = text.IndexOf('\n', i); i = n < 0 ? text.Length : n; continue; }
            if (text[i] == '/' && i + 1 < text.Length && text[i + 1] == '*') { int n = text.IndexOf("*/", i + 2, StringComparison.Ordinal); i = n < 0 ? text.Length : n + 2; continue; }
            break;
        }
        return i;
    }

    /// Just after a value starting at i: a string, an object or array (to its closing bracket), or
    /// a number, true, false or null.
    static int ValueEnd(string text, int i)
    {
        if (i >= text.Length) return i;
        if (text[i] == '"') return StringEnd(text, i);
        if (text[i] is '{' or '[')
        {
            int depth = 0;
            for (int j = i; j < text.Length; j++)
            {
                char c = text[j];
                if (c == '"') { j = StringEnd(text, j) - 1; continue; }
                if (c == '/' && j + 1 < text.Length && text[j + 1] == '/') { int n = text.IndexOf('\n', j); j = (n < 0 ? text.Length : n) - 1; continue; }
                if (c == '/' && j + 1 < text.Length && text[j + 1] == '*') { int n = text.IndexOf("*/", j + 2, StringComparison.Ordinal); j = (n < 0 ? text.Length : n + 2) - 1; continue; }
                if (c is '{' or '[') depth++;
                else if (c is '}' or ']' && --depth == 0) return j + 1;
            }
            return text.Length;
        }
        int k = i;
        while (k < text.Length && text[k] is not (',' or '}' or ']' or '\r' or '\n' or ' ' or '\t' or '/')) k++;
        return k;
    }
}
