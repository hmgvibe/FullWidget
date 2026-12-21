using FullWidget.Bridge;
using Xunit;

namespace FullWidget.Tests;

/// The dispatcher widgets' slow calls go through (Bridge/BridgeDispatcher.cs).
public class BridgeDispatcherTests
{
    sealed class Lines
    {
        public readonly List<string> Warn = [], Info = [];
        public BridgeDispatcher Make() => new(s => { lock (Warn) Warn.Add(s); }, s => { lock (Info) Info.Add(s); });
    }

    [Fact]
    public async Task Runs_off_the_calling_thread_and_returns()
    {
        var d = new Lines().Make();
        int caller = Environment.CurrentManagedThreadId;
        int ranOn = await d.Run("w", "m", () => Environment.CurrentManagedThreadId);
        Assert.NotEqual(caller, ranOn);
        Assert.Equal(42, await d.RunAsync("w", "m", async () => { await Task.Yield(); return 42; }));
    }

    [Fact]
    public async Task Shell_calls_get_a_single_threaded_apartment()
    {
        var d = new Lines().Make();
        Assert.Equal(ApartmentState.STA, await d.Run("w", "m", () => Thread.CurrentThread.GetApartmentState(), BridgeDispatcher.On.Shell));
        Assert.Equal(ApartmentState.MTA, await d.Run("w", "m", () => Thread.CurrentThread.GetApartmentState()));
    }

    [Fact]
    public async Task The_widgets_own_errors_come_through()
    {
        var d = new Lines().Make();
        var ex = await Assert.ThrowsAsync<BridgeException>(() => d.Run<object>("w", "m", () => throw new BridgeException("no such file")));
        Assert.Equal("no such file", ex.Message);
    }

    [Fact]
    public async Task A_call_past_its_limit_fails_alone_and_is_logged_when_it_ends()
    {
        var lines = new Lines();
        var d = lines.Make();
        using var release = new ManualResetEventSlim();
        var clock = System.Diagnostics.Stopwatch.StartNew();
        var ex = await Assert.ThrowsAsync<BridgeException>(() => d.Run("fullwidget.launcher", "shell.info", () => { release.Wait(); return 1; }, limit: TimeSpan.FromMilliseconds(200)));
        Assert.True(clock.ElapsedMilliseconds < 2000, $"gave up after {clock.ElapsedMilliseconds} ms");
        Assert.Contains("took longer than 0.2 s", ex.Message);
        Assert.Contains(lines.Warn, l => l.StartsWith("fullwidget.launcher calls shell.info: no answer in 0.2 s"));
        // another kind of call still answers meanwhile
        Assert.Equal(7, await d.Run("fullwidget.clock", "system.info", () => 7));
        release.Set();
        for (int i = 0; i < 50 && lines.Info.Count == 0; i++) await Task.Delay(20);
        Assert.Contains(lines.Info, l => l.StartsWith("fullwidget.launcher calls shell.info: ended after"));
    }

    [Fact]
    public async Task While_calls_of_one_kind_are_stuck_more_of_it_fail_at_once()
    {
        var d = new Lines().Make();
        using var release = new ManualResetEventSlim();
        for (int i = 0; i < BridgeDispatcher.MaxStuck; i++)
            await Assert.ThrowsAsync<BridgeException>(() => d.Run("w", "shell.info", () => { release.Wait(); return 0; }, BridgeDispatcher.On.Shell, TimeSpan.FromMilliseconds(50)));
        bool started = false;
        var ex = await Assert.ThrowsAsync<BridgeException>(() => d.Run("w", "shell.info", () => { started = true; return 0; }));
        Assert.False(started);
        Assert.Contains("not answering right now", ex.Message);
        Assert.Equal(1, await d.Run("w", "system.info", () => 1)); // other kinds go on
        // once they end, the kind works again
        release.Set();
        for (int i = 0; i < 100; i++)
        {
            try { Assert.Equal(2, await d.Run("w", "shell.info", () => 2)); return; }
            catch (BridgeException) { await Task.Delay(20); }
        }
        Assert.Fail("shell.info stayed refused after the stuck calls ended");
    }

    [Fact]
    public async Task A_slow_call_that_finishes_is_logged()
    {
        var lines = new Lines();
        var d = lines.Make();
        // SlowAfter is 2 s: a call a bit over it, well within the limit
        await d.Run("w", "files.list", () => { Thread.Sleep(BridgeDispatcher.SlowAfter + TimeSpan.FromMilliseconds(100)); return 0; });
        Assert.Contains(lines.Warn, l => l.StartsWith("w calls files.list: took 2."));
    }
}
