using FullWidget.Core;
using FullWidget.Windows;

namespace FullWidget;

/// 一瞥 (Shell/Hotkeys.Glance): every widget that's on comes above every window for a look, over
/// a light shade; pressed again, Esc, a click on the shade or another program used, and they all go
/// back. Nothing is saved: like calling up the notes, it's only for the moment.
sealed partial class App
{
    List<GlanceShade>? glance;
    readonly System.Windows.Forms.Timer glanceWatch = new() { Interval = 300 };
    IntPtr glanceFrom;   // the window in front when it began
    bool glanceHadFocus; // ours took the keyboard since

    public bool Glancing => glance != null;

    public void Glance()
    {
        if (glance != null) { EndGlance(); return; }
        var shown = Windows.ToList();
        if (shown.Count == 0) return;
        glanceFrom = Native.Win32.GetForegroundWindow();
        glanceHadFocus = false;
        // one shade per screen, so each takes that screen's scale
        glance = Screen.AllScreens.Select(s => new GlanceShade(s.Bounds, EndGlance)).ToList();
        foreach (var g in glance) g.Show();
        // the shade under the mouse takes the keyboard (Esc); allowed: the shortcut's key press is ours
        var here = Screen.FromPoint(Cursor.Position).Bounds;
        (glance.FirstOrDefault(g => g.Bounds == here) ?? glance[0]).Activate();
        // the widgets above the shades
        foreach (var w in shown) w.Glance(true);
        if (glanceWatch.Tag == null)
        {
            glanceWatch.Tag = true;
            glanceWatch.Tick += (_, _) => WatchGlance();
        }
        glanceWatch.Start();
        Config.Notify();
        Log.Info($"一瞥: {shown.Count} widget(s) up");
    }

    public void EndGlance()
    {
        if (glance == null) return;
        var shades = glance;
        glance = null;
        glanceWatch.Stop();
        foreach (var w in Windows) w.Glance(false);
        foreach (var g in shades) g.Away();
        Config.Notify();
        Log.Info("一瞥: over");
    }

    /// Another program was brought forward (Alt+Tab, the taskbar, a notification): the look is over.
    /// Our own windows (a widget clicked, the control center) don't end it. When the shade couldn't
    /// take the keyboard (Windows didn't let it), the program that kept it doesn't end it either.
    void WatchGlance()
    {
        var fg = Native.Win32.GetForegroundWindow();
        if (fg == IntPtr.Zero) return;
        Native.Win32.GetWindowThreadProcessId(fg, out uint pid);
        if (pid == Environment.ProcessId) { glanceHadFocus = true; return; }
        if (glanceHadFocus || fg != glanceFrom) EndGlance();
    }
}
