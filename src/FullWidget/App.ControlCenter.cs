using FullWidget.Windows;

namespace FullWidget;

/// Arrange mode, and opening the control center.
sealed partial class App
{
    // ───────────────────────── arrange mode & control center ─────────────────────────

    /// Arrange mode: every widget shows an outline and can be moved, even if locked or click-through.
    public bool EditMode { get; private set; }

    public void SetEditMode(bool on)
    {
        if (EditMode == on) return;
        EditMode = on;
        // widgets whose monitor is missing show up in arrange mode, to be dragged somewhere else
        foreach (var w in Windows) { w.ApplyState(); w.RefreshVisibility(); }
        Config.SaveSoon(); // nothing to save, but tells listeners the state changed
    }

    ControlCenter? controlCenter;

    /// Opens (or brings back) the control center, optionally on one widget or page ("settings").
    public void OpenControlCenter(string? instanceId = null, string? page = null)
    {
        if (controlCenter == null || controlCenter.IsDisposed)
        {
            controlCenter = new ControlCenter(this);
            controlCenter.FormClosed += (_, _) =>
            {
                controlCenter = null;
                SetEditMode(false);
                // a desk being looked at goes with it (not the AI's: that's the workshop's)
                foreach (var t in pendingDesks.Keys.Where(t => deskAi?.Desk.Token != t).ToList()) CancelDesk(t);
                Trim.Soon();
            };
            controlCenter.Show();
        }
        else
        {
            if (deskOverlay is { Visible: true }) HideDeskOverlay();
            if (!controlCenter.Visible) controlCenter.Show();
            if (controlCenter.WindowState == FormWindowState.Minimized) controlCenter.WindowState = FormWindowState.Normal;
            controlCenter.Activate();
        }
        if (instanceId != null) controlCenter.Select(instanceId);
        else if (page != null) controlCenter.ShowPage(page);
    }

    static string[]? fontNames;
    public static string[] FontNames => fontNames ??= new System.Drawing.Text.InstalledFontCollection().Families
        .Select(f => f.Name).Where(n => !n.StartsWith('@')).Distinct().OrderBy(n => n, StringComparer.CurrentCulture).ToArray();

    void OnWindowLost(WidgetWindow w)
    {
        windows.Remove(w.Cfg.Id);
        if (exiting) return;
        // Typically Explorer restarted and took the desktop window with it. Retry shortly.
        var timer = new System.Windows.Forms.Timer { Interval = 1500 };
        timer.Tick += (_, _) =>
        {
            timer.Dispose();
            if (!exiting && Config.Data.Instances.Contains(w.Cfg) && !windows.ContainsKey(w.Cfg.Id)) Open(w.Cfg);
        };
        timer.Start();
    }
}
