using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// Widget instances: opening their windows, adding, copying, turning off and removing them.
sealed partial class App
{
    // ───────────────────────── instances ─────────────────────────

    WidgetWindow? Open(InstanceConfig inst)
    {
        if (inst.Off) return null;
        var m = Catalog.Find(inst.Widget);
        if (m == null)
        {
            Log.Warn(string.Format(Strings.WidgetMissing, inst.Widget));
            return null;
        }
        if (inst.Width <= 0) inst.Width = m.Size.Width;
        if (inst.Height <= 0) inst.Height = m.Size.Height;
        var w = new WidgetWindow(this, inst, m);
        w.ShowAt(StandIn(inst, null));
        w.Lost += OnWindowLost;
        windows[inst.Id] = w;
        w.Create();
        if (fullscreen is { } f && f.Contains(Center(w.CardRect()))) w.SetPaused(true);
        AutoOpened(w);
        if (Glancing) w.Glance(true);
        Trim.Soon();
        return w;
    }

    InstanceConfig AddInstance(WidgetManifest m)
    {
        var inst = new InstanceConfig
        {
            Widget = m.Id,
            Width = m.Size.Width,
            Height = m.Size.Height,
            Layer = m.Layer is "top" or "normal" ? m.Layer : "desktop",
        };
        var spot = FindFreeSpot(inst.Width, inst.Height);
        inst.X = spot.X;
        inst.Y = spot.Y;
        Config.Data.Instances.Add(inst);
        return inst;
    }

    /// Adding from a menu: a widget that still needs the user's OK for its permissions is shown
    /// in the control center first, where the user can read what it asks for.
    public void RequestAdd(WidgetManifest m)
    {
        if (Permissions.Pending(Config.Data, m).Count == 0) { AddWidget(m); return; }
        OpenControlCenter(page: "add");
        controlCenter?.Post("consent", new { widget = m.Id, then = "add" });
    }

    /// The user allowed what the widget declares. Running copies reload to pick it up.
    public void Grant(WidgetManifest m)
    {
        Permissions.Grant(Config.Data, m);
        Config.SaveSoon();
        Log.Info($"Allowed {m.Id}: {string.Join(", ", Config.Data.Grants[m.Id])}");
        foreach (var w in Windows.Where(w => w.Manifest.Id == m.Id)) w.Reload();
    }

    public InstanceConfig AddWidget(WidgetManifest m)
    {
        if (Config.Data.HideAll) SetHideAll(false);
        var inst = AddInstance(m);
        Open(inst);
        Config.SaveSoon();
        Log.Info($"Added {m.Id} as {inst.Id}");
        return inst;
    }

    /// A copy with the same settings, look and size, placed in a free spot. Stored data is not copied.
    public InstanceConfig Duplicate(InstanceConfig src)
    {
        var copy = new InstanceConfig
        {
            Widget = src.Widget,
            Width = src.Width,
            Height = src.Height,
            Layer = src.Layer,
            ThemeId = src.ThemeId,
            CustomCss = src.CustomCss,
            Settings = src.Settings.ToDictionary(kv => kv.Key, kv => kv.Value.Clone()),
            Appearance = src.Appearance.ToDictionary(kv => kv.Key, kv => kv.Value.Clone()),
        };
        var spot = FindFreeSpot(copy.Width, copy.Height);
        copy.X = spot.X;
        copy.Y = spot.Y;
        Config.Data.Instances.Add(copy);
        Open(copy);
        Config.SaveSoon();
        return copy;
    }

    /// Turns a widget off (it leaves the desktop and stops, its settings and content kept) or on
    /// again. Its booked notifications are cancelled, except when a layout turns it off: a to-do
    /// list's reminder should still come in the games layout.
    public void SetOff(InstanceConfig inst, bool off, bool keepNotifications = false)
    {
        if (inst.Off == off) return;
        inst.Off = off;
        if (off)
        {
            if (windows.TryGetValue(inst.Id, out var w)) { w.Close(); windows.Remove(inst.Id); }
            if (!keepNotifications) Notifier.Cancel(inst.Id, null);
            Trim.Soon();
        }
        else Open(inst);
        Config.SaveSoon();
        Log.Info($"{(off ? "Turned off" : "Turned on")} {inst.Id} ({inst.Widget})");
    }

    /// Removes an instance, including one whose widget is no longer installed.
    public void Remove(InstanceConfig inst)
    {
        if (windows.TryGetValue(inst.Id, out var w)) { w.Close(); windows.Remove(inst.Id); }
        Notifier.Cancel(inst.Id, null);
        Config.Data.Instances.Remove(inst);
        foreach (var l in Config.Data.Layouts) l.Widgets.Remove(inst.Id);
        Storage.DeleteInstance(inst.Id);
        Backdrop.Delete(inst.Id);
        Config.SaveSoon();
        AutoForget(widget: inst.Id);
        Trim.Soon();
        Log.Info($"Removed {inst.Id}");
    }

    public WidgetWindow? WindowOf(string instanceId) => windows.GetValueOrDefault(instanceId);

    /// Visible cards of all other widgets, for snapping.
    public IEnumerable<Rectangle> CardRects(WidgetWindow except) =>
        windows.Values.Where(w => w != except && !w.IsHidden).Select(w => w.CardRect());
}
