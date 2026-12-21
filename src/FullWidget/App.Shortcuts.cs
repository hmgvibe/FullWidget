using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;

namespace FullWidget;

/// System-wide shortcuts and what they do.
sealed partial class App
{
    // ───────────────────────── shortcuts ─────────────────────────

    void RunShortcut(string action)
    {
        if (action == Hotkeys.ToggleAll) SetHideAll(!Config.Data.HideAll);
        else if (action == Hotkeys.Glance) Glance();
        else if (action == Hotkeys.Notes) Summon("fullwidget.notes");
        else if (action == Hotkeys.Todo) Summon("fullwidget.todo");
        else if (action == Hotkeys.NextLayout) NextLayout();
        else if (action.StartsWith(Hotkeys.LayoutPrefix)) SwitchLayout(action[Hotkeys.LayoutPrefix.Length..]);
        else if (action == Hotkeys.NextTheme) NextTheme();
        else if (action.StartsWith(Hotkeys.ThemePrefix) && Themes.Find(action[Hotkeys.ThemePrefix.Length..]) is { } t) SetGlobalTheme(t.Id);
    }

    /// The theme after the global one, in the Themes page's order.
    void NextTheme()
    {
        var all = Themes.All;
        if (all.Count < 2) return;
        int i = all.ToList().FindIndex(t => t.Id == Config.Data.ThemeId);
        SetGlobalTheme(all[(i + 1) % all.Count].Id);
    }

    /// The shortcuts from the settings, with each layout's and each theme's own.
    void ApplyKeys() => Keys?.Apply(Config.Data.Hotkeys,
        Config.Data.Layouts.Select(l => Hotkeys.LayoutPrefix + l.Id).Concat(Themes.All.Select(t => Hotkeys.ThemePrefix + t.Id)));

    /// The notes and to-do shortcuts: the copy of the widget used last comes above everything,
    /// ready to type in; pressed again it goes back. With none on the desktop yet, one is added.
    void Summon(string widgetId)
    {
        var all = Windows.Where(w => w.Manifest.Id.Equals(widgetId, StringComparison.OrdinalIgnoreCase)).ToList();
        if (all.FirstOrDefault(w => w.Peeking) is { } up) { up.Peek(false, giveBack: true); return; }
        // only one widget up front at a time
        foreach (var other in Windows.Where(w => w.Peeking)) other.Peek(false);
        // one that was turned off is turned on again rather than adding another
        if (all.Count == 0 && Config.Data.Instances.LastOrDefault(i => i.Off && i.Widget.Equals(widgetId, StringComparison.OrdinalIgnoreCase)) is { } off)
        {
            SetOff(off, false);
            if (WindowOf(off.Id) is { } w) all.Add(w);
        }
        if (all.Count == 0)
        {
            if (Catalog.Find(widgetId) is not { } m) return;
            var inst = AddInstance(m);
            Config.SaveSoon();
            Log.Info($"Added {widgetId} as {inst.Id} for its shortcut");
            if (Open(inst) is not { } w) return;
            all.Add(w);
        }
        all.MaxBy(w => w.ActivatedAt)!.Peek(true);
    }

    /// Changes one shortcut; "" turns it off.
    public void SetShortcut(string action, string keys)
    {
        if (!Hotkeys.Actions.Contains(action) && Keys?.Knows(action) != true) throw new BridgeException($"unknown shortcut '{action}'");
        keys = keys.Trim();
        if (keys.Length > 0 && !Hotkeys.TryParse(keys, out _, out _)) throw new BridgeException(Strings.ShortcutInvalid);
        var other = Config.Data.Hotkeys.FirstOrDefault(kv => kv.Key != action && kv.Value.Equals(keys, StringComparison.OrdinalIgnoreCase));
        if (keys.Length > 0 && other.Key != null) throw new BridgeException(Strings.ShortcutInUse);
        Config.Data.Hotkeys[action] = keys;
        ApplyKeys();
        Config.SaveSoon();
    }
}
