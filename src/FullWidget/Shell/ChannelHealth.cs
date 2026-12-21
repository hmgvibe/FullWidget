using FullWidget.Core;
using FullWidget.Windows;

namespace FullWidget.Shell;

/// Checks that the widgets' pages still answer FullWidget (issue #7: every widget and the tray menu
/// stop answering at once, while the UI thread itself runs on). Every 30 s each widget on screen gets
/// a ping; one answer is enough. When none answers, it asks again 5 s later; when still none answers,
/// the channel has stopped: FullWidget restarts (--recovered) and the new copy says so once in the
/// tray. If it stops again within 10 minutes of such a restart, FullWidget doesn't restart by itself
/// (no loop of restarts): app.log and the tray say so, and clicking that notice restarts it.
sealed class ChannelHealth : IDisposable
{
    public static readonly TimeSpan Every = TimeSpan.FromSeconds(30);
    public static readonly TimeSpan Wait = TimeSpan.FromSeconds(5);
    public static readonly TimeSpan NoSecondRestartWithin = TimeSpan.FromMinutes(10);

    /// When this copy was started because the channel had stopped (--recovered=unix seconds).
    public static DateTimeOffset? RecoveredAt { get; set; }

    readonly System.Windows.Forms.Timer timer = new();
    readonly Check check;

    /// `windows`: the widgets to ping; `restart`: restarts FullWidget with the given extra arguments.
    public ChannelHealth(Func<IEnumerable<WidgetWindow>> windows, Action<string> restart, Action<string, Action?> balloon)
    {
        var wait = Wait;
#if DEBUG
        // for testing (tests/e2e/channel.mjs): a ping every this many ms, answered within a fifth of it
        if (int.TryParse(Environment.GetEnvironmentVariable("FULLWIDGET_HEALTH_EVERY_MS"), out int ms) && ms >= 500)
            wait = TimeSpan.FromMilliseconds(ms / 6.0);
#endif
        string Again() => $"--recovered={DateTimeOffset.UtcNow.ToUnixTimeSeconds()}";
        check = new Check(
            ping: n =>
            {
                int sent = 0;
                foreach (var w in windows())
                    if (w.CanAnswer) { w.Send("__ping", n); sent++; }
                return sent;
            },
            now: () => DateTimeOffset.UtcNow,
            recoveredAt: () => RecoveredAt,
            warn: Log.Warn,
            info: Log.Info,
            recover: () => restart(Again()),
            giveUp: () => balloon(Strings.WidgetsStoppedAgain, () => restart(Again())));
        timer.Interval = (int)wait.TotalMilliseconds;
        timer.Tick += (_, _) => check.Tick();
        timer.Start();
    }

    /// A widget's page answered ping `n`.
    public void Answer(long n) => check.Answer(n);

    /// Pages may be slow for a while (just woke up, just unlocked): no checks for this long.
    public void Quiet(TimeSpan time) => check.Quiet((int)Math.Ceiling(time / TimeSpan.FromMilliseconds(timer.Interval)));

    public void Dispose()
    {
        timer.Stop();
        timer.Dispose();
    }

    /// What the checks decide, apart from timers and windows so tests can drive it: Tick() is called
    /// every Wait, and pings go out every Every / Wait ticks.
    internal sealed class Check(Func<long, int> ping, Func<DateTimeOffset> now, Func<DateTimeOffset?> recoveredAt,
        Action<string> warn, Action<string> info, Action recover, Action giveUp)
    {
        public static int EveryTicks => (int)(Every / Wait);

        long seq;
        int ticks, quiet, attempt;
        bool waiting, answered, gaveUp;

        public void Answer(long n) { if (n == Volatile.Read(ref seq)) answered = true; }

        public void Quiet(int forTicks) { quiet = Math.Max(quiet, forTicks); waiting = false; ticks = 0; }

        public void Tick()
        {
            if (waiting)
            {
                if (answered)
                {
                    // and on to counting this tick toward the next ping, so they stay 30 s apart
                    waiting = false;
                    if (attempt > 1 || gaveUp) info($"Widgets answered again{(gaveUp ? "" : " (after a ping that none answered)")}");
                    gaveUp = false;
                }
                else if (attempt == 1)
                {
                    attempt = 2;
                    Send();
                    return;
                }
                else
                {
                    waiting = false;
                    Stopped();
                    return;
                }
            }
            if (quiet > 0) { quiet--; return; }
            if (++ticks < EveryTicks) return;
            ticks = 0;
            attempt = 1;
            Send();
        }

        /// Two pings in a row that no page answered.
        void Stopped()
        {
            if (gaveUp) return;
            if (recoveredAt() is { } at && now() - at < NoSecondRestartWithin)
            {
                gaveUp = true;
                warn($"No widget answered two pings {Wait.TotalSeconds:0} s apart again, {(now() - at).TotalMinutes:0} min after FullWidget restarted for it: not restarting again (issue #7)");
                giveUp();
                return;
            }
            warn($"No widget answered two pings {Wait.TotalSeconds:0} s apart: the channel to the widgets has stopped (issue #7). Restarting FullWidget");
            recover();
        }

        void Send()
        {
            answered = false;
            Volatile.Write(ref seq, seq + 1);
            // no widget on screen to ask: nothing to tell
            waiting = ping(seq) > 0;
        }
    }
}
