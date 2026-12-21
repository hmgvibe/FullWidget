using System.Collections.Concurrent;
using System.Diagnostics;
using FullWidget.Core;

namespace FullWidget.Bridge;

/// Where a widget's call that touches the disk, the system or the network runs: off the UI thread,
/// with a time limit, and in app.log when it is slow (issue #7: one stuck call must not stop every
/// widget). When a call runs out of time, only the widget that made it gets an error; the work goes
/// on in the background, and app.log says when it finally ends. While a few calls of one kind are
/// still stuck that way, more of that kind fail at once instead of stranding more threads.
sealed class BridgeDispatcher(Action<string>? warn = null, Action<string>? info = null)
{
    /// How long a call may take unless it says otherwise.
    public static readonly TimeSpan DefaultLimit = TimeSpan.FromSeconds(10);
    /// A call that takes longer than this is written to app.log even when it finishes in time.
    public static readonly TimeSpan SlowAfter = TimeSpan.FromSeconds(2);
    /// Stuck calls of one kind (past their time, still running) before more of that kind fail at once.
    public const int MaxStuck = 3;

    readonly Action<string> warn = warn ?? Log.Warn;
    readonly Action<string> info = info ?? Log.Info;
    readonly ConcurrentDictionary<string, int> stuck = new();

    /// Where the work runs.
    public enum On
    {
        /// A thread-pool thread: plain .NET work, files, the network.
        Pool,
        /// A thread of its own in a single-threaded COM apartment: anything that goes through the
        /// Windows shell (icons, opening files and links), which loads other programs' shell
        /// extensions and wants such a thread.
        Shell,
    }

    /// Runs `work` away from the UI thread. `who` and `method` name the call in app.log
    /// ("fullwidget.launcher", "shell.info").
    public Task<T> Run<T>(string who, string method, Func<T> work, On on = On.Pool, TimeSpan? limit = null) =>
        Limit(who, method, () => on == On.Shell ? OnShellThread(work) : Task.Run(work), limit);

    /// Runs `work`, which is already asynchronous, from a thread-pool thread (so even the part before
    /// its first await doesn't hold up the UI thread), with a time limit.
    public Task<T> RunAsync<T>(string who, string method, Func<Task<T>> work, TimeSpan? limit = null) =>
        Limit(who, method, () => Task.Run(work), limit);

    /// Puts a time limit on asynchronous work that has to start on the UI thread (Windows' media
    /// session API, for one), and logs it when slow.
    public async Task<T> Limit<T>(string who, string method, Func<Task<T>> start, TimeSpan? limit = null)
    {
        var max = limit ?? DefaultLimit;
        if (stuck.TryGetValue(method, out int n) && n >= MaxStuck)
            throw new BridgeException($"'{method}' is not answering right now (earlier calls are still waiting on Windows); try again later");
        var clock = Stopwatch.StartNew();
        var task = start();
        if (await Task.WhenAny(task, Task.Delay(max)) != task)
        {
            stuck.AddOrUpdate(method, 1, (_, c) => c + 1);
            warn($"{who} calls {method}: no answer in {Seconds(max)}, so the widget got an error; it goes on in the background");
            _ = task.ContinueWith(t =>
            {
                stuck.AddOrUpdate(method, 0, (_, c) => Math.Max(0, c - 1));
                info($"{who} calls {method}: ended after {Seconds(clock.Elapsed)}{(t.IsFaulted ? $" ({t.Exception?.InnerException?.Message})" : "")}");
            }, TaskScheduler.Default);
            throw new BridgeException($"'{method}' took longer than {Seconds(max)}");
        }
        if (clock.Elapsed >= SlowAfter) warn($"{who} calls {method}: took {Seconds(clock.Elapsed)}");
        return await task;
    }

    static Task<T> OnShellThread<T>(Func<T> work)
    {
        var done = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        var t = new Thread(() =>
        {
            try { done.SetResult(work()); }
            catch (Exception ex) { done.SetException(ex); }
        }) { IsBackground = true, Name = "shell call" };
        t.SetApartmentState(ApartmentState.STA);
        t.Start();
        return done.Task;
    }

    static string Seconds(TimeSpan t) => t.TotalSeconds.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " s";
}
