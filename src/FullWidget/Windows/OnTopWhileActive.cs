using System.Text;
using static FullWidget.Native.Win32;

namespace FullWidget.Windows;

/// The control center and the AI workshop: widgets set to "always on top" would cover their
/// buttons, so while the user works in one it is on top of them too. Once another app is active
/// it goes back to normal, behind that app. Only taking "on top" away (HWND_NOTOPMOST) would put it
/// above every normal window, the one just clicked included: clicking a window behind it wouldn't
/// bring that window forward.
static class OnTopWhileActive
{
    public static void Activated(Form f) => f.TopMost = true;

    public static void Deactivated(Form f)
    {
        f.TopMost = false;
        // the app being activated is in front once this message is done
        f.BeginInvoke(() => BehindForeground(f));
    }

    static void BehindForeground(Form f)
    {
        if (f.IsDisposed || !f.IsHandleCreated || Form.ActiveForm == f) return;
        var fg = GetForegroundWindow();
        if (fg == IntPtr.Zero || fg == f.Handle) return;
        // FullWidget's own windows (a widget, a menu, the other window) arrange themselves
        GetWindowThreadProcessId(fg, out var pid);
        if (pid == (uint)Environment.ProcessId) return;
        // an always-on-top app, or the desktop and the taskbar: behind those it would be on top or out of sight
        if ((GetWindowLongPtr(fg, GWL_EXSTYLE).ToInt64() & WS_EX_TOPMOST) != 0) return;
        var cls = new StringBuilder(64);
        GetClassName(fg, cls, cls.Capacity);
        if (cls.ToString() is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd") return;
        SetWindowPos(f.Handle, fg, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    }
}
