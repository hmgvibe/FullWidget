using System.Net;
using System.Text.Json;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// One model a service has: whether it can be sent a picture, and whether it costs nothing.
sealed record AiModel(string Id, string Name, bool Vision, bool Free);

/// The models a service has, for the services that let anyone read the list (OpenRouter: hundreds
/// of models from many makers, which see pictures model by model). Read when the service is
/// chosen and every few hours after, kept on disk so it's known at once after a restart.
/// FULLWIDGET_TEST_AI_MODELS names a file that stands in for OpenRouter's list, for tests.
static class AiModels
{
    const string OpenRouterList = "https://openrouter.ai/api/v1/models";
    static readonly TimeSpan Fresh = TimeSpan.FromHours(6), Retry = TimeSpan.FromMinutes(10);
    const int MaxModels = 1000;

    static readonly HttpClient Http = CreateHttp();
    static HttpClient CreateHttp()
    {
        var c = new HttpClient(new SocketsHttpHandler { AutomaticDecompression = DecompressionMethods.All, ConnectTimeout = TimeSpan.FromSeconds(15) })
        { Timeout = TimeSpan.FromSeconds(30), MaxResponseContentBufferSize = 16 * 1024 * 1024 };
        c.DefaultRequestHeaders.UserAgent.ParseAdd($"FullWidget/{App.Version}");
        return c;
    }

    static string? TestFile => Environment.GetEnvironmentVariable("FULLWIDGET_TEST_AI_MODELS") is { Length: > 0 } f ? f : null;
    static string Cache => Path.Combine(Paths.LocalDir, "ai-models.json");

    static readonly object gate = new();
    static List<AiModel>? models;     // OpenRouter's, the last read
    static DateTime readAt, triedAt;  // UTC
    static bool loaded, reading;

    /// Whether a service at this address has a list FullWidget reads: OpenRouter's own host only.
    public static bool HasList(string baseUrl) =>
        Uri.TryCreate(baseUrl, UriKind.Absolute, out var u) && u.Scheme == "https" && u.Host.Equals("openrouter.ai", StringComparison.OrdinalIgnoreCase);

    /// The list as last read (from disk the first time), or null: none yet, or not a service with one.
    public static IReadOnlyList<AiModel>? Cached(string baseUrl)
    {
        if (!HasList(baseUrl)) return null;
        lock (gate)
        {
            if (!loaded)
            {
                loaded = true;
                try
                {
                    if (File.Exists(Cache))
                    {
                        var c = JsonSerializer.Deserialize<Saved>(File.ReadAllText(Cache));
                        if (c?.Models is { Count: > 0 }) { models = c.Models; readAt = c.At; }
                    }
                }
                catch (Exception ex) { Log.Warn("AI models: the cached list can't be read: " + ex.Message); }
            }
            return models;
        }
    }

    sealed record Saved(DateTime At, List<AiModel> Models);

    /// Reads the list again when it's old (or missing); true when it changed. One read at a time,
    /// and a failed read waits a while before the next.
    public static async Task<bool> RefreshAsync(string baseUrl)
    {
        if (!HasList(baseUrl)) return false;
        Cached(baseUrl);
        lock (gate)
        {
            var now = DateTime.UtcNow;
            if (reading || (models != null && now - readAt < Fresh) || now - triedAt < Retry) return false;
            reading = true;
            triedAt = now;
        }
        try
        {
            string json = TestFile is { } f ? await File.ReadAllTextAsync(f) : await Http.GetStringAsync(OpenRouterList);
            var list = Parse(json);
            if (list.Count == 0) { Log.Warn("AI models: OpenRouter's list had no models"); return false; }
            lock (gate) { models = list; readAt = DateTime.UtcNow; }
            try { Json.WriteAtomic(Cache, JsonSerializer.Serialize(new Saved(readAt, list))); }
            catch (Exception ex) { Log.Warn("AI models: the list can't be kept: " + ex.Message); }
            Log.Info($"AI models: OpenRouter has {list.Count} models");
            return true;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException or JsonException)
        {
            Log.Warn("AI models: OpenRouter's list can't be read: " + ex.Message);
            return false;
        }
        finally { lock (gate) reading = false; }
    }

    /// OpenRouter's /models: { "data": [ { "id", "name", "architecture": { "input_modalities",
    /// "output_modalities" }, "pricing": { "prompt", "completion" } }, … ] }. Models that don't
    /// write text, and the ":batch" ones (not for a conversation), are left out.
    public static List<AiModel> Parse(string json)
    {
        var list = new List<AiModel>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("data", out var data) || data.ValueKind != JsonValueKind.Array) return list;
        foreach (var m in data.EnumerateArray())
        {
            if (m.ValueKind != JsonValueKind.Object || Str(m, "id") is not { Length: > 0 and <= 120 } id || id.EndsWith(":batch", StringComparison.Ordinal) || !seen.Add(id)) continue;
            JsonElement arch = m.TryGetProperty("architecture", out var a) && a.ValueKind == JsonValueKind.Object ? a : default;
            if (arch.ValueKind == JsonValueKind.Object && Has(arch, "output_modalities") is false) continue;
            bool vision = arch.ValueKind == JsonValueKind.Object && Has(arch, "input_modalities", "image") == true;
            bool free = m.TryGetProperty("pricing", out var p) && p.ValueKind == JsonValueKind.Object && Zero(p, "prompt") && Zero(p, "completion");
            string name = Str(m, "name") is { Length: > 0 } n ? (n.Length > 100 ? n[..100] : n) : id;
            list.Add(new AiModel(id, name, vision, free));
            if (list.Count >= MaxModels) break;
        }
        return list;
    }

    static string? Str(JsonElement o, string k) => o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    /// Whether the array k holds "image" (or, with no value, "text"); null when there's no array.
    static bool? Has(JsonElement o, string k, string value = "text") =>
        o.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.Array
            ? v.EnumerateArray().Any(x => x.ValueKind == JsonValueKind.String && x.GetString() == value) : null;

    static bool Zero(JsonElement o, string k) =>
        Str(o, k) is { } s && decimal.TryParse(s, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var d) && d == 0;

    /// The model by its name; "anthropic/claude-sonnet-5.5:nitro" (a way to route it) is the model before the colon.
    public static AiModel? Find(IReadOnlyList<AiModel> list, string model)
    {
        model = model.Trim();
        return list.FirstOrDefault(m => m.Id == model)
            ?? (model.LastIndexOf(':') is var c and > 0 ? list.FirstOrDefault(m => m.Id == model[..c]) : null);
    }

    /// Whether a picture can go with the question: by the service's list when it has one (a model
    /// not on it: no), else by what's known of the service.
    public static bool CanSee(AiProvider p, string baseUrl, string model) =>
        Cached(baseUrl) is { } list ? Find(list, model)?.Vision == true : p.Vision;
}
