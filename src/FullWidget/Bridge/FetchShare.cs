namespace FullWidget.Bridge;

/// What widget.fetch got back, before it is handed to a widget. `Hops` are the urls the request
/// went through (the first, then each redirect), so a shared answer can be re-checked per widget.
sealed record FetchResult(string Url, int Status, string StatusText, bool Ok,
    Dictionary<string, string> Headers, string Body, string Encoding, string[] Hops)
{
    /// Every caller gets its own object; the headers dictionary is the only mutable part.
    public FetchResult Copy() => this with { Headers = new Dictionary<string, string>(Headers) };
}

/// Lets widgets asking for the same thing at the same moment (weather, forecast and air quality
/// all look up the same place on start-up) share one network request, and keeps a successful
/// answer for a short while. The caller checks permissions before asking, and `allows` again
/// for what came back, so sharing never hands a widget something it could not have fetched.
sealed class FetchShare(TimeSpan ttl, int maxEntries, int maxBodyChars, Func<DateTime>? now = null)
{
    sealed class Entry(Task<FetchResult> task) { public Task<FetchResult> Task = task; public DateTime Expires = DateTime.MaxValue; }

    readonly Dictionary<string, Entry> entries = new();
    readonly Func<DateTime> clock = now ?? (() => DateTime.UtcNow);

    public int Count { get { lock (entries) return entries.Count; } }

    /// `load` goes to the network. A key in flight, or answered successfully less than `ttl` ago,
    /// is not loaded again. Failures and non-2xx answers are shared only with those already
    /// waiting, never kept. If `allows` refuses a shared answer, this caller loads its own.
    public async Task<FetchResult> GetAsync(string key, Func<Task<FetchResult>> load, Func<FetchResult, bool> allows)
    {
        Entry? mine = null;
        TaskCompletionSource<FetchResult>? tcs = null;
        Task<FetchResult>? shared = null;
        lock (entries)
        {
            if (entries.TryGetValue(key, out var e))
            {
                if (e.Task.IsCompleted && e.Expires <= clock()) entries.Remove(key);
                else shared = e.Task;
            }
            if (shared == null && Room())
            {
                tcs = new TaskCompletionSource<FetchResult>(TaskCreationOptions.RunContinuationsAsynchronously);
                entries[key] = mine = new Entry(tcs.Task);
            }
        }

        if (shared != null)
        {
            FetchResult r;
            // the request is the first caller's, and so are its redirect checks: a widget that
            // isn't refused itself asks again on its own
            try { r = await shared; }
            catch (BridgeException) { return await load(); }
            return allows(r) ? r.Copy() : await load();
        }
        if (mine == null || tcs == null) return await load(); // the table is full of requests in flight

        try
        {
            var r = await load();
            lock (entries)
            {
                if (r.Ok && r.Body.Length <= maxBodyChars) mine.Expires = clock() + ttl;
                else Forget(key, mine);
            }
            tcs.SetResult(r);
            return r.Copy();
        }
        catch (Exception ex)
        {
            lock (entries) Forget(key, mine);
            tcs.SetException(ex);
            throw;
        }
    }

    void Forget(string key, Entry e) { if (entries.TryGetValue(key, out var cur) && cur == e) entries.Remove(key); }

    /// Called with the lock held: makes room for one more entry, oldest finished answer first.
    bool Room()
    {
        if (entries.Count < maxEntries) return true;
        var t = clock();
        foreach (var k in entries.Where(x => x.Value.Task.IsCompleted && x.Value.Expires <= t).Select(x => x.Key).ToList()) entries.Remove(k);
        if (entries.Count < maxEntries) return true;
        var oldest = entries.Where(x => x.Value.Task.IsCompleted).OrderBy(x => x.Value.Expires).Select(x => x.Key).FirstOrDefault();
        if (oldest == null) return false;
        entries.Remove(oldest);
        return true;
    }
}
