namespace FullWidget.Windows;

/// Gets a widget's page loaded, and keeps reloads from getting in each other's way. While a
/// navigation is on its way, WebView2's Reload() isn't safe:
///   - before the first page has arrived the web view is still on about:blank, and Reload() either
///     throws (0x8007139F) or stops that navigation and reloads about:blank, where a widget may not
///     go: the widget stayed empty for good. Switching the language while widgets were loading did it;
///   - during another reload it is ignored without a word, though the page on its way may have been
///     sent before what the second reload is for: the widget stayed in the language before last.
/// So a reload asked for meanwhile is done once the page has arrived, and a load that was stopped,
/// failed or doesn't arrive is tried again.
/// Knows nothing of WebView2 or timers, so tests can drive it (PageLoadTests).
/// `navigate`: go to the widget's page; `reload`: reload it; `wait`: call Waited in so many ms (0: don't).
sealed class PageLoad(Action navigate, Action reload, Action<int> wait, Action<string> warn, Action<string> error)
{
    /// Tries after the first one.
    public const int Max = 3;
    public const int RetryMs = 500;
    /// Long enough for a slow PC that has just started: trying again gives up what has loaded so far.
    public const int SlowMs = 30000;

    /// Loading: asked for here, and on its way. Leaving: the page there goes somewhere by itself.
    enum Stage { NotAsked, Loading, Failed, GaveUp, There, Leaving }
    Stage stage;
    ulong current; // the navigation on its way; 0 until it has begun
    int tries;
    bool again;    // a reload was asked for meanwhile

    /// The first load, once the web view is set up.
    public void Start()
    {
        tries = 0;
        Go(navigate);
    }

    void Go(Action how)
    {
        stage = Stage.Loading;
        current = 0; // the end of an earlier navigation no longer counts
        again = false;
        wait(SlowMs);
        how();
    }

    public void Reload()
    {
        switch (stage)
        {
            case Stage.There: tries = 0; Go(reload); break;
            case Stage.GaveUp: Start(); break;
            case Stage.Loading: again = true; break;
            case Stage.Leaving: again = true; wait(SlowMs); break;
            // not asked for yet, or about to be tried again: it'll load as things are by then
        }
    }

    /// A navigation to the widget's own origin began.
    public void Starting(ulong id)
    {
        current = id;
        if (stage == Stage.There) stage = Stage.Leaving;
    }

    /// A page's content is loading: from here on a reload reloads that page.
    public void Arrived()
    {
        if (stage is Stage.There or Stage.NotAsked) return;
        if (tries > 0) warn($"the page loaded after {tries} more {(tries == 1 ? "try" : "tries")}");
        Settle();
    }

    /// The page is there, and nothing is on its way.
    void Settle()
    {
        stage = Stage.There;
        tries = 0;
        wait(0);
        if (again) Go(reload);
    }

    /// A navigation ended without its page.
    public void Failed(ulong id, string why)
    {
        if (id != current) return;
        if (stage == Stage.Loading) Retry($"the page didn't load ({why})", RetryMs);
        else if (stage == Stage.Leaving) Settle(); // a link to a download, say: the page is still there
    }

    /// The time asked for with `wait` is over.
    public void Waited()
    {
        if (stage == Stage.Failed) Go(navigate);
        else if (stage == Stage.Leaving) Settle();
        else if (stage == Stage.Loading) Retry($"the page didn't load within {SlowMs / 1000} s", 0);
    }

    void Retry(string what, int inMs)
    {
        if (tries >= Max)
        {
            stage = Stage.GaveUp;
            again = false;
            wait(0);
            error($"{what}, after {Max} more tries: giving up until it's reloaded");
            return;
        }
        tries++;
        warn($"{what}; trying again ({tries}/{Max})");
        if (inMs == 0) { Go(navigate); return; }
        stage = Stage.Failed;
        wait(inMs);
    }
}
