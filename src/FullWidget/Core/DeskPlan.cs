using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace FullWidget.Core;

/// A widget the AI may put on a desk (stage 5): one that is installed, or one on the FullWidget
/// market (installed when the desk is applied, like a desk's).
sealed class PlanEntry
{
    public string Id { get; init; } = "";
    public string Name { get; init; } = "";
    public string About { get; init; } = "";
    public SizeSpec Size { get; init; } = new();
    public List<SettingSpec> Settings { get; init; } = new();
    public bool Installed { get; init; }
}

/// What the AI answered for "one sentence, a whole desk": a name, a theme and its tweaks, which
/// widgets go in which ninth of the screen and how big (or, from a model that saw the screen, the
/// box each goes in), and the widgets it wanted but that don't exist. Kept to what can be used
/// (DeskPlans.Parse); FullWidget lays it out (PlanLayout).
sealed class DeskPlan
{
    public string Name { get; set; } = "";
    public string? Note { get; set; }
    /// A theme id, or null to keep the user's.
    public string? Theme { get; set; }
    /// Tweaks on top of the theme (accentColor, fontScale…), as the theme editor's.
    public Dictionary<string, JsonElement> Look { get; set; } = new();
    public List<PlanWidget> Widgets { get; set; } = new();
    public List<PlanMissing> Missing { get; set; } = new();
    /// Ninths the picture's subject is in, from a model that saw the wallpaper.
    public List<string> Avoid { get; set; } = new();
    /// What was taken out of the answer, to tell the user.
    [JsonIgnore] public List<string> Dropped { get; } = new();
}

sealed class PlanWidget
{
    public string Id { get; set; } = "";
    /// One of DeskPlans.Regions, or null to let FullWidget pick.
    public string? Region { get; set; }
    /// "s", "m" or "l".
    public string Size { get; set; } = "m";
    /// Where a model that saw the screen put it: x, y, width and height in percent of the work area.
    public double[]? Box { get; set; }
    /// Where it is (in the same percent) once laid out, for the AI to hear with the plan.
    [JsonIgnore] public double[]? Placed { get; set; }
    public Dictionary<string, JsonElement>? Settings { get; set; }
}

sealed class PlanMissing
{
    /// The widget the user would want, in a sentence (for the AI workshop).
    public string What { get; set; } = "";
    public string? Region { get; set; }
    public string Size { get; set; } = "m";
    public double[]? Box { get; set; }
    /// Which one it is, for the workshop to say a widget was made for it.
    [JsonIgnore] public string Key { get; set; } = Guid.NewGuid().ToString("N")[..8];
    /// Sent to the workshop, and the widget made there (put on the desk in the AI's place).
    [JsonIgnore] public bool Sent { get; set; }
    [JsonIgnore] public string? Made { get; set; }
}

static class DeskPlans
{
    /// The ninths of the work area, row by row (WallLooks.NinthOf gives the index).
    public static readonly string[] Regions = { "top-left", "top", "top-right", "left", "center", "right", "bottom-left", "bottom", "bottom-right" };
    public const int MaxWidgets = 16;
    public const int MaxMissing = 6;
    /// Two of a widget at most (two clocks for two time zones), and only set up differently.
    public const int MaxSame = 2;

    static bool SameSettings(Dictionary<string, JsonElement>? a, Dictionary<string, JsonElement>? b) =>
        (a?.Count ?? 0) == (b?.Count ?? 0) && (a ?? new()).All(kv => b != null && b.TryGetValue(kv.Key, out var v) && v.GetRawText() == kv.Value.GetRawText());

    /// The tweaks the AI may make, and how each is checked.
    static readonly string[] LookKeys = { "accentColor", "background", "textColor", "backgroundOpacity", "fontScale", "radius", "padding", "style", "shadow" };

    static readonly Regex Hex = new("^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$");
    static readonly Regex CssColor = new(@"^(#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|(rgb|rgba|hsl|hsla)\(\s*[-\d.%\s,/]+\)|var\(--w-[a-z-]+\))$");

    // ───────────────────────── reading an answer ─────────────────────────

    /// The JSON object in an answer: a ```json block, or the first {…} in it.
    public static string? JsonIn(string reply)
    {
        if (reply.Length > 400_000) reply = reply[..400_000];
        var fence = Regex.Match(reply, @"```(?:json|JSON)?\s*\r?\n(\{.*?\})\s*```", RegexOptions.Singleline, TimeSpan.FromSeconds(2));
        if (fence.Success) return fence.Groups[1].Value;
        // from the first few braces only: an answer of nothing but braces would take ages otherwise
        int start = reply.IndexOf('{');
        for (int tries = 0; start >= 0 && tries < 8; tries++)
        {
            int depth = 0;
            bool inString = false, escaped = false;
            for (int i = start; i < reply.Length; i++)
            {
                char c = reply[i];
                if (inString)
                {
                    if (escaped) escaped = false;
                    else if (c == '\\') escaped = true;
                    else if (c == '"') inString = false;
                    continue;
                }
                if (c == '"') inString = true;
                else if (c == '{') depth++;
                else if (c == '}' && --depth == 0) return reply[start..(i + 1)];
            }
            start = reply.IndexOf('{', start + 1);
        }
        return null;
    }

    /// The plan in an answer, kept to the widgets, settings, themes and tweaks that exist (the rest
    /// is in Dropped); null with the reason when there's no plan in it at all.
    public static DeskPlan? Parse(string reply, Func<string, PlanEntry?> widget, Func<string, bool> theme, string fallbackName, out string? problem)
    {
        problem = null;
        JsonElement root;
        try
        {
            var json = JsonIn(reply);
            if (json == null) { problem = "no JSON object in the answer"; return null; }
            root = JsonDocument.Parse(json, new JsonDocumentOptions { AllowTrailingCommas = true, CommentHandling = JsonCommentHandling.Skip, MaxDepth = 16 }).RootElement.Clone();
        }
        catch (JsonException ex) { problem = "the JSON doesn't parse: " + ex.Message.Split(" Path:")[0]; return null; }
        catch (RegexMatchTimeoutException) { problem = "no JSON object in the answer"; return null; }
        if (root.ValueKind != JsonValueKind.Object) { problem = "the answer isn't a JSON object"; return null; }

        var plan = new DeskPlan
        {
            Name = Short(Str(root, "name"), 40) ?? fallbackName,
            Note = Short(Str(root, "note"), 400),
        };
        if (Str(root, "theme") is { } th)
        {
            if (theme(th.Trim())) plan.Theme = th.Trim();
            else plan.Dropped.Add($"theme {Short(th, 40)}");
        }
        if (Prop(root, "look") is { ValueKind: JsonValueKind.Object } look)
            foreach (var p in look.EnumerateObject())
            {
                if (CleanLook(p.Name, p.Value) is { } v) plan.Look[p.Name] = v;
                else plan.Dropped.Add($"look.{Short(p.Name, 30)}");
            }
        // the accent alone, the way some models put it
        if (!plan.Look.ContainsKey("accentColor") && Str(root, "accent") is { } accent && CleanLook("accentColor", Json.Element(accent)) is { } a)
            plan.Look["accentColor"] = a;

        if (Prop(root, "widgets") is { ValueKind: JsonValueKind.Array } ws)
            foreach (var x in ws.EnumerateArray())
            {
                if (x.ValueKind != JsonValueKind.Object) continue;
                var id = (Str(x, "id") ?? Str(x, "widget") ?? "").Trim();
                if (id.Length == 0) continue;
                var e = widget(Catalog.Migrate(id.ToLowerInvariant()));
                if (e == null) { plan.Dropped.Add(Short(id, 64)!); continue; }
                if (plan.Widgets.Count >= MaxWidgets || plan.Widgets.Count(w => w.Id == e.Id) >= MaxSame) { plan.Dropped.Add(e.Name); continue; }
                var pw = new PlanWidget { Id = e.Id, Region = RegionOf(Str(x, "region") ?? Str(x, "area") ?? Str(x, "position")), Size = SizeOf(Str(x, "size")), Box = BoxOf(Prop(x, "box")) };
                if (Prop(x, "settings") is { ValueKind: JsonValueKind.Object } s)
                {
                    // a key given twice: the last one counts, as in JavaScript
                    var given = new Dictionary<string, JsonElement>();
                    foreach (var p in s.EnumerateObject().Take(64)) given[p.Name] = p.Value.Clone();
                    var kept = CleanSettings(e.Settings, given, out var bad);
                    foreach (var k in bad) plan.Dropped.Add($"{e.Name}: {Short(k, 40)}");
                    pw.Settings = kept.Count > 0 ? kept : null;
                }
                // the same widget set up the same way again adds nothing
                if (plan.Widgets.Any(w => w.Id == pw.Id && SameSettings(w.Settings, pw.Settings))) { plan.Dropped.Add(e.Name); continue; }
                plan.Widgets.Add(pw);
            }

        if (Prop(root, "missing") is { ValueKind: JsonValueKind.Array } ms)
            foreach (var x in ms.EnumerateArray())
            {
                if (plan.Missing.Count >= MaxMissing) break;
                string? what = x.ValueKind == JsonValueKind.String ? x.GetString() : x.ValueKind == JsonValueKind.Object ? Str(x, "what") ?? Str(x, "description") : null;
                if (Short(what, 300) is not { } w) continue;
                bool o = x.ValueKind == JsonValueKind.Object;
                plan.Missing.Add(new PlanMissing { What = w, Region = o ? RegionOf(Str(x, "region")) : null, Size = o ? SizeOf(Str(x, "size")) : "m", Box = o ? BoxOf(Prop(x, "box")) : null });
            }

        if (Prop(root, "avoid") is { ValueKind: JsonValueKind.Array } av)
            plan.Avoid = av.EnumerateArray().Select(v => v.ValueKind == JsonValueKind.String ? RegionOf(v.GetString()) : null).OfType<string>().Distinct().ToList();

        if (plan.Widgets.Count == 0 && plan.Missing.Count == 0)
        {
            problem = plan.Dropped.Count > 0 ? "none of the widgets exist: " + string.Join(", ", plan.Dropped.Take(8)) : "no widgets in the answer";
            return null;
        }
        return plan;
    }

    /// The settings a widget has, each of its type: the rest left out (the widget then uses its
    /// default). A choice may also be given by its label; numbers are kept within their range.
    public static Dictionary<string, JsonElement> CleanSettings(IReadOnlyList<SettingSpec> specs, Dictionary<string, JsonElement>? given, out List<string> dropped)
    {
        var kept = new Dictionary<string, JsonElement>();
        dropped = new List<string>();
        foreach (var (key, v) in given ?? new())
        {
            var spec = specs.FirstOrDefault(s => s.Key == key);
            var ok = spec == null ? null : Value(spec, v);
            if (ok is { } value) kept[key] = value;
            else dropped.Add(key);
        }
        return kept;
    }

    static JsonElement? Value(SettingSpec s, JsonElement v)
    {
        switch (s.Type)
        {
            case "toggle":
                if (v.ValueKind is JsonValueKind.True or JsonValueKind.False) return v.Clone();
                if (v.ValueKind == JsonValueKind.String && bool.TryParse(v.GetString(), out var b)) return Json.Element(b);
                return null;
            case "number":
            case "slider":
            {
                double n;
                if (v.ValueKind == JsonValueKind.Number) n = v.GetDouble();
                else if (v.ValueKind != JsonValueKind.String || !double.TryParse(v.GetString(), NumberStyles.Float, CultureInfo.InvariantCulture, out n)) return null;
                if (!double.IsFinite(n)) return null;
                if (s.Min is { } min) n = Math.Max(min, n);
                if (s.Max is { } max) n = Math.Min(max, n);
                return Json.Element(n);
            }
            case "select":
            {
                if (s.Options is not { Count: > 0 } opts) return null;
                foreach (var o in opts)
                    if (Same(o.Value, v)) return o.Value.Clone();
                // the label instead of the value ("24 小時制")
                if (v.ValueKind == JsonValueKind.String)
                    foreach (var o in opts)
                        if (Text.All(o.Label).Any(l => string.Equals(l.Trim(), v.GetString()!.Trim(), StringComparison.OrdinalIgnoreCase))) return o.Value.Clone();
                return null;
            }
            case "color":
                return v.ValueKind == JsonValueKind.String && CssColor.IsMatch(v.GetString()!.Trim()) ? Json.Element(v.GetString()!.Trim()) : null;
            case "file":
            case "folder":
                return null; // a path on someone's PC: never from an answer
            case "textarea":
                return v.ValueKind == JsonValueKind.String && v.GetString()!.Length <= 4000 ? v.Clone() : null;
            default: // text, font, and types a newer widget may have
                if (v.ValueKind == JsonValueKind.String) return v.GetString()!.Length <= 500 ? v.Clone() : null;
                if (v.ValueKind is JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False && s.Default is { } d && d.ValueKind == v.ValueKind) return v.Clone();
                return null;
        }
    }

    static bool Same(JsonElement a, JsonElement b)
    {
        if (a.ValueKind == JsonValueKind.Number && b.ValueKind == JsonValueKind.Number) return a.GetDouble() == b.GetDouble();
        if (a.ValueKind == JsonValueKind.String && b.ValueKind == JsonValueKind.String) return a.GetString() == b.GetString();
        // "24" for 24, "true" for true
        if (a.ValueKind is JsonValueKind.Number or JsonValueKind.True or JsonValueKind.False && b.ValueKind == JsonValueKind.String) return a.GetRawText() == b.GetString();
        return a.GetRawText() == b.GetRawText();
    }

    /// A tweak of the look, checked: colours as #rrggbb, numbers within what the theme editor allows.
    public static JsonElement? CleanLook(string key, JsonElement v)
    {
        if (!LookKeys.Contains(key)) return null;
        double? N(double min, double max) =>
            v.ValueKind == JsonValueKind.Number && double.IsFinite(v.GetDouble()) ? Math.Clamp(v.GetDouble(), min, max) : null;
        switch (key)
        {
            case "accentColor":
            case "background":
            case "textColor":
                if (v.ValueKind != JsonValueKind.String || !Hex.IsMatch(v.GetString()!.Trim())) return null;
                var h = v.GetString()!.Trim().ToLowerInvariant();
                return Json.Element(h.Length == 4 ? $"#{h[1]}{h[1]}{h[2]}{h[2]}{h[3]}{h[3]}" : h);
            case "backgroundOpacity": return N(0, 1) is { } o ? Json.Element(Math.Round(o, 2)) : null;
            case "fontScale": return N(0.8, 1.6) is { } f ? Json.Element(Math.Round(f, 2)) : null;
            case "radius": return N(0, 40) is { } r ? Json.Element(Math.Round(r)) : null;
            case "padding": return N(6, 28) is { } p ? Json.Element(Math.Round(p)) : null;
            case "style": return v.ValueKind == JsonValueKind.String && v.GetString() is "transparent" or "frosted" ? v.Clone() : null;
            case "shadow": return v.ValueKind is JsonValueKind.True or JsonValueKind.False ? v.Clone() : null;
            default: return null;
        }
    }

    /// A ninth from what an answer called it ("top-right", "middle-left", "右上"…), or null.
    public static string? RegionOf(string? s)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        var k = Regex.Replace(s.Trim().ToLowerInvariant(), @"[\s_]+", "-");
        k = k.Replace("upper", "top").Replace("lower", "bottom").Replace("centre", "center");
        if (Regions.Contains(k)) return k;
        bool top = k.Contains("top") || k.Contains('上'), bottom = k.Contains("bottom") || k.Contains('下');
        bool left = k.Contains("left") || k.Contains('左'), right = k.Contains("right") || k.Contains('右');
        bool middle = k.Contains("middle") || k.Contains("center") || k.Contains('中');
        if (!top && !bottom && !left && !right) return middle ? "center" : null;
        string row = top ? "top" : bottom ? "bottom" : "", col = left ? "left" : right ? "right" : "";
        return row.Length > 0 && col.Length > 0 ? $"{row}-{col}" : row.Length > 0 ? row : col;
    }

    /// A box as an answer gave it: [x, y, width, height] or {x, y, w, h}, in percent of the screen
    /// (fractions of 1 also do), kept on the screen; null when it isn't one.
    public static double[]? BoxOf(JsonElement? v)
    {
        static double? Num(JsonElement e) =>
            e.ValueKind == JsonValueKind.Number ? e.GetDouble()
            : e.ValueKind == JsonValueKind.String && double.TryParse(e.GetString()!.Trim().TrimEnd('%'), NumberStyles.Float, CultureInfo.InvariantCulture, out var d) ? d : null;
        double?[] n;
        if (v is { ValueKind: JsonValueKind.Array } a && a.GetArrayLength() == 4) n = a.EnumerateArray().Select(Num).ToArray();
        else if (v is { ValueKind: JsonValueKind.Object } o)
        {
            double? P(params string[] keys) => keys.Select(k => Prop(o, k)).FirstOrDefault(e => e != null) is { } e ? Num(e) : null;
            n = new[] { P("x", "left"), P("y", "top"), P("w", "width"), P("h", "height") };
        }
        else return null;
        if (n.Any(d => d is not { } x || !double.IsFinite(x))) return null;
        var b = n.Select(d => d!.Value).ToArray();
        if (b.All(d => d <= 1)) b = b.Select(d => d * 100).ToArray(); // fractions
        if (b[2] <= 0 || b[3] <= 0 || b[0] >= 100 || b[1] >= 100 || b[0] + b[2] <= 0 || b[1] + b[3] <= 0) return null;
        double w = Math.Min(b[2], 100), h = Math.Min(b[3], 100);
        return new[] { Math.Round(Math.Clamp(b[0], 0, 100 - w), 1), Math.Round(Math.Clamp(b[1], 0, 100 - h), 1), Math.Round(w, 1), Math.Round(h, 1) };
    }

    public static string SizeOf(string? s) => s?.Trim().ToLowerInvariant() switch
    {
        "s" or "small" or "小" or "sm" => "s",
        "l" or "large" or "big" or "大" or "lg" => "l",
        _ => "m",
    };

    /// The plan as the AI wrote it (for the next question: "make the clock bigger"); with boxes,
    /// where each widget is now, for a model that sees the screen.
    public static string ToJson(DeskPlan p, bool boxes = false) => JsonSerializer.Serialize(new
    {
        name = p.Name,
        theme = p.Theme,
        look = p.Look.Count > 0 ? p.Look : null,
        widgets = p.Widgets.Select(w => new { id = w.Id, box = boxes ? w.Placed ?? w.Box : null, region = w.Region ?? "center", size = w.Size, settings = w.Settings }),
        missing = p.Missing.Where(m => m.Made == null).Select(m => new { what = m.What, box = boxes ? m.Box : null, region = m.Region, size = m.Size }),
        avoid = p.Avoid.Count > 0 ? p.Avoid : null,
        note = p.Note,
    }, Json.File);

    static JsonElement? Prop(JsonElement o, string key)
    {
        foreach (var p in o.EnumerateObject())
            if (string.Equals(p.Name, key, StringComparison.OrdinalIgnoreCase)) return p.Value;
        return null;
    }

    static string? Str(JsonElement o, string key) => Prop(o, key) is { ValueKind: JsonValueKind.String } v ? v.GetString() : null;

    static string? Short(string? s, int max) => string.IsNullOrWhiteSpace(s) ? null : s.Trim().ReplaceLineEndings(" ") is var t && t.Length > max ? t[..max] : s.Trim().ReplaceLineEndings(" ");
}

/// Lays out a plan on a work area (stage 5): each card goes as near to its ninth's edge or corner
/// as it can, the next ones of that ninth from there inwards, 16 DIP apart and from the screen's
/// edges, lined up with each other. A card that doesn't fit in its ninth goes to the nearest one
/// that is free (one the plan doesn't use, calm on the wallpaper), never on a face or another card;
/// only when there's no room at all is it made smaller, and as a last resort left overlapping
/// (crowded). A card a model that saw the screen put somewhere itself (Want) stays there, unless
/// it would be on another card or a face: then it goes to the nearest free place (moved).
/// Rectangles are in DIP from the work area's top-left corner.
static class PlanLayout
{
    public const double Gap = 16;

    public sealed record Card(double W, double H, double MinW, double MinH, int Ninth, DeskLayout.RectD? Want = null);

    /// A card's size: the widget's own for "m", 80% or 130% of it for "s" and "l" (within what it
    /// allows), and never more than half the screen across or 60% of it down.
    public static (double W, double H) SizeOf(SizeSpec s, string size, double screenW, double screenH)
    {
        double k = !s.Resizable ? 1 : size == "s" ? 0.8 : size == "l" ? 1.3 : 1;
        double w = Math.Clamp(s.Width * k, s.MinWidth, Math.Max(s.MinWidth, s.MaxWidth));
        double h = Math.Clamp(s.Height * k, s.MinHeight, Math.Max(s.MinHeight, s.MaxHeight));
        double maxW = Math.Max(s.MinWidth, Math.Min(screenW - 2 * Gap, screenW * 0.5)), maxH = Math.Max(s.MinHeight, Math.Min(screenH - 2 * Gap, screenH * 0.6));
        if (w > maxW || h > maxH)
        {
            double f = Math.Min(maxW / w, maxH / h); // the same shape, smaller
            w = Math.Max(s.MinWidth, w * f);
            h = Math.Max(s.MinHeight, h * f);
        }
        return (Math.Round(w), Math.Round(h));
    }

    /// The size of a box a model drew for a widget: within what the widget allows and, like
    /// SizeOf, never more than half the screen across or 60% of it down; its own size when it
    /// can't be resized.
    public static (double W, double H) SizeOfBox(SizeSpec s, double w, double h, double screenW, double screenH)
    {
        if (!s.Resizable) return SizeOf(s, "m", screenW, screenH);
        w = Math.Clamp(w, s.MinWidth, Math.Max(s.MinWidth, s.MaxWidth));
        h = Math.Clamp(h, s.MinHeight, Math.Max(s.MinHeight, s.MaxHeight));
        double maxW = Math.Max(s.MinWidth, Math.Min(screenW - 2 * Gap, screenW * 0.5)), maxH = Math.Max(s.MinHeight, Math.Min(screenH - 2 * Gap, screenH * 0.6));
        return (Math.Round(Math.Min(w, maxW)), Math.Round(Math.Min(h, maxH)));
    }

    /// Where each card goes. faces: no card on them (with some room around); detail: how busy each
    /// ninth of the wallpaper is (a card that has to move goes to calm ones first); avoid: ninths
    /// with the picture's subject. crowded: how many had to be left overlapping.
    public static List<DeskLayout.RectD> Arrange(IReadOnlyList<Card> cards, double W, double H, IReadOnlyList<DeskLayout.RectD> faces,
        double[]? detail, IReadOnlyCollection<int>? avoid, out int crowded) => Arrange(cards, W, H, faces, detail, avoid, out crowded, out _);

    /// The same; moved: the cards with a place of their own (Want) that had to go elsewhere, as
    /// they were on another card or a face.
    public static List<DeskLayout.RectD> Arrange(IReadOnlyList<Card> cards, double W, double H, IReadOnlyList<DeskLayout.RectD> faces,
        double[]? detail, IReadOnlyCollection<int>? avoid, out int crowded, out List<int> moved)
    {
        crowded = 0;
        moved = new List<int>();
        var blocked = faces.Select(f => Grow(f, 0.2 * Math.Max(f.W, f.H))).ToList();
        var result = new DeskLayout.RectD?[cards.Count];
        var used = new bool[9];
        foreach (var c in cards) used[c.Ninth] = true;
        var placed = new List<DeskLayout.RectD>();
        // the places a model chose first, as it chose them (inside the screen's margin), in the
        // plan's order; one on another card or a face goes as little away as it can
        for (int i = 0; i < cards.Count; i++)
        {
            if (cards[i].Want is not { } want) continue;
            var c = cards[i];
            var asked = Inside(new DeskLayout.RectD(Math.Round(want.X, 1), Math.Round(want.Y, 1), want.W, want.H), W, H);
            DeskLayout.RectD? spot = Fits(asked, placed, blocked, W, H) ? asked : null;
            double w = asked.W, h = asked.H;
            for (int shrink = 0; spot == null && shrink < 5; shrink++)
            {
                spot = Nearest(asked with { W = w, H = h }, placed, blocked, W, H);
                if (spot != null) break;
                double nw = Math.Max(c.MinW, w * 0.88), nh = Math.Max(c.MinH, h * 0.88);
                if (nw >= w && nh >= h) break;
                (w, h) = (nw, nh);
            }
            if (spot == null)
            {
                crowded++;
                spot = asked;
            }
            else if (spot.Value != asked) moved.Add(i);
            result[i] = spot;
            placed.Add(spot.Value);
        }
        // the corners first (the most fixed places), then the edges, then the middle; in each, the
        // order the plan gave
        int[] rank = { 0, 1, 0, 1, 2, 1, 0, 1, 0 };
        var order = Enumerable.Range(0, cards.Count).Where(i => cards[i].Want == null)
            .OrderBy(i => rank[cards[i].Ninth]).ThenBy(i => cards[i].Ninth).ThenBy(i => i).ToList();
        foreach (int i in order)
        {
            var c = cards[i];
            double w = c.W, h = c.H;
            DeskLayout.RectD? spot = null;
            for (int shrink = 0; spot == null && shrink < 5; shrink++)
            {
                spot = Best(c, w, h, placed, blocked, used, detail, avoid, W, H);
                if (spot != null) break;
                double nw = Math.Max(c.MinW, w * 0.88), nh = Math.Max(c.MinH, h * 0.88);
                if (nw >= w && nh >= h) break; // as small as it goes
                (w, h) = (nw, nh);
            }
            if (spot == null)
            {
                crowded++;
                spot = Inside(Wanted(c.Ninth, w, h, W, H), W, H);
            }
            result[i] = spot;
            placed.Add(spot.Value);
        }
        var rects = result.Select(r => r!.Value).ToList();
        Centre(rects, cards, blocked, W, H);
        return rects;
    }

    static DeskLayout.RectD Grow(DeskLayout.RectD r, double by) => new(r.X - by, r.Y - by, r.W + 2 * by, r.H + 2 * by);

    /// Where a card of a ninth would go with nothing else there: against its edge or corner.
    static DeskLayout.RectD Wanted(int ninth, double w, double h, double W, double H)
    {
        int col = ninth % 3, row = ninth / 3;
        double x = col == 0 ? Gap : col == 2 ? W - Gap - w : (W - w) / 2;
        double y = row == 0 ? Gap : row == 2 ? H - Gap - h : (H - h) / 2;
        return new DeskLayout.RectD(x, y, w, h);
    }

    /// Kept one gap inside the work area (centred when it can't fit).
    static DeskLayout.RectD Inside(DeskLayout.RectD r, double W, double H)
    {
        double x = r.W + 2 * Gap > W ? (W - r.W) / 2 : Math.Clamp(r.X, Gap, W - Gap - r.W);
        double y = r.H + 2 * Gap > H ? (H - r.H) / 2 : Math.Clamp(r.Y, Gap, H - Gap - r.H);
        return r with { X = x, Y = y };
    }

    /// Places are rounded to 0.1 DIP, so a card against an edge of a 1658.67 DIP wide work area
    /// may stick out by 0.03: that still counts as inside (and as apart).
    const double Slack = 0.06;

    static bool Fits(DeskLayout.RectD r, List<DeskLayout.RectD> placed, List<DeskLayout.RectD> blocked, double W, double H) =>
        r.X >= Gap - Slack && r.Y >= Gap - Slack && r.Right <= W - Gap + Slack && r.Bottom <= H - Gap + Slack
        && placed.All(o => !r.Near(o, Gap - Slack)) && blocked.All(f => !r.Near(f, 0));

    /// The best free place for a card: in its own ninth as near its edge as it gets; failing that,
    /// in the nearest ninth the plan leaves empty and the wallpaper leaves calm.
    static DeskLayout.RectD? Best(Card c, double w, double h, List<DeskLayout.RectD> placed, List<DeskLayout.RectD> blocked,
        bool[] used, double[]? detail, IReadOnlyCollection<int>? avoid, double W, double H)
    {
        var want = Wanted(c.Ninth, w, h, W, H);
        var xs = new HashSet<double> { want.X, Gap, W - Gap - w, (W - w) / 2 };
        var ys = new HashSet<double> { want.Y, Gap, H - Gap - h, (H - h) / 2 };
        foreach (var o in placed)
        {
            xs.UnionWith(new[] { o.Right + Gap, o.X - Gap - w, o.X, o.Right - w, o.Cx - w / 2 });
            ys.UnionWith(new[] { o.Bottom + Gap, o.Y - Gap - h, o.Y, o.Bottom - h, o.Cy - h / 2 });
        }
        foreach (var f in blocked)
        {
            xs.UnionWith(new[] { f.Right + Gap, f.X - Gap - w });
            ys.UnionWith(new[] { f.Bottom + Gap, f.Y - Gap - h });
        }
        DeskLayout.RectD? best = null;
        double bestScore = double.MaxValue;
        foreach (var x in xs)
            foreach (var y in ys)
            {
                var r = new DeskLayout.RectD(Math.Round(x, 1), Math.Round(y, 1), w, h);
                double score = Math.Sqrt((r.X - want.X) * (r.X - want.X) + (r.Y - want.Y) * (r.Y - want.Y));
                int n = WallLooks.NinthOf(r.Cx, r.Cy, W, H);
                if (n != c.Ninth)
                {
                    // out of its ninth: a near, empty and calm one, not where the picture's subject is
                    int dc = Math.Abs(n % 3 - c.Ninth % 3), dr = Math.Abs(n / 3 - c.Ninth / 3);
                    score += 4000 + (used[n] ? 1500 : 0) + (dc + dr) * 300 + (detail != null ? detail[n] * 600 : 0) + (avoid?.Contains(n) == true ? 900 : 0);
                }
                if (score >= bestScore || !Fits(r, placed, blocked, W, H)) continue;
                best = r;
                bestScore = score;
            }
        return best;
    }

    /// The free place nearest to where a card was put (the same size): beside the cards and faces
    /// in the way, or against the screen's edges.
    static DeskLayout.RectD? Nearest(DeskLayout.RectD want, List<DeskLayout.RectD> placed, List<DeskLayout.RectD> blocked, double W, double H)
    {
        double w = want.W, h = want.H;
        var xs = new HashSet<double> { want.X, Gap, W - Gap - w };
        var ys = new HashSet<double> { want.Y, Gap, H - Gap - h };
        foreach (var o in placed.Concat(blocked))
        {
            xs.UnionWith(new[] { o.Right + Gap, o.X - Gap - w });
            ys.UnionWith(new[] { o.Bottom + Gap, o.Y - Gap - h });
        }
        DeskLayout.RectD? best = null;
        double bestScore = double.MaxValue;
        foreach (var x in xs)
            foreach (var y in ys)
            {
                var r = new DeskLayout.RectD(Math.Round(x, 1), Math.Round(y, 1), w, h);
                double score = Math.Sqrt((r.X - want.X) * (r.X - want.X) + (r.Y - want.Y) * (r.Y - want.Y));
                if (score >= bestScore || !Fits(r, placed, blocked, W, H)) continue;
                best = r;
                bestScore = score;
            }
        return best;
    }

    /// The cards of a middle ninth (top, bottom, left, right, centre) centred as a group along
    /// the screen's middle, when that keeps them free (not the ones a model placed itself).
    static void Centre(List<DeskLayout.RectD> rects, IReadOnlyList<Card> cards, List<DeskLayout.RectD> blocked, double W, double H)
    {
        foreach (int ninth in new[] { 1, 7, 3, 5, 4 })
        {
            var group = Enumerable.Range(0, rects.Count).Where(i => cards[i].Want == null && cards[i].Ninth == ninth && WallLooks.NinthOf(rects[i].Cx, rects[i].Cy, W, H) == ninth).ToList();
            if (group.Count == 0) continue;
            double left = group.Min(i => rects[i].X), right = group.Max(i => rects[i].Right), top = group.Min(i => rects[i].Y), bottom = group.Max(i => rects[i].Bottom);
            double dx = ninth % 3 == 1 ? W / 2 - (left + right) / 2 : 0, dy = ninth / 3 == 1 ? H / 2 - (top + bottom) / 2 : 0;
            if (Math.Abs(dx) < 1 && Math.Abs(dy) < 1) continue;
            var others = Enumerable.Range(0, rects.Count).Except(group).Select(i => rects[i]).ToList();
            foreach (var k in new[] { 1.0, 0.5 })
            {
                var moved = group.Select(i => rects[i] with { X = Math.Round(rects[i].X + dx * k, 1), Y = Math.Round(rects[i].Y + dy * k, 1) }).ToList();
                if (!moved.All(r => Fits(r, others, blocked, W, H))) continue;
                for (int j = 0; j < group.Count; j++) rects[group[j]] = moved[j];
                break;
            }
        }
    }
}
