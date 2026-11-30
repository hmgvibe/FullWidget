using System.Text.RegularExpressions;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// The FullWidget market's rules for a widget (its scripts/lib.mjs checkWidget), checked in the
/// workshop before submitting, so it's known first whether the market would send it back.
static class MarketRules
{
    public sealed record Result(List<string> Refused, List<string> Asked);

    static readonly HashSet<string> RefusedExt = new(StringComparer.OrdinalIgnoreCase)
        { ".exe", ".dll", ".com", ".bat", ".cmd", ".ps1", ".psm1", ".vbs", ".vbe", ".wsf", ".wsh", ".hta", ".msi", ".msp", ".scr", ".cpl", ".sys", ".jar", ".sh", ".lnk", ".url", ".reg", ".inf", ".so", ".dylib", ".appref-ms" };
    static readonly string[] Simple = { "system", "notify", "audio", "media", "shell.open", "shell.launch" };
    const long MaxBytes = 5L << 20;
    const int MaxFiles = 300;

    /// id: what it will be on the market ("github-name.widget"), or null to check the folder's own.
    public static Result Check(string dir, string? id = null)
    {
        var refused = new List<string>();
        var asked = new List<string>();
        WidgetManifest m;
        try { m = Catalog.Load(dir, builtin: false); }
        catch (InvalidDataException ex) { refused.Add(ex.Message); return new Result(refused, asked); }
        id ??= m.Id;

        if (!WidgetManifest.IdPattern.IsMatch(id) || !id.Contains('.')) refused.Add(Shell.Strings.MarketRuleId);
        else if (Regex.IsMatch(id, @"^(fullwidget|deskwidgets|user|my)\.")) refused.Add(Shell.Strings.MarketRuleId);
        if (!Regex.IsMatch(m.Version, @"^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$")) refused.Add(Shell.Strings.MarketRuleVersion);
        if (string.IsNullOrWhiteSpace(Text.Pick(m.Description))) asked.Add(Shell.Strings.MarketRuleDescription);
        foreach (var p in m.Permissions)
        {
            if (Simple.Contains(p)) continue;
            if (p.StartsWith("network:")) { if (p == "network:*") asked.Add(Shell.Strings.MarketRuleAnyHost); continue; }
            if (p.StartsWith("plugin:fullwidget.")) continue;
            if (p == "shell.run" || p.StartsWith("plugin:")) refused.Add(string.Format(Shell.Strings.MarketRuleLocal, p));
            else refused.Add(string.Format(Shell.Strings.MarketRuleUnknown, p));
        }
        var files = Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories)
            .Where(f => !Path.GetRelativePath(dir, f).Split(Path.DirectorySeparatorChar).Any(s => s.StartsWith('.') || s == "node_modules")).ToList();
        if (files.Count > MaxFiles) refused.Add(string.Format(Shell.Strings.MarketRuleFiles, files.Count, MaxFiles));
        long total = files.Sum(f => new FileInfo(f).Length);
        if (total > MaxBytes) refused.Add(string.Format(Shell.Strings.MarketRuleSize, (total / 1048576.0).ToString("0.0")));
        foreach (var f in files)
        {
            var rel = Path.GetRelativePath(dir, f).Replace('\\', '/');
            if (RefusedExt.Contains(Path.GetExtension(f))) refused.Add(string.Format(Shell.Strings.MarketRuleFileKind, rel));
            if (!Regex.IsMatch(f, @"\.(html?|js|mjs|css)$", RegexOptions.IgnoreCase)) continue;
            var text = File.ReadAllText(f);
            // nothing from the web: the market reads every line it runs
            if (Regex.IsMatch(text, @"<script[^>]+src\s*=\s*[""']?(https?:)?//", RegexOptions.IgnoreCase)
                || Regex.IsMatch(text, @"<link[^>]+href\s*=\s*[""']?(https?:)?//[^""'>]*\.(css|js)", RegexOptions.IgnoreCase)
                || Regex.IsMatch(text, @"@import\s+(url\()?\s*[""']?(https?:)?//", RegexOptions.IgnoreCase)
                || Regex.IsMatch(text, @"\bimport\s*(\(|[^;]*\bfrom\s*)[""']https?://", RegexOptions.IgnoreCase))
                refused.Add(string.Format(Shell.Strings.MarketRuleRemote, rel));
            if (Regex.IsMatch(text, @"\beval\s*\(|new\s+Function\s*\(")) asked.Add(string.Format(Shell.Strings.MarketRuleEval, rel));
        }
        if (m.Icon == null) asked.Add(Shell.Strings.MarketRuleIcon);
        if (m.Size.Grow == 0) asked.Add(Shell.Strings.MarketRuleGrow);

        return new Result(refused.Distinct().ToList(), asked.Distinct().ToList());
    }
}
