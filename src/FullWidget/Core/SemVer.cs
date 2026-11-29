namespace FullWidget.Core;

/// FullWidget's own versions, as its releases are tagged: "1.6.0", "2.0.0-preview.1". A
/// pre-release comes before the release it leads to (2.0.0-preview.2 &lt; 2.0.0), and its parts
/// compare as numbers where both are numbers (preview.10 comes after preview.9). A leading "v"
/// and anything after "+" are ignored.
static class SemVer
{
    readonly record struct Parsed(int[] Numbers, string[] Pre);

    static Parsed? Parse(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        s = s.Trim().TrimStart('v', 'V').Split('+')[0];
        int dash = s.IndexOf('-');
        string core = dash < 0 ? s : s[..dash];
        string[] pre = dash < 0 ? [] : s[(dash + 1)..].Split('.');
        if (pre.Any(p => p.Length == 0 || !p.All(c => char.IsAsciiLetterOrDigit(c) || c == '-'))) return null;
        var parts = core.Split('.');
        if (parts.Length is < 1 or > 4) return null;
        var n = new int[4];
        for (int i = 0; i < parts.Length; i++)
            if (!int.TryParse(parts[i], System.Globalization.NumberStyles.None, null, out n[i])) return null;
        return new Parsed(n, pre);
    }

    public static bool Valid(string? s) => Parse(s) != null;

    /// Has a pre-release part ("2.0.0-preview.1").
    public static bool IsPrerelease(string? s) => Parse(s) is { Pre.Length: > 0 };

    /// The numbers only: "2.0.0-preview.1" → "2.0.0".
    public static string Core(string s) => s.Split('+')[0].Split('-')[0];

    /// &lt; 0 when a comes first, 0 when they are the same version, &gt; 0 when a comes later. A version
    /// that can't be read comes before every one that can.
    public static int Compare(string? a, string? b)
    {
        var x = Parse(a);
        var y = Parse(b);
        if (x == null || y == null) return (x != null).CompareTo(y != null);
        for (int i = 0; i < 4; i++)
            if (x.Value.Numbers[i] != y.Value.Numbers[i]) return x.Value.Numbers[i].CompareTo(y.Value.Numbers[i]);
        var (p, q) = (x.Value.Pre, y.Value.Pre);
        if (p.Length == 0 || q.Length == 0) return q.Length.CompareTo(p.Length); // the release comes after its pre-releases
        for (int i = 0; i < Math.Min(p.Length, q.Length); i++)
        {
            bool pn = int.TryParse(p[i], out int pi), qn = int.TryParse(q[i], out int qi);
            int c = pn && qn ? pi.CompareTo(qi) : pn ? -1 : qn ? 1 : string.CompareOrdinal(p[i], q[i]);
            if (c != 0) return Math.Sign(c);
        }
        return p.Length.CompareTo(q.Length);
    }
}
