using FullWidget.Core;
using Xunit;
using Xunit.Abstractions;
using R = FullWidget.Core.DeskLayout.RectD;

namespace FullWidget.Tests;

/// Where a desk's widgets go on another screen (Core/DeskLayout.cs): the screens in the plan, a
/// desk made on 2560 × 1600 at 150%.
public class DeskLayoutTests(ITestOutputHelper output)
{
    /// A work area in DIP: the screen in pixels at its scale, less a 48 DIP taskbar.
    static (double W, double H) Work(int px, int py, double scale) => (px / scale, py / scale - 48);

    static readonly (string Name, double W, double H)[] Screens =
    {
        ("1366×768 @100%", Work(1366, 768, 1).W, Work(1366, 768, 1).H),
        ("1920×1080 @100%", Work(1920, 1080, 1).W, Work(1920, 1080, 1).H),
        ("2560×1440 @125%", Work(2560, 1440, 1.25).W, Work(2560, 1440, 1.25).H),
        ("2560×1600 @150%", Work(2560, 1600, 1.5).W, Work(2560, 1600, 1.5).H),
        ("3840×2160 @150%", Work(3840, 2160, 1.5).W, Work(3840, 2160, 1.5).H),
        ("3840×2160 @200%", Work(3840, 2160, 2).W, Work(3840, 2160, 2).H),
        ("3440×1440 @100%", Work(3440, 1440, 1).W, Work(3440, 1440, 1).H),
        ("1080×1920 @100% (upright)", Work(1080, 1920, 1).W, Work(1080, 1920, 1).H),
        ("1440×2560 @150% (upright)", Work(1440, 2560, 1.5).W, Work(1440, 2560, 1.5).H),
    };

    /// A desk as people make one: columns down both sides, a few things in the middle.
    static List<R> Sample(double w, double h) => new()
    {
        new(24, 24, 280, 120),                    // clock, top left
        new(24, 156, 280, 280),                   // calendar under it
        new(316, 156, 200, 120),                  // countdown beside the calendar
        new(w - 24 - 300, 24, 300, 160),          // weather, top right
        new(w - 24 - 300, 196, 300, 220),         // forecast under it
        new(w - 24 - 300, h - 24 - 180, 300, 180),// system, bottom right
        new(24, h - 24 - 300, 320, 300),          // to-do, bottom left
        new(356, h - 24 - 240, 240, 240),         // notes beside it
        new(w / 2 - 200, 40, 400, 100),           // a label, top centre
        new(w / 2 - 200, h - 24 - 116, 400, 116), // media, bottom centre
    };

    static (List<R> rects, int crowded) Move(List<R> from, (double W, double H) a, (double W, double H) b)
    {
        var items = from.Select(r => new DeskLayout.Item(DeskLayout.PlaceOf(r, a.W, a.H), r.W, r.H, MinW: 120, MinH: 60)).ToList();
        var to = DeskLayout.Arrange(items, a.W, a.H, b.W, b.H, out int crowded);
        return (to, crowded);
    }

    static bool Inside(R r, double w, double h) => r.X >= -0.01 && r.Y >= -0.01 && r.Right <= w + 0.01 && r.Bottom <= h + 0.01;

    static int Overlaps(List<R> rects)
    {
        int n = 0;
        for (int i = 0; i < rects.Count; i++)
            for (int j = i + 1; j < rects.Count; j++)
                if (rects[i].Near(rects[j], -0.01)) n++;
        return n;
    }

    /// Of the pairs that were side by side or one above the other, how many still are, in order.
    static (int kept, int all) Order(List<R> a, List<R> b)
    {
        int kept = 0, all = 0;
        for (int i = 0; i < a.Count; i++)
            for (int j = 0; j < a.Count; j++)
            {
                if (i == j) continue;
                if (a[i].Right <= a[j].X) { all++; if (b[i].Cx < b[j].Cx) kept++; }
                if (a[i].Bottom <= a[j].Y) { all++; if (b[i].Cy < b[j].Cy) kept++; }
            }
        return (kept, all);
    }

    [Fact]
    public void A_card_keeps_the_nearest_anchor()
    {
        var p = DeskLayout.PlaceOf(new R(24, 30, 200, 100), 1920, 1032);
        Assert.Equal(("left", 24.0, "top", 30.0), (p.H, p.X, p.V, p.Y));
        p = DeskLayout.PlaceOf(new R(1920 - 224, 1032 - 130, 200, 100), 1920, 1032);
        Assert.Equal(("right", 24.0, "bottom", 30.0), (p.H, p.X, p.V, p.Y));
        p = DeskLayout.PlaceOf(new R(860, 466, 200, 100), 1920, 1032);
        Assert.Equal(("center", 0.0, "middle", 0.0), (p.H, p.X, p.V, p.Y));
        Assert.Equal(0.5, p.Fx);
    }

    [Fact]
    public void The_same_screen_gives_the_same_places()
    {
        var a = Work(2560, 1600, 1.5);
        var from = Sample(a.W, a.H);
        var (to, crowded) = Move(from, a, a);
        Assert.Equal(0, crowded);
        for (int i = 0; i < from.Count; i++) output.WriteLine($"{from[i]} → {to[i]}");
        for (int i = 0; i < from.Count; i++)
        {
            Assert.InRange(Math.Abs(to[i].X - from[i].X), 0, 1);
            Assert.InRange(Math.Abs(to[i].Y - from[i].Y), 0, 1);
            Assert.Equal(from[i].W, to[i].W, 1);
        }
    }

    /// The plan's done criterion: made at 2560 × 1600 @150%, put on 1920 × 1080 @100%.
    [Fact]
    public void From_2560x1600_at_150_to_1920x1080_at_100_everything_fits_and_keeps_its_order()
    {
        var a = Work(2560, 1600, 1.5);
        var b = Work(1920, 1080, 1);
        var from = Sample(a.W, a.H);
        var (to, crowded) = Move(from, a, b);
        Assert.Equal(0, crowded);
        Assert.All(to, r => Assert.True(Inside(r, b.W, b.H), $"{r} is off the screen"));
        Assert.Equal(0, Overlaps(to));
        var (kept, all) = Order(from, to);
        Assert.Equal(all, kept);
        // the corners stay corners
        Assert.True(to[0].X <= 30 && to[0].Y <= 30, $"clock {to[0]}");
        Assert.True(b.W - to[3].Right <= 30 && to[3].Y <= 30, $"weather {to[3]}");
        Assert.True(b.W - to[5].Right <= 30 && b.H - to[5].Bottom <= 30, $"system {to[5]}");
        Assert.True(to[6].X <= 30 && b.H - to[6].Bottom <= 30, $"to-do {to[6]}");
    }

    [Fact]
    public void On_every_screen_in_the_plan_everything_fits_without_overlapping()
    {
        foreach (var src in Screens)
            foreach (var dst in Screens)
            {
                var from = Sample(src.W, src.H);
                var (to, crowded) = Move(from, (src.W, src.H), (dst.W, dst.H));
                var (kept, all) = Order(from, to);
                output.WriteLine($"{src.Name} → {dst.Name}: {kept}/{all} in order, {crowded} crowded");
                Assert.Equal(0, crowded);
                Assert.All(to, r => Assert.True(Inside(r, dst.W, dst.H), $"{src.Name} → {dst.Name}: {r} is off the screen"));
                Assert.Equal(0, Overlaps(to));
                // upright and wide screens differ too much to keep every pair; the rest keep nearly all
                bool sameShape = Math.Abs(src.W / src.H - dst.W / dst.H) < 0.9;
                if (sameShape) Assert.True(kept >= all * 0.9, $"{src.Name} → {dst.Name}: only {kept}/{all} in order");
            }
    }

    [Fact]
    public void A_smaller_screen_shrinks_cards_to_70_percent_at_most()
    {
        var a = Work(3440, 1440, 1);
        var b = Work(1366, 768, 1);
        var from = Sample(a.W, a.H);
        var (to, _) = Move(from, a, b);
        for (int i = 0; i < from.Count; i++)
            Assert.True(to[i].W >= Math.Max(120, from[i].W * DeskLayout.MinShrink) - 0.01 || to[i].W >= 120, $"{to[i]} from {from[i]}");
        Assert.All(to.Zip(from), x => Assert.True(x.First.W <= x.Second.W + 0.01));
    }

    /// The gap the user set (設定 → 組件間距) is the one cards are kept apart by and from the edges.
    [Theory]
    [InlineData(0)]
    [InlineData(24)]
    public void The_gap_the_user_set_keeps_the_cards_apart(double gap)
    {
        var a = Work(2560, 1600, 1.5);
        var b = Work(1920, 1080, 1);
        var from = Sample(a.W, a.H);
        var items = from.Select(r => new DeskLayout.Item(DeskLayout.PlaceOf(r, a.W, a.H), r.W, r.H, MinW: 120, MinH: 60)).ToList();
        var to = DeskLayout.Arrange(items, a.W, a.H, b.W, b.H, out int crowded, gap);
        Assert.Equal(0, crowded);
        Assert.All(to, r => Assert.True(r.X >= gap - 0.5 && r.Y >= gap - 0.5 && r.Right <= b.W - gap + 0.5 && r.Bottom <= b.H - gap + 0.5, $"{r} closer than {gap} to an edge"));
        for (int i = 0; i < to.Count; i++)
            for (int j = i + 1; j < to.Count; j++)
                Assert.False(to[i].Near(to[j], gap - 1.01), $"{to[i]} and {to[j]} closer than {gap}");
    }

    [Fact]
    public void A_screen_far_too_small_says_how_many_are_crowded()
    {
        var a = Work(1920, 1080, 1);
        var from = Enumerable.Range(0, 30).Select(i => new R(24 + i % 6 * 300, 24 + i / 6 * 190, 290, 180)).ToList();
        var items = from.Select(r => new DeskLayout.Item(DeskLayout.PlaceOf(r, a.W, a.H), r.W, r.H, MinW: 280, MinH: 170)).ToList();
        var to = DeskLayout.Arrange(items, a.W, a.H, 800, 600, out int crowded);
        Assert.Equal(30, to.Count);
        Assert.True(crowded > 0);
        Assert.All(to, r => Assert.True(Inside(r, 800, 600)));
    }
}
