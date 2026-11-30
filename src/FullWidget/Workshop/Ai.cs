using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// An AI service the workshop can talk to: all speak OpenAI's chat completions API (most of
/// them natively, Claude and Gemini through their OpenAI-compatible endpoints). Vision: whether
/// its models can see; for one with a list of its models (AiModels), the list says model by model.
sealed record AiProvider(string Id, string Name, string BaseUrl, string Model, string[] Models, bool Vision, string? KeyPage);

static class AiProviders
{
    /// What FullWidget knows of itself. The market's index.json can bring newer addresses and
    /// models ("ai": { "providers": [...] }), so a model changing doesn't wait for an update.
    public static readonly AiProvider[] Builtin =
    {
        new("deepseek", "DeepSeek", "https://api.deepseek.com/v1", "deepseek-chat", new[] { "deepseek-chat", "deepseek-reasoner" }, false, "https://platform.deepseek.com/api_keys"),
        new("qwen", "通義千問（阿里雲百煉）", "https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-plus", new[] { "qwen-plus", "qwen-max", "qwen-turbo", "qwen-vl-max" }, false, "https://bailian.console.aliyun.com/"),
        new("kimi", "Kimi（月之暗面）", "https://api.moonshot.cn/v1", "kimi-latest", new[] { "kimi-latest", "moonshot-v1-32k" }, false, "https://platform.moonshot.cn/console/api-keys"),
        new("glm", "智譜 GLM", "https://open.bigmodel.cn/api/paas/v4", "glm-4.5", new[] { "glm-4.5", "glm-4.5-air", "glm-4-flash" }, false, "https://open.bigmodel.cn/usercenter/apikeys"),
        new("openai", "OpenAI", "https://api.openai.com/v1", "gpt-4.1", new[] { "gpt-4.1", "gpt-4.1-mini" }, true, "https://platform.openai.com/api-keys"),
        new("claude", "Claude", "https://api.anthropic.com/v1", "claude-sonnet-5-5", new[] { "claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5" }, true, "https://console.anthropic.com/settings/keys"),
        new("gemini", "Gemini", "https://generativelanguage.googleapis.com/v1beta/openai", "gemini-2.5-flash", new[] { "gemini-2.5-flash", "gemini-2.5-pro" }, true, "https://aistudio.google.com/apikey"),
        // one key for models from many makers; which can see is read from its list (AiModels.cs)
        new("openrouter", "OpenRouter", "https://openrouter.ai/api/v1", "anthropic/claude-sonnet-5.5",
            new[] { "anthropic/claude-sonnet-5.5", "openai/gpt-6.2-sol", "google/gemini-3.8-flash", "deepseek/deepseek-v4.1-flash", "qwen/qwen3.8-flash" }, true, "https://openrouter.ai/settings/keys"),
        new("custom", "", "", "", Array.Empty<string>(), false, null),
    };

    /// The market's list over FullWidget's own, by id; an entry from the market needs an https address.
    public static List<AiProvider> Merge(JsonElement? market)
    {
        var all = Builtin.ToDictionary(p => p.Id);
        if (market is { ValueKind: JsonValueKind.Array } list)
            foreach (var x in list.EnumerateArray())
            {
                string? S(string k) => x.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
                var id = S("id");
                var url = S("baseUrl");
                if (id is not { Length: > 0 and < 32 } || id == "custom" || url == null || !Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != "https") continue;
                var models = x.TryGetProperty("models", out var ms) && ms.ValueKind == JsonValueKind.Array
                    ? ms.EnumerateArray().Where(m => m.ValueKind == JsonValueKind.String).Select(m => m.GetString()!).Take(20).ToArray() : Array.Empty<string>();
                all[id] = new AiProvider(id, Text.Pick(x.TryGetProperty("name", out var n) ? n : null, id), url.TrimEnd('/'), S("model") ?? models.FirstOrDefault() ?? "",
                    models, x.TryGetProperty("vision", out var vi) && vi.ValueKind == JsonValueKind.True, S("keyPage") is { } kp && kp.StartsWith("https://") ? kp : null);
            }
        return all.Values.OrderBy(p => p.Id == "custom").ThenBy(p => Place(p.Id)).ToList();
    }

    static int Place(string id)
    {
        int i = Array.FindIndex(Builtin, b => b.Id == id);
        return i < 0 ? 99 : i;
    }
}

/// One message to the AI: text, and a picture when the model can see.
sealed record AiMessage(string Role, string Text, byte[]? Png = null);

/// What came back: the text, and the tokens used when the service said.
sealed record AiAnswer(string Text, int? Tokens);

/// Talks to the chosen service, from FullWidget's own process (through the system's proxy): the
/// key never reaches a page. Answers stream in as they are written.
static class AiClient
{
    static readonly HttpClient Http = new(new SocketsHttpHandler
    {
        AutomaticDecompression = DecompressionMethods.All,
        ConnectTimeout = TimeSpan.FromSeconds(20),
        PooledConnectionIdleTimeout = TimeSpan.FromSeconds(30),
    })
    { Timeout = Timeout.InfiniteTimeSpan };

    public sealed class AiException(string message) : Exception(message);

    /// An answer longer than this is a service gone wrong: a widget's files are far smaller.
    public const int MaxChars = 2_000_000;

    /// For tests: a fake service on this PC may use plain http.
    static bool Allowed(Uri u) => u.Scheme == "https" || (u.Scheme == "http" && u.IsLoopback);

    public static async Task<AiAnswer> ChatAsync(string baseUrl, string model, string key, IReadOnlyList<AiMessage> messages,
        Action<string>? delta, CancellationToken ct, bool stream = true, int? maxTokens = null)
    {
        try { return await AskAsync(baseUrl, model, key, messages, delta, ct, stream, maxTokens); }
        // a service may say back what it was sent: the key never goes into a message
        catch (AiException ex) when (key.Trim().Length >= 6 && ex.Message.Contains(key.Trim(), StringComparison.Ordinal))
        {
            throw new AiException(ex.Message.Replace(key.Trim(), "••••••"));
        }
    }

    static async Task<AiAnswer> AskAsync(string baseUrl, string model, string key, IReadOnlyList<AiMessage> messages,
        Action<string>? delta, CancellationToken ct, bool stream, int? maxTokens)
    {
        if (!Uri.TryCreate(baseUrl.TrimEnd('/') + "/chat/completions", UriKind.Absolute, out var url) || !Allowed(url))
            throw new AiException(Shell.Strings.AiBadAddress);
        if (string.IsNullOrWhiteSpace(model)) throw new AiException(Shell.Strings.AiNoModel);
        bool usage = true;
        for (int attempt = 0; ; attempt++)
        {
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timeout.CancelAfter(TimeSpan.FromMinutes(6));
            using var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = new StringContent(Body(model, messages, stream, usage, maxTokens), Encoding.UTF8, "application/json") };
            req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);
            req.Headers.UserAgent.ParseAdd($"FullWidget/{App.Version}");
            HttpResponseMessage resp;
            try { resp = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, timeout.Token); }
            catch (HttpRequestException ex) { throw new AiException(string.Format(Shell.Strings.AiUnreachable, ex.Message)); }
            catch (TaskCanceledException) when (!ct.IsCancellationRequested) { throw new AiException(Shell.Strings.AiTimeout); }
            using (resp)
            {
                if (!resp.IsSuccessStatusCode)
                {
                    string body = await ReadLimitedAsync(resp, 64 * 1024, timeout.Token);
                    // some services don't take stream_options: once more without it
                    if (usage && attempt == 0 && (int)resp.StatusCode == 400 && body.Contains("stream_options", StringComparison.OrdinalIgnoreCase)) { usage = false; continue; }
                    throw new AiException(Problem((int)resp.StatusCode, body));
                }
                try
                {
                    return stream && resp.Content.Headers.ContentType?.MediaType == "text/event-stream"
                        ? await ReadStreamAsync(resp, delta, timeout.Token)
                        : ReadWhole(await ReadLimitedAsync(resp, MaxChars, timeout.Token, tooLong: true), delta);
                }
                catch (TaskCanceledException) when (!ct.IsCancellationRequested) { throw new AiException(Shell.Strings.AiTimeout); }
                catch (IOException ex) { throw new AiException(string.Format(Shell.Strings.AiUnreachable, ex.Message)); }
            }
        }
    }

    static string Body(string model, IReadOnlyList<AiMessage> messages, bool stream, bool usage, int? maxTokens)
    {
        var msgs = messages.Select(m => m.Png == null
            ? (object)new { role = m.Role, content = m.Text }
            : new { role = m.Role, content = new object[] { new { type = "text", text = m.Text }, new { type = "image_url", image_url = new { url = "data:image/png;base64," + Convert.ToBase64String(m.Png) } } } }).ToList();
        var body = new Dictionary<string, object?> { ["model"] = model, ["messages"] = msgs, ["stream"] = stream };
        if (stream && usage) body["stream_options"] = new { include_usage = true };
        if (maxTokens != null) body["max_tokens"] = maxTokens;
        return JsonSerializer.Serialize(body);
    }

    /// The body, up to max characters: the rest is cut off (an error's text), or it's too long (an answer).
    static async Task<string> ReadLimitedAsync(HttpResponseMessage resp, int max, CancellationToken ct, bool tooLong = false)
    {
        using var reader = new StreamReader(await resp.Content.ReadAsStreamAsync(ct), Encoding.UTF8);
        var buf = new char[16384];
        var sb = new StringBuilder();
        int n;
        while ((n = await reader.ReadAsync(buf.AsMemory(), ct)) > 0)
        {
            sb.Append(buf, 0, n);
            if (sb.Length > max)
            {
                if (tooLong) throw new AiException(Shell.Strings.AiTooLong);
                sb.Length = max;
                break;
            }
        }
        return sb.ToString();
    }

    /// Server-sent events: "data: {…}" lines, each with a piece of the answer, then "data: [DONE]".
    static async Task<AiAnswer> ReadStreamAsync(HttpResponseMessage resp, Action<string>? delta, CancellationToken ct)
    {
        var text = new StringBuilder();
        int? tokens = null;
        using var reader = new StreamReader(await resp.Content.ReadAsStreamAsync(ct), Encoding.UTF8);
        while (await reader.ReadLineAsync(ct) is { } line)
        {
            if (!line.StartsWith("data:", StringComparison.Ordinal)) continue;
            var data = line[5..].Trim();
            if (data == "[DONE]") break;
            if (data.Length == 0) continue;
            JsonElement j;
            try { j = JsonDocument.Parse(data).RootElement; }
            catch (JsonException) { continue; }
            if (j.TryGetProperty("error", out var err)) throw new AiException(Problem(0, err.ToString()));
            if (j.TryGetProperty("choices", out var ch) && ch.ValueKind == JsonValueKind.Array && ch.GetArrayLength() > 0
                && ch[0].TryGetProperty("delta", out var d) && d.TryGetProperty("content", out var c) && c.ValueKind == JsonValueKind.String)
            {
                var piece = c.GetString() ?? "";
                text.Append(piece);
                if (text.Length > MaxChars) throw new AiException(Shell.Strings.AiTooLong);
                if (piece.Length > 0) delta?.Invoke(piece);
            }
            if (UsageOf(j) is int u) tokens = u;
        }
        return new AiAnswer(text.ToString(), tokens);
    }

    static AiAnswer ReadWhole(string body, Action<string>? delta)
    {
        try
        {
            var j = JsonDocument.Parse(body).RootElement;
            var text = j.GetProperty("choices")[0].GetProperty("message").GetProperty("content").GetString() ?? "";
            delta?.Invoke(text);
            return new AiAnswer(text, UsageOf(j));
        }
        catch (Exception ex) when (ex is JsonException or KeyNotFoundException or InvalidOperationException or IndexOutOfRangeException)
        {
            throw new AiException(Shell.Strings.AiOddAnswer);
        }
    }

    static int? UsageOf(JsonElement j) =>
        j.TryGetProperty("usage", out var u) && u.ValueKind == JsonValueKind.Object && u.TryGetProperty("total_tokens", out var t) && t.TryGetInt32(out var n) ? n : null;

    /// What went wrong, in words, with the service's own message (never the key).
    static string Problem(int status, string body)
    {
        string said = "";
        try
        {
            var j = JsonDocument.Parse(body).RootElement;
            var e = j.TryGetProperty("error", out var x) ? x : j;
            said = e.ValueKind == JsonValueKind.Object && e.TryGetProperty("message", out var m) ? m.GetString() ?? "" : e.ValueKind == JsonValueKind.String ? e.GetString() ?? "" : "";
        }
        catch (JsonException) { said = body.Length > 160 ? body[..160] : body; }
        said = said.ReplaceLineEndings(" ").Trim();
        if (said.Length > 200) said = said[..200] + "…";
        string what = status switch
        {
            401 or 403 => Shell.Strings.AiBadKey,
            404 => Shell.Strings.AiNotFound,
            402 or 429 => Shell.Strings.AiLimit,
            >= 500 => Shell.Strings.AiServer,
            _ => Shell.Strings.AiFailed,
        };
        string inner = said.Length > 0 ? (status > 0 ? status + " " : "") + said : status > 0 ? status.ToString() : "";
        return inner.Length == 0 ? what : Shell.Strings.Lang == "en" ? $"{what} ({inner})" : $"{what}（{inner}）";
    }
}
