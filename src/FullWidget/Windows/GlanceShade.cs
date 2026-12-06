using static FullWidget.Native.Win32;

namespace FullWidget.Windows;

/// 一瞥's shade (App.Glance.cs): a light darkness over one screen, under the widgets lifted above
/// everything, so they read clearly whatever is open. A click on it or Esc puts them back.
sealed class GlanceShade : Form
{
    const double Dark = 0.42;
    const int FadeMs = 140;

    readonly Action end;
    readonly Rectangle screen;
    readonly System.Windows.Forms.Timer fade = new() { Interval = 15 };
    long fadeFrom;
    bool leaving;

    public GlanceShade(Rectangle screen, Action end)
    {
        this.screen = screen;
        this.end = end;
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        StartPosition = FormStartPosition.Manual;
        TopMost = true;
        BackColor = Color.Black;
        Opacity = 0;
        KeyPreview = true;
        Bounds = screen;
        fade.Tick += (_, _) => Step();
    }

    // not in Alt+Tab
    protected override CreateParams CreateParams
    {
        get { var cp = base.CreateParams; cp.ExStyle |= WS_EX_TOOLWINDOW; return cp; }
    }

    protected override void OnLoad(EventArgs e)
    {
        base.OnLoad(e);
        // onto a screen with another scale, Windows resizes it on the way: put it right once it's there
        if (Bounds != screen) Bounds = screen;
    }

    protected override void OnShown(EventArgs e)
    {
        base.OnShown(e);
        fadeFrom = Environment.TickCount64;
        fade.Start();
    }

    /// Fades out, then closes.
    public void Away()
    {
        if (leaving || IsDisposed) return;
        leaving = true;
        fadeFrom = Environment.TickCount64;
        fade.Start();
    }

    void Step()
    {
        double t = Math.Clamp((Environment.TickCount64 - fadeFrom) / (double)FadeMs, 0, 1);
        double eased = 1 - Math.Pow(1 - t, 3);
        Opacity = Dark * (leaving ? 1 - eased : eased);
        if (t < 1) return;
        fade.Stop();
        if (leaving) Close();
    }

    protected override void OnMouseDown(MouseEventArgs e) { base.OnMouseDown(e); end(); }

    protected override void OnKeyDown(KeyEventArgs e)
    {
        base.OnKeyDown(e);
        if (e.KeyCode == Keys.Escape) end();
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing) fade.Dispose();
        base.Dispose(disposing);
    }
}
