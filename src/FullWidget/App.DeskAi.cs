using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;
using FullWidget.Workshop;

namespace FullWidget;

/// One sentence, a whole desk (stage 5): the AI hears what the user wants and picks the widgets,
/// a theme and which ninth of the screen each goes in (Workshop/DeskPrompts.cs); FullWidget checks
/// the answer and lays it out on the chosen screen around the wallpaper's faces and busy parts
/// (Core/DeskPlan.cs, Core/WallLook.cs). A model that sees the screen (a picture of it is sent)
/// draws a box for each widget itself; FullWidget keeps them, moving only one on another or on a
/// face. What comes of it is a desk like an imported .fwdesk (a
/// PendingDesk), so looking at it over the screen, installing the market's widgets and applying it
/// as a new layout go the same way (App.Desks.cs). Another sentence changes the plan, not the
/// layout; widgets the AI wanted but that don't exist can be made in the AI workshop and take
/// their place in it. It all happens in the AI workshop's window ("排整個桌面").
sealed partial class App
{
    sealed class DeskAi
    {
        public required PendingDesk Desk { get; init; }
        public string Screen { get; set; } = "";
        /// The first sentence, and the ones that changed it since.
        public string Request { get; set; } = "";
        public List<string> Changes { get; } = new();
        /// A change copied for free mode, waiting for its answer to be pasted.
        public string? CopiedChange { get; set; }
        public DeskPlan? Plan { get; set; }
        /// The wallpaper of each screen looked at (null: no picture to look at).
        public Dictionary<string, WallLook?> Looks { get; } = new();
        public Dictionary<string, string> WallFiles { get; } = new();
        /// What the AI may use, read when it is first asked.
        public List<PlanEntry>? Widgets { get; set; }
        public List<DeskPrompts.Theme>? Themes { get; set; }
        public CancellationTokenSource? Asking { get; set; }
        public int Chars { get; set; }
        public int? Tokens { get; set; }
        public string? Error { get; set; }
        /// The plan laid out on the screen: a card for each of Desk.Desk.Widgets.
        public List<DeskLayout.RectD> Rects { get; set; } = new();
        /// The ninth each card was asked for.
        public List<int> Asked { get; set; } = new();
        /// The plan's boxes count: it came from a model that saw the screen.
        public bool Boxes { get; set; }
        /// The cards the AI put somewhere itself (a box), and the ones of those FullWidget moved.
        public List<bool> Own { get; set; } = new();
        public HashSet<int> Moved { get; set; } = new();
        public int Crowded { get; set; }
        public DateTime Told { get; set; }
    }

    DeskAi? deskAi;

    DeskAi DeskAiOf(string token) => deskAi is { } s && s.Desk.Token == token && pendingDesks.ContainsKey(token) ? s : throw new BridgeException(Strings.AlreadyHandled);

    /// "排整個桌面" in the workshop: a new go (one before it goes), with the wallpaper of the screen looked at.
    public async Task<object> DeskAiStartAsync(string? screen)
    {
        if (deskAi is { } old) CancelDesk(old.Desk.Token);
        var scr = ScreenNamed(screen);
        var dir = Path.Combine(Paths.StagingDir, "deskai-" + Guid.NewGuid().ToString("N")[..12]);
        Directory.CreateDirectory(dir);
        var p = new PendingDesk { File = "", Dir = dir, Desk = new DeskFile { Name = Strings.DeskAiName } };
        pendingDesks[p.Token] = p;
        var s = deskAi = new DeskAi { Desk = p, Screen = scr.DeviceName };
        await LookAtWallAsync(s, scr);
        RebuildDeskAi(s);
        Log.Info($"Desk AI: started on {scr.DeviceName}");
        return await DeskAiInfoAsync(s);
    }

    /// The wallpaper of a screen, looked at once (Core/WallLook.cs).
    async Task LookAtWallAsync(DeskAi s, Screen scr)
    {
        if (s.Looks.ContainsKey(scr.DeviceName)) return;
        var (file, fit) = WallpaperOfDesk(null, scr);
        WallLook? look = null;
        if (file != null)
        {
            s.WallFiles[scr.DeviceName] = file;
            try { look = await WallLooks.AnalyzeAsync(file, fit, scr.Bounds, scr.WorkingArea, ScaleOf(scr)); }
            catch (Exception ex) { Log.Error("Desk AI: the wallpaper couldn't be looked at", ex); }
        }
        s.Looks[scr.DeviceName] = look;
    }

    public async Task<object> DeskAiScreenAsync(string token, string? screen)
    {
        var s = DeskAiOf(token);
        var scr = ScreenNamed(screen);
        s.Screen = scr.DeviceName;
        await LookAtWallAsync(s, scr);
        RebuildDeskAi(s);
        return await DeskAiInfoAsync(s);
    }

    // ───────────────────────── what the AI may use ─────────────────────────

    static PlanEntry EntryOf(WidgetManifest m) => new()
    {
        Id = m.Id, Name = m.DisplayName, About = FullWidget.Core.Text.Pick(m.Description), Size = m.Size, Installed = true,
        Settings = m.Settings.Where(x => x.Type is not ("file" or "folder")).ToList(),
    };

    /// The installed widgets (FullWidget's own first), then the market's that aren't installed.
    async Task<List<PlanEntry>> PlanWidgetsAsync()
    {
        var list = Catalog.All.OrderByDescending(m => m.Builtin).ThenBy(m => m.Id, StringComparer.Ordinal).Select(EntryOf).ToList();
        if (await Market.EntriesAsync() is { } market)
            foreach (var e in market.Widgets.Take(120))
            {
                var id = e.GetProperty("id").GetString()!;
                if (Catalog.Find(id) != null || Catalog.IsReserved(id)) continue;
                var size = new SizeSpec();
                if (e.TryGetProperty("size", out var sz) && sz.ValueKind == JsonValueKind.Object)
                {
                    if (sz.TryGetProperty("width", out var w) && w.TryGetDouble(out var wd) && wd is > 32 and < 4000) size.Width = wd;
                    if (sz.TryGetProperty("height", out var h) && h.TryGetDouble(out var hd) && hd is > 32 and < 4000) size.Height = hd;
                }
                List<SettingSpec> settings = new();
                if (e.TryGetProperty("settings", out var st) && st.ValueKind == JsonValueKind.Array)
                    try { settings = (JsonSerializer.Deserialize<List<SettingSpec>>(st.GetRawText(), Json.File) ?? new()).Where(x => x.Key.Length > 0 && x.Type is not ("file" or "folder")).Take(40).ToList(); }
                    catch (JsonException) { }
                list.Add(new PlanEntry
                {
                    Id = id, Size = size, Settings = settings, Installed = false,
                    Name = e.TryGetProperty("name", out var n) ? FullWidget.Core.Text.Pick(n, id) : id,
                    About = e.TryGetProperty("description", out var d) ? FullWidget.Core.Text.Pick(d) : "",
                });
            }
        return list;
    }

    /// How a theme's cards look, in a word for the AI.
    static string CardsOf(Dictionary<string, JsonElement> look)
    {
        double opacity = look.TryGetValue("backgroundOpacity", out var o) && o.ValueKind == JsonValueKind.Number ? o.GetDouble() : 1;
        if (opacity < 0.15) return "none: text straight on the wallpaper";
        var bg = look.TryGetValue("background", out var b) && b.ValueKind == JsonValueKind.String ? b.GetString() ?? "" : "";
        if (bg.Length != 7 || bg[0] != '#') return "dark";
        var (_, _, l) = WallLooks.Hsl(Convert.ToInt32(bg[1..3], 16), Convert.ToInt32(bg[3..5], 16), Convert.ToInt32(bg[5..7], 16));
        return (l > 0.6 ? "light" : "dark") + (opacity < 0.7 ? ", see-through" : "");
    }

    async Task<List<DeskPrompts.Theme>> PlanThemesAsync()
    {
        var list = Themes.All.Select(t => new DeskPrompts.Theme(t.Id, t.DisplayName, FullWidget.Core.Text.Pick(t.Description), CardsOf(Appearance.Of(t)), false)).ToList();
        if (await Market.EntriesAsync() is { } market)
            foreach (var e in market.Themes.Take(40))
            {
                var id = e.GetProperty("id").GetString()!;
                if (Themes.Find(id) != null) continue;
                string? basis = e.TryGetProperty("base", out var b) && b.ValueKind == JsonValueKind.String ? b.GetString() : null;
                list.Add(new DeskPrompts.Theme(id, e.TryGetProperty("name", out var n) ? FullWidget.Core.Text.Pick(n, id) : id,
                    e.TryGetProperty("description", out var d) ? FullWidget.Core.Text.Pick(d) : "",
                    basis != null && Themes.Find(basis) is { Builtin: true } bt ? CardsOf(Appearance.Of(bt)) : "its own", true));
            }
        return list;
    }

    /// What the AI is told this time (the widgets and themes are read once per go).
    async Task<DeskPrompts.Facts> FactsAsync(DeskAi s, bool picture)
    {
        s.Widgets ??= await PlanWidgetsAsync();
        s.Themes ??= await PlanThemesAsync();
        var scr = ScreenNamed(s.Screen);
        double k = ScaleOf(scr);
        return new DeskPrompts.Facts(scr.WorkingArea.Width / k, scr.WorkingArea.Height / k, Math.Round(k, 2), s.Themes, Config.Data.ThemeId,
            s.Looks.GetValueOrDefault(scr.DeviceName), picture, s.Widgets, Strings.Lang);
    }

    /// A widget the plan may have: installed now (its manifest), or the market's.
    PlanEntry? PlanEntryOf(DeskAi s, string id) =>
        Catalog.Find(id) is { } m ? EntryOf(m) : s.Widgets?.FirstOrDefault(e => e.Id.Equals(id, StringComparison.OrdinalIgnoreCase) && !e.Installed);

    bool PlanThemeOk(DeskAi s, string id) => Themes.Find(id) != null || s.Themes?.Any(t => t.Id == id) == true;

    // ───────────────────────── asking ─────────────────────────

    /// The first sentence, or another that changes the plan: asked of the AI service, the answer
    /// checked and laid out. An answer with no usable plan in it is asked about once more.
    public async Task<object> DeskAiAskAsync(string token, string text)
    {
        var s = DeskAiOf(token);
        if (s.Asking != null) throw new BridgeException(Strings.WsBusy);
        text = text.Trim();
        if (text.Length == 0) throw new BridgeException(Strings.DeskAiNoRequest);
        if (text.Length > 2000) text = text[..2000];
        var (provider, url, model) = AiService() ?? throw new BridgeException(Strings.AiNoKey);
        var key = NeedAiKey();
        bool change = s.Plan != null;
        s.Asking = new CancellationTokenSource();
        s.Chars = 0;
        s.Error = null;
        var ct = s.Asking.Token;
        try
        {
            var facts = await FactsAsync(s, picture: AiCanSee() && Config.Data.Ai.Screenshots);
            bool sees = facts.Picture && facts.Wall?.Picture != null;
            var messages = change ? DeskPrompts.Change(facts, s.Request, s.Changes, s.Plan!, text) : DeskPrompts.Ask(facts, text);
            await PostDeskAiAsync(s);
            var started = DateTime.UtcNow;
            for (int attempt = 0; ; attempt++)
            {
                var answer = await AiClient.ChatAsync(url, model, key, messages, piece =>
                {
                    s.Chars += piece.Length;
                    if ((DateTime.UtcNow - s.Told).TotalMilliseconds > 200) { s.Told = DateTime.UtcNow; workshop?.Tell("deskProgress", new { token, chars = s.Chars }); }
                }, ct);
                if (answer.Tokens is int used) s.Tokens = (s.Tokens ?? 0) + used;
                var plan = DeskPlans.Parse(answer.Text, id => PlanEntryOf(s, id), id => PlanThemeOk(s, id), Strings.DeskAiName, out var problem);
                if (plan != null)
                {
                    if (change) s.Changes.Add(text); else s.Request = text;
                    TakePlan(s, plan, sees);
                    Log.Info($"Desk AI: {(change ? "changed" : "planned")} '{plan.Name}' with {provider.Id} / {model} in {(DateTime.UtcNow - started).TotalSeconds:0.0} s: " +
                             $"{plan.Widgets.Count} widget(s), {plan.Missing.Count} missing, {plan.Dropped.Count} dropped, {s.Crowded} crowded" +
                             (sees ? $"; it saw the screen: {s.Own.Count(o => o)} placed by it, {s.Moved.Count} moved" : ""));
                    break;
                }
                Log.Warn($"Desk AI: answer {attempt + 1} has no plan ({problem})");
                if (attempt > 0) throw new BridgeException(Strings.DeskAiNoPlan);
                messages.Add(new AiMessage("assistant", answer.Text.Length > 6000 ? answer.Text[..6000] : answer.Text));
                messages.Add(new AiMessage("user", $"FullWidget can't use that answer: {problem}. Answer again with only the JSON object, in the format given, using ids from WIDGETS."));
            }
        }
        catch (AiClient.AiException ex)
        {
            s.Error = ex.Message;
            throw new BridgeException(ex.Message);
        }
        catch (OperationCanceledException)
        {
            throw new BridgeException(Strings.WsStopped);
        }
        catch (BridgeException ex)
        {
            s.Error = ex.Message;
            throw;
        }
        finally
        {
            // no longer busy, before anything says how it stands
            s.Asking?.Dispose();
            s.Asking = null;
            if (deskAi == s) _ = PostDeskAiAsync(s);
        }
        return await DeskAiInfoAsync(s);
    }

    public void DeskAiStop(string token)
    {
        if (deskAi is { } s && s.Desk.Token == token) s.Asking?.Cancel();
    }

    /// Free mode: the whole question as text, for any AI chat (the bridge puts it on the clipboard).
    public async Task<string> DeskAiPromptAsync(string token, string text)
    {
        var s = DeskAiOf(token);
        text = text.Trim();
        if (text.Length == 0) throw new BridgeException(Strings.DeskAiNoRequest);
        var facts = await FactsAsync(s, picture: false);
        if (s.Plan == null)
        {
            s.Request = text;
            return DeskPrompts.ForCopy(facts, text);
        }
        s.CopiedChange = text;
        return DeskPrompts.ForCopy(facts, s.Request, s.Changes, s.Plan, text);
    }

    /// Free mode: the answer pasted back.
    public async Task<object> DeskAiPasteAsync(string token, string reply)
    {
        var s = DeskAiOf(token);
        if (s.Asking != null) throw new BridgeException(Strings.WsBusy);
        await FactsAsync(s, picture: false);
        var plan = DeskPlans.Parse(reply, id => PlanEntryOf(s, id), id => PlanThemeOk(s, id), Strings.DeskAiName, out var problem);
        if (plan == null)
        {
            Log.Warn($"Desk AI: the pasted answer has no plan ({problem})");
            throw new BridgeException(Strings.DeskAiNoPlan);
        }
        if (s.Plan != null && s.CopiedChange is { } c) s.Changes.Add(c);
        s.CopiedChange = null;
        s.Error = null;
        TakePlan(s, plan, false);
        Log.Info($"Desk AI: pasted '{plan.Name}': {plan.Widgets.Count} widget(s), {plan.Missing.Count} missing, {plan.Dropped.Count} dropped, {s.Crowded} crowded");
        return await DeskAiInfoAsync(s);
    }

    /// A new plan: the missing widgets already sent to the workshop (or made there) stay so. Its
    /// boxes count only when the model saw the screen (sees).
    void TakePlan(DeskAi s, DeskPlan plan, bool sees)
    {
        if (s.Plan != null)
            foreach (var m in plan.Missing)
                if (s.Plan.Missing.FirstOrDefault(o => o.What == m.What) is { } was) (m.Key, m.Sent) = (was.Key, was.Sent);
        s.Plan = plan;
        s.Boxes = sees;
        RebuildDeskAi(s);
    }

    // ───────────────────────── the desk it makes ─────────────────────────

    /// The plan laid out on its screen, as the desk the sheet, the look over the screen and
    /// applying use: each widget at its place and size, with the settings it has.
    void RebuildDeskAi(DeskAi s)
    {
        var scr = ScreenNamed(s.Screen);
        double k = ScaleOf(scr);
        var wa = scr.WorkingArea;
        double W = wa.Width / k, H = wa.Height / k;
        var look = s.Looks.GetValueOrDefault(scr.DeviceName);
        var plan = s.Plan;
        var desk = new DeskFile
        {
            Name = plan?.Name ?? Strings.DeskAiName, Description = plan?.Note, App = Version, Created = DateTimeOffset.Now,
            Screen = new DeskScreen { Width = Math.Round(W, 1), Height = Math.Round(H, 1), Scale = k, PixelWidth = scr.Bounds.Width, PixelHeight = scr.Bounds.Height },
        };
        s.Rects = new();
        s.Asked = new();
        s.Own = new();
        s.Moved = new();
        s.Crowded = 0;
        if (plan != null)
        {
            var cards = new List<PlanLayout.Card>();
            var shown = new List<(PlanWidget W, PlanEntry E)>();
            var used = plan.Widgets.Where(w => w.Region != null).Select(w => Array.IndexOf(DeskPlans.Regions, w.Region)).ToHashSet();
            foreach (var w in plan.Widgets)
            {
                if (PlanEntryOf(s, w.Id) is not { } e) continue;
                w.Placed = null;
                if (s.Boxes && w.Box is { } b)
                {
                    // where the AI drew it, at a size the widget allows (around the same middle)
                    var (bw, bh) = PlanLayout.SizeOfBox(e.Size, b[2] / 100 * W, b[3] / 100 * H, W, H);
                    double cx = (b[0] + b[2] / 2) / 100 * W, cy = (b[1] + b[3] / 2) / 100 * H;
                    int at = WallLooks.NinthOf(cx, cy, W, H);
                    used.Add(at);
                    cards.Add(new PlanLayout.Card(bw, bh, e.Size.MinWidth, e.Size.MinHeight, at, new DeskLayout.RectD(cx - bw / 2, cy - bh / 2, bw, bh)));
                    shown.Add((w, e));
                    continue;
                }
                var (cw, ch) = PlanLayout.SizeOf(e.Size, w.Size, W, H);
                // no place given: the calmest corner or edge nothing else uses
                int ninth = w.Region != null ? Array.IndexOf(DeskPlans.Regions, w.Region) : FreeNinth(used, look);
                used.Add(ninth);
                cards.Add(new PlanLayout.Card(cw, ch, e.Size.MinWidth, e.Size.MinHeight, ninth));
                shown.Add((w, e));
            }
            var avoid = plan.Avoid.Select(r => Array.IndexOf(DeskPlans.Regions, r)).Where(i => i >= 0).ToList();
            var rects = PlanLayout.Arrange(cards, W, H, look?.Faces ?? new(), look?.Detail, avoid, out int crowded, out var moved);
            for (int n = 0; n < shown.Count; n++)
            {
                var (w, e) = shown[n];
                var m = Catalog.Find(e.Id);
                var settings = DeskPlans.CleanSettings(m != null ? m.Settings : e.Settings, w.Settings, out _);
                desk.Widgets.Add(new DeskWidget
                {
                    Widget = e.Id, Version = m?.Version, From = m is { Builtin: true } ? "builtin" : "market", Name = Json.Element(e.Name),
                    Width = rects[n].W, Height = rects[n].H, Place = DeskLayout.PlaceOf(rects[n], W, H),
                    Settings = settings.Count > 0 ? settings : null,
                });
                var r = rects[n];
                w.Placed = new[] { Math.Round(r.X / W * 100, 1), Math.Round(r.Y / H * 100, 1), Math.Round(r.W / W * 100, 1), Math.Round(r.H / H * 100, 1) };
            }
            s.Rects = rects;
            s.Asked = cards.Select(c => c.Ninth).ToList();
            s.Own = cards.Select(c => c.Want != null).ToList();
            s.Moved = moved.ToHashSet();
            s.Crowded = crowded;
            if (plan.Theme != null || plan.Look.Count > 0)
            {
                var id = plan.Theme ?? Config.Data.ThemeId;
                desk.Theme = new DeskTheme
                {
                    Id = id, Name = Themes.Find(id)?.DisplayName ?? s.Themes?.FirstOrDefault(t => t.Id == id)?.Name,
                    Tweaks = plan.Look.Count > 0 ? new Dictionary<string, JsonElement>(plan.Look) : null,
                };
            }
        }
        s.Desk.Desk = desk;
    }

    /// A corner or edge no widget uses, the calmest on the wallpaper; the middle only when all are taken.
    static int FreeNinth(HashSet<int> used, WallLook? look)
    {
        var free = new[] { 2, 0, 8, 6, 5, 3, 1, 7 }.Where(n => !used.Contains(n)).ToList();
        if (free.Count == 0) return used.Contains(4) ? 2 : 4;
        return look == null ? free[0] : free.OrderBy(n => look.Detail[n] > 0.42 ? 1 : 0).ThenBy(n => free.IndexOf(n)).First();
    }

    async Task PostDeskAiAsync(DeskAi s)
    {
        try { workshop?.Tell("desk", await DeskAiInfoAsync(s)); }
        catch (Exception ex) { Log.Error("Desk AI: couldn't show it", ex); }
    }

    /// The go there is now (the workshop opened again, or its page reloaded), or null.
    public async Task<object?> DeskAiNowAsync() => deskAi is { } s && pendingDesks.ContainsKey(s.Desk.Token) ? await DeskAiInfoAsync(s) : null;

    /// The wallpaper of the go's screen as Windows shows it on the work area (a PNG 640 wide), for the
    /// workshop's picture of the desk; null when there's no picture.
    public string? DeskAiWall(string token) =>
        DeskAiOf(token) is var s && s.Looks.GetValueOrDefault(s.Screen)?.Picture is { } png ? "data:image/png;base64," + Convert.ToBase64String(png) : null;

    /// What the workshop shows: the screen and its wallpaper, the AI service, and the plan with its
    /// widgets' state (installed, from the market, where they went, and where they are on the screen).
    async Task<object> DeskAiInfoAsync(DeskAi s)
    {
        var scr = ScreenNamed(s.Screen);
        double k = ScaleOf(scr);
        double W = scr.WorkingArea.Width / k, H = scr.WorkingArea.Height / k;
        var look = s.Looks.GetValueOrDefault(scr.DeviceName);
        var svc = AiService();
        var plan = s.Plan;
        var desk = s.Desk.Desk;
        List<object>? widgets = null;
        if (plan != null)
        {
            widgets = new();
            for (int n = 0; n < desk.Widgets.Count; n++)
            {
                var x = desk.Widgets[n];
                var m = Catalog.Find(x.Widget);
                string? icon = m != null ? Icons.For(m) : null;
                string[] perms = Array.Empty<string>();
                bool can = m != null;
                if (m == null && await Market.WidgetEntryAsync(x.Widget) is { } e)
                {
                    icon = Market.AddressOf(e, "icon");
                    perms = Market.PermissionsOf(e);
                    can = true;
                }
                var r = s.Rects[n];
                int at = WallLooks.NinthOf(r.Cx, r.Cy, W, H);
                widgets.Add(new
                {
                    widget = x.Widget, name = m?.DisplayName ?? FullWidget.Core.Text.Pick(x.Name, x.Widget), icon, installed = m != null, can,
                    x = Math.Round(r.X, 1), y = Math.Round(r.Y, 1), w = Math.Round(r.W, 1), h = Math.Round(r.H, 1),
                    region = DeskPlans.Regions[at], asked = DeskPlans.Regions[s.Asked[n]],
                    // the AI put it there itself (it saw the screen), and FullWidget moved it off another or a face
                    own = s.Own[n], moved = s.Moved.Contains(n),
                    size = plan.Widgets.FirstOrDefault(w => w.Id == x.Widget)?.Size ?? "m",
                    settings = x.Settings?.Count ?? 0,
                    permissions = perms.Where(Permissions.IsKnown).Distinct(StringComparer.OrdinalIgnoreCase),
                    unknown = perms.Where(q => !Permissions.IsKnown(q)),
                });
            }
        }
        string? themeId = desk.Theme?.Id;
        var theme = themeId != null ? Themes.Find(themeId) : null;
        return new
        {
            token = s.Desk.Token,
            screens = ScreenList(),
            screen = scr.DeviceName,
            // the work area in DIP, which the widgets' places are in
            area = new { w = Math.Round(W, 1), h = Math.Round(H, 1) },
            ai = new
            {
                ready = AiKey() != null,
                provider = svc?.Provider.Name is { Length: > 0 } pn ? pn : svc?.Url,
                model = svc?.Model,
                picture = svc != null && AiCanSee() && Config.Data.Ai.Screenshots && look?.Picture != null,
                // the model could see the screen, were screenshots on
                sees = svc != null && AiCanSee(),
            },
            wall = look == null
                ? (object)new { none = true, file = s.WallFiles.ContainsKey(scr.DeviceName) }
                : new
                {
                    none = false,
                    calm = Enumerable.Range(0, 9).Where(n => n != 4 && look.DetailWord(n) == "calm").Select(n => DeskPlans.Regions[n]),
                    busy = Enumerable.Range(0, 9).Where(n => look.DetailWord(n) == "busy").Select(n => DeskPlans.Regions[n]),
                    faces = look.FacesChecked ? look.Faces.Select(f => DeskPlans.Regions[WallLooks.NinthOf(f.Cx, f.Cy, W, H)]).Distinct() : null,
                    // where they are, in DIP from the work area's corner
                    boxes = look.Faces.Select(f => new { x = f.X, y = f.Y, w = f.W, h = f.H }),
                    facesChecked = look.FacesChecked,
                    accent = look.Accent,
                    dark = look.Light.Average() < 0.45,
                },
            request = s.Request,
            changes = s.Changes,
            busy = s.Asking != null,
            chars = s.Chars,
            tokens = s.Tokens,
            error = s.Error,
            plan = plan == null ? null : new
            {
                name = plan.Name,
                note = plan.Note,
                theme = themeId == null ? null : new { id = themeId, name = theme?.DisplayName ?? desk.Theme?.Name ?? themeId, market = theme == null },
                look = plan.Look,
                widgets,
                missing = plan.Missing.Select(m => new
                {
                    key = m.Key, what = m.What, region = m.Region, state = m.Made != null ? "made" : m.Sent ? "sent" : "",
                    made = m.Made != null ? Catalog.Find(m.Made)?.DisplayName ?? m.Made : null,
                }),
                dropped = plan.Dropped.Distinct().Take(12),
                crowded = s.Crowded,
                // the AI placed the widgets itself, looking at the screen
                own = s.Own.Any(o => o),
            },
            before = Layout(Config.Data.ActiveLayout ?? "")?.Name ?? Strings.DeskBefore,
        };
    }

    // ───────────────────────── over the screen, and the workshop ─────────────────────────

    /// A sentence typed on the bar over the screen: asked, then shown again.
    async Task DeskAiSaidAsync(string text)
    {
        if (deskAi is not { } s) return;
        deskOverlay?.Tell("busy", Strings.DeskAiChanging);
        try
        {
            await DeskAiAskAsync(s.Desk.Token, text);
            if (deskOverlay is { Visible: true } && deskAi == s) await LookAtDeskAsync(s.Desk.Token, s.Screen, false);
        }
        catch (BridgeException ex) { deskOverlay?.Tell("problem", ex.Message); }
    }

    /// A widget the AI wanted but that doesn't exist: a new draft in the workshop, with its
    /// description; once made there, it takes its place in the plan (DeskAiMade).
    public void DeskAiMake(string token, string key)
    {
        var s = DeskAiOf(token);
        var m = s.Plan?.Missing.FirstOrDefault(x => x.Key == key) ?? throw new BridgeException(Strings.AlreadyHandled);
        m.Sent = true;
        HideDeskOverlay();
        ShowWorkshop().Start(m.What, null, $"desk:{token}:{key}");
        _ = PostDeskAiAsync(s);
    }

    /// The workshop put a widget made for a missing one on the desktop: into the plan instead, where
    /// the AI wanted it. False when that plan is gone (the widget then goes on the desktop).
    bool DeskAiMade(string forDesk, WidgetManifest m)
    {
        if (deskAi is not { Plan: { } plan } s || !forDesk.StartsWith($"desk:{s.Desk.Token}:", StringComparison.Ordinal)) return false;
        var key = forDesk[$"desk:{s.Desk.Token}:".Length..];
        if (plan.Missing.FirstOrDefault(x => x.Key == key) is not { } miss) return false;
        miss.Made = m.Id;
        miss.Sent = true;
        if (!plan.Widgets.Any(w => w.Id.Equals(m.Id, StringComparison.OrdinalIgnoreCase)))
            plan.Widgets.Add(new PlanWidget { Id = m.Id, Region = miss.Region, Size = miss.Size, Box = miss.Box });
        RebuildDeskAi(s);
        Log.Info($"Desk AI: {m.Id} made in the workshop for '{miss.What}'");
        _ = PostDeskAiAsync(s);
        return true;
    }

    /// The name of the plan a draft's widget goes into, while that plan is there.
    public string? DeskAiNameFor(string? forDesk) =>
        forDesk != null && deskAi is { Plan: { } plan } s && forDesk.StartsWith($"desk:{s.Desk.Token}:", StringComparison.Ordinal) ? plan.Name : null;
}
