using FullWidget.Windows;
using Xunit;

namespace FullWidget.Tests;

/// Loading a widget's page (Windows/PageLoad.cs), event by event: reloads asked for while a page is
/// still on its way, a navigation that is stopped, one that never arrives.
public class PageLoadTests
{
    sealed class Harness
    {
        public int Navigated, Reloaded, Waiting;
        public ulong Id = 10;
        public readonly List<string> Warn = [], Error = [];
        public readonly PageLoad Load;

        public Harness() => Load = new PageLoad(() => Navigated++, () => Reloaded++, ms => Waiting = ms, Warn.Add, Error.Add);

        /// The last navigation asked for begins.
        public ulong Begin() { Load.Starting(++Id); return Id; }
        public void Fail(ulong id) => Load.Failed(id, "ConnectionAborted");
        public void Tick() { Assert.True(Waiting > 0, "nothing was waited for"); Waiting = 0; Load.Waited(); }
    }

    [Fact]
    public void Loads_once_and_then_reloads_when_asked()
    {
        var h = new Harness();
        h.Load.Start();
        h.Begin();
        h.Load.Arrived();
        Assert.Equal((1, 0, 0), (h.Navigated, h.Reloaded, h.Waiting));
        h.Load.Reload();
        Assert.Equal((1, 1, PageLoad.SlowMs), (h.Navigated, h.Reloaded, h.Waiting));
        h.Begin();
        h.Load.Arrived();
        Assert.Equal((1, 1, 0), (h.Navigated, h.Reloaded, h.Waiting));
        Assert.Empty(h.Warn);
    }

    [Fact]
    public void Reloads_during_a_reload_come_down_to_one_more_after_it()
    {
        var h = new Harness();
        h.Load.Start();
        h.Begin();
        h.Load.Arrived();
        h.Load.Reload();
        h.Load.Reload(); // the first one hasn't begun: WebView2 would ignore this one
        h.Begin();
        h.Load.Reload(); // nor has it arrived, and it may have been sent already
        Assert.Equal(1, h.Reloaded);
        h.Load.Arrived();
        Assert.Equal(2, h.Reloaded);
        h.Begin();
        h.Load.Arrived();
        Assert.Equal((1, 2, 0), (h.Navigated, h.Reloaded, h.Waiting));
    }

    [Fact]
    public void A_page_that_goes_somewhere_by_itself_is_left_to_it()
    {
        var h = new Harness();
        h.Load.Start();
        h.Begin();
        h.Load.Arrived();
        h.Fail(h.Begin()); // a link to a download: the page stays
        Assert.Equal((1, 0, 0), (h.Navigated, h.Reloaded, h.Waiting));
        var id = h.Begin(); // to another page of the widget's
        h.Load.Reload();    // a reload asked for meanwhile isn't lost, whether it gets there
        Assert.Equal(0, h.Reloaded);
        h.Load.Arrived();
        Assert.Equal(1, h.Reloaded);
        h.Begin();
        h.Load.Arrived();
        id = h.Begin();
        h.Load.Reload();
        h.Fail(id);         // or not
        Assert.Equal((1, 2), (h.Navigated, h.Reloaded));
        h.Begin();
        h.Load.Arrived();
        h.Begin();
        h.Load.Reload();
        h.Tick();           // or never gets anywhere
        Assert.Equal((1, 3), (h.Navigated, h.Reloaded));
        Assert.Empty(h.Warn);
    }

    [Fact]
    public void A_reload_before_the_page_is_there_waits_for_it()
    {
        var h = new Harness();
        h.Load.Start();
        h.Load.Reload(); // before the navigation has begun: WebView2 would throw
        h.Begin();
        h.Load.Reload(); // before it has arrived: WebView2 would stop it and reload about:blank
        Assert.Equal((1, 0), (h.Navigated, h.Reloaded));
        h.Load.Arrived();
        Assert.Equal((1, 1), (h.Navigated, h.Reloaded)); // once, however often it was asked for
    }

    [Fact]
    public void A_reload_before_the_web_view_is_set_up_does_nothing()
    {
        var h = new Harness();
        h.Load.Reload();
        h.Load.Start();
        h.Begin();
        h.Load.Arrived();
        Assert.Equal((1, 0), (h.Navigated, h.Reloaded));
    }

    [Fact]
    public void A_stopped_navigation_is_tried_again_soon()
    {
        var h = new Harness();
        h.Load.Start();
        h.Fail(h.Begin());
        Assert.Equal((1, PageLoad.RetryMs), (h.Navigated, h.Waiting));
        h.Load.Reload(); // about to load anyway
        h.Tick();
        h.Begin();
        h.Load.Arrived();
        Assert.Equal((2, 0, 0), (h.Navigated, h.Reloaded, h.Waiting));
        Assert.Equal(2, h.Warn.Count); // that it failed, and that it loaded after all
        Assert.Empty(h.Error);
    }

    [Fact]
    public void The_end_of_an_earlier_navigation_doesnt_count()
    {
        var h = new Harness();
        h.Load.Start();
        var first = h.Begin();
        h.Tick(); // too slow: asked for again
        Assert.Equal(2, h.Navigated);
        h.Fail(first); // which stopped the first one, told about before the second begins
        h.Begin();
        h.Fail(first); // or after
        Assert.Equal((2, PageLoad.SlowMs), (h.Navigated, h.Waiting));
        h.Load.Arrived();
        Assert.Equal(0, h.Waiting);
    }

    [Fact]
    public void Gives_up_after_a_few_tries_until_its_reloaded()
    {
        var h = new Harness();
        h.Load.Start();
        for (int i = 0; i < PageLoad.Max; i++) { h.Fail(h.Begin()); h.Tick(); }
        h.Fail(h.Begin());
        Assert.Equal((1 + PageLoad.Max, 0), (h.Navigated, h.Waiting));
        Assert.Single(h.Error);

        h.Load.Reload(); // the user's 重新載入, or a file that changed: all tries again
        Assert.Equal((2 + PageLoad.Max, 0), (h.Navigated, h.Reloaded));
        h.Fail(h.Begin());
        h.Tick();
        h.Begin();
        h.Load.Arrived();
        Assert.Equal((3 + PageLoad.Max, 0), (h.Navigated, h.Reloaded));
    }

    [Fact]
    public void A_page_that_arrives_after_giving_up_is_there()
    {
        var h = new Harness();
        h.Load.Start();
        h.Begin();
        for (int i = 0; i <= PageLoad.Max; i++) h.Tick(); // never arrives in time
        Assert.Single(h.Error);
        h.Load.Arrived();
        h.Load.Reload();
        Assert.Equal((1 + PageLoad.Max, 1), (h.Navigated, h.Reloaded));
    }

    [Fact]
    public void A_reload_that_is_stopped_is_tried_again_too()
    {
        var h = new Harness();
        h.Load.Start();
        h.Begin();
        h.Load.Arrived();
        h.Load.Reload();
        h.Fail(h.Begin());
        h.Tick();
        h.Begin();
        h.Load.Arrived();
        Assert.Equal((2, 1, 0), (h.Navigated, h.Reloaded, h.Waiting));
        Assert.Empty(h.Error);
    }
}
