using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;

namespace FullWidget;

/// Layouts: which widgets are on and where, saved under a name and switched between.
sealed partial class App
{
    // ───────────────────────── layouts ─────────────────────────
    // A layout is which widgets are on and where. The one in use takes in whatever changes on the
    // desktop (a widget turned on or off, moved, resized, added); switching to another one keeps
    // that, then puts that one's widgets out.

    LayoutConfig? Layout(string idOrName) =>
        Config.Data.Layouts.FirstOrDefault(l => l.Id == idOrName) ?? Config.Data.Layouts.FirstOrDefault(l => l.Name.Equals(idOrName, StringComparison.OrdinalIgnoreCase));

    /// How the desktop is now, as a layout's widgets.
    Dictionary<string, LayoutSpot> Snapshot() => Config.Data.Instances.ToDictionary(i => i.Id, i => new LayoutSpot
    {
        Off = i.Off, X = i.X, Y = i.Y, Width = i.Width, Height = i.Height,
    });

    string CheckLayoutName(string name, LayoutConfig? except = null)
    {
        name = name.Trim();
        if (name.Length == 0) throw new BridgeException(Strings.LayoutNameEmpty);
        if (name.Length > 24) name = name[..24];
        if (Config.Data.Layouts.Any(l => l != except && l.Name.Equals(name, StringComparison.OrdinalIgnoreCase))) throw new BridgeException(Strings.LayoutNameTaken);
        return name;
    }

    /// A new layout, starting as the desktop is now, and in use from now on.
    public LayoutConfig CreateLayout(string name)
    {
        name = CheckLayoutName(name);
        if (Layout(Config.Data.ActiveLayout ?? "") is { } was) was.Widgets = Snapshot();
        var l = new LayoutConfig { Name = name, Widgets = Snapshot() };
        Config.Data.Layouts.Add(l);
        Config.Data.ActiveLayout = l.Id;
        ApplyKeys();
        Config.SaveSoon();
        Log.Info($"Layout {l.Id} '{name}' made from the desktop");
        return l;
    }

    public void SwitchLayout(string idOrName)
    {
        if (Layout(idOrName) is not { } to) throw new BridgeException($"no layout '{idOrName}'");
        if (to.Id == Config.Data.ActiveLayout) return;
        var was = Layout(Config.Data.ActiveLayout ?? "");
        if (was != null) was.Widgets = Snapshot();
        Config.Data.ActiveLayout = to.Id;
        int on = 0;
        foreach (var inst in Config.Data.Instances.ToList())
        {
            // not in it (added since this layout was last used), or off in it
            if (!to.Widgets.TryGetValue(inst.Id, out var spot) || spot.Off) { SetOff(inst, true, keepNotifications: true); continue; }
            on++;
            if (windows.TryGetValue(inst.Id, out var w))
            {
                if (spot.Width > 0 && spot.Height > 0 && (spot.Width != inst.Width || spot.Height != inst.Height)) w.SetSizeDip(spot.Width, spot.Height);
                if (spot.X != inst.X || spot.Y != inst.Y) w.MoveCardTo(spot.X, spot.Y);
            }
            else
            {
                inst.X = spot.X; inst.Y = spot.Y;
                if (spot.Width > 0 && spot.Height > 0) { inst.Width = spot.Width; inst.Height = spot.Height; }
                SetOff(inst, false);
            }
        }
        if (Config.Data.HideAll && on > 0) SetHideAll(false);
        // a layout that comes with a theme brings it along, and its wallpaper (App.Desks.cs)
        if (to.ThemeId != null && Themes.Find(to.ThemeId) != null && to.ThemeId != Config.Data.ThemeId) SetGlobalTheme(to.ThemeId);
        SwitchWallpaper(was, to);
        Config.SaveSoon();
        Log.Info($"Layout: switched to {to.Id} '{to.Name}' ({on} on{(to.ThemeId != null ? ", theme " + to.ThemeId : "")}{(to.Wallpaper != null ? ", wallpaper " + to.Wallpaper.File : "")})");
    }

    /// The layout after the one in use (the first one, when none is).
    void NextLayout()
    {
        var all = Config.Data.Layouts;
        if (all.Count == 0) return;
        int i = all.FindIndex(l => l.Id == Config.Data.ActiveLayout);
        SwitchLayout(all[(i + 1) % all.Count].Id);
    }

    /// The theme a layout switches to (null: it leaves the theme alone).
    public void SetLayoutTheme(string id, string? themeId)
    {
        if (Layout(id) is not { } l) throw new BridgeException($"no layout '{id}'");
        l.ThemeId = string.IsNullOrEmpty(themeId) ? null : Themes.Find(themeId)?.Id ?? throw new BridgeException(Strings.BadTheme);
        if (l.ThemeId != null && l.Id == Config.Data.ActiveLayout && l.ThemeId != Config.Data.ThemeId) SetGlobalTheme(l.ThemeId);
        Config.SaveSoon();
    }

    public void RenameLayout(string id, string name)
    {
        if (Layout(id) is not { } l) throw new BridgeException($"no layout '{id}'");
        l.Name = CheckLayoutName(name, l);
        Config.SaveSoon();
    }

    /// Forgets a layout; the desktop stays as it is.
    public void DeleteLayout(string id)
    {
        if (Layout(id) is not { } l) return;
        Config.Data.Layouts.Remove(l);
        if (Config.Data.ActiveLayout == l.Id) Config.Data.ActiveLayout = null;
        Config.Data.Hotkeys.Remove(Hotkeys.LayoutPrefix + l.Id);
        ForgetWallpaper(l);
        ApplyKeys();
        Config.SaveSoon();
        AutoForget(layout: l.Id);
        Log.Info($"Layout {l.Id} '{l.Name}' deleted");
    }
}
