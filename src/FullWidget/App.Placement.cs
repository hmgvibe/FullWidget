using FullWidget.Core;
using FullWidget.Native;
using FullWidget.Windows;
using Microsoft.Win32;

namespace FullWidget;

/// Placement: where widgets go, keeping them on a screen, and screens, sessions and power changing.
sealed partial class App
{
    // ───────────────────────── placement ─────────────────────────

    /// Picks a spot on the primary screen that doesn't overlap other widgets, filling columns
    /// from the top-right corner.
    Point FindFreeSpot(double widthDip, double heightDip)
    {
        var wa = Screen.PrimaryScreen!.WorkingArea;
        double scale = Win32.DpiAt(wa.X + 1, wa.Y + 1) / 96.0;
        int w = (int)(widthDip * scale), h = (int)(heightDip * scale);
        int gap = (int)(20 * scale), step = (int)(20 * scale);
        // open widgets count where they show now (a stand-in spot, if their monitor is missing)
        var taken = Config.Data.Instances.Select(i =>
        {
            if (windows.TryGetValue(i.Id, out var open)) return Rectangle.Inflate(open.CardRect(), gap, gap);
            double s = Win32.DpiAt(i.X, i.Y) / 96.0;
            return Rectangle.Inflate(new Rectangle(i.X, i.Y, (int)(i.Width * s), (int)(i.Height * s)), gap, gap);
        }).ToList();

        // FullWidget's own windows open now (the control center the widget was added from, a
        // workshop): a widget put under one wouldn't be seen, nor its own setup if it shows one
        // (when they leave no such spot, the one they cover least)
        var ours = new Form?[] { controlCenter, workshop, handshop }
            .Where(f => f is { IsDisposed: false, Visible: true, WindowState: not FormWindowState.Minimized })
            .Select(f => f!.Bounds).ToList();
        Point? best = null;
        long least = long.MaxValue;
        for (int x = wa.Right - gap - w; x >= wa.Left + gap && least > 0; x -= step)
            for (int y = wa.Top + gap; y + h <= wa.Bottom - gap && least > 0; y += step)
            {
                var r = new Rectangle(x, y, w, h);
                if (taken.Any(t => t.IntersectsWith(r))) continue;
                long covered = ours.Sum(o => { var i = Rectangle.Intersect(o, r); return (long)i.Width * i.Height; });
                if (covered < least) { least = covered; best = r.Location; }
            }
        return best ?? new Point(wa.Left + (wa.Width - w) / 2, wa.Top + (wa.Height - h) / 2);
    }

    /// Moves a widget that sticks out of its monitor's work area back inside it, as little as
    /// that takes (after it was made bigger in the control center, or asked to show where it is).
    /// One whose monitor is missing stays where it is.
    public void KeepOnScreen(WidgetWindow w)
    {
        if (w.Away != null) return;
        var card = w.CardRect();
        var wa = Screen.FromRectangle(card).WorkingArea;
        int x = Math.Max(wa.Left, Math.Min(card.X, wa.Right - card.Width));
        int y = Math.Max(wa.Top, Math.Min(card.Y, wa.Bottom - card.Height));
        if (x == card.X && y == card.Y) return;
        Log.Info($"Instance {w.Cfg.Id}: moved into the screen, ({card.X},{card.Y}) → ({x},{y})");
        w.MoveCardTo(x, y);
    }

    /// Whether a card at (x, y) of this size would be usefully visible on some monitor now.
    static bool OnSomeScreen(int x, int y, double widthDip, double heightDip)
    {
        double scale = Win32.DpiAt(x, y) / 96.0;
        var card = new Rectangle(x, y, (int)(widthDip * scale), (int)(heightDip * scale));
        return Win32.WorkAreas().Any(wa =>
        {
            var i = Rectangle.Intersect(wa, card);
            return i.Width >= 40 && i.Height >= 40;
        });
    }

    /// Null while the monitor a widget was placed on is there. When it is missing (turned off,
    /// unplugged) the widget hides with it, and this is a spot on a monitor that is there, for
    /// arrange mode and the shortcuts (see WidgetWindow.Away). The saved place is never
    /// overwritten, so the widget shows there again once that monitor returns.
    Point? StandIn(InstanceConfig inst, Point? current)
    {
        if (OnSomeScreen(inst.X, inst.Y, inst.Width, inst.Height)) return null;
        if (current is { } c && OnSomeScreen(c.X, c.Y, inst.Width, inst.Height)) return c;
        var spot = FindFreeSpot(inst.Width, inst.Height);
        Log.Info($"Instance {inst.Id}: its monitor at ({inst.X},{inst.Y}) is missing; hidden until it is back");
        return spot;
    }

    /// Monitors came or went. Windows also shuffles windows around by itself then, so every
    /// widget is put back where it belongs. Monitors waking up can take a moment to settle, so
    /// this runs again a little later.
    void OnDisplayChanged(object? sender, EventArgs e) => Post(ScreensChanged);

    void ScreensChanged()
    {
        screensSeen = ScreensNow();
        PlaceAll();
        displaySettle.Stop();
        displaySettle.Start();
    }

    // The monitors as they are: each one's work area. Checked every second or two as well, for a
    // change .NET didn't pass on (it can miss one while the PC is locked).
    string screensSeen = "";
    static string ScreensNow() => string.Join(",", Win32.WorkAreas().Select(r => $"{r.X} {r.Y} {r.Width} {r.Height}").Order());
    void WatchScreens()
    {
        var now = ScreensNow();
        if (now == screensSeen) return;
        bool first = screensSeen.Length == 0;
        screensSeen = now;
        if (first) return;
        Log.Info($"Screens changed: {now}");
        ScreensChanged();
    }

    /// Unlocked, or back from sleep: the monitors may have come and gone meanwhile.
    void OnSessionSwitch(object? sender, SessionSwitchEventArgs e)
    {
        if (e.Reason is SessionSwitchReason.SessionUnlock or SessionSwitchReason.ConsoleConnect) Post(() => { Health?.Quiet(TimeSpan.FromMinutes(1)); ScreensChanged(); });
    }
    void OnPowerModeChanged(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Resume) Post(() => { Health?.Quiet(TimeSpan.FromMinutes(1)); ScreensChanged(); });
    }

    /// A widget window was moved by someone else (Windows, after a screen change): back to its
    /// place, or to its stand-in spot while its monitor is missing.
    public void PutBack(WidgetWindow w) => w.ShowAt(StandIn(w.Cfg, w.Away));

    void PlaceAll()
    {
        foreach (var w in Windows.ToList())
        {
            var was = w.Away;
            var now = StandIn(w.Cfg, was);
            if (was != null && now == null) Log.Info($"Instance {w.Cfg.Id}: back on its own monitor");
            w.ShowAt(now);
        }
    }

    void OnUserPreferenceChanged(object? sender, UserPreferenceChangedEventArgs e)
    {
        if (e.Category is not (UserPreferenceCategory.General or UserPreferenceCategory.Color or UserPreferenceCategory.VisualStyle)) return;
        Post(() =>
        {
            var accent = Themes.SystemAccent;
            Themes.RefreshSystemAccent();
            if (accent == Themes.SystemAccent) return;
            foreach (var w in Windows) w.ApplyAppearance();
            UiAccent.Use(Config.Data.UiAccent);
            Config.Notify(); // the settings page shows Windows' colour
        });
    }
}
