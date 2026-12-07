using System.Text;
using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using static FullWidget.Native.Win32;

namespace FullWidget.Windows;

/// A desk (Core/Desks.cs) shown before it is applied: a see-through window over the screen it
/// would go on, running the desk's widgets with the website's widget host (site/widget-host.js),
/// with a bar to apply it or go back. The widgets on the desktop stay as they are underneath. The same
/// page draws a desk's picture, its widgets on its wallpaper, for preview.png (CaptureAsync):
/// never a screenshot, so nothing else on the screen gets in.
///
/// Only widgets that are installed run here, with nothing they saved (an empty storage, in
/// memory); the page can reach nothing but the folders handed to it and the market's pictures.
sealed class DeskPreview : Form
{
    const string Host = "desk.fullwidget.local";
    const int WM_DPICHANGED = 0x02E0;

    readonly App app;
    readonly WebView2 web;
    readonly bool capture;
    bool ready, started;
    string? pending;
    TaskCompletionSource<bool>? drawn;
    Rectangle target;

    /// What the page may load besides its own files and the SDK: widget and theme folders by id,
    /// the wallpaper, and pictures from the market's site.
    public Dictionary<string, string> WidgetDirs { get; } = new(StringComparer.OrdinalIgnoreCase);
    public Dictionary<string, string> ThemeDirs { get; } = new();
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public string? WallpaperFile { get; set; }
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public string? MarketOrigin { get; set; }

    /// A button on the page over the screen was pressed: "apply" or "back".
    public event Action<string>? ActionTaken;

    /// A sentence typed on the bar (the AI's desk, App.DeskAi.cs): what to change.
    public event Action<string>? Said;

    /// The bar has a box to type in: the window takes the keyboard when it's clicked.
    [System.ComponentModel.DesignerSerializationVisibility(System.ComponentModel.DesignerSerializationVisibility.Hidden)]
    public bool Typing
    {
        get => typing;
        set
        {
            typing = value;
            if (!IsHandleCreated || capture) return;
            long ex = GetWindowLongPtr(Handle, GWL_EXSTYLE).ToInt64();
            ex = value ? ex & ~WS_EX_NOACTIVATE : ex | WS_EX_NOACTIVATE;
            SetWindowLongPtr(Handle, GWL_EXSTYLE, new IntPtr(ex));
        }
    }
    bool typing;

    public DeskPreview(App app, bool capture)
    {
        this.app = app;
        this.capture = capture;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.Black;
        Bounds = target = new Rectangle(-32000, -32000, 800, 500);
        web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = capture ? Color.FromArgb(20, 22, 28) : Color.Transparent };
        Controls.Add(web);
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= WS_EX_TOOLWINDOW;
            if (!typing) cp.ExStyle |= WS_EX_NOACTIVATE;
            // over everything while it's being looked at
            if (!capture) cp.ExStyle |= WS_EX_TOPMOST;
            return cp;
        }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        if (capture) return;
        var m = new MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
        DwmExtendFrameIntoClientArea(Handle, ref m);
        int corner = DWMWCP_DONOTROUND;
        DwmSetWindowAttribute(Handle, DWMWA_WINDOW_CORNER_PREFERENCE, ref corner, 4);
        uint border = DWMWA_COLOR_NONE;
        DwmSetWindowAttribute(Handle, DWMWA_BORDER_COLOR, ref border, 4);
    }

    // Moved to a screen with another scale, Windows suggests a size for it; it keeps its own.
    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WM_DPICHANGED)
        {
            SetWindowPos(Handle, IntPtr.Zero, target.X, target.Y, target.Width, target.Height, SWP_NOZORDER | SWP_NOACTIVATE);
            m.Result = IntPtr.Zero;
            return;
        }
        base.WndProc(ref m);
    }

    async Task StartAsync()
    {
        if (started) return;
        started = true;
        _ = Handle;
        _ = web.Handle;
        await web.EnsureCoreWebView2Async(app.Env);
        var core = web.CoreWebView2;
        core.Settings.AreDevToolsEnabled = app.Config.Data.DeveloperMode;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.AreBrowserAcceleratorKeysEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.IsZoomControlEnabled = false;
        core.Settings.IsPinchZoomEnabled = false;
        core.Settings.IsGeneralAutofillEnabled = false;
        core.Settings.IsPasswordAutosaveEnabled = false;
        core.AddWebResourceRequestedFilter($"https://{Host}/*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += OnResource;
        core.WebMessageReceived += OnMessage;
        core.NewWindowRequested += (_, a) => a.Handled = true;
        core.NavigationStarting += (_, a) =>
        {
            if (!a.Uri.StartsWith($"https://{Host}/", StringComparison.OrdinalIgnoreCase)) a.Cancel = true;
            else ready = false;
        };
        core.Navigate($"https://{Host}/index.html");
    }

    /// Shows the desk over a screen's work area (physical pixels). `show` is the page's payload.
    public async Task ShowOverAsync(Rectangle workArea, object show)
    {
        Place(workArea);
        if (!Visible) Show();
        await StartAsync();
        Send(JsonSerializer.Serialize(show, Json.Web));
    }

    /// Draws the desk at this size (pixels) and returns it as a PNG, or null when it didn't draw.
    public async Task<byte[]?> CaptureAsync(int width, int height, object show)
    {
        Place(new Rectangle(-32000, -32000, width, height));
        if (!Visible) Show();
        await StartAsync();
        drawn = new TaskCompletionSource<bool>();
        Send(JsonSerializer.Serialize(show, Json.Web));
        if (await Task.WhenAny(drawn.Task, Task.Delay(20000)) != drawn.Task) Log.Warn("Desk picture: the widgets took too long; drawing what there is");
        using var ms = new MemoryStream();
        await web.CoreWebView2.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, ms);
        return ms.Length > 0 ? ms.ToArray() : null;
    }

    void Place(Rectangle r)
    {
        target = r;
        Bounds = r;
        if (IsHandleCreated) SetWindowPos(Handle, capture ? IntPtr.Zero : HWND_TOPMOST, r.X, r.Y, r.Width, r.Height, SWP_NOACTIVATE | (capture ? SWP_NOZORDER : 0));
    }

    void Send(string json)
    {
        if (!ready) { pending = json; return; }
        try { web.CoreWebView2?.PostWebMessageAsJson($"{{\"ev\":\"show\",\"d\":{json}}}"); }
        catch (Exception ex) { Log.Warn($"Desk preview: couldn't send ({ex.Message})"); }
    }

    /// Something for the page over the screen: "busy" (the AI is changing it) or "problem".
    public void Tell(string ev, string text)
    {
        if (!ready || capture) return;
        try { web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(new { ev, d = text }, Json.Web)); }
        catch (Exception ex) { Log.Warn($"Desk preview: couldn't tell the page ({ex.Message})"); }
    }

    void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        // only the page itself, not a widget in one of its frames
        if (!e.Source.StartsWith($"https://{Host}/", StringComparison.OrdinalIgnoreCase)) return;
        string? m, id = null, text = null;
        try
        {
            var root = JsonDocument.Parse(e.WebMessageAsJson).RootElement;
            m = root.GetProperty("m").GetString();
            if (root.TryGetProperty("id", out var a) && a.ValueKind == JsonValueKind.String) id = a.GetString();
            if (root.TryGetProperty("text", out var t) && t.ValueKind == JsonValueKind.String) text = t.GetString();
        }
        catch { return; }
        if (m == "ready")
        {
            ready = true;
            if (pending is { } p) { pending = null; Send(p); }
        }
        else if (m == "drawn") drawn?.TrySetResult(true);
        else if (m == "action" && !capture && id is "apply" or "back") ActionTaken?.Invoke(id);
        else if (m == "say" && !capture && typing && text is { Length: > 0 and <= 2000 } said && said.Trim().Length > 0) Said?.Invoke(said.Trim());
        else if (m == "focus" && !capture && typing) { SetForegroundWindow(Handle); web.Focus(); }
        // not for a picture (one to share, or for the AI to look at): nothing of this PC goes in it
        else if (m == "call" && !capture) Answer(e.WebMessageAsJson);
    }

    /// A widget on the desk asking for what it shows (App.PreviewCallAsync): the answer goes back
    /// to the page as "called".
    async void Answer(string json)
    {
        object reply;
        int n = 0;
        try
        {
            var root = JsonDocument.Parse(json).RootElement;
            n = root.TryGetProperty("n", out var nn) && nn.TryGetInt32(out var x) ? x : 0;
            var req = root.TryGetProperty("p", out var p) && p.ValueKind == JsonValueKind.Object ? p.Clone() : default;
            var r = await app.PreviewCallAsync(root.GetProperty("widget").GetString() ?? "", root.GetProperty("method").GetString() ?? "", req);
            reply = new { ev = "called", n, r };
        }
        catch (Exception ex) { reply = new { ev = "called", n, e = ex is BridgeException ? ex.Message : ex.GetType().Name + ": " + ex.Message }; }
        try { if (!IsDisposed) web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(reply, Json.Web)); }
        catch (Exception ex) { Log.Warn($"Desk preview: couldn't answer a widget ({ex.Message})"); }
    }

    void OnResource(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var env = app.Env!;
        try
        {
            var uri = new Uri(e.Request.Uri);
            if (!uri.Host.Equals(Host, StringComparison.OrdinalIgnoreCase)) return;
            var rel = Uri.UnescapeDataString(uri.AbsolutePath).TrimStart('/');
            var file = Resolve(rel);
            if (file == null || !File.Exists(file))
            {
                e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "");
                return;
            }
            string mime = rel == "wallpaper" ? Desks.ImageKind(file) switch { "png" => "image/png", "webp" => "image/webp", "bmp" => "image/bmp", _ => "image/jpeg" } : Mime.For(file);
            string headers = $"Content-Type: {mime}\nCache-Control: no-cache";
            if (mime.StartsWith("text/html", StringComparison.Ordinal))
                headers += "\nContent-Security-Policy: default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' data:; " +
                           $"img-src 'self' data: blob:{(MarketOrigin != null ? " " + MarketOrigin : "")}; font-src 'self' data:; connect-src 'self'; media-src 'self' data: blob:; frame-src 'self' data: blob: about:";
            // a widget's own widget.json may have comments: the widget host reads plain JSON
            var bytes = rel.StartsWith("widgets/", StringComparison.Ordinal) && Path.GetFileName(file).Equals("widget.json", StringComparison.OrdinalIgnoreCase) ? PlainJson(file) : File.ReadAllBytes(file);
            e.Response = env.CreateWebResourceResponse(new MemoryStream(bytes), 200, "OK", headers);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or UriFormatException)
        {
            e.Response = env.CreateWebResourceResponse(new MemoryStream(), 404, "Not Found", "");
        }
    }

    /// A JSON file without its comments and trailing commas (widget.json may have them; the
    /// website's widget host reads it with JSON.parse). As it is when it can't be read as JSON.
    public static byte[] PlainJson(string file)
    {
        var bytes = File.ReadAllBytes(file);
        try
        {
            var node = System.Text.Json.Nodes.JsonNode.Parse(bytes, documentOptions: new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true });
            return node == null ? bytes : Encoding.UTF8.GetBytes(node.ToJsonString());
        }
        catch (JsonException) { return bytes; }
    }

    /// The file behind a path of the page, or null when it may not have it.
    string? Resolve(string rel)
    {
        if (rel == "wallpaper") return WallpaperFile;
        if (rel == "host/widget-host.js") return Path.Combine(Paths.SiteDir, "widget-host.js");
        string root, rest;
        var parts = rel.Split('/', 3);
        if (parts[0] == "sdk" && parts.Length > 1) { root = Paths.SdkDir; rest = rel["sdk/".Length..]; }
        else if (parts[0] == "widgets" && parts.Length == 3 && WidgetDirs.TryGetValue(parts[1], out var wd)) { root = wd; rest = parts[2]; }
        else if (parts[0] == "themes" && parts.Length == 3 && (ThemeDirs.TryGetValue(parts[1], out var td) || (Themes.Find(parts[1]) is { Builtin: false } t && (td = t.Dir) != null))) { root = td; rest = parts[2]; }
        else if (parts.Length == 1) { root = Paths.DeskUiDir; rest = rel.Length == 0 ? "index.html" : rel; }
        else return null;
        root = Path.GetFullPath(root);
        var file = Path.GetFullPath(Path.Combine(root, rest));
        return file.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ? file : null;
    }
}
