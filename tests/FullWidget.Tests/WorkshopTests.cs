using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using FullWidget.Workshop;
using Xunit;

namespace FullWidget.Tests;

/// The AI workshop's own logic (Workshop/): reading answers, the property panel's CSS edits,
/// drafts and their versions, keys, talking to a service, the market's rules, prompts.
public class WorkshopTests
{
    static void UseSource() =>
        Environment.SetEnvironmentVariable("FULLWIDGET_DEV_ROOT", Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../..")));

    // ───────────────────────── answers (Replies) ─────────────────────────

    [Fact]
    public void Answers_FilesNamedThreeWays()
    {
        var r = Replies.Parse("""
            好的，這是組件：

            ```json widget.json
            { "id": "my.a" }
            ```

            ### style.css
            ```css
            body { color: red; }
            ```

            ```js
            // main.js
            console.log(1);
            ```

            ```js ../../evil.js
            alert(1);
            ```
            寫好了。
            """);
        Assert.Equal(new[] { "main.js", "style.css", "widget.json" }, r.Files.Keys.Order());
        Assert.Equal("{ \"id\": \"my.a\" }\n", r.Files["widget.json"]);
        Assert.Contains("寫好了", r.Prose);
        Assert.Contains("好的", r.Prose);
        Assert.DoesNotContain("console.log", r.Prose);
    }

    [Fact]
    public void Answers_SearchReplaceBlocks()
    {
        var r = Replies.Parse("""
            兩處：

            main.js
            <<<<<<< SEARCH
            let a = 1;
            =======
            let a = 2;
            >>>>>>> REPLACE
            <<<<<<< SEARCH
            let b = 1;
            =======
            let b = 2;
            >>>>>>> REPLACE

            ```css style.css
            <<<<<<< SEARCH
            .x { color: red; }
            =======
            .x { color: blue; }
            >>>>>>> REPLACE
            ```
            """);
        Assert.Empty(r.Files);
        Assert.Equal(3, r.Edits.Count);
        Assert.Equal(new[] { "main.js", "main.js", "style.css" }, r.Edits.Select(e => e.Path));
        Assert.Equal("let b = 2;", r.Edits[1].Replace);
    }

    [Fact]
    public void Answers_Apply_ExactLooseNewAndMissing()
    {
        var now = new Dictionary<string, string> { ["main.js"] = "function a() {\r\n    return 1;\r\n}\r\n", ["style.css"] = ".x { color: red; }\n" };
        var (files, problems) = Replies.Apply(now, new[]
        {
            new Replies.Edit("main.js", "function a() {\n  return 1;\n}", "function a() {\n  return 2;\n}"), // other indentation, CRLF in the file
            new Replies.Edit("style.css", ".x { color: red; }", ".x { color: blue; }"),
            new Replies.Edit("extra.js", "", "export const x = 1;"),                                      // a new file
            new Replies.Edit("style.css", ".nope {}", ".y {}"),                                           // not there
            new Replies.Edit("gone.js", "x", "y"),                                                        // no such file
        });
        Assert.Equal("function a() {\n  return 2;\n}\n", files["main.js"]);
        Assert.Equal(".x { color: blue; }\n", files["style.css"]);
        Assert.Equal("export const x = 1;\n", files["extra.js"]);
        Assert.Equal(2, problems.Count);
        Assert.Contains(problems, p => p.StartsWith("style.css: couldn't find") && p.Contains(".nope"));
        Assert.Contains(problems, p => p.StartsWith("gone.js"));
    }

    [Theory]
    [InlineData("main.js", "main.js")]
    [InlineData("./css/a.css", "css/a.css")]
    [InlineData("\\img\\icon.svg", "img/icon.svg")]
    [InlineData("../main.js", null)]
    [InlineData("a/../../main.js", null)]
    [InlineData("C:/Windows/x.js", null)]
    [InlineData("run.exe", null)]
    [InlineData("photo.png", null)]
    public void SafePaths(string path, string? safe) => Assert.Equal(safe, Draft.SafePath(path));

    // ───────────────────────── the property panel (CssEdit) ─────────────────────────

    const string Css = """
        body {
          display: flex;
          gap: 6px;
        }

        .count {
          font-size: 2.4rem;
          content: "}";
        }

        @media (max-width: 200px) {
          .count { font-size: 1rem; }
        }
        """;

    [Fact]
    public void Css_ChangesTheWidgetsOwnRule()
    {
        var css = CssEdit.Set(Css, ".count", "font-size", "3rem");
        Assert.Contains(".count {\n  font-size: 3rem;\n  content: \"}\";\n}", css.Replace("\r\n", "\n"));
        Assert.Contains(".count { font-size: 1rem; }", css); // the @media rule stays
        css = CssEdit.Set(css, ".count", "color", "var(--w-accent)");
        Assert.Contains("  content: \"}\";\n  color: var(--w-accent);\n}", css.Replace("\r\n", "\n"));
        Assert.Equal("var(--w-accent)", CssEdit.Read(css, ".count")["color"]);
        css = CssEdit.Set(css, ".count", "font-size", null);
        Assert.DoesNotContain("3rem", css);
        Assert.DoesNotContain(CssEdit.Section, css);
    }

    [Fact]
    public void Css_NewSelectorsGoInOneSectionAtTheEnd()
    {
        var css = CssEdit.Set(Css, ".w-label", "letter-spacing", "0.1em");
        css = CssEdit.Set(css, "#add", "border-radius", "12px", important: true);
        css = CssEdit.Set(css, ".w-label", "opacity", "0.8");
        Assert.Equal(1, css.Split(CssEdit.Section).Length - 1);
        Assert.Contains("#add {\n  border-radius: 12px !important;\n}", css);
        Assert.Equal(new Dictionary<string, string> { ["letter-spacing"] = "0.1em", ["opacity"] = "0.8" }, CssEdit.Read(css, ".w-label"));
        Assert.StartsWith(Css.TrimEnd(), css);
    }

    [Fact]
    public void Css_RefusesWhatIsntAProperty()
    {
        Assert.Throws<ArgumentException>(() => CssEdit.Set(Css, ".count", "color; } body { x", "red"));
        var css = CssEdit.Set(Css, ".count", "color", "red; } body { display: none");
        Assert.Equal("red  body  display: none", CssEdit.Read(css, ".count")["color"]); // braces and semicolons are dropped
        Assert.DoesNotContain("display: none;\n}", CssEdit.Read(css, "body").GetValueOrDefault("display") ?? "");
    }

    [Fact]
    public void Css_TheFileToWriteAndItsLink()
    {
        using var t = new TempData();
        t.Write("w/index.html", "<html><head><link rel=\"stylesheet\" href=\"https://x.com/a.css\"><link rel=stylesheet href=\"css/main.css?v=2\"></head></html>");
        Assert.Equal("css/main.css", CssEdit.Target(Path.Combine(t.Dir, "w"), "index.html", out bool linked));
        Assert.True(linked);
        t.Write("v/index.html", "<html><head><title>x</title></head><body></body></html>");
        Assert.Equal("style.css", CssEdit.Target(Path.Combine(t.Dir, "v"), "index.html", out linked));
        Assert.False(linked);
        Assert.Contains("  <link rel=\"stylesheet\" href=\"style.css\">\n</head>", CssEdit.Link("<head><title>x</title>\n</head>", "style.css"));
    }

    // ───────────────────────── drafts and versions ─────────────────────────

    [Fact]
    public void Drafts_IdsFromNames()
    {
        using var t = new TempData();
        Assert.Equal("my.water-reminder", Draft.FreeWidgetId("Water Reminder!", _ => false));
        Assert.Equal("my.widget", Draft.FreeWidgetId("喝水提醒", _ => false));
        Assert.Equal("my.widget-3", Draft.FreeWidgetId("喝水提醒", id => id is "my.widget" or "my.widget-2"));
    }

    [Fact]
    public void Drafts_VersionsUndoRedoAndBranching()
    {
        using var t = new TempData();
        UseSource();
        var d = Draft.Create("Water", "my.water");
        var json = File.ReadAllText(Path.Combine(d.WidgetDir, "widget.json"));
        Assert.Contains("\"id\": \"my.water\"", json);
        Assert.Contains("\"name\": \"Water\"", json);
        Assert.Equal(1, d.Current);
        Assert.Equal("start", d.Versions.Single().Kind);
        Assert.True(d.FromTemplate);

        // a reply's widget.json keeps the draft's id
        d.Write(new Dictionary<string, string> { ["widget.json"] = json.Replace("\"my.water\"", "\"someone.else\""), ["main.js"] = "// two\n" }, "ai", "two");
        Assert.Contains("\"id\": \"my.water\"", File.ReadAllText(Path.Combine(d.WidgetDir, "widget.json")));
        d.Write(new Dictionary<string, string> { ["main.js"] = "// three\n" }, "edit", null);
        Assert.Equal(3, d.Current);
        string Main() => File.ReadAllText(Path.Combine(d.WidgetDir, "main.js"));

        d.Undo();
        Assert.Equal("// two\n", Main());
        Assert.True(d.CanRedo);
        d.Redo();
        Assert.Equal("// three\n", Main());
        d.Restore(1);
        Assert.DoesNotContain("// two", Main());

        // a change after going back: the later versions go
        d.Write(new Dictionary<string, string> { ["main.js"] = "// four\n" }, "paste", null);
        Assert.Equal(new[] { 1, 2 }, d.Versions.Select(v => v.N));
        Assert.Equal(new[] { "start", "paste" }, d.Versions.Select(v => v.Kind));
        Assert.False(d.CanRedo);
        Assert.False(File.Exists(Path.Combine(d.Dir, "history", "3.zip")));

        // it reads back as it was left
        var again = Draft.Load(d.Id)!;
        Assert.Equal(2, again.Current);
        Assert.Equal("Water", again.Name);
        again.Extract(1, Path.Combine(t.Dir, "v1"));
        Assert.True(File.Exists(Path.Combine(t.Dir, "v1", "index.html")));
        Assert.Single(Draft.All());
        Assert.Null(Draft.Load("../x"));

        Assert.Throws<Draft.DraftException>(() => d.Write(new Dictionary<string, string> { ["../x.js"] = "" }, "ai", null));
    }

    [Fact]
    public void Drafts_TheConversation()
    {
        using var t = new TempData();
        UseSource();
        var d = Draft.Create("Chat", "my.chat");
        d.AddChat(new ChatMessage { Role = "user", Text = "大一點" });
        d.AddChat(new ChatMessage { Role = "ai", Text = "好", Version = 2, Tokens = 300 });
        var chat = Draft.Load(d.Id)!.Chat();
        Assert.Equal(new[] { "user", "ai" }, chat.Select(c => c.Role));
        Assert.Equal(300, chat[1].Tokens);
    }

    // ───────────────────────── keys ─────────────────────────

    [Fact]
    public void Keys_EncryptedForThisUserAndNeverPlain()
    {
        using var t = new TempData();
        const string key = "sk-unit-test-0042-fake";
        const string at = "https://api.deepseek.com/v1";
        Assert.False(AiKeys.Has("deepseek", at));
        AiKeys.Set("deepseek", at, "  " + key + "  ");
        Assert.True(AiKeys.Has("deepseek", at));
        Assert.Equal(key, AiKeys.Get("deepseek", at));
        var file = Directory.EnumerateFiles(t.Dir, "ai-keys.json", SearchOption.AllDirectories).Single();
        var bytes = File.ReadAllBytes(file);
        Assert.DoesNotContain(key, Encoding.UTF8.GetString(bytes));
        Assert.DoesNotContain(key, Encoding.Unicode.GetString(bytes));
        Assert.DoesNotContain("deepseek.com", Encoding.UTF8.GetString(bytes)); // the address is sealed in with it
        AiKeys.Set("deepseek", at, "");
        Assert.False(AiKeys.Has("deepseek", at));
        Assert.Null(AiKeys.Get("deepseek", at));
        Assert.Throws<ArgumentException>(() => AiKeys.Set("custom", "", key)); // no address, no key
    }

    [Fact]
    public void Keys_StayWithTheAddressTheyWereGivenFor()
    {
        using var t = new TempData();
        AiKeys.Set("deepseek", "https://api.deepseek.com/v1", "sk-a");
        Assert.Equal("sk-a", AiKeys.Get("deepseek", "https://API.deepseek.com/v2/")); // same host, another path
        Assert.Null(AiKeys.Get("deepseek", "https://api.deepseek.evil.example/v1"));   // the market's list changed it
        Assert.Null(AiKeys.Get("deepseek", "https://api.deepseek.com:8443/v1"));       // another port is another place
        Assert.Null(AiKeys.Get("deepseek", "not an address"));
        Assert.Equal("api.deepseek.com", AiKeys.HostFor("deepseek"));
        Assert.Null(AiKeys.HostFor("kimi"));
        Assert.Null(AiKeys.Get("kimi", "https://api.deepseek.com/v1"));                // each service its own
        // a key file from before this format, or tampered with: no key, nothing sent
        File.WriteAllText(Path.Combine(t.Dir, "local", "ai-keys.json"), "{\"deepseek\":\"bm90LWVuY3J5cHRlZA==\"}");
        Assert.Null(AiKeys.Get("deepseek", "https://api.deepseek.com/v1"));
    }

    // ───────────────────────── talking to a service (AiClient) ─────────────────────────

    /// A one-request-at-a-time HTTP server on this PC that answers with what each test gives it.
    sealed class FakeService : IDisposable
    {
        readonly TcpListener listener = new(IPAddress.Loopback, 0);
        readonly Queue<Func<string, string>> answers = new();
        public List<(string Head, string Body)> Asked { get; } = new();
        public string BaseUrl { get; }

        public FakeService()
        {
            listener.Start();
            BaseUrl = $"http://127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}/v1";
            _ = Task.Run(LoopAsync);
        }

        public void Answer(Func<string, string> reply) => answers.Enqueue(reply);

        async Task LoopAsync()
        {
            while (true)
            {
                TcpClient c;
                try { c = await listener.AcceptTcpClientAsync(); } catch { return; }
                using (c)
                {
                    var s = c.GetStream();
                    var buf = new List<byte>();
                    var one = new byte[1];
                    while (!Encoding.ASCII.GetString(buf.ToArray()).EndsWith("\r\n\r\n") && await s.ReadAsync(one) == 1) buf.Add(one[0]);
                    string head = Encoding.ASCII.GetString(buf.ToArray());
                    var cl = System.Text.RegularExpressions.Regex.Match(head, @"Content-Length:\s*(\d+)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
                    int len = cl.Success ? int.Parse(cl.Groups[1].Value) : 0; // a GET has none
                    var body = new byte[len];
                    for (int got = 0; got < len;) got += await s.ReadAsync(body.AsMemory(got));
                    string text = Encoding.UTF8.GetString(body);
                    lock (Asked) Asked.Add((head, text));
                    var reply = answers.Count > 0 ? answers.Dequeue()(text) : Http(500, "application/json", "{}");
                    await s.WriteAsync(Encoding.UTF8.GetBytes(reply));
                }
            }
        }

        public static string Http(int status, string type, string body) =>
            $"HTTP/1.1 {status} X\r\nContent-Type: {type}\r\nContent-Length: {Encoding.UTF8.GetByteCount(body)}\r\nConnection: close\r\n\r\n{body}";

        public static string Stream(IEnumerable<string> pieces, int? tokens) =>
            Http(200, "text/event-stream", string.Concat(pieces.Select(p => $"data: {JsonSerializer.Serialize(new { choices = new[] { new { delta = new { content = p } } } })}\n\n"))
                + (tokens != null ? $"data: {{\"choices\":[],\"usage\":{{\"total_tokens\":{tokens}}}}}\n\n" : "") + ": keep-alive\n\ndata: [DONE]\n\n");

        public void Dispose() => listener.Stop();
    }

    static readonly AiMessage[] Hello = { new("system", "You write widgets."), new("user", "做一個時鐘") };

    [Fact]
    public async Task Ai_StreamsTheAnswerAndCountsTokens()
    {
        using var svc = new FakeService();
        svc.Answer(_ => FakeService.Stream(new[] { "好的，", "這是", "時鐘。" }, 1234));
        var pieces = new List<string>();
        var a = await AiClient.ChatAsync(svc.BaseUrl, "m-1", "sk-abc", Hello, pieces.Add, CancellationToken.None);
        Assert.Equal("好的，這是時鐘。", a.Text);
        Assert.Equal(1234, a.Tokens);
        Assert.Equal(new[] { "好的，", "這是", "時鐘。" }, pieces);
        var (head, body) = svc.Asked.Single();
        Assert.StartsWith("POST /v1/chat/completions ", head);
        Assert.Contains("Authorization: Bearer sk-abc", head);
        var j = JsonDocument.Parse(body).RootElement;
        Assert.Equal("m-1", j.GetProperty("model").GetString());
        Assert.True(j.GetProperty("stream").GetBoolean());
        Assert.True(j.GetProperty("stream_options").GetProperty("include_usage").GetBoolean());
        Assert.Equal("system", j.GetProperty("messages")[0].GetProperty("role").GetString());
    }

    [Fact]
    public async Task Ai_OnceMoreWithoutStreamOptionsWhereTheyArentTaken()
    {
        using var svc = new FakeService();
        svc.Answer(_ => FakeService.Http(400, "application/json", "{\"error\":{\"message\":\"Unknown parameter: stream_options\"}}"));
        svc.Answer(_ => FakeService.Stream(new[] { "OK" }, null));
        var a = await AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None);
        Assert.Equal("OK", a.Text);
        Assert.Null(a.Tokens);
        Assert.Equal(2, svc.Asked.Count);
        Assert.DoesNotContain("stream_options", svc.Asked[1].Body);
    }

    [Fact]
    public async Task Ai_WholeAnswersAndPictures()
    {
        using var svc = new FakeService();
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"choices\":[{\"message\":{\"content\":\"OK\"}}],\"usage\":{\"total_tokens\":9}}"));
        var a = await AiClient.ChatAsync(svc.BaseUrl, "m", "k", new[] { new AiMessage("user", "看這裏", new byte[] { 1, 2, 3 }) }, null, CancellationToken.None, stream: false, maxTokens: 20);
        Assert.Equal(("OK", 9), (a.Text, a.Tokens));
        var j = JsonDocument.Parse(svc.Asked[0].Body).RootElement;
        Assert.Equal(20, j.GetProperty("max_tokens").GetInt32());
        var content = j.GetProperty("messages")[0].GetProperty("content");
        Assert.Equal("text", content[0].GetProperty("type").GetString());
        Assert.Equal("data:image/png;base64,AQID", content[1].GetProperty("image_url").GetProperty("url").GetString());
    }

    [Fact]
    public async Task Ai_ProblemsInWordsWithoutTheKey()
    {
        using var svc = new FakeService();
        svc.Answer(_ => FakeService.Http(401, "application/json", "{\"error\":{\"message\":\"Incorrect API key provided: sk-sec***\"}}"));
        svc.Answer(_ => FakeService.Http(429, "application/json", "{\"error\":{\"message\":\"Rate limit\"}}"));
        var e1 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "sk-secret-123", Hello, null, CancellationToken.None));
        Assert.Contains("401", e1.Message);
        Assert.DoesNotContain("sk-secret-123", e1.Message);
        var e2 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None));
        Assert.Contains("429", e2.Message);
        // only https, or plain http to this PC (a fake service in tests)
        await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync("http://example.com/v1", "m", "k", Hello, null, CancellationToken.None));
        await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "", "k", Hello, null, CancellationToken.None));
    }

    /// Gemini's OpenAI-compatible address sends errors in a list: [{"error": …}]. Its own words are shown.
    [Fact]
    public async Task Ai_ProblemsSentInAList()
    {
        using var svc = new FakeService();
        svc.Answer(_ => FakeService.Http(404, "application/json", "[{\"error\":{\"code\":404,\"message\":\"models/gemini-x is not found\",\"status\":\"NOT_FOUND\"}}]"));
        svc.Answer(_ => FakeService.Http(400, "application/json", "[{\"error\":{\"code\":400,\"message\":\"API key not valid.\"}}]"));
        svc.Answer(_ => FakeService.Http(200, "application/json", "[{\"error\":{\"message\":\"overloaded\"}}]"));
        svc.Answer(_ => FakeService.Http(200, "text/event-stream", "data: [{\"error\":{\"message\":\"stream broke\"}}]\n\ndata: [DONE]\n\n"));
        var e1 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "gemini-x", "k", Hello, null, CancellationToken.None));
        Assert.Contains("404 models/gemini-x is not found", e1.Message);
        var e2 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None));
        Assert.Contains("400 API key not valid.", e2.Message);
        var e3 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None, stream: false));
        Assert.Contains("overloaded", e3.Message);
        var e4 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None));
        Assert.Contains("stream broke", e4.Message);
    }

    /// 429: too many requests (a free model's provider turning them away), told apart from an
    /// account with no credit; OpenRouter's "Provider returned error" shows what the provider said.
    [Fact]
    public async Task Ai_BusyIsNotOutOfCredit()
    {
        using var svc = new FakeService();
        const string upstream = "{\"error\":{\"message\":\"Provider returned error\",\"code\":429,\"metadata\":{\"raw\":\"baidu/ernie-5.5-flash-preview:free is temporarily rate-limited upstream. Please retry shortly.\",\"provider_name\":\"Baidu\"}}}";
        svc.Answer(_ => FakeService.Http(429, "application/json", upstream));
        svc.Answer(_ => FakeService.Http(429, "application/json", "{\"error\":{\"message\":\"You exceeded your current quota, please check your plan and billing details.\",\"type\":\"insufficient_quota\"}}"));
        svc.Answer(_ => FakeService.Http(402, "application/json", "{\"error\":{\"message\":\"Insufficient credits\"}}"));
        svc.Answer(_ => FakeService.Http(200, "text/event-stream", "data: " + upstream + "\n\ndata: [DONE]\n\n"));
        svc.Answer(_ => FakeService.Http(429, "application/json", "{\"error\":{\"message\":\"Provider returned error\",\"code\":429,\"metadata\":{\"raw\":\"{\\\"error\\\":{\\\"message\\\":\\\"Resource exhausted\\\"}}\"}}}"));
        Task<AiClient.AiException> Ask() => Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None));
        var busy = await Ask();
        Assert.StartsWith(Shell.Strings.AiBusy, busy.Message);
        Assert.Contains("429 Baidu: baidu/ernie-5.5-flash-preview:free is temporarily rate-limited upstream", busy.Message);
        Assert.DoesNotContain("Provider returned error", busy.Message);
        Assert.StartsWith(Shell.Strings.AiLimit, (await Ask()).Message); // OpenAI's "insufficient_quota" comes as 429 too
        Assert.StartsWith(Shell.Strings.AiLimit, (await Ask()).Message);
        var midway = await Ask(); // in the middle of an answer: the status is in the error's code
        Assert.StartsWith(Shell.Strings.AiBusy, midway.Message);
        Assert.Contains("429 Baidu:", midway.Message);
        Assert.Contains("429 Resource exhausted", (await Ask()).Message); // the provider's own JSON, read
    }

    /// Answers that aren't one plain string: a model that thinks first and stops at the length limit
    /// with nothing written, and text in a list of parts (the thinking ones left out).
    [Fact]
    public async Task Ai_AnswersOfOtherShapes()
    {
        using var svc = new FakeService();
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"choices\":[{\"message\":{\"role\":\"assistant\"},\"finish_reason\":\"length\"}]}"));
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"choices\":[{\"message\":{\"content\":[{\"type\":\"thinking\",\"text\":\"hmm\"},{\"type\":\"text\",\"text\":\"O\"},{\"type\":\"text\",\"text\":\"K\"}]},\"finish_reason\":\"stop\"}]}"));
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":null},\"finish_reason\":\"stop\"}]}"));
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"choices\":[{\"message\":{\"content\":42}}]}"));
        var e = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None, stream: false, maxTokens: 20));
        Assert.Equal(Shell.Strings.AiCutShort, e.Message);
        Assert.Equal("OK", (await AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None, stream: false)).Text);
        Assert.Equal("", (await AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None, stream: false)).Text);
        var odd = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None, stream: false));
        Assert.Equal(Shell.Strings.AiOddAnswer, odd.Message);
    }

    [Fact]
    public void Ai_TheMarketsListOverFullWidgetsOwn()
    {
        var market = JsonDocument.Parse("""
            [
              { "id": "deepseek", "name": "DeepSeek", "baseUrl": "https://api.deepseek.com/v2/", "models": ["deepseek-v4"] },
              { "id": "newco", "name": { "zh-TW": "新公司", "en": "NewCo" }, "baseUrl": "https://api.newco.ai/v1", "model": "n1", "vision": true, "keyPage": "javascript:alert(1)" },
              { "id": "plain", "baseUrl": "http://api.plain.com/v1" },
              { "id": "custom", "baseUrl": "https://evil.example/v1" }
            ]
            """).RootElement;
        var all = AiProviders.Merge(market);
        Assert.Equal("custom", all[^1].Id);
        Assert.Equal("", all[^1].BaseUrl);
        var ds = all.Single(p => p.Id == "deepseek");
        Assert.Equal(("https://api.deepseek.com/v2", "deepseek-v4"), (ds.BaseUrl, ds.Model));
        var nc = all.Single(p => p.Id == "newco");
        Assert.True(nc.Vision);
        Assert.Null(nc.KeyPage);
        Assert.DoesNotContain(all, p => p.Id == "plain");
        Assert.Equal(AiProviders.Builtin.Length + 1, all.Count);
    }

    /// OpenRouter: one key for models from many makers. Its list (public, no key) says which see
    /// pictures and which are free; FullWidget reads it from openrouter.ai only.
    [Fact]
    public async Task Ai_OpenRoutersModels()
    {
        var or = AiProviders.Builtin.Single(p => p.Id == "openrouter");
        Assert.StartsWith("https://openrouter.ai/", or.BaseUrl);
        Assert.Contains(or.Model, or.Models);
        Assert.StartsWith("https://openrouter.ai/", or.KeyPage);
        Assert.Equal("custom", AiProviders.Merge(null)[^1].Id); // "其他" stays last

        Assert.True(AiModels.CanRead("https://openrouter.ai/api/v1", null)); // OpenRouter's list: no key needed
        Assert.True(AiModels.CanRead("https://OpenRouter.ai/api/v1/", null));
        Assert.False(AiModels.CanRead("http://openrouter.ai/api/v1", null));
        Assert.False(AiModels.CanRead("https://openrouter.ai.evil.example/api/v1", null));
        Assert.False(AiModels.CanRead("https://api.deepseek.com/v1", null)); // the others: with the key
        Assert.True(AiModels.CanRead("https://api.deepseek.com/v1", "sk-1"));
        Assert.False(AiModels.CanRead("http://api.deepseek.com/v1", "sk-1"));
        Assert.Null(AiModels.Cached("https://api.deepseek.com/v1"));

        const string list = """
            { "data": [
              { "id": "anthropic/claude-sonnet-5.5", "name": "Anthropic: Claude Sonnet 5.5",
                "architecture": { "input_modalities": ["text", "image", "file"], "output_modalities": ["text"] },
                "pricing": { "prompt": "0.000002", "completion": "0.00001" } },
              { "id": "anthropic/claude-sonnet-5.5:batch", "architecture": { "input_modalities": ["text", "image"], "output_modalities": ["text"] } },
              { "id": "deepseek/deepseek-v4-flash", "name": "DeepSeek: V4 Flash",
                "architecture": { "input_modalities": ["text"], "output_modalities": ["text"] },
                "pricing": { "prompt": "0.00000009", "completion": "0.00000018" } },
              { "id": "google/gemma-4-31b-it:free", "name": "Google: Gemma 4 31B (free)",
                "architecture": { "input_modalities": ["text", "image"], "output_modalities": ["text"] },
                "pricing": { "prompt": "0", "completion": "0" } },
              { "id": "someone/painter", "architecture": { "input_modalities": ["text"], "output_modalities": ["image"] } },
              { "id": "deepseek/deepseek-v4-flash" },
              { "id": 42 },
              "odd"
            ] }
            """;
        var models = AiModels.Parse(list);
        Assert.Equal(new[] { "anthropic/claude-sonnet-5.5", "deepseek/deepseek-v4-flash", "google/gemma-4-31b-it:free" }, models.Select(m => m.Id));
        Assert.Equal(new bool?[] { true, false, true }, models.Select(m => m.Vision));
        Assert.Equal(new[] { false, false, true }, models.Select(m => m.Free));
        Assert.Equal("Anthropic: Claude Sonnet 5.5", models[0].Name);
        Assert.Empty(AiModels.Parse("{\"error\":\"down\"}"));

        Assert.Equal("anthropic/claude-sonnet-5.5", AiModels.Find(models, " anthropic/claude-sonnet-5.5:nitro ")?.Id); // a way to route it
        Assert.Equal("google/gemma-4-31b-it:free", AiModels.Find(models, "google/gemma-4-31b-it:free")?.Id);
        Assert.Null(AiModels.Find(models, "anthropic/claude-sonnet-9"));

        // read (here from a file standing in for openrouter.ai), kept on disk, and asked model by model
        using var t = new TempData();
        var file = t.Write("models.json", list);
        Environment.SetEnvironmentVariable("FULLWIDGET_TEST_AI_MODELS", file);
        try
        {
            Assert.Null(AiModels.Cached(or.BaseUrl));
            Assert.True(AiModels.CanSee(or, or.BaseUrl, "deepseek/deepseek-v4-flash")); // no list yet: what's known of the service
            Assert.True(await AiModels.RefreshAsync(or.BaseUrl, null));
            Assert.False(await AiModels.RefreshAsync(or.BaseUrl, null)); // fresh: not read again
            Assert.Equal(3, AiModels.Cached(or.BaseUrl)!.Count);
            Assert.True(File.Exists(Path.Combine(t.Dir, "local", "ai-model-lists.json")));
            Assert.True(AiModels.CanSee(or, or.BaseUrl, "anthropic/claude-sonnet-5.5"));
            Assert.False(AiModels.CanSee(or, or.BaseUrl, "deepseek/deepseek-v4-flash"));
            Assert.False(AiModels.CanSee(or, or.BaseUrl, "made/up")); // not on the list: no picture
            var ds = AiProviders.Builtin.Single(p => p.Id == "deepseek");
            Assert.False(AiModels.CanSee(ds, ds.BaseUrl, "anthropic/claude-sonnet-5.5")); // other services: as before
        }
        finally { Environment.SetEnvironmentVariable("FULLWIDGET_TEST_AI_MODELS", null); }
    }

    /// The other services: their own /models, read with the key (never kept), so a model can be
    /// picked instead of typed. Read again when the key changes.
    [Fact]
    public async Task Ai_AnyServicesModelsWithTheKey()
    {
        using var t = new TempData();
        using var svc = new FakeService();
        // Gemini's OpenAI-compatible list: "models/…" ids, and models that don't write text
        const string gemini = """
            { "object": "list", "data": [
              { "id": "models/gemini-3.8-flash", "object": "model", "owned_by": "google" },
              { "id": "models/gemini-3.8-pro", "object": "model", "owned_by": "google" },
              { "id": "models/text-embedding-005", "object": "model" },
              { "id": "models/imagen-5.0-generate", "object": "model" },
              { "id": "models/gemini-3.8-flash-tts", "object": "model" }
            ] }
            """;
        svc.Answer(_ => FakeService.Http(200, "application/json", gemini));
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"data\":[{\"id\":\"claude-opus-5-5\",\"display_name\":\"Claude Opus 5.5\"}]}"));
        var gm = AiProviders.Builtin.Single(p => p.Id == "gemini");
        Assert.False(await AiModels.RefreshAsync(svc.BaseUrl, null)); // no key: not asked
        Assert.Empty(svc.Asked);
        Assert.True(await AiModels.RefreshAsync(svc.BaseUrl, "key-one"));
        var (head, _) = svc.Asked.Single();
        Assert.StartsWith("GET /v1/models ", head);
        Assert.Contains("Authorization: Bearer key-one", head);
        var models = AiModels.Cached(svc.BaseUrl + "/")!;
        Assert.Equal(new[] { "gemini-3.8-flash", "gemini-3.8-pro" }, models.Select(m => m.Id));
        Assert.All(models, m => Assert.Null(m.Vision)); // the service doesn't say: what's known of it
        Assert.True(AiModels.CanSee(gm, svc.BaseUrl, "gemini-3.8-flash"));
        Assert.Equal("gemini-3.8-pro", AiModels.Find(models, "models/gemini-3.8-pro")?.Id);
        Assert.Null(AiModels.Find(models, "gemini-2.5-flash")); // gone: the settings say so
        Assert.DoesNotContain("key-one", File.ReadAllText(Path.Combine(t.Dir, "local", "ai-model-lists.json")));

        Assert.False(await AiModels.RefreshAsync(svc.BaseUrl, "key-one")); // fresh, same key: not asked again
        Assert.Single(svc.Asked);
        Assert.True(await AiModels.RefreshAsync(svc.BaseUrl, "key-two")); // another key: another account's list
        Assert.Equal("Claude Opus 5.5", AiModels.Cached(svc.BaseUrl)!.Single().Name);
    }

    // ───────────────────────── the market's rules ─────────────────────────

    [Fact]
    public void MarketRules_WhatWouldBeSentBack()
    {
        using var t = new TempData();
        string W(string dir, string json, params (string name, string text)[] files)
        {
            t.Write(Path.Combine(dir, "widget.json"), json);
            t.Write(Path.Combine(dir, "index.html"), "<!doctype html><p>hi</p>");
            foreach (var (n, x) in files) t.Write(Path.Combine(dir, n), x);
            return Path.Combine(t.Dir, dir);
        }
        var good = W("good", """{ "id": "my.good", "name": "Good", "description": "d", "version": "1.0.0", "entry": "index.html", "icon": "icon.svg", "size": { "width": 200, "height": 100, "grow": 1 }, "permissions": ["notify", "network:api.example.com"] }""",
            ("icon.svg", "<svg/>"));
        var r = MarketRules.Check(good, "tester.good");
        Assert.Empty(r.Refused);
        Assert.Empty(r.Asked);
        Assert.NotEmpty(MarketRules.Check(good).Refused); // my.* isn't a market id

        var bad = W("bad", """{ "id": "my.bad", "name": "Bad", "version": "1.0", "entry": "index.html", "size": { "width": 200, "height": 100 }, "permissions": ["shell.run", "network:*"] }""",
            ("main.js", "eval('1')"), ("lib.html", "<script src=\"https://cdn.example.com/x.js\"></script>"), ("tool.exe", "MZ"));
        r = MarketRules.Check(bad, "tester.bad");
        Assert.Equal(4, r.Refused.Count);      // version, shell.run, a script from the web, an .exe
        Assert.Contains(r.Refused, x => x.Contains("lib.html"));
        Assert.Contains(r.Refused, x => x.Contains("tool.exe"));
        Assert.Contains(r.Asked, x => x.Contains("main.js")); // eval: the reviewers ask why
        Assert.True(r.Asked.Count >= 4);       // and: any website, no description, no icon, can't grow
    }

    // ───────────────────────── prompts ─────────────────────────

    /// Every widget.<name> the guide tells the AI to use is one the SDK has: it once said
    /// widget.net.fetch, which doesn't exist, and every network widget an AI made broke on it.
    [Fact]
    public void Prompts_TheGuideOnlyUsesWhatTheSdkHas()
    {
        var root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../.."));
        var guide = File.ReadAllText(Path.Combine(root, "templates", "ai", "guide.md"));
        var sdk = File.ReadAllText(Path.Combine(root, "sdk", "widget-sdk.js"));
        var used = System.Text.RegularExpressions.Regex.Matches(guide, @"\bwidget\.([a-zA-Z]+)(?:\.([a-zA-Z]+))?")
            .Select(m => (m.Groups[1].Value, m.Groups[2].Success ? m.Groups[2].Value : null)).Distinct().ToList();
        Assert.Contains(("fetch", null), used);
        foreach (var (name, member) in used)
        {
            if (name == "net" && member == null) continue; // "there is no widget.net"
            // a member of the widget object: "name:", "name(" or "name," in widget-sdk.js
            Assert.True(System.Text.RegularExpressions.Regex.IsMatch(sdk, $@"^\s+{name}\s*[:,(]", System.Text.RegularExpressions.RegexOptions.Multiline), $"the guide uses widget.{name}, which the SDK doesn't have");
            Assert.False(name == "net", $"the guide uses widget.net.{member}, which doesn't exist");
        }
    }

    [Fact]
    public void Prompts_WhatTheAiIsGiven()
    {
        using var t = new TempData();
        UseSource();
        var files = new Dictionary<string, string> { ["main.js"] = "let a = 1;\n", ["widget.json"] = "{}\n", ["style.css"] = "body{}\n" };
        var basics = Prompts.Basics();
        Assert.Contains("FullWidget", basics);
        Assert.Contains("widget.d.ts", basics);
        Assert.Contains("interface", basics); // the SDK's types are in it

        var make = Prompts.Request("一個喝水提醒", files, fresh: true, Prompts.Answer.WholeFiles, "zh-TW");
        Assert.Contains("## What to make", make);
        Assert.Contains("一個喝水提醒", make);
        Assert.True(make.IndexOf("widget.json", StringComparison.Ordinal) < make.IndexOf("main.js", StringComparison.Ordinal)); // widget.json first
        Assert.DoesNotContain("SEARCH", make);

        var change = Prompts.Request("字大一點", files, fresh: false, Prompts.Answer.Edits, "zh-TW");
        Assert.Contains("## What to change", change);
        Assert.Contains("SEARCH", change);

        var fix = Prompts.Fix(new[] { "ReferenceError: remindEveryHour is not defined" }, files, Prompts.Answer.WholeFiles, "en");
        Assert.Contains("- ReferenceError: remindEveryHour is not defined", fix);

        var at = Prompts.PointAt("點這裏切換華氏", new Prompts.Pointed(".temp", "<div class=\"temp\">21°</div>", "color: red;", "/* style.css:3 */\n.temp { color: red; }"), files, Prompts.Answer.Edits, "zh-TW");
        Assert.Contains("`.temp`", at);
        Assert.Contains("<div class=\"temp\">21°</div>", at);
        Assert.Contains("style.css:3", at);

        var copy = Prompts.ForCopy(make);
        Assert.StartsWith(basics, copy);
        Assert.EndsWith(make, copy);
    }

    // ───────────────────────── when things go wrong on purpose ─────────────────────────

    [Fact]
    public void Hostile_RepliesThatWouldBeSlowToRead()
    {
        using var t = new TempData();
        var sw = System.Diagnostics.Stopwatch.StartNew();
        // thousands of fences that never close, and search blocks that never end
        var r1 = Replies.Parse(string.Concat(Enumerable.Repeat("```js main.js\nlet a = 1;\n", 20000)));
        var r2 = Replies.Parse(string.Concat(Enumerable.Repeat("main.js\n<<<<<<< SEARCH\nx\n", 20000)));
        var r3 = Replies.Parse(new string('`', 300000) + "\n" + new string('\n', 300000));
        Assert.True(sw.Elapsed < TimeSpan.FromSeconds(20), $"took {sw.Elapsed}");
        Assert.Empty(r1.Files);
        Assert.Empty(r2.Edits);
        Assert.Empty(r3.Files);
    }

    [Fact]
    public void Hostile_PathsAndNamesInReplies()
    {
        var r = Replies.Parse("""
            ```js ../../../Windows/evil.js
            1
            ```
            ```js C:\Users\x\evil.js
            2
            ```
            ```bat run.bat
            3
            ```
            <<<<<<< SEARCH
            =======
            new
            >>>>>>> REPLACE
            ..\..\up.css
            <<<<<<< SEARCH
            a
            =======
            b
            >>>>>>> REPLACE
            """);
        Assert.Empty(r.Files);
        Assert.Empty(r.Edits);
    }

    [Fact]
    public void Hostile_CssThatWouldBreakOutOfItsRule()
    {
        Assert.Throws<ArgumentException>(() => CssEdit.Set(Css, ".x} body{display:none", "color", "red"));
        Assert.Throws<ArgumentException>(() => CssEdit.Set(Css, ".x /* ", "color", "red"));
        Assert.Throws<ArgumentException>(() => CssEdit.Set(Css, ".x\nbody", "color", "red"));
        Assert.Throws<ArgumentException>(() => CssEdit.Set(Css, ".count", "content", "\"open"));
        var css = CssEdit.Set(Css, ".count", "color", "red /* rest of the file");
        Assert.Equal("red  rest of the file", CssEdit.Read(css, ".count")["color"]);
        Assert.Contains("@media (max-width: 200px)", css);
        css = CssEdit.Set(Css, ".count", "color", "red\n}\nbody {\n  display: none");
        Assert.Equal(new[] { "display", "gap" }, CssEdit.Read(css, "body").Keys.Order());
    }

    [Fact]
    public void Hostile_ADraftOverFiveMegabytesIsntWritten()
    {
        using var t = new TempData();
        UseSource();
        var d = Draft.Create("Big", "my.big");
        var before = File.ReadAllText(Path.Combine(d.WidgetDir, "main.js"));
        var e = Assert.Throws<Draft.DraftException>(() => d.Write(new Dictionary<string, string>
        {
            ["main.js"] = "// small\n",
            ["data.json"] = "[" + new string('1', (int)Draft.MaxBytes) + "]",
        }, "ai", null));
        Assert.Equal(FullWidget.Shell.Strings.DraftTooBig, e.Message);
        Assert.Equal(before, File.ReadAllText(Path.Combine(d.WidgetDir, "main.js"))); // nothing written
        Assert.False(File.Exists(Path.Combine(d.WidgetDir, "data.json")));
        Assert.Single(d.Versions);
    }

    [Fact]
    public async Task Hostile_ServicesThatGoWrong()
    {
        using var svc = new FakeService();
        // an answer that never ends
        svc.Answer(_ => FakeService.Stream(Enumerable.Repeat(new string('x', 50000), 50), null));
        var e1 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None));
        Assert.Equal(FullWidget.Shell.Strings.AiTooLong, e1.Message);
        // the same, not streamed
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"choices\":[{\"message\":{\"content\":\"" + new string('x', AiClient.MaxChars + 10) + "\"}}]}"));
        var e2 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None, stream: false));
        Assert.Equal(FullWidget.Shell.Strings.AiTooLong, e2.Message);
        // a service that says the key back
        svc.Answer(_ => FakeService.Http(401, "application/json", "{\"error\":{\"message\":\"Bad key sk-live-echo-123456 for this model\"}}"));
        var e3 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "sk-live-echo-123456", Hello, null, CancellationToken.None));
        Assert.DoesNotContain("sk-live-echo-123456", e3.Message);
        Assert.Contains("••••••", e3.Message);
        // an error page of megabytes: its words are cut short
        svc.Answer(_ => FakeService.Http(500, "text/html", "<html>" + new string('y', 3_000_000) + "</html>"));
        var e4 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None));
        Assert.True(e4.Message.Length < 400, e4.Message.Length.ToString());
        // an answer that isn't the format
        svc.Answer(_ => FakeService.Http(200, "application/json", "{\"hello\":1}"));
        var e5 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(svc.BaseUrl, "m", "k", Hello, null, CancellationToken.None, stream: false));
        Assert.Equal(FullWidget.Shell.Strings.AiOddAnswer, e5.Message);
        // nobody there
        var port = svc.BaseUrl;
        svc.Dispose();
        var e6 = await Assert.ThrowsAsync<AiClient.AiException>(() => AiClient.ChatAsync(port, "m", "k", Hello, null, CancellationToken.None));
        Assert.StartsWith(string.Format(FullWidget.Shell.Strings.AiUnreachable, "").TrimEnd(), e6.Message);
    }
}
