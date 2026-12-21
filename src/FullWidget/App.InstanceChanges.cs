using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// Changes to one widget, or to all of them at once: lock, layer, click-through, appearance, settings, hiding.
sealed partial class App
{
    // ───────────────────────── per-instance changes ─────────────────────────

    public void SetLocked(WidgetWindow w, bool locked)
    {
        w.Cfg.Locked = locked;
        w.ApplyState();
        Config.SaveSoon();
    }

    public void SetLayer(WidgetWindow w, string layer)
    {
        w.Cfg.Layer = layer is "top" or "normal" ? layer : "desktop";
        w.ApplyState();
        Config.SaveSoon();
    }

    public void SetClickThrough(WidgetWindow w, bool on)
    {
        w.Cfg.ClickThrough = on;
        w.ApplyState();
        Config.SaveSoon();
        if (on) tray.Balloon(string.Format(Strings.ClickThroughTip, w.Manifest.DisplayName));
    }

    /// null removes the override, so the theme's value applies again.
    public void SetAppearance(WidgetWindow w, string key, object? value)
    {
        if (!Appearance.Defaults.ContainsKey(key)) throw new BridgeException($"unknown appearance key '{key}'");
        if (value == null) w.Cfg.Appearance.Remove(key);
        else w.Cfg.Appearance[key] = value is JsonElement je ? je.Clone() : Json.Element(value);
        w.ApplyAppearance();
        Config.SaveSoon();
    }

    readonly HashSet<WidgetWindow> backdropQueue = new();
    System.Windows.Forms.Timer? backdropTimer;
    bool backdropBusy;

    /// Takes this snapshot card's picture in a moment (once the window has settled).
    public void BackdropSoon(WidgetWindow w)
    {
        backdropQueue.Add(w);
        if (backdropTimer == null)
        {
            backdropTimer = new System.Windows.Forms.Timer { Interval = 400 };
            backdropTimer.Tick += (_, _) =>
            {
                backdropTimer!.Stop();
                var list = backdropQueue.ToList();
                backdropQueue.Clear();
                RefreshBackdrops(list);
            };
        }
        backdropTimer.Stop();
        backdropTimer.Start();
    }

    /// Takes the picture behind snapshot-card widgets again: these, or all of them (null).
    public async void RefreshBackdrops(IEnumerable<WidgetWindow>? which = null)
    {
        var list = (which ?? Windows.Where(w => Appearance.Style(Appearance.Effective(Config.Data, w.Cfg)) == "snapshot"))
            .Where(w => windows.ContainsValue(w) && !w.IsHidden && w.Handle != IntPtr.Zero).Distinct().ToList();
        if (list.Count == 0) return;
        if (backdropBusy) { foreach (var w in list) BackdropSoon(w); return; }
        backdropBusy = true;
        try
        {
            if (!await Backdrop.CaptureAsync(list.Select(w => (w.Cfg.Id, w.WindowRect())).ToList()))
                tray.Balloon(Strings.BackdropUnsupported);
            foreach (var w in list.Where(w => windows.ContainsValue(w))) w.ApplyAppearance();
        }
        catch (Exception ex) { Log.Error("Snapshot card: taking the picture failed", ex); }
        finally { backdropBusy = false; }
    }

    public void SetCustomCss(WidgetWindow w, string? css)
    {
        w.Cfg.CustomCss = string.IsNullOrWhiteSpace(css) ? null : css;
        w.ApplyAppearance();
        Config.SaveSoon();
    }

    /// The user's global tweaks on top of the theme; null removes one.
    public void SetThemeOverride(string key, JsonElement? value)
    {
        if (!Appearance.Defaults.ContainsKey(key)) throw new BridgeException($"unknown appearance key '{key}'");
        if (value == null) Config.Data.Theme.Remove(key);
        else Config.Data.Theme[key] = value.Value.Clone();
        FollowGlobal(new[] { key });
        foreach (var w in Windows) w.ApplyAppearance();
        Config.SaveSoon();
    }

    public void ResetThemeOverrides()
    {
        var keys = Config.Data.Theme.Keys.ToList();
        Config.Data.Theme.Clear();
        FollowGlobal(keys);
        foreach (var w in Windows) w.ApplyAppearance();
        Config.SaveSoon();
    }

    /// A global tweak is for every widget on the global theme: the value a widget was given for
    /// that same key goes, so they all follow it again. A change on one widget lasts until the
    /// next global change of that key; its other keys, and widgets with a theme of their own,
    /// stay as they are.
    void FollowGlobal(IEnumerable<string> keys)
    {
        var global = Themes.Get(Config.Data.ThemeId).Id;
        foreach (var inst in Config.Data.Instances)
            if (inst.ThemeId == null || Themes.Get(inst.ThemeId).Id == global)
                foreach (var k in keys) inst.Appearance.Remove(k);
    }

    public void SetSetting(WidgetWindow w, string key, JsonElement value)
    {
        if (w.Manifest.Settings.All(s => s.Key != key))
            throw new BridgeException($"unknown setting '{key}' (declare it under settings in widget.json)");
        w.Cfg.Settings[key] = value.Clone();
        Config.SaveSoon();
        w.Send("settings", w.EffectiveSettings());
    }

    public void SetAllLocked(bool locked)
    {
        foreach (var w in Windows) { w.Cfg.Locked = locked; w.ApplyState(); }
        Config.SaveSoon();
    }

    public void SetHideAll(bool hide)
    {
        Config.Data.HideAll = hide;
        foreach (var w in Windows) w.SetHidden(hide);
        Config.SaveSoon();
    }
}
