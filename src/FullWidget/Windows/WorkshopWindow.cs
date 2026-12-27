using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Workshop;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using static FullWidget.Native.Win32;

namespace FullWidget.Windows;

/// The AI workshop: a window of its own (ui/workshop) with the conversation on the left, the
/// widget running in the middle and its properties and versions on the right. The widget in the
/// middle is a real widget page with the real SDK (a WidgetWindow in preview mode, a child of this
/// window), allowed only what the user allowed for it here.
///
/// Free mode: FullWidget writes the prompt, the user copies it into any AI chat and pastes the
/// answer back. API mode: FullWidget asks the user's chosen service itself (Workshop/Ai.cs) and
/// fixes what its check finds, twice at most. Either way each change is a version (Draft).
///
/// "排整個桌面" happens here too: a sentence, the AI's plan drawn over a picture of the screen,
/// another sentence to change it, a look over the real screen, and applying it (App.DeskAi.cs).
///
/// The same window is the workshop by hand (手搓工坊, Hand, App.Handshop.cs): a code editor where
/// the conversation is, the files written as they are typed and the preview reloaded, a version
/// made whenever the user pauses; and a desk arranged by dragging widgets on a picture of the
/// screen (ui/workshop/stage.html, on a host of its own so the widgets running there are kept in
/// by its CSP, as on the desk preview).
///
/// Both design themes too (設計主題): WorkshopWindow.Theme.cs.
sealed partial class WorkshopWindow : Form
{
    const string Host = "workshop.fullwidget.local";
    public const string StageHost = "stage.fullwidget.local";
    static readonly Color Surface = Color.FromArgb(14, 16, 19);
    static readonly Color StageColor = Color.FromArgb(9, 11, 14);
    const int MaxFixes = 2;

    readonly App app;
    readonly WebView2 web;
    bool ready;
    readonly List<(string ev, object? data)> queued = new();
    PageWatch? watch;

    Draft? draft;
    WidgetWindow? preview, compareA, compareB;
    Rectangle stage, stageA, stageB;
    bool covered; // a dialog of the page is over the preview
    string? previewTheme;
    readonly List<string> pageErrors = new();
    CancellationTokenSource? asking;

    /// The workshop by hand: no AI here.
    public bool Hand { get; }

    public WorkshopWindow(App app, bool hand = false)
    {
        this.app = app;
        Hand = hand;
        Text = $"{Strings.AppName} {(hand ? Strings.Handshop : Strings.Workshop)}";
        Icon = AppIcon.Create();
        BackColor = Surface;
        StartPosition = FormStartPosition.Manual;
        web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Surface };
        Controls.Add(web);
    }

    public string? DraftId => draft?.Id;

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int dark = 1;
        DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, 4);
        uint caption = (uint)(Surface.B << 16 | Surface.G << 8 | Surface.R);
        DwmSetWindowAttribute(Handle, DWMWA_CAPTION_COLOR, ref caption, 4);
    }

    protected override async void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        WindowPlace.Apply(this, Hand ? "handshop" : "workshop", new Size(1280, 800), new Size(980, 620));
        try
        {
            await web.EnsureCoreWebView2Async(app.Env);
            var core = web.CoreWebView2;
            bool dev = app.Config.Data.DeveloperMode;
            core.Settings.AreDevToolsEnabled = dev;
            core.Settings.AreDefaultContextMenusEnabled = true; // copy and paste in the conversation
            core.Settings.AreBrowserAcceleratorKeysEnabled = dev;
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            core.Settings.IsGeneralAutofillEnabled = false;
            core.Settings.IsPasswordAutosaveEnabled = false;
            core.SetVirtualHostNameToFolderMapping(Host, Paths.WorkshopUiDir, CoreWebView2HostResourceAccessKind.Allow);
            // the control center's styles and words, shared
            core.SetVirtualHostNameToFolderMapping("app.fullwidget.local", Paths.ControlCenterDir, CoreWebView2HostResourceAccessKind.Allow);
            core.WebMessageReceived += OnMessage;
            core.NewWindowRequested += (_, a) => a.Handled = true;
            core.NavigationStarting += (_, a) =>
            {
                if (!a.Uri.StartsWith($"https://{Host}/", StringComparison.OrdinalIgnoreCase)) a.Cancel = true;
                else ready = false;
            };
            // the stage a desk is arranged on (by hand) or a theme is shown on, and the widgets in it: nowhere else
            core.AddWebResourceRequestedFilter($"https://{StageHost}/*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += OnStageResource;
            core.FrameNavigationStarting += (_, a) =>
            {
                if (!a.Uri.StartsWith($"https://{StageHost}/", StringComparison.OrdinalIgnoreCase) && !a.Uri.StartsWith("about:", StringComparison.OrdinalIgnoreCase)) a.Cancel = true;
            };
            watch = new PageWatch(Hand ? "Handshop" : "Workshop", $"https://{Host}/", () => IsDisposed ? null : web.CoreWebView2);
            string url = $"https://{Host}/index.html{(Hand ? "?hand=1" : "")}";
            watch.Attach(core, url);
            await UiAccent.AttachAsync(core);
            if (IsDisposed) return;
            core.Navigate(url);
        }
        catch (Exception ex) { Log.Error("Workshop failed to load", ex); }
    }

    protected override void OnActivated(EventArgs e) { base.OnActivated(e); OnTopWhileActive.Activated(this); }
    protected override void OnDeactivate(EventArgs e) { base.OnDeactivate(e); OnTopWhileActive.Deactivated(this); }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        asking?.Cancel();
        try { CommitHand(); } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { Log.Warn($"Workshop: the last edits weren't kept as a version ({ex.Message})"); }
        ClosePreviews();
        watch?.Dispose();
        base.OnFormClosed(e);
    }

    // ───────────────────────── page ↔ host ─────────────────────────

    void Post(string ev, object? data)
    {
        if (!ready) { queued.Add((ev, data)); return; }
        Send(ev, data);
    }

    void Send(string ev, object? data)
    {
        if (IsDisposed || web.CoreWebView2 == null) return;
        try { web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(new { ev, d = data }, Json.Web)); }
        catch (Exception ex) { Log.Warn($"Workshop: sending {ev} failed ({ex.Message})"); }
    }

    void Push() => Post("state", State());

    /// An event for the page from elsewhere in FullWidget (the desk the AI arranges: App.DeskAi.cs).
    public void Tell(string ev, object? data) => Post(ev, data);

    async void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        // only the workshop's own page, not a frame in it (a widget on the stage)
        if (!e.Source.StartsWith($"https://{Host}/", StringComparison.OrdinalIgnoreCase)) return;
        JsonElement msg;
        try { msg = JsonSerializer.Deserialize<JsonElement>(e.WebMessageAsJson); }
        catch { return; }
        if (msg.ValueKind != JsonValueKind.Object || !msg.TryGetProperty("m", out var mEl) || mEl.ValueKind != JsonValueKind.String) return;
        string method = mEl.GetString()!;
        bool hasId = msg.TryGetProperty("id", out var id);
        var p = msg.TryGetProperty("p", out var pEl) ? pEl : default;
        if (method == "ready")
        {
            watch?.Ready();
            ready = true;
            Send("state", State());
            foreach (var (ev, data) in queued) Send(ev, data);
            queued.Clear();
            return;
        }
        try
        {
            var r = await HandleAsync(method, p);
            if (hasId) Reply(new { id, r });
        }
        catch (Exception ex)
        {
            if (ex is not (BridgeException or Draft.DraftException or AiClient.AiException)) Log.Error($"Workshop: {method} failed", ex);
            if (hasId) Reply(new { id, e = ex.Message });
        }
    }

    void Reply(object payload)
    {
        if (IsDisposed || web.CoreWebView2 == null) return;
        web.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(payload, Json.Web));
    }

    static string? Str(JsonElement p, string k) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
    static string Req(JsonElement p, string k) => Str(p, k) is { Length: > 0 } s ? s : throw new BridgeException($"missing {k}");
    static double Num(JsonElement p, string k) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : 0;
    static bool On(JsonElement p, string k) => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.True;

    Draft Current => draft ?? throw new BridgeException(Strings.NoDraft);

    async Task<object?> HandleAsync(string method, JsonElement p)
    {
        switch (method)
        {
            case "ws.state": return State();
            case "ws.new": return Opened(Str(p, "kind") == Draft.ThemeKind ? NewThemeDraft(NameFrom(Req(p, "request"))) : await NewDraftAsync(Req(p, "request")));

            // a theme made from scratch (WorkshopWindow.Theme.cs)
            case "ws.newTheme": return Opened(NewThemeDraft(Str(p, "name") ?? ""));
            case "ws.themeEdit": EditTheme(Req(p, "key"), p.TryGetProperty("value", out var tv) ? tv : default); return null;
            case "ws.themeBack": ThemeBack(); return null;

            // by hand: a widget written in the code editor (the preview and property panel as above)
            case "ws.newHand": return Opened(NewHandDraft(Str(p, "name")));
            case "ws.files": { var d = Current; return new { current = d.Current, files = d.TextFilesNow() }; }
            case "ws.write": WriteLive(Req(p, "path"), Str(p, "text") ?? ""); return null;
            case "ws.commit": CommitHand(); Push(); return new { current = draft?.Current };
            case "ws.addFile": AddFile(Req(p, "path")); return new { current = Current.Current };
            case "ws.removeFile": RemoveFile(Req(p, "path")); return null;
            case "ws.manifest": EditManifest(p); return null;

            // by hand: a desk arranged on a picture of the screen (App.Handshop.cs)
            case "ws.handWidgets": return app.HandWidgets();
            case "ws.handThemes": return app.HandThemes(StageHost);
            case "ws.handScreen":
            {
                var (info, png) = await app.HandScreenAsync(Str(p, "screen"));
                stagePicture = png;
                stagePictureRev++;
                return new { info, picture = png != null ? $"https://{StageHost}/workarea.png?v={stagePictureRev}" : null };
            }
            case "ws.handFrom": return app.HandFrom(Str(p, "source"), Str(p, "screen"), StageHost);
            case "ws.handLook": await app.HandLookAsync(p); return null;
            case "ws.handApply": return await app.HandApplyAsync(p);

            // "排整個桌面": one sentence, a whole desk (App.DeskAi.cs, App.Desks.cs)
            case "ws.deskStart": return await app.DeskAiStartAsync(Str(p, "screen"));
            case "ws.deskNow": return await app.DeskAiNowAsync();
            case "ws.deskWall": return app.DeskAiWall(Req(p, "token"));
            case "ws.deskScreen": return await app.DeskAiScreenAsync(Req(p, "token"), Str(p, "screen"));
            case "ws.deskAsk": return await app.DeskAiAskAsync(Req(p, "token"), Req(p, "text"));
            case "ws.deskStop": app.DeskAiStop(Req(p, "token")); return null;
            case "ws.deskCopy":
            {
                var text = await app.DeskAiPromptAsync(Req(p, "token"), Req(p, "text"));
                Clipboard.SetText(text);
                return new { chars = text.Length };
            }
            case "ws.deskPaste": return await app.DeskAiPasteAsync(Req(p, "token"), Req(p, "text"));
            case "ws.deskMake": app.DeskAiMake(Req(p, "token"), Req(p, "key")); return null;
            case "ws.deskInstall": return await app.InstallDeskWidgetsAsync(Req(p, "token"), Str(p, "screen"));
            case "ws.deskLook": await app.LookAtDeskAsync(Req(p, "token"), Str(p, "screen"), false); return null;
            case "ws.deskApply": return await app.ApplyDeskAsync(Req(p, "token"), Str(p, "screen"), false);
            case "ws.deskUndo": app.SwitchLayout(Req(p, "id")); return null;
            case "ws.deskClose": app.CancelDesk(Req(p, "token")); return null;
            case "ws.open": OpenDraft(Req(p, "id")); return null;
            case "ws.closeDraft": CloseDraft(); return null;
            case "ws.rename":
                if (Current.IsTheme) { EditTheme("name", JsonSerializer.SerializeToElement(Req(p, "name"))); return null; }
                Current.Name = Req(p, "name").Trim() is { Length: > 0 } n ? (n.Length > 40 ? n[..40] : n) : Current.Name;
                Current.Save();
                Push();
                return null;
            case "ws.delete":
            {
                var d = Draft.Load(Req(p, "id")) ?? throw new BridgeException(Strings.NoDraft);
                if (draft?.Id == d.Id) { ClosePreviews(); draft = null; }
                app.Storage.DeleteInstance(d.InstanceId);
                d.Delete();
                Push();
                return null;
            }
            case "ws.stageCall":
                // a widget on the screen a desk is arranged on, asking for what it shows
                return await app.PreviewCallAsync(Req(p, "widget"), Req(p, "m"), p.TryGetProperty("req", out var r) && r.ValueKind == JsonValueKind.Object ? r : default);
            case "ws.stage":
                stage = Rect(p, "main"); stageA = Rect(p, "a"); stageB = Rect(p, "b");
                Place();
                return null;
            case "ws.cover": covered = On(p, "on"); foreach (var w in Previews()) w.ShowPreview(!covered); return null;

            // free mode: the prompt to copy, the answer pasted back
            case "ws.prompt":
            {
                var d = Current;
                string text = Str(p, "kind") == "fix" && LastProblems.Count > 0
                    ? Prompts.ForCopy(Prompts.Fix(LastProblems, d.TextFilesNow(), Prompts.Answer.WholeFiles, Strings.Lang, d.IsTheme), d.IsTheme)
                    : On(p, "pointed") && lastPointed != null && !d.IsTheme
                    ? Prompts.ForCopy(Prompts.PointAt(Req(p, "request"), lastPointed, d.TextFilesNow(), Prompts.Answer.WholeFiles, Strings.Lang))
                    : Prompts.ForCopy(Prompts.Request(Req(p, "request"), d.TextFilesNow(), Fresh(d), Prompts.Answer.WholeFiles, Strings.Lang, d.IsTheme), d.IsTheme);
                if (Str(p, "kind") != "fix") d.AddChat(new ChatMessage { Role = "user", Text = Req(p, "request") });
                Clipboard.SetText(text);
                Push();
                return new { chars = text.Length };
            }
            case "ws.paste": NotWhileAnswering(); return await PasteAsync(Req(p, "text"));

            // API mode
            case "ws.ask": return On(p, "pointed") ? await AskPointedAsync(Req(p, "request")) : await AskAsync(Req(p, "request"), null);
            case "ws.stop": asking?.Cancel(); return null;
            case "ws.fix": return await AskAsync(Strings.WsFixRequest, null, fix: true);

            // the preview
            case "ws.reload": _ = ReloadAsync(); return null;
            case "ws.theme": previewTheme = Str(p, "id"); if (preview != null) { preview.Cfg.ThemeId = previewTheme; preview.ApplyAppearance(); } Push(); return null;
            case "ws.grant":
                CommitHand();
                Current.Grants = DeclaredPermissions(Current);
                Current.Save();
                Push();
                _ = ReloadAsync();
                return null;
            case "ws.pick": await PickAsync(On(p, "on"), Str(p, "selector")); return null;
            case "ws.style":
                NotWhileAnswering();
                CommitHand();
                Style(Req(p, "selector"), Req(p, "prop"), Str(p, "value"), On(p, "important"));
                return null;

            // versions
            case "ws.undo": NotWhileAnswering(); CommitHand(); Current.Undo(); AfterVersion(); return null;
            case "ws.redo": NotWhileAnswering(); CommitHand(); Current.Redo(); AfterVersion(); return null;
            case "ws.restore": NotWhileAnswering(); CommitHand(); Current.Restore((int)Num(p, "n")); AfterVersion(); return null;
            case "ws.compare": CommitHand(); Compare((int)Num(p, "a"), (int)Num(p, "b")); return null;
            case "ws.compareEnd": EndCompare(); return null;

            // done
            case "ws.install": CommitHand(); return Current.IsTheme ? InstallTheme(On(p, "confirmed"), On(p, "use")) : Install(On(p, "confirmed"));
            case "ws.marketCheck": return MarketCheck(Str(p, "github"));
            case "ws.export": CommitHand(); return Current.IsTheme ? ExportThemeDraft(Str(p, "github")) : Export(Str(p, "github"));
            case "ws.report": App.ReportAiContent(); return null;
            case "ws.contributing":
                System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(app.Market.ContributingUri.ToString()) { UseShellExecute = true });
                return null;
            case "ws.folder": System.Diagnostics.Process.Start("explorer.exe", $"\"{Current.WidgetDir}\""); return null;
            case "ws.settings": app.OpenControlCenter(page: "settings"); return null;
            case "ws.file":
            {
                var rel = Draft.SafePath(Req(p, "path")) ?? throw new BridgeException("bad path");
                var full = Path.Combine(Current.WidgetDir, rel);
                return File.Exists(full) ? new { path = rel, text = File.ReadAllText(full) } : null;
            }
        }
        throw new BridgeException($"unknown method '{method}'");
    }

    Rectangle Rect(JsonElement p, string key)
    {
        if (p.ValueKind != JsonValueKind.Object || !p.TryGetProperty(key, out var r) || r.ValueKind != JsonValueKind.Object) return Rectangle.Empty;
        double k = p.TryGetProperty("dpr", out var d) && d.TryGetDouble(out var dv) && dv > 0 ? dv : DeviceDpi / 96.0;
        double G(string n) => r.TryGetProperty(n, out var v) && v.TryGetDouble(out var x) ? x : 0;
        return new Rectangle((int)Math.Round(G("x") * k), (int)Math.Round(G("y") * k), (int)Math.Round(G("w") * k), (int)Math.Round(G("h") * k));
    }

    // ───────────────────────── drafts ─────────────────────────

    object Opened(Draft d) => new { id = d.Id };

    /// A draft is "fresh" until something other than the template is in it.
    static bool Fresh(Draft d) => d.FromTemplate && d.Versions.All(v => v.Kind == "start");

    /// Back to the start: what to make, and the drafts there are.
    void CloseDraft()
    {
        asking?.Cancel();
        CommitHand();
        ClosePreviews();
        themeCompare = null;
        draft = null;
        pickOn = false;
        pickSelector = null;
        LastProblems.Clear();
        Push();
    }

    public void OpenDraft(string id)
    {
        // open in one workshop at a time: the other lets it go (its last edits kept) first
        app.OtherWorkshop(this)?.DraftTaken(id);
        CommitHand();
        var d = Draft.Load(id) ?? throw new BridgeException(Strings.NoDraft);
        EndCompare();
        pickOn = false;
        pickSelector = null;
        draft = d;
        pageErrors.Clear();
        LastProblems.Clear();
        _ = ReloadAsync();
        Push();
    }

    /// The desk a new draft is for (from Start), until a draft is made.
    string? startFor;

    async Task<Draft> NewDraftAsync(string request)
    {
        string name = NameFrom(request);
        var d = Draft.Create(name, Draft.FreeWidgetId(name, id => app.Catalog.Find(id) != null));
        if (startFor != null)
        {
            d.For = startFor;
            d.Save();
            startFor = null;
        }
        OpenDraft(d.Id);
        await Task.Yield();
        return d;
    }

    /// A short name from what the user asked for: up to the first punctuation ("課表：今天和明天的課"
    /// is "課表"), 16 characters at most.
    static string NameFrom(string request)
    {
        var s = request.Trim().Split(new[] { '\n', '。', '，', ',', '.', '；', ';', '！', '!', '？', '?', '：', ':', '、' }, StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.Trim() ?? "";
        foreach (var lead in new[] { "幫我做一個", "帮我做一个", "做一個", "做一个", "我想要一個", "我想要一个", "我要一個", "我要一个", "一個", "一个", "Make a ", "make a " })
            if (s.StartsWith(lead, StringComparison.Ordinal)) { s = s[lead.Length..]; break; }
        s = s.Trim();
        return s.Length == 0 ? Strings.Workshop : s.Length > 16 ? s[..16] : s;
    }

    /// "用 AI 改": a widget of the user's own is changed where it is (a draft of it, made once); a
    /// built-in or market one is copied first, and its updates won't reach the copy.
    public void Edit(WidgetManifest m)
    {
        bool own = app.Config.Data.OwnWidgets.Contains(m.Id, StringComparer.OrdinalIgnoreCase);
        if (Draft.All().FirstOrDefault(d => !d.IsTheme && d.WidgetId.Equals(m.Id, StringComparison.OrdinalIgnoreCase)) is { } mine) { OpenDraft(mine.Id); return; }
        Draft d;
        if (own && !m.Builtin)
        {
            d = Draft.Create(m.DisplayName, m.Id, copyFrom: m.Dir);
            d.Installed = true;
            d.InstalledPermissions = DeclaredPermissions(d);
            d.Save();
        }
        else
        {
            string name = string.Format(Strings.WsMine, m.DisplayName);
            string slug = m.Id.Contains('.') ? m.Id[(m.Id.LastIndexOf('.') + 1)..] : m.Id;
            d = Draft.Create(name, Draft.FreeWidgetId(slug, id => app.Catalog.Find(id) != null), copyFrom: m.Dir, fromId: m.Id);
        }
        OpenDraft(d.Id);
    }

    List<string> DeclaredPermissions(Draft d)
    {
        if (d.IsTheme) return new();
        try { return Catalog.Load(d.WidgetDir, builtin: false).Permissions.Where(Permissions.IsKnown).Distinct(StringComparer.OrdinalIgnoreCase).ToList(); }
        catch (InvalidDataException) { return new(); }
    }

    // ───────────────────────── the preview ─────────────────────────

    IEnumerable<WidgetWindow> Previews() => new[] { preview, compareA, compareB }.OfType<WidgetWindow>();

    void ClosePreviews()
    {
        foreach (var w in Previews()) w.Close();
        preview = compareA = compareB = null;
    }

    void Place()
    {
        preview?.PlaceIn(stage);
        compareA?.PlaceIn(stageA);
        compareB?.PlaceIn(stageB);
    }

    /// A preview of a widget folder, as a child of this window.
    WidgetWindow? MakePreview(string dir, string instanceId, string host, out string? problem)
    {
        problem = null;
        WidgetManifest m;
        try { m = Catalog.Load(dir, builtin: false); }
        catch (InvalidDataException ex) { problem = "widget.json: " + ex.Message; return null; }
        var d = Current;
        var old = preview?.Cfg;
        var inst = new InstanceConfig
        {
            Id = instanceId, Widget = m.Id, Layer = "normal", ThemeId = previewTheme,
            // the size the user gave it here stays while the widget's own doesn't change
            Width = old != null && old.Id == instanceId && Math.Abs(old.Width - m.Size.Width) < 400 ? Math.Clamp(old.Width, m.Size.MinWidth, m.Size.MaxWidth) : m.Size.Width,
            Height = old != null && old.Id == instanceId && Math.Abs(old.Height - m.Size.Height) < 400 ? Math.Clamp(old.Height, m.Size.MinHeight, m.Size.MaxHeight) : m.Size.Height,
        };
        var w = new WidgetWindow(app, inst, m, new PreviewHost
        {
            Parent = Handle,
            HostName = host,
            Stage = StageColor,
            Allowed = () => m.Permissions.Where(Permissions.IsKnown).Where(x => d.Grants.Contains(x, StringComparer.OrdinalIgnoreCase)).ToList(),
            Logged = (level, text) => app.Post(() => OnPageLog(instanceId, level, text)),
            Picked = (pick) => app.Post(() => OnPicked(pick)),
            Resized = () => app.Post(Place),
            Ready = () => app.Post(() => _ = RepickAsync(instanceId)),
        });
        w.Create();
        if (covered) w.ShowPreview(false);
        return w;
    }

    void OnPageLog(string instanceId, string level, string text)
    {
        if (draft == null || instanceId != draft.InstanceId) return;
        if (level == "error")
        {
            string key = ErrorKey(text);
            if (pageErrors.Any(e => ErrorKey(e) == key)) return;
            pageErrors.Add(text);
        }
        Post("log", new { level, text });
    }

    /// An error without where it happened: "X is not defined (main.js:5)" and "X is not defined  main.js:5" are one.
    static string ErrorKey(string text) =>
        System.Text.RegularExpressions.Regex.Replace(text, @"\s*\(?[^\s()]+\.(m?js|html?)(:\d+){1,2}\)?\s*$", "").Trim();

    /// The draft's widget again (its files changed, or a version came back), checked.
    async Task ReloadAsync()
    {
        if (draft == null) { ClosePreviews(); return; }
        if (draft.IsTheme) { checks++; ClosePreviews(); ReloadTheme(); return; }
        checks++; // a check of the page before this one doesn't count
        EndCompare();
        preview?.Close();
        preview = null;
        pageErrors.Clear();
        preview = MakePreview(draft.WidgetDir, draft.InstanceId, $"draft-{draft.Id}.widgets.local", out var problem);
        Place();
        Post("preview", new { ok = preview != null, problem });
        if (preview == null) { LastProblems = new() { problem! }; Post("checked", new { problems = LastProblems }); return; }
        await CheckAsync();
    }

    /// What FullWidget looks at after each change: widget.json, then the page's errors over its
    /// first three seconds (an unallowed permission isn't the AI's to fix: the user allows it).
    List<string> LastProblems { get; set; } = new();

    int checks;

    async Task CheckAsync()
    {
        var d = draft;
        int check = ++checks;
        await Task.Delay(3000);
        if (d != draft || check != checks) return;
        var problems = new List<string>();
        try { Catalog.Load(d!.WidgetDir, builtin: false); }
        catch (InvalidDataException ex) { problems.Add("widget.json: " + ex.Message); }
        // a site the widget declares but the user hasn't allowed yet is blocked by the page's CSP: theirs to allow too
        var pending = Pending(d!);
        bool netPending = pending.Any(x => x.StartsWith("network:", StringComparison.OrdinalIgnoreCase));
        problems.AddRange(pageErrors.Where(e => !e.Contains("has not allowed it yet") && !(netPending && e.Contains("Content Security Policy"))).Distinct().Take(12));
        LastProblems = problems;
        Post("checked", new { problems, pending });
    }

    List<string> Pending(Draft d) => DeclaredPermissions(d).Where(x => !d.Grants.Contains(x, StringComparer.OrdinalIgnoreCase)).ToList();

    /// Another version is in the folder: the page knows at once (undo, redo), the preview and its check follow.
    void AfterVersion()
    {
        Push();
        _ = ReloadAsync();
    }

    /// Two versions side by side.
    void Compare(int a, int b)
    {
        var d = Current;
        if (d.IsTheme) { CompareTheme(a, b); return; }
        preview?.Close();
        preview = null;
        compareA?.Close(); compareB?.Close();
        string da = Path.Combine(d.Dir, "compare", "a"), db = Path.Combine(d.Dir, "compare", "b");
        d.Extract(a, da);
        d.Extract(b, db);
        compareA = MakePreview(da, d.InstanceId + "-a", $"draft-{d.Id}-a.widgets.local", out _);
        compareB = MakePreview(db, d.InstanceId + "-b", $"draft-{d.Id}-b.widgets.local", out _);
        Place();
        Post("compare", new { a, b });
    }

    void EndCompare()
    {
        if (themeCompare != null)
        {
            themeCompare = null;
            Push();
            Post("compare", null);
            return;
        }
        if (compareA == null && compareB == null) return;
        compareA?.Close(); compareB?.Close();
        compareA = compareB = null;
        app.Storage.DeleteInstance(draft?.InstanceId + "-a");
        app.Storage.DeleteInstance(draft?.InstanceId + "-b");
        if (draft != null && preview == null) _ = ReloadAsync();
        Post("compare", null);
    }

    // ───────────────────────── changes ─────────────────────────

    /// Free mode: an answer pasted back from an AI chat.
    async Task<object?> PasteAsync(string text)
    {
        var d = Current;
        var parsed = Replies.Parse(text);
        if (parsed.Empty) throw new BridgeException(Strings.NothingInReply);
        var files = new Dictionary<string, string>(parsed.Files, StringComparer.OrdinalIgnoreCase);
        var problems = new List<string>();
        if (parsed.Edits.Count > 0)
        {
            var (edited, failed) = Replies.Apply(d.TextFilesNow(), parsed.Edits);
            foreach (var (k, v) in edited) files[k] = v;
            problems.AddRange(failed);
        }
        if (files.Count == 0) throw new BridgeException(problems.FirstOrDefault() ?? Strings.NothingInReply);
        Keep(d, files, problems);
        var written = d.Write(files, "paste", parsed.Prose.Length > 0 ? parsed.Prose : null);
        d.AddChat(new ChatMessage { Role = "ai", Text = parsed.Prose.Length > 0 ? parsed.Prose : string.Join("、", written), Version = d.Current });
        Push();
        await ReloadAsync();
        problems.AddRange(LastProblems);
        if (problems.Count > 0) d.AddChat(new ChatMessage { Role = "note", Text = string.Join("\n", problems) });
        Push();
        return new { written, problems };
    }

    /// What an answer brought that this draft may not hold (a page or a script for a theme) is left out.
    static void Keep(Draft d, Dictionary<string, string> files, List<string> problems)
    {
        foreach (var f in files.Keys.Where(f => !d.Holds(f)).ToList()) files.Remove(f);
        if (files.Count == 0) throw new BridgeException(problems.FirstOrDefault() ?? Strings.NothingInReply);
    }

    /// While the AI answers, the versions stay as they are: its answer goes on top of the one it started from.
    int answering;
    void NotWhileAnswering() { if (answering > 0) throw new BridgeException(Strings.WsBusy); }

    async Task<object?> AskAsync(string request, Prompts.Pointed? pointed, byte[]? picture = null, bool fix = false)
    {
        answering++;
        try { return await AnswerAsync(request, pointed, picture, fix); }
        finally { answering--; }
    }

    /// API mode: asks the service, writes the answer, checks it, and fixes what the check finds,
    /// twice at most; the conversation shows each step.
    async Task<object?> AnswerAsync(string request, Prompts.Pointed? pointed, byte[]? picture, bool fix)
    {
        var d = Current;
        var ai = app.Config.Data.Ai;
        var (provider, url, model) = app.AiService() ?? throw new BridgeException(Strings.AiNoKey);
        var key = app.NeedAiKey();
        asking?.Cancel();
        asking = new CancellationTokenSource();
        var ct = asking.Token;
        d.AddChat(new ChatMessage { Role = "user", Text = request });
        Push();
        bool fresh = Fresh(d);
        string prompt = fix && LastProblems.Count > 0 ? Prompts.Fix(LastProblems, d.TextFilesNow(), Prompts.Answer.WholeFiles, Strings.Lang, d.IsTheme)
            : pointed != null ? Prompts.PointAt(request, pointed, d.TextFilesNow(), Prompts.Answer.Edits, Strings.Lang)
            : Prompts.Request(request, d.TextFilesNow(), fresh, fresh ? Prompts.Answer.WholeFiles : Prompts.Answer.Edits, Strings.Lang, d.IsTheme);
        if (picture != null && app.AiCanSee() && ai.Screenshots) prompt += "\n\nA picture of that part of the widget is attached.";
        bool wholeFiles = fresh;
        int total = 0;
        for (int attempt = 0; attempt <= MaxFixes; attempt++)
        {
            if (attempt > 0)
            {
                d.AddChat(new ChatMessage { Role = "note", Text = string.Format(Strings.WsFixing, attempt, MaxFixes) + "\n" + string.Join("\n", LastProblems) });
                Push();
            }
            Post("thinking", new { attempt });
            var messages = new List<AiMessage> { new("system", Prompts.Basics(d.IsTheme)), new("user", prompt, attempt == 0 ? picture : null) };
            AiAnswer answer;
            try { answer = await AiClient.ChatAsync(url, model, key, messages, piece => app.Post(() => Post("stream", piece)), ct); }
            catch (OperationCanceledException) { d.AddChat(new ChatMessage { Role = "note", Text = Strings.WsStopped }); Push(); return new { stopped = true }; }
            catch (AiClient.AiException ex) { d.AddChat(new ChatMessage { Role = "note", Text = ex.Message }); Push(); throw; }
            total += answer.Tokens ?? 0;
            var parsed = Replies.Parse(answer.Text);
            var files = new Dictionary<string, string>(parsed.Files, StringComparer.OrdinalIgnoreCase);
            var failed = new List<string>();
            if (parsed.Edits.Count > 0)
            {
                var (edited, f) = Replies.Apply(d.TextFilesNow(), parsed.Edits);
                foreach (var (k, v) in edited) files[k] = v;
                failed = f;
            }
            foreach (var f in files.Keys.Where(f => !d.Holds(f)).ToList()) files.Remove(f);
            if (files.Count == 0 || failed.Count > 0)
            {
                // an edit that didn't fit: once more with what went wrong, then whole files
                d.AddChat(new ChatMessage { Role = "ai", Text = parsed.Prose, Tokens = answer.Tokens });
                LastProblems = files.Count == 0 && failed.Count == 0 ? new() { Strings.NothingInReply } : failed;
                if (attempt == MaxFixes) break;
                wholeFiles = wholeFiles || attempt >= 1;
                prompt = Prompts.Fix(LastProblems, d.TextFilesNow(), wholeFiles ? Prompts.Answer.WholeFiles : Prompts.Answer.Edits, Strings.Lang, d.IsTheme);
                continue;
            }
            var written = d.Write(files, attempt == 0 ? "ai" : "fix", parsed.Prose.Length > 0 ? parsed.Prose : request);
            d.AddChat(new ChatMessage { Role = "ai", Text = parsed.Prose.Length > 0 ? parsed.Prose : string.Join("、", written), Version = d.Current, Tokens = answer.Tokens });
            Push();
            Post("wrote", null);
            await ReloadAsync();
            if (d != draft) return null;
            if (LastProblems.Count == 0) break;
            if (attempt == MaxFixes) break;
            prompt = Prompts.Fix(LastProblems, d.TextFilesNow(), wholeFiles ? Prompts.Answer.WholeFiles : Prompts.Answer.Edits, Strings.Lang, d.IsTheme);
        }
        if (LastProblems.Count > 0) d.AddChat(new ChatMessage { Role = "note", Text = Strings.WsStillWrong + "\n" + string.Join("\n", LastProblems) });
        Push();
        Post("asked", new { tokens = total > 0 ? total : (int?)null, problems = LastProblems });
        return new { tokens = total, problems = LastProblems };
    }

    // ───────────────────────── pointing and the property panel ─────────────────────────

    /// Picking stays on across the preview's reloads (an answer, undo, a version), until it's turned
    /// off, and picks the same element again, so the property panel shows its values as they are now.
    bool pickOn;
    string? pickSelector;

    async Task RepickAsync(string instanceId)
    {
        if (!pickOn || preview == null || preview.Cfg.Id != instanceId) return;
        try { await PickAsync(true, pickSelector); }
        catch (Exception ex) { Log.Warn($"Workshop: picking again failed ({ex.Message})"); }
    }

    async Task PickAsync(bool on, string? selector = null)
    {
        pickOn = on;
        if (selector != null) pickSelector = selector;
        if (preview == null) return;
        if (!on) { await preview.ExecuteAsync("window.__fwPick && window.__fwPick.stop()"); return; }
        var script = File.ReadAllText(Path.Combine(Paths.WorkshopUiDir, "pick.js"))
            .Replace(UiAccent.Default, UiAccent.Now.Accent).Replace("125,226,196", UiAccent.Now.Rgb.Replace(' ', ','));
        await preview.ExecuteAsync(script.Replace("__TOKEN__", preview.Preview!.PickToken));
        // picked again after a change: the same element, its new values
        if (selector != null) await preview.ExecuteAsync($"window.__fwPick.select({JsonSerializer.Serialize(selector)})");
    }

    Prompts.Pointed? lastPointed;
    Rectangle lastPickRect;

    /// The picker in the page chose something: its selector, HTML, styles and rules, with each
    /// rule's place in the widget's files.
    void OnPicked(JsonElement p)
    {
        if (draft == null) return;
        if (p.TryGetProperty("stopped", out _)) { Post("pickStopped", null); return; }
        var rules = new List<string>();
        var ruleList = new List<object>();
        if (p.TryGetProperty("rules", out var rs) && rs.ValueKind == JsonValueKind.Array)
            foreach (var r in rs.EnumerateArray())
            {
                string sel = Str(r, "selector") ?? "", css = Str(r, "css") ?? "", href = Str(r, "href") ?? "";
                string file = href.Contains("/__fw/") ? "(FullWidget: " + href[(href.IndexOf("/__fw/") + 6)..].Split('?')[0] + ")" : Draft.SafePath(Uri.TryCreate(href, UriKind.Absolute, out var u) ? u.AbsolutePath : href) ?? "(inline)";
                int line = LineOf(file, sel);
                rules.Add($"/* {file}{(line > 0 ? ":" + line : "")} */\n{css}");
                ruleList.Add(new { selector = sel, file, line, css });
            }
        var x = p.TryGetProperty("rect", out var rect) ? rect : default;
        double G(string n) => x.ValueKind == JsonValueKind.Object && x.TryGetProperty(n, out var v) && v.TryGetDouble(out var dv) ? dv : 0;
        lastPickRect = new Rectangle((int)G("x"), (int)G("y"), (int)G("w"), (int)G("h"));
        lastPointed = new Prompts.Pointed(Str(p, "selector") ?? "", Str(p, "html") ?? "", Str(p, "styles") ?? "", string.Join("\n\n", rules));
        pickSelector = lastPointed.Selector;
        string target = CssEdit.Target(draft.WidgetDir, Catalog.Load(draft.WidgetDir, false).Entry, out _);
        var own = File.Exists(Path.Combine(draft.WidgetDir, target)) ? CssEdit.Read(File.ReadAllText(Path.Combine(draft.WidgetDir, target)), lastPointed.Selector) : new();
        Post("picked", new
        {
            selector = lastPointed.Selector,
            tag = Str(p, "tag"),
            text = Str(p, "text"),
            computed = p.TryGetProperty("computed", out var c) ? c : default,
            rules = ruleList,
            file = target,
            own,
        });
    }

    int LineOf(string file, string selector)
    {
        if (draft == null || file.StartsWith('(')) return 0;
        var full = Path.Combine(draft.WidgetDir, file);
        if (!File.Exists(full)) return 0;
        var lines = File.ReadAllLines(full);
        string first = selector.Split(',')[0].Trim();
        for (int i = 0; i < lines.Length; i++) if (lines[i].Contains(first, StringComparison.Ordinal) && lines[i].Contains('{')) return i + 1;
        for (int i = 0; i < lines.Length; i++) if (lines[i].Contains(first, StringComparison.Ordinal)) return i + 1;
        return 0;
    }

    /// The property panel changed one property: into the CSS, a version, the preview again.
    void Style(string selector, string prop, string? value, bool important)
    {
        var d = Current;
        var m = Catalog.Load(d.WidgetDir, false);
        string target = CssEdit.Target(d.WidgetDir, m.Entry, out bool linked);
        var path = Path.Combine(d.WidgetDir, target);
        string css = File.Exists(path) ? File.ReadAllText(path) : "";
        Dictionary<string, string> files;
        try { files = new() { [target] = CssEdit.Set(css, selector, prop, value, important) }; }
        catch (ArgumentException) { throw new BridgeException(Strings.WsCantStyle); }
        if (!linked) files[m.Entry] = CssEdit.Link(File.ReadAllText(Path.Combine(d.WidgetDir, m.Entry)), target);
        d.Write(files, "edit", $"{selector} {{ {prop}: {value ?? "—"} }}");
        Push();
        // the change is in at once; the preview reloads and picks the same element again, its check follows
        pickOn = true;
        pickSelector = selector;
        Post("restyled", new { selector });
        _ = ReloadAsync();
    }

    /// Point-and-edit through the API, with a picture of that part when the model can see.
    async Task<object?> AskPointedAsync(string request)
    {
        byte[]? pic = null;
        if (preview != null && app.Config.Data.Ai.Screenshots && app.AiCanSee() && lastPickRect.Width > 0)
            pic = await CropAsync(preview, lastPickRect);
        return await AskAsync(request, lastPointed, pic);
    }

    async Task<byte[]?> CropAsync(WidgetWindow w, Rectangle cssRect)
    {
        var png = await w.CaptureAsync();
        if (png == null) return null;
        try
        {
            using var src = new Bitmap(new MemoryStream(png));
            double k = DeviceDpi / 96.0;
            int margin = (int)Math.Round(w.MarginDipNow * k);
            var r = Rectangle.Intersect(new Rectangle(margin + (int)(cssRect.X * k) - 8, margin + (int)(cssRect.Y * k) - 8, (int)(cssRect.Width * k) + 16, (int)(cssRect.Height * k) + 16), new Rectangle(0, 0, src.Width, src.Height));
            if (r.Width < 4 || r.Height < 4) return png;
            using var part = src.Clone(r, src.PixelFormat);
            using var ms = new MemoryStream();
            part.Save(ms, System.Drawing.Imaging.ImageFormat.Png);
            return ms.ToArray();
        }
        catch (Exception ex) when (ex is ArgumentException or OutOfMemoryException) { return png; }
    }

    // ───────────────────────── done: on the desktop, on the market ─────────────────────────

    /// Puts the widget on the desktop (or updates the one there). Its permissions are shown
    /// first, and again whenever it asks for more than it had.
    object Install(bool confirmed)
    {
        var d = Current;
        WidgetManifest m;
        try { m = Catalog.Load(d.WidgetDir, false); }
        catch (InvalidDataException ex) { throw new BridgeException("widget.json: " + ex.Message); }
        var declared = DeclaredPermissions(d);
        var fresh = declared.Where(x => !d.InstalledPermissions.Contains(x, StringComparer.OrdinalIgnoreCase)).ToList();
        if (!confirmed && (!d.Installed || fresh.Count > 0))
            return new { ask = true, permissions = declared, fresh = d.Installed ? fresh : new List<string>(), name = m.DisplayName, update = d.Installed };
        var r = app.InstallDraft(d);
        d.Installed = true;
        d.InstalledPermissions = declared;
        d.Grants = declared.Union(d.Grants, StringComparer.OrdinalIgnoreCase).ToList();
        d.Save();
        Push();
        return r;
    }

    object MarketCheck(string? github)
    {
        var d = Current;
        string? id = github is { Length: > 0 } ? github.Trim().ToLowerInvariant() + "." + d.WidgetId[(d.WidgetId.IndexOf('.') + 1)..] : null;
        if (d.IsTheme)
        {
            var t = ThemeRules.Market(d.WidgetDir, id ?? "github-name." + d.WidgetId[(d.WidgetId.IndexOf('.') + 1)..]);
            return new { id, refused = t.Refused, asked = t.Asked };
        }
        var r = MarketRules.Check(d.WidgetDir, id ?? "github-name." + d.WidgetId[(d.WidgetId.IndexOf('.') + 1)..]);
        return new { id, refused = r.Refused, asked = r.Asked };
    }

    /// A .fwz to submit: the widget with the id it will have on the market.
    object? Export(string? github)
    {
        var d = Current;
        var m = Catalog.Load(d.WidgetDir, false);
        string slug = d.WidgetId[(d.WidgetId.IndexOf('.') + 1)..];
        string id = github is { Length: > 0 } ? github.Trim().ToLowerInvariant() + "." + slug : d.WidgetId;
        using var dlg = new SaveFileDialog
        {
            Title = Strings.ExportFwzTitle, Filter = Strings.ExportFilter, FileName = $"{slug}-{m.Version}{Packages.Extension}",
            InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.Desktop), OverwritePrompt = true,
        };
        if (dlg.ShowDialog(this) != DialogResult.OK) return null;
        var tmp = Path.Combine(Path.GetTempPath(), "FullWidget-export-" + Guid.NewGuid().ToString("N")[..8]);
        try
        {
            Directory.CreateDirectory(tmp);
            foreach (var f in Directory.EnumerateFiles(d.WidgetDir, "*", SearchOption.AllDirectories))
            {
                var rel = Path.GetRelativePath(d.WidgetDir, f);
                if (rel is "widget.d.ts" or "jsconfig.json") continue;
                var to = Path.Combine(tmp, rel);
                Directory.CreateDirectory(Path.GetDirectoryName(to)!);
                File.Copy(f, to);
            }
            var json = Path.Combine(tmp, "widget.json");
            File.WriteAllText(json, System.Text.RegularExpressions.Regex.Replace(File.ReadAllText(json), "(\"id\"\\s*:\\s*)\"[^\"]*\"", mm => mm.Groups[1].Value + JsonSerializer.Serialize(id)));
            Packages.Export(Catalog.Load(tmp, false), dlg.FileName);
        }
        finally { try { Directory.Delete(tmp, true); } catch (IOException) { } }
        return new { path = dlg.FileName, name = Path.GetFileName(dlg.FileName), id };
    }

    // ───────────────────────── by hand: the code editor ─────────────────────────

    /// Files written from the editor since the last version: the page asks for a version once the
    /// user pauses (ws.commit), and one is made before anything else makes one or the draft goes.
    readonly HashSet<string> handDirty = new(StringComparer.OrdinalIgnoreCase);

    Draft NewHandDraft(string? name)
    {
        name = (name ?? "").Trim();
        if (name.Length == 0) name = Strings.HandWidgetName;
        var d = Draft.Create(name, Draft.FreeWidgetId(name, id => app.Catalog.Find(id) != null));
        OpenDraft(d.Id);
        return d;
    }

    /// A file as it is typed: into the folder at once and the preview's page loaded again (the
    /// whole preview when widget.json changed: its size, its permissions), then checked.
    void WriteLive(string path, string text)
    {
        NotWhileAnswering();
        var d = Current;
        string rel;
        try { rel = d.WriteLive(path, text); }
        catch (Draft.DraftException ex) { throw new BridgeException(ex.Message); }
        handDirty.Add(rel);
        if (d.IsTheme) { ReloadTheme(); return; }
        if (rel.Equals("widget.json", StringComparison.OrdinalIgnoreCase) || preview == null || compareA != null) { Push(); _ = ReloadAsync(); return; }
        pageErrors.Clear();
        Post("preview", new { ok = true });
        preview.Reload();
        _ = CheckAsync();
    }

    /// What was typed since the last version becomes a version ("手寫").
    void CommitHand()
    {
        if (draft == null || handDirty.Count == 0) return;
        var files = handDirty.OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList();
        handDirty.Clear();
        draft.Snapshot("hand", string.Join("、", files));
    }

    /// A new file, empty, as a version of its own.
    void AddFile(string path)
    {
        var d = Current;
        CommitHand();
        var rel = Draft.SafePath(path) is { } ok && d.Holds(ok) ? ok : throw new BridgeException(d.IsTheme ? Strings.WsBadThemeFile : Strings.WsBadFile);
        if (File.Exists(Path.Combine(d.WidgetDir, rel))) throw new BridgeException(Strings.WsFileThere);
        try { d.Write(new Dictionary<string, string> { [rel] = "" }, "hand", "＋ " + rel); }
        catch (Draft.DraftException ex) { throw new BridgeException(ex.Message); }
        Push();
    }

    /// A file deleted (not widget.json, nor the page the widget starts from), as a version.
    void RemoveFile(string path)
    {
        var d = Current;
        CommitHand();
        var rel = Draft.SafePath(path) ?? throw new BridgeException(Strings.WsBadFile);
        if (d.IsTheme && rel.ToLowerInvariant() is "theme.json" or "theme.css") throw new BridgeException(Strings.WsCantRemoveTheme);
        string entry = "index.html";
        if (!d.IsTheme) try { entry = Catalog.Load(d.WidgetDir, false).Entry; } catch (InvalidDataException) { }
        if (rel.Equals("widget.json", StringComparison.OrdinalIgnoreCase) || rel.Equals(entry, StringComparison.OrdinalIgnoreCase)) throw new BridgeException(Strings.WsCantRemove);
        if (!File.Exists(Path.Combine(d.WidgetDir, rel))) return;
        d.Write(new Dictionary<string, string>(), "hand", "－ " + rel, remove: new[] { rel });
        Push();
        _ = ReloadAsync();
    }

    /// The 組件 panel: the widget's name, what it is and its size, into widget.json with its
    /// comments and layout kept (Workshop/ManifestText.cs), as a version.
    void EditManifest(JsonElement p)
    {
        var d = Current;
        if (d.IsTheme) throw new BridgeException(Strings.NoDraft);
        NotWhileAnswering();
        CommitHand();
        var path = Path.Combine(d.WidgetDir, "widget.json");
        string text = File.Exists(path) ? File.ReadAllText(path) : "{}";
        var notes = new List<string>();
        if (Str(p, "name") is { } name)
        {
            name = name.Trim();
            if (name.Length == 0) throw new BridgeException(Strings.EnterName);
            text = ManifestText.SetString(text, "name", name.Length > 40 ? name[..40] : name);
            notes.Add("name");
        }
        if (Str(p, "about") is { } about)
        {
            text = ManifestText.SetString(text, "description", about.Trim().Length > 200 ? about.Trim()[..200] : about.Trim());
            notes.Add("description");
        }
        var size = new Dictionary<string, object>();
        foreach (var k in new[] { "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight" })
            if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty(k, out var v) && v.TryGetDouble(out var n) && double.IsFinite(n))
                size[k] = Math.Round(Math.Clamp(n, 32, 4000));
        if (p.ValueKind == JsonValueKind.Object && p.TryGetProperty("resizable", out var rz) && rz.ValueKind is JsonValueKind.True or JsonValueKind.False)
            size["resizable"] = rz.ValueKind == JsonValueKind.True;
        if (size.Count > 0)
        {
            text = ManifestText.SetSize(text, size);
            notes.Add("size");
        }
        if (notes.Count == 0) return;
        try { ManifestText.Check(text); }
        catch (InvalidDataException ex) { throw new BridgeException("widget.json: " + ex.Message); }
        try { d.Write(new Dictionary<string, string> { ["widget.json"] = text }, "edit", "widget.json: " + string.Join(", ", notes)); }
        catch (Draft.DraftException ex) { throw new BridgeException(ex.Message); }
        if (Str(p, "name") is { Length: > 0 } nm) { d.Name = nm.Trim().Length > 40 ? nm.Trim()[..40] : nm.Trim(); d.Save(); }
        Push();
        _ = ReloadAsync();
    }

    // ───────────────────────── by hand: the stage a desk is arranged on ─────────────────────────

    /// The picture of the screen's wallpaper the stage shows (App.HandScreenAsync).
    byte[]? stagePicture;
    int stagePictureRev;

    void OnStageResource(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var env = app.Env!;
        CoreWebView2WebResourceResponse NotFound() => env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "");
        try
        {
            var uri = new Uri(e.Request.Uri);
            if (!uri.Host.Equals(StageHost, StringComparison.OrdinalIgnoreCase)) return;
            var rel = Uri.UnescapeDataString(uri.AbsolutePath).TrimStart('/');
            if (rel == "workarea.png")
            {
                e.Response = stagePicture is { } png ? env.CreateWebResourceResponse(new MemoryStream(png), 200, "OK", "Content-Type: image/png\nCache-Control: no-cache") : NotFound();
                return;
            }
            var file = StageFile(rel);
            if (file == null || !File.Exists(file)) { e.Response = NotFound(); return; }
            string mime = Mime.For(file);
            string headers = $"Content-Type: {mime}\nCache-Control: no-cache";
            if (mime.StartsWith("text/html", StringComparison.Ordinal))
                headers += "\nContent-Security-Policy: default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' data:; " +
                           "img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; media-src 'self' data: blob:; frame-src 'self' data: blob: about:; frame-ancestors https://" + Host;
            // a widget's own widget.json may have comments: the widget host reads plain JSON
            var bytes = Path.GetFileName(file).Equals("widget.json", StringComparison.OrdinalIgnoreCase) ? DeskPreview.PlainJson(file) : File.ReadAllBytes(file);
            e.Response = env.CreateWebResourceResponse(new MemoryStream(bytes), 200, "OK", headers);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or UriFormatException)
        {
            e.Response = NotFound();
        }
    }

    /// The file behind a path of the stage, or null when it may not have it: its own page, the
    /// widget host and the SDK, the installed widgets' folders and the user's themes'.
    string? StageFile(string rel)
    {
        if (rel is "" or "stage.html") return Path.Combine(Paths.WorkshopUiDir, "stage.html");
        if (rel is "stage.js" or "stage.css" or "themestage.html" or "themestage.js" or "themestage.css" or "sample.js") return Path.Combine(Paths.WorkshopUiDir, rel);
        if (rel == "host/widget-host.js") return Path.Combine(Paths.SiteDir, "widget-host.js");
        string root, rest;
        var parts = rel.Split('/', 3);
        if (parts[0] == "sdk" && parts.Length > 1) { root = Paths.SdkDir; rest = rel["sdk/".Length..]; }
        else if (parts[0] == "draft" && rel.Split('/', 4) is { Length: 4 } q && DraftThemeRoot(q[1], q[2]) is { } theme) { root = theme; rest = q[3]; }
        else if (parts[0] == "widgets" && parts.Length == 3 && app.Catalog.Find(parts[1]) is { } m) { root = m.Dir; rest = parts[2]; }
        else if (parts[0] == "themes" && parts.Length == 3 && Themes.Find(parts[1]) is { Builtin: false } t) { root = t.Dir; rest = parts[2]; }
        else return null;
        root = Path.GetFullPath(root);
        var file = Path.GetFullPath(Path.Combine(root, rest));
        return file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ? file : null;
    }

    // ───────────────────────── what the page shows ─────────────────────────

    object State()
    {
        var ai = app.Config.Data.Ai;
        var provider = app.AiProvider();
        app.RefreshAiModels();
        object? cur = null;
        if (draft is { } d)
        {
            WidgetManifest? m = null;
            if (!d.IsTheme) try { m = Catalog.Load(d.WidgetDir, false); } catch (InvalidDataException) { }
            cur = new
            {
                kind = d.Kind, theme = d.IsTheme ? ThemeState(d) : null,
                id = d.Id, name = d.Name, widgetId = d.WidgetId, from = d.From,
                // what widget.json says, for the workshop by hand's 組件 panel
                widget = m == null ? null : new
                {
                    name = m.DisplayName, about = FullWidget.Core.Text.Pick(m.Description), entry = m.Entry, version = m.Version,
                    width = m.Size.Width, height = m.Size.Height, minWidth = m.Size.MinWidth, minHeight = m.Size.MinHeight,
                    maxWidth = m.Size.MaxWidth, maxHeight = m.Size.MaxHeight, resizable = m.Size.Resizable,
                },
                edited = handDirty.Count > 0,
                fromName = d.From != null ? app.Catalog.Find(d.From)?.DisplayName ?? d.From : null,
                fresh = Fresh(d),
                versions = d.Versions.OrderByDescending(v => v.N).Select(v => new { n = v.N, time = v.Time.ToUnixTimeMilliseconds(), kind = v.Kind, note = v.Note }),
                current = d.Current, canUndo = d.CanUndo, canRedo = d.CanRedo,
                chat = d.Chat().Select(c => new { role = c.Role, text = c.Text, time = c.Time.ToUnixTimeMilliseconds(), version = c.Version, tokens = c.Tokens }),
                files = d.TextFilesNow().Keys.OrderBy(k => k),
                permissions = DeclaredPermissions(d), grants = d.Grants, installed = d.IsTheme ? Themes.Find(d.WidgetId) != null : d.Installed,
                size = m != null ? new { width = m.Size.Width, height = m.Size.Height } : null,
                bytes = d.FolderBytes(),
            };
        }
        return new
        {
            lang = Strings.Lang,
            hand = Hand,
            drafts = Draft.All().Select(x => new { id = x.Id, name = x.Name, updated = x.Updated.ToUnixTimeMilliseconds(), installed = x.IsTheme ? Themes.Find(x.WidgetId) != null : x.Installed, kind = x.Kind }),
            draft = cur,
            ai = new
            {
                ready = app.AiKey() != null,
                provider = provider?.Id, providerName = provider?.Name,
                model = string.IsNullOrWhiteSpace(ai.Model) ? provider?.Model : ai.Model,
                vision = app.AiCanSee(), screenshots = ai.Screenshots,
            },
            themes = Themes.All.Select(t => new { id = t.Id, name = t.DisplayName }),
            theme = previewTheme ?? app.Config.Data.ThemeId,
            problems = LastProblems,
            pending = draft != null ? Pending(draft) : new List<string>(),
            compare = compareA != null || themeCompare != null,
        };
    }

    /// Something outside changed (a setting, a theme): the page shows it.
    public void PushState() => Push();

    /// From App: start with this request, or this widget; forDesk: the widget is for a desk the AI
    /// planned (App.DeskAi.cs).
    public void Start(string? request, WidgetManifest? edit, string? forDesk = null)
    {
        startFor = forDesk;
        if (edit != null) { Edit(edit); return; }
        CloseDraft();
        Post("start", new { request, desk = forDesk != null });
    }

    /// From App: "排整個桌面" (the desk being arranged, when there is one).
    public void StartDesk()
    {
        CloseDraft();
        Post("startDesk", null);
    }

    /// From App: the workshop by hand on its start page ("widget") or on arranging a desk ("desk").
    public void StartHand(string? what)
    {
        CloseDraft();
        Post("startHand", new { what });
    }

    /// The other workshop opened the draft that is open here: it goes back to its start.
    public void DraftTaken(string id)
    {
        if (draft?.Id != id) return;
        CloseDraft();
        Post("taken", new { id });
    }

    /// While the desk is shown over the screen the window is out of its way; back after.
    public void StepAside(bool away)
    {
        if (IsDisposed || Disposing) return;
        if (away)
        {
            if (Visible) { Hide(); Log.Info("Workshop: out of the way while a desk is shown"); }
            return;
        }
        if (!Visible) { Show(); Log.Info("Workshop: back"); }
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Activate();
    }

    public Task<object?> AskPointed(string request) => AskPointedAsync(request);
}
