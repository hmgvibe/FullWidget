using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// Context automation: the rules in config.json (Core/Rules.cs) switch the layout and the theme,
/// and show or hide widgets, by what's going on (Shell/Situation.cs).
///
/// Every second, while there are rules, it reads the situation and works out what the rules want.
/// What they want has to stay the same for a few seconds before it's done, so switching programs
/// doesn't make the desktop jump back and forth. A layout or theme the rules switch to is undone
/// when they let go, back to what it was before (the theme with its tweaks), unless the user
/// changed it meanwhile. Widgets are hidden only while running: nothing about them is saved.
sealed partial class App
{
    /// How long what the rules want has to stay the same before it's done.
    static readonly long Settle = Environment.GetEnvironmentVariable("FULLWIDGET_TEST_SETTLE_MS") is { } ms && long.TryParse(ms, out var v) ? v : 3000;

    readonly System.Windows.Forms.Timer autoTimer = new() { Interval = 1000 };
    Situation? situation;
    Rules.Outcome? autoWant;     // what the rules want, since autoWantAt
    long autoWantAt;
    Rules.Outcome autoDone = Rules.Outcome.None; // what was done
    HashSet<string> autoHidden = new();
    string autoFactsJson = "";

    /// For the control center: what the rules look at now, and which of them hold.
    public Facts? AutoFacts { get; private set; }
    public IReadOnlyList<string> AutoMatching => autoWant?.Matching ?? Array.Empty<string>();

    bool AutomationLive => Config.Data.AutomationOn && Config.Data.Rules.Any(r => r.On && r.When.Count > 0);

    void StartAutomation()
    {
        situation = new Situation(this);
        autoTimer.Tick += (_, _) => AutoTick();
        // what the rules held when FullWidget last closed: let go of it if they no longer want it
        if (Config.Data.AutoHeld is { } held) autoDone = new Rules.Outcome(held.Layout, held.Theme, new HashSet<string>(), Array.Empty<string>());
        RefreshAutomation();
    }

    /// After the rules or the switch changed: starts or stops watching, and looks again now.
    public void RefreshAutomation()
    {
        bool live = AutomationLive;
        Media.Watched = live && Config.Data.Rules.Any(r => r.On && r.When.Any(c => c.Kind == "media"));
        if (live)
        {
            autoTimer.Start();
            autoWant = null; // a change of rules is the user's own: done without waiting
            AutoTick(now: true);
        }
        else
        {
            autoTimer.Stop();
            autoWant = null;
            AutoFacts = situation?.Read(false, false);
            AutoApply(Rules.Outcome.None); // the rules let go of everything
        }
    }

    long autoFailedAt = -60_000;

    /// Looks again. A failure (a bug of ours, something Windows wouldn't tell) is written to the
    /// log at most once a minute and the automation goes on; it never reaches the user as an
    /// error box, nor stops FullWidget starting.
    void AutoTick(bool now = false)
    {
        try { AutoTickCore(now); }
        catch (Exception ex)
        {
            long t = Environment.TickCount64;
            if (t - autoFailedAt >= 60_000) { autoFailedAt = t; Log.Error("Automation: a look at the situation failed", ex); }
        }
    }

    void AutoTickCore(bool now)
    {
        if (situation == null) return;
        var rules = Config.Data.Rules;
        bool running = rules.Any(r => r.On && r.When.Any(c => c.Kind == "app" && c.Running));
        bool nets = true; // cheap enough every 15 s, and the control center shows them
        var f = situation.Read(running, nets);
        AutoFacts = f;
        var want = Rules.Decide(rules, f);
        long t = Environment.TickCount64;
        bool told = false;
        if (!want.SameAs(autoWant)) { autoWant = want; autoWantAt = t; told = true; }
        if ((now || t - autoWantAt >= Settle) && !Same(want, autoDone)) { AutoApply(want); told = true; }
        // the control center shows what the rules see: tell it when that changed (the minute, say)
        var json = JsonSerializer.Serialize(FactsForUi(), Json.Web);
        if (json != autoFactsJson) { autoFactsJson = json; told = true; }
        if (told) Config.Notify();
    }

    static bool Same(Rules.Outcome a, Rules.Outcome b) => a.Layout == b.Layout && a.Theme == b.Theme && a.Hidden.SetEquals(b.Hidden);

    void AutoApply(Rules.Outcome want)
    {
        var was = autoDone;
        autoDone = want;
        var held = Config.Data.AutoHeld ?? new AutoHeld();
        bool changed = false;

        // the layout
        if (want.Layout != was.Layout)
        {
            if (want.Layout != null && Layout(want.Layout) != null)
            {
                if (held.Layout == null) held.BaseLayout = Config.Data.ActiveLayout; // where it goes back to
                held.Layout = want.Layout;
                if (Config.Data.ActiveLayout != want.Layout) { SwitchLayout(want.Layout); Log.Info($"Automation: layout {want.Layout}"); }
            }
            else if (held.Layout != null)
            {
                // back, unless the user switched meanwhile
                if (Config.Data.ActiveLayout == held.Layout && held.BaseLayout != null && Layout(held.BaseLayout) != null)
                {
                    SwitchLayout(held.BaseLayout);
                    Log.Info($"Automation: back to layout {held.BaseLayout}");
                }
                held.Layout = held.BaseLayout = null;
            }
            changed = true;
        }

        // the theme, with the tweaks on it
        if (want.Theme != was.Theme)
        {
            if (want.Theme != null && Themes.Find(want.Theme) != null)
            {
                if (held.Theme == null)
                {
                    held.BaseTheme = Config.Data.ThemeId;
                    held.BaseTweaks = Config.Data.Theme.ToDictionary(kv => kv.Key, kv => kv.Value.Clone());
                }
                held.Theme = want.Theme;
                if (Config.Data.ThemeId != want.Theme) { SetGlobalTheme(want.Theme); Log.Info($"Automation: theme {want.Theme}"); }
            }
            else if (held.Theme != null)
            {
                if (Config.Data.ThemeId == held.Theme && held.BaseTheme != null && Themes.Find(held.BaseTheme) != null)
                {
                    Config.Data.ThemeId = held.BaseTheme;
                    Config.Data.Theme = held.BaseTweaks ?? new();
                    foreach (var w in Windows) w.ApplyAppearance();
                    Log.Info($"Automation: back to theme {held.BaseTheme}");
                }
                held.Theme = held.BaseTheme = null;
                held.BaseTweaks = null;
            }
            changed = true;
        }

        // the widgets: only while running
        if (!want.Hidden.SetEquals(autoHidden))
        {
            autoHidden = new HashSet<string>(want.Hidden);
            foreach (var w in Windows) w.SetRuleHidden(autoHidden.Contains(w.Cfg.Id));
            Log.Info($"Automation: {autoHidden.Count} widget(s) hidden by rules");
        }

        if (changed)
        {
            Config.Data.AutoHeld = held.Layout == null && held.Theme == null ? null : held;
            Config.SaveSoon();
        }
    }

    /// A widget window just opened: hidden if the rules hide it.
    void AutoOpened(WidgetWindow w) { if (autoHidden.Contains(w.Cfg.Id)) w.SetRuleHidden(true); }

    /// For the control center's "現在".
    public object FactsForUi()
    {
        var f = AutoFacts;
        if (f == null) return new { };
        return new
        {
            app = f.App,
            time = f.Now.ToString("HH:mm"),
            day = Rules.IsoDay(f.Now),
            screens = f.Screens,
            battery = f.OnBattery,
            playing = f.Playing,
            fullscreen = f.Fullscreen,
            networks = f.Networks,
        };
    }

    // ── changes from the control center ──

    public RuleConfig SaveRule(RuleConfig r)
    {
        var clean = Rules.Clean(r, id => Layout(id) != null, id => Themes.Find(id) != null, id => Config.Data.Instances.Any(i => i.Id == id));
        var rules = Config.Data.Rules;
        int at = rules.FindIndex(x => x.Id == clean.Id);
        if (at >= 0) rules[at] = clean;
        else if (rules.Count >= 50) throw new BridgeException(Strings.TooManyRules);
        else rules.Add(clean);
        Config.SaveSoon();
        RefreshAutomation();
        return clean;
    }

    public void DeleteRule(string id)
    {
        if (Config.Data.Rules.RemoveAll(r => r.Id == id) == 0) return;
        Config.SaveSoon();
        RefreshAutomation();
    }

    /// Moves a rule up (by -1) or down (by 1): higher up wins.
    public void MoveRule(string id, int by)
    {
        var rules = Config.Data.Rules;
        int i = rules.FindIndex(r => r.Id == id), j = i + Math.Sign(by);
        if (i < 0 || j < 0 || j >= rules.Count) return;
        (rules[i], rules[j]) = (rules[j], rules[i]);
        Config.SaveSoon();
        RefreshAutomation();
    }

    public void SetAutomation(bool on)
    {
        Config.Data.AutomationOn = on;
        Config.SaveSoon();
        RefreshAutomation();
    }

    /// A layout, theme or widget went away: the rules forget it.
    void AutoForget(string? layout = null, string? theme = null, string? widget = null)
    {
        bool any = false;
        foreach (var r in Config.Data.Rules)
        {
            if (layout != null && r.Then.Layout == layout) { r.Then.Layout = null; any = true; }
            if (theme != null && r.Then.Theme == theme) { r.Then.Theme = null; any = true; }
            if (widget != null && (r.Then.Show?.Remove(widget) == true | r.Then.Hide?.Remove(widget) == true)) any = true;
        }
        if (any) { Config.SaveSoon(); RefreshAutomation(); }
    }
}
