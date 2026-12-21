using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using FullWidget.Core;

namespace FullWidget.Shell;

/// Watches the UI thread (issue #7: every widget and the tray menu stop answering at once, and
/// app.log says nothing). A thread of its own posts a heartbeat to the UI thread every second. When
/// one hasn't run after StallAfter, app.log gets how long the UI thread has been stuck and what it
/// was doing: the work it took up last, from what was posted to it (UiContext) and from the places
/// marked with Doing. When the heartbeat runs again, app.log gets how long it took. A stall past
/// DumpAfter also gets a dump of the process next to app.log, once a run, written by a second
/// FullWidget process (--dump): it shows where every thread stopped, which a log line can't.
/// Nothing is written while the UI thread keeps answering.
static class Watchdog
{
    public static readonly TimeSpan StallAfter = TimeSpan.FromSeconds(5);
    public static readonly TimeSpan DumpAfter = TimeSpan.FromSeconds(20);
    static readonly TimeSpan Every = TimeSpan.FromSeconds(1);

    public static string DumpFile => Path.Combine(Path.GetDirectoryName(Paths.LogFile)!, "hang.dmp");

    static Thread? uiThread;
    static Watch? watch;
    static volatile bool stopped;

    /// Starts watching the thread this is called on, which runs `context`'s posts.
    public static void Start(UiContext context)
    {
        uiThread = Thread.CurrentThread;
        watch = new Watch(
            post: a => context.PostUnwatched(_ => a(), null),
            now: Now,
            warn: Log.Warn,
            info: Log.Info,
            describe: Describe,
            dump: WriteDumpOfThisProcess);
        new Thread(() =>
        {
            while (!stopped)
            {
                Thread.Sleep(Every);
                // stopped at a breakpoint is not stuck
                if (!stopped && !Debugger.IsAttached) watch.Tick(Now());
            }
        }) { IsBackground = true, Name = "UI watchdog", Priority = ThreadPriority.AboveNormal }.Start();
    }

    /// No more checks: on exit, when the UI thread has other things to do than answer.
    public static void Stop() => stopped = true;

    // ───────────────────────── what the UI thread is doing ─────────────────────────

    /// A piece of work the UI thread took up: a label or the delegate it ran, and when.
    internal sealed record Work(object What, long Since);

    static Work? current;
    static readonly Work?[] recent = new Work?[8];
    static int next;
    static readonly object Gate = new();

    /// Marks what the UI thread does until the result is disposed, for app.log if it gets stuck:
    /// `using (Watchdog.Doing("…")) …`. Only the part before the first await counts; what runs after
    /// one is posted back and shows as its method. Does nothing on other threads.
    public static Scope Doing(string what) => Thread.CurrentThread == uiThread ? new Scope(Enter(what)) : default;

    public readonly struct Scope : IDisposable
    {
        readonly Work? before;
        readonly bool entered;
        internal Scope(Work? before) { this.before = before; entered = true; }
        public void Dispose() { if (entered) Volatile.Write(ref current, before); }
    }

    static Work? Enter(object what)
    {
        var w = new Work(what, Now());
        lock (Gate)
        {
            recent[next] = w;
            next = (next + 1) % recent.Length;
        }
        var before = current;
        Volatile.Write(ref current, w);
        return before;
    }

    internal static void Run(SendOrPostCallback d, object? state)
    {
        // an await's continuation comes as a shared callback with the continuation as its state
        var before = Enter(state as Delegate ?? (object)d);
        try { d(state); }
        finally { Volatile.Write(ref current, before); }
    }

    /// For app.log: what the UI thread is in, and what it took up before that.
    static string Describe()
    {
        long now = Now();
        var sb = new StringBuilder();
        var cur = Volatile.Read(ref current);
        sb.Append(cur == null
            ? "It isn't in any work FullWidget marks (a timer, a window message or a WebView2 event runs unmarked)."
            : $"It is in {Name(cur.What)}, for {Seconds(now - cur.Since)}.");
        Work?[] list;
        lock (Gate) list = Enumerable.Range(0, recent.Length).Select(i => recent[(next + i) % recent.Length]).ToArray();
        var before = list.OfType<Work>().Where(w => !ReferenceEquals(w, cur)).TakeLast(6).ToList();
        if (before.Count > 0)
            sb.Append(" Before that: ").Append(string.Join("; ", before.Select(w => $"{Name(w.What)} ({Seconds(now - w.Since)} ago)"))).Append('.');
        return sb.ToString();
    }

    static string Seconds(long ms) => (ms / 1000.0).ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) + " s";

    static readonly Regex Lambda = new(@"^<(?<m>[^>]+)>b__", RegexOptions.Compiled);
    static readonly Regex StateMachine = new(@"^<(?<m>[^>]+)>d__", RegexOptions.Compiled);

    /// A readable name for a label or a delegate: "Bridge.HandleAsync, after an await",
    /// "App.Post → App.OnWake (a lambda)".
    internal static string Name(object what, int depth = 0)
    {
        if (what is string s) return s;
        if (what is not Delegate d) return what.GetType().Name;
        var target = d.Target?.GetType();
        // an await's continuation: the state machine of the async method it belongs to
        if (target is { IsGenericType: true } && target.Name.StartsWith("AsyncStateMachineBox", StringComparison.Ordinal)
            && target.GetGenericArguments().LastOrDefault() is { } sm && StateMachine.Match(sm.Name) is { Success: true } sm1)
            return $"{Outer(sm)?.Name}.{sm1.Groups["m"].Value}, after an await";
        var m = d.Method;
        var type = Outer(m.DeclaringType);
        string name = Lambda.Match(m.Name) is { Success: true } l ? $"{type?.Name}.{l.Groups["m"].Value} (a lambda)" : $"{type?.Name}.{m.Name}";
        // a lambda that only runs another delegate it was given, as App.Post's does: name that one too
        if (depth < 2 && d.Target != null)
            foreach (var f in d.Target.GetType().GetFields(System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic))
                if (f.GetValue(d.Target) is Delegate inner && !ReferenceEquals(inner, d))
                    return name + " → " + Name(inner, depth + 1);
        return name;
    }

    /// The type a compiler-made type (a lambda's closure, an async method's state machine) belongs to.
    static Type? Outer(Type? t)
    {
        while (t != null && t.Name.StartsWith('<') && t.DeclaringType != null) t = t.DeclaringType;
        return t;
    }

    // ───────────────────────── the clock ─────────────────────────

    /// Milliseconds that don't count the time the PC sleeps, so waking up isn't a stall.
    static long Now() => QueryUnbiasedInterruptTime(out ulong t) ? (long)(t / 10_000) : Environment.TickCount64;

    [DllImport("kernel32.dll")]
    static extern bool QueryUnbiasedInterruptTime(out ulong unbiasedTime);

    // ───────────────────────── the dump ─────────────────────────

    /// Has another FullWidget process write the dump: writing one of the process it runs in can get
    /// stuck on the very lock the UI thread is waiting for.
    static void WriteDumpOfThisProcess()
    {
        string file = DumpFile;
        try
        {
            Log.Warn($"Writing a dump of FullWidget to {file}, to see where it is stuck (it can hold what FullWidget had in memory, such as what your widgets show: share it only with someone you trust)");
            using var p = Process.Start(new ProcessStartInfo(Environment.ProcessPath!)
            {
                ArgumentList = { $"--dump={Environment.ProcessId}", $"--dump-file={file}" },
                UseShellExecute = false,
                CreateNoWindow = true,
            });
            if (p == null) { Log.Warn("Couldn't start the process that writes the dump"); return; }
            if (!p.WaitForExit(120_000)) { Log.Warn("Writing the dump took over 2 minutes: left it"); return; }
            Log.Warn(p.ExitCode == 0 && File.Exists(file)
                ? $"Dump written: {file} ({new FileInfo(file).Length / (1024 * 1024)} MB)"
                : $"Writing the dump failed (exit code {p.ExitCode})");
        }
        catch (Exception ex) { Log.Error("Writing the dump failed", ex); }
    }

    /// `FullWidget.exe --dump=PID --dump-file=FILE`: writes a dump of that process (its threads,
    /// stacks and the memory they need, not every mapped file). 0 when it's written.
    public static int WriteDump(int pid, string file)
    {
        try
        {
            using var target = Process.GetProcessById(pid);
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            using var fs = new FileStream(file, FileMode.Create, FileAccess.ReadWrite, FileShare.None);
            const uint type = 0x1 | 0x4 | 0x20 | 0x200 | 0x800 | 0x1000 | 0x20000; // data segments, handles, unloaded modules, private read-write memory, memory info, thread info, ignore inaccessible memory
            return MiniDumpWriteDump(target.Handle, (uint)pid, fs.SafeFileHandle, type, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero) ? 0 : Marshal.GetLastWin32Error() | 1;
        }
        catch { return 1; }
    }

    [DllImport("dbghelp.dll", SetLastError = true)]
    static extern bool MiniDumpWriteDump(IntPtr process, uint processId, Microsoft.Win32.SafeHandles.SafeFileHandle file, uint type,
        IntPtr exceptionParam, IntPtr userStreamParam, IntPtr callbackParam);

    // ───────────────────────── the check ─────────────────────────

    /// The heartbeat and what it decides, apart from threads and clocks so tests can drive it:
    /// Tick(now) is called every second or so.
    internal sealed class Watch(Action<Action> post, Func<long> now, Action<string> warn, Action<string> info, Func<string> describe, Action? dump)
    {
        long sent, answered, sentAt, answeredAt;
        bool stalled, dumped;

        public void Tick(long t)
        {
            if (Volatile.Read(ref answered) == sent)
            {
                if (stalled)
                {
                    stalled = false;
                    info($"The UI thread answered again, after {Seconds(Volatile.Read(ref answeredAt) - sentAt)}");
                }
                long n = ++sent;
                sentAt = t;
                post(() =>
                {
                    Volatile.Write(ref answeredAt, now());
                    Volatile.Write(ref answered, n);
                });
                return;
            }
            long late = t - sentAt;
            if (!stalled && late >= StallAfter.TotalMilliseconds)
            {
                stalled = true;
                warn($"The UI thread hasn't answered for {Seconds(late)}: widgets, menus and the tray icon wait for it. {describe()}");
            }
            if (stalled && !dumped && dump != null && late >= DumpAfter.TotalMilliseconds)
            {
                dumped = true;
                dump();
            }
        }
    }
}

/// The UI thread's SynchronizationContext: WinForms' own (sealed, so held rather than derived
/// from), which also tells the watchdog what each post is while it runs. WinForms leaves a context
/// that isn't a plain SynchronizationContext in place, so it stays the thread's.
sealed class UiContext : SynchronizationContext
{
    readonly WindowsFormsSynchronizationContext inner = new();

    public override void Post(SendOrPostCallback d, object? state) => inner.Post(s => Watchdog.Run(d, s), state);
    public override void Send(SendOrPostCallback d, object? state) => inner.Send(s => Watchdog.Run(d, s), state);
    /// The watchdog's own heartbeat, which isn't work to report.
    public void PostUnwatched(SendOrPostCallback d, object? state) => inner.Post(d, state);
    /// One context for the thread: a copy would be a plain one, without the watchdog.
    public override SynchronizationContext CreateCopy() => this;
}
