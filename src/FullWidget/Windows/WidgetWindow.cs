using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using Microsoft.Web.WebView2.Core;
using static FullWidget.Native.Win32;

namespace FullWidget.Windows;

/// A widget shown inside another window rather than on the desktop: the AI workshop's preview
/// (Windows/WorkshopWindow.cs). A child window its host places, with an origin and permissions of
/// its own; no layers, dragging or menu; its page's errors and log come back to the host.
sealed class PreviewHost
{
    public required IntPtr Parent { get; init; }
    /// The page's own host name, so a draft's web storage isn't an installed widget's.
    public required string HostName { get; init; }
    public required Func<List<string>> Allowed { get; init; }
    /// What shows around the card: the colour of the workshop's stage.
    public Color Stage { get; init; } = Color.FromArgb(11, 13, 16);
    /// widget.log lines and the page's errors: (level, text).
    public Action<string, string>? Logged { get; init; }
    /// The workshop's picker in the page (Workshop/pick.js), with the token it was given.
    public Action<JsonElement>? Picked { get; init; }
    public string PickToken { get; } = Guid.NewGuid().ToString("N");
    /// The card's size changed (the grip): the host places it again.
    public Action? Resized { get; init; }
    /// The page loaded and its SDK is up (again, after each reload).
    public Action? Ready { get; init; }
}

/// One widget on the desktop: a borderless, per-pixel transparent native window hosting a
/// WebView2 controller. See docs/M0-技術驗證報告.md for why each window trick is used.
sealed class WidgetWindow : NativeWindow
{
    static readonly uint WM_TASKBARCREATED = RegisterWindowMessage("TaskbarCreated");

    readonly App app;
    CoreWebView2Controller? controller;
    bool closing, hidden, pageReady;
    int dpi = 96;
    int marginDip;

    readonly System.Windows.Forms.Timer resizeTimer = new() { Interval = 10 };
    POINT resizeCursor0;
    // where a move started: the window and the cursor (see Snap)
    POINT moveCursor0;
    POINT? dragGrab; // where the pointer went down, for a drag the page started
    RECT moveRect0;
    Size resizeSize0;

    public InstanceConfig Cfg { get; }
    public WidgetManifest Manifest { get; }
    public CoreWebView2? Web { get; private set; }

    /// The declared permissions the user has allowed (all of them for built-in widgets).
    public List<string> Allowed => Preview != null ? Preview.Allowed() : Permissions.Allowed(app.Config.Data, Manifest);

    /// Raised when the window was destroyed by someone else (e.g. Explorer restarting).
    public event Action<WidgetWindow>? Lost;

    public WidgetWindow(App app, InstanceConfig cfg, WidgetManifest manifest, PreviewHost? preview = null)
    {
        this.app = app;
        Cfg = cfg;
        Manifest = manifest;
        Preview = preview;
        resizeTimer.Tick += ResizeTick;
        driftTimer.Tick += (_, _) => PutBackIfMoved();
        load = new PageLoad(
            navigate: () => OnWeb("open the page", w => w.Navigate(Origin + "/" + Manifest.Entry.Replace('\\', '/'))),
            reload: () => OnWeb("reload", w => w.Reload()),
            wait: ms => { loadTimer.Stop(); if (ms > 0 && !closing) { loadTimer.Interval = ms; loadTimer.Start(); } },
            warn: what => Log.Warn($"[{Manifest.Id}] {what}"),
            error: what => Log.Error($"[{Manifest.Id}] {what}"));
        loadTimer.Tick += (_, _) => { loadTimer.Stop(); if (!closing) load.Waited(); };
    }

    readonly PageLoad load;
    readonly System.Windows.Forms.Timer loadTimer = new();

    /// Something asked of the web view, which may refuse at that moment: one widget that does
    /// must not stop what is done to all of them (a new language, a changed SDK).
    void OnWeb(string what, Action<CoreWebView2> ask)
    {
        if (closing || Web == null) return;
        try { ask(Web); }
        catch (Exception ex) { Log.Warn($"[{Manifest.Id}] couldn't {what}: {ex.Message}"); }
    }

    /// Set when this widget is a preview inside another window, not on the desktop.
    public PreviewHost? Preview { get; }
    public string Host => Preview?.HostName ?? Manifest.HostName;
    string Origin => "https://" + Host;
    double Scale => dpi / 96.0;
    bool DesktopLayer => Preview == null && Cfg.Layer is not ("top" or "normal");
    /// DevTools, reload and the page's error bar: in developer mode, and always in a preview.
    bool Developer => Preview != null || app.Config.Data.DeveloperMode;
    int MarginPx => (int)Math.Round(marginDip * Scale);

    // ───────────────────────── creation & teardown ─────────────────────────

    public void Create()
    {
        var look = Appearance.Effective(app.Config.Data, Cfg);
        marginDip = Appearance.MarginDip(look);
        if (Preview != null) { CreatePreview(); return; }
        dpi = DpiAt(CardX, CardY);
        var r = OuterRect();

        CreateHandle(new CreateParams
        {
            Caption = "FullWidget: " + Manifest.Id,
            X = r.X, Y = r.Y, Width = r.Width, Height = r.Height,
            Style = WS_POPUP | WS_CLIPCHILDREN,
            ExStyle = WS_EX_TOOLWINDOW | (Cfg.Layer == "top" ? WS_EX_TOPMOST : 0),
            // Owned by the desktop window, so it survives Win+D.
            Parent = DesktopLayer ? FindWindow("Progman", null) : IntPtr.Zero,
        });
        dpi = (int)GetDpiForWindow(Handle);

        ApplyFrame(look);
        ApplyClickThrough();
        userHidden = app.Config.Data.HideAll;
        hidden = HideNow;
        if (!hidden) ShowNoActivate();
        _ = InitWebAsync();
    }

    /// A preview: a child of its host, where the host places it (PlaceIn).
    void CreatePreview()
    {
        dpi = (int)GetDpiForWindow(Preview!.Parent);
        var r = OuterRect();
        CreateHandle(new CreateParams
        {
            Caption = "FullWidget preview: " + Manifest.Id,
            X = r.X, Y = r.Y, Width = r.Width, Height = r.Height,
            Style = WS_CHILD | WS_CLIPCHILDREN | WS_CLIPSIBLINGS,
            Parent = Preview.Parent,
        });
        dpi = (int)GetDpiForWindow(Handle);
        stageBrush = CreateSolidBrush(Preview.Stage.R | Preview.Stage.G << 8 | Preview.Stage.B << 16);
        SetWindowPos(Handle, HWND_TOP, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        ShowWindow(Handle, SW_SHOWNOACTIVATE);
        _ = InitWebAsync();
    }

    IntPtr stageBrush;

    /// Puts a preview's card in the middle of this part of its host (client pixels).
    public void PlaceIn(Rectangle stage)
    {
        if (Preview == null || closing || Handle == IntPtr.Zero) return;
        dpi = (int)GetDpiForWindow(Handle);
        int w = (int)Math.Round(Cfg.Width * Scale), h = (int)Math.Round(Cfg.Height * Scale);
        Cfg.X = stage.X + Math.Max(0, (stage.Width - w) / 2);
        Cfg.Y = stage.Y + Math.Max(0, (stage.Height - h) / 2);
        ApplyOuterRect();
    }

    /// Shows or hides a preview (while a dialog of its host is over it).
    public void ShowPreview(bool show)
    {
        if (Preview == null || closing || Handle == IntPtr.Zero) return;
        ShowWindow(Handle, show ? SW_SHOWNOACTIVATE : SW_HIDE);
        if (controller != null) controller.IsVisible = show;
    }

    /// Runs a script in the page and returns its JSON result.
    public Task<string> ExecuteAsync(string script) => Web?.ExecuteScriptAsync(script) ?? Task.FromResult("null");

    /// The page as a PNG (what the web view shows, the shadow margin included).
    public async Task<byte[]?> CaptureAsync()
    {
        if (Web == null) return null;
        using var ms = new MemoryStream();
        await Web.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, ms);
        return ms.ToArray();
    }

    /// The card's top-left inside the window, in DIP: where the page's CSS pixels start.
    public double MarginDipNow => marginDip;

    public void Close()
    {
        if (closing) return;
        closing = true;
        resizeTimer.Dispose();
        driftTimer.Dispose();
        loadTimer.Dispose();
        app.Monitor.Unsubscribe(this);
        app.Audio.Unsubscribe(this);
        app.Media.Unsubscribe(this);
        app.Commands.Stop(this);
        app.Plugins.Unlisten(this);
        try { controller?.Close(); } catch { /* already gone */ }
        controller = null;
        Web = null;
        if (Handle != IntPtr.Zero) DestroyHandle();
        if (stageBrush != IntPtr.Zero) { DeleteObject(stageBrush); stageBrush = IntPtr.Zero; }
    }

    async Task InitWebAsync()
    {
        try
        {
            var c = await app.Env!.CreateCoreWebView2ControllerAsync(Handle);
            if (closing || Handle == IntPtr.Zero) { c.Close(); return; }
            controller = c;
            c.DefaultBackgroundColor = Color.Transparent;
            UpdateWebBounds();
            c.IsVisible = Drawing;

            var web = Web = c.CoreWebView2;
            bool dev = Developer;
            var s = web.Settings;
            s.AreDefaultContextMenusEnabled = false;
            s.AreDevToolsEnabled = dev;
            s.AreBrowserAcceleratorKeysEnabled = dev;   // F5 / F12 only for developers
            s.IsBuiltInErrorPageEnabled = dev;
            s.IsStatusBarEnabled = false;
            s.IsZoomControlEnabled = false;
            s.IsPinchZoomEnabled = false;
            s.IsSwipeNavigationEnabled = false;
            s.IsGeneralAutofillEnabled = false;
            s.IsPasswordAutosaveEnabled = false;
            if (app.Config.Data.LowResourceMode) web.MemoryUsageTargetLevel = CoreWebView2MemoryUsageTargetLevel.Low;

            web.AddWebResourceRequestedFilter(Origin + "/*", CoreWebView2WebResourceContext.All);
            web.WebResourceRequested += OnResourceRequested;
            web.WebMessageReceived += OnWebMessage;
            web.NavigationStarting += OnNavigationStarting;
            // posted: the web view is still busy with the navigation while it tells about it
            web.ContentLoading += (_, e) => { if (!e.IsErrorPage && OnOwnPage) app.Post(load.Arrived); };
            web.NavigationCompleted += (_, e) =>
            {
                if (e.IsSuccess) return;
                var (id, why) = (e.NavigationId, e.HttpStatusCode > 0 ? $"HTTP {e.HttpStatusCode}" : e.WebErrorStatus.ToString());
                app.Post(() => load.Failed(id, why));
            };
            web.NewWindowRequested += (_, e) => e.Handled = true;
            web.ProcessFailed += OnProcessFailed;
#if DEBUG
            LoadFault.Attach(web, Reload);
#endif
            if (Preview != null) await WatchErrorsAsync(web);
            load.Start();
#if DEBUG
            if (LoadFault.Kind == "early") Reload();
#endif
        }
        catch (Exception ex)
        {
            Log.Error($"WebView init failed for {Cfg.Id} ({Manifest.Id})", ex);
        }
    }

    /// A preview tells its host about the page's errors: uncaught ones, console.error, and what
    /// the browser refused or couldn't load (a host it may not reach, a missing file).
    async Task WatchErrorsAsync(CoreWebView2 web)
    {
        try
        {
            await web.CallDevToolsProtocolMethodAsync("Runtime.enable", "{}");
            await web.CallDevToolsProtocolMethodAsync("Log.enable", "{}");
            web.GetDevToolsProtocolEventReceiver("Runtime.exceptionThrown").DevToolsProtocolEventReceived += (_, e) =>
            {
                try
                {
                    var d = JsonDocument.Parse(e.ParameterObjectAsJson).RootElement.GetProperty("exceptionDetails");
                    string text = d.TryGetProperty("exception", out var ex) && ex.TryGetProperty("description", out var desc) ? desc.GetString() ?? "" : d.GetProperty("text").GetString() ?? "";
                    string where = d.TryGetProperty("url", out var u) ? $" ({Short(u.GetString())}:{(d.TryGetProperty("lineNumber", out var l) ? l.GetInt32() + 1 : 0)})" : "";
                    Preview!.Logged?.Invoke("error", text.Split('\n')[0] + where);
                }
                catch (Exception) { }
            };
            web.GetDevToolsProtocolEventReceiver("Runtime.consoleAPICalled").DevToolsProtocolEventReceived += (_, e) =>
            {
                try
                {
                    var d = JsonDocument.Parse(e.ParameterObjectAsJson).RootElement;
                    if (d.GetProperty("type").GetString() != "error") return;
                    var parts = d.GetProperty("args").EnumerateArray().Select(a => a.TryGetProperty("value", out var v) ? v.ToString() : a.TryGetProperty("description", out var ds) ? ds.GetString() : "");
                    Preview!.Logged?.Invoke("error", "console.error: " + string.Join(" ", parts));
                }
                catch (Exception) { }
            };
            web.GetDevToolsProtocolEventReceiver("Log.entryAdded").DevToolsProtocolEventReceived += (_, e) =>
            {
                try
                {
                    var d = JsonDocument.Parse(e.ParameterObjectAsJson).RootElement.GetProperty("entry");
                    if (d.GetProperty("level").GetString() != "error") return;
                    string url = d.TryGetProperty("url", out var u) ? " " + Short(u.GetString()) : "";
                    Preview!.Logged?.Invoke("error", (d.GetProperty("text").GetString() ?? "") + url);
                }
                catch (Exception) { }
            };
        }
        catch (Exception ex) { Log.Warn($"[{Manifest.Id}] preview: can't watch for errors ({ex.Message})"); }
    }

    /// "https://my-x.draft.local/main.js" → "main.js".
    string Short(string? url) => url == null ? "" : url.StartsWith(Origin + "/", StringComparison.OrdinalIgnoreCase) ? url[(Origin.Length + 1)..] : url;

    // ───────────────────────── geometry ─────────────────────────

    /// Set while the monitor this widget belongs on is missing (turned off, unplugged): the widget
    /// is hidden with it. Its saved place (Cfg.X/Y) is kept, so it shows there again when that
    /// monitor returns. Only in arrange mode, or called up with a shortcut, does it appear at this
    /// stand-in spot on a monitor that is there, so a widget on a monitor gone for good can be
    /// dragged over. Null when it is at home.
    public Point? Away { get; private set; }
    int CardX => Away?.X ?? Cfg.X;
    int CardY => Away?.Y ?? Cfg.Y;

    /// Hides the card with its missing monitor, keeping a stand-in spot (or brings it back home, with null). Nothing is saved.
    public void ShowAt(Point? away)
    {
        Away = away;
        if (Handle != IntPtr.Zero) ApplyOuterRect();
        RefreshVisibility();
    }

    /// Window rectangle in physical pixels: the card plus the shadow margin around it.
    Rectangle OuterRect()
    {
        int m = MarginPx;
        return new Rectangle(CardX - m, CardY - m,
            (int)Math.Round(Cfg.Width * Scale) + 2 * m,
            (int)Math.Round(Cfg.Height * Scale) + 2 * m);
    }

    /// The visible card in physical pixels.
    public Rectangle CardRect() =>
        new(CardX, CardY, (int)Math.Round(Cfg.Width * Scale), (int)Math.Round(Cfg.Height * Scale));

    void ApplyOuterRect()
    {
        var r = OuterRect();
        SetWindowPos(Handle, IntPtr.Zero, r.X, r.Y, r.Width, r.Height, SWP_NOZORDER | SWP_NOACTIVATE);
    }

    // ── staying where it belongs ──
    // Windows moves windows by itself when screens change: off a monitor that goes away, back
    // when it returns, to another size when a screen's scale changes, and sometimes seconds after
    // the change (a monitor waking up). A widget's place is only ever where the user put it
    // (Cfg.X/Y, saved when they drag it) or, while its monitor is missing, its stand-in spot
    // (Away). Found anywhere else, it's put back, locked or not; only the user's own drag or
    // resize moves it for good. (A locked widget moved by Windows used to stay where Windows left
    // it, and couldn't be dragged back either.)

    bool sizeMoving; // the user is dragging or resizing it in Windows' move loop
    readonly System.Windows.Forms.Timer driftTimer = new() { Interval = 700 };
    int driftFixes;
    long driftSince;

    /// Where the window is, if that isn't where it belongs; null when it is (or it can't be told now).
    Rectangle? Drifted()
    {
        if (Preview != null || closing || sizeMoving || resizeTimer.Enabled || Handle == IntPtr.Zero || IsIconic(Handle)) return null;
        if (!GetWindowRect(Handle, out var r)) return null;
        var now = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
        return now == OuterRect() ? null : now;
    }

    /// Something moved the window: once things have settled, put it back if it's still off.
    void Moved()
    {
        if (Drifted() == null) return;
        driftTimer.Stop();
        driftTimer.Start();
    }

    void PutBackIfMoved()
    {
        driftTimer.Stop();
        if (Drifted() is not { } was) return;
        // a window Windows keeps pushing somewhere: a few tries a minute, not a fight
        long now = Environment.TickCount64;
        if (now - driftSince > 60_000) { driftSince = now; driftFixes = 0; }
        if (++driftFixes > 5)
        {
            if (driftFixes == 6) Log.Warn($"Instance {Cfg.Id}: Windows keeps moving it; leaving it for a minute");
            return;
        }
        Log.Info($"Instance {Cfg.Id}: moved to ({was.X},{was.Y}) by someone else; back to its place");
        app.PutBack(this);
    }

    void SaveBounds()
    {
        if (!GetWindowRect(Handle, out var r)) return;
        int m = MarginPx;
        if (Preview != null)
        {
            // a preview's place is its host's to decide; only its size is the user's
            Cfg.Width = Math.Round((r.Right - r.Left - 2 * m) / Scale, 1);
            Cfg.Height = Math.Round((r.Bottom - r.Top - 2 * m) / Scale, 1);
            Preview.Resized?.Invoke();
            return;
        }
        bool wasAway = Away != null;
        Away = null; // placed by hand: this is its home now
        Cfg.X = r.Left + m;
        Cfg.Y = r.Top + m;
        Cfg.Width = Math.Round((r.Right - r.Left - 2 * m) / Scale, 1);
        Cfg.Height = Math.Round((r.Bottom - r.Top - 2 * m) / Scale, 1);
        app.Config.SaveSoon();
        if (app.EditMode) Send("state", StatePayload()); // refresh the size label
        if (wasAway) RefreshVisibility();
    }

    /// While dragging, snaps the card to nearby lines (see SnapLayout) and shows what it lined up
    /// with. Hold Ctrl to place freely (Alt would cancel the Windows move loop).
    void Snap(ref RECT r)
    {
        // Windows proposes each new position from the last one, which was already snapped, so a
        // slow drag would stay stuck on a line. Work from where the move started instead.
        GetCursorPos(out var p);
        int dx = p.X - moveCursor0.X, dy = p.Y - moveCursor0.Y;
        r = new RECT { Left = moveRect0.Left + dx, Top = moveRect0.Top + dy, Right = moveRect0.Right + dx, Bottom = moveRect0.Bottom + dy };
        int m = MarginPx;
        var card = Rectangle.FromLTRB(r.Left + m, r.Top + m, r.Right - m, r.Bottom - m);
        card = SnapCard(card, SnapLayout.Edges.None);
        r = new RECT { Left = card.Left - m, Top = card.Top - m, Right = card.Right + m, Bottom = card.Bottom + m };
    }

    /// Snaps a card rectangle (physical pixels) that is being moved or resized, and shows the guides.
    Rectangle SnapCard(Rectangle card, SnapLayout.Edges resizing)
    {
        if (Preview != null || (GetAsyncKeyState(VK_CONTROL) & 0x8000) != 0) { SnapGuides.Hide(); return card; }
        var s = Manifest.Size;
        var (result, guides) = SnapLayout.Snap(card, Screen.FromRectangle(card).WorkingArea, app.CardRects(this).ToList(),
            gap: Px(app.Config.Data.Gap), reach: Px(8), resizing,
            min: new Size(Px(s.MinWidth), Px(s.MinHeight)), max: new Size(Px(s.MaxWidth), Px(s.MaxHeight)));
        SnapGuides.Show(guides, GuideInk(), Math.Max(1, Px(1)), Px(5), Px(4));
        return result;
    }

    int Px(double dip) => (int)Math.Round(dip * Scale);

    /// The guides use this widget's accent colour.
    Color GuideInk()
    {
        var look = Appearance.Effective(app.Config.Data, Cfg);
        try { if (look.TryGetValue("accentColor", out var c) && c.ValueKind == JsonValueKind.String) return ColorTranslator.FromHtml(c.GetString()!); }
        catch (Exception) { }
        return Color.FromArgb(0x4c, 0xc9, 0xf0);
    }

    void UpdateWebBounds()
    {
        if (controller == null) return;
        GetClientRect(Handle, out var rc);
        controller.Bounds = new Rectangle(0, 0, rc.Right - rc.Left, rc.Bottom - rc.Top);
    }

    public object SizeInfo() => new { width = Cfg.Width, height = Cfg.Height };

    public void SetSizeDip(double w, double h)
    {
        var s = Manifest.Size;
        Cfg.Width = Math.Clamp(w, s.MinWidth, s.MaxWidth);
        Cfg.Height = Math.Clamp(h, s.MinHeight, s.MaxHeight);
        ApplyOuterRect();
        app.Config.SaveSoon();
    }

    public void MoveCardTo(int x, int y)
    {
        Away = null;
        Cfg.X = x;
        Cfg.Y = y;
        ApplyOuterRect();
        RefreshVisibility();
        app.Config.SaveSoon();
    }

    // ───────────────────────── look & behaviour ─────────────────────────

    void ApplyFrame(Dictionary<string, JsonElement> look)
    {
        // Extending the frame over the whole window gives per-pixel alpha: what the web page
        // leaves transparent shows the desktop.
        var margins = new MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
        DwmExtendFrameIntoClientArea(Handle, ref margins);
        int dark = 1;
        DwmSetWindowAttribute(Handle, DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, 4);
        uint border = DWMWA_COLOR_NONE;
        DwmSetWindowAttribute(Handle, DWMWA_BORDER_COLOR, ref border, 4);

        bool frosted = Appearance.Style(look) == "frosted";
        int corner = frosted ? DWMWCP_ROUND : DWMWCP_DONOTROUND;
        DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref corner, 4);
        if (frosted)
        {
            if (!SetAccent(Handle, ACCENT_ENABLE_ACRYLICBLURBEHIND, Appearance.FrostedTint(look)))
                Log.Warn("Frosted style not supported on this system");
            wasFrosted = true;
        }
        else if (wasFrosted)
        {
            // Turning the blur off also turns off per-pixel transparency (the window goes black).
            // Re-apply the frame: reset the margins, extend again, and make DWM redo the frame.
            SetAccent(Handle, ACCENT_DISABLED, 0);
            var none = new MARGINS();
            DwmExtendFrameIntoClientArea(Handle, ref none);
            DwmExtendFrameIntoClientArea(Handle, ref margins);
            SetWindowPos(Handle, IntPtr.Zero, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED);
            wasFrosted = false;
        }
    }

    bool wasFrosted;

    /// The snapshot card's first picture was asked for: asked once only, so a picture that can't
    /// be taken (Windows too old, say) isn't asked for again and again. "Retake" still works.
    bool backdropAsked;

    void AskBackdropIfMissing(Dictionary<string, JsonElement> look)
    {
        if (backdropAsked || Appearance.Style(look) != "snapshot" || Backdrop.Version(Cfg.Id) != null) return;
        backdropAsked = true;
        app.BackdropSoon(this);
    }

    /// Re-reads appearance (after a theme or instance change) and updates window and page.
    public void ApplyAppearance()
    {
        var look = Appearance.Effective(app.Config.Data, Cfg);
        int newMargin = Appearance.MarginDip(look);
        if (Preview == null) ApplyFrame(look);
        if (newMargin != marginDip)
        {
            marginDip = newMargin;
            ApplyOuterRect(); // card stays where it is; only the margin around it changes
            ApplyClickThrough();
        }
        Send("appearance", AppearancePayload());
        // just switched to the snapshot card: it needs its first picture
        AskBackdropIfMissing(look);
    }

    void ApplyClickThrough()
    {
        if (Preview != null) return;
        // Layered whenever clicks may need to pass through: always for click-through widgets, and
        // for widgets with a shadow margin, whose invisible margin lets clicks through (see
        // SetMarginPassThrough). Frosted widgets have no margin and stay non-layered.
        bool layered = ClickThroughNow || marginDip > 0;
        bool transparent = ClickThroughNow || (marginDip > 0 && overMargin);
        long ex = GetWindowLongPtr(Handle, GWL_EXSTYLE).ToInt64();
        long next = (layered ? ex | WS_EX_LAYERED : ex & ~WS_EX_LAYERED);
        next = transparent ? next | WS_EX_TRANSPARENT : next & ~WS_EX_TRANSPARENT;
        if (next == ex) return;
        SetWindowLongPtr(Handle, GWL_EXSTYLE, new IntPtr(next));
        if (layered && (ex & WS_EX_LAYERED) == 0) SetLayeredWindowAttributes(Handle, 0, 255, LWA_ALPHA);
    }

    bool overMargin;

    /// Called by the app's cursor watcher: while the pointer is over the invisible shadow margin,
    /// clicks go to whatever is behind the widget.
    public void SetMarginPassThrough(bool over)
    {
        if (overMargin == over || closing) return;
        overMargin = over;
        ApplyClickThrough();
    }

    /// The window rectangle including the shadow margin, in physical pixels.
    public Rectangle WindowRect()
    {
        GetWindowRect(Handle, out var r);
        return Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
    }

    public bool HasMargin => marginDip > 0 && !hidden && !closing;

    // In arrange mode every widget can be moved and clicked, whatever its own settings say.
    bool LockedNow => Cfg.Locked && !app.EditMode;
    bool ClickThroughNow => Cfg.ClickThrough && !app.EditMode;

    object StatePayload() => new
    {
        locked = LockedNow,
        layer = Cfg.Layer,
        clickThrough = Cfg.ClickThrough,
        edit = app.EditMode,
        label = $"{Manifest.DisplayName}  {Cfg.Width:0} × {Cfg.Height:0}",
    };

    public void ApplyState()
    {
        ApplyLayer();
        ApplyClickThrough();
        Send("state", StatePayload());
    }

    /// "Locate": lifts the widget above everything for a moment and makes it pulse.
    public void Identify()
    {
        if (closing || hidden) return;
        SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
        Send("identify", new { name = Manifest.DisplayName });
        var t = new System.Windows.Forms.Timer { Interval = 1800 };
        t.Tick += (_, _) => { t.Dispose(); if (!closing) ApplyLayer(); };
        t.Start();
    }

    /// When this widget last had the keyboard (Environment.TickCount64), 0 if never.
    public long ActivatedAt { get; private set; }

    bool peeking;
    IntPtr peekFrom; // the window that had the keyboard before
    /// Called up with a shortcut: above everything and holding the keyboard.
    public bool Peeking => peeking;

    /// The notes shortcut: lifts the widget above every window (showing it even if widgets are
    /// hidden), gives it the keyboard and tells the page, so it can focus its text box. It goes
    /// back to its own layer once another window is used or the shortcut is pressed again.
    public void Peek(bool on, bool giveBack = false)
    {
        if (peeking == on || closing) return;
        peeking = on;
        if (on)
        {
            peekFrom = GetForegroundWindow();
            ApplyVisibility();
            SetWindowLongPtr(Handle, GWLP_HWNDPARENT, IntPtr.Zero); // a desktop-layer owner would hold it down
            SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
            SetForegroundWindow(Handle); // allowed: the shortcut's key press belongs to this app
            // a window that was just sent back down doesn't take "topmost" until it's active again
            SetWindowPos(Handle, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
            controller?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
            Send("summon", null);
        }
        else
        {
            ApplyLayer();
            ApplyVisibility();
            // put away with the shortcut: typing goes back to where it was
            if (giveBack && peekFrom != IntPtr.Zero && peekFrom != Handle && IsWindow(peekFrom)) SetForegroundWindow(peekFrom);
            peekFrom = IntPtr.Zero;
        }
    }

    bool glancing;
    /// 一瞥 (App.Glance): above every window for a moment, with the others, without the keyboard.
    public bool Glancing => glancing;

    /// 一瞥: lifts the widget above every window (showing it even if widgets are hidden, by "hide
    /// all", a full-screen app or a rule) without taking the keyboard; off, it goes back to its layer.
    public void Glance(bool on)
    {
        if (glancing == on || closing) return;
        glancing = on;
        if (on)
        {
            ApplyVisibility();
            if (hidden || Handle == IntPtr.Zero) return;
            SetWindowLongPtr(Handle, GWLP_HWNDPARENT, IntPtr.Zero); // a desktop-layer owner would hold it down
            MoveInOrder(HWND_TOPMOST);
        }
        else
        {
            ApplyLayer();
            ApplyVisibility();
        }
    }

    void ApplyLayer()
    {
        if (peeking || glancing || Preview != null) return;
        const uint keep = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE;
        if (DesktopLayer)
        {
            MoveInOrder(HWND_NOTOPMOST);
            SetWindowLongPtr(Handle, GWLP_HWNDPARENT, FindWindow("Progman", null));
            SettleDesktopLayer();
        }
        else
        {
            SetWindowLongPtr(Handle, GWLP_HWNDPARENT, IntPtr.Zero);
            SetWindowPos(Handle, Cfg.Layer == "top" ? HWND_TOPMOST : HWND_NOTOPMOST, 0, 0, 0, 0, keep);
            if (Cfg.Layer == "normal") SetWindowPos(Handle, HWND_TOP, 0, 0, 0, 0, keep);
        }
    }

    /// Puts the window under every app window, on top of the other desktop-layer widgets. Never
    /// at the bottom of them: the widgets would keep changing places, and a widget's shadow falls
    /// on whatever is under it (FullWidget#11).
    void PlaceAboveDesktop()
    {
        var progman = FindWindow("Progman", null);
        if (progman == IntPtr.Zero) return;
        // the lowest window above the desktop that isn't one of our desktop-layer widgets
        var above = GetWindow(progman, GW_HWNDPREV);
        while (above != IntPtr.Zero && IsDesktopWidget(above, progman)) above = GetWindow(above, GW_HWNDPREV);
        MoveInOrder(above == IntPtr.Zero ? HWND_TOP : above);
    }

    static bool IsDesktopWidget(IntPtr hwnd, IntPtr progman)
    {
        if (GetWindow(hwnd, GW_OWNER) != progman) return false;
        GetWindowThreadProcessId(hwnd, out uint pid);
        return pid == Environment.ProcessId;
    }

    /// Our own change of stacking order: the one kind a press on the widget doesn't hold back.
    void MoveInOrder(IntPtr after)
    {
        movingInOrder = true;
        try { SetWindowPos(Handle, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE); }
        finally { movingInOrder = false; }
    }

    bool movingInOrder;
    int dpiNesting; // placing it on another screen changes its scale again: twice at most

    /// A mouse button is down with the pointer on this window: Windows is about to lift it.
    bool PressedOnThis()
    {
        if (((GetAsyncKeyState(VK_LBUTTON) | GetAsyncKeyState(VK_RBUTTON)) & 0x8000) == 0) return false;
        return GetCursorPos(out var p) && GetWindowRect(Handle, out var r)
            && p.X >= r.Left && p.X < r.Right && p.Y >= r.Top && p.Y < r.Bottom;
    }

    void ShowNoActivate()
    {
        ShowWindow(Handle, SW_SHOWNOACTIVATE);
        if (DesktopLayer && !peeking && !glancing) SettleDesktopLayer();
    }

    /// Where a desktop-layer widget goes: just above the desktop; or, while Show desktop has
    /// brought the desktop in front of everything (Win+D), on top, so it isn't left under it.
    public void SettleDesktopLayer()
    {
        if (closing || peeking || glancing || !DesktopLayer || Handle == IntPtr.Zero) return;
        if (app.DesktopShown)
        {
            // An owned window can't rise above its owner's place, and Progman stays at the bottom:
            // let go of it while the desktop is in front.
            // Windows keeps a background program's windows under the focused one, here the
            // desktop: so always on top, until an app has the focus again (the next branch).
            SetWindowLongPtr(Handle, GWLP_HWNDPARENT, IntPtr.Zero);
            MoveInOrder(HWND_TOPMOST);
        }
        else
        {
            if ((GetWindowLongPtr(Handle, GWL_EXSTYLE).ToInt64() & WS_EX_TOPMOST) != 0)
                MoveInOrder(HWND_NOTOPMOST);
            var progman = FindWindow("Progman", null);
            if (GetWindow(Handle, GW_OWNER) != progman) SetWindowLongPtr(Handle, GWLP_HWNDPARENT, progman);
            PlaceAboveDesktop();
        }
    }

    bool userHidden, paused, ruleHidden;

    /// "Hide all widgets".
    public void SetHidden(bool hide)
    {
        userHidden = hide;
        ApplyVisibility();
    }

    /// A rule of the automation hides it now (App.Automation.cs); not saved, not part of a layout.
    public void SetRuleHidden(bool hide)
    {
        if (ruleHidden == hide) return;
        ruleHidden = hide;
        ApplyVisibility();
    }

    public bool RuleHidden => ruleHidden;

    /// A full-screen app covers this widget's monitor: hide it and stop its page until it's gone.
    public void SetPaused(bool pause)
    {
        if (paused == pause) return;
        paused = pause;
        ApplyVisibility();
    }

    /// Hidden for any reason: such widgets get no system updates.
    public bool IsHidden => hidden;

    bool covered;

    /// Another app's window covers the whole card (Shell/CoverWatch.cs): the page stops drawing
    /// but keeps running (timers, sound, notifications), and the window stays where it is, so it
    /// is there at once when uncovered. Called up (一瞥, the notes shortcut), it draws anyway.
    public void SetCovered(bool on)
    {
        if (covered == on || closing) return;
        covered = on;
        ApplyVisibility();
    }

    /// Shown, and not covered unless called up: what the web view should draw.
    bool Drawing => !hidden && !(covered && !peeking && !glancing);

    /// Its page is loaded and running, so it can answer the health check's ping (Shell/ChannelHealth.cs).
    public bool CanAnswer => pageReady && !closing && !hidden && Preview == null && Web != null;

#if DEBUG
    /// For testing the health check ("test-channel off"): every widget's messages are dropped, as if the channel had stopped.
    public static bool DropMessages;
#endif

    /// Hidden by "hide all", a full-screen app, a rule, or a missing monitor (except in arrange
    /// mode); called up with a shortcut, it shows anyway, and in 一瞥 too unless its monitor is gone.
    bool HideNow => Preview == null && (userHidden || paused || ruleHidden || (Away != null && !app.EditMode)) && !peeking && !(glancing && Away == null);

    /// After something that decides whether it shows has changed (e.g. arrange mode).
    public void RefreshVisibility() => ApplyVisibility();

    void ApplyVisibility()
    {
        bool hide = HideNow;
        if (Handle == IntPtr.Zero) { hidden = hide; return; } // Create shows it or not
        if (closing) return;
        if (hidden == hide)
        {
            // only whether it's covered may have changed
            if (controller != null && Preview == null && controller.IsVisible != Drawing) controller.IsVisible = Drawing;
            return;
        }
        hidden = hide;
        if (hide)
        {
            ShowWindow(Handle, SW_HIDE);
            if (controller != null) controller.IsVisible = false;
            _ = Web?.TrySuspendAsync();
        }
        else
        {
            if (Web?.IsSuspended == true) Web.Resume();
            if (controller != null) controller.IsVisible = Drawing;
            ShowNoActivate();
        }
    }

    /// Loads the page again, or, while it hasn't loaded yet, once it has.
    public void Reload()
    {
        pageReady = false;
        load.Reload();
    }

    /// The web view has the widget's page, not about:blank as before the first load.
    bool OnOwnPage => Web?.Source.StartsWith(Origin + "/", StringComparison.OrdinalIgnoreCase) == true;

    public void OpenDevTools() => Web?.OpenDevToolsWindow();

    // ───────────────────────── drag & resize ─────────────────────────

    /// dx, dy: how far the pointer moved before the page asked to drag (screen pixels).
    public void BeginDrag(double dx = 0, double dy = 0)
    {
        if (LockedNow || closing || Preview != null) return;
        GetCursorPos(out var now);
        dragGrab = Math.Abs(dx) < 200 && Math.Abs(dy) < 200
            ? new POINT { X = now.X - (int)Math.Round(dx), Y = now.Y - (int)Math.Round(dy) } : now;
        // Posted so the web message handler returns before the modal move loop starts.
        app.Post(() =>
        {
            if (closing || !PrimaryButtonDown()) { dragGrab = null; return; }
            ReleaseCapture();
            SendMessage(Handle, WM_NCLBUTTONDOWN, HTCAPTION, IntPtr.Zero);
        });
    }

    public void BeginResize()
    {
        if (LockedNow || closing || !Manifest.Size.Resizable) return;
        GetCursorPos(out resizeCursor0);
        GetWindowRect(Handle, out var r);
        resizeSize0 = new Size(r.Right - r.Left, r.Bottom - r.Top);
        resizeTimer.Start();
    }

    void ResizeTick(object? sender, EventArgs e)
    {
        GetCursorPos(out var p);
        var s = Manifest.Size;
        int m2 = 2 * MarginPx;
        int w = Math.Clamp(resizeSize0.Width + p.X - resizeCursor0.X, (int)(s.MinWidth * Scale) + m2, (int)(s.MaxWidth * Scale) + m2);
        int h = Math.Clamp(resizeSize0.Height + p.Y - resizeCursor0.Y, (int)(s.MinHeight * Scale) + m2, (int)(s.MaxHeight * Scale) + m2);
        // the grip drags the right and bottom edges; they snap like a moving card does
        GetWindowRect(Handle, out var r);
        int m = MarginPx;
        var card = SnapCard(new Rectangle(r.Left + m, r.Top + m, w - m2, h - m2), SnapLayout.Edges.Right | SnapLayout.Edges.Bottom);
        SetWindowPos(Handle, IntPtr.Zero, 0, 0, card.Width + m2, card.Height + m2, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
        if (!PrimaryButtonDown())
        {
            resizeTimer.Stop();
            SnapGuides.Hide();
            SaveBounds();
        }
    }

    // ───────────────────────── window messages ─────────────────────────

    protected override void WndProc(ref Message m)
    {
        switch (m.Msg)
        {
            case WM_ERASEBKGND:
                // Black = fully transparent on the extended DWM frame; a preview shows its host's stage.
                GetClientRect(Handle, out var rc);
                FillRect(m.WParam, ref rc, stageBrush != IntPtr.Zero ? stageBrush : GetStockObject(BLACK_BRUSH));
                m.Result = 1;
                return;

            case WM_SIZE:
                UpdateWebBounds();
                break;

            case WM_MOVE:
                controller?.NotifyParentWindowPositionChanged();
                if (covered) app.Covers?.Forget(this); // it may have come out from under the window: draw, look again
                break;

            case WM_ACTIVATE:
                // A click activates the widget (so menus and typing work), which also lifts it
                // to the top. Put a desktop-layer widget straight back under the app windows.
                // (Blocking the lift up front doesn't work: the click lands in the WebView's
                // window, which belongs to another process and never forwards WM_MOUSEACTIVATE.)
                if ((m.WParam.ToInt64() & 0xFFFF) != WA_INACTIVE) ActivatedAt = Environment.TickCount64;
                if (peeking && (m.WParam.ToInt64() & 0xFFFF) == WA_INACTIVE)
                    app.Post(() => Peek(false)); // another window was used: back to its layer
                else if (DesktopLayer && !peeking && !glancing && (m.WParam.ToInt64() & 0xFFFF) != WA_INACTIVE)
                {
                    app.Post(SettleDesktopLayer);
                    // and once more: the lift can come after this message
                    var again = new System.Windows.Forms.Timer { Interval = 250 };
                    again.Tick += (_, _) => { again.Dispose(); SettleDesktopLayer(); };
                    again.Start();
                }
                break;

            case WM_WINDOWPOSCHANGING:
                // A click on a desktop-layer widget doesn't lift it over the apps, not even for a
                // moment. Only for a press on it: Show desktop has to be able to move it.
                if (DesktopLayer && !peeking && !glancing && !closing && !movingInOrder && !app.DesktopShown && PressedOnThis())
                {
                    var wp = Marshal.PtrToStructure<WINDOWPOS>(m.LParam);
                    wp.flags |= SWP_NOZORDER;
                    Marshal.StructureToPtr(wp, m.LParam, false);
                }
                break;

            case WM_GETMINMAXINFO:
            {
                var mmi = Marshal.PtrToStructure<MINMAXINFO>(m.LParam);
                var s = Manifest.Size;
                int m2 = 2 * MarginPx;
                mmi.MinTrackSize = new POINT { X = (int)(s.MinWidth * Scale) + m2, Y = (int)(s.MinHeight * Scale) + m2 };
                mmi.MaxTrackSize = new POINT { X = (int)(s.MaxWidth * Scale) + m2, Y = (int)(s.MaxHeight * Scale) + m2 };
                Marshal.StructureToPtr(mmi, m.LParam, false);
                m.Result = IntPtr.Zero;
                return;
            }

            case WM_ENTERSIZEMOVE:
                sizeMoving = true;
                if (dragGrab is { } g) moveCursor0 = g; else GetCursorPos(out moveCursor0);
                dragGrab = null;
                GetWindowRect(Handle, out moveRect0);
                break;

            case WM_EXITSIZEMOVE:
                sizeMoving = false;
                SnapGuides.Hide();
                SaveBounds();
                break;

            case WM_WINDOWPOSCHANGED:
            {
                var wp = Marshal.PtrToStructure<WINDOWPOS>(m.LParam);
                if ((wp.flags & (SWP_NOMOVE | SWP_NOSIZE)) != (SWP_NOMOVE | SWP_NOSIZE)) Moved();
                break;
            }

            case WM_MOVING:
            {
                var r = Marshal.PtrToStructure<RECT>(m.LParam);
                Snap(ref r);
                Marshal.StructureToPtr(r, m.LParam, false);
                m.Result = 1;
                return;
            }

            case WM_DPICHANGED:
            {
                dpi = (int)(m.WParam.ToInt64() & 0xFFFF);
                // Dragged to a screen with another scale: where Windows suggests, under the pointer.
                // Otherwise (a screen changed its scale, or the widget was moved by FullWidget or
                // by Windows) the card stays where it belongs, at the new size: Windows' suggestion
                // keeps the old corner in proportion, which can be well off its place.
                if (Preview == null && !sizeMoving && dpiNesting < 2)
                {
                    dpiNesting++;
                    try { ApplyOuterRect(); }
                    finally { dpiNesting--; }
                }
                else
                {
                    var r = Marshal.PtrToStructure<RECT>(m.LParam);
                    SetWindowPos(Handle, IntPtr.Zero, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, SWP_NOZORDER | SWP_NOACTIVATE);
                }
                m.Result = IntPtr.Zero;
                return;
            }

            case WM_DPICHANGED_AFTERPARENT:
                if (Preview != null) { dpi = (int)GetDpiForWindow(Handle); Preview.Resized?.Invoke(); }
                break;

            case WM_SETFOCUS:
                controller?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
                break;

            case WM_CLOSE:
                if (!closing) { m.Result = IntPtr.Zero; return; } // ignore Alt+F4
                break;

            case WM_NCDESTROY:
                base.WndProc(ref m);
                if (!closing)
                {
                    closing = true;
                    // a preview goes with the workshop it's in, and everything goes when FullWidget exits
                    if (Preview == null && !app.Exiting) Log.Warn($"Widget window {Cfg.Id} was destroyed externally");
                    app.Post(() => Lost?.Invoke(this));
                }
                return;
        }

        if ((uint)m.Msg == WM_TASKBARCREATED && DesktopLayer)
            app.Post(ApplyLayer); // Explorer restarted: re-attach to the new desktop window

        base.WndProc(ref m);
    }

    // ───────────────────────── web content ─────────────────────────

    void OnNavigationStarting(object? sender, CoreWebView2NavigationStartingEventArgs e)
    {
        if (e.Uri.StartsWith(Origin + "/", StringComparison.OrdinalIgnoreCase)) { pageReady = false; load.Starting(e.NavigationId); return; }
        e.Cancel = true;
        Log.Warn($"[{Manifest.Id}] blocked navigation to {e.Uri}");
    }

    void OnProcessFailed(object? sender, CoreWebView2ProcessFailedEventArgs e)
    {
        Log.Warn($"[{Manifest.Id}] WebView process failed: {e.ProcessFailedKind} ({e.Reason})");
        if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited
            or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
        {
            var t = new System.Windows.Forms.Timer { Interval = 1500 };
            t.Tick += (_, _) => { t.Dispose(); if (!closing) Reload(); };
            t.Start();
        }
    }

    /// Serves the widget's own files plus the SDK under /__fw/, from disk, on the widget's origin.
    void OnResourceRequested(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        using var doing = Watchdog.Doing($"{Manifest.Id} loads {e.Request.Uri}");
        var env = app.Env!;
        try
        {
            var uri = new Uri(e.Request.Uri);
            if (!uri.Host.Equals(Host, StringComparison.OrdinalIgnoreCase)) return;
            if (e.Request.Method is not ("GET" or "HEAD"))
            {
                e.Response = env.CreateWebResourceResponse(new MemoryStream(), 405, "Method Not Allowed", "");
                return;
            }

            var rel = Uri.UnescapeDataString(uri.AbsolutePath).TrimStart('/');
            if (rel.StartsWith("__media/cover/", StringComparison.Ordinal)) { ServeCover(e, rel["__media/cover/".Length..]); return; }
            if (rel.StartsWith("__files/", StringComparison.Ordinal)) { ServeFile(e, rel["__files/".Length..], uri.Query); return; }
            if (rel == "__backdrop.png")
            {
                var pic = Backdrop.FileOf(Cfg.Id);
                e.Response = File.Exists(pic)
                    ? env.CreateWebResourceResponse(new MemoryStream(File.ReadAllBytes(pic)), 200, "OK", "Content-Type: image/png\nCache-Control: no-cache")
                    : env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "");
                return;
            }
            // /__dw/ is the SDK folder's name from before the rename; widgets may still ask for it.
            bool sdk = rel.StartsWith("__fw/", StringComparison.Ordinal) || rel.StartsWith("__dw/", StringComparison.Ordinal);
            string root = Path.GetFullPath(sdk ? Paths.SdkDir : Manifest.Dir);
            if (sdk) rel = rel["__fw/".Length..];
            else if (rel.Length == 0) rel = Manifest.Entry;
            // a theme of the user's: /__fw/themes/<id>/… comes from its own folder, fonts and pictures too
            if (sdk && rel.StartsWith("themes/", StringComparison.Ordinal) && rel.Split('/') is [_, var themeId, _, ..] &&Themes.Find(themeId) is { Builtin: false } own)
            {
                root = Path.GetFullPath(own.Dir);
                rel = rel[("themes/" + themeId + "/").Length..];
            }

            var file = Path.GetFullPath(Path.Combine(root, rel));
            if (!file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) || !File.Exists(file))
            {
                // The browser asks every page for a favicon; widgets don't need one.
                if (rel.Equals("favicon.ico", StringComparison.OrdinalIgnoreCase))
                {
                    e.Response = env.CreateWebResourceResponse(new MemoryStream(), 204, "No Content", "");
                    return;
                }
                e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "Content-Type: text/plain");
                return;
            }

            byte[] bytes = File.ReadAllBytes(file);
            if (!sdk && file.Equals(Path.GetFullPath(Path.Combine(Manifest.Dir, Manifest.Entry)), StringComparison.OrdinalIgnoreCase))
                bytes = Encoding.UTF8.GetBytes(InjectHost(DecodeUtf8(bytes)));

            string mime = Mime.For(file);
            string headers = $"Content-Type: {mime}\nCache-Control: no-cache";
            // Pages may only reach the network hosts the user allowed (images, scripts, fetch…).
            if (mime.StartsWith("text/html", StringComparison.Ordinal))
                headers += "\nContent-Security-Policy: " + Permissions.ContentSecurityPolicy(Allowed);
            e.Response = env.CreateWebResourceResponse(new MemoryStream(bytes), 200, "OK", headers);
        }
        catch (Exception ex)
        {
            Log.Error($"[{Manifest.Id}] resource {e.Request.Uri}", ex);
            e.Response = env.CreateWebResourceResponse(new MemoryStream(), 500, "Internal Error", "");
        }
    }

    /// The current track's album art, for widgets with the "media" permission.
    void ServeCover(CoreWebView2WebResourceRequestedEventArgs e, string key)
    {
        var env = app.Env!;
        if (Permissions.Has(Allowed, "media") && app.Media.Cover(key) is { } c)
            e.Response = env.CreateWebResourceResponse(new MemoryStream(c.bytes), 200, "OK", $"Content-Type: {c.mime}\nCache-Control: max-age=86400");
        else e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "");
    }

    static readonly Regex WidthParam = new(@"[?&]w=(\d{1,5})", RegexOptions.Compiled);

    /// A picture from a folder the user chose: /__files/&lt;setting&gt;/&lt;path&gt;, or a
    /// smaller copy with ?w=&lt;pixels&gt; (much less memory than decoding a 24-megapixel photo).
    void ServeFile(CoreWebView2WebResourceRequestedEventArgs e, string rest, string query)
    {
        var env = app.Env!;
        int slash = rest.IndexOf('/');
        string? full = null;
        if (slash > 0)
            try { full = Providers.FolderFiles.Resolve(Providers.FolderFiles.Root(this, app, rest[..slash]), rest[(slash + 1)..]); }
            catch (Exception ex) when (ex is BridgeException or IOException or ArgumentException or UnauthorizedAccessException) { }
        if (full == null)
        {
            e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "");
            return;
        }
        const string cache = "Cache-Control: max-age=31536000"; // the widget's URLs carry the file's time
        var m = WidthParam.Match(query);
        string ext = Path.GetExtension(full).ToLowerInvariant();
        bool browserCanShow = ext is ".jpg" or ".jpeg" or ".jfif" or ".png" or ".gif" or ".webp" or ".bmp" or ".avif";
        if ((m.Success && ext != ".gif") || !browserCanShow)
        {
            int w = m.Success ? int.Parse(m.Groups[1].Value) : 1600;
            _ = ServeThumbnailAsync(e, full, Math.Clamp((w + 255) / 256 * 256, 256, 2560));
            return;
        }
        try
        {
            var fs = new FileStream(full, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            e.Response = env.CreateWebResourceResponse(fs, 200, "OK", $"Content-Type: {Mime.For(full)}\n{cache}");
        }
        catch (IOException) { e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", ""); }
    }

    async Task ServeThumbnailAsync(CoreWebView2WebResourceRequestedEventArgs e, string full, int size)
    {
        var env = app.Env!;
        var deferral = e.GetDeferral();
        try
        {
            var r = await Task.Run(() => Providers.FolderFiles.Thumbnail(full, size));
            e.Response = r is { } x
                ? env.CreateWebResourceResponse(new MemoryStream(x.bytes), 200, "OK", $"Content-Type: {x.mime}\nCache-Control: max-age=31536000")
                : env.CreateWebResourceResponse(new MemoryStream(), 415, "Unsupported Media Type", "");
        }
        catch (Exception ex)
        {
            Log.Warn($"[{Manifest.Id}] picture {full}: {ex.Message}");
            try { e.Response = env.CreateWebResourceResponse(new MemoryStream(), 500, "Internal Error", ""); } catch { /* page gone */ }
        }
        finally { try { deferral.Complete(); } catch { /* page gone */ } }
    }

    static string DecodeUtf8(byte[] b) =>
        b.Length >= 3 && b[0] == 0xEF && b[1] == 0xBB && b[2] == 0xBF ? Encoding.UTF8.GetString(b, 3, b.Length - 3) : Encoding.UTF8.GetString(b);

    static readonly Regex HeadOpen = new(@"<head\b[^>]*>", RegexOptions.IgnoreCase | RegexOptions.Compiled);
    static readonly Regex HtmlOpen = new(@"<html\b[^>]*>", RegexOptions.IgnoreCase | RegexOptions.Compiled);

    /// Adds base CSS, theme variables, boot data and the SDK at the top of &lt;head&gt;, and the
    /// instance's own overrides at the end, so they beat the widget's CSS.
    string InjectHost(string html)
    {
        var a = AppearancePayload();
        string boot = JsonSerializer.Serialize(BootData(a), Json.Web);
        string top =
            "<link rel=\"stylesheet\" href=\"/__fw/base.css\">" +
            $"<link id=\"__fw_theme_link\" rel=\"stylesheet\" href=\"{a.themeHref}\">" +
            $"<link id=\"__fw_theme_link2\" rel=\"stylesheet\" href=\"{(a.themeHref2.Length > 0 ? a.themeHref2 : NoCss)}\">" +
            $"<style id=\"__fw_theme\">{a.themeCss}</style>" +
            $"<script>window.__FW_BOOT__={boot};</script>" +
            "<script src=\"/__fw/widget-sdk.js\"></script>";
        string bottom = $"<style id=\"__fw_user\">{a.userCss}</style>";

        var head = HeadOpen.Match(html);
        if (head.Success) html = html.Insert(head.Index + head.Length, top);
        else
        {
            var root = HtmlOpen.Match(html);
            html = html.Insert(root.Success ? root.Index + root.Length : 0, "<head>" + top + "</head>");
        }
        int close = html.IndexOf("</head>", StringComparison.OrdinalIgnoreCase);
        return close >= 0 ? html.Insert(close, bottom) : html + bottom;
    }

    /// backdrop: the snapshot card's picture (Shell/Backdrop.cs), or null.
    /// theme: what data-theme and widget.theme say, the built-in theme in use or the one a custom
    /// theme builds on (so html[data-theme="paper"] keeps working); themeBase: that built-in theme,
    /// "" for a custom theme that stands alone; themeId: the theme itself. themeHref is the first
    /// theme.css (the base theme's, for a theme built on one), themeHref2 the theme's own after it
    /// ("" when there is no second one).
    sealed record AppearanceInfo(string theme, string themeBase, string themeId, string themeHref, string themeHref2, string style, bool shadow, int margin,
                                 string themeCss, string userCss, Dictionary<string, JsonElement> values, string? backdrop);

    /// A stylesheet link that loads nothing (an empty href would load the page itself).
    const string NoCss = "data:text/css,";

    AppearanceInfo AppearancePayload()
    {
        var look = Appearance.Effective(app.Config.Data, Cfg);
        var (themeCss, userCss) = Appearance.PageCss(app.Config.Data, Cfg);
        var theme = Appearance.ThemeOf(app.Config.Data, Cfg);
        string style = Appearance.Style(look);
        string? backdrop = style == "snapshot" && Backdrop.Version(Cfg.Id) is long v ? $"/__backdrop.png?v={v}" : null;
        var basis = Themes.Find(theme.Base);
        return new AppearanceInfo(theme.PageTheme, theme.PageThemeBase, theme.Id,
            basis?.CssHref ?? theme.CssHref, basis != null ? theme.CssHref : "", style, Appearance.Shadow(look),
            Appearance.MarginDip(look), themeCss, userCss, look, backdrop);
    }

    object BootData(AppearanceInfo a) => new
    {
        hostVersion = App.Version,
        instanceId = Cfg.Id,
        widgetId = Manifest.Id,
        widgetVersion = Manifest.Version,
        locale = Text.Locale,
        settings = EffectiveSettings(),
        appearance = a,
        state = StatePayload(),
        locked = LockedNow,
        layer = Cfg.Layer,
        clickThrough = Cfg.ClickThrough,
        resizable = Manifest.Size.Resizable,
        size = new { width = Manifest.Size.Width, height = Manifest.Size.Height, grow = Math.Clamp(Manifest.Size.Grow, 0, 1) },
        developer = Developer,
        permissions = Allowed,
    };

    /// Manifest defaults overlaid with what the user changed.
    public Dictionary<string, JsonElement> EffectiveSettings()
    {
        var d = new Dictionary<string, JsonElement>();
        foreach (var s in Manifest.Settings)
        {
            if (Cfg.Settings.TryGetValue(s.Key, out var v)) d[s.Key] = v;
            // Defaults may be given per language: { "zh-TW": "待辦", "en": "To do" }.
            else if (s.Default is { } def) d[s.Key] = Text.PickValue(def);
            else d[s.Key] = Json.Element<object?>(null);
            // "%USERPROFILE%\Pictures" → the real folder
            if (s.Type == "folder" && d[s.Key].ValueKind == JsonValueKind.String)
                d[s.Key] = Json.Element(Environment.ExpandEnvironmentVariables(d[s.Key].GetString() ?? ""));
        }
        return d;
    }

    public void OnPageReady()
    {
        pageReady = true;
        Preview?.Ready?.Invoke();
        // a snapshot card without its picture yet (set up that way, or the picture was deleted)
        AskBackdropIfMissing(Appearance.Effective(app.Config.Data, Cfg));
        // called up before the page had loaded (a note just added by the shortcut)
        if (peeking) { controller?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); Send("summon", null); }
    }

    /// Pushes an event to the page: { ev, d }.
    public void Send(string ev, object? data)
    {
        if (!pageReady || closing || Web == null) return;
        try { Web.PostWebMessageAsJson(JsonSerializer.Serialize(new { ev, d = data }, Json.Web)); }
        catch (Exception ex) { Log.Warn($"[{Manifest.Id}] send {ev} failed: {ex.Message}"); }
    }

    async void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith(Origin + "/", StringComparison.OrdinalIgnoreCase)) return;
#if DEBUG
        if (DropMessages) return;
#endif
        JsonElement msg;
        try { msg = JsonSerializer.Deserialize<JsonElement>(e.WebMessageAsJson); }
        catch { return; }
        if (msg.ValueKind != JsonValueKind.Object || !msg.TryGetProperty("m", out var mEl) || mEl.ValueKind != JsonValueKind.String)
            return;

        bool hasId = msg.TryGetProperty("id", out var id);
        var p = msg.TryGetProperty("p", out var pEl) ? pEl : default;
        // the health check's ping, answered
        if (mEl.GetString() == "__pong")
        {
            if (p.ValueKind == JsonValueKind.Number) app.Health?.Answer(p.GetInt64());
            return;
        }
        // the workshop's picker, which the host put in the page with its token
        if (mEl.GetString() == "__workshop")
        {
            if (Preview != null && p.ValueKind == JsonValueKind.Object && p.TryGetProperty("token", out var tk) && tk.GetString() == Preview.PickToken)
                Preview.Picked?.Invoke(p.Clone());
            return;
        }
        try
        {
            // files dropped on the page come along as objects carrying their paths
            var files = e.AdditionalObjects?.OfType<CoreWebView2File>().Select(f => f.Path).ToList();
            Task<object?> call;
            using (Watchdog.Doing($"{Manifest.Id} calls {mEl.GetString()}")) call = app.Bridge.HandleAsync(this, mEl.GetString()!, p, files);
            var result = await call;
            if (hasId) Reply(new { id, r = result });
        }
        catch (Exception ex)
        {
            if (ex is not BridgeException) Log.Error($"[{Manifest.Id}] {mEl.GetString()} failed", ex);
            if (hasId) Reply(new { id, e = ex.Message });
        }
    }

    void Reply(object payload)
    {
        if (closing || Web == null) return;
        try { Web.PostWebMessageAsJson(JsonSerializer.Serialize(payload, Json.Web)); }
        catch (Exception ex) { Log.Warn($"[{Manifest.Id}] reply failed: {ex.Message}"); }
    }
}
