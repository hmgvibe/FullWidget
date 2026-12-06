using FullWidget.Core;
using Xunit;

namespace FullWidget.Tests;

/// Context automation (Core/Rules.cs): when a rule holds, and what the rules want together.
public class RulesTests
{
    static readonly DateTime Sat2230 = new(2026, 12, 5, 22, 30, 0);  // a Saturday evening
    static readonly DateTime Sun0130 = new(2026, 12, 6, 1, 30, 0);   // the night after
    static readonly DateTime Mon0900 = new(2026, 12, 7, 9, 0, 0);

    static RuleCondition App(params string[] apps) => new() { Kind = "app", Apps = apps.ToList() };
    static RuleCondition Time(string from, string to, params int[] days) => new() { Kind = "time", From = from, To = to, Days = days.Length > 0 ? days.ToList() : null };
    static RuleConfig Rule(string id, RuleActions then, params RuleCondition[] when) => new() { Id = id, Name = id, When = when.ToList(), Then = then };

    [Fact]
    public void A_program_in_front_or_open()
    {
        var f = new Facts { App = "steam.exe", Running = new HashSet<string> { "obs64.exe", "steam.exe" } };
        Assert.True(Rules.Holds(App("Steam"), f));          // the name without .exe, any case
        Assert.True(Rules.Holds(App(@"C:\Games\STEAM.EXE"), f));
        Assert.False(Rules.Holds(App("obs64.exe"), f));     // open, but not in front
        Assert.True(Rules.Holds(new RuleCondition { Kind = "app", Apps = new() { "obs64" }, Running = true }, f));
        Assert.True(Rules.Holds(new RuleCondition { Kind = "app", Apps = new() { "code.exe" }, Not = true }, f));
        Assert.False(Rules.Holds(App("steam.exe"), new Facts { App = null }));
    }

    [Fact]
    public void A_time_of_day_and_the_days_of_the_week()
    {
        Assert.True(Rules.InTime(Time("09:00", "18:00"), Mon0900));
        Assert.False(Rules.InTime(Time("09:00", "18:00"), Sat2230));
        Assert.False(Rules.InTime(Time("09:00", "18:00", 1, 2, 3, 4, 5), new DateTime(2026, 12, 5, 10, 0, 0))); // a Saturday
        // past midnight: the night belongs to the day it began on
        var night = Time("22:00", "06:00", 6); // Saturday night
        Assert.True(Rules.InTime(night, Sat2230));
        Assert.True(Rules.InTime(night, Sun0130));
        Assert.False(Rules.InTime(night, new DateTime(2026, 12, 6, 22, 30, 0))); // Sunday night isn't
        Assert.True(Rules.InTime(Time("07:00", "07:00"), Mon0900)); // the same time both ends: all day
        Assert.False(Rules.InTime(Time("bad", "18:00"), Mon0900));
    }

    [Fact]
    public void Screens_power_media_full_screen_and_networks()
    {
        var f = new Facts { Screens = 2, OnBattery = true, Playing = true, Fullscreen = false, Networks = new[] { "Home WiFi" } };
        Assert.True(Rules.Holds(new RuleCondition { Kind = "screens", Value = "more" }, f));
        Assert.False(Rules.Holds(new RuleCondition { Kind = "screens", Value = "one" }, f));
        Assert.True(Rules.Holds(new RuleCondition { Kind = "power", Value = "battery" }, f));
        Assert.False(Rules.Holds(new RuleCondition { Kind = "power", Value = "plugged" }, f));
        Assert.True(Rules.Holds(new RuleCondition { Kind = "media" }, f));
        Assert.True(Rules.Holds(new RuleCondition { Kind = "fullscreen", Not = true }, f));
        Assert.True(Rules.Holds(new RuleCondition { Kind = "network", Networks = new() { "home wifi" } }, f));
        Assert.False(Rules.Holds(new RuleCondition { Kind = "network", Networks = new() { "Office" } }, f));
        Assert.False(Rules.Holds(new RuleCondition { Kind = "nonsense" }, f));
    }

    [Fact]
    public void All_or_any_of_the_conditions()
    {
        var f = new Facts { App = "steam.exe", Now = Mon0900 };
        var both = new RuleConfig { When = new() { App("steam"), Time("20:00", "23:00") } };
        Assert.False(Rules.Holds(both, f));
        both.Match = "any";
        Assert.True(Rules.Holds(both, f));
        Assert.False(Rules.Holds(new RuleConfig(), f)); // no conditions: never
    }

    [Fact]
    public void The_rule_higher_up_wins()
    {
        var f = new Facts { App = "steam.exe", Now = Sat2230, Playing = true };
        var rules = new List<RuleConfig>
        {
            Rule("game", new RuleActions { Layout = "games" }, App("steam")),
            Rule("night", new RuleActions { Layout = "calm", Theme = "night" }, Time("22:00", "06:00")),
        };
        var o = Rules.Decide(rules, f);
        Assert.Equal("games", o.Layout);   // the first that holds and has a layout
        Assert.Equal("night", o.Theme);    // the theme from the one below: the game rule has none
        Assert.Equal(new[] { "game", "night" }, o.Matching);
        rules[0].On = false;
        Assert.Equal("calm", Rules.Decide(rules, f).Layout);
    }

    [Fact]
    public void Widgets_shown_only_while_a_rule_holds_and_hidden_while_one_does()
    {
        var media = Rule("media", new RuleActions { Show = new() { "player" } }, new RuleCondition { Kind = "media" });
        var game = Rule("game", new RuleActions { Hide = new() { "clock", "player" } }, App("steam"));
        // nothing playing: the player is hidden (it's only shown while music plays); the clock as it is
        Assert.Equal(new[] { "player" }, Rules.Decide(new[] { media, game }, new Facts()).Hidden.Order());
        // music: the player shows
        Assert.Empty(Rules.Decide(new[] { media, game }, new Facts { Playing = true }).Hidden);
        // music while playing a game: the media rule is higher up, so the player shows; the clock hides
        Assert.Equal(new[] { "clock" }, Rules.Decide(new[] { media, game }, new Facts { Playing = true, App = "steam.exe" }).Hidden.Order());
        // the game rule higher up: it hides both
        Assert.Equal(new[] { "clock", "player" }, Rules.Decide(new[] { game, media }, new Facts { Playing = true, App = "steam.exe" }).Hidden.Order());
        // the media rule turned off: the player isn't held back any more
        media.On = false;
        Assert.Empty(Rules.Decide(new[] { media, game }, new Facts()).Hidden);
    }

    [Fact]
    public void A_rule_from_the_control_center_is_cleaned_before_it_is_kept()
    {
        var r = new RuleConfig
        {
            Id = "",
            Name = new string('x', 60),
            Match = "whatever",
            When = new()
            {
                new() { Kind = "app", Apps = new() { "Steam", "steam.exe", " " }, Not = true },
                new() { Kind = "time", From = "7:05", To = "nonsense", Days = new() { 0, 1, 1, 9, 7 } },
                new() { Kind = "screens", Value = "lots", Not = true },
                new() { Kind = "unknown" },
            },
            Then = new RuleActions { Layout = "gone", Theme = "paper", Show = new() { "w1", "nope" } },
        };
        var c = Rules.Clean(r, l => l == "work", t => t == "paper", w => w == "w1");
        Assert.NotEmpty(c.Id);
        Assert.Equal(40, c.Name.Length);
        Assert.Equal("all", c.Match);
        Assert.Equal(3, c.When.Count);
        Assert.Equal(new[] { "steam.exe" }, c.When[0].Apps);
        Assert.True(c.When[0].Not);
        Assert.Equal(("07:05", "18:00"), (c.When[1].From, c.When[1].To));
        Assert.Equal(new[] { 1, 7 }, c.When[1].Days);
        Assert.Equal("more", c.When[2].Value);
        Assert.False(c.When[2].Not); // screens says it with its value
        Assert.Null(c.Then.Layout);
        Assert.Equal("paper", c.Then.Theme);
        Assert.Equal(new[] { "w1" }, c.Then.Show);
    }
}
