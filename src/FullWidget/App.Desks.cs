using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Native;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// Desks (.fwdesk, Core/Desks.cs): a desktop exported to share, and one opened to import. An
/// imported desk is shown first (its picture in the control center, and over the screen if the
/// user wants to look), its missing widgets installed when the user says so, and applied as a new
/// layout: the desktop as it was stays a layout to switch back to.
sealed partial class App
{
    // ───────────────────────── screens ─────────────────────────

    static double ScaleOf(Screen s)
    {
        var wa = s.WorkingArea;
        return Win32.DpiAt(wa.X + wa.Width / 2, wa.Y + wa.Height / 2) / 96.0;
    }

    static Screen ScreenNamed(string? name) => Screen.AllScreens.FirstOrDefault(s => s.DeviceName == name) ?? Screen.PrimaryScreen!;

    static bool OnScreen(Rectangle card, Screen s) => s.Bounds.Contains(card.X + card.Width / 2, card.Y + card.Height / 2);

    /// The screens as the sheets list them.
    static IEnumerable<object> ScreenList(Func<Screen, int>? count = null) => Screen.AllScreens.Select((s, i) => (object)new
    {
        id = s.DeviceName,
        name = Strings.ScreenName(i + 1, s.Primary),
        width = s.Bounds.Width,
        height = s.Bounds.Height,
        scale = Math.Round(ScaleOf(s) * 100),
        widgets = count?.Invoke(s),
    });

    static Rectangle CardOf(int x, int y, double w, double h)
    {
        double k = Win32.DpiAt(x, y) / 96.0;
        return new Rectangle(x, y, (int)Math.Round(w * k), (int)Math.Round(h * k));
    }

    // ───────────────────────── export ─────────────────────────

    /// The widgets of a desktop to export and their cards (physical pixels): the desktop as it is
    /// now (source "" or the layout in use), or another layout's.
    List<(InstanceConfig Inst, WidgetManifest M, Rectangle Card)> DeskSource(string? source, out LayoutConfig? layout)
    {
        layout = string.IsNullOrEmpty(source) ? null : Layout(source);
        bool now = layout == null || layout.Id == Config.Data.ActiveLayout;
        var list = new List<(InstanceConfig, WidgetManifest, Rectangle)>();
        foreach (var i in Config.Data.Instances)
        {
            if (Catalog.Find(i.Widget) is not { } m) continue;
            if (now)
            {
                if (i.Off) continue;
                list.Add((i, m, windows.TryGetValue(i.Id, out var w) ? w.CardRect() : CardOf(i.X, i.Y, i.Width, i.Height)));
            }
            else if (layout!.Widgets.TryGetValue(i.Id, out var s) && !s.Off)
                list.Add((i, m, CardOf(s.X, s.Y, s.Width > 0 ? s.Width : i.Width, s.Height > 0 ? s.Height : i.Height)));
        }
        return list;
    }

    /// The theme a desktop has: the layout's own, or the global one with the user's tweaks.
    ThemeInfo ThemeOfDesk(LayoutConfig? layout, out Dictionary<string, JsonElement>? tweaks)
    {
        var t = layout?.ThemeId is { } id && layout.Id != Config.Data.ActiveLayout && Themes.Find(id) is { } own ? own : Themes.Get(Config.Data.ThemeId);
        tweaks = t.Id == Config.Data.ThemeId && Config.Data.Theme.Count > 0 ? Config.Data.Theme.ToDictionary(kv => kv.Key, kv => kv.Value.Clone()) : null;
        return t;
    }

    /// The picture behind a desktop: the one its layout brings, or what the screen shows now.
    (string? File, string Fit) WallpaperOfDesk(LayoutConfig? layout, Screen screen)
    {
        if (layout?.Wallpaper is { } lw && File.Exists(Path.Combine(Paths.WallpapersDir, lw.File)))
            return (Path.Combine(Paths.WallpapersDir, lw.File), lw.Fit ?? "fill");
        return (Wallpaper.Current(screen), Wallpaper.Fit());
    }

    /// A setting's value as the export sheet shows it.
    static string ShownValue(SettingSpec spec, JsonElement v)
    {
        if (spec.Options?.FirstOrDefault(o => o.Value.GetRawText() == v.GetRawText()) is { } opt) return FullWidget.Core.Text.Pick(opt.Label, v.ToString());
        string s = v.ValueKind switch
        {
            JsonValueKind.True => Strings.DeskOn,
            JsonValueKind.False => Strings.DeskOff,
            JsonValueKind.String => v.GetString() ?? "",
            _ => v.GetRawText(),
        };
        s = s.ReplaceLineEndings(" ").Trim();
        return s.Length > 60 ? s[..60] + "…" : s;
    }

    /// What the export sheet shows: the desktops and screens to pick from, and for the picked one
    /// its widgets with the settings they were given (the ones that are someone's own unticked).
    public async Task<object> DeskExportInfoAsync(string? source, string? screen)
    {
        var all = DeskSource(source, out var layout);
        var scr = Screen.AllScreens.FirstOrDefault(s => s.DeviceName == screen)
            ?? Screen.AllScreens.OrderByDescending(s => all.Count(x => OnScreen(x.Card, s))).ThenByDescending(s => s.Primary).First();
        var here = all.Where(x => OnScreen(x.Card, scr)).ToList();
        var market = here.Any(x => !x.M.Builtin) ? await Market.WidgetIdsAsync() : new HashSet<string>();
        var theme = ThemeOfDesk(layout, out var tweaks);
        var wall = WallpaperOfDesk(layout, scr);
        return new
        {
            sources = new[] { new { id = "", name = Strings.DeskNow } }.Concat(Config.Data.Layouts.Where(l => l.Id != Config.Data.ActiveLayout).Select(l => new { id = l.Id, name = l.Name })),
            source = layout == null || layout.Id == Config.Data.ActiveLayout ? "" : layout.Id,
            screens = ScreenList(s => all.Count(x => OnScreen(x.Card, s))),
            screen = scr.DeviceName,
            name = (layout ?? Layout(Config.Data.ActiveLayout ?? ""))?.Name ?? Strings.DeskDefaultName,
            theme = new { id = theme.Id, name = theme.DisplayName, builtin = theme.Builtin, tweaks = tweaks?.Count ?? 0 },
            wallpaper = wall.File != null ? new { name = Path.GetFileName(wall.File), bytes = new FileInfo(wall.File).Length } : null,
            marketKnown = market != null,
            widgets = here.Select(x => new
            {
                id = x.Inst.Id,
                widget = x.M.Id,
                name = x.M.DisplayName,
                icon = Icons.For(x.M),
                builtin = x.M.Builtin,
                own = Config.Data.OwnWidgets.Contains(x.M.Id, StringComparer.OrdinalIgnoreCase),
                market = market?.Contains(x.M.Id) ?? false,
                width = x.Inst.Width,
                height = x.Inst.Height,
                settings = x.M.Settings.Where(s => x.Inst.Settings.ContainsKey(s.Key)).Select(s => new
                {
                    key = s.Key,
                    label = FullWidget.Core.Text.Pick(s.Label, s.Key),
                    value = ShownValue(s, x.Inst.Settings[s.Key]),
                    @private = Desks.IsPrivate(s),
                }),
            }),
        };
    }

    static Dictionary<string, HashSet<string>> Picks(JsonElement p, string key)
    {
        var to = new Dictionary<string, HashSet<string>>();
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var o) && o.ValueKind == JsonValueKind.Object)
            foreach (var kv in o.EnumerateObject())
                to[kv.Name] = kv.Value.ValueKind == JsonValueKind.Array
                    ? kv.Value.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.String).Select(x => x.GetString()!).ToHashSet()
                    : kv.Value.ValueKind == JsonValueKind.String ? new HashSet<string> { kv.Value.GetString()! } : new HashSet<string>();
        return to;
    }

    static string? Param(JsonElement p, string key) =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { } s && s.Trim().Length > 0 ? s.Trim() : null;

    /// Writes a desk of a desktop: p holds what the export sheet chose (source, screen, name,
    /// author, description, settings: { instance: [keys] }, from: { widget: "market" | "file" },
    /// wallpaper: "none" | "file" | "link", shared, wallSource, wallCredit).
    public async Task ExportDeskAsync(JsonElement p, string file)
    {
        var all = DeskSource(Param(p, "source"), out var layout);
        var scr = ScreenNamed(Param(p, "screen"));
        var here = all.Where(x => OnScreen(x.Card, scr)).ToList();
        if (here.Count == 0) throw new BridgeException(Strings.DeskEmpty);
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        double W = wa.Width / k, H = wa.Height / k;
        var chosen = Picks(p, "settings");
        var from = Picks(p, "from");
        var market = here.Any(x => !x.M.Builtin) ? await Market.WidgetIdsAsync() : null;
        var desk = new DeskFile
        {
            Name = Param(p, "name") ?? Strings.DeskDefaultName,
            Author = Param(p, "author"),
            Description = Param(p, "description"),
            App = Version,
            Created = DateTimeOffset.Now,
            Screen = new DeskScreen { Width = Math.Round(W, 1), Height = Math.Round(H, 1), Scale = k, PixelWidth = scr.Bounds.Width, PixelHeight = scr.Bounds.Height },
        };
        var tmp = Path.Combine(Path.GetTempPath(), "FullWidget-desk-" + Guid.NewGuid().ToString("N")[..10]);
        Directory.CreateDirectory(tmp);
        var files = new Dictionary<string, string>();
        var cards = new List<DeskLayout.RectD>();
        try
        {
            foreach (var (inst, m, card) in here.OrderBy(x => x.Card.Y).ThenBy(x => x.Card.X))
            {
                var rect = new DeskLayout.RectD((card.X - wa.X) / k, (card.Y - wa.Y) / k, inst.Width, inst.Height);
                cards.Add(rect);
                bool own = Config.Data.OwnWidgets.Contains(m.Id, StringComparer.OrdinalIgnoreCase);
                string kind = m.Builtin ? "builtin"
                    : !own && market?.Contains(m.Id) == true && !(from.TryGetValue(m.Id, out var f) && f.Contains("file")) ? "market" : "file";
                var keys = chosen.GetValueOrDefault(inst.Id) ?? new HashSet<string>();
                var settings = inst.Settings.Where(kv => keys.Contains(kv.Key) && m.Settings.Any(s => s.Key == kv.Key)).ToDictionary(kv => kv.Key, kv => kv.Value.Clone());
                desk.Widgets.Add(new DeskWidget
                {
                    Widget = m.Id, Version = m.Version, From = kind, Name = m.Name,
                    Width = inst.Width, Height = inst.Height, Place = DeskLayout.PlaceOf(rect, W, H),
                    Settings = settings.Count > 0 ? settings : null,
                    Appearance = inst.Appearance.Count > 0 ? inst.Appearance.ToDictionary(kv => kv.Key, kv => kv.Value.Clone()) : null,
                    Theme = inst.ThemeId, Css = inst.CustomCss, Layer = inst.Layer, Locked = inst.Locked, ClickThrough = inst.ClickThrough,
                });
                if (kind == "file" && !files.ContainsKey($"widgets/{m.Id}.fwz"))
                {
                    var pkg = Path.Combine(tmp, m.Id + Packages.Extension);
                    Packages.Export(m, pkg);
                    files[$"widgets/{m.Id}.fwz"] = pkg;
                }
            }

            var theme = ThemeOfDesk(layout, out var tweaks);
            desk.Theme = new DeskTheme { Id = theme.Id, Name = theme.DisplayName, Version = theme.Version, Tweaks = tweaks };
            foreach (var t in desk.Widgets.Select(w => w.Theme).Append(theme.Id).Distinct().Select(Themes.Find).OfType<ThemeInfo>().Where(t => !t.Builtin))
            {
                var pkg = Path.Combine(tmp, t.Id + ThemePackages.Extension);
                try { ThemeStudio.Export(t, pkg); }
                catch (ThemeStudio.StudioException ex) { throw new BridgeException(ex.Message); }
                files[$"themes/{t.Id}.fwtheme"] = pkg;
            }
            foreach (var w in desk.Widgets.Where(w => w.Theme != null && Themes.Find(w.Theme) == null)) w.Theme = null;

            string? wallFile = null;
            var (current, fit) = WallpaperOfDesk(layout, scr);
            switch (Param(p, "wallpaper"))
            {
                case "file":
                    if (!(p.TryGetProperty("shared", out var sh) && sh.ValueKind == JsonValueKind.True)) throw new BridgeException(Strings.DeskWallpaperShare);
                    wallFile = current ?? throw new BridgeException(Strings.DeskNoWallpaper);
                    var kind = Desks.ImageKind(wallFile) ?? throw new BridgeException(Strings.DeskNoWallpaper);
                    files[$"wallpaper.{kind}"] = wallFile;
                    desk.Wallpaper = new DeskWallpaper { File = $"wallpaper.{kind}", Shared = true, Source = Link(Param(p, "wallSource")), Credit = Param(p, "wallCredit"), Fit = fit };
                    break;
                case "link":
                    desk.Wallpaper = new DeskWallpaper { Source = Link(Param(p, "wallSource")) ?? throw new BridgeException(Strings.DeskWallpaperLink), Credit = Param(p, "wallCredit"), Fit = fit };
                    break;
            }

            byte[]? picture = null;
            try { picture = await DrawDeskAsync(desk, cards, wallFile, null); }
            catch (Exception ex) { Log.Error("Desk: its picture couldn't be drawn", ex); }
            try { Desks.Write(file, desk, files, picture); }
            catch (Desks.BadDeskException ex) { throw new BridgeException(string.Format(Strings.ExportFailed, ex.Message)); }
        }
        finally
        {
            try { Directory.Delete(tmp, true); } catch (IOException) { }
        }
    }

    static string? Link(string? s) => s != null && Uri.TryCreate(s, UriKind.Absolute, out var u) && u.Scheme is "https" or "http" ? u.ToString() : null;

    /// The test command's export: the choices from a file, written without the save dialog.
    async Task ExportDeskForTestAsync(string requestFile)
    {
        try
        {
            var p = JsonDocument.Parse(File.ReadAllText(requestFile)).RootElement.Clone();
            await ExportDeskAsync(p, Param(p, "file") ?? throw new ArgumentException("no file"));
        }
        catch (Exception ex) { Log.Warn($"Desk export (test) failed: {ex.Message}"); }
    }

    // ───────────────────────── drawing a desk ─────────────────────────

    /// What widget-host.js takes for a theme: a built-in id, or { id, base, href, appearance }.
    static object PageTheme(string? id, Dictionary<string, JsonElement>? tweaks, PendingDesk? d, DeskPreview view)
    {
        var t = (id != null ? Themes.Find(id) ?? d?.ThemeInfos.GetValueOrDefault(id) : null) ?? Themes.Get(id);
        if (t.Builtin && tweaks is not { Count: > 0 }) return t.Id;
        var appearance = t.Builtin ? new Dictionary<string, JsonElement>() : new Dictionary<string, JsonElement>(t.Appearance);
        foreach (var (key, v) in tweaks ?? new()) appearance[key] = v;
        if (!t.Builtin) view.ThemeDirs[t.Id] = t.Dir;
        return new { id = t.Id, @base = t.Builtin ? t.Id : t.Base, href = t.Builtin ? null : $"https://desk.fullwidget.local/themes/{t.Id}/theme.css", appearance };
    }

    /// The page's cards: each widget at its place, the installed ones to run.
    async Task<List<object>> DeskCards(DeskFile desk, IReadOnlyList<DeskLayout.RectD> rects, PendingDesk? d, DeskPreview view)
    {
        var items = new List<object>();
        object globalTheme = PageTheme(desk.Theme?.Id, desk.Theme?.Tweaks, d, view);
        for (int n = 0; n < desk.Widgets.Count; n++)
        {
            var x = desk.Widgets[n];
            var r = rects[n];
            var m = Catalog.Find(x.Widget);
            string? icon = null, picture = null;
            if (m != null) view.WidgetDirs[m.Id] = m.Dir;
            else if (x.From == "market" && await Market.WidgetEntryAsync(x.Widget) is { } e)
            {
                icon = Market.AddressOf(e, "icon");
                picture = Market.AddressOf(e, "preview");
                view.MarketOrigin = Market.Origin;
            }
            items.Add(new
            {
                folder = m?.Id,
                name = m?.DisplayName ?? FullWidget.Core.Text.Pick(x.Name, x.Widget),
                icon, picture,
                note = m == null ? Strings.DeskNotInstalled : null,
                x = Math.Round(r.X, 1), y = Math.Round(r.Y, 1), w = Math.Round(r.W, 1), h = Math.Round(r.H, 1),
                theme = x.Theme != null ? PageTheme(x.Theme, null, d, view) : globalTheme,
                settings = x.Settings,
                look = x.Appearance,
                css = x.Css,
            });
        }
        return items;
    }

    /// A desk's picture: its widgets on its wallpaper, 1280 pixels across. Drawn by a page out of
    /// sight, from the desk's own settings (none of what the widgets saved).
    async Task<byte[]?> DrawDeskAsync(DeskFile desk, IReadOnlyList<DeskLayout.RectD> rects, string? wallpaper, PendingDesk? d)
    {
        using var view = new DeskPreview(this, capture: true) { WallpaperFile = wallpaper };
        int width = 1280, height = (int)Math.Round(width * desk.Screen.Height / desk.Screen.Width);
        var show = new
        {
            mode = "capture", width = desk.Screen.Width, height = desk.Screen.Height, locale = Strings.Lang,
            wallpaper = wallpaper != null, fit = desk.Wallpaper?.Fit ?? "fill",
            items = await DeskCards(desk, rects, d, view),
        };
        var png = await view.CaptureAsync(width, height, show);
        view.Close();
        return png;
    }

    // ───────────────────────── import ─────────────────────────

    readonly Dictionary<string, PendingDesk> pendingDesks = new();
    DeskPreview? deskOverlay;

    /// A .fwdesk opened (double-click, drop, the sheet's button, the market): what it is, in the
    /// control center. Nothing changes until it's applied.
    public void OpenDeskPackage(string file, bool fromMarket = false)
    {
        OpenControlCenter(page: "mine");
        try
        {
            var d = Desks.Open(file, fromMarket);
            foreach (var old in pendingDesks.Values) Desks.Drop(old);
            pendingDesks.Clear();
            deskAi?.Asking?.Cancel();
            deskAi = null;
            handDesk = null;
            pendingDesks[d.Token] = d;
            foreach (var (id, pkg) in d.Themes)
                try { d.ThemeInfos[id] = ThemePackages.UnpackTo(File.ReadAllBytes(pkg), Path.Combine(d.Dir, "theme-" + id), id); }
                catch (ThemePackages.BadThemeException ex) { Log.Warn($"Desk: its theme {id} can't be used ({ex.Message})"); }
            Log.Info($"Desk: opened {file} '{d.Desk.Name}' ({d.Desk.Widgets.Count} widget(s), {d.Themes.Count} theme(s), {d.Widgets.Count} widget package(s))");
            _ = PostDeskAsync(d, null);
        }
        catch (Desks.BadDeskException ex)
        {
            Log.Warn($"Desk {file} refused: {ex.Message}");
            controlCenter?.Post("installError", new { file = Path.GetFileName(file), message = Strings.BadDesk });
        }
    }

    PendingDesk Pending(string token) => pendingDesks.GetValueOrDefault(token) ?? throw new BridgeException(Strings.AlreadyHandled);

    /// A widget the desk carries, unpacked to be looked at and installed (once).
    PendingPackage? Carried(PendingDesk d, string id)
    {
        if (d.Packages.TryGetValue(id, out var pk)) return pk;
        if (!d.Widgets.TryGetValue(id, out var file)) return null;
        try
        {
            pk = Packages.Open(file);
            if (!pk.Manifest.Id.Equals(id, StringComparison.OrdinalIgnoreCase)) { Packages.Cancel(pk); return null; }
            return d.Packages[id] = pk;
        }
        catch (InvalidDataException ex) { Log.Warn($"Desk: its widget {id} can't be installed ({ex.Message})"); return null; }
    }

    /// Where the desk's cards would go on a screen, in DIP from its work area's corner. The AI's
    /// desk is laid out from its plan for that screen (App.DeskAi.cs).
    List<DeskLayout.RectD> PlaceDesk(PendingDesk d, Screen scr, out int crowded)
    {
        // arranged by hand on this screen: exactly where the user put them
        if (handDesk is { } hd && hd.Desk == d && hd.Screen == scr.DeviceName)
        {
            crowded = 0;
            return hd.Rects;
        }
        if (deskAi is { } ai && ai.Desk == d)
        {
            if (ai.Screen != scr.DeviceName) { ai.Screen = scr.DeviceName; RebuildDeskAi(ai); }
            crowded = ai.Crowded;
            return ai.Rects;
        }
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        var items = d.Desk.Widgets.Select(x =>
        {
            var s = (Catalog.Find(x.Widget) ?? d.Packages.GetValueOrDefault(x.Widget)?.Manifest)?.Size;
            return new DeskLayout.Item(x.Place, x.Width, x.Height, s?.MinWidth ?? 32, s?.MinHeight ?? 32, s?.MaxWidth ?? 4000, s?.MaxHeight ?? 4000);
        }).ToList();
        return DeskLayout.Arrange(items, d.Desk.Screen.Width, d.Desk.Screen.Height, wa.Width / k, wa.Height / k, out crowded, Config.Data.Gap);
    }

    /// The import sheet's facts, sent to the control center (again after each change).
    async Task PostDeskAsync(PendingDesk d, string? screen)
    {
        if (deskAi is { } ai && ai.Desk == d)
        {
            // widgets installed meanwhile: their own settings and sizes now
            if (screen != null) ai.Screen = ScreenNamed(screen).DeviceName;
            RebuildDeskAi(ai);
            await PostDeskAiAsync(ai);
            return;
        }
        try { controlCenter?.Post("deskImport", await DeskInfoAsync(d, ScreenNamed(screen))); }
        catch (Exception ex) { Log.Error("Desk: couldn't show it", ex); }
    }

    async Task<object> DeskInfoAsync(PendingDesk d, Screen scr)
    {
        var desk = d.Desk;
        PlaceDesk(d, scr, out int crowded);
        var widgets = new List<object>();
        foreach (var x in desk.Widgets.DistinctBy(w => w.Widget))
        {
            var m = Catalog.Find(x.Widget);
            string name = m?.DisplayName ?? FullWidget.Core.Text.Pick(x.Name, x.Widget);
            string? version = m?.Version ?? x.Version, icon = m != null ? Icons.For(m) : null;
            string[] perms = Array.Empty<string>();
            bool can = m != null;
            if (m == null && x.From == "file" && Carried(d, x.Widget) is { } pk)
            {
                (name, version, perms, can) = (pk.Manifest.DisplayName, pk.Manifest.Version, pk.Manifest.Permissions.ToArray(), true);
            }
            else if (m == null && x.From == "market" && await Market.WidgetEntryAsync(x.Widget) is { } e)
            {
                version = e.TryGetProperty("version", out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : version;
                icon = Market.AddressOf(e, "icon");
                perms = Market.PermissionsOf(e);
                can = !Catalog.IsReserved(x.Widget);
            }
            widgets.Add(new
            {
                widget = x.Widget, name, from = x.From, installed = m != null, version, icon, can,
                count = desk.Widgets.Count(w => w.Widget == x.Widget),
                permissions = perms.Where(Permissions.IsKnown).Distinct(StringComparer.OrdinalIgnoreCase),
                unknown = perms.Where(q => !Permissions.IsKnown(q)),
            });
        }
        string? themeId = desk.Theme?.Id;
        var theme = themeId == null ? null : Themes.Find(themeId) ?? d.ThemeInfos.GetValueOrDefault(themeId);
        byte[]? pic = d.Preview is { } f && new FileInfo(f).Length < 6 << 20 ? File.ReadAllBytes(f) : null;
        return new
        {
            token = d.Token,
            file = d.FromMarket ? Strings.FromMarket : Path.GetFileName(d.File),
            market = d.FromMarket,
            name = desk.Name, author = desk.Author, description = desk.Description, version = desk.Version, app = desk.App,
            created = desk.Created?.ToUnixTimeMilliseconds(),
            made = new { width = desk.Screen.PixelWidth, height = desk.Screen.PixelHeight, scale = Math.Round(desk.Screen.Scale * 100) },
            preview = pic != null ? "data:image/png;base64," + Convert.ToBase64String(pic) : null,
            screens = ScreenList(),
            screen = scr.DeviceName,
            crowded,
            theme = themeId == null ? null : new
            {
                id = themeId, name = theme?.DisplayName ?? desk.Theme?.Name ?? themeId, builtin = theme?.Builtin ?? false,
                installed = Themes.Find(themeId) is { Builtin: false }, carried = d.ThemeInfos.ContainsKey(themeId),
                // neither here nor in the file: the market's, installed when the desk is applied
                market = theme == null,
                tweaks = desk.Theme?.Tweaks?.Count ?? 0,
            },
            wallpaper = desk.Wallpaper == null ? null : new
            {
                file = d.WallpaperFile != null, source = desk.Wallpaper.Source, credit = desk.Wallpaper.Credit,
            },
            widgets,
            total = desk.Widgets.Count,
            // the layout the desktop as it is stays in
            before = Layout(Config.Data.ActiveLayout ?? "")?.Name ?? Strings.DeskBefore,
        };
    }

    /// The sheet picked another screen.
    public Task SetDeskScreen(string token, string? screen) => PostDeskAsync(Pending(token), screen);

    /// Installs the desk's widgets that aren't installed: the ones it carries, and the market's
    /// (checked against the market's list, and only with the permissions the sheet showed).
    public async Task<object> InstallDeskWidgetsAsync(string token, string? screen)
    {
        var d = Pending(token);
        var done = new List<string>();
        var failed = new List<string>();
        foreach (var x in d.Desk.Widgets.DistinctBy(w => w.Widget).Where(w => Catalog.Find(w.Widget) == null).ToList())
        {
            string name = FullWidget.Core.Text.Pick(x.Name, x.Widget);
            try
            {
                PendingPackage? pk = null;
                if (x.From == "file") { pk = Carried(d, x.Widget); d.Packages.Remove(x.Widget); }
                else if (x.From == "market" && await Market.WidgetEntryAsync(x.Widget) is { } e)
                {
                    var shown = Market.PermissionsOf(e).ToHashSet(StringComparer.OrdinalIgnoreCase);
                    var file = await Market.DownloadWidgetAsync(x.Widget);
                    try { pk = Packages.Open(file); }
                    finally { try { File.Delete(file); } catch (IOException) { } }
                    if (!pk.Manifest.Id.Equals(x.Widget, StringComparison.OrdinalIgnoreCase) || pk.Manifest.Permissions.Any(q => !shown.Contains(q)))
                    {
                        Log.Warn($"Desk: the market's {x.Widget} isn't what its list says; not installed");
                        Packages.Cancel(pk);
                        pk = null;
                    }
                }
                if (pk == null) { failed.Add(name); continue; }
                hotReload?.Mute(Paths.UserWidgetsDir);
                Packages.Install(pk, Catalog);
                Catalog.Scan();
                if (Catalog.Find(x.Widget) is { } m) { Permissions.Grant(Config.Data, m); done.Add(m.DisplayName); }
                else failed.Add(name);
            }
            catch (Exception ex) when (ex is BridgeException or InvalidDataException or IOException or UnauthorizedAccessException or HttpRequestException or TaskCanceledException)
            {
                Log.Warn($"Desk: {x.Widget} not installed ({ex.Message})");
                failed.Add(name);
            }
        }
        Config.SaveSoon();
        Log.Info($"Desk: installed {done.Count} widget(s){(failed.Count > 0 ? $", {failed.Count} not" : "")}");
        await PostDeskAsync(d, screen);
        if (deskOverlay is { Visible: true }) await LookAtDeskAsync(token, screen, deskWallpaperShown);
        return new { installed = done, failed };
    }

    bool deskWallpaperShown;

    /// The window that stepped aside for the desk over the screen, and gets its buttons: the
    /// control center (a .fwdesk, the market's), the AI workshop (the AI's desk) or the workshop by
    /// hand (a desk arranged there, App.Handshop.cs).
    enum DeskSide { None, ControlCenter, Workshop, Handshop }
    DeskSide deskAside;
    string? deskShown; // the token of the desk over the screen

    /// Shows the desk over the screen it would go on; the window it came from steps aside meanwhile.
    public async Task LookAtDeskAsync(string token, string? screen, bool wallpaper)
    {
        var d = Pending(token);
        var scr = ScreenNamed(screen);
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        var rects = PlaceDesk(d, scr, out _);
        if (deskOverlay == null || deskOverlay.IsDisposed)
        {
            deskOverlay = new DeskPreview(this, capture: false);
            deskOverlay.ActionTaken += OnDeskOverlay;
            deskOverlay.Said += text => _ = DeskAiSaidAsync(text);
        }
        deskWallpaperShown = wallpaper && d.WallpaperFile != null;
        deskOverlay.WallpaperFile = deskWallpaperShown ? d.WallpaperFile : null;
        // the AI's desk: another sentence can change it from here (with the AI service set up)
        bool ai = deskAi?.Desk == d, hand = handDesk?.Desk == d;
        deskOverlay.Typing = ai && AiKey() != null;
        var show = new
        {
            mode = "overlay", width = Math.Round(wa.Width / k, 1), height = Math.Round(wa.Height / k, 1), locale = Strings.Lang,
            wallpaper = deskWallpaperShown, fit = d.Desk.Wallpaper?.Fit ?? "fill",
            banner = new { title = Strings.DeskLookTitle(d.Desk.Name), text = ai ? Strings.DeskAiLookText : hand ? Strings.DeskHandLookText : Strings.DeskLookText },
            bar = new { apply = Strings.DeskApply, back = ai ? Strings.DeskBackToWorkshop : hand ? Strings.DeskBackToHandshop : Strings.DeskBack },
            say = deskOverlay.Typing ? new { hint = Strings.DeskAiSayHint, button = Strings.DeskAiSay } : null,
            items = await DeskCards(d.Desk, rects, d, deskOverlay),
        };
        deskShown = token;
        if (ai && workshop is { IsDisposed: false } ws) { ws.StepAside(true); deskAside = DeskSide.Workshop; }
        else if (hand && handshop is { IsDisposed: false } hs) { hs.StepAside(true); deskAside = DeskSide.Handshop; }
        else { controlCenter?.StepAside(true); deskAside = DeskSide.ControlCenter; }
        await deskOverlay.ShowOverAsync(wa, show);
    }

    /// The overlay's buttons: back to the window it came from, or apply from there.
    void OnDeskOverlay(string action)
    {
        var side = deskAside;
        HideDeskOverlay();
        if (side == DeskSide.Workshop) workshop?.Tell("deskAction", action);
        else if (side == DeskSide.Handshop) handshop?.Tell("deskAction", action);
        else controlCenter?.Post("deskAction", action);
    }

    /// The overlay goes, and the window that stepped aside for it comes back.
    void HideDeskOverlay()
    {
        deskOverlay?.Hide();
        var side = deskAside;
        deskAside = DeskSide.None;
        deskShown = null;
        if (side == DeskSide.Workshop) workshop?.StepAside(false);
        else if (side == DeskSide.Handshop) handshop?.StepAside(false);
        else if (side == DeskSide.ControlCenter) controlCenter?.StepAside(false);
    }

    /// The page the desk's wallpaper comes from, in the browser (the address from the desk itself).
    public void OpenDeskLink(string token)
    {
        if (Pending(token).Desk.Wallpaper?.Source is { } u && Link(u) is { } link)
            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(link) { UseShellExecute = true });
    }

    public void CancelDesk(string token)
    {
        if (deskShown == token) HideDeskOverlay();
        if (pendingDesks.Remove(token, out var d)) Desks.Drop(d);
        if (deskAi is { } ai && ai.Desk.Token == token)
        {
            ai.Asking?.Cancel();
            deskAi = null;
        }
        if (handDesk?.Desk.Token == token) handDesk = null;
    }

    /// A free layout name made from a desk's ("Cozy", "Cozy 2"…).
    string FreeLayoutName(string name)
    {
        name = name.Trim();
        if (name.Length > 24) name = name[..24].Trim();
        if (name.Length == 0) name = Strings.DeskDefaultName;
        string n = name;
        for (int i = 2; Config.Data.Layouts.Any(l => l.Name.Equals(n, StringComparison.OrdinalIgnoreCase)); i++)
            n = (name.Length > 20 ? name[..20] : name) + " " + i;
        return n;
    }

    /// Applies a desk: its themes installed, its widgets added (only to the new layout) where they
    /// go on the screen, the wallpaper if the user wants it; saved as a new layout and switched
    /// to. The desktop as it was stays a layout (made now if there was none in use).
    public async Task<object> ApplyDeskAsync(string token, string? screen, bool wallpaper)
    {
        var d = Pending(token);
        var scr = ScreenNamed(screen);
        HideDeskOverlay();

        // themes it names that are neither here nor in the file: from the market (a theme asks
        // for nothing, so there is nothing to confirm)
        foreach (var id in d.Desk.Widgets.Select(w => w.Theme).Append(d.Desk.Theme?.Id).OfType<string>().Distinct()
                     .Where(id => Themes.Find(id) == null && !d.ThemeInfos.ContainsKey(id)).ToList())
            try { await Market.InstallThemeAsync(id); }
            catch (BridgeException ex) { Log.Warn($"Desk: theme {id} not on the market ({ex.Message})"); }
        if (!pendingDesks.ContainsKey(token)) throw new BridgeException(Strings.AlreadyHandled);

        // its themes, unless the same or a newer version is here
        foreach (var (id, info) in d.ThemeInfos)
        {
            var have = Themes.Find(id);
            if (have != null && (have.Builtin || Packages.CompareVersions(info.Version ?? "0", have.Version ?? "0") <= 0)) continue;
            try { ThemePackages.Install(File.ReadAllBytes(d.Themes[id]), id); }
            catch (ThemePackages.BadThemeException ex) { Log.Warn($"Desk: theme {id} not installed ({ex.Message})"); }
        }
        Themes.Load();
        string? themeId = d.Desk.Theme?.Id is { } tid && Themes.Find(tid) != null ? tid : null;
        // the tweaks it was shared with become a theme of the user's, for the layout to bring along
        if (themeId != null && d.Desk.Theme!.Tweaks is { Count: > 0 } tweaks)
            try { themeId = ThemeStudio.SaveAs(Themes.Get(themeId), tweaks, d.Desk.Name, inherit: true).Id; }
            catch (ThemeStudio.StudioException ex) { Log.Warn($"Desk: its tweaks weren't kept ({ex.Message})"); }

        var before = Layout(Config.Data.ActiveLayout ?? "") ?? CreateLayout(FreeLayoutName(Strings.DeskBefore));
        before.Widgets = Snapshot();
        // switching back brings the theme back too: the layout left keeps the one in use, with the
        // global tweaks kept as a theme of the user's (switching themes clears them)
        if (themeId != null && before.ThemeId == null)
        {
            before.ThemeId = Config.Data.ThemeId;
            if (Config.Data.Theme.Count > 0)
                try
                {
                    before.ThemeId = ThemeStudio.SaveAs(Themes.Get(Config.Data.ThemeId), Config.Data.Theme, before.Name, inherit: true).Id;
                    Config.Data.ThemeId = before.ThemeId;
                    Config.Data.Theme.Clear();
                }
                catch (ThemeStudio.StudioException ex) { Log.Warn($"Desk: the tweaks of the desktop before weren't kept ({ex.Message})"); }
        }
        ReloadThemes();

        var rects = PlaceDesk(d, scr, out int crowded);
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        var l = new LayoutConfig { Name = FreeLayoutName(d.Desk.Name), ThemeId = themeId };
        foreach (var i in Config.Data.Instances) l.Widgets[i.Id] = new LayoutSpot { Off = true, X = i.X, Y = i.Y, Width = i.Width, Height = i.Height };
        int added = 0, skipped = 0;
        for (int n = 0; n < d.Desk.Widgets.Count; n++)
        {
            var x = d.Desk.Widgets[n];
            if (Catalog.Find(x.Widget) is not { } m) { skipped++; continue; }
            var r = rects[n];
            var inst = new InstanceConfig
            {
                Widget = m.Id,
                X = wa.X + (int)Math.Round(r.X * k), Y = wa.Y + (int)Math.Round(r.Y * k),
                Width = Math.Round(r.W, 1), Height = Math.Round(r.H, 1),
                Layer = x.Layer ?? "desktop", Locked = x.Locked, ClickThrough = x.ClickThrough,
                ThemeId = x.Theme != null && Themes.Find(x.Theme) != null ? x.Theme : null,
                CustomCss = x.Css,
                Settings = (x.Settings ?? new()).Where(kv => m.Settings.Any(s => s.Key == kv.Key)).ToDictionary(kv => kv.Key, kv => kv.Value.Clone()),
                Appearance = (x.Appearance ?? new()).ToDictionary(kv => kv.Key, kv => kv.Value.Clone()),
                Off = true, // on in the new layout only
            };
            Config.Data.Instances.Add(inst);
            l.Widgets[inst.Id] = new LayoutSpot { X = inst.X, Y = inst.Y, Width = inst.Width, Height = inst.Height };
            added++;
        }
        if (wallpaper && d.WallpaperFile is { } wf && Desks.KeepWallpaper(wf) is { } kept)
            l.Wallpaper = new LayoutWallpaper { File = kept, Monitor = scr.DeviceName, Fit = d.Desk.Wallpaper?.Fit };
        Config.Data.Layouts.Add(l);
        ApplyKeys();
        SwitchLayout(l.Id);
        pendingDesks.Remove(token);
        Desks.Drop(d);
        if (deskAi?.Desk == d) deskAi = null;
        if (handDesk?.Desk == d) handDesk = null;
        Log.Info($"Desk: applied '{d.Desk.Name}' as layout {l.Id} '{l.Name}' on {scr.DeviceName}: {added} widget(s), {skipped} not installed, {crowded} crowded{(l.Wallpaper != null ? ", with its wallpaper" : "")}; before: {before.Id} '{before.Name}'");
        return new { id = l.Id, name = l.Name, before = before.Id, beforeName = before.Name, added, skipped, crowded };
    }

    // ───────────────────────── wallpapers that layouts bring ─────────────────────────

    /// What a screen shows now, kept to bring back later (null when it has no picture file).
    LayoutWallpaper? KeepCurrentWallpaper(string? monitor)
    {
        var screen = Screen.AllScreens.FirstOrDefault(s => s.DeviceName == monitor) ?? Screen.PrimaryScreen!;
        if (Wallpaper.Current(screen) is not { } file || Desks.KeepWallpaper(file) is not { } kept)
        {
            Log.Info($"Wallpaper: {screen.DeviceName} has no picture file to come back to");
            return null;
        }
        return new LayoutWallpaper { File = kept, Monitor = screen.DeviceName, Fit = Wallpaper.Fit() };
    }

    /// Switching to a layout that brings a wallpaper: the one switched away from keeps what's on
    /// the screen now (unless it has one of its own), then the new one goes up.
    void SwitchWallpaper(LayoutConfig? from, LayoutConfig to)
    {
        if (to.Wallpaper is not { } wp) return;
        var file = Path.Combine(Paths.WallpapersDir, wp.File);
        if (!File.Exists(file)) { Log.Warn($"Layout {to.Id}: its wallpaper {wp.File} is gone"); return; }
        if (from != null && from.Wallpaper == null) from.Wallpaper = KeepCurrentWallpaper(wp.Monitor);
        Wallpaper.Set(file, wp.Monitor, wp.Fit);
    }

    /// A layout went: its wallpaper too, unless another layout has the same picture.
    void ForgetWallpaper(LayoutConfig gone)
    {
        if (gone.Wallpaper is not { } wp || Config.Data.Layouts.Any(l => l.Wallpaper?.File == wp.File)) return;
        try { File.Delete(Path.Combine(Paths.WallpapersDir, wp.File)); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { Log.Warn($"Wallpaper {wp.File} left behind ({ex.Message})"); }
    }
    /// A widget running in a preview of a desk (over the screen, or on the screen a desk is
    /// arranged on in the workshop), asking for what it shows: answered as for the installed
    /// widget on the desktop, with what it declared and the user allowed, so the weather shows the
    /// weather there too and not an empty card. Only what reads; nothing that does something.
    public async Task<object?> PreviewCallAsync(string widgetId, string method, JsonElement req)
    {
        var m = Catalog.Find(widgetId) ?? throw new BridgeException("not installed");
        var allowed = Permissions.Allowed(Config.Data, m);
        void Need(string perm) { if (!Permissions.Has(allowed, perm)) throw new BridgeException($"permission \"{perm}\" not allowed"); }
        string Arg(string k) => req.ValueKind == JsonValueKind.Object && req.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s : throw new BridgeException($"missing {k}");
        switch (method)
        {
            case "net.fetch": return await WidgetBridge.FetchAsync(m, allowed, req);
            case "system.info": Need("system"); return Providers.SystemInfo.Info();
            case "system.adapters": Need("system"); return Providers.SystemInfo.Adapters();
            case "shell.info":
                Need("shell.launch");
                int size = req.ValueKind == JsonValueKind.Object && req.TryGetProperty("size", out var sz) && sz.TryGetInt32(out var n) && n > 0 ? n : 64;
                return Launcher.Info(Arg("path"), size);
            case "recycle.query":
                if (!m.Builtin) throw new BridgeException("only built-in widgets");
                return await PowerActions.RecycleBinAsync();
            default: throw new BridgeException("not available in a preview");
        }
    }
}
