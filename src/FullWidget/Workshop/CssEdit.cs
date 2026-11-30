using System.Text;
using System.Text.RegularExpressions;

namespace FullWidget.Workshop;

/// What the workshop's property panel changes goes back into the widget's CSS: in the rule with
/// the very same selector when the file has one (outside @media and the like), otherwise in a
/// section of its own at the end of the file ("工坊的調整"), so the user's CSS stays readable.
static class CssEdit
{
    public const string Section = "/* ── 工坊的調整：AI 工坊的屬性面板改的，可以直接改這裏 ── */";

    /// The declarations of the rule for this selector ("color" → "red"), or empty.
    public static Dictionary<string, string> Read(string css, string selector)
    {
        var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (Find(css, selector) is not { } r) return d;
        foreach (var (prop, value, _, _) in Declarations(css, r.BodyStart, r.BodyEnd)) d[prop] = value;
        return d;
    }

    /// Sets (or, with null, removes) one property for a selector.
    public static string Set(string css, string selector, string prop, string? value, bool important = false)
    {
        prop = prop.Trim().ToLowerInvariant();
        if (!Regex.IsMatch(prop, "^-?-?[a-z][a-z0-9-]*$")) throw new ArgumentException("bad property " + prop);
        if (selector.Length is 0 or > 400 || Regex.IsMatch(selector, @"[{};\r\n<]|/\*|\*/")) throw new ArgumentException("bad selector");
        if (value != null)
        {
            value = Regex.Replace(value, @"[\r\n]+", " ").Replace("/*", "").Replace("*/", "");
            if (value.Count(c => c == '"') % 2 == 1 || value.Count(c => c == '\'') % 2 == 1) throw new ArgumentException("bad value");
            value = value.Trim().TrimEnd(';').Replace("}", "").Replace("{", "").Replace(";", "");
            if (value.Length == 0) value = null;
            else if (important && !value.EndsWith("!important")) value += " !important";
        }
        selector = Normal(selector);
        if (Find(css, selector) is { } r)
        {
            var decls = Declarations(css, r.BodyStart, r.BodyEnd).ToList();
            if (decls.FirstOrDefault(x => x.Prop.Equals(prop, StringComparison.OrdinalIgnoreCase)) is { Prop: not null } hit)
                return value == null
                    ? css[..LineStart(css, hit.Start)] + css[After(css, hit.End)..]
                    : css[..hit.Start] + $"{prop}: {value}" + css[hit.End..];
            if (value == null) return css;
            // a new line in the rule, indented like the others
            string indent = decls.Count > 0 ? Indent(css, decls[^1].Start) : "  ";
            int at = r.BodyEnd;
            while (at > r.BodyStart && char.IsWhiteSpace(css[at - 1])) at--;
            string sep = at > r.BodyStart && css[at - 1] != ';' && css[at - 1] != '{' ? ";" : "";
            return css[..at] + sep + "\n" + indent + $"{prop}: {value};" + "\n" + css[r.BodyEnd..].TrimStart(' ', '\t', '\r', '\n').Insert(0, Outdent(indent));
        }
        if (value == null) return css;
        var sb = new StringBuilder(css.TrimEnd());
        if (!css.Contains(Section)) sb.Append("\n\n").Append(Section);
        sb.Append($"\n{selector} {{\n  {prop}: {value};\n}}\n");
        return sb.ToString();
    }

    static string Outdent(string indent) => indent.Length >= 2 ? indent[..^2] : "";

    static string Normal(string selector) => Regex.Replace(selector.Trim(), @"\s+", " ").Replace(" > ", " > ");

    record struct Rule(int BodyStart, int BodyEnd);

    /// The top-level rule whose selector is this one (comments and @-blocks skipped).
    static Rule? Find(string css, string selector)
    {
        string want = Normal(selector);
        int i = 0, depth = 0, segStart = 0;
        while (i < css.Length)
        {
            char c = css[i];
            if (c == '/' && i + 1 < css.Length && css[i + 1] == '*') { int e = css.IndexOf("*/", i + 2, StringComparison.Ordinal); i = e < 0 ? css.Length : e + 2; if (depth == 0) segStart = i; continue; }
            if (c is '"' or '\'') { i = SkipString(css, i); continue; }
            if (c == '{')
            {
                if (depth == 0)
                {
                    string head = Normal(StripComments(css[segStart..i]));
                    int close = Matching(css, i);
                    if (!head.StartsWith('@') && head == want) return new Rule(i + 1, close);
                    i = close + 1;
                    segStart = i;
                    continue;
                }
                depth++;
            }
            else if (c == '}') { if (depth > 0) depth--; segStart = i + 1; }
            else if (c == ';' && depth == 0) segStart = i + 1; // @import …;
            i++;
        }
        return null;
    }

    static string StripComments(string s) => Regex.Replace(s, @"/\*.*?\*/", "", RegexOptions.Singleline);

    static int SkipString(string s, int i)
    {
        char q = s[i++];
        while (i < s.Length && s[i] != q) { if (s[i] == '\\') i++; i++; }
        return Math.Min(i + 1, s.Length);
    }

    static int Matching(string s, int open)
    {
        int depth = 0;
        for (int i = open; i < s.Length; i++)
        {
            char c = s[i];
            if (c == '/' && i + 1 < s.Length && s[i + 1] == '*') { int e = s.IndexOf("*/", i + 2, StringComparison.Ordinal); i = e < 0 ? s.Length : e + 1; continue; }
            if (c is '"' or '\'') { i = SkipString(s, i) - 1; continue; }
            if (c == '{') depth++;
            else if (c == '}' && --depth == 0) return i;
        }
        return s.Length;
    }

    /// The declarations in a rule's body: property, value, and where "prop: value" starts and ends.
    static IEnumerable<(string Prop, string Value, int Start, int End)> Declarations(string css, int from, int to)
    {
        int i = from;
        while (i < to)
        {
            while (i < to && (char.IsWhiteSpace(css[i]) || css[i] == ';')) i++;
            if (i >= to) yield break;
            if (css[i] == '/' && i + 1 < to && css[i + 1] == '*') { int e = css.IndexOf("*/", i + 2, StringComparison.Ordinal); i = e < 0 ? to : e + 2; continue; }
            int start = i, depth = 0;
            while (i < to)
            {
                char c = css[i];
                if (c is '"' or '\'') { i = SkipString(css, i); continue; }
                if (c is '(' ) depth++;
                else if (c is ')') depth--;
                else if ((c == ';' && depth == 0) || c == '{') break;
                i++;
            }
            if (i < to && css[i] == '{') { i = Matching(css, i) + 1; continue; } // a nested rule
            int end = i;
            while (end > start && char.IsWhiteSpace(css[end - 1])) end--;
            var text = css[start..end];
            int colon = text.IndexOf(':');
            if (colon > 0) yield return (text[..colon].Trim(), text[(colon + 1)..].Trim(), start, end);
        }
    }

    static int LineStart(string s, int i) { while (i > 0 && s[i - 1] is ' ' or '\t') i--; return i; }
    static int After(string s, int end)
    {
        if (end < s.Length && s[end] == ';') end++;
        while (end < s.Length && s[end] is ' ' or '\t') end++;
        if (end < s.Length && s[end] == '\r') end++;
        if (end < s.Length && s[end] == '\n') end++;
        return end;
    }

    static string Indent(string s, int i)
    {
        int ls = LineStart(s, i);
        return s[ls..i];
    }

    /// The stylesheet the panel writes to: the first of the widget's own linked from its page, or
    /// style.css (linked from the page if it wasn't).
    public static string Target(string widgetDir, string entry, out bool linked)
    {
        linked = true;
        var html = File.Exists(Path.Combine(widgetDir, entry)) ? File.ReadAllText(Path.Combine(widgetDir, entry)) : "";
        foreach (Match m in Regex.Matches(html, @"<link\b[^>]*>", RegexOptions.IgnoreCase))
        {
            if (!Regex.IsMatch(m.Value, @"rel\s*=\s*[""']?stylesheet", RegexOptions.IgnoreCase)) continue;
            var href = Regex.Match(m.Value, @"href\s*=\s*[""']([^""']+)[""']", RegexOptions.IgnoreCase).Groups[1].Value;
            if (href.Length == 0 || Regex.IsMatch(href, "^([a-z]+:|//|/)", RegexOptions.IgnoreCase)) continue;
            if (Draft.SafePath(href.Split('?', '#')[0]) is { } rel && rel.EndsWith(".css", StringComparison.OrdinalIgnoreCase)) return rel;
        }
        linked = false;
        return "style.css";
    }

    /// The page with a link to the stylesheet added before &lt;/head&gt; (or at the top).
    public static string Link(string html, string css)
    {
        var tag = $"<link rel=\"stylesheet\" href=\"{css}\">";
        int at = html.IndexOf("</head>", StringComparison.OrdinalIgnoreCase);
        return at >= 0 ? html.Insert(at, "  " + tag + "\n") : tag + "\n" + html;
    }
}
