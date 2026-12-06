using System.Text.Json;
using FullWidget.Core;
using static FullWidget.Native.Win32;

namespace FullWidget.Windows;

/// FullWidget's own windows (the control center, the two workshops, the docs) open where they were
/// last: the same size, on the same screen, maximized if they were. The first time, and when that
/// screen is gone, they open in the middle of the screen under the mouse.
///
/// Kept in LocalDir\windows.json, not config.json: it's about this PC's screens, so a backup taken
/// to another PC doesn't carry it.
static class WindowPlace
{
    /// Where a window was: its bounds when not maximized, in physical pixels, and the DPI of its
    /// screen then (Windows' scale can change in between: the size follows it).
    public sealed record Spot
    {
        public int X { get; set; }
        public int Y { get; set; }
        public int Width { get; set; }
        public int Height { get; set; }
        public int Dpi { get; set; } = 96;
        public bool Maximized { get; set; }
    }

    static string FilePath => Path.Combine(Paths.LocalDir, "windows.json");
    static Dictionary<string, Spot>? spots;

    static Dictionary<string, Spot> Spots
    {
        get
        {
            if (spots != null) return spots;
            try { spots = JsonSerializer.Deserialize<Dictionary<string, Spot>>(File.ReadAllText(FilePath), Json.File); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or JsonException) { /* none yet, or unreadable: the usual places */ }
            return spots ??= new();
        }
    }

    /// Puts the window where it was last (from OnLoad, before it shows), then keeps track of it.
    /// `size` and `min` are in DIP; `nudge` (DIP) moves the first-time place down and right, so the
    /// docs don't cover the control center exactly.
    public static void Apply(Form form, string key, Size size, Size min, int nudge = 0)
    {
        Spots.TryGetValue(key, out var saved);
        var cursor = Cursor.Position;
        var (r, max) = Where(saved, Screen.AllScreens.Select(s => s.WorkingArea).ToArray(), Screen.FromPoint(cursor).WorkingArea,
            p => DpiAt(p.X, p.Y), DpiAt(cursor.X, cursor.Y), size, nudge);
        form.Bounds = r;
        // onto a screen with another scale, Windows resizes it on the way: put it right once it's there
        if (form.Bounds != r) form.Bounds = r;
        double s = form.DeviceDpi / 96.0;
        form.MinimumSize = new Size((int)(min.Width * s), (int)(min.Height * s));
        if (max) form.WindowState = FormWindowState.Maximized;
        Track(form, key);
    }

    /// Where a window goes. With a last place: there, the size following the screen's scale if that
    /// changed, pulled onto the screen it was mostly on. Without one, or when no screen is left where
    /// it was: in the middle of `fallback` (the screen under the mouse), at its last size or else
    /// `size` (DIP), within the screen.
    internal static (Rectangle Bounds, bool Maximized) Where(Spot? saved, Rectangle[] screens, Rectangle fallback,
        Func<Point, int> dpiAt, int fallbackDpi, Size size, int nudge = 0)
    {
        if (saved is { Width: > 0, Height: > 0 })
        {
            var was = new Rectangle(saved.X, saved.Y, saved.Width, saved.Height);
            var on = screens.Select(s => (s, a: Area(Rectangle.Intersect(s, was)))).Where(x => x.a > 0).OrderByDescending(x => x.a).Select(x => x.s).FirstOrDefault();
            if (!on.IsEmpty)
            {
                var part = Rectangle.Intersect(on, was);
                int dpi = dpiAt(new Point(part.X + part.Width / 2, part.Y + part.Height / 2));
                return (Inside(new Rectangle(was.Location, Scaled(was.Size, saved.Dpi, dpi)), on, dpi), saved.Maximized);
            }
            return (Inside(Centred(fallback, Scaled(was.Size, saved.Dpi, fallbackDpi)), fallback, fallbackDpi), saved.Maximized);
        }
        double k = fallbackDpi / 96.0;
        var px = new Size(Math.Min((int)(size.Width * k), fallback.Width - 40), Math.Min((int)(size.Height * k), fallback.Height - 40));
        var r = Centred(fallback, px);
        r.Offset((int)(nudge * k), (int)(nudge * k));
        return (Inside(r, fallback, fallbackDpi), false);
    }

    static long Area(Rectangle r) => r.IsEmpty ? 0 : (long)r.Width * r.Height;

    static Size Scaled(Size s, int fromDpi, int toDpi) => fromDpi <= 0 || fromDpi == toDpi ? s
        : new Size((int)Math.Round(s.Width * (double)toDpi / fromDpi), (int)Math.Round(s.Height * (double)toDpi / fromDpi));

    static Rectangle Centred(Rectangle wa, Size s) => new(wa.Left + (wa.Width - s.Width) / 2, wa.Top + (wa.Height - s.Height) / 2, s.Width, s.Height);

    /// The window moved onto the screen and no bigger than it. A window's bounds include an
    /// invisible border for resizing (about 7 px at 100%) on the left, right and bottom, so a window
    /// against those edges reaches that far past them and stays put; the top, with the title bar,
    /// stays on the screen.
    static Rectangle Inside(Rectangle r, Rectangle wa, int dpi)
    {
        int slack = (int)Math.Round(8 * dpi / 96.0);
        var room = Rectangle.FromLTRB(wa.Left - slack, wa.Top, wa.Right + slack, wa.Bottom + slack);
        int w = Math.Min(r.Width, room.Width), h = Math.Min(r.Height, room.Height);
        return new Rectangle(Math.Clamp(r.X, room.Left, room.Right - w), Math.Clamp(r.Y, room.Top, room.Bottom - h), w, h);
    }

    /// Writes down where the window is a moment after it's moved or resized (so quitting from the
    /// tray, which doesn't close it, still finds it there), and when it closes.
    static void Track(Form form, string key)
    {
        var soon = new System.Windows.Forms.Timer { Interval = 500 };
        soon.Tick += (_, _) => { soon.Stop(); Keep(form, key); };
        void Moved(object? sender, EventArgs e) { soon.Stop(); soon.Start(); }
        form.LocationChanged += Moved;
        form.SizeChanged += Moved;
        form.FormClosing += (_, _) => { soon.Stop(); Keep(form, key); };
        form.Disposed += (_, _) => soon.Dispose();
    }

    static void Keep(Form form, string key)
    {
        if (form.IsDisposed || form.WindowState == FormWindowState.Minimized) return;
        bool max = form.WindowState == FormWindowState.Maximized;
        var r = max ? form.RestoreBounds : form.Bounds;
        if (r.Width <= 0 || r.Height <= 0) return;
        var spot = new Spot { X = r.X, Y = r.Y, Width = r.Width, Height = r.Height, Dpi = form.DeviceDpi, Maximized = max };
        if (Spots.TryGetValue(key, out var was) && was == spot) return;
        Spots[key] = spot;
        try
        {
            Directory.CreateDirectory(Paths.LocalDir);
            Json.WriteAtomic(FilePath, JsonSerializer.Serialize(Spots, Json.File));
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            Log.Warn($"Windows: couldn't write down where the windows are ({ex.Message})");
        }
    }
}
