using System.Drawing;
using System.Text.Json;
using FullWidget.Core;
using FullWidget.Windows;
using Xunit;

namespace FullWidget.Tests;

/// The gap widgets are lined up with (設定 → 組件間距): how a dragged card snaps to it
/// (Windows/SnapLayout.cs), and the setting itself (AppConfig.SnapGap).
public class SnapGapTests
{
    static readonly Rectangle Work = new(0, 0, 1920, 1040);

    /// Where a card dropped at `card` lands, in physical pixels, with lines within 8 px.
    static Rectangle Drop(Rectangle card, int gap, params Rectangle[] peers) => SnapLayout.Snap(card, Work, peers, gap, reach: 8).Card;

    // 12 is the default; 15 is 12 DIP at 125% (odd: split unevenly, still exact); 0 lets cards touch
    [Theory]
    [InlineData(12)]
    [InlineData(15)]
    [InlineData(0)]
    [InlineData(40)]
    public void Side_by_side_cards_end_up_one_gap_apart(int gap)
    {
        var peer = new Rectangle(400, 300, 200, 100);
        // dropped a few pixels off to the right of it
        var card = Drop(new Rectangle(peer.Right + gap + 5, 303, 150, 80), gap, peer);
        Assert.Equal(peer.Right + gap, card.Left);
        Assert.Equal(peer.Top, card.Top); // edges still line up exactly
        // and under it
        card = Drop(new Rectangle(404, peer.Bottom + gap - 6, 150, 80), gap, peer);
        Assert.Equal(peer.Bottom + gap, card.Top);
        Assert.Equal(peer.Left, card.Left);
        // and to its left, the far side
        card = Drop(new Rectangle(peer.Left - gap - 150 + 4, 296, 150, 80), gap, peer);
        Assert.Equal(peer.Left - gap, card.Right);
    }

    [Theory]
    [InlineData(12)]
    [InlineData(15)]
    [InlineData(0)]
    [InlineData(40)]
    public void A_card_stays_one_gap_from_the_screen_edges(int gap)
    {
        var card = Drop(new Rectangle(gap + 4, gap - 3, 150, 80), gap);
        Assert.Equal((gap, gap), (card.Left, card.Top));
        card = Drop(new Rectangle(Work.Right - gap - 150 - 5, Work.Bottom - gap - 80 + 2, 150, 80), gap);
        Assert.Equal((Work.Right - gap, Work.Bottom - gap), (card.Right, card.Bottom));
    }

    [Theory]
    [InlineData(12)]
    [InlineData(15)]
    public void Resizing_stops_one_gap_short_of_the_card_beside_it(int gap)
    {
        var peer = new Rectangle(700, 300, 200, 100);
        var card = new Rectangle(400, 300, 300 - gap - 6, 100); // its right edge dragged to 6 px short
        var (snapped, _) = SnapLayout.Snap(card, Work, [peer], gap, reach: 8, SnapLayout.Edges.Right, new Size(50, 50), new Size(1000, 1000));
        Assert.Equal(peer.Left - gap, snapped.Right);
        Assert.Equal(card.Left, snapped.Left); // the other edge stays
    }

    [Fact]
    public void The_setting_is_12_unless_changed_and_kept_in_range()
    {
        var c = new AppConfig();
        Assert.Equal(12, c.SnapGap);
        Assert.Equal(12, c.Gap);
        c.SnapGap = 24;
        Assert.Equal(24, c.Gap);
        c.SnapGap = -5;   // config.json edited by hand
        Assert.Equal(0, c.Gap);
        c.SnapGap = 500;
        Assert.Equal(AppConfig.MaxSnapGap, c.Gap);
        c.SnapGap = double.NaN;
        Assert.Equal(12, c.Gap);
    }

    [Fact]
    public void The_setting_is_saved_and_read_back()
    {
        var json = JsonSerializer.Serialize(new AppConfig { SnapGap = 20 }, Json.File);
        using var doc = JsonDocument.Parse(json);
        Assert.Equal(20, doc.RootElement.GetProperty("snapGap").GetDouble());
        Assert.False(doc.RootElement.TryGetProperty("gap", out _)); // what's used, not stored
        Assert.Equal(20, JsonSerializer.Deserialize<AppConfig>(json, Json.File)!.Gap);
        // a config.json from before the setting: the default
        Assert.Equal(12, JsonSerializer.Deserialize<AppConfig>("""{ "version": 2 }""", Json.File)!.Gap);
    }
}
