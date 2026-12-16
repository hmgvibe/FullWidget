using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using FullWidget.Core;
using FullWidget.Shell;

namespace FullWidget.Workshop;

/// The standard a theme made from scratch has to meet (設計主題 in both workshops;
/// templates/ai/theme.md tells the AI the same): standing on no built-in theme, it has to set by
/// itself what widgets draw with, readably. What Check finds is shown by the preview and sent back
/// to the AI to fix. Market looks at it the way the market's own check does.
static class ThemeRules
{
    /// theme.css has to set these on a light card: base.css's are white lines for a dark one.
    public static readonly string[] Lines = { "--w-border", "--w-rule", "--w-track", "--w-control-bg", "--w-hover" };
    /// Given by FullWidget, from theme.json's value of that name (null: nobody's to set).
    static readonly Dictionary<string, string?> Reserved = new()
    {
        ["--w-bg"] = "background", ["--w-bg-solid"] = "background", ["--w-fg"] = "textColor", ["--w-accent"] = "accentColor",
        ["--w-radius"] = "radius", ["--w-padding"] = "padding", ["--w-font-scale"] = "fontScale", ["--w-opacity"] = "opacity",
        ["--w-margin"] = null, ["--w-size-scale"] = null, ["--w-backdrop"] = null, ["--w-backdrop-inset"] = null,
    };
    /// Numbers in "appearance", and how far each goes.
    public static readonly Dictionary<string, (double Min, double Max)> Numbers = new()
    {
        ["backgroundOpacity"] = (0, 1), ["radius"] = (0, 64), ["padding"] = (0, 64), ["fontScale"] = (0.5, 3), ["opacity"] = (0.1, 1),
    };
    static readonly string[] Colors = { "background", "textColor", "accentColor" };
    static readonly string[] Styles = { "transparent", "frosted" };
    /// Under this a card lies on the wallpaper more than on its own colour.
    const double ClearCard = 0.4;

    public readonly record struct Rgba(double R, double G, double B, double A);

    /// A theme's folder as it is now: theme.json (null when it can't be read, Problem says why) and theme.css.
    public sealed class Folder
    {
        public ThemeInfo? Info { get; init; }
        public string? Problem { get; init; }
        public string Css { get; init; } = "";
        public Dictionary<string, string> Vars { get; init; } = new();

        public static Folder Read(string dir)
        {
            var cssFile = Path.Combine(dir, "theme.css");
            string css = File.Exists(cssFile) ? File.ReadAllText(cssFile) : "";
            var vars = RootVars(css);
            var json = Path.Combine(dir, "theme.json");
            if (!File.Exists(json)) return new Folder { Problem = string.Format(Strings.ThemeJsonBad, "—"), Css = css, Vars = vars };
            string text = File.ReadAllText(json);
            try
            {
                ManifestText.Check(text);
                var t = JsonSerializer.Deserialize<ThemeInfo>(text, Json.File) ?? throw new InvalidDataException("null");
                t.Dir = dir;
                return new Folder { Info = t, Css = css, Vars = vars };
            }
            catch (Exception ex) when (ex is InvalidDataException or JsonException)
            {
                return new Folder { Problem = string.Format(Strings.ThemeJsonBad, ex.Message.Split(" Path:", 2)[0]), Css = css, Vars = vars };
            }
        }

        /// theme.json's value, or FullWidget's default for it.
        public string Text(string key) => Value(key) is { ValueKind: JsonValueKind.String } v ? v.GetString()! : "";
        public double Number(string key) => Value(key) is { ValueKind: JsonValueKind.Number } v ? v.GetDouble() : 0;
        public bool Flag(string key) => Value(key) is { ValueKind: JsonValueKind.True };
        JsonElement? Value(string key)
        {
            if (Info != null && Info.Appearance.TryGetValue(key, out var v) && v.ValueKind == Kind(Appearance.Defaults[key], v)) return v;
            return Appearance.Defaults[key];
        }
        static JsonValueKind Kind(JsonElement like, JsonElement v) =>
            like.ValueKind is JsonValueKind.True or JsonValueKind.False ? (v.ValueKind is JsonValueKind.True or JsonValueKind.False ? v.ValueKind : like.ValueKind) : like.ValueKind;

        public Rgba Card => Of("background");
        public Rgba Ink => Of("textColor");
        public Rgba Accent => Of("accentColor");
        Rgba Of(string key)
        {
            var s = Text(key);
            if (key == "accentColor" && s == "system") s = Themes.SystemAccent;
            var (r, g, b) = Appearance.ParseColor(s) ?? Appearance.ParseColor(Appearance.Defaults[key].GetString()!)!.Value;
            return new Rgba(r, g, b, 1);
        }
        /// Dark text on a brighter card.
        public bool Light => Luminance(Card) > Luminance(Ink);

        /// A colour of :root's as it shows, or null when it isn't one this can work out.
        public Rgba? Color(string name) => Vars.TryGetValue(name, out var v) ? ColorOf(v, this) : null;
    }

    // ───────────────────────── the check ─────────────────────────

    public static List<string> Check(string dir)
    {
        var p = new List<string>();
        var f = Folder.Read(dir);
        if (f.Problem != null) p.Add(f.Problem);
        if (f.Info is { } t) CheckJson(t, p);
        foreach (var file in CssFiles(dir)) CheckCss(dir, file, p);
        CheckVars(f, p);
        return p.Distinct().ToList();
    }

    static void CheckJson(ThemeInfo t, List<string> p)
    {
        if (t.Base != null) p.Add(string.Format(Strings.ThemeHasBase, t.Base));
        foreach (var (k, v) in t.Appearance)
        {
            if (!Appearance.Defaults.TryGetValue(k, out var like)) p.Add(string.Format(Strings.ThemeUnknownKey, k));
            else if (Colors.Contains(k))
            {
                if (v.ValueKind != JsonValueKind.String || !(Regex.IsMatch(v.GetString()!, "^#[0-9a-fA-F]{6}$") || (k == "accentColor" && v.GetString() == "system")))
                    p.Add(string.Format(Strings.ThemeBadColor, k));
            }
            else if (Numbers.TryGetValue(k, out var range))
            {
                if (v.ValueKind != JsonValueKind.Number || v.GetDouble() < range.Min || v.GetDouble() > range.Max)
                    p.Add(string.Format(Strings.ThemeBadNumber, k, N(range.Min), N(range.Max)));
            }
            else if (k == "style")
            {
                if (v.ValueKind != JsonValueKind.String || !Styles.Contains(v.GetString())) p.Add(string.Format(Strings.ThemeBadValue, k, string.Join(Strings.ListSep, Styles)));
            }
            else if (like.ValueKind is JsonValueKind.True or JsonValueKind.False)
            {
                if (v.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) p.Add(string.Format(Strings.ThemeBadValue, k, "true" + Strings.ListSep + "false"));
            }
            else if (v.ValueKind != like.ValueKind) p.Add(string.Format(Strings.ThemeBadValue, k, "\"…\""));
        }
        var missing = Colors.Where(k => !t.Appearance.ContainsKey(k)).ToList();
        if (missing.Count > 0) p.Add(string.Format(Strings.ThemeMissingColors, string.Join(Strings.ListSep, missing)));
    }

    static IEnumerable<string> CssFiles(string dir) =>
        Directory.EnumerateFiles(dir, "*.css", SearchOption.AllDirectories).OrderBy(f => f, StringComparer.OrdinalIgnoreCase);

    static void CheckCss(string dir, string file, List<string> p)
    {
        string rel = Path.GetRelativePath(dir, file).Replace('\\', '/');
        string css = Uncomment(File.ReadAllText(file));
        if (!Balanced(css)) p.Add(string.Format(Strings.ThemeBraces, rel));
        Links(dir, file, rel, css, p);
        if (Regex.IsMatch(css, @"animation(-iteration-count)?\s*:[^;}]*\binfinite\b", RegexOptions.IgnoreCase)) p.Add(string.Format(Strings.ThemeEndless, rel));
    }

    /// Nothing from the web, and what it names is in the theme (the market's rule too). data:
    /// addresses go first: an SVG inside one may hold url(#…) of its own.
    static void Links(string dir, string file, string rel, string css, List<string> p)
    {
        css = Regex.Replace(css, @"url\(\s*([""'])data:.*?\1\s*\)", "url()", RegexOptions.IgnoreCase | RegexOptions.Singleline);
        css = Regex.Replace(css, @"url\(\s*data:[^)]*\)", "url()", RegexOptions.IgnoreCase);
        foreach (Match m in Regex.Matches(css, @"url\(\s*(['""]?)\s*([^'"")]*?)\s*\1\s*\)|@import\s+['""]([^'""]+)['""]", RegexOptions.IgnoreCase))
        {
            string to = m.Groups[3].Success ? m.Groups[3].Value : m.Groups[2].Value;
            if (to.Length == 0 || to.StartsWith('#')) continue;
            if (Regex.IsMatch(to, @"^([a-z][a-z0-9+.-]*:|//)", RegexOptions.IgnoreCase)) { p.Add(string.Format(Strings.ThemeOutside, rel, to.Length > 80 ? to[..80] + "…" : to)); continue; }
            string full;
            try { full = Path.GetFullPath(Path.Combine(Path.GetDirectoryName(file)!, Uri.UnescapeDataString(to.Split('?', '#')[0]))); }
            catch (Exception ex) when (ex is ArgumentException or NotSupportedException or PathTooLongException) { full = ""; }
            if (!full.StartsWith(Path.GetFullPath(dir) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
                p.Add(string.Format(Strings.ThemeNoFile, rel, to));
        }
    }

    static void CheckVars(Folder f, List<string> p)
    {
        foreach (var name in f.Vars.Keys)
            if (Reserved.TryGetValue(name, out var key))
                p.Add(string.Format(Strings.ThemeReserved, "theme.css", name, key != null ? string.Format(Strings.ThemeReservedJson, key) : ""));
        if (f.Info == null) return;

        if (f.Light)
        {
            var missing = Lines.Where(v => !f.Vars.ContainsKey(v)).ToList();
            if (missing.Count > 0) p.Add(string.Format(Strings.ThemeLightMissing, string.Join(Strings.ListSep, missing)));
        }
        var hidden = new[] { "--w-rule", "--w-track" }.Where(v => f.Color(v) is { } c && Hidden(c, f.Card)).ToList();
        if (hidden.Count > 0) p.Add(string.Format(Strings.ThemeLinesHidden, string.Join(Strings.ListSep, hidden)));
        string scheme = f.Vars.TryGetValue("color-scheme", out var s) ? s : "dark", want = f.Light ? "light" : "dark", other = f.Light ? "dark" : "light";
        if (!Regex.IsMatch(scheme, $@"\b{want}\b") || Regex.IsMatch(scheme, $@"\b{other}\b"))
            p.Add(string.Format(Strings.ThemeScheme, f.Light ? Strings.ThemeSchemeLight : Strings.ThemeSchemeDark, want));

        void Pair(string what, Rgba ink, Rgba on, double least)
        {
            double c = Contrast(Over(ink, on), on);
            // what rounds to the least is let through
            if (c < least - 0.05) p.Add(string.Format(Strings.ThemeLowContrast, what, c.ToString("0.0", CultureInfo.InvariantCulture), N(least)));
        }
        Pair(Strings.ThemePairText, f.Ink, f.Card, 4.5);
        if (f.Color("--w-fg-muted") is { } muted) Pair(Strings.ThemePairMuted, muted, f.Card, 3);
        Pair(Strings.ThemePairAccent, f.Accent, f.Card, 2);
        Pair(Strings.ThemePairOnAccent, f.Vars.ContainsKey("--w-on-accent") ? f.Color("--w-on-accent") ?? Best(f.Accent) : new Rgba(0x0b, 0x0d, 0x10, 1), f.Accent, 3);

        double op = f.Number("backgroundOpacity");
        if (f.Text("style") == "transparent" && op < ClearCard && (!f.Vars.TryGetValue("--w-text-shadow", out var ts) || ts == "none"))
            p.Add(string.Format(Strings.ThemeClearCard, N(op)));
        if (f.Text("style") == "transparent" && f.Flag("shadow") && f.Vars.TryGetValue("--w-shadow", out var shadow) && Reach(shadow) is { } reach && reach > Appearance.ShadowMarginDip)
            p.Add(string.Format(Strings.ThemeShadowCut, N(reach)));
    }

    // ───────────────────────── the market ─────────────────────────

    static readonly HashSet<string> Allowed = new(StringComparer.OrdinalIgnoreCase)
        { ".json", ".css", ".woff2", ".woff", ".ttf", ".otf", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".svg", ".txt", ".md", "" };
    const int MaxFiles = 200;

    /// As the market looks at it (market/scripts/lib.mjs, checkTheme). id: what it will be there.
    public static MarketRules.Result Market(string dir, string id)
    {
        var refused = new List<string>();
        var asked = new List<string>();
        var f = Folder.Read(dir);
        if (f.Info is not { } t) return new(new() { f.Problem! }, asked);
        if (!Themes.ValidId(id) || !id.Contains('.') || Regex.IsMatch(id, @"^(fullwidget|deskwidgets|user|my)\.")) refused.Add(Strings.MarketThemeId);
        if (!Regex.IsMatch(t.Version ?? "", @"^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$")) refused.Add(Strings.MarketRuleVersion);
        if (string.IsNullOrWhiteSpace(Core.Text.Pick(t.Description))) asked.Add(Strings.MarketRuleDescription);
        var files = Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories).Select(x => Path.GetRelativePath(dir, x).Replace('\\', '/')).ToList();
        if (files.Count > MaxFiles) refused.Add(string.Format(Strings.MarketRuleFiles, files.Count, MaxFiles));
        long total = files.Sum(x => new FileInfo(Path.Combine(dir, x)).Length);
        if (total > ThemePackages.MaxBytes) refused.Add(string.Format(Strings.MarketThemeSize, (total / 1048576.0).ToString("0.0", CultureInfo.InvariantCulture)));
        foreach (var x in files) if (!Allowed.Contains(Path.GetExtension(x))) refused.Add(string.Format(Strings.MarketThemeFileKind, x));
        if (files.Any(x => Regex.IsMatch(x, @"\.(woff2?|ttf|otf)$", RegexOptions.IgnoreCase)) && !files.Any(x => Regex.IsMatch(x, @"(^|/)(OFL|LICEN[CS]E)[^/]*$", RegexOptions.IgnoreCase)))
            refused.Add(Strings.MarketThemeFont);
        foreach (var file in CssFiles(dir))
        {
            string rel = Path.GetRelativePath(dir, file).Replace('\\', '/'), css = Uncomment(File.ReadAllText(file));
            Links(dir, file, rel, css, refused);
            foreach (Match m in Regex.Matches(css, @"content\s*:\s*([^;}]+)", RegexOptions.IgnoreCase))
                if (!Regex.IsMatch(m.Groups[1].Value.Trim(), @"^(""""|''|none|normal)(\s*!important)?$", RegexOptions.IgnoreCase)) { asked.Add(string.Format(Strings.MarketThemeContent, rel)); break; }
        }
        // what the workshop's own check finds is worth a look before others see it
        asked.AddRange(Check(dir).Where(x => !refused.Contains(x)));
        return new(refused.Distinct().ToList(), asked.Distinct().ToList());
    }

    // ───────────────────────── one value changed in the 樣式 panel ─────────────────────────

    /// The parts a theme shapes besides its variables: the panel's name for each, and its selector.
    public static readonly Dictionary<string, string> Shapes = new() { ["check"] = ".w-check", ["button"] = ".w-btn", ["input"] = ".w-input", ["bar"] = ".w-bar" };

    /// What the panel may set in :root.
    static readonly HashSet<string> Settable = new(Lines)
    {
        "--w-fg-muted", "--w-fg-faint", "--w-on-accent", "--w-warn", "--w-danger", "--w-text-shadow", "--w-font-fallback", "--w-font-title", "--w-font-num",
        "--w-font-display", "--w-num-weight", "--w-display-weight", "--w-display-tracking", "--w-shadow",
    };

    /// theme.json and theme.css with one value changed: an appearance value, a variable, or a
    /// part's corners ("shape.check"). Colours that belong together stay readable: a card that
    /// turns light (or dark) gets the lines, the quiet text and the colour-scheme of one, and text
    /// on the accent colour turns dark or light with it. Throws ArgumentException when it can't be.
    public static Dictionary<string, string> Set(string dir, string key, JsonElement value)
    {
        string jsonFile = Path.Combine(dir, "theme.json"), cssFile = Path.Combine(dir, "theme.css");
        string json = File.Exists(jsonFile) ? File.ReadAllText(jsonFile) : "{}", css = File.Exists(cssFile) ? File.ReadAllText(cssFile) : "";
        ManifestText.Check(json);
        var before = Folder.Read(dir);
        string text = value.ValueKind == JsonValueKind.String ? value.GetString()!.Trim() : "";
        if (key is "name" or "description")
        {
            if (key == "name" && text.Length == 0) throw new ArgumentException(Strings.ThemeNameEmpty);
            int max = key == "name" ? 40 : 200;
            return new() { ["theme.json"] = ManifestText.SetString(json, key, text.Length > max ? text[..max] : text) };
        }
        if (key == "shadowKind")
        {
            if (text != "none" && !Shadows.ContainsKey(text)) throw new ArgumentException(key);
            json = ManifestText.SetIn(json, "appearance", "shadow", text != "none");
            return new() { ["theme.json"] = json, ["theme.css"] = text == "none" ? css : SetVar(css, "--w-shadow", Shadows[text]) };
        }
        if (Appearance.Defaults.TryGetValue(key, out var like))
        {
            object v;
            if (Colors.Contains(key)) v = Regex.IsMatch(text, "^#[0-9a-fA-F]{6}$") ? text.ToLowerInvariant() : throw new ArgumentException(string.Format(Strings.ThemeBadColor, key));
            else if (Numbers.TryGetValue(key, out var range)) v = value.ValueKind == JsonValueKind.Number ? Math.Round(Math.Clamp(value.GetDouble(), range.Min, range.Max), 3) : throw new ArgumentException(key);
            else if (key == "style") v = Styles.Contains(text) ? text : throw new ArgumentException(key);
            else if (like.ValueKind is JsonValueKind.True or JsonValueKind.False) v = value.ValueKind == JsonValueKind.True;
            else v = text.Length > 80 ? text[..80] : text;
            json = ManifestText.SetIn(json, "appearance", key, v);
            if (Colors.Contains(key)) css = Follow(before, key, (string)v, css);
            return new() { ["theme.json"] = json, ["theme.css"] = css };
        }
        if (key.StartsWith("shape.", StringComparison.Ordinal) && Shapes.TryGetValue(key["shape.".Length..], out var part))
        {
            if (!Regex.IsMatch(text, @"^\d{1,2}(px|%)$")) throw new ArgumentException(key);
            return new() { ["theme.css"] = CssEdit.Set(css, part, "border-radius", text) };
        }
        if (!Settable.Contains(key)) throw new ArgumentException(key);
        return new() { ["theme.css"] = SetVar(css, key, text.Length == 0 ? null : text.Length > 400 ? throw new ArgumentException(key) : text) };
    }

    /// The panel's shadows; both fade out before the window ends (ThemeTests).
    public static readonly Dictionary<string, string> Shadows = new()
    {
        ["soft"] = "0 calc(1px / var(--w-size-scale)) calc(3px / var(--w-size-scale)) rgba(0, 0, 0, 0.14), 0 calc(3px / var(--w-size-scale)) calc(10px / var(--w-size-scale)) rgba(0, 0, 0, 0.16)",
        ["strong"] = "0 calc(2px / var(--w-size-scale)) calc(4px / var(--w-size-scale)) rgba(0, 0, 0, 0.26), 0 calc(4px / var(--w-size-scale)) calc(14px / var(--w-size-scale)) rgba(0, 0, 0, 0.34)",
    };

    static string SetVar(string css, string name, string? value) => CssEdit.Set(css, ":root", name, value);

    static string Follow(Folder before, string key, string color, string css)
    {
        var (r, g, b) = Appearance.ParseColor(color)!.Value;
        var now = new Rgba(r, g, b, 1);
        Rgba card = key == "background" ? now : before.Card, ink = key == "textColor" ? now : before.Ink, accent = key == "accentColor" ? now : before.Accent;
        if (key != "accentColor")
        {
            bool light = Luminance(card) > Luminance(ink), turned = light != before.Light;
            if (turned) css = SetVar(css, "color-scheme", light ? "light" : "dark");
            // what can't be seen on the card now, whichever of the two colours was changed first: the card
            // and its text are two changes, and in between both are dark or both light
            foreach (var (name, alpha) in new[] { ("--w-border", 0.12), ("--w-rule", 0.13), ("--w-track", 0.14), ("--w-control-bg", 0.05), ("--w-hover", 0.07) })
                if (before.Color(name) is { } line ? Hidden(line, card) : light && !before.Vars.ContainsKey(name)) css = SetVar(css, name, Css(ink with { A = alpha }));
            if (turned || before.Color("--w-fg-faint") is { } faint && Contrast(Over(faint, card), card) < 1.3) css = SetVar(css, "--w-fg-faint", Css(Mix(ink, card, 0.3)));
            foreach (var (name, dark, bright) in new[] { ("--w-warn", "#8a5a00", "#ffc56b"), ("--w-danger", "#b3261e", "#ff8a7a") })
                if (before.Color(name) is { } c ? Contrast(Over(c, card), card) < 3 : turned) css = SetVar(css, name, light ? dark : bright);
            if (turned || before.Color("--w-fg-muted") is not { } muted || Contrast(Over(muted, card), card) < 3) css = SetVar(css, "--w-fg-muted", Css(Mix(ink, card, 0.7)));
        }
        if (Contrast(before.Color("--w-on-accent") is { } on ? Over(on, accent) : new Rgba(0x0b, 0x0d, 0x10, 1), accent) < 3) css = SetVar(css, "--w-on-accent", Css(Best(accent)));
        return css;
    }

    /// A line or a fill that can't be told from the card it's on. One left clear on purpose isn't meant to be seen.
    static bool Hidden(Rgba line, Rgba card) => line.A > 0.005 && Contrast(Over(line, card), card) < 1.04;

    static Rgba Best(Rgba on) => Contrast(new(255, 255, 255, 1), on) >= Contrast(new(16, 18, 22, 1), on) ? new(255, 255, 255, 1) : new(16, 18, 22, 1);
    static Rgba Mix(Rgba a, Rgba b, double k) => new(a.R * k + b.R * (1 - k), a.G * k + b.G * (1 - k), a.B * k + b.B * (1 - k), 1);

    // ───────────────────────── reading CSS ─────────────────────────

    static string N(double v) => v.ToString("0.##", CultureInfo.InvariantCulture);

    /// Without comments; what a string holds stays (a /* in one isn't a comment).
    static string Uncomment(string css) =>
        Regex.Replace(css, @"(""(?:[^""\\\n]|\\.)*""|'(?:[^'\\\n]|\\.)*')|/\*.*?(\*/|$)", m => m.Groups[1].Success ? m.Value : " ", RegexOptions.Singleline);

    static string Unquoted(string css) => Regex.Replace(css, @"""(?:[^""\\\n]|\\.)*""|'(?:[^'\\\n]|\\.)*'", m => new string('_', m.Length), RegexOptions.Singleline);

    static bool Balanced(string css)
    {
        int depth = 0;
        foreach (char c in Unquoted(css))
            if (c == '{') depth++;
            else if (c == '}' && --depth < 0) return false;
        return depth == 0;
    }

    /// What :root (or html) sets, over all its top-level rules, the later one winning.
    public static Dictionary<string, string> RootVars(string css)
    {
        var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        css = Uncomment(css);
        string bare = Unquoted(css);
        int i = 0, from = 0;
        while (i < bare.Length)
        {
            char c = bare[i];
            if (c == ';') { from = ++i; continue; }
            if (c != '{') { i++; continue; }
            int depth = 1, j = i + 1;
            while (j < bare.Length && depth > 0) { if (bare[j] == '{') depth++; else if (bare[j] == '}') depth--; j++; }
            int end = depth == 0 ? j - 1 : j;
            if (bare[from..i].Split(',').Any(s => s.Trim() is ":root" or "html"))
            {
                int paren = 0, start = i + 1;
                for (int k = i + 1; k <= end; k++)
                {
                    char x = k < end ? bare[k] : ';';
                    if (x == '(') paren++;
                    else if (x == ')') paren--;
                    else if (x == ';' && (paren <= 0 || k == end))
                    {
                        int colon = bare.IndexOf(':', start, k - start);
                        if (colon > 0)
                        {
                            string name = css[start..colon].Trim().ToLowerInvariant(), value = Regex.Replace(css[(colon + 1)..k], @"\s+", " ").Trim();
                            if (Regex.IsMatch(name, "^-{0,2}[a-z][a-z0-9-]*$") && value.Length > 0) d[name] = Regex.Replace(value, @"\s*!important$", "");
                        }
                        start = k + 1;
                    }
                }
            }
            i = from = j;
        }
        return d;
    }

    /// How far out of the card a shadow reaches, in px, or null when it isn't written in px.
    /// Lengths divided by the widget's zoom count as they are (base.css).
    static double? Reach(string shadow)
    {
        shadow = Regex.Replace(shadow, @"calc\(\s*(-?[\d.]+)px\s*/\s*var\(--w-size-scale(?:\s*,[^)]*)?\)\s*\)", "${1}px");
        double most = 0;
        int depth = 0, from = 0;
        for (int i = 0; i <= shadow.Length; i++)
        {
            char c = i < shadow.Length ? shadow[i] : ',';
            if (c == '(') depth++;
            else if (c == ')') depth--;
            else if (c == ',' && (depth == 0 || i == shadow.Length))
            {
                string layer = shadow[from..i];
                from = i + 1;
                if (Regex.IsMatch(layer, @"\binset\b|^\s*none\s*$")) continue;
                // the colour goes, the lengths stay
                string rest = Regex.Replace(layer, @"[a-z-]+\((?:[^()]|\([^()]*\))*\)|#[0-9a-f]+", " ", RegexOptions.IgnoreCase);
                var n = Regex.Matches(rest, @"(?<![\w.#-])(-?(?:\d+\.?\d*|\.\d+))(px)?(?![\w%.])").Select(m => double.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture)).ToList();
                if (n.Count < 2) return null;
                most = Math.Max(most, Math.Max(Math.Abs(n[0]), Math.Abs(n[1])) + (n.Count > 2 ? n[2] : 0) + (n.Count > 3 ? n[3] : 0));
            }
        }
        return most;
    }

    /// A colour written as CSS: #hex, rgb(), hsl(), a name or two, var() of the theme's own, and
    /// color-mix(in srgb, …). Null for the rest: what can't be worked out isn't judged.
    static Rgba? ColorOf(string s, Folder f, int deep = 0)
    {
        s = s.Trim();
        if (deep > 6) return null;
        if (Regex.Match(s, "^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$", RegexOptions.IgnoreCase) is { Success: true } h)
        {
            string x = h.Groups[1].Value;
            if (x.Length < 6) x = string.Concat(x.Select(c => $"{c}{c}"));
            int At(int i) => Convert.ToInt32(x.Substring(i, 2), 16);
            return new Rgba(At(0), At(2), At(4), x.Length == 8 ? At(6) / 255.0 : 1);
        }
        switch (s.ToLowerInvariant())
        {
            case "white": return new(255, 255, 255, 1);
            case "black": return new(0, 0, 0, 1);
            case "transparent": return new(0, 0, 0, 0);
            case "currentcolor": return f.Ink;
        }
        int open = s.IndexOf('(');
        if (open < 0 || !s.EndsWith(')')) return null;
        string fn = s[..open].ToLowerInvariant(), inner = s[(open + 1)..^1];
        if (fn == "var")
        {
            var parts = Args(inner);
            string name = parts[0].Trim();
            return name switch
            {
                "--w-fg" => f.Ink,
                "--w-accent" => f.Accent,
                "--w-bg" or "--w-bg-solid" => f.Card,
                _ => f.Vars.TryGetValue(name, out var v) ? ColorOf(v, f, deep + 1) : parts.Count > 1 ? ColorOf(string.Join(",", parts.Skip(1)), f, deep + 1) : null,
            };
        }
        if (fn is "rgb" or "rgba" or "hsl" or "hsla")
        {
            var n = Regex.Split(inner.Trim(), @"[\s,/]+").Where(x => x.Length > 0).ToList();
            if (n.Count is not (3 or 4)) return null;
            double? Read(string x, double whole)
            {
                bool pc = x.EndsWith('%');
                return double.TryParse(x.TrimEnd('%').Replace("deg", ""), NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? (pc ? v / 100 * whole : v) : null;
            }
            double? a = n.Count == 4 ? Read(n[3], 1) : 1;
            if (fn.StartsWith("rgb"))
                return Read(n[0], 255) is { } r && Read(n[1], 255) is { } g && Read(n[2], 255) is { } b && a is { } ra ? new Rgba(r, g, b, ra) : null;
            if (Read(n[0], 360) is not { } hue || Read(n[1], 1) is not { } sat || Read(n[2], 1) is not { } li || a is not { } ha) return null;
            hue = ((hue % 360) + 360) % 360;
            double k = sat * Math.Min(li, 1 - li);
            double At(double m) { double q = (m + hue / 30) % 12; return 255 * (li - k * Math.Max(-1, Math.Min(Math.Min(q - 3, 9 - q), 1))); }
            return new Rgba(At(0), At(8), At(4), ha);
        }
        if (fn == "color-mix")
        {
            var parts = Args(inner);
            if (parts.Count != 3 || !parts[0].Trim().StartsWith("in srgb", StringComparison.OrdinalIgnoreCase)) return null;
            (Rgba? C, double? P) Side(string x)
            {
                var m = Regex.Match(x.Trim(), @"^(.*?)\s+([\d.]+)%$");
                return m.Success ? (ColorOf(m.Groups[1].Value, f, deep + 1), double.Parse(m.Groups[2].Value, CultureInfo.InvariantCulture) / 100) : (ColorOf(x, f, deep + 1), null);
            }
            var (ca, pa) = Side(parts[1]);
            var (cb, pb) = Side(parts[2]);
            if (ca is not { } x1 || cb is not { } x2) return null;
            double w = pa ?? (pb != null ? 1 - pb.Value : 0.5), al = x1.A * w + x2.A * (1 - w);
            double Ch(double u, double v) => al == 0 ? 0 : (u * x1.A * w + v * x2.A * (1 - w)) / al;
            return new Rgba(Ch(x1.R, x2.R), Ch(x1.G, x2.G), Ch(x1.B, x2.B), al);
        }
        return null;
    }

    static List<string> Args(string s)
    {
        var list = new List<string>();
        int depth = 0, from = 0;
        for (int i = 0; i < s.Length; i++)
            if (s[i] == '(') depth++;
            else if (s[i] == ')') depth--;
            else if (s[i] == ',' && depth == 0) { list.Add(s[from..i]); from = i + 1; }
        list.Add(s[from..]);
        return list;
    }

    static Rgba Over(Rgba c, Rgba on) => c.A >= 1 ? c : new(c.R * c.A + on.R * (1 - c.A), c.G * c.A + on.G * (1 - c.A), c.B * c.A + on.B * (1 - c.A), 1);

    static double Luminance(Rgba c)
    {
        static double L(double v) { v = Math.Clamp(v / 255, 0, 1); return v <= 0.04045 ? v / 12.92 : Math.Pow((v + 0.055) / 1.055, 2.4); }
        return 0.2126 * L(c.R) + 0.7152 * L(c.G) + 0.0722 * L(c.B);
    }

    /// WCAG's contrast, 1 to 21.
    static double Contrast(Rgba a, Rgba b)
    {
        double x = Luminance(a), y = Luminance(b);
        return (Math.Max(x, y) + 0.05) / (Math.Min(x, y) + 0.05);
    }

    public static string Css(Rgba c)
    {
        int R(double v) => (int)Math.Round(Math.Clamp(v, 0, 255));
        return c.A >= 0.9995 ? $"#{R(c.R):x2}{R(c.G):x2}{R(c.B):x2}" : $"rgba({R(c.R)}, {R(c.G)}, {R(c.B)}, {N(c.A)})";
    }
}
