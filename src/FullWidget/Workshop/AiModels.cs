using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// One model a service has: whether it can be sent a picture (null: the service doesn't say), and
/// whether it costs nothing.
sealed record AiModel(string Id, string Name, bool? Vision, bool Free);

/// The models a service has, read from its own list ({address}/models, the OpenAI-compatible way),
/// so they can be picked instead of typed. OpenRouter lets anyone read its list (hundreds of models
/// from many makers, which see pictures model by model); the others want the key. Read when the
/// service, its address or its key changes and every few hours after, one list per address, kept
/// on disk so it's known at once after a restart (the key never is).
/// FULLWIDGET_TEST_AI_MODELS names a file that stands in for OpenRouter's list, for tests.
static class AiModels
{
    static readonly TimeSpan Fresh = TimeSpan.FromHours(6), Retry = TimeSpan.FromMinutes(10);
    const int MaxModels = 1000, MaxLists = 20;

    static readonly HttpClient Http = CreateHttp();
    static HttpClient CreateHttp()
    {
        var c = new HttpClient(new SocketsHttpHandler { AutomaticDecompression = DecompressionMethods.All, ConnectTimeout = TimeSpan.FromSeconds(15) })
        { Timeout = TimeSpan.FromSeconds(30), MaxResponseContentBufferSize = 16 * 1024 * 1024 };
        c.DefaultRequestHeaders.UserAgent.ParseAdd($"FullWidget/{App.Version}");
        return c;
    }

    static string? TestFile => Environment.GetEnvironmentVariable("FULLWIDGET_TEST_AI_MODELS") is { Length: > 0 } f ? f : null;
    static string Cache => Path.Combine(Paths.LocalDir, "ai-model-lists.json");

    sealed class Entry
    {
        public List<AiModel>? Models;
        public DateTime ReadAt, TriedAt; // UTC
        public bool Reading;
        public string? KeyMark;          // which key the list was read with (a hash, in memory only)
    }

    static readonly object gate = new();
    static readonly Dictionary<string, Entry> lists = new(StringComparer.OrdinalIgnoreCase);
    static bool loaded;

    static string Norm(string baseUrl) => baseUrl.Trim().TrimEnd('/');

    static Uri? Address(string baseUrl) =>
        Uri.TryCreate(Norm(baseUrl) + "/models", UriKind.Absolute, out var u) && (u.Scheme == "https" || (u.Scheme == "http" && u.IsLoopback)) ? u : null;

    /// OpenRouter: anyone can read its list, and it says model by model what each can do.
    public static bool IsOpenRouter(string baseUrl) =>
        Uri.TryCreate(baseUrl, UriKind.Absolute, out var u) && u.Scheme == "https" && u.Host.Equals("openrouter.ai", StringComparison.OrdinalIgnoreCase);

    /// Whether a list can be read at this address: OpenRouter without a key, the others with one.
    public static bool CanRead(string baseUrl, string? key) => Address(baseUrl) != null && (IsOpenRouter(baseUrl) || !string.IsNullOrWhiteSpace(key));

    /// The list as last read (from disk the first time), or null: none yet.
    public static IReadOnlyList<AiModel>? Cached(string baseUrl)
    {
        if (Address(baseUrl) == null) return null;
        lock (gate)
        {
            Load();
            return lists.TryGetValue(Norm(baseUrl), out var e) ? e.Models : null;
        }
    }

    sealed record Saved(DateTime At, List<AiModel> Models);

    static void Load()
    {
        if (loaded) return;
        loaded = true;
        try
        {
            if (!File.Exists(Cache)) return;
            var all = JsonSerializer.Deserialize<Dictionary<string, Saved>>(File.ReadAllText(Cache));
            foreach (var (url, s) in all ?? new())
                if (s?.Models is { Count: > 0 }) lists[Norm(url)] = new Entry { Models = s.Models, ReadAt = s.At };
        }
        catch (Exception ex) { Log.Warn("AI models: the kept lists can't be read: " + ex.Message); }
    }

    static void Save()
    {
        Dictionary<string, Saved> all;
        lock (gate)
            all = lists.Where(x => x.Value.Models != null).OrderByDescending(x => x.Value.ReadAt).Take(MaxLists)
                .ToDictionary(x => x.Key, x => new Saved(x.Value.ReadAt, x.Value.Models!));
        try { Json.WriteAtomic(Cache, JsonSerializer.Serialize(all)); }
        catch (Exception ex) { Log.Warn("AI models: the lists can't be kept: " + ex.Message); }
    }

    static string Mark(string? key) =>
        string.IsNullOrWhiteSpace(key) ? "" : Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(key.Trim())))[..16];

    /// Reads the list again when it's old or missing, or the key changed; true when it changed. One
    /// read at a time per address, and a failed read waits a while before the next (unless the key changed).
    public static async Task<bool> RefreshAsync(string baseUrl, string? key)
    {
        if (!CanRead(baseUrl, key) || Address(baseUrl) is not { } address) return false;
        bool open = IsOpenRouter(baseUrl);
        string url = Norm(baseUrl), mark = open ? "" : Mark(key);
        Entry e;
        lock (gate)
        {
            Load();
            if (!lists.TryGetValue(url, out e!)) lists[url] = e = new Entry();
            var now = DateTime.UtcNow;
            bool newKey = e.KeyMark != mark;
            if (e.Reading || (!newKey && ((e.Models != null && now - e.ReadAt < Fresh) || now - e.TriedAt < Retry))) return false;
            e.Reading = true;
            e.TriedAt = now;
            e.KeyMark = mark;
        }
        string who = open ? "OpenRouter" : address.Host;
        try
        {
            string json;
            if (open && TestFile is { } f) json = await File.ReadAllTextAsync(f);
            else
            {
                using var req = new HttpRequestMessage(HttpMethod.Get, address);
                if (!open)
                {
                    req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key!.Trim());
                    // Claude's own list wants its own headers
                    if (address.Host.Equals("api.anthropic.com", StringComparison.OrdinalIgnoreCase))
                    {
                        req.Headers.Add("x-api-key", key.Trim());
                        req.Headers.Add("anthropic-version", "2023-06-01");
                    }
                }
                using var resp = await Http.SendAsync(req);
                if (!resp.IsSuccessStatusCode) { Log.Warn($"AI models: {who}'s list: {(int)resp.StatusCode}"); return false; }
                json = await resp.Content.ReadAsStringAsync();
            }
            var list = Parse(json);
            if (list.Count == 0) { Log.Warn($"AI models: {who}'s list had no models"); return false; }
            bool changed;
            lock (gate)
            {
                changed = e.Models == null || !e.Models.SequenceEqual(list);
                e.Models = list;
                e.ReadAt = DateTime.UtcNow;
            }
            Save();
            Log.Info($"AI models: {who} has {list.Count} models");
            return changed;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or IOException or JsonException or InvalidOperationException)
        {
            Log.Warn($"AI models: {who}'s list can't be read: " + ex.Message);
            return false;
        }
        finally { lock (gate) e.Reading = false; }
    }

    /// An OpenAI-compatible /models: { "data": [ { "id", … }, … ] }; Claude's adds "display_name";
    /// OpenRouter's adds "name", "architecture": { "input_modalities", "output_modalities" } and
    /// "pricing": { "prompt", "completion" }. Gemini's ids start with "models/", which isn't part
    /// of the name to send. Models that don't write text, and the ":batch" ones (not for a
    /// conversation), are left out; so are the ones whose names say they make pictures, speech or
    /// embeddings, where the service doesn't say what they do.
    public static List<AiModel> Parse(string json)
    {
        var list = new List<AiModel>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        JsonElement data = root.ValueKind == JsonValueKind.Array ? root
            : root.ValueKind == JsonValueKind.Object && root.TryGetProperty("data", out var d) && d.ValueKind == JsonValueKind.Array ? d
            : root.ValueKind == JsonValueKind.Object && root.TryGetProperty("models", out var ms) && ms.ValueKind == JsonValueKind.Array ? ms
            : default;
        if (data.ValueKind != JsonValueKind.Array) return list;
        foreach (var m in data.EnumerateArray())
        {
            if (m.ValueKind != JsonValueKind.Object || (Str(m, "id") ?? Str(m, "name")) is not { Length: > 0 } raw) continue;
            string id = raw.StartsWith("models/", StringComparison.Ordinal) ? raw[7..] : raw;
            if (id.Length is 0 or > 120 || id.EndsWith(":batch", StringComparison.Ordinal) || !seen.Add(id)) continue;
            JsonElement arch = m.TryGetProperty("architecture", out var a) && a.ValueKind == JsonValueKind.Object ? a : default;
            bool known = arch.ValueKind == JsonValueKind.Object;
            if (known && Has(arch, "output_modalities") is false) continue;
            if (!known && NotForChat(id)) continue;
            bool? vision = known ? Has(arch, "input_modalities", "image") == true : null;
            bool free = m.TryGetProperty("pricing", out var p) && p.ValueKind == JsonValueKind.Object && Zero(p, "prompt") && Zero(p, "completion");
            string name = (Str(m, "display_name") ?? Str(m, "name")) is { Length: > 0 } n && n != raw ? (n.Length > 100 ? n[..100] : n) : id;
            list.Add(new AiModel(id, name, vision, free));
            if (list.Count >= MaxModels) break;
        }
        return list;
    }

    static readonly string[] NotChat = { "embed", "tts", "whisper", "transcribe", "dall-e", "imagen", "veo", "moderation", "rerank", "aqa", "image-generation", "-audio", "speech", "sora" };
    static bool NotForChat(string id) => NotChat.Any(w => id.Contains(w, StringComparison.OrdinalIgnoreCase));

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
        if (model.StartsWith("models/", StringComparison.Ordinal)) model = model[7..];
        return list.FirstOrDefault(m => m.Id == model)
            ?? (model.LastIndexOf(':') is var c and > 0 ? list.FirstOrDefault(m => m.Id == model[..c]) : null);
    }

    /// Whether a picture can go with the question: by the service's list where it says (OpenRouter;
    /// a model not on it: no), else by what's known of the service.
    public static bool CanSee(AiProvider p, string baseUrl, string model)
    {
        if (Cached(baseUrl) is not { } list) return p.Vision;
        var m = Find(list, model);
        return m?.Vision ?? (IsOpenRouter(baseUrl) ? false : p.Vision);
    }
}
