#if DEBUG
using Microsoft.Web.WebView2.Core;

namespace FullWidget.Windows;

/// For testing pages that don't load ("test-load ask|early|reload|stop|off", or FULLWIDGET_TEST_LOAD for
/// the pages opened at the start; tests/e2e/page-load.mjs): what goes wrong with the first navigation
/// of every page opened from then on, once each.
///   ask     the widget is told to reload while its page is still on its way, as when the language changes
///   early   the same, before the navigation has even begun
///   reload  the web view reloads by itself then, as with F5
///   stop    the navigation is stopped
static class LoadFault
{
    public static string Kind = Environment.GetEnvironmentVariable("FULLWIDGET_TEST_LOAD") ?? "off";

    /// `reload`: the widget's own Reload, null for a page of FullWidget's.
    public static void Attach(CoreWebView2 c, Action? reload = null)
    {
        string kind = Kind;
        if (kind == "off" || (reload == null && kind is "ask" or "early")) return;
        var ui = SynchronizationContext.Current!;
        bool done = false;
        if (kind == "stop")
            c.NavigationStarting += (_, _) => { if (!done) ui.Post(_ => c.Stop(), null); done = true; };
        else if (kind is "ask" or "reload")
            c.NavigationStarting += (_, _) =>
            {
                if (done) return;
                done = true;
                // for the first moments a reload throws (0x8007139F); the first one that doesn't is the one that stops the navigation
                var t = new System.Windows.Forms.Timer { Interval = 15 };
                t.Tick += (_, _) =>
                {
                    if (c.Source != "about:blank") { t.Dispose(); return; } // the page was quicker
                    try { if (kind == "ask") reload!(); else c.Reload(); }
                    catch (Exception ex) when (ex is InvalidOperationException or System.Runtime.InteropServices.COMException) { return; }
                    t.Dispose();
                };
                t.Start();
            };
    }
}
#endif
