using System.Drawing;
using FullWidget.Shell;
using Xunit;

namespace FullWidget.Tests;

/// Which widgets another window covers (Shell/CoverWatch.cs): one window above the widget that
/// takes in its whole card. The windows come top to bottom, as Windows stacks them.
public class CoverWatchTests
{
    static readonly IntPtr Browser = 1, Notepad = 2, Clock = 10, Weather = 11;

    static CoverWatch.Top Win(IntPtr h, int x, int y, int w, int hgt) => new(h, new Rectangle(x, y, w, hgt));
    static CoverWatch.Top Card(IntPtr h) => new(h, null);

    static readonly Dictionary<IntPtr, Rectangle> Cards = new()
    {
        [Clock] = new Rectangle(1800, 100, 300, 200),
        [Weather] = new Rectangle(1800, 320, 300, 200),
    };

    [Fact]
    public void AMaximizedWindowAboveCoversEveryCardUnderIt()
    {
        var found = CoverWatch.Find([Win(Browser, 0, 0, 2400, 1032), Card(Clock), Card(Weather)], Cards);
        Assert.Equal(Browser, found[Clock]);
        Assert.Equal(Browser, found[Weather]);
    }

    [Fact]
    public void AWindowUnderTheCardDoesNotCoverIt()
    {
        // a "normal" layer widget brought to the front sits above the browser
        var found = CoverWatch.Find([Card(Clock), Win(Browser, 0, 0, 2400, 1032), Card(Weather)], Cards);
        Assert.False(found.ContainsKey(Clock));
        Assert.True(found.ContainsKey(Weather));
    }

    [Fact]
    public void ACardThatPeeksOutIsNotCovered()
    {
        // the window ends 10 px into the clock: the rest of it is in sight
        var found = CoverWatch.Find([Win(Browser, 0, 0, 1810, 1032), Card(Clock)], Cards);
        Assert.Empty(found);
    }

    [Fact]
    public void TwoWindowsSideBySideDoNotAddUp()
    {
        // each hides half the card; only one window taking in all of it counts (what's between
        // them, a gap or a shadow, may still show)
        var found = CoverWatch.Find([Win(Browser, 0, 0, 1950, 1032), Win(Notepad, 1950, 0, 450, 1032), Card(Clock)], Cards);
        Assert.Empty(found);
    }

    [Fact]
    public void WindowsThatHideNothingAreLookedThrough()
    {
        // invisible, see-through or our own windows come with no cover
        var found = CoverWatch.Find([new CoverWatch.Top(Notepad, null), Win(Browser, 0, 0, 2400, 1032), Card(Clock)], Cards);
        Assert.Equal(Browser, found[Clock]);
    }

    [Fact]
    public void TheTopmostOfTwoCoversIsNamed()
    {
        var found = CoverWatch.Find([Win(Notepad, 1700, 50, 600, 500), Win(Browser, 0, 0, 2400, 1032), Card(Clock)], Cards);
        Assert.Equal(Notepad, found[Clock]);
    }

    [Fact]
    public void ItStopsOnceEveryCardHasBeenSeen()
    {
        int looked = 0;
        IEnumerable<CoverWatch.Top> Windows()
        {
            looked++; yield return Win(Browser, 0, 0, 2400, 1032);
            looked++; yield return Card(Clock);
            looked++; yield return Card(Weather);
            for (int i = 0; i < 100; i++) { looked++; yield return Win(100 + i, 0, 0, 10, 10); }
        }
        CoverWatch.Find(Windows(), Cards);
        Assert.Equal(3, looked);
    }
}
