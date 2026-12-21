using System.Net;
using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using Xunit;

namespace FullWidget.Tests;

/// widget.fetch sharing (Bridge/FetchShare.cs): one network request for the same GET asked at once
/// or soon after, and nothing shared that should not be.
public class FetchShareTests
{
    static FetchResult Result(string body = "ok", bool ok = true, params string[] hops) =>
        new("https://a.test/x", ok ? 200 : 500, "", ok, new() { ["h"] = "1" }, body, "text", hops.Length > 0 ? hops : ["https://a.test/x"]);

    sealed class Clock { public DateTime Now = new(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc); }

    static FetchShare Make(Clock c, int max = 8, int maxBody = 1000) => new(TimeSpan.FromSeconds(60), max, maxBody, () => c.Now);

    [Fact]
    public async Task CallsAtTheSameTimeShareOneRequest()
    {
        var share = Make(new Clock());
        int loads = 0;
        var gate = new TaskCompletionSource();
        async Task<FetchResult> Load() { Interlocked.Increment(ref loads); await gate.Task; return Result(); }

        var a = share.GetAsync("k", Load, _ => true);
        var b = share.GetAsync("k", Load, _ => true);
        var c = share.GetAsync("k", Load, _ => true);
        gate.SetResult();
        var all = await Task.WhenAll(a, b, c);

        Assert.Equal(1, loads);
        Assert.All(all, r => Assert.Equal("ok", r.Body));
    }

    [Fact]
    public async Task EachCallerGetsItsOwnCopy()
    {
        var share = Make(new Clock());
        var a = await share.GetAsync("k", () => Task.FromResult(Result()), _ => true);
        var b = await share.GetAsync("k", () => Task.FromResult(Result()), _ => true);
        a.Headers["h"] = "changed";
        a.Headers["new"] = "x";
        Assert.NotSame(a, b);
        Assert.Equal("1", b.Headers["h"]);
        Assert.False(b.Headers.ContainsKey("new"));
        var c = await share.GetAsync("k", () => Task.FromResult(Result()), _ => true);
        Assert.Equal("1", c.Headers["h"]);
    }

    [Fact]
    public async Task AnAnswerIsReusedWithinTheWindowAndNotAfter()
    {
        var clock = new Clock();
        var share = Make(clock);
        int loads = 0;
        Task<FetchResult> Load() { loads++; return Task.FromResult(Result("v" + loads)); }

        Assert.Equal("v1", (await share.GetAsync("k", Load, _ => true)).Body);
        clock.Now += TimeSpan.FromSeconds(59);
        Assert.Equal("v1", (await share.GetAsync("k", Load, _ => true)).Body);
        Assert.Equal(1, loads);
        clock.Now += TimeSpan.FromSeconds(2);
        Assert.Equal("v2", (await share.GetAsync("k", Load, _ => true)).Body);
        Assert.Equal(2, loads);
    }

    [Fact]
    public async Task AWaiterAsksForItselfWhenTheFirstCallerIsRefused()
    {
        // the first widget's request ends in a redirect it may not follow; a widget waiting on the
        // same request gets its own answer, not the other one's permission error
        var share = Make(new Clock());
        var gate = new TaskCompletionSource();
        async Task<FetchResult> Refused() { await gate.Task; throw new BridgeException("permission denied"); }
        var first = share.GetAsync("k", Refused, _ => true);
        var waiter = share.GetAsync("k", () => Task.FromResult(Result("mine")), _ => true);
        gate.SetResult();
        await Assert.ThrowsAsync<BridgeException>(() => first);
        Assert.Equal("mine", (await waiter).Body);
    }

    [Fact]
    public async Task AFailureIsNotKept()
    {
        var share = Make(new Clock());
        int loads = 0;
        await Assert.ThrowsAsync<BridgeException>(() => share.GetAsync("k", () => { loads++; throw new BridgeException("down"); }, _ => true));
        Assert.Equal("fine", (await share.GetAsync("k", () => { loads++; return Task.FromResult(Result("fine")); }, _ => true)).Body);
        Assert.Equal(2, loads);
        Assert.Equal(1, share.Count);
    }

    [Fact]
    public async Task AFailureIsSharedOnlyWithThoseAlreadyWaiting()
    {
        var share = Make(new Clock());
        int loads = 0;
        var gate = new TaskCompletionSource();
        async Task<FetchResult> Bad() { loads++; await gate.Task; throw new HttpRequestException("down"); }
        var a = share.GetAsync("k", Bad, _ => true);
        var b = share.GetAsync("k", Bad, _ => true);
        gate.SetResult();
        await Assert.ThrowsAsync<HttpRequestException>(() => a);
        await Assert.ThrowsAsync<HttpRequestException>(() => b);
        Assert.Equal(1, loads);
        Assert.Equal(0, share.Count);
    }

    [Fact]
    public async Task AnAnswerThatIsNot2xxIsNotKept()
    {
        var share = Make(new Clock());
        int loads = 0;
        Task<FetchResult> Load() { loads++; return Task.FromResult(Result(ok: false)); }
        Assert.False((await share.GetAsync("k", Load, _ => true)).Ok);
        Assert.False((await share.GetAsync("k", Load, _ => true)).Ok);
        Assert.Equal(2, loads);
    }

    [Fact]
    public async Task DifferentKeysAreNotShared()
    {
        var share = Make(new Clock());
        int loads = 0;
        Task<FetchResult> Load() { loads++; return Task.FromResult(Result()); }
        await share.GetAsync("a", Load, _ => true);
        await share.GetAsync("b", Load, _ => true);
        Assert.Equal(2, loads);
    }

    [Fact]
    public async Task ASharedAnswerThatTheCallerMayNotHaveIsLoadedForItAlone()
    {
        var share = Make(new Clock());
        await share.GetAsync("k", () => Task.FromResult(Result("secret")), _ => true);
        var r = await share.GetAsync("k", () => Task.FromResult(Result("mine")), _ => false);
        Assert.Equal("mine", r.Body);
    }

    [Fact]
    public async Task TheTableStaysWithinItsCap()
    {
        var clock = new Clock();
        var share = Make(clock, max: 3);
        for (int i = 0; i < 10; i++)
        {
            await share.GetAsync("k" + i, () => Task.FromResult(Result()), _ => true);
            clock.Now += TimeSpan.FromSeconds(1);
            Assert.True(share.Count <= 3);
        }
        Assert.Equal(3, share.Count);
    }

    [Fact]
    public async Task ABigBodyIsSharedWhileInFlightButNotKept()
    {
        var share = Make(new Clock(), maxBody: 10);
        int loads = 0;
        Task<FetchResult> Load() { loads++; return Task.FromResult(Result(new string('x', 11))); }
        await share.GetAsync("k", Load, _ => true);
        await share.GetAsync("k", Load, _ => true);
        Assert.Equal(2, loads);
    }
}

/// widget.fetch itself (Bridge.cs) with a pretend network: the permission check stays in front.
[Collection("fetch-network")]
public class BridgeFetchTests
{
    static JsonElement Call(string url, string? method = null, object? headers = null, string? body = null) =>
        JsonSerializer.SerializeToElement(new { url, method, headers, body });

    static WidgetManifest Widget(params string[] hosts) => new() { Id = "t.w", Permissions = hosts.Select(h => "network:" + h).ToList() };
    static List<string> Allowed(WidgetManifest m) => m.Permissions.ToList();

    static Func<Task> Fake(Func<HttpRequestMessage, HttpResponseMessage> answer, out int[] counter)
    {
        var count = new int[1];
        counter = count;
        var old = WidgetBridge.Send;
        WidgetBridge.Send = req => { Interlocked.Increment(ref count[0]); return Task.FromResult(answer(req)); };
        return () => { WidgetBridge.Send = old; return Task.CompletedTask; };
    }

    static HttpResponseMessage Ok(string body) => new(HttpStatusCode.OK) { Content = new StringContent(body) };

    [Fact]
    public async Task TwoWidgetsAskingForTheSameUrlGoOverTheNetworkOnce()
    {
        var restore = Fake(_ => Ok("{\"a\":1}"), out var n);
        try
        {
            string url = "https://one.test/v1/same-" + Guid.NewGuid();
            var w1 = Widget("one.test"); var w2 = Widget("one.test");
            var r1 = await WidgetBridge.FetchAsync(w1, Allowed(w1), Call(url));
            var r2 = await WidgetBridge.FetchAsync(w2, Allowed(w2), Call(url));
            Assert.Equal(1, n[0]);
            Assert.Equal(JsonSerializer.Serialize(r1), JsonSerializer.Serialize(r2));
        }
        finally { await restore(); }
    }

    [Fact]
    public async Task AWidgetNotAllowedTheHostGetsNothingFromTheCache()
    {
        var restore = Fake(_ => Ok("private"), out var n);
        try
        {
            string url = "https://two.test/v1/x-" + Guid.NewGuid();
            var yes = Widget("two.test"); var no = Widget("other.test");
            await WidgetBridge.FetchAsync(yes, Allowed(yes), Call(url));
            await Assert.ThrowsAsync<BridgeException>(() => WidgetBridge.FetchAsync(no, Allowed(no), Call(url)));
            Assert.Equal(1, n[0]);
        }
        finally { await restore(); }
    }

    [Fact]
    public async Task ADifferentUrlOrHeaderIsAnotherRequest()
    {
        var restore = Fake(_ => Ok("x"), out var n);
        try
        {
            string url = "https://three.test/v1/q-" + Guid.NewGuid();
            var w = Widget("three.test");
            await WidgetBridge.FetchAsync(w, Allowed(w), Call(url + "?a=1"));
            await WidgetBridge.FetchAsync(w, Allowed(w), Call(url + "?a=2"));
            await WidgetBridge.FetchAsync(w, Allowed(w), Call(url + "?a=1", headers: new { Accept = "text/plain" }));
            await WidgetBridge.FetchAsync(w, Allowed(w), Call(url + "?a=1", headers: new { accept = "text/plain" })); // same as the one before
            Assert.Equal(3, n[0]);
        }
        finally { await restore(); }
    }

    [Fact]
    public async Task OnlyAPlainGetIsShared()
    {
        var restore = Fake(_ => Ok("x"), out var n);
        try
        {
            string url = "https://four.test/v1/post-" + Guid.NewGuid();
            var w = Widget("four.test");
            await WidgetBridge.FetchAsync(w, Allowed(w), Call(url, "POST", body: "a"));
            await WidgetBridge.FetchAsync(w, Allowed(w), Call(url, "POST", body: "a"));
            Assert.Equal(2, n[0]);
        }
        finally { await restore(); }
    }

    [Fact]
    public async Task ARedirectToAHostThatWidgetIsNotAllowedIsNotHandedOver()
    {
        var restore = Fake(req => req.RequestUri!.Host == "five.test"
            ? new HttpResponseMessage(HttpStatusCode.Found) { Headers = { Location = new Uri("https://inner.test/data") } }
            : Ok("inner"), out var n);
        try
        {
            string url = "https://five.test/go-" + Guid.NewGuid();
            var both = Widget("five.test", "inner.test"); var onlyFirst = Widget("five.test");
            Assert.Contains("inner", JsonSerializer.Serialize(await WidgetBridge.FetchAsync(both, Allowed(both), Call(url))));
            await Assert.ThrowsAsync<BridgeException>(() => WidgetBridge.FetchAsync(onlyFirst, Allowed(onlyFirst), Call(url)));
        }
        finally { await restore(); }
    }
}

[CollectionDefinition("fetch-network", DisableParallelization = true)]
public class FetchNetworkCollection;
