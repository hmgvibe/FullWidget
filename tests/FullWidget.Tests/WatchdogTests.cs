using FullWidget.Shell;
using Xunit;

namespace FullWidget.Tests;

/// The UI watchdog's check (Shell/Watchdog.cs), driven tick by tick with a made-up clock and a
/// "UI thread" that runs what's posted only when the test says so.
public class WatchdogTests
{
    sealed class Harness
    {
        public long Clock;
        public readonly List<Action> Queue = [];
        public readonly List<string> Warnings = [], Infos = [];
        public int Dumps;
        public readonly Watchdog.Watch Watch;

        public Harness() => Watch = new Watchdog.Watch(Queue.Add, () => Clock, Warnings.Add, Infos.Add, () => "It is in test work.", () => Dumps++);

        /// The UI thread gets to run what's waiting.
        public void Pump() { var q = Queue.ToList(); Queue.Clear(); foreach (var a in q) a(); }

        /// One second goes by, the watchdog looks.
        public void Second() { Clock += 1000; Watch.Tick(Clock); }
    }

    [Fact]
    public void Says_nothing_while_the_UI_thread_answers()
    {
        var h = new Harness();
        for (int i = 0; i < 120; i++) { h.Second(); h.Pump(); }
        Assert.Empty(h.Warnings);
        Assert.Empty(h.Infos);
        Assert.Equal(0, h.Dumps);
    }

    [Fact]
    public void Reports_a_stall_once_and_when_it_ends()
    {
        var h = new Harness();
        h.Second(); h.Pump();
        h.Second(); // a heartbeat goes out at 2 s, and the UI thread doesn't run it
        for (int i = 0; i < 4; i++) h.Second();
        Assert.Empty(h.Warnings); // 4 s late: not yet
        h.Second();
        var w = Assert.Single(h.Warnings);
        Assert.Contains("hasn't answered for 5.0 s", w);
        Assert.Contains("It is in test work.", w);
        for (int i = 0; i < 5; i++) h.Second();
        Assert.Single(h.Warnings); // said once, not every second
        h.Clock += 300;
        h.Pump(); // it answers at 12.3 s
        h.Second();
        var info = Assert.Single(h.Infos);
        Assert.Contains("answered again, after 10.3 s", info);
        Assert.Equal(0, h.Dumps); // too short for a dump
        // and it goes on watching
        h.Pump();
        for (int i = 0; i < 10; i++) { h.Second(); h.Pump(); }
        Assert.Single(h.Warnings);
    }

    [Fact]
    public void A_long_stall_gets_one_dump_a_run()
    {
        var h = new Harness();
        h.Second();
        for (int i = 0; i < 25; i++) h.Second();
        Assert.Equal(1, h.Dumps);
        h.Pump(); h.Second(); h.Pump();
        h.Second();
        for (int i = 0; i < 25; i++) h.Second(); // stuck again, as long
        Assert.Equal(2, h.Warnings.Count);
        Assert.Equal(1, h.Dumps);
    }

    [Fact]
    public void Names_what_the_UI_thread_runs()
    {
        Assert.Equal("fullwidget.clock calls system.info", Watchdog.Name("fullwidget.clock calls system.info"));
        // a lambda, and the action it was given (App.Post's shape)
        Action inner = () => Thread.Sleep(0);
        Action outer = () => inner();
        var name = Watchdog.Name(outer);
        Assert.StartsWith("WatchdogTests.Names_what_the_UI_thread_runs (a lambda) → WatchdogTests.Names_what_the_UI_thread_runs (a lambda)", name);
        // an await's continuation names its async method
        Action? continuation = null;
        using var posted = new ManualResetEventSlim();
        var sc = new Capture(a => { continuation = a; posted.Set(); });
        var prior = SynchronizationContext.Current;
        SynchronizationContext.SetSynchronizationContext(sc);
        try { _ = Waits(); }
        finally { SynchronizationContext.SetSynchronizationContext(prior); }
        Assert.True(posted.Wait(5000), "the continuation was posted");
        Assert.Equal("WatchdogTests.Waits, after an await", Watchdog.Name(continuation!));
    }

    static async Task Waits() => await Task.Delay(10);

    /// Holds on to the continuation posted to it instead of running it.
    sealed class Capture(Action<Action> got) : SynchronizationContext
    {
        public override void Post(SendOrPostCallback d, object? state)
        {
            if (state is Action a) got(a);
        }
    }
}
