using FullWidget.Shell;
using Xunit;

namespace FullWidget.Tests;

/// The widgets' health check (Shell/ChannelHealth.cs), tick by tick: pages that answer or not,
/// a restart, and no second restart soon after one.
public class ChannelHealthTests
{
    sealed class Harness
    {
        public DateTimeOffset Now = new(2026, 12, 21, 9, 0, 0, TimeSpan.Zero);
        public DateTimeOffset? RecoveredAt;
        public int Widgets = 3, Recovered, GaveUp;
        public bool Answering = true;
        public readonly List<long> Pings = [];
        public readonly List<string> Warn = [], Info = [];
        public readonly ChannelHealth.Check Check;

        public Harness() => Check = new ChannelHealth.Check(
            ping: n => { Pings.Add(n); return Widgets; },
            now: () => Now, recoveredAt: () => RecoveredAt,
            warn: Warn.Add, info: Info.Add,
            recover: () => Recovered++, giveUp: () => GaveUp++);

        /// One Wait goes by; the pages answer the last ping if they can.
        public void Tick()
        {
            Now += ChannelHealth.Wait;
            Check.Tick();
            if (Answering && Pings.Count > 0) Check.Answer(Pings[^1]);
        }

        public void Ticks(int n) { for (int i = 0; i < n; i++) Tick(); }
    }

    static int Round => ChannelHealth.Check.EveryTicks;

    [Fact]
    public void Pings_every_30_s_and_stays_quiet_while_pages_answer()
    {
        var h = new Harness();
        h.Ticks(Round * 10);
        Assert.Equal(10, h.Pings.Count);
        Assert.Empty(h.Warn);
        Assert.Empty(h.Info);
        Assert.Equal(0, h.Recovered);
    }

    [Fact]
    public void One_missed_ping_is_asked_again_and_not_a_restart()
    {
        var h = new Harness();
        h.Answering = false;
        h.Ticks(Round); // the ping goes out, nobody answers
        h.Tick();       // asked again
        Assert.Equal(2, h.Pings.Count);
        h.Check.Answer(h.Pings[^1]); // this time one answers
        h.Tick();
        h.Answering = true;
        Assert.Equal(0, h.Recovered);
        Assert.Contains(h.Info, l => l.StartsWith("Widgets answered again"));
    }

    [Fact]
    public void Two_missed_pings_restart_FullWidget_once()
    {
        var h = new Harness();
        h.Answering = false;
        h.Ticks(Round + 2);
        Assert.Equal(1, h.Recovered);
        Assert.Contains(h.Warn, l => l.Contains("the channel to the widgets has stopped"));
        // it took about 40 s at most from the last good answer
        Assert.True(h.Pings.Count == 2);
    }

    [Fact]
    public void An_answer_to_an_old_ping_doesnt_count()
    {
        var h = new Harness();
        h.Answering = false;
        h.Ticks(Round);
        long first = h.Pings[^1];
        h.Tick();               // the second ping is out
        h.Check.Answer(first);  // a late answer to the first one
        h.Tick();
        Assert.Equal(1, h.Recovered);
    }

    [Fact]
    public void No_second_restart_within_10_minutes_of_one()
    {
        var h = new Harness { RecoveredAt = new DateTimeOffset(2026, 12, 21, 8, 55, 0, TimeSpan.Zero) };
        h.Answering = false;
        h.Ticks(Round * 5);
        Assert.Equal(0, h.Recovered);
        Assert.Equal(1, h.GaveUp); // said once, not every round
        Assert.Single(h.Warn);
        // the pages come back by themselves: noted
        h.Answering = true;
        h.Ticks(Round);
        Assert.Contains(h.Info, l => l == "Widgets answered again");
        // long after the restart, a stop restarts again
        h.Now = h.RecoveredAt.Value + TimeSpan.FromMinutes(30);
        h.Answering = false;
        h.Ticks(Round + 2);
        Assert.Equal(1, h.Recovered);
    }

    [Fact]
    public void Nothing_to_ask_with_no_widget_on_screen_and_quiet_after_a_wake()
    {
        var h = new Harness { Widgets = 0, Answering = false };
        h.Ticks(Round * 4);
        Assert.Equal(0, h.Recovered);
        h.Widgets = 3;
        h.Check.Quiet(12); // a minute
        h.Ticks(12);
        int before = h.Pings.Count;
        h.Ticks(Round);
        Assert.Equal(before + 1, h.Pings.Count); // and then it pings again
        Assert.Equal(0, h.Recovered);
    }
}
