using System.Drawing;
using FullWidget.Windows;
using Xunit;

namespace FullWidget.Tests;

/// Where FullWidget's own windows open (Windows/WindowPlace.cs): where they were last, unless
/// that screen is gone or Windows' scale changed.
public class WindowPlaceTests
{
    // two screens side by side, the taskbar at the bottom of each
    static readonly Rectangle Left = new(0, 0, 1920, 1040), Right = new(1920, 0, 1920, 1040);
    static readonly Size Usual = new(1120, 740);

    static (Rectangle Bounds, bool Maximized) Place(WindowPlace.Spot? saved, Rectangle[]? screens = null, int dpi = 96, int fallbackDpi = 96, int nudge = 0)
        => WindowPlace.Where(saved, screens ?? [Left, Right], Left, _ => dpi, fallbackDpi, Usual, nudge);

    static WindowPlace.Spot Spot(int x, int y, int w, int h, int dpi = 96, bool max = false) => new() { X = x, Y = y, Width = w, Height = h, Dpi = dpi, Maximized = max };

    [Fact]
    public void The_first_time_it_opens_in_the_middle_at_its_usual_size()
    {
        Assert.Equal((new Rectangle(400, 150, 1120, 740), false), Place(null));
        // at 125% the usual size is 1400 × 925 pixels
        Assert.Equal(new Rectangle(260, 57, 1400, 925), Place(null, fallbackDpi: 120).Bounds);
        // the docs sit a little lower and to the right
        Assert.Equal(new Rectangle(424, 174, 1120, 740), Place(null, nudge: 24).Bounds);
    }

    [Fact]
    public void It_opens_where_it_was_left_at_the_size_it_was()
    {
        Assert.Equal((new Rectangle(100, 60, 1300, 900), false), Place(Spot(100, 60, 1300, 900)));
        // on the other screen too
        Assert.Equal(new Rectangle(2100, 80, 1000, 700), Place(Spot(2100, 80, 1000, 700)).Bounds);
        // maximized, if it was (the bounds are where it goes back to)
        Assert.Equal((new Rectangle(100, 60, 1300, 900), true), Place(Spot(100, 60, 1300, 900, max: true)));
    }

    [Fact]
    public void Against_the_edges_it_stays_put()
    {
        // a window's bounds reach about 7 px past the screen on the left, right and bottom (the invisible border)
        Assert.Equal(new Rectangle(-7, 0, 1000, 1047), Place(Spot(-7, 0, 1000, 1047)).Bounds);
        Assert.Equal(new Rectangle(927, 0, 1000, 700), Place(Spot(927, 0, 1000, 700), [Left]).Bounds);
    }

    [Fact]
    public void Partly_off_the_screen_it_comes_back_on()
    {
        // mostly on the left screen, its right part where no screen is any more
        Assert.Equal(new Rectangle(928, 100, 1000, 700), Place(Spot(1500, 100, 1000, 700), [Left]).Bounds);
        // above the top: the title bar comes back
        Assert.Equal(new Rectangle(200, 0, 1000, 700), Place(Spot(200, -150, 1000, 700)).Bounds);
        // bigger than the screen now: no bigger than it
        var r = Place(Spot(0, 0, 2400, 1400), [Left]).Bounds;
        Assert.True(r.Width <= 1920 + 16 && r.Height <= 1040 + 8 && r.Top == 0, r.ToString());
    }

    [Fact]
    public void When_its_screen_is_gone_it_opens_in_the_middle_of_this_one_at_its_size()
    {
        Assert.Equal(new Rectangle(460, 170, 1000, 700), Place(Spot(2100, 80, 1000, 700), [Left]).Bounds);
    }

    [Fact]
    public void When_the_scale_changed_the_size_follows_it()
    {
        // left at 100%, the screen now at 150%: half again as big, from the same corner
        Assert.Equal(new Rectangle(100, 60, 1500, 900), Place(Spot(100, 60, 1000, 600, dpi: 96), dpi: 144).Bounds);
        // and back down
        Assert.Equal(new Rectangle(100, 60, 1000, 600), Place(Spot(100, 60, 1500, 900, dpi: 144), dpi: 96).Bounds);
    }

    [Fact]
    public void A_place_that_makes_no_sense_is_ignored()
    {
        Assert.Equal(new Rectangle(400, 150, 1120, 740), Place(Spot(100, 60, 0, 0)).Bounds);
    }
}
