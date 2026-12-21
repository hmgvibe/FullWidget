using FullWidget.Shell;
using System.Diagnostics;
using System.Net;
using System.Text;
using System.Text.Json;
using FullWidget.Core;
using FullWidget.Providers;
using FullWidget.Windows;

namespace FullWidget.Bridge;

/// An error meant for the widget (shown to its JS as a rejected promise), not a host bug.
sealed class BridgeException(string message) : Exception(message);

/// Handles calls from widget pages. Every call is checked against the widget's manifest
/// permissions; built-in widgets go through the same checks.
sealed class WidgetBridge(App app)
{
    const int MaxFetchBytes = 8 * 1024 * 1024;

    /// Calls that touch the disk, the system or the network run here: off the UI thread, with a time limit.
    readonly BridgeDispatcher calls = new();

    static readonly HttpClient Http = CreateHttp();

    static HttpClient CreateHttp()
    {
        var c = new HttpClient(new SocketsHttpHandler
        {
            AllowAutoRedirect = false, // redirects are followed by hand so each hop is permission-checked
            AutomaticDecompression = DecompressionMethods.All,
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
            // A connection left idle can be dropped by a router or proxy without a word; a request
            // sent on it then just waits out the timeout. Reuse only ones idle for a few seconds.
            PooledConnectionIdleTimeout = TimeSpan.FromSeconds(20),
            ConnectTimeout = TimeSpan.FromSeconds(10),
        })
        { Timeout = TimeSpan.FromSeconds(20) };
        c.DefaultRequestHeaders.UserAgent.ParseAdd($"FullWidget/{App.Version}");
        return c;
    }

    /// `files`: paths of files the page sent along (dropped on it), for "shell.paths".
    public async Task<object?> HandleAsync(WidgetWindow w, string method, JsonElement p, IReadOnlyList<string>? files = null)
    {
        string id = w.Cfg.Id, who = w.Manifest.Id;
        switch (method)
        {
            case "ready": w.OnPageReady(); return null;
            case "log":
                Log.Info($"[widget {w.Manifest.Id}/{id}] {Str(p, "level") ?? "info"}: {Str(p, "msg")}");
                w.Preview?.Logged?.Invoke(Str(p, "level") ?? "info", Str(p, "msg") ?? "");
                return null;

            case "window.drag": w.BeginDrag(Num(p, "dx") ?? 0, Num(p, "dy") ?? 0); return null;
            case "window.resize": w.BeginResize(); return null;
            case "window.menu": if (w.Preview == null) app.Post(() => app.ShowInstanceMenu(w)); return null;
            case "window.devtools":
                if (!app.Config.Data.DeveloperMode) throw new BridgeException("DevTools are available in developer mode only");
                app.Post(w.OpenDevTools);
                return null;
            case "window.getSize": return w.SizeInfo();
            case "window.setSize":
                w.SetSizeDip(Num(p, "width") ?? w.Cfg.Width, Num(p, "height") ?? w.Cfg.Height);
                return w.SizeInfo();

            case "settings.get": return w.EffectiveSettings();
            case "settings.set": app.SetSetting(w, Req(p, "key"), Prop(p, "value")); return null;

            case "storage.get": return app.Storage.Get(id, Req(p, "key"));
            case "storage.set": app.Storage.Set(id, Req(p, "key"), Prop(p, "value")); return null;
            case "storage.remove": app.Storage.Remove(id, Req(p, "key")); return null;
            case "storage.keys": return app.Storage.Keys(id);

            case "system.subscribe":
                Require(w, "system");
                var topics = p.TryGetProperty("topics", out var t) && t.ValueKind == JsonValueKind.Array
                    ? t.EnumerateArray().Select(x => x.GetString() ?? "").ToList()
                    : new List<string>();
                return app.Monitor.Subscribe(w, topics, (int)(Num(p, "interval") ?? 1000));
            case "system.unsubscribe": app.Monitor.Unsubscribe(w); return null;
            case "system.history": Require(w, "system"); return app.Monitor.History();
            case "system.info": Require(w, "system"); return await calls.Run(who, method, Providers.SystemInfo.Info);
            case "system.adapters": Require(w, "system"); return await calls.Run(who, method, Providers.SystemInfo.Adapters);
            case "system.ping":
            {
                Require(w, "system");
                string host = Req(p, "host");
                int timeout = (int)(Num(p, "timeout") ?? 1500);
                return await calls.RunAsync(who, method, () => Providers.SystemInfo.PingAsync(id, host, timeout));
            }

            case "audio.get": Require(w, "audio"); return app.Audio.State();
            case "audio.set":
                Require(w, "audio");
                return app.Audio.Set(Num(p, "volume"), p.TryGetProperty("muted", out var mu) && mu.ValueKind is JsonValueKind.True or JsonValueKind.False ? mu.GetBoolean() : null);
            case "audio.subscribe": Require(w, "audio"); return app.Audio.Subscribe(w);
            case "audio.unsubscribe": app.Audio.Unsubscribe(w); return null;

            // Windows' media session API starts on the UI thread; a time limit, for when Windows never answers
            case "media.get": Require(w, "media"); return await calls.Limit(who, method, app.Media.GetAsync);
            case "media.subscribe": Require(w, "media"); return await calls.Limit(who, method, () => app.Media.SubscribeAsync(w));
            case "media.unsubscribe": app.Media.Unsubscribe(w); return null;
            case "media.lyrics": Require(w, "media"); return await calls.Limit(who, method, app.Media.LyricsAsync, TimeSpan.FromSeconds(30));
            case "media.control":
            {
                Require(w, "media");
                string action = Req(p, "action");
                double? position = Num(p, "position");
                return await calls.Limit(who, method, () => app.Media.ControlAsync(action, position));
            }

            // a folder the user chose in a "folder" setting; choosing it is the permission
            case "files.list":
            {
                string key = Req(p, "key"), root = Providers.FolderFiles.Root(w, app, key);
                bool recursive = p.TryGetProperty("recursive", out var rec) && rec.ValueKind == JsonValueKind.True;
                return await calls.RunAsync(who, method, () => Providers.FolderFiles.ListAsync(root, key, recursive), TimeSpan.FromSeconds(30));
            }
            case "files.info":
            {
                string root = Providers.FolderFiles.Root(w, app, Req(p, "key"));
                string full = Providers.FolderFiles.Resolve(root, Req(p, "path")) ?? throw new BridgeException("no such picture in the folder");
                return await calls.Run(who, method, () => Providers.FolderFiles.Info(full));
            }
            case "files.pick":
            {
                string key = Req(p, "key");
                var spec = w.Manifest.Settings.FirstOrDefault(s => s.Key == key);
                if (spec?.Type != "folder") throw new BridgeException($"'{key}' is not a setting of type \"folder\" in widget.json");
                var now = w.EffectiveSettings().GetValueOrDefault(spec.Key);
                var chosen = Launcher.Pick("folder", null, Text.Pick(spec.Label) is { Length: > 0 } l ? l : null,
                    now.ValueKind == JsonValueKind.String ? now.GetString() : null);
                if (chosen != null) app.SetSetting(w, key, Json.Element(chosen));
                return chosen;
            }

            // built-in widgets only: these change the PC or delete files for good
            // the Recycle Bin has its own time limit (15 s) for the query; emptying a big one takes a while
            case "recycle.query": RequireBuiltin(w); return await calls.RunAsync(who, method, PowerActions.RecycleBinAsync, TimeSpan.FromSeconds(20));
            case "recycle.empty": RequireBuiltin(w); return await calls.RunAsync(who, method, PowerActions.EmptyRecycleBinAsync, TimeSpan.FromMinutes(2));
            case "recycle.open": RequireBuiltin(w); return await calls.Run(who, method, () => { PowerActions.OpenRecycleBin(); return (object?)null; }, BridgeDispatcher.On.Shell);
            case "power.do":
            {
                RequireBuiltin(w);
                string action = Req(p, "action");
                return await calls.Run(who, method, () => { PowerActions.Do(action); return (object?)null; });
            }

            // the requests have a 20 s limit of their own; looking up the proxy and the name comes before that
            case "net.fetch":
            {
                var (m, allowed) = (w.Manifest, w.Allowed);
                var q = p.Clone();
                return await calls.RunAsync(who, method, () => FetchAsync(m, allowed, q), TimeSpan.FromSeconds(30));
            }

            case "notify.show":
                Require(w, "notify");
                app.Notifier.Schedule(id, Str(p, "tag"), Num(p, "at") is double at ? DateTimeOffset.FromUnixTimeMilliseconds((long)at).ToLocalTime() : null,
                    Str(p, "title") ?? w.Manifest.DisplayName, Str(p, "body") ?? "");
                return null;
            case "notify.cancel":
                Require(w, "notify");
                app.Notifier.Cancel(id, Str(p, "tag"));
                return null;

            // the shell loads other programs' extensions (icons, context handlers), which can hang
            case "shell.launch":
            {
                Require(w, "shell.launch");
                string path = Req(p, "path");
                return await calls.Run(who, method, () => { Launcher.Launch(path); return (object?)null; }, BridgeDispatcher.On.Shell);
            }
            case "shell.info":
            {
                Require(w, "shell.launch");
                string path = Req(p, "path");
                int size = (int)(Num(p, "size") ?? 64);
                return await calls.Run(who, method, () => Launcher.Info(path, size), BridgeDispatcher.On.Shell);
            }
            case "shell.pick":
                Require(w, "shell.launch");
                return Launcher.Pick(Str(p, "type") == "folder" ? "folder" : "file", Str(p, "filter"), Str(p, "title"));
            case "shell.paths":
                Require(w, "shell.launch");
                return files ?? Array.Empty<string>();

            // widgets the user wrote: commands on this PC, and their own plugins
            case "shell.run":
            {
                RequireLocal(w, "shell.run");
                bool ps = (Str(p, "shell") ?? "powershell").Equals("powershell", StringComparison.OrdinalIgnoreCase);
                var psi = Commands.ForShell(Req(p, "command"), Str(p, "shell"));
                if (Str(p, "cwd") is { Length: > 0 } cwd) psi.WorkingDirectory = cwd;
                return await app.Commands.RunAsync(w, psi, Str(p, "input"), Timeout(p, Commands.DefaultTimeout, Commands.MaxTimeout), Commands.EncodingFor(Str(p, "encoding") ?? (ps ? null : "oem")), ps);
            }
            case "shell.exec":
            {
                RequireLocal(w, "shell.run");
                var args = p.TryGetProperty("args", out var al) && al.ValueKind == JsonValueKind.Array
                    ? al.EnumerateArray().Select(x => x.ValueKind == JsonValueKind.String ? x.GetString()! : x.ToString()) : Enumerable.Empty<string>();
                var psi = Commands.ForProgram(Req(p, "file"), args);
                if (Str(p, "cwd") is { Length: > 0 } cwd) psi.WorkingDirectory = cwd;
                return await app.Commands.RunAsync(w, psi, Str(p, "input"), Timeout(p, Commands.DefaultTimeout, Commands.MaxTimeout), Commands.EncodingFor(Str(p, "encoding")), false);
            }
            case "plugin.call":
            {
                string name = Req(p, "plugin");
                RequireLocal(w, $"plugin:{name}");
                return await app.Plugins.CallAsync(w, name, Req(p, "method"), Prop(p, "params"), Timeout(p, Plugins.DefaultTimeout, Plugins.MaxTimeout));
            }
            case "plugin.listen":
            {
                string name = Req(p, "plugin");
                RequireLocal(w, $"plugin:{name}");
                app.Plugins.Listen(w, name);
                return null;
            }
            case "plugin.unlisten": app.Plugins.Unlisten(w, Req(p, "plugin")); return null;

            case "text.chinese":
                return Launcher.ConvertChinese(Str(p, "text") ?? "", Str(p, "to") != "simplified");

            case "shell.open":
            {
                Require(w, "shell.open");
                string target = Req(p, "target");
                return await calls.Run(who, method, () => { OpenUrl(target); return (object?)null; }, BridgeDispatcher.On.Shell);
            }
#if DEBUG
            // for testing the dispatcher (tests/e2e/dispatcher.mjs): a call that takes `ms`, limited to `limit` ms
            case "test.hang":
            {
                int ms = (int)(Num(p, "ms") ?? 1000);
                return await calls.Run(who, method, () => { Thread.Sleep(ms); return (object?)"done"; }, limit: TimeSpan.FromMilliseconds(Num(p, "limit") ?? 2000));
            }
#endif

            default: throw new BridgeException($"unknown method '{method}'");
        }
    }

    void Require(WidgetWindow w, string permission)
    {
        if (!w.Manifest.Declares(permission))
            throw new BridgeException($"permission denied: add \"{permission}\" to permissions in widget.json");
        if (!Permissions.Has(w.Allowed, permission))
            throw new BridgeException(NotAllowedYet(permission));
    }

    /// A permission only widgets made on this PC get: declared, and not from a package (those are
    /// refused when installing); a widget copied in by hand needs the user's OK like any other.
    void RequireLocal(WidgetWindow w, string permission)
    {
        Require(w, permission);
        if (w.Manifest.Builtin) throw new BridgeException($"built-in widgets don't use \"{permission}\"");
    }

    static TimeSpan Timeout(JsonElement p, TimeSpan fallback, TimeSpan max) =>
        Num(p, "timeout") is double ms && ms > 0 ? TimeSpan.FromMilliseconds(Math.Min(ms, max.TotalMilliseconds)) : fallback;

    static void RequireBuiltin(WidgetWindow w)
    {
        if (!w.Manifest.Builtin) throw new BridgeException("only FullWidget' built-in widgets can do this");
    }

    static string NotAllowedYet(string permission) =>
        $"permission \"{permission}\" is declared but the user has not allowed it yet " +
        $"(control center → {Strings.MyWidgets} → this widget → {Strings.Allow})";

    static Uri CheckUrl(WidgetManifest m, List<string> allowed, string url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https"))
            throw new BridgeException($"invalid url '{url}' (http/https only)");
        if (Permissions.AllowsHost(allowed, u.Host)) return u;
        if (Permissions.AllowsHost(m.Permissions.Where(Permissions.IsKnown), u.Host))
            throw new BridgeException(NotAllowedYet($"network:{u.Host}"));
        throw new BridgeException($"permission denied: add \"network:{u.Host}\" to permissions in widget.json");
    }

    // 60 s: long enough that widgets starting together (or one reopened) share an answer, short
    // enough that a refresh the user asks for still sees fresh data. At most 64 answers of 1 MB.
    static readonly FetchShare Shared = new(TimeSpan.FromSeconds(60), 64, 1_000_000);

    /// Where a request really goes to the network; tests put their own here.
    internal static Func<HttpRequestMessage, Task<HttpResponseMessage>> Send = req => Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead);
    // for tests/e2e/fetch-cache.mjs: log each real request, and (to compare) turn sharing off
    static readonly bool LogFetches = Environment.GetEnvironmentVariable("FULLWIDGET_LOG_FETCH") == "1";
    static readonly bool NoShare = Environment.GetEnvironmentVariable("FULLWIDGET_NO_FETCH_SHARE") == "1";

    /// widget.fetch for a widget: only to the hosts it declared and the user allowed. Also for a
    /// widget that runs without a window of its own, on the screen a desk is arranged on
    /// (Windows/WorkshopWindow.cs), with the permissions the installed widget has.
    public static async Task<object> FetchAsync(WidgetManifest m, List<string> allowed, JsonElement p)
    {
        Uri uri = CheckUrl(m, allowed, Req(p, "url")); // always first: sharing never skips it
        string method = (Str(p, "method") ?? "GET").ToUpperInvariant();
        string? body = Str(p, "body");
        bool base64 = Str(p, "as") == "base64";
        var headers = p.TryGetProperty("headers", out var h) && h.ValueKind == JsonValueKind.Object ? h : default;

        Task<FetchResult> Load() => SendAsync(m, allowed, uri, method, body, base64, headers);
        // only a plain GET is shared: anything else may change something on the other side
        if (NoShare || method != "GET" || !string.IsNullOrEmpty(body)) return ToWire(await Load());

        // a redirect may lead to a host this widget is not allowed: every hop is checked again
        bool Allows(FetchResult r)
        {
            try { foreach (var hop in r.Hops) CheckUrl(m, allowed, hop); return true; }
            catch (BridgeException) { return false; }
        }
        return ToWire(await Shared.GetAsync(ShareKey(uri, base64, headers), Load, Allows));
    }

    /// Everything that can change the answer: the url, how the body is returned and the headers.
    static string ShareKey(Uri uri, bool base64, JsonElement headers)
    {
        var sb = new StringBuilder().Append("GET ").Append(uri.AbsoluteUri).Append(base64 ? " base64" : " text");
        if (headers.ValueKind == JsonValueKind.Object)
            foreach (var kv in headers.EnumerateObject()
                .Select(x => (Name: x.Name.ToLowerInvariant(), Value: x.Value.ValueKind == JsonValueKind.String ? x.Value.GetString() ?? "" : x.Value.ToString()))
                .OrderBy(x => x.Name, StringComparer.Ordinal).ThenBy(x => x.Value, StringComparer.Ordinal))
                sb.Append('\n').Append(kv.Name).Append(':').Append(kv.Value);
        return sb.ToString();
    }

    static object ToWire(FetchResult r) => new
    {
        url = r.Url, status = r.Status, statusText = r.StatusText, ok = r.Ok,
        headers = r.Headers, body = r.Body, encoding = r.Encoding,
    };

    static async Task<FetchResult> SendAsync(WidgetManifest m, List<string> allowed, Uri uri, string method, string? body, bool base64, JsonElement headers)
    {
        var hops = new List<string> { uri.ToString() };
        for (int hop = 0; hop < 6; hop++)
        {
            using var req = new HttpRequestMessage(new HttpMethod(method), uri);
            string? contentType = null;
            if (headers.ValueKind == JsonValueKind.Object)
                foreach (var kv in headers.EnumerateObject())
                {
                    var value = kv.Value.ValueKind == JsonValueKind.String ? kv.Value.GetString() ?? "" : kv.Value.ToString();
                    if (kv.Name.Equals("content-type", StringComparison.OrdinalIgnoreCase)) contentType = value;
                    else req.Headers.TryAddWithoutValidation(kv.Name, value);
                }
            if (body != null && method is not ("GET" or "HEAD"))
            {
                req.Content = new ByteArrayContent(Encoding.UTF8.GetBytes(body));
                req.Content.Headers.TryAddWithoutValidation("Content-Type", contentType ?? "text/plain; charset=utf-8");
            }

            if (LogFetches) Log.Info($"fetch: {method} {uri}");
            using var resp = await Send(req);
            int status = (int)resp.StatusCode;
            if (status is >= 300 and < 400 && resp.Headers.Location is { } loc)
            {
                uri = CheckUrl(m, allowed, new Uri(uri, loc).ToString());
                hops.Add(uri.ToString());
                if (status == 303 || (status is 301 or 302 && method == "POST")) { method = "GET"; body = null; }
                continue;
            }

            var bytes = await ReadLimitedAsync(resp.Content);
            var outHeaders = resp.Headers.Concat(resp.Content.Headers)
                .GroupBy(x => x.Key.ToLowerInvariant())
                .ToDictionary(g => g.Key, g => string.Join(", ", g.SelectMany(x => x.Value)));
            string text = base64 ? Convert.ToBase64String(bytes) : Decode(bytes, resp.Content.Headers.ContentType?.CharSet);
            return new FetchResult(uri.ToString(), status, resp.ReasonPhrase ?? "", resp.IsSuccessStatusCode,
                outHeaders, text, base64 ? "base64" : "text", hops.ToArray());
        }
        throw new BridgeException("too many redirects");
    }

    static async Task<byte[]> ReadLimitedAsync(HttpContent content)
    {
        await using var s = await content.ReadAsStreamAsync();
        using var ms = new MemoryStream();
        var buf = new byte[81920];
        int n;
        while ((n = await s.ReadAsync(buf)) > 0)
        {
            if (ms.Length + n > MaxFetchBytes) throw new BridgeException("response too large (8 MB limit)");
            ms.Write(buf, 0, n);
        }
        return ms.ToArray();
    }

    static string Decode(byte[] bytes, string? charset)
    {
        try { if (!string.IsNullOrEmpty(charset)) return Encoding.GetEncoding(charset.Trim('"')).GetString(bytes); }
        catch (ArgumentException) { /* unknown charset: fall back to UTF-8 */ }
        return Encoding.UTF8.GetString(bytes);
    }

    static void OpenUrl(string target)
    {
        if (!Uri.TryCreate(target, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https" or "mailto"))
            throw new BridgeException("shell.open only accepts http, https and mailto links");
        Process.Start(new ProcessStartInfo(u.AbsoluteUri) { UseShellExecute = true });
    }

    // ── param helpers ──
    static string? Str(JsonElement p, string key) =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    static double? Num(JsonElement p, string key) =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;

    static string Req(JsonElement p, string key) =>
        Str(p, key) is { Length: > 0 } s ? s : throw new BridgeException($"missing parameter '{key}'");

    static JsonElement Prop(JsonElement p, string key) =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) ? v : Json.Element<object?>(null);
}
