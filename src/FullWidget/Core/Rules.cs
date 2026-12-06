using System.Globalization;

namespace FullWidget.Core;

/// One rule of the context automation: "when 〔conditions〕 then 〔actions〕". Kept in config.json,
/// top first: a rule higher up wins over one lower down (App.Automation.cs applies them).
sealed class RuleConfig
{
    public string Id { get; set; } = InstanceConfig.NewId();
    public string Name { get; set; } = "";
    public bool On { get; set; } = true;
    /// "all": every condition holds; "any": one of them does.
    public string Match { get; set; } = "all";
    public List<RuleCondition> When { get; set; } = new();
    public RuleActions Then { get; set; } = new();
}

sealed class RuleCondition
{
    /// app, time, screens, power, media, fullscreen or network.
    public string Kind { get; set; } = "";
    /// The opposite: not this program, not on this network, nothing playing, no full-screen app.
    public bool Not { get; set; }
    /// app: program file names ("steam.exe"); Running: open at all, not only in front.
    public List<string>? Apps { get; set; }
    public bool Running { get; set; }
    /// time: "HH:mm" to "HH:mm", past midnight when To is earlier; Days 1 (Monday) … 7 (Sunday),
    /// none = every day. A time past midnight belongs to the day it began on.
    public string? From { get; set; }
    public string? To { get; set; }
    public List<int>? Days { get; set; }
    /// screens: "one" or "more"; power: "battery" or "plugged".
    public string? Value { get; set; }
    /// network: the names Windows gives the networks (a Wi-Fi's is usually its own name).
    public List<string>? Networks { get; set; }
}

sealed class RuleActions
{
    /// A layout's id to switch to.
    public string? Layout { get; set; }
    /// A theme's id to switch to.
    public string? Theme { get; set; }
    /// Widgets (instance ids) shown only while the rule holds: hidden otherwise.
    public List<string>? Show { get; set; }
    /// Widgets hidden while the rule holds.
    public List<string>? Hide { get; set; }
}

/// What the rules switched to and from, so when they let go it goes back (App.Automation.cs).
sealed class AutoHeld
{
    public string? Layout { get; set; }
    public string? BaseLayout { get; set; }
    public string? Theme { get; set; }
    public string? BaseTheme { get; set; }
    public Dictionary<string, System.Text.Json.JsonElement>? BaseTweaks { get; set; }
}

/// What the rules look at, at one moment (Shell/Situation.cs reads it).
sealed record Facts
{
    /// The program in front, as its file name in lower case ("steam.exe"); null for none.
    public string? App { get; init; }
    /// Programs open (file names in lower case); only read when a rule asks.
    public IReadOnlySet<string> Running { get; init; } = new HashSet<string>();
    public DateTime Now { get; init; } = DateTime.Now;
    public int Screens { get; init; } = 1;
    public bool OnBattery { get; init; }
    public bool Playing { get; init; }
    public bool Fullscreen { get; init; }
    public IReadOnlyList<string> Networks { get; init; } = Array.Empty<string>();
}

static class Rules
{
    public static readonly string[] Kinds = { "app", "time", "screens", "power", "media", "fullscreen", "network" };

    /// What the rules want now. Layout and theme: from the first rule (top down) that holds and
    /// has one. A widget: hidden or shown by the first rule that holds and names it; when none
    /// does, hidden if some rule shows it only while it holds.
    public sealed record Outcome(string? Layout, string? Theme, IReadOnlySet<string> Hidden, IReadOnlyList<string> Matching)
    {
        public static readonly Outcome None = new(null, null, new HashSet<string>(), Array.Empty<string>());

        public bool SameAs(Outcome? o) => o != null && Layout == o.Layout && Theme == o.Theme && Hidden.SetEquals(o.Hidden) && Matching.SequenceEqual(o.Matching);
    }

    public static Outcome Decide(IReadOnlyList<RuleConfig> rules, Facts f)
    {
        var live = rules.Where(r => r.On && r.When.Count > 0).ToList();
        var holding = live.Where(r => Holds(r, f)).ToList();
        string? layout = holding.FirstOrDefault(r => !string.IsNullOrEmpty(r.Then.Layout))?.Then.Layout;
        string? theme = holding.FirstOrDefault(r => !string.IsNullOrEmpty(r.Then.Theme))?.Then.Theme;
        var hidden = new HashSet<string>();
        var named = live.SelectMany(r => (r.Then.Show ?? new()).Concat(r.Then.Hide ?? new())).Distinct();
        foreach (var id in named)
        {
            var decided = holding.FirstOrDefault(r => r.Then.Show?.Contains(id) == true || r.Then.Hide?.Contains(id) == true);
            bool hide = decided != null ? decided.Then.Show?.Contains(id) != true : live.Any(r => r.Then.Show?.Contains(id) == true);
            if (hide) hidden.Add(id);
        }
        return new Outcome(layout, theme, hidden, holding.Select(r => r.Id).ToList());
    }

    public static bool Holds(RuleConfig r, Facts f) =>
        r.When.Count > 0 && (r.Match == "any" ? r.When.Any(c => Holds(c, f)) : r.When.All(c => Holds(c, f)));

    public static bool Holds(RuleCondition c, Facts f)
    {
        bool yes = c.Kind switch
        {
            "app" => Programs(c).Any(a => c.Running ? f.Running.Contains(a) : a == f.App),
            "time" => InTime(c, f.Now),
            "screens" => c.Value == "more" ? f.Screens >= 2 : f.Screens == 1,
            "power" => c.Value == "plugged" ? !f.OnBattery : f.OnBattery,
            "media" => f.Playing,
            "fullscreen" => f.Fullscreen,
            "network" => (c.Networks ?? new()).Any(n => f.Networks.Contains(n.Trim(), StringComparer.OrdinalIgnoreCase)),
            _ => false,
        };
        // the opposite only where it reads naturally; time, screens and power say it with their values
        return c.Not && c.Kind is "app" or "media" or "fullscreen" or "network" ? !yes : yes;
    }

    /// "Steam", "steam.EXE", "C:\…\steam.exe" → "steam.exe".
    public static string Program(string name)
    {
        var n = Path.GetFileName(name.Trim()).ToLowerInvariant();
        return n.Length == 0 || n.EndsWith(".exe") ? n : n + ".exe";
    }

    static IEnumerable<string> Programs(RuleCondition c) => (c.Apps ?? new()).Select(Program).Where(a => a.Length > 0);

    public static bool InTime(RuleCondition c, DateTime now)
    {
        if (!TryTime(c.From, out var from) || !TryTime(c.To, out var to)) return false;
        var days = c.Days is { Count: > 0 } d ? d : null;
        bool OnDay(DateTime day) => days == null || days.Contains(IsoDay(day));
        var t = now.TimeOfDay;
        if (from == to) return OnDay(now); // the whole day
        if (from < to) return OnDay(now) && t >= from && t < to;
        // past midnight: from the evening of one of the days into the next morning
        return (t >= from && OnDay(now)) || (t < to && OnDay(now.AddDays(-1)));
    }

    /// Monday 1 … Sunday 7.
    public static int IsoDay(DateTime d) => d.DayOfWeek == DayOfWeek.Sunday ? 7 : (int)d.DayOfWeek;

    public static bool TryTime(string? s, out TimeSpan t) =>
        TimeSpan.TryParseExact(s ?? "", new[] { @"h\:mm", @"hh\:mm" }, CultureInfo.InvariantCulture, out t) && t < TimeSpan.FromDays(1);

    /// A rule as the control center sent it, made safe to keep: known kinds and values only,
    /// times that parse, days 1–7, names trimmed, and only widgets, layouts and themes that exist.
    public static RuleConfig Clean(RuleConfig r, Func<string, bool> isLayout, Func<string, bool> isTheme, Func<string, bool> isWidget)
    {
        static List<string>? Names(IEnumerable<string>? xs, Func<string, string> norm) =>
            xs?.Select(norm).Where(x => x.Length > 0).Distinct(StringComparer.OrdinalIgnoreCase).Take(40).ToList() is { Count: > 0 } l ? l : null;
        var name = (r.Name ?? "").Trim();
        return new RuleConfig
        {
            Id = string.IsNullOrWhiteSpace(r.Id) ? InstanceConfig.NewId() : r.Id.Trim(),
            Name = name.Length > 40 ? name[..40] : name,
            On = r.On,
            Match = r.Match == "any" ? "any" : "all",
            When = (r.When ?? new()).Where(c => Kinds.Contains(c.Kind)).Take(12).Select(c => new RuleCondition
            {
                Kind = c.Kind,
                Not = c.Not && c.Kind is "app" or "media" or "fullscreen" or "network",
                Apps = c.Kind == "app" ? Names(c.Apps, Program) : null,
                Running = c.Kind == "app" && c.Running,
                From = c.Kind == "time" ? (TryTime(c.From, out var f) ? $"{f:hh\\:mm}" : "09:00") : null,
                To = c.Kind == "time" ? (TryTime(c.To, out var t) ? $"{t:hh\\:mm}" : "18:00") : null,
                Days = c.Kind == "time" ? c.Days?.Where(d => d is >= 1 and <= 7).Distinct().Order().ToList() is { Count: > 0 and < 7 } ds ? ds : null : null,
                Value = c.Kind switch
                {
                    "screens" => c.Value == "one" ? "one" : "more",
                    "power" => c.Value == "plugged" ? "plugged" : "battery",
                    _ => null,
                },
                Networks = c.Kind == "network" ? Names(c.Networks, n => n.Trim()) : null,
            }).ToList(),
            Then = new RuleActions
            {
                Layout = r.Then?.Layout is { } l && isLayout(l) ? l : null,
                Theme = r.Then?.Theme is { } th && isTheme(th) ? th : null,
                Show = r.Then?.Show?.Where(isWidget).Distinct().ToList() is { Count: > 0 } s ? s : null,
                Hide = r.Then?.Hide?.Where(isWidget).Distinct().ToList() is { Count: > 0 } h ? h : null,
            },
        };
    }
}
