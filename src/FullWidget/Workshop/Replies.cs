using System.Text.RegularExpressions;

namespace FullWidget.Workshop;

/// What an AI's reply holds (Workshop/Prompts.cs asks for it): whole files, each in a fenced code
/// block named by its path, and, for a change, search/replace blocks.
///
///     ```json widget.json            or a line "widget.json" / "### widget.json" just before it
///     { … }
///     ```
///
///     main.js
///     &lt;&lt;&lt;&lt;&lt;&lt;&lt; SEARCH
///     (lines as they are)
///     =======
///     (lines as they become)
///     &gt;&gt;&gt;&gt;&gt;&gt;&gt; REPLACE
static class Replies
{
    public sealed record Edit(string Path, string Search, string Replace);

    public sealed class Parsed
    {
        public Dictionary<string, string> Files { get; } = new(StringComparer.OrdinalIgnoreCase);
        public List<Edit> Edits { get; } = new();
        /// What the reply says around its code, for the conversation.
        public string Prose { get; set; } = "";
        public bool Empty => Files.Count == 0 && Edits.Count == 0;
    }

    static readonly Regex Fence = new(@"^[ \t]*(`{3,}|~{3,})([^\n]*)\n(.*?)^[ \t]*\1[ \t]*$", RegexOptions.Multiline | RegexOptions.Singleline | RegexOptions.Compiled, TimeSpan.FromSeconds(2));
    // backslashes and drive colons belong to the path, so "..\x.js" and "C:\x.js" are read whole (and turned down)
    static readonly Regex PathLike = new(@"[A-Za-z0-9_\-./\\:]*[A-Za-z0-9_\-]\.(html|htm|css|js|mjs|json|svg|md|txt)\b", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex Block = new(@"(?:^|\n)([^\n]*?)\n?[ \t]*<{5,9}[ \t]*SEARCH[ \t]*\n(.*?)\n?[ \t]*={5,9}[ \t]*\n(.*?)\n?[ \t]*>{5,9}[ \t]*REPLACE", RegexOptions.Singleline | RegexOptions.Compiled, TimeSpan.FromSeconds(2));

    public static Parsed Parse(string reply)
    {
        var r = new Parsed();
        reply = reply.Replace("\r\n", "\n");
        var prose = new System.Text.StringBuilder();
        int at = 0;
        // text between code blocks: what the reply says, and search/replace blocks written outside a fence
        void Outside(string text)
        {
            if (text.Contains("SEARCH") && Block.IsMatch(text)) { ReadBlocks(text, null, r); text = Block.Replace(text, "\n"); }
            prose.Append(text);
        }
        try
        {
            foreach (Match m in Fence.Matches(reply))
            {
                string before = reply[at..m.Index];
                Outside(before);
                at = m.Index + m.Length;
                string body = m.Groups[3].Value;
                // search/replace blocks may come inside a fence
                if (body.Contains("SEARCH") && Block.IsMatch(body))
                {
                    ReadBlocks(body, NameIn(m.Groups[2].Value) ?? NameBefore(before), r);
                    continue;
                }
                var path = NameIn(m.Groups[2].Value) ?? NameBefore(before) ?? NameInFirstLine(body);
                if (path != null && Draft.SafePath(path) is { } safe) r.Files[safe] = body.EndsWith('\n') ? body : body + "\n";
            }
            Outside(reply[at..]);
        }
        // a reply that makes the patterns too slow: what was found so far
        catch (RegexMatchTimeoutException) { Core.Log.Warn("Workshop: a reply took too long to read; using what was found in it"); }
        r.Prose = Regex.Replace(prose.ToString(), @"\n{3,}", "\n\n").Trim();
        return r;
    }

    static void ReadBlocks(string text, string? defaultPath, Parsed r)
    {
        string? last = defaultPath;
        foreach (Match b in Block.Matches(text))
        {
            var path = NameIn(b.Groups[1].Value) ?? last;
            if (path == null || Draft.SafePath(path) is not { } safe) continue;
            last = safe;
            r.Edits.Add(new Edit(safe, b.Groups[2].Value, b.Groups[3].Value));
        }
    }

    /// A path in a fence's info string ("json widget.json", "widget.json", "js title=main.js").
    static string? NameIn(string s)
    {
        var m = PathLike.Matches(s);
        return m.Count > 0 ? m[^1].Value : null; // "../x.js" stays as it is: SafePath turns it down
    }

    /// A path on the last line or two before a fence ("**main.js**", "### style.css", "文件：index.html").
    static string? NameBefore(string before)
    {
        var lines = before.TrimEnd().Split('\n');
        for (int i = lines.Length - 1; i >= Math.Max(0, lines.Length - 2); i--)
        {
            var l = lines[i].Trim();
            if (l.Length == 0) continue;
            if (l.Length > 120) return null;
            return NameIn(l);
        }
        return null;
    }

    /// "// main.js", "/* style.css */", "<!-- index.html -->" as a block's first line.
    static string? NameInFirstLine(string body)
    {
        var first = body.Split('\n', 2)[0].Trim();
        return Regex.IsMatch(first, @"^(//|/\*|<!--|#)") ? NameIn(first) : null;
    }

    /// The files after the edits; each edit whose search text isn't in its file comes back as a
    /// problem. Exact text first; then the same lines ignoring spaces at their ends.
    public static (Dictionary<string, string> Files, List<string> Problems) Apply(IReadOnlyDictionary<string, string> current, IEnumerable<Edit> edits)
    {
        var files = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var problems = new List<string>();
        foreach (var e in edits)
        {
            string? text = files.TryGetValue(e.Path, out var changed) ? changed : current.TryGetValue(e.Path, out var now) ? now.Replace("\r\n", "\n") : null;
            if (text == null)
            {
                if (e.Search.Trim().Length == 0) { files[e.Path] = e.Replace.EndsWith('\n') ? e.Replace : e.Replace + "\n"; continue; } // a new file
                problems.Add($"{e.Path}: the file doesn't exist");
                continue;
            }
            if (e.Search.Length > 0 && text.Contains(e.Search, StringComparison.Ordinal))
            {
                files[e.Path] = ReplaceOnce(text, e.Search, e.Replace);
                continue;
            }
            if (Loose(text, e.Search) is { } span)
            {
                files[e.Path] = text[..span.Start] + e.Replace + text[(span.Start + span.Length)..];
                continue;
            }
            var first = e.Search.Split('\n').FirstOrDefault(l => l.Trim().Length > 0)?.Trim() ?? "";
            problems.Add($"{e.Path}: couldn't find the text to replace (it starts \"{(first.Length > 60 ? first[..60] + "…" : first)}\")");
        }
        return (files, problems);
    }

    static string ReplaceOnce(string text, string search, string replace)
    {
        int i = text.IndexOf(search, StringComparison.Ordinal);
        return text[..i] + replace + text[(i + search.Length)..];
    }

    /// The search text's lines found in the file with spaces at line ends and indentation ignored.
    static (int Start, int Length)? Loose(string text, string search)
    {
        var want = search.Split('\n').Select(l => l.Trim()).ToList();
        while (want.Count > 0 && want[0].Length == 0) want.RemoveAt(0);
        while (want.Count > 0 && want[^1].Length == 0) want.RemoveAt(want.Count - 1);
        if (want.Count == 0) return null;
        var lines = text.Split('\n');
        var starts = new int[lines.Length + 1];
        for (int i = 0; i < lines.Length; i++) starts[i + 1] = starts[i] + lines[i].Length + 1;
        for (int i = 0; i + want.Count <= lines.Length; i++)
        {
            bool ok = true;
            for (int j = 0; j < want.Count && ok; j++) ok = lines[i + j].Trim() == want[j];
            if (!ok) continue;
            int start = starts[i], end = starts[i + want.Count] - 1;
            return (start, Math.Max(0, Math.Min(end, text.Length) - start));
        }
        return null;
    }
}
