using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// The drawn menus (tray and right-click), made when wanted and let go when idle.
sealed partial class App
{
    // ───────────────────────── menus ─────────────────────────

    // The menu's page is made when a menu is wanted (or the mouse rests on the tray icon), and
    // let go after three idle minutes: kept around, it costs a renderer process (~18 MB) for
    // something used now and then. Made fresh it opens in about 0.3 s instead of 0.04 s.
    MenuPopup? menu;
    readonly System.Windows.Forms.Timer menuIdle = new() { Interval = 180_000 };

    public void ShowMenu(Func<List<PopItem>> build, Point at, bool fromTray)
    {
        if (Env == null) { Log.Warn("Menu not ready yet"); return; }
        menuIdle.Stop();
        WarmMenu().Open(build, at, fromTray);
    }

    /// The menu window, made now if it isn't there; it is let go again after three idle minutes.
    public MenuPopup WarmMenu()
    {
        if (menu == null || menu.IsDisposed)
        {
            var m = menu = new MenuPopup(this);
            m.Closed += () => { if (menu == m) { menuIdle.Stop(); menuIdle.Start(); } };
            _ = InitMenuAsync(m);
            menuIdle.Stop();
            menuIdle.Start();
        }
        return menu;
    }

    async Task InitMenuAsync(MenuPopup m)
    {
        try { await m.InitAsync(); }
        catch (Exception ex) { Log.Error("Menu: could not create its page", ex); if (menu == m) menu = null; m.Dispose(); }
    }

    void ReleaseMenu()
    {
        menuIdle.Stop();
        if (menu == null || menu.Visible) return;
        menu.Dispose();
        menu = null;
        Trim.Soon();
    }

    public void ShowInstanceMenu(WidgetWindow w) => ShowMenu(() => Menus.ForInstance(this, w), Cursor.Position, fromTray: false);
}
