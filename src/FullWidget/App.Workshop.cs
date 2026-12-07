using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;
using FullWidget.Workshop;

namespace FullWidget;

/// The AI workshop (Windows/WorkshopWindow.cs, Workshop/): its window, the AI service it talks
/// to, and putting what was made there on the desktop.
sealed partial class App
{
    WorkshopWindow? workshop;

    WorkshopWindow ShowWorkshop()
    {
        if (workshop == null || workshop.IsDisposed)
        {
            workshop = new WorkshopWindow(this);
            workshop.FormClosed += (_, _) =>
            {
                workshop = null;
                // the desk the AI was arranging there goes with it
                if (deskAi is { } s) CancelDesk(s.Desk.Token);
                Trim.Soon();
            };
            workshop.Show();
        }
        else
        {
            if (workshop.WindowState == FormWindowState.Minimized) workshop.WindowState = FormWindowState.Normal;
            workshop.Activate();
        }
        return workshop;
    }

    /// "用一句話排桌面" (the control center's 桌面方案…): the workshop, on "排整個桌面" (or the desk
    /// being arranged there).
    public void OpenDeskInWorkshop() => ShowWorkshop().StartDesk();

    /// "用 AI 做組件": the workshop, with what the user asked for already in the box.
    public void OpenWorkshop(string? request = null) => ShowWorkshop().Start(request, null);

    /// "用 AI 改": the workshop on this widget (a copy of a built-in or market one).
    public void EditWithAi(WidgetManifest m) => ShowWorkshop().Start(null, m);

    // ───────────────────────── the AI service ─────────────────────────

    /// The services the workshop knows: FullWidget's own list, with the market's newer one over it.
    public List<AiProvider> AiProviders() => Workshop.AiProviders.Merge(Market.AiProvidersFromIndex());

    public AiProvider? AiProvider() => Config.Data.Ai.Provider is { } id ? AiProviders().FirstOrDefault(p => p.Id == id) : null;

    /// The chosen service with the address and model it is used with now.
    public (AiProvider Provider, string Url, string Model)? AiService()
    {
        if (AiProvider() is not { } p) return null;
        var ai = Config.Data.Ai;
        string url = p.Id == "custom" || !string.IsNullOrWhiteSpace(ai.BaseUrl) ? ai.BaseUrl ?? "" : p.BaseUrl;
        return (p, url, string.IsNullOrWhiteSpace(ai.Model) ? p.Model : ai.Model);
    }

    /// Whether the model in use can be sent a picture (OpenRouter's list says model by model).
    public bool AiCanSee() => AiService() is { } s && AiModels.CanSee(s.Provider, s.Url, s.Model);

    /// The models of the service in use, as its own list last said (Workshop/AiModels.cs), else null.
    public IReadOnlyList<AiModel>? AiModelList() => AiService() is { } s ? AiModels.Cached(s.Url) : null;

    /// Reads that list again when it's old, or the service, address or key changed, in the
    /// background; the settings and the workshop are told when it changed.
    public void RefreshAiModels()
    {
        if (AiService() is not { } s) return;
        var key = AiKeys.Get(s.Provider.Id, s.Url);
        if (!AiModels.CanRead(s.Url, key)) return;
        _ = Task.Run(async () =>
        {
            if (await AiModels.RefreshAsync(s.Url, key)) Post(() => { Config.Notify(); AiChanged(); });
        });
    }

    /// The service, its key or its models changed: the workshop hears it, and the desk being
    /// arranged says again what goes to the AI (a model that sees gets the wallpaper).
    void AiChanged()
    {
        workshop?.PushState();
        if (deskAi is { } s && pendingDesks.ContainsKey(s.Desk.Token)) _ = PostDeskAiAsync(s);
    }

    /// The key for the service as it is now: only when it was given for this address.
    public string? AiKey() => AiService() is { } s ? AiKeys.Get(s.Provider.Id, s.Url) : null;

    /// A key kept for another address of this service (the address changed): the host it was for.
    public string? AiKeyElsewhere() => AiService() is { } s && AiKeys.Get(s.Provider.Id, s.Url) == null ? AiKeys.HostFor(s.Provider.Id) : null;

    /// The key to send, or what's in the way, in words.
    public string NeedAiKey() => AiKey() ?? throw new BridgeException(AiKeyElsewhere() is { } host ? string.Format(Strings.AiKeyMoved, host) : Strings.AiNoKey);

    public void SetAi(string? provider, string? baseUrl, string? model, bool? screenshots)
    {
        var ai = Config.Data.Ai;
        if (provider != null)
        {
            if (AiProviders().All(p => p.Id != provider)) throw new BridgeException("unknown provider");
            if (provider != ai.Provider) { ai.Model = null; ai.BaseUrl = null; }
            ai.Provider = provider;
        }
        if (baseUrl != null) ai.BaseUrl = baseUrl.Trim().Length > 0 ? baseUrl.Trim() : null;
        if (model != null) ai.Model = model.Trim().Length > 0 ? model.Trim() : null;
        if (screenshots != null) ai.Screenshots = screenshots.Value;
        Config.SaveSoon();
        AiChanged();
        RefreshAiModels();
    }

    /// The key for the chosen service (encrypted, Workshop/AiKeys.cs); empty forgets it.
    public void SetAiKey(string? key)
    {
        var s = AiService() ?? throw new BridgeException("no provider");
        if (!string.IsNullOrWhiteSpace(key) && AiKeys.HostOf(s.Url).Length == 0) throw new BridgeException(Strings.AiBadAddress);
        AiKeys.Set(s.Provider.Id, s.Url, key);
        Config.Notify();
        AiChanged();
        RefreshAiModels(); // with the new key, the service's list of its models
    }

    /// A one-word question to the service, to see that the address, key and model work.
    /// Where to report what an AI made that shouldn't be (Microsoft Store policy 11.16): a new
    /// issue on GitHub, in the browser, for the user to fill in. Nothing goes with it by itself.
    public static void ReportAiContent()
    {
        string title = Uri.EscapeDataString(Strings.ReportAiTitle);
        string body = Uri.EscapeDataString(Strings.ReportAiBody);
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo($"https://github.com/hmgvibe/FullWidget/issues/new?labels=ai-content&title={title}&body={body}") { UseShellExecute = true });
    }

    public async Task<object> TestAiAsync()
    {
        var (p, url, model) = AiService() ?? throw new BridgeException("no provider");
        var key = NeedAiKey();
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(40));
        var started = DateTime.UtcNow;
        try
        {
            var a = await AiClient.ChatAsync(url, model, key, new[] { new AiMessage("user", "Reply with the single word OK.") }, null, cts.Token, stream: false, maxTokens: 1000); // room for a model that thinks first
            Log.Info($"Workshop: test of {p.Id} / {model} answered in {(DateTime.UtcNow - started).TotalSeconds:0.0} s");
            return new { ok = true, model, seconds = Math.Round((DateTime.UtcNow - started).TotalSeconds, 1), tokens = a.Tokens };
        }
        catch (AiClient.AiException ex) { throw new BridgeException(ex.Message); }
    }

    // ───────────────────────── on the desktop ─────────────────────────

    /// A draft's widget into the widgets folder, as the user's own: a new one is put on the
    /// desktop; one there already is updated (its copies reload). Files are copied over, none
    /// deleted, so a folder the user also keeps other things in loses nothing.
    public object InstallDraft(Draft d)
    {
        var existing = Catalog.Find(d.WidgetId);
        if (existing is { Builtin: true }) throw new BridgeException(Strings.CantOverwriteBuiltin);
        string dir = existing?.Dir ?? Path.Combine(Paths.UserWidgetsDir, d.WidgetId);
        hotReload?.Mute(Paths.UserWidgetsDir);
        foreach (var w in windows.Values.Where(w => w.Manifest.Id.Equals(d.WidgetId, StringComparison.OrdinalIgnoreCase)).ToList()) { w.Close(); windows.Remove(w.Cfg.Id); }
        Directory.CreateDirectory(dir);
        foreach (var f in Directory.EnumerateFiles(d.WidgetDir, "*", SearchOption.AllDirectories))
        {
            var to = Path.Combine(dir, Path.GetRelativePath(d.WidgetDir, f));
            Directory.CreateDirectory(Path.GetDirectoryName(to)!);
            File.Copy(f, to, overwrite: true);
        }
        if (!Config.Data.OwnWidgets.Contains(d.WidgetId, StringComparer.OrdinalIgnoreCase)) Config.Data.OwnWidgets.Add(d.WidgetId);
        Catalog.Scan();
        var m = Catalog.Find(d.WidgetId) ?? throw new BridgeException(Strings.NotLoadedSeeLog);
        Permissions.Grant(Config.Data, m); // the workshop showed them before this
        Reopen(m.Id);
        // made for a desk the AI planned: it goes into that desk, not onto the desktop
        string? desk = DeskAiNameFor(d.For);
        bool intoDesk = desk != null && DeskAiMade(d.For!, m);
        string? added = intoDesk || Config.Data.Instances.Any(i => i.Widget.Equals(m.Id, StringComparison.OrdinalIgnoreCase)) ? null : AddWidget(m).Id;
        Config.SaveSoon();
        Log.Info($"Workshop: draft {d.Id} {(existing == null ? "installed" : "updated")} as {m.Id} {m.Version}{(intoDesk ? $", into the desk '{desk}'" : "")}");
        return new { id = m.Id, name = m.DisplayName, update = existing != null, instanceId = added, desk = intoDesk ? desk : null };
    }
}
