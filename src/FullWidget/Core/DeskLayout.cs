using FullWidget.Windows;

namespace FullWidget.Core;

/// Where the widgets of a desk (.fwdesk, Core/Desks.cs) go on another screen.
///
/// A card's place is kept as the anchor nearest to it: left, centre or right across, top, middle
/// or bottom down, and how far from it, in DIP; and, in case, where its centre is as a share of
/// the work area. On another screen each card goes to the same distance from its anchor. A smaller
/// work area brings the cards closer by the same share and shrinks them with it, to 70% at most
/// (smaller still, they only move closer). Then they are pulled inside the screen, moved apart
/// where they overlap, and lined up the way arrange mode lines them up (Windows/SnapLayout.cs).
/// All rectangles here are in DIP from the top-left corner of the work area.
static class DeskLayout
{
    /// Between cards and from the screen's edges, as arrange mode leaves it unless the user set
    /// another (AppConfig.SnapGap, passed to Arrange).
    public const double Gap = AppConfig.DefaultSnapGap;
    /// How far a smaller screen shrinks the cards.
    public const double MinShrink = 0.7;
    /// How close a card must be to a line to be lined up with it.
    const double Reach = 8;

    public readonly record struct RectD(double X, double Y, double W, double H)
    {
        public double Right => X + W;
        public double Bottom => Y + H;
        public double Cx => X + W / 2;
        public double Cy => Y + H / 2;
        /// Closer than `gap` to the other one (touching counts when gap is 0).
        public bool Near(RectD o, double gap) => X < o.Right + gap && o.X < Right + gap && Y < o.Bottom + gap && o.Y < Bottom + gap;
        public override string ToString() => $"({X:0.#},{Y:0.#} {W:0.#}×{H:0.#})";
    }

    /// One card to place: where it was, its size there, and the sizes its widget allows.
    public sealed record Item(DeskPlace Place, double Width, double Height,
        double MinW = 32, double MinH = 32, double MaxW = 4000, double MaxH = 4000);

    /// The anchor nearest to a card on a work area of w × h.
    public static DeskPlace PlaceOf(RectD card, double w, double h)
    {
        var (hz, x) = Nearest(card.X, w - card.Right, card.Cx - w / 2, "left", "right");
        var (vt, y) = Nearest(card.Y, h - card.Bottom, card.Cy - h / 2, "top", "bottom");
        return new DeskPlace
        {
            H = hz, X = Math.Round(x, 1), V = vt, Y = Math.Round(y, 1),
            Fx = Math.Round(card.Cx / w, 4), Fy = Math.Round(card.Cy / h, 4),
        };
    }

    static (string, double) Nearest(double fromStart, double fromEnd, double fromCentre, string start, string end)
    {
        if (Math.Abs(fromCentre) < fromStart && Math.Abs(fromCentre) < fromEnd) return (start == "left" ? "center" : "middle", fromCentre);
        return fromStart <= fromEnd ? (start, fromStart) : (end, fromEnd);
    }

    /// What the cards of a desk made on a work area of fromW × fromH become on one of toW × toH.
    /// crowded: how many could not be kept apart from the others (a screen far too small).
    /// gap: between cards and from the screen's edges.
    public static List<RectD> Arrange(IReadOnlyList<Item> items, double fromW, double fromH, double toW, double toH, out int crowded, double gap = Gap)
    {
        if (fromW <= 0 || fromH <= 0) (fromW, fromH) = (toW, toH);
        double kx = Math.Min(1, toW / fromW), ky = Math.Min(1, toH / fromH);
        double ks = Math.Clamp(Math.Min(kx, ky), MinShrink, 1);
        var want = items.Select(it => Want(it, kx, ky, ks, toW, toH, gap)).ToList();
        var placed = Separate(want, items, toW, toH, gap, out crowded);
        // lined up again where things changed: brought closer on a smaller screen, or moved apart;
        // on a screen as big or bigger, each card keeps its exact distance from its anchor
        bool scaled = kx < 1 || ky < 1;
        LineUp(placed, Enumerable.Range(0, placed.Count).Select(i => scaled || placed[i] != want[i]).ToArray(), toW, toH, gap);
        return placed;
    }

    /// Where a card would go before it is kept inside and apart.
    static RectD Want(Item it, double kx, double ky, double ks, double toW, double toH, double gap)
    {
        double w = Size(it.Width * ks, it.MinW, it.MaxW, toW, gap), h = Size(it.Height * ks, it.MinH, it.MaxH, toH, gap);
        var p = it.Place;
        double x = p.H switch
        {
            "left" => p.X * kx,
            "right" => toW - p.X * kx - w,
            "center" => toW / 2 + p.X * kx - w / 2,
            _ => p.Fx * toW - w / 2,
        };
        double y = p.V switch
        {
            "top" => p.Y * ky,
            "bottom" => toH - p.Y * ky - h,
            "middle" => toH / 2 + p.Y * ky - h / 2,
            _ => p.Fy * toH - h / 2,
        };
        return Inside(new RectD(x, y, w, h), toW, toH, gap);
    }

    /// A size within the widget's limits and, where the limits allow, within the screen.
    static double Size(double want, double min, double max, double room, double gap) =>
        Math.Max(min, Math.Min(Math.Min(want, max), room - 2 * gap));

    /// Pulled inside the work area, one gap from its edges (or centred, when it can't fit).
    static RectD Inside(RectD r, double w, double h, double gap)
    {
        double x = r.W + 2 * gap > w ? (w - r.W) / 2 : Math.Clamp(r.X, gap, w - gap - r.W);
        double y = r.H + 2 * gap > h ? (h - r.H) / 2 : Math.Clamp(r.Y, gap, h - gap - r.H);
        return r with { X = x, Y = y };
    }

    /// Bigger cards keep their place first; one that overlaps those already placed goes to the
    /// nearest spot that is free, lined up with the edges around it, and only when there is none
    /// is it made smaller (to its widget's smallest), or, as a last resort, left overlapping.
    static List<RectD> Separate(List<RectD> want, IReadOnlyList<Item> items, double w, double h, double gap, out int crowded)
    {
        crowded = 0;
        var result = new RectD[want.Count];
        var done = new List<RectD>();
        foreach (int i in Enumerable.Range(0, want.Count).OrderByDescending(i => want[i].W * want[i].H).ThenBy(i => i))
        {
            var r = want[i];
            RectD? spot = Free(r, done, gap) ? r : null;
            for (int shrink = 0; spot == null && shrink < 4; shrink++)
            {
                spot = NearestFree(r, done, w, h, gap);
                if (spot != null) break;
                double nw = Math.Max(items[i].MinW, r.W * 0.9), nh = Math.Max(items[i].MinH, r.H * 0.9);
                if (nw >= r.W && nh >= r.H) break; // as small as it goes
                r = Inside(r with { X = r.X + (r.W - nw) / 2, Y = r.Y + (r.H - nh) / 2, W = nw, H = nh }, w, h, gap);
            }
            if (spot == null) { crowded++; spot = r; }
            result[i] = spot.Value;
            done.Add(spot.Value);
        }
        return result.ToList();
    }

    // a gap of 0 lets cards touch: closer than "touching" is what's not free
    static bool Free(RectD r, List<RectD> others, double gap) => others.All(o => !r.Near(o, gap - 0.01));

    /// The free spot nearest to r: its sides against the screen's edges or one gap from the other
    /// cards' sides, or lined up with them.
    static RectD? NearestFree(RectD r, List<RectD> done, double w, double h, double gap)
    {
        var xs = new HashSet<double> { r.X, gap, w - gap - r.W };
        var ys = new HashSet<double> { r.Y, gap, h - gap - r.H };
        foreach (var o in done)
        {
            xs.UnionWith(new[] { o.Right + gap, o.X - gap - r.W, o.X, o.Right - r.W });
            ys.UnionWith(new[] { o.Bottom + gap, o.Y - gap - r.H, o.Y, o.Bottom - r.H });
        }
        RectD? best = null;
        double bestD = double.MaxValue;
        foreach (var x in xs)
            foreach (var y in ys)
            {
                var c = Inside(r with { X = x, Y = y }, w, h, gap);
                double d = (c.X - r.X) * (c.X - r.X) + (c.Y - r.Y) * (c.Y - r.Y);
                if (d >= bestD || !Free(c, done, gap)) continue;
                best = c;
                bestD = d;
            }
        return best;
    }

    /// The cards picked lined up with the nearby lines arrange mode would snap them to (the screen's edges
    /// and centre, the other cards' edges and centres), when that keeps it inside and apart.
    static void LineUp(List<RectD> cards, bool[] which, double w, double h, double gap)
    {
        var work = new Rectangle(0, 0, (int)Math.Floor(w), (int)Math.Floor(h));
        for (int pass = 0; pass < 2; pass++)
            for (int i = 0; i < cards.Count; i++)
            {
                if (!which[i]) continue;
                var others = cards.Where((_, j) => j != i).ToList();
                var card = new Rectangle((int)Math.Round(cards[i].X), (int)Math.Round(cards[i].Y), (int)Math.Round(cards[i].W), (int)Math.Round(cards[i].H));
                var (snapped, _) = SnapLayout.Snap(card, work, others.Select(o => new Rectangle((int)Math.Round(o.X), (int)Math.Round(o.Y), (int)Math.Round(o.W), (int)Math.Round(o.H))).ToList(),
                    gap: (int)Math.Round(gap), reach: (int)Reach);
                var r = cards[i] with { X = snapped.X, Y = snapped.Y };
                if (r.X >= gap - 0.5 && r.Y >= gap - 0.5 && r.Right <= w - gap + 0.5 && r.Bottom <= h - gap + 0.5 && others.All(o => !r.Near(o, gap - 1.01)))
                    cards[i] = r;
            }
    }
}
