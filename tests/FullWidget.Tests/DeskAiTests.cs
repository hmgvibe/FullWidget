using System.Drawing.Imaging;
using System.Text.Json;
using FullWidget.Core;
using FullWidget.Workshop;
using Xunit;
using Xunit.Abstractions;
using R = FullWidget.Core.DeskLayout.RectD;

namespace FullWidget.Tests;

/// One sentence, a whole desk (stage 5): reading what the AI answered (Core/DeskPlan.cs), laying
/// it out around the wallpaper's faces (PlanLayout), what the AI is told (Workshop/DeskPrompts.cs),
/// and how a wallpaper is looked at (Core/WallLook.cs).
public class DeskAiTests(ITestOutputHelper output)
{
    // ───────────────────────── the widgets an answer may use ─────────────────────────

    static SettingSpec Spec(string key, string type, double? min = null, double? max = null, params (object value, string label)[] options) => new()
    {
        Key = key, Type = type, Min = min, Max = max,
        Options = options.Length == 0 ? null : options.Select(o => new OptionSpec { Value = Json.Element(o.value), Label = Json.Element(o.label) }).ToList(),
    };

    static PlanEntry Entry(string id, double w, double h, params SettingSpec[] settings) =>
        new() { Id = "fullwidget." + id, Name = id, Size = new SizeSpec { Width = w, Height = h, MinWidth = 120, MinHeight = 60 }, Settings = settings.ToList(), Installed = true };

    /// Built-in widgets at their real sizes (widgets/*/widget.json).
    static readonly Dictionary<string, PlanEntry> Widgets = new[]
    {
        Entry("clock", 300, 150, Spec("use24h", "toggle"), Spec("showSeconds", "toggle"), Spec("timezone", "text")),
        Entry("flipclock", 320, 160, Spec("use24h", "toggle")),
        Entry("analogclock", 220, 220, Spec("numerals", "select", options: new (object, string)[] { ("none", "不顯示"), ("arabic", "阿拉伯數字"), ("roman", "羅馬數字") })),
        Entry("weather", 320, 200, Spec("city", "text"), Spec("unit", "select", options: new (object, string)[] { ("c", "攝氏"), ("f", "華氏") })),
        Entry("forecast", 360, 210, Spec("city", "text")),
        Entry("calendar", 300, 300, Spec("weekStart", "select", options: new (object, string)[] { (0, "星期日"), (1, "星期一") }), Spec("showLunar", "toggle")),
        Entry("todo", 280, 300, Spec("title", "text")),
        Entry("notes", 260, 230, Spec("fontSize", "slider", 10, 32)),
        Entry("pomodoro", 300, 170, Spec("focus", "number", 1, 120)),
        Entry("countdown", 280, 180, Spec("title", "text"), Spec("date", "text")),
        Entry("sysinfo", 300, 210, Spec("interval", "number", 1, 60)),
        Entry("netspeed", 300, 170),
        Entry("usage", 320, 180),
        Entry("pcinfo", 320, 220),
        Entry("media", 340, 136, Spec("lyrics", "toggle")),
        Entry("launcher", 340, 160),
        Entry("photoframe", 320, 240, Spec("folder", "folder"), Spec("interval", "number", 3, 3600)),
        Entry("label", 360, 120, Spec("text", "text"), Spec("color", "color")),
    }.ToDictionary(e => e.Id);

    static PlanEntry? Find(string id) => Widgets.GetValueOrDefault(id);
    static bool Theme(string id) => id is "instrument" or "type" or "paper";

    static DeskPlan Parse(string reply)
    {
        var plan = DeskPlans.Parse(reply, Find, Theme, "AI desk", out var problem);
        Assert.True(plan != null, problem);
        return plan!;
    }

    // ───────────────────────── reading an answer ─────────────────────────

    [Fact]
    public void Answers_InACodeBlockOrAmongWords()
    {
        var fenced = Parse("好的，這是你的桌面：\n```json\n{ \"name\": \"論文\", \"theme\": \"type\", \"widgets\": [ { \"id\": \"fullwidget.clock\", \"region\": \"top-right\" } ] }\n```\n祝寫作順利！");
        Assert.Equal("論文", fenced.Name);
        Assert.Equal("type", fenced.Theme);
        Assert.Equal("top-right", Assert.Single(fenced.Widgets).Region);

        // no fence, a comment, a trailing comma, a brace inside a string
        var bare = Parse("Here you go {\"name\": \"a {b} c\", // the name\n \"widgets\": [{\"id\": \"fullwidget.todo\", \"region\": \"left\",},],} and that's it");
        Assert.Equal("a {b} c", bare.Name);
        Assert.Equal("fullwidget.todo", Assert.Single(bare.Widgets).Id);

        Assert.Null(DeskPlans.Parse("I can't help with that.", Find, Theme, "x", out var p1));
        Assert.Contains("no JSON", p1);
        Assert.Null(DeskPlans.Parse("{ \"name\": \"x\", \"widgets\": [ { \"id\": \"made.up\" } ] }", Find, Theme, "x", out var p2));
        Assert.Contains("made.up", p2);
        Assert.Null(DeskPlans.Parse("{ \"widgets\": [ { \"id\": ", Find, Theme, "x", out var p3));
        Assert.NotNull(p3);
        // an answer as long as a book doesn't hang the reader
        var started = DateTime.UtcNow;
        Assert.Null(DeskPlans.Parse(new string('{', 300_000), Find, Theme, "x", out _));
        Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(2), "an answer of braces took too long");
    }

    [Fact]
    public void Answers_KeepOnlyWhatExists()
    {
        var plan = Parse("""
            {
              "name": "  一個非常非常非常非常非常非常非常非常非常非常非常非常長的名字，超過四十個字的時候會被截短的那種名字  ",
              "theme": "neon-dreams",
              "look": { "accentColor": "#0Fc", "fontScale": 3, "radius": -4, "backgroundOpacity": 0.5, "style": "glass", "shadow": false, "font": "Comic Sans", "background": "red" },
              "widgets": [
                { "id": "fullwidget.clock", "region": "upper right", "size": "large", "settings": { "use24h": "true", "showSeconds": "yes", "timezone": "Asia/Taipei", "colour": "red" } },
                { "id": "deskwidgets.weather", "region": "右下", "size": "小", "settings": { "unit": "華氏", "city": 42 } },
                { "id": "fullwidget.calendar", "region": "middle", "settings": { "weekStart": "1" } },
                { "id": "fullwidget.notes", "region": "nowhere", "settings": { "fontSize": 99 } },
                { "id": "fullwidget.photoframe", "region": "LEFT_MIDDLE", "settings": { "folder": "C:\\Users\\someone\\Pictures", "interval": 1 } },
                { "id": "fullwidget.label", "region": "bottom center", "settings": { "color": "url(https://example.com/x)", "text": "加油" } },
                { "id": "someone.else", "region": "top" }
              ],
              "missing": [ "B 站粉絲數", { "what": "  ", "region": "left" }, { "what": "喝水提醒", "region": "lower left", "size": "s" } ],
              "avoid": [ "center", "middle right", "sky" ],
              "note": "寫論文時專心。"
            }
            """);
        Assert.Equal(40, plan.Name.Length);
        Assert.Null(plan.Theme); // not a theme that exists
        Assert.Contains("theme neon-dreams", plan.Dropped);
        Assert.Equal("#00ffcc", plan.Look["accentColor"].GetString());
        Assert.Equal(1.6, plan.Look["fontScale"].GetDouble());
        Assert.Equal(0, plan.Look["radius"].GetDouble());
        Assert.Equal(0.5, plan.Look["backgroundOpacity"].GetDouble());
        Assert.False(plan.Look["shadow"].GetBoolean());
        Assert.False(plan.Look.ContainsKey("style"));      // not one of its values
        Assert.False(plan.Look.ContainsKey("font"));       // not a tweak the AI may make
        Assert.False(plan.Look.ContainsKey("background")); // not #rrggbb

        Assert.Equal(new[] { "fullwidget.clock", "fullwidget.weather", "fullwidget.calendar", "fullwidget.notes", "fullwidget.photoframe", "fullwidget.label" }, plan.Widgets.Select(w => w.Id));
        Assert.Contains("someone.else", plan.Dropped);
        var clock = plan.Widgets[0];
        Assert.Equal("top-right", clock.Region);
        Assert.Equal("l", clock.Size);
        Assert.True(clock.Settings!["use24h"].GetBoolean());                // "true" read as true
        Assert.False(clock.Settings.ContainsKey("showSeconds"));            // "yes" isn't a toggle's value
        Assert.Equal("Asia/Taipei", clock.Settings["timezone"].GetString());
        Assert.False(clock.Settings.ContainsKey("colour"));                 // no such setting
        var weather = plan.Widgets[1];                                      // the old id, moved on
        Assert.Equal("bottom-right", weather.Region);
        Assert.Equal("s", weather.Size);
        Assert.Equal("f", weather.Settings!["unit"].GetString());            // the label given for the value
        Assert.False(weather.Settings.ContainsKey("city"));                 // a number for a text
        Assert.Equal(1, plan.Widgets[2].Settings!["weekStart"].GetInt32());  // "1" for 1
        Assert.Equal("center", plan.Widgets[2].Region);
        Assert.Null(plan.Widgets[3].Region);                                // FullWidget picks
        Assert.Equal(32, plan.Widgets[3].Settings!["fontSize"].GetDouble()); // within its range
        Assert.Equal("left", plan.Widgets[4].Region);
        Assert.False(plan.Widgets[4].Settings!.ContainsKey("folder"));      // a path on someone's PC: never
        Assert.Equal(3, plan.Widgets[4].Settings!["interval"].GetDouble());
        Assert.Equal("bottom", plan.Widgets[5].Region);
        Assert.False(plan.Widgets[5].Settings!.ContainsKey("color"));       // not a colour
        Assert.Equal("加油", plan.Widgets[5].Settings!["text"].GetString());

        Assert.Equal(new[] { "B 站粉絲數", "喝水提醒" }, plan.Missing.Select(m => m.What));
        Assert.Equal("bottom-left", plan.Missing[1].Region);
        Assert.Equal("s", plan.Missing[1].Size);
        Assert.Equal(new[] { "center", "right" }, plan.Avoid);
        Assert.Equal("寫論文時專心。", plan.Note);
    }

    [Fact]
    public void Answers_HaveLimits()
    {
        var many = string.Join(",", Enumerable.Range(0, 40).Select(_ => "{\"id\": \"fullwidget.clock\"}").Concat(Enumerable.Range(0, 30).Select(_ => "{\"id\": \"fullwidget.todo\"}")));
        var plan = Parse($"{{\"widgets\": [{many}], \"missing\": [{string.Join(",", Enumerable.Range(0, 20).Select(i => $"\"thing {i}\""))}]}}");
        Assert.Equal(1, plan.Widgets.Count(w => w.Id == "fullwidget.clock")); // the same one again adds nothing
        Assert.True(plan.Widgets.Count <= DeskPlans.MaxWidgets);
        // two of a widget set up differently (two time zones), not a third; a key given twice: the last counts
        var clocks = Parse("""{"widgets": [{"id": "fullwidget.clock", "settings": {"timezone": "Asia/Taipei"}}, {"id": "fullwidget.clock", "settings": {"timezone": "Europe/London", "timezone": "America/New_York"}}, {"id": "fullwidget.clock", "settings": {"timezone": "Asia/Tokyo"}}]}""");
        Assert.Equal(new[] { "Asia/Taipei", "America/New_York" }, clocks.Widgets.Select(w => w.Settings!["timezone"].GetString()));
        Assert.Equal(DeskPlans.MaxMissing, plan.Missing.Count);
        Assert.Equal("AI desk", plan.Name); // no name given
    }

    [Fact]
    public void Regions_AsAnswersCallThem()
    {
        foreach (var (said, ninth) in new (string?, string?)[]
        {
            ("top-left", "top-left"), ("Top Left", "top-left"), ("upper_right", "top-right"), ("left-top", "top-left"), ("top", "top"),
            ("top-center", "top"), ("center-left", "left"), ("middle right", "right"), ("centre", "center"), ("middle", "center"),
            ("bottom", "bottom"), ("lower left", "bottom-left"), ("左上", "top-left"), ("右下", "bottom-right"), ("中間", "center"), ("正中", "center"),
            ("上中", "top"), ("左", "left"), ("sky", null), ("", null), (null, null),
        })
            Assert.Equal(ninth, DeskPlans.RegionOf(said));
    }

    [Fact]
    public void Plans_GoBackToTheAiAsTheyStand()
    {
        var plan = Parse("{\"name\": \"N\", \"theme\": \"paper\", \"look\": {\"fontScale\": 1.3}, \"widgets\": [{\"id\": \"fullwidget.clock\", \"region\": \"top-left\", \"size\": \"l\", \"settings\": {\"use24h\": true}}], \"missing\": [\"喝水提醒\", \"課表\"]}");
        plan.Missing[0].Made = "my.water"; // made in the workshop: a widget now, not a wish
        var again = Parse(DeskPlans.ToJson(plan));
        Assert.Equal("N", again.Name);
        Assert.Equal("paper", again.Theme);
        Assert.Equal(1.3, again.Look["fontScale"].GetDouble());
        Assert.Equal("l", again.Widgets[0].Size);
        Assert.True(again.Widgets[0].Settings!["use24h"].GetBoolean());
        Assert.Equal("課表", Assert.Single(again.Missing).What);
    }

    // ───────────────────────── laying it out ─────────────────────────

    /// A work area in DIP: the screen in pixels at its scale, less a 48 DIP taskbar.
    static (string Name, double W, double H) Screen(string name, int px, int py, double scale) => (name, px / scale, py / scale - 48);

    static readonly (string Name, double W, double H)[] Screens =
    {
        Screen("1366×768 @100%", 1366, 768, 1),
        Screen("1920×1080 @100%", 1920, 1080, 1),
        Screen("2560×1440 @125%", 2560, 1440, 1.25),
        Screen("2560×1600 @150%", 2560, 1600, 1.5),
        Screen("3840×2160 @150%", 3840, 2160, 1.5),
        Screen("3840×2160 @200%", 3840, 2160, 2),
        Screen("3440×1440 @100%", 3440, 1440, 1),
        Screen("1080×1920 @100% (upright)", 1080, 1920, 1),
        Screen("1440×2560 @150% (upright)", 1440, 2560, 1.5),
    };

    /// What an AI would answer for the three sentences in the plan's done criteria.
    static readonly (string Sentence, string Answer)[] Sentences =
    {
        ("寫論文用的桌面，暗色、簡潔", """
            { "name": "論文", "theme": "instrument", "look": { "accentColor": "#7aa2f7" },
              "widgets": [
                { "id": "fullwidget.flipclock", "region": "top-right" }, { "id": "fullwidget.pomodoro", "region": "top-right" },
                { "id": "fullwidget.countdown", "region": "top-left", "settings": { "title": "交論文" } }, { "id": "fullwidget.todo", "region": "left" },
                { "id": "fullwidget.notes", "region": "bottom-left" }, { "id": "fullwidget.calendar", "region": "right", "size": "s" } ] }
            """),
        ("賽博朋克風的遊戲桌面", """
            { "name": "夜之城", "theme": "type", "look": { "accentColor": "#ff2bd6", "style": "frosted" },
              "widgets": [
                { "id": "fullwidget.sysinfo", "region": "top-left" }, { "id": "fullwidget.netspeed", "region": "top-left" }, { "id": "fullwidget.usage", "region": "top-left" },
                { "id": "fullwidget.analogclock", "region": "top-right", "size": "s" }, { "id": "fullwidget.pcinfo", "region": "bottom-right" },
                { "id": "fullwidget.media", "region": "bottom" }, { "id": "fullwidget.launcher", "region": "left" } ] }
            """),
        ("給長輩用，字大、只要時間天氣", """
            { "name": "大字桌面", "theme": "paper", "look": { "fontScale": 1.4 },
              "widgets": [
                { "id": "fullwidget.clock", "region": "top-left", "size": "l", "settings": { "use24h": true } },
                { "id": "fullwidget.weather", "region": "top-right", "size": "l" }, { "id": "fullwidget.forecast", "region": "bottom", "size": "l" } ] }
            """),
    };

    /// Faces where wallpapers have them: none, a portrait on the right, a group across the middle,
    /// and one in a corner the AI wanted.
    static IEnumerable<(string Name, List<R> Faces)> FacesOn(double w, double h) => new[]
    {
        ("no faces", new List<R>()),
        ("a portrait on the right", new List<R> { new(w * 0.68, h * 0.22, w * 0.09, h * 0.16) }),
        ("three across the middle", new List<R> { new(w * 0.3, h * 0.4, w * 0.06, h * 0.1), new(w * 0.47, h * 0.38, w * 0.06, h * 0.1), new(w * 0.64, h * 0.41, w * 0.06, h * 0.1) }),
        ("one in the top-left corner", new List<R> { new(w * 0.04, h * 0.05, w * 0.12, h * 0.2) }),
    };

    static List<PlanLayout.Card> Cards(DeskPlan plan, double w, double h) => plan.Widgets.Select(x =>
    {
        var e = Widgets[x.Id];
        var (cw, ch) = PlanLayout.SizeOf(e.Size, x.Size, w, h);
        return new PlanLayout.Card(cw, ch, e.Size.MinWidth, e.Size.MinHeight, Array.IndexOf(DeskPlans.Regions, x.Region ?? "center"));
    }).ToList();

    /// The done criteria: on every screen, for each sentence and each wallpaper, the widgets are
    /// on the screen (16 DIP in from its edges), 16 DIP apart, and none is on a face.
    [Fact]
    public void Layout_TheThreeSentencesOnEveryScreen()
    {
        int laid = 0, kept = 0, cards = 0;
        foreach (var (sentence, answer) in Sentences)
        {
            var plan = Parse(answer);
            foreach (var (screen, w, h) in Screens)
                foreach (var (wall, faces) in FacesOn(w, h))
                {
                    var list = Cards(plan, w, h);
                    var rects = PlanLayout.Arrange(list, w, h, faces, null, null, out int crowded);
                    string where = $"{sentence} · {screen} · {wall}";
                    Assert.True(crowded == 0, $"{where}: {crowded} crowded");
                    for (int i = 0; i < rects.Count; i++)
                    {
                        var r = rects[i];
                        // places are rounded to 0.1 DIP: within 0.06 of the line counts
                        Assert.True(r.X >= PlanLayout.Gap - 0.06 && r.Y >= PlanLayout.Gap - 0.06 && r.Right <= w - PlanLayout.Gap + 0.06 && r.Bottom <= h - PlanLayout.Gap + 0.06, $"{where}: {plan.Widgets[i].Id} {r} off the screen");
                        for (int j = i + 1; j < rects.Count; j++)
                            Assert.False(r.Near(rects[j], PlanLayout.Gap - 0.07), $"{where}: {plan.Widgets[i].Id} {r} and {plan.Widgets[j].Id} {rects[j]} too close");
                        foreach (var f in faces) Assert.False(r.Near(f, 0), $"{where}: {plan.Widgets[i].Id} {r} on a face {f}");
                        // in the ninth the AI wanted, unless a face or the others are in the way
                        if (WallLooks.NinthOf(r.Cx, r.Cy, w, h) == list[i].Ninth) kept++;
                        cards++;
                    }
                    laid++;
                }
        }
        output.WriteLine($"{laid} layouts, {cards} cards, {kept} in the ninth asked for ({100.0 * kept / cards:0}%)");
        Assert.True(kept > cards * 0.8, $"only {kept} of {cards} in their ninth");
    }

    [Fact]
    public void Layout_FromTheEdgeInwards()
    {
        var (_, w, h) = Screens[1]; // 1920 × 1032
        var plan = Parse(Sentences[0].Answer);
        var rects = PlanLayout.Arrange(Cards(plan, w, h), w, h, new List<R>(), null, null, out _);
        foreach (var (r, i) in rects.Select((r, i) => (r, i))) output.WriteLine($"{plan.Widgets[i].Id,-22} {plan.Widgets[i].Region,-12} {r}");
        var flip = rects[0];
        var pomo = rects[1];
        Assert.Equal(w - 16 - flip.W, flip.X, 1);   // against the top-right corner
        Assert.Equal(16, flip.Y, 1);
        Assert.Equal(flip.Bottom + 16, pomo.Y, 1);  // the next one of that corner right under it
        Assert.Equal(flip.Right, pomo.Right, 1);    // lined up on the screen's side
        Assert.Equal(16, rects[2].X, 1);            // top-left
        Assert.Equal(16, rects[2].Y, 1);
        Assert.Equal(16, rects[3].X, 1);            // left, in the middle of the screen's height
        Assert.InRange(rects[3].Cy, h / 3, h * 2 / 3);
        Assert.Equal(h - 16, rects[4].Bottom, 1);   // bottom-left
        Assert.Equal(w - 16, rects[5].Right, 1);    // right
    }

    /// A work area that isn't a whole number of DIP (2488 × 1600 pixels at 150%): the cards still
    /// go right against its edges and corners.
    [Fact]
    public void Layout_AgainstTheEdgesOfAnUnevenScreen()
    {
        double w = 2488 / 1.5, h = 1600 / 1.5;
        var plan = Parse(Sentences[0].Answer);
        var face = new R(1331.6, 301, 92.4, 122.1);
        var rects = PlanLayout.Arrange(Cards(plan, w, h), w, h, new List<R> { face }, null, null, out int crowded);
        foreach (var (r, i) in rects.Select((r, i) => (r, i))) output.WriteLine($"{plan.Widgets[i].Id,-22} {plan.Widgets[i].Region,-12} {r}");
        Assert.Equal(0, crowded);
        Assert.Equal(w - 16, rects[0].Right, 0);  // the clock in the top-right corner
        Assert.Equal(16, rects[0].Y, 1);
        Assert.Equal(h - 16, rects[4].Bottom, 0); // the notes in the bottom-left one
        Assert.Equal(16, rects[4].X, 1);
        Assert.Equal(w - 16, rects[5].Right, 0);  // the calendar against the right edge
        Assert.All(rects, r => Assert.False(r.Near(face, 0), $"{r} on the face"));
    }

    /// A face just below the clock in the top-right corner of a wide screen: the pomodoro, which
    /// wanted to go under the clock, moves into the clock's row, not to a nearer place below and
    /// to its left that lines up with nothing.
    [Fact]
    public void Layout_AMovedCardStaysInLineWithTheOneInItsCorner()
    {
        double w = 2352, h = 1080;
        var plan = Parse(Sentences[0].Answer);
        var face = new R(2137.5, 211.5, 102, 132);
        var rects = PlanLayout.Arrange(Cards(plan, w, h), w, h, new List<R> { face }, null, null, out int crowded);
        foreach (var (r, i) in rects.Select((r, i) => (r, i))) output.WriteLine($"{plan.Widgets[i].Id,-22} {plan.Widgets[i].Region,-12} {r}");
        Assert.Equal(0, crowded);
        var (clock, pomodoro) = (rects[0], rects[1]);
        Assert.Equal(w - 16, clock.Right, 0);
        Assert.Equal(16, clock.Y, 1);
        Assert.Equal(clock.Y, pomodoro.Y, 1);             // in the clock's row
        Assert.Equal(clock.X - 16, pomodoro.Right, 0);    // right beside it
        Assert.All(rects, r => Assert.False(r.Near(face, 0), $"{r} on the face"));
    }

    [Fact]
    public void Layout_AFullCornerSpillsIntoAnEmptyCalmNinth()
    {
        var (_, w, h) = Screens[0]; // 1366 × 720: a ninth is 455 × 240
        // five widgets in the top-left corner: they can't all stay there
        var cards = Enumerable.Range(0, 5).Select(_ => new PlanLayout.Card(300, 200, 120, 60, 0)).ToList();
        // the top is busy on the wallpaper; the left side is calm
        var detail = new double[] { 0.1, 0.9, 0.9, 0.05, 0.3, 0.3, 0.2, 0.3, 0.3 };
        var rects = PlanLayout.Arrange(cards, w, h, new List<R>(), detail, null, out int crowded);
        Assert.Equal(0, crowded);
        var ninths = rects.Select(r => WallLooks.NinthOf(r.Cx, r.Cy, w, h)).ToList();
        output.WriteLine(string.Join(" ", ninths.Select(n => DeskPlans.Regions[n])));
        Assert.Equal(0, ninths[0]);
        Assert.Contains(3, ninths);            // the calm one under it
        Assert.DoesNotContain(1, ninths.Take(2)); // not into the busy top first
    }

    [Fact]
    public void Layout_TooMuchForTheScreenIsSaidSo()
    {
        var (_, w, h) = Screens[0];
        var cards = Enumerable.Range(0, 16).Select(i => new PlanLayout.Card(420, 300, 300, 220, i % 9)).ToList();
        var rects = PlanLayout.Arrange(cards, w, h, new List<R>(), null, null, out int crowded);
        Assert.True(crowded > 0);
        Assert.All(rects, r => Assert.True(r.X >= 0 && r.Y >= 0 && r.Right <= w && r.Bottom <= h, $"{r} off the screen"));
    }

    [Fact]
    public void Layout_SizesWithinTheWidgetAndTheScreen()
    {
        var spec = new SizeSpec { Width = 300, Height = 150, MinWidth = 200, MinHeight = 100, MaxWidth = 360, MaxHeight = 400 };
        Assert.Equal((300.0, 150.0), PlanLayout.SizeOf(spec, "m", 1920, 1032));
        Assert.Equal((240.0, 120.0), PlanLayout.SizeOf(spec, "s", 1920, 1032));
        Assert.Equal((360.0, 195.0), PlanLayout.SizeOf(spec, "l", 1920, 1032)); // as wide as it allows
        var fixedSize = new SizeSpec { Width = 300, Height = 150, Resizable = false };
        Assert.Equal((300.0, 150.0), PlanLayout.SizeOf(fixedSize, "l", 1920, 1032));
        // never more than half the screen across: the same shape, smaller
        var wide = new SizeSpec { Width = 900, Height = 300, MinWidth = 100, MinHeight = 50, MaxWidth = 2000, MaxHeight = 2000 };
        var (ww, wh) = PlanLayout.SizeOf(wide, "l", 1366, 720);
        Assert.Equal(683, ww);
        Assert.Equal(Math.Round(683 * 300 / 900.0), wh);
    }

    // ───────────────────────── never smaller than the content needs ─────────────────────────

    static readonly string WidgetsDir = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../..", "widgets"));

    /// Every built-in widget's real "size" (widgets/*/widget.json).
    static List<(string Folder, SizeSpec Size)> BuiltinSizes() => Directory.GetDirectories(WidgetsDir)
        .Select(d => (Folder: Path.GetFileName(d), Manifest: Path.Combine(d, "widget.json")))
        .Where(x => File.Exists(x.Manifest))
        .Select(x => (x.Folder, JsonSerializer.Deserialize<WidgetManifest>(File.ReadAllText(x.Manifest), Json.File)!.Size))
        .ToList();

    [Fact]
    public void Layout_BuiltinSizesStayWithinTheirMinimum()
    {
        var sizes = BuiltinSizes();
        Assert.True(sizes.Count >= 38, $"only {sizes.Count} widgets found in {WidgetsDir}");
        foreach (var (folder, spec) in sizes)
        {
            Assert.True(spec.MinWidth <= spec.Width && spec.MinHeight <= spec.Height, $"{folder}: its minimum is bigger than its own size");
            // whatever the AI asks for, on a big screen and a small one, in all three sizes
            foreach (var (sw, sh) in new[] { (1920.0, 1032.0), (1366.0, 720.0) })
                foreach (var size in new[] { "s", "m", "l" })
                {
                    var (w, h) = PlanLayout.SizeOf(spec, size, sw, sh);
                    Assert.True(w >= spec.MinWidth && h >= spec.MinHeight, $"{folder} at \"{size}\" on {sw}×{sh} is {w} × {h}, less than its minimum");
                }
        }
        // whether each one's content fits at its minimum and at "s" is checked on screen: tests/e2e/widget-fit.mjs
    }

    [Fact]
    public void Layout_FloorIsTheSmallSize()
    {
        var spec = new SizeSpec { Width = 300, Height = 150, MinWidth = 160, MinHeight = 80, MaxWidth = 900, MaxHeight = 500 };
        // "s" is 240 × 120: a card of any size is shrunk no further
        Assert.Equal((240.0, 120.0), PlanLayout.FloorOf(spec, 300, 150, 1920, 1032));
        Assert.Equal((240.0, 120.0), PlanLayout.FloorOf(spec, 390, 195, 1920, 1032));
        // a card that is itself the small one, or smaller (a screen's limit), is its own floor
        Assert.Equal((240.0, 120.0), PlanLayout.FloorOf(spec, 240, 120, 1920, 1032));
        Assert.Equal((200.0, 100.0), PlanLayout.FloorOf(spec, 200, 100, 1920, 1032));
        // the widget's own minimum still counts, and one that can't be resized stays as it is
        var tall = new SizeSpec { Width = 300, Height = 150, MinWidth = 280, MinHeight = 140, MaxWidth = 900, MaxHeight = 500 };
        Assert.Equal((280.0, 140.0), PlanLayout.FloorOf(tall, 300, 150, 1920, 1032));
        var fixedSize = new SizeSpec { Width = 300, Height = 150, Resizable = false };
        Assert.Equal((300.0, 150.0), PlanLayout.FloorOf(fixedSize, 300, 150, 1920, 1032));
    }

    [Fact]
    public void Layout_CrowdedCardsAreShrunkOnlyToTheSmallSize()
    {
        // twelve countdowns at "m" on a small screen: more than fit, so they shrink, but never below
        // what "s" would be (and a card that still doesn't fit is left crowded instead)
        var spec = new SizeSpec { Width = 280, Height = 180, MinWidth = 180, MinHeight = 110, MaxWidth = 700, MaxHeight = 500, Grow = 1 };
        double w = 1366, h = 720;
        var (cw, ch) = PlanLayout.SizeOf(spec, "m", w, h);
        var (fw, fh) = PlanLayout.FloorOf(spec, cw, ch, w, h);
        var cards = Enumerable.Range(0, 12).Select(i => new PlanLayout.Card(cw, ch, fw, fh, i % 9)).ToList();
        var rects = PlanLayout.Arrange(cards, w, h, new List<R>(), null, null, out _);
        foreach (var r in rects)
            Assert.True(r.W >= fw - 0.5 && r.H >= fh - 0.5, $"{r} is smaller than the small size {fw} × {fh}");
        Assert.Contains(rects, r => r.W < cw); // and some did shrink
    }

    // ───────────────────────── what the AI is told ─────────────────────────

    static DeskPrompts.Facts Facts(WallLook? wall = null, bool picture = false) => new(1920, 1032, 1,
        new[] { new DeskPrompts.Theme("instrument", "量被畫出來", "煙燻石墨玻璃卡片", "dark", false), new DeskPrompts.Theme("someone.neon", "Neon", "", "dark", true) },
        "instrument", wall, picture,
        Widgets.Values.Append(new PlanEntry { Id = "someone.bili", Name = "B 站粉絲", Size = new SizeSpec { Width = 260, Height = 120 }, Installed = false }).ToList(), "zh-TW");

    [Fact]
    public void Prompt_SaysWhatTheAiMayUse()
    {
        var wall = new WallLook
        {
            Detail = new[] { 0.05, 0.1, 0.6, 0.05, 0.2, 0.7, 0.1, 0.1, 0.1 }, Light = new[] { 0.2, 0.2, 0.8, 0.2, 0.5, 0.8, 0.1, 0.1, 0.1 },
            Faces = new List<R> { new(1500, 300, 100, 120) }, FacesChecked = true, Colors = new() { "#223344" }, Accent = "#5fa8d3", Picture = new byte[] { 1, 2, 3 },
        };
        var msgs = DeskPrompts.Ask(Facts(wall), "寫論文用的桌面，暗色、簡潔");
        Assert.Equal(2, msgs.Count);
        Assert.Equal("system", msgs[0].Role);
        Assert.Contains("```json", msgs[0].Text);
        Assert.Contains("Traditional Chinese", msgs[0].Text);
        var data = msgs[1].Text;
        output.WriteLine(data);
        Assert.Contains("\"id\":\"fullwidget.clock\"", data);
        Assert.Contains("\"use24h\":\"toggle\"", data);
        Assert.Contains("\"unit\":\"select: \\\"c\\\"|\\\"f\\\"\"", data);   // its values
        Assert.Contains("\"fontSize\":\"number 10–32\"", data);
        Assert.DoesNotContain("\"folder\"", data);                       // a path on someone's PC isn't offered
        Assert.Contains("\"id\":\"someone.bili\",\"name\":\"B 站粉絲\"", data);
        Assert.Contains("\"market\":true", data);                       // the market's, not installed
        Assert.Contains("\"top-right\":\"busy, light\"", data);
        Assert.Contains("\"faces\":[\"right\"]", data);                  // the face at 1550, 360 is in the right ninth
        Assert.Contains("\"suggestedAccent\":\"#5fa8d3\"", data);
        Assert.EndsWith("寫論文用的桌面，暗色、簡潔", data);
        Assert.Null(msgs[1].Png);                                       // no picture unless asked for
        Assert.DoesNotContain("avoid", msgs[0].Text);

        var seeing = DeskPrompts.Ask(Facts(wall, picture: true), "x");
        Assert.Equal(wall.Picture, seeing[1].Png);
        // a model that sees looks at the picture itself: nothing FullWidget made of it
        Assert.DoesNotContain("WALLPAPER", seeing[1].Text);
        Assert.DoesNotContain("suggestedAccent", seeing[1].Text);
        Assert.DoesNotContain("\"avoid\"", seeing[0].Text);

        Assert.Contains("WALLPAPER: none", DeskPrompts.Ask(Facts(), "x")[1].Text);
    }

    [Fact]
    public void Prompt_AnotherSentenceChangesThePlanAsItStands()
    {
        var plan = Parse(Sentences[2].Answer);
        var msgs = DeskPrompts.Change(Facts(), "給長輩用", new[] { "換成暗色" }, plan, "時鐘再大一點");
        Assert.Equal(4, msgs.Count);
        Assert.Equal("assistant", msgs[2].Role);
        Assert.Contains("\"fullwidget.clock\"", msgs[2].Text);
        Assert.Contains("換成暗色", msgs[3].Text);
        Assert.Contains("時鐘再大一點", msgs[3].Text);
        Assert.Contains("whole JSON", msgs[3].Text);

        var copied = DeskPrompts.ForCopy(Facts(new WallLook { Picture = new byte[] { 1 } }, picture: true), "給長輩用", new[] { "換成暗色" }, plan, "時鐘再大一點");
        Assert.Contains("The desktop so far", copied);
        Assert.Contains("時鐘再大一點", copied);
        Assert.DoesNotContain("avoid", copied); // nothing is attached to a copied text
    }

    // ───────────────────────── looking at a wallpaper ─────────────────────────

    /// A picture: calm on the left (one flat colour), busy on the right (noise), and a red patch.
    static string Picture(TempData data, int w = 1200, int h = 680)
    {
        var file = Path.Combine(data.Dir, "wall.png");
        Directory.CreateDirectory(data.Dir);
        using var bmp = new Bitmap(w, h);
        var rnd = new Random(7);
        for (int y = 0; y < h; y += 2)
            for (int x = 0; x < w; x += 2)
            {
                var c = x < w / 2 ? Color.FromArgb(30, 34, 44) : Color.FromArgb(rnd.Next(256), rnd.Next(256), rnd.Next(256));
                if (x > w * 0.05 && x < w * 0.2 && y > h * 0.7 && y < h * 0.9) c = Color.FromArgb(220, 40, 40);
                for (int dy = 0; dy < 2; dy++) for (int dx = 0; dx < 2; dx++) bmp.SetPixel(x + dx, y + dy, c);
            }
        bmp.Save(file, ImageFormat.Png);
        return file;
    }

    [Fact]
    public async Task Wallpaper_CalmBusyAndItsColour()
    {
        using var data = new TempData();
        var file = Picture(data);
        var screen = new Rectangle(0, 0, 1920, 1080);
        var work = new Rectangle(0, 0, 1920, 1032);
        var look = await WallLooks.AnalyzeAsync(file, "fill", screen, work, 1);
        Assert.NotNull(look);
        output.WriteLine($"detail {string.Join(" ", look!.Detail)}; light {string.Join(" ", look.Light)}; accent {look.Accent}; colours {string.Join(" ", look.Colors)}; faces {look.Faces.Count} (checked {look.FacesChecked})");
        foreach (int n in new[] { 0, 3 }) Assert.Equal("calm", look.DetailWord(n));
        foreach (int n in new[] { 2, 5, 8 }) Assert.Equal("busy", look.DetailWord(n));
        Assert.Equal("dark", look.LightWord(0));
        Assert.NotNull(look.Accent);
        var (hue, _, _) = WallLooks.Hsl(Convert.ToInt32(look.Accent![1..3], 16), Convert.ToInt32(look.Accent[3..5], 16), Convert.ToInt32(look.Accent[5..7], 16));
        Assert.True(hue < 20 || hue > 340, $"accent {look.Accent} isn't the red in it");
        Assert.Empty(look.Faces);
        Assert.NotNull(look.Picture);
        using (var pic = Image.FromStream(new MemoryStream(look.Picture!))) Assert.Equal(640, pic.Width);

        // shown "center" on a bigger screen, the picture is in the middle and black around it
        var centred = await WallLooks.AnalyzeAsync(file, "center", new Rectangle(0, 0, 3200, 1800), new Rectangle(0, 0, 3200, 1752), 1);
        Assert.Equal("dark", centred!.LightWord(0));
        Assert.True(centred.Detail[0] < 0.05, "the corner shows the black around the picture");

        Assert.Null(await WallLooks.AnalyzeAsync(Path.Combine(data.Dir, "none.jpg"), "fill", screen, work, 1));
        File.WriteAllText(Path.Combine(data.Dir, "not.jpg"), "not a picture");
        Assert.Null(await WallLooks.AnalyzeAsync(Path.Combine(data.Dir, "not.jpg"), "fill", screen, work, 1));
    }

    /// A portrait Windows ships with (Settings' account page), on a landscape: Windows' face
    /// detector finds it, and it is put where the screen shows it for each way of fitting.
    [Fact]
    public async Task Wallpaper_FacesWhereTheScreenShowsThem()
    {
        var portrait = @"C:\Windows\SystemApps\MicrosoftWindows.Client.Photon_cw5n1h2txyewy\Public\wsxpacks\Account\assets\assets\images\portrait-lighting.png";
        if (!File.Exists(portrait)) { output.WriteLine("no portrait on this Windows: skipped"); return; }
        using var data = new TempData();
        Directory.CreateDirectory(data.Dir);
        var file = Path.Combine(data.Dir, "faces.jpg");
        using (var bmp = new Bitmap(1920, 1080))
        using (var g = Graphics.FromImage(bmp))
        using (var face = Image.FromFile(portrait))
        {
            using var sky = new System.Drawing.Drawing2D.LinearGradientBrush(new Rectangle(0, 0, 1920, 1080), Color.FromArgb(140, 190, 230), Color.FromArgb(60, 120, 80), 90f);
            g.FillRectangle(sky, 0, 0, 1920, 1080);
            g.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBicubic;
            g.DrawImage(face, 1340, 260, 420, 420); // the face is about (1490–1610, 300–420)
            bmp.Save(file, ImageFormat.Jpeg);
        }
        var look = await WallLooks.AnalyzeAsync(file, "fill", new Rectangle(0, 0, 1920, 1080), new Rectangle(0, 0, 1920, 1032), 1);
        if (look is not { FacesChecked: true }) { output.WriteLine("this Windows can't look for faces: skipped"); return; }
        var f = Assert.Single(look.Faces);
        output.WriteLine($"fill: {f}");
        Assert.InRange(f.Cx, 1480, 1620);
        Assert.InRange(f.Cy, 300, 430);
        Assert.Contains(DeskPlans.Regions[WallLooks.NinthOf(f.Cx, f.Cy, 1920, 1032)], new[] { "top-right", "right" }); // it's across the line

        // at 150% on a 2560 × 1600 screen, filled: wider than the picture, so its top and bottom are cut
        var big = await WallLooks.AnalyzeAsync(file, "fill", new Rectangle(0, 0, 2560, 1600), new Rectangle(0, 0, 2560, 1528), 1.5);
        var fb = Assert.Single(big!.Faces);
        double k = Math.Max(2560 / 1920.0, 1600 / 1080.0), ox = (2560 - 1920 * k) / 2;
        output.WriteLine($"fill at 150%: {fb}");
        Assert.InRange(fb.Cx, (1490 * k + ox) / 1.5, (1610 * k + ox) / 1.5);

        // fitted on an upright screen it's small, in the middle band
        var upright = await WallLooks.AnalyzeAsync(file, "fit", new Rectangle(0, 0, 1080, 1920), new Rectangle(0, 0, 1080, 1872), 1);
        if (upright!.Faces.Count > 0)
        {
            var fu = upright.Faces[0];
            output.WriteLine($"fit, upright: {fu}");
            Assert.InRange(fu.Cy, 1920 / 2 - 1080 * 1080 / 1920 / 2, 1920 / 2);
        }

        // and the layout keeps every widget off it
        var plan = Parse("{\"widgets\": [{\"id\": \"fullwidget.weather\", \"region\": \"top-right\", \"size\": \"l\"}, {\"id\": \"fullwidget.clock\", \"region\": \"top-right\"}, {\"id\": \"fullwidget.calendar\", \"region\": \"right\"}]}");
        var rects = PlanLayout.Arrange(Cards(plan, 1920, 1032), 1920, 1032, look.Faces, look.Detail, null, out int crowded);
        Assert.Equal(0, crowded);
        Assert.All(rects, r => Assert.False(r.Near(f, 0), $"{r} on the face"));
    }

    // ───────────────────────── a model that sees the screen places them itself ─────────────────────────

    [Fact]
    public void Boxes_AsAnswersGiveThem()
    {
        var plan = Parse("""
            { "widgets": [
                { "id": "fullwidget.clock", "box": [74, 3, 23, 16], "region": "top-right" },
                { "id": "fullwidget.weather", "box": { "x": "3%", "y": 5, "width": 20, "height": 18 } },
                { "id": "fullwidget.todo", "box": [0.05, 0.4, 0.15, 0.3] },
                { "id": "fullwidget.notes", "box": [95, -5, 20, 10] },
                { "id": "fullwidget.calendar", "box": [10, 10, 0, 20] },
                { "id": "fullwidget.pomodoro", "box": "top right" },
                { "id": "fullwidget.countdown", "box": [10, 10, 20] } ],
              "missing": [ { "what": "喝水提醒", "box": [3, 70, 15, 12], "region": "bottom-left" } ] }
            """);
        Assert.Equal(new[] { 74.0, 3, 23, 16 }, plan.Widgets[0].Box);
        Assert.Equal(new[] { 3.0, 5, 20, 18 }, plan.Widgets[1].Box);   // an object, and "3%"
        Assert.Equal(new[] { 5.0, 40, 15, 30 }, plan.Widgets[2].Box);  // fractions of 1
        Assert.Equal(new[] { 80.0, 0, 20, 10 }, plan.Widgets[3].Box);  // kept on the screen
        Assert.Null(plan.Widgets[4].Box);                              // no width
        Assert.Null(plan.Widgets[5].Box);
        Assert.Null(plan.Widgets[6].Box);
        Assert.Equal(new[] { 3.0, 70, 15, 12 }, plan.Missing[0].Box);

        // the plan goes back with the boxes only to a model that sees, and where they are now
        plan.Widgets[0].Placed = new[] { 70.0, 2, 23, 16 };
        var seen = DeskPlans.ToJson(plan, boxes: true);
        Assert.Contains("70", seen.Split("fullwidget.clock")[1].Split('}')[0]);
        Assert.Equal(new[] { 70.0, 2, 23, 16 }, Parse(seen).Widgets[0].Box);
        Assert.DoesNotContain("\"region\"", seen); // the boxes, not the ninths
        Assert.DoesNotContain("\"box\"", DeskPlans.ToJson(plan));
    }

    static PlanLayout.Card Boxed(double x, double y, double w, double h, double W = 1920, double H = 1032) =>
        new(w, h, 120, 60, WallLooks.NinthOf(x + w / 2, y + h / 2, W, H), new R(x, y, w, h));

    [Fact]
    public void Boxes_StayExactlyWhereTheAiPutThem()
    {
        double w = 1920, h = 1032;
        var face = new R(1400, 300, 110, 140);
        var cards = new List<PlanLayout.Card>
        {
            Boxed(1500, 40, 320, 160),   // 0
            Boxed(1560, 120, 300, 170),  // 1: on the one above, as the AI drew it
            Boxed(-30, 600, 280, 300),   // 2: off the screen's edge: kept on the screen
            Boxed(1380, 330, 220, 220),  // 3: on the face, as the AI drew it
            new(300, 150, 120, 60, 6),   // 4: no box: bottom-left, by its ninth, clear of the others
            Boxed(760, 40, 400, 120),    // 5: in the top middle: not centred again
            Boxed(1700, 950, 300, 120),  // 6: past the bottom-right corner
        };
        var rects = PlanLayout.Arrange(cards, w, h, new List<R> { face }, null, null, out int crowded);
        foreach (var (r, i) in rects.Select((r, i) => (r, i))) output.WriteLine($"{i} {r}");
        Assert.Equal(0, crowded);
        Assert.Equal(new R(1500, 40, 320, 160), rects[0]);
        Assert.Equal(new R(1560, 120, 300, 170), rects[1]);
        Assert.Equal(new R(0, 600, 280, 300), rects[2]);
        Assert.Equal(new R(1380, 330, 220, 220), rects[3]);
        Assert.Equal(new R(760, 40, 400, 120), rects[5]);
        Assert.Equal(new R(1620, 912, 300, 120), rects[6]);
        // FullWidget's own card goes around them all, and off the face
        Assert.Equal(6, WallLooks.NinthOf(rects[4].Cx, rects[4].Cy, w, h));
        Assert.False(rects[4].Near(face, 0));
        for (int j = 0; j < rects.Count; j++) if (j != 4) Assert.False(rects[4].Near(rects[j], 15.9), $"4 {rects[4]} and {j} {rects[j]} too close");
    }

    [Fact]
    public void Boxes_AtASizeTheWidgetAllows()
    {
        var spec = new SizeSpec { Width = 300, Height = 150, MinWidth = 200, MinHeight = 100, MaxWidth = 360, MaxHeight = 400 };
        Assert.Equal((250.0, 180.0), PlanLayout.SizeOfBox(spec, 250, 180, 1920, 1032));
        Assert.Equal((200.0, 100.0), PlanLayout.SizeOfBox(spec, 40, 20, 1920, 1032));    // not smaller than it goes
        Assert.Equal((360.0, 400.0), PlanLayout.SizeOfBox(spec, 900, 900, 1920, 1032));  // nor bigger
        Assert.Equal((300.0, 150.0), PlanLayout.SizeOfBox(new SizeSpec { Width = 300, Height = 150, Resizable = false }, 500, 90, 1920, 1032));
        var wide = new SizeSpec { Width = 900, Height = 300, MinWidth = 100, MinHeight = 50, MaxWidth = 2000, MaxHeight = 2000 };
        Assert.Equal((1200.0, 300.0), PlanLayout.SizeOfBox(wide, 1200, 300, 1366, 720)); // as big as the AI wants it
        Assert.Equal((1366.0, 720.0), PlanLayout.SizeOfBox(wide, 1600, 900, 1366, 720)); // but on the screen
    }

    /// A plain picture of a work area, as WallLook keeps it (640 across).
    static byte[] Png(int w = 640, int h = 344)
    {
        using var bmp = new Bitmap(w, h);
        using (var g = Graphics.FromImage(bmp)) g.Clear(Color.FromArgb(60, 90, 120));
        using var ms = new MemoryStream();
        bmp.Save(ms, ImageFormat.Png);
        return ms.ToArray();
    }

    [Fact]
    public void Prompt_AModelThatSeesDrawsTheBoxes()
    {
        var wall = new WallLook { Picture = Png(), Colors = new() { "#3c5a78" } };
        var msgs = DeskPrompts.Ask(Facts(wall, picture: true), "寫論文用的桌面");
        output.WriteLine(msgs[0].Text);
        Assert.Contains("\"box\": [", msgs[0].Text);
        Assert.Contains("grid on it (every 10%", msgs[0].Text);
        Assert.Contains("changes nothing", msgs[0].Text);             // it's the AI's layout
        Assert.Contains("What makes a desktop look good", msgs[0].Text); // and how to make it good
        Assert.Contains("Line them up", msgs[0].Text);
        Assert.Contains("One leads", msgs[0].Text);
        Assert.DoesNotContain("\"avoid\"", msgs[0].Text);
        Assert.DoesNotContain("\"region\"", msgs[0].Text);
        Assert.DoesNotContain("WALLPAPER", msgs[0].Text);
        Assert.DoesNotMatch(@"\{[A-Z_]+\}", msgs[0].Text);           // every placeholder filled
        Assert.DoesNotContain("\n\n- ", msgs[0].Text.Replace("\r\n", "\n").Split("Rules:")[1].Split("What makes")[0]); // no gap in the list
        Assert.DoesNotContain("FullWidget works out the exact positions", msgs[0].Text);
        Assert.DoesNotContain("WALLPAPER", msgs[1].Text);             // nor what FullWidget made of the picture
        Assert.DoesNotContain("suggestedAccent", msgs[1].Text);
        Assert.Contains("\"pct\":[15.6,14.5]", msgs[1].Text); // the clock, 300 × 150 of 1920 × 1032
        // the picture with a grid on it, the same size
        using (var sent = new Bitmap(new MemoryStream(msgs[1].Png!)))
        using (var was = new Bitmap(new MemoryStream(wall.Picture)))
        {
            Assert.Equal(640, sent.Width);
            Assert.Equal(344, sent.Height);
            Assert.NotEqual(was.GetPixel(320, 100), sent.GetPixel(320, 100)); // the 50% line
            Assert.Equal(was.GetPixel(300, 200), sent.GetPixel(300, 200));    // between lines
        }

        // not seeing: the ninths, as before, and no picture
        var blind = DeskPrompts.Ask(Facts(wall), "x");
        Assert.Contains("FullWidget works out the exact positions", blind[0].Text);
        Assert.Contains("WALLPAPER tells", blind[0].Text);
        Assert.DoesNotContain("What makes a desktop look good", blind[0].Text);
        Assert.Contains("WALLPAPER:", blind[1].Text);
        Assert.DoesNotContain("\"box\"", blind[0].Text);
        Assert.DoesNotContain("\"pct\"", blind[1].Text);
        Assert.Null(blind[1].Png);
        Assert.DoesNotContain("\"box\"", DeskPrompts.ForCopy(Facts(wall, picture: true), "x"));

        // another sentence: the desk as it is now goes too, the boxes numbered over the screen
        var plan = Parse("""{ "widgets": [ { "id": "fullwidget.clock", "box": [74, 3, 23, 16] }, { "id": "fullwidget.todo", "region": "left" } ] }""");
        plan.Widgets[0].Placed = new[] { 74.0, 3, 16, 15 };
        plan.Widgets[1].Placed = new[] { 2.0, 30, 15, 29 };
        var change = DeskPrompts.Change(Facts(wall, picture: true), "寫論文用的桌面", Array.Empty<string>(), plan, "時鐘放左上");
        Assert.Equal(4, change.Count);
        Assert.Contains("\"box\"", change[2].Text);
        Assert.Contains("1 fullwidget.clock, 2 fullwidget.todo", change[3].Text);
        Assert.EndsWith("keep what this doesn't change.", change[3].Text);
        using (var now = new Bitmap(new MemoryStream(change[3].Png!)))
        {
            var inBox = now.GetPixel((int)(0.78 * 640), (int)(0.06 * 344));
            Assert.True(inBox.GetBrightness() < 0.25f, $"the clock's box isn't drawn ({inBox})");
        }
        Assert.Null(DeskPrompts.Change(Facts(wall), "x", Array.Empty<string>(), plan, "y")[3].Png);
    }
}
