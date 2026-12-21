using System.Runtime.InteropServices;
using System.Text;
using FullWidget.Core;
using FullWidget.Native;
using FullWidget.Windows;

namespace FullWidget.Shell;

/// Widgets under another app's window stop drawing (ST-07: covered by a maximized window they cost
/// as much as in plain sight, about 0.5% of a core each for animated ones; WebView2 doesn't notice
/// on its own). A widget counts as covered when one window above it, opaque and in sight, takes in
/// its whole card. Its page keeps running (timers, sound, notifications), only drawing stops, and
/// its window stays where it is (WidgetWindow.SetCovered).
///
/// Covering waits for two checks in a row (about 3 s), so windows passing over don't flicker the
/// widgets. Uncovering can't wait: the moment the window over them is minimized, closed, moved,
/// hidden or sent back, the widgets draw again. While some are covered, events from that window
/// (and any change of the foreground window) say so at once; the 1.5 s check is the fallback.
sealed class CoverWatch : IDisposable
{
    /// One top-level window, top to bottom. `Cover`: the part of the screen it hides, if it hides
    /// what's under it (null for the widgets themselves).
    internal readonly record struct Top(IntPtr Handle, Rectangle? Cover);

    /// The widgets (by window) whose card is wholly inside one cover above it, and that cover.
    internal static Dictionary<IntPtr, IntPtr> Find(IEnumerable<Top> topDown, IReadOnlyDictionary<IntPtr, Rectangle> cards)
    {
        var found = new Dictionary<IntPtr, IntPtr>();
        var covers = new List<(IntPtr Handle, Rectangle Rect)>();
        int left = cards.Count;
        if (left == 0) return found;
        foreach (var t in topDown)
        {
            if (cards.TryGetValue(t.Handle, out var card))
            {
                foreach (var c in covers)
                    if (c.Rect.Contains(card)) { found[t.Handle] = c.Handle; break; }
                if (--left == 0) break; // the windows under the last widget don't matter
            }
            else if (t.Cover is { } r && r.Width > 0 && r.Height > 0) covers.Add((t.Handle, r));
        }
        return found;
    }

    // ── the windows on screen ──

    const int GWL_EXSTYLE = -20, DWMWA_EXTENDED_FRAME_BOUNDS = 9, DWMWA_CLOAKED = 14;
    const long WS_EX_LAYERED = 0x80000, WS_EX_TRANSPARENT = 0x20;
    // a window that isn't maximized has rounded corners (Windows 11): a card in a corner may peek out
    const int Corner = 8;
    static readonly HashSet<string> ShellClasses = new() { "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd" };

    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out Win32.RECT value, int size);
    [DllImport("user32.dll")] static extern IntPtr GetTopWindow(IntPtr hwnd);

    /// What `hwnd` hides of the screen, or null: not in sight, see-through, ours, or the desktop.
    static Rectangle? CoverOf(IntPtr hwnd)
    {
        if (!Win32.IsWindowVisible(hwnd) || Win32.IsIconic(hwnd)) return null;
        if ((Win32.GetWindowLongPtr(hwnd, GWL_EXSTYLE).ToInt64() & (WS_EX_LAYERED | WS_EX_TRANSPARENT)) != 0) return null; // may let what's under it show
        if (DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, out int cloaked, 4) == 0 && cloaked != 0) return null; // another virtual desktop, a hidden UWP frame
        Win32.GetWindowThreadProcessId(hwnd, out uint pid);
        if (pid == Environment.ProcessId) return null; // our own: the control center, a menu, other widgets
        var cls = new StringBuilder(64);
        Win32.GetClassName(hwnd, cls, cls.Capacity);
        if (ShellClasses.Contains(cls.ToString())) return null; // Show desktop has its own handling (Shell/ShowDesktop.cs)
        // the frame as drawn: GetWindowRect also counts the invisible resize borders
        if (DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, out Win32.RECT r, Marshal.SizeOf<Win32.RECT>()) != 0
            && !Win32.GetWindowRect(hwnd, out r)) return null;
        var rect = Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
        if (!Win32.IsZoomed(hwnd)) rect.Inflate(-Corner, -Corner);
        return rect.Width > 0 && rect.Height > 0 ? rect : null;
    }

    static IEnumerable<Top> OnScreen(IReadOnlySet<IntPtr> cards)
    {
        for (var h = GetTopWindow(IntPtr.Zero); h != IntPtr.Zero; h = Win32.GetWindow(h, 2 /* GW_HWNDNEXT */))
            yield return cards.Contains(h) ? new Top(h, null) : new Top(h, CoverOf(h));
    }

    // ── watching ──

    readonly Func<IEnumerable<WidgetWindow>> widgets;
    readonly Func<bool> enabled;
    /// covered widgets → the window over them
    readonly Dictionary<WidgetWindow, IntPtr> covered = new();
    /// seen covered at the last check, not yet covered: the second check in a row covers them
    readonly HashSet<WidgetWindow> pending = new();

    public CoverWatch(Func<IEnumerable<WidgetWindow>> widgets, Func<bool> enabled)
    {
        this.widgets = widgets;
        this.enabled = enabled;
        proc = OnEvent;
    }

    public int CoveredCount => covered.Count;

    /// The widgets that can be covered now, by window.
    Dictionary<IntPtr, WidgetWindow> Candidates() =>
        widgets().Where(w => w.Handle != IntPtr.Zero && !w.IsHidden && w.Preview == null && !w.Glancing && !w.Peeking)
            .GroupBy(w => w.Handle).ToDictionary(g => g.Key, g => g.First());

    /// The regular check (every 1.5 s, App.cs): covers what has been under a window twice in a row,
    /// uncovers what no longer is.
    public void Check()
    {
        if (!enabled()) { UncoverAll(); return; }
        var now = Look();
        foreach (var w in covered.Keys.ToList())
            if (!now.ContainsKey(w)) Uncover(w);
        foreach (var w in pending.ToList())
            if (!now.ContainsKey(w)) pending.Remove(w);
        int before = covered.Count;
        foreach (var (w, over) in now)
        {
            if (covered.ContainsKey(w)) { covered[w] = over; continue; }
            if (pending.Remove(w)) { covered[w] = over; w.SetCovered(true); }
            else pending.Add(w);
        }
        if (covered.Count != before) Changed(before);
        else Hook(); // the same widgets may be under another program's window now
    }

    /// Something happened to a window over widgets: uncover whatever it no longer covers, now.
    /// Never covers: that waits for the regular check.
    void Recheck()
    {
        if (covered.Count == 0) return;
        int before = covered.Count;
        var now = Look();
        foreach (var w in covered.Keys.ToList())
            if (!now.ContainsKey(w)) Uncover(w);
        if (covered.Count != before) Changed(before);
    }

    Dictionary<WidgetWindow, IntPtr> Look()
    {
        var cands = Candidates();
        if (cands.Count == 0) return new();
        var cards = cands.ToDictionary(kv => kv.Key, kv => kv.Value.CardRect());
        return Find(OnScreen(cards.Keys.ToHashSet()), cards).ToDictionary(kv => cands[kv.Key], kv => kv.Value);
    }

    void Uncover(WidgetWindow w)
    {
        covered.Remove(w);
        pending.Remove(w);
        w.SetCovered(false);
    }

    /// Off in the settings, or FullWidget is closing.
    public void UncoverAll()
    {
        int before = covered.Count;
        foreach (var w in covered.Keys.ToList()) Uncover(w);
        pending.Clear();
        if (before != 0) Changed(before);
    }

    /// A widget that moved, or went away, is looked at afresh.
    public void Forget(WidgetWindow w)
    {
        pending.Remove(w);
        if (covered.ContainsKey(w)) { int before = covered.Count; Uncover(w); Changed(before); }
    }

    void Changed(int before)
    {
        if (before == 0 || covered.Count == 0)
            Log.Info(covered.Count > 0 ? $"Covered: {covered.Count} widget(s) under {Describe(covered.Values.First())} stop drawing" : "Uncovered: widgets draw again");
        Hook();
    }

    /// "Chrome_WidgetWin_1 (chrome)": the window's class and program, never its title (a document's name).
    static string Describe(IntPtr hwnd)
    {
        var cls = new StringBuilder(64);
        Win32.GetClassName(hwnd, cls, cls.Capacity);
        Win32.GetWindowThreadProcessId(hwnd, out uint pid);
        string program;
        try { using var proc = System.Diagnostics.Process.GetProcessById((int)pid); program = proc.ProcessName; }
        catch (Exception) { program = "?"; }
        return $"{cls} ({program})";
    }

    // ── events from the windows over widgets ──

    const uint EVENT_SYSTEM_FOREGROUND = 0x0003, EVENT_SYSTEM_MINIMIZESTART = 0x0016,
        EVENT_OBJECT_DESTROY = 0x8001, EVENT_OBJECT_HIDE = 0x8003,
        EVENT_OBJECT_LOCATIONCHANGE = 0x800B, EVENT_OBJECT_CLOAKED = 0x8017, WINEVENT_OUTOFCONTEXT = 0;
    delegate void WinEventProc(IntPtr hook, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time);
    [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint min, uint max, IntPtr module, WinEventProc proc, uint pid, uint tid, uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr hook);

    readonly WinEventProc proc; // kept: the hooks call it for as long as they live
    readonly List<IntPtr> hooks = new();
    uint[] hookedFor = [];

    /// While widgets are covered: the foreground changing and a window being minimized, anywhere;
    /// and moves, hides, closes and cloaks in the programs whose windows cover them.
    void Hook()
    {
        var pids = covered.Values.Distinct().Select(h => { Win32.GetWindowThreadProcessId(h, out uint pid); return pid; })
            .Where(p => p != 0).Distinct().Order().ToArray();
        if (pids.SequenceEqual(hookedFor) && (hooks.Count > 0) == (covered.Count > 0)) return;
        Unhook();
        if (covered.Count == 0) return;
        hookedFor = pids;
        Add(EVENT_SYSTEM_FOREGROUND, 0);
        Add(EVENT_SYSTEM_MINIMIZESTART, 0);
        foreach (var pid in pids)
        {
            Add(EVENT_OBJECT_DESTROY, pid);
            Add(EVENT_OBJECT_HIDE, pid);
            Add(EVENT_OBJECT_LOCATIONCHANGE, pid);
            Add(EVENT_OBJECT_CLOAKED, pid);
        }

        void Add(uint ev, uint pid)
        {
            var h = SetWinEventHook(ev, ev, IntPtr.Zero, proc, pid, 0, WINEVENT_OUTOFCONTEXT);
            if (h != IntPtr.Zero) hooks.Add(h);
        }
    }

    void Unhook()
    {
        foreach (var h in hooks) UnhookWinEvent(h);
        hooks.Clear();
        hookedFor = [];
    }

    void OnEvent(IntPtr hook, uint ev, IntPtr hwnd, int obj, int child, uint thread, uint time)
    {
        try
        {
            if (covered.Count == 0) return;
            if (ev == EVENT_SYSTEM_FOREGROUND) { Recheck(); return; }
            if (obj != 0 /* OBJID_WINDOW */ || child != 0 || !covered.ContainsValue(hwnd)) return; // carets, controls, other windows
            if (ev == EVENT_SYSTEM_MINIMIZESTART || ev == EVENT_OBJECT_HIDE || ev == EVENT_OBJECT_DESTROY || ev == EVENT_OBJECT_CLOAKED)
            {
                // on its way out (a minimized window still has its place for a moment): no need to look
                int before = covered.Count;
                foreach (var w in covered.Where(kv => kv.Value == hwnd).Select(kv => kv.Key).ToList()) Uncover(w);
                Changed(before);
            }
            else
            {
                // moved, resized or restored: more to do only once it no longer takes in one of its
                // widgets (dragged around over them, it goes on covering them)
                var r = CoverOf(hwnd);
                if (covered.Any(kv => kv.Value == hwnd && !(r is { } c && c.Contains(kv.Key.CardRect())))) Recheck();
            }
        }
        catch (Exception ex) { Log.Error("Cover event failed", ex); }
    }

    public void Dispose()
    {
        Unhook();
        covered.Clear();
        pending.Clear();
    }
}
