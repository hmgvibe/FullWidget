using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Native;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// The workshop by hand (人工工坊): the same window as the AI workshop (Windows/WorkshopWindow.cs,
/// with Hand), without the AI. A widget is written in a code editor beside the same live preview
/// and property panel; a desk is arranged by dragging widgets on a picture of the screen, where
/// they run as they would (ui/workshop/stage.html). Nothing on the desktop changes until the desk
/// is applied: like the AI's, it becomes a desk to look at over the screen and to apply as a new
/// layout (App.Desks.cs), the desktop as it was staying a layout to switch back to.
sealed partial class App
{
    WorkshopWindow? handshop;

    WorkshopWindow ShowHandshop()
    {
        if (handshop == null || handshop.IsDisposed)
        {
            handshop = new WorkshopWindow(this, hand: true);
            handshop.FormClosed += (_, _) =>
            {
                handshop = null;
                if (handDesk is { } h) CancelDesk(h.Desk.Token);
                Trim.Soon();
            };
            handshop.Show();
        }
        else
        {
            if (handshop.WindowState == FormWindowState.Minimized) handshop.WindowState = FormWindowState.Normal;
            handshop.Activate();
        }
        return handshop;
    }

    /// "人工工坊" (the control center's sidebar): the start page, or "desk" to arrange one.
    public void OpenHandshop(string? what = null) => ShowHandshop().StartHand(what);

    /// "手工改": the workshop by hand on this widget (a copy of a built-in or market one).
    public void EditByHand(WidgetManifest m) => ShowHandshop().Start(null, m);

    /// The other workshop's window, when it's open: a draft is open in one of them at a time.
    public WorkshopWindow? OtherWorkshop(WorkshopWindow w) => w == workshop ? handshop : w == handshop ? workshop : null;

    // ───────────────────────── the desk arranged by hand ─────────────────────────

    /// The desk being looked at or applied: what the page has, as a pending desk, with the cards
    /// exactly where the user put them on its screen.
    sealed class HandDesk
    {
        public required PendingDesk Desk { get; init; }
        public required string Screen { get; init; }
        public required List<DeskLayout.RectD> Rects { get; init; }
    }

    HandDesk? handDesk;

    /// The installed widgets, to arrange: FullWidget's own first, then the user's.
    public object HandWidgets() => Catalog.All
        .OrderByDescending(m => m.Builtin).ThenBy(m => m.DisplayName, StringComparer.CurrentCulture)
        .Select(m => new
        {
            id = m.Id, name = m.DisplayName, about = FullWidget.Core.Text.Pick(m.Description), icon = Icons.For(m), builtin = m.Builtin,
            size = new { width = m.Size.Width, height = m.Size.Height, minWidth = m.Size.MinWidth, minHeight = m.Size.MinHeight, maxWidth = m.Size.MaxWidth, maxHeight = m.Size.MaxHeight, resizable = m.Size.Resizable },
        }).ToList();

    /// What widget-host.js takes for a theme on a page served from `host`: a built-in id, or
    /// { id, base, href, appearance } (the theme's own CSS from that host's themes/).
    public static object StageTheme(ThemeInfo t, Dictionary<string, JsonElement>? tweaks, string host)
    {
        if (t.Builtin && tweaks is not { Count: > 0 }) return t.Id;
        var appearance = t.Builtin ? new Dictionary<string, JsonElement>() : new Dictionary<string, JsonElement>(t.Appearance);
        foreach (var (key, v) in tweaks ?? new()) appearance[key] = v;
        return new { id = t.Id, @base = t.Builtin ? t.Id : t.Base, href = t.Builtin ? null : $"https://{host}/themes/{t.Id}/theme.css", appearance };
    }

    /// The themes to arrange with, each as the stage takes it.
    public object HandThemes(string host) => Themes.All.Select(t => new { id = t.Id, name = t.DisplayName, builtin = t.Builtin, page = StageTheme(t, null, host) }).ToList();

    /// A screen to arrange on: the screens there are, its work area in DIP (where the cards' places
    /// are measured from) and a picture of its wallpaper as Windows shows it there (null when none).
    public async Task<(object Info, byte[]? Picture)> HandScreenAsync(string? screen)
    {
        var scr = ScreenNamed(screen);
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        byte[]? png = null;
        var (file, fit) = WallpaperOfDesk(null, scr);
        if (file != null) png = await WallLooks.PictureAsync(file, fit, scr.Bounds, wa, 1600);
        var info = new
        {
            screens = ScreenList(),
            screen = scr.DeviceName,
            area = new { w = Math.Round(wa.Width / k, 1), h = Math.Round(wa.Height / k, 1) },
            scale = Math.Round(k * 100),
            gap = Config.Data.Gap, // between widgets and from the edges, as they're lined up (設定 → 組件間距)
            before = Layout(Config.Data.ActiveLayout ?? "")?.Name ?? Strings.DeskBefore,
            layouts = Config.Data.Layouts.Select(l => new { id = l.Id, name = l.Name, now = l.Id == Config.Data.ActiveLayout }),
        };
        return (info, png);
    }

    /// A desktop to start from: the one as it is now (source "" or the layout in use) or another
    /// layout's, on this screen: each widget where it is (in DIP from the work area's corner), set
    /// up as it is, and the theme it has.
    public object HandFrom(string? source, string? screen, string host)
    {
        var scr = ScreenNamed(screen);
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        var all = DeskSource(source, out var layout);
        var theme = ThemeOfDesk(layout, out var tweaks);
        string name = layout?.Name ?? Layout(Config.Data.ActiveLayout ?? "")?.Name ?? Strings.DeskHandName;
        return new
        {
            name = string.Format(Strings.DeskHandCopy, name),
            theme = new { id = theme.Id, tweaks, page = StageTheme(theme, tweaks, host) },
            cards = all.Where(x => OnScreen(x.Card, scr)).Select(x => new
            {
                widget = x.M.Id,
                x = Math.Round((x.Card.X - wa.X) / k, 1), y = Math.Round((x.Card.Y - wa.Y) / k, 1),
                w = Math.Round(x.Card.Width / k, 1), h = Math.Round(x.Card.Height / k, 1),
                settings = x.Inst.Settings.Count > 0 ? x.Inst.Settings : null,
                look = x.Inst.Appearance.Count > 0 ? x.Inst.Appearance : null,
                css = x.Inst.CustomCss,
                theme = x.Inst.ThemeId,
                layer = x.Inst.Layer,
                locked = x.Inst.Locked,
                clickThrough = x.Inst.ClickThrough,
            }).ToList(),
        };
    }

    /// The desk as the page has it, as a pending desk (the one before it goes): its cards exactly
    /// where they were put, kept on the screen and at sizes their widgets allow. Widgets that
    /// aren't installed (any more) are left out.
    HandDesk HandDeskOf(JsonElement p)
    {
        static string? S(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
        static double N(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.TryGetDouble(out var d) && double.IsFinite(d) ? d : 0;
        static bool B(JsonElement e, string k) => e.ValueKind == JsonValueKind.Object && e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;
        static Dictionary<string, JsonElement>? D(JsonElement e, string k)
        {
            if (e.ValueKind != JsonValueKind.Object || !e.TryGetProperty(k, out var v) || v.ValueKind != JsonValueKind.Object) return null;
            var d = new Dictionary<string, JsonElement>();
            foreach (var x in v.EnumerateObject().Take(80)) d[x.Name] = x.Value.Clone();
            return d.Count > 0 ? d : null;
        }

        var scr = ScreenNamed(S(p, "screen"));
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        double W = wa.Width / k, H = wa.Height / k;
        string name = (S(p, "name") ?? "").Trim();
        if (name.Length == 0) name = Strings.DeskHandName;
        if (name.Length > 40) name = name[..40];
        var desk = new DeskFile
        {
            Name = name, App = Version, Created = DateTimeOffset.Now,
            Screen = new DeskScreen { Width = Math.Round(W, 1), Height = Math.Round(H, 1), Scale = k, PixelWidth = scr.Bounds.Width, PixelHeight = scr.Bounds.Height },
        };
        if (p.TryGetProperty("theme", out var th) && S(th, "id") is { } tid && Themes.Find(tid) != null)
            desk.Theme = new DeskTheme { Id = tid, Name = Themes.Find(tid)!.DisplayName, Tweaks = D(th, "tweaks") };
        var rects = new List<DeskLayout.RectD>();
        if (p.TryGetProperty("cards", out var cards) && cards.ValueKind == JsonValueKind.Array)
            foreach (var c in cards.EnumerateArray().Take(60))
            {
                if (S(c, "widget") is not { } id || Catalog.Find(id) is not { } m) continue;
                var s = m.Size;
                double w = s.Resizable ? Math.Clamp(N(c, "w"), s.MinWidth, Math.Max(s.MinWidth, s.MaxWidth)) : s.Width;
                double h = s.Resizable ? Math.Clamp(N(c, "h"), s.MinHeight, Math.Max(s.MinHeight, s.MaxHeight)) : s.Height;
                w = Math.Round(Math.Min(w, W), 1);
                h = Math.Round(Math.Min(h, H), 1);
                var r = new DeskLayout.RectD(Math.Round(Math.Clamp(N(c, "x"), 0, W - w), 1), Math.Round(Math.Clamp(N(c, "y"), 0, H - h), 1), w, h);
                string? css = S(c, "css");
                string? layer = S(c, "layer");
                desk.Widgets.Add(new DeskWidget
                {
                    Widget = m.Id, Version = m.Version, From = m.Builtin ? "builtin" : "file", Name = Json.Element(m.DisplayName),
                    Width = w, Height = h, Place = DeskLayout.PlaceOf(r, W, H),
                    Settings = D(c, "settings"), Appearance = D(c, "look"),
                    Css = css is { Length: > 0 and <= 20000 } ? css : null,
                    Theme = S(c, "theme") is { } own && Themes.Find(own) != null ? own : null,
                    Layer = layer is "desktop" or "normal" or "top" ? layer : null,
                    Locked = B(c, "locked"), ClickThrough = B(c, "clickThrough"),
                });
                rects.Add(r);
            }
        if (handDesk is { } old)
        {
            pendingDesks.Remove(old.Desk.Token);
            Desks.Drop(old.Desk);
        }
        var dir = Path.Combine(Paths.StagingDir, "handdesk-" + Guid.NewGuid().ToString("N")[..12]);
        Directory.CreateDirectory(dir);
        var pd = new PendingDesk { File = "", Dir = dir, Desk = desk };
        pendingDesks[pd.Token] = pd;
        return handDesk = new HandDesk { Desk = pd, Screen = scr.DeviceName, Rects = rects };
    }

    /// "在桌面上看看": the desk over its screen; the workshop steps aside meanwhile.
    public async Task HandLookAsync(JsonElement p)
    {
        var h = HandDeskOf(p);
        if (h.Desk.Desk.Widgets.Count == 0) throw new BridgeException(Strings.DeskHandEmpty);
        await LookAtDeskAsync(h.Desk.Token, h.Screen, false);
    }

    /// "套用": the desk as a new layout, switched to; the desktop as it was stays a layout.
    public async Task<object> HandApplyAsync(JsonElement p)
    {
        var h = HandDeskOf(p);
        if (h.Desk.Desk.Widgets.Count == 0) throw new BridgeException(Strings.DeskHandEmpty);
        return await ApplyDeskAsync(h.Desk.Token, h.Screen, false);
    }
}
