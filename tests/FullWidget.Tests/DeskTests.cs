using System.IO.Compression;
using System.Text.Json;
using FullWidget.Core;
using Xunit;

namespace FullWidget.Tests;

/// .fwdesk files (Core/Desks.cs): what they hold, what opening one checks, and which settings are
/// someone's own.
public class DeskTests
{
    static void UseSource() =>
        Environment.SetEnvironmentVariable("FULLWIDGET_DEV_ROOT", Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../..")));

    /// A one-pixel PNG.
    static readonly byte[] Png = Convert.FromBase64String("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==");

    static byte[] Zip(params (string name, byte[] data)[] files)
    {
        var ms = new MemoryStream();
        using (var z = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            foreach (var (name, data) in files)
                using (var s = z.CreateEntry(name).Open()) s.Write(data);
        return ms.ToArray();
    }

    static byte[] Utf8(string s) => System.Text.Encoding.UTF8.GetBytes(s);

    static DeskFile Sample() => new()
    {
        Name = "Study", Author = "Ray", App = "2.0.0", Created = DateTimeOffset.Now,
        Screen = new DeskScreen { Width = 1706.7, Height = 1018.7, Scale = 1.5, PixelWidth = 2560, PixelHeight = 1600 },
        Theme = new DeskTheme { Id = "my.sakura", Tweaks = new() { ["accentColor"] = Json.Element("#c23b2b"), ["nope"] = Json.Element(1) } },
        Wallpaper = new DeskWallpaper { File = "wallpaper.png", Shared = true, Source = "https://example.com/photo", Credit = "CC BY 4.0", Fit = "fill" },
        Widgets =
        {
            new DeskWidget { Widget = "fullwidget.clock", From = "builtin", Width = 280, Height = 120, Place = new DeskPlace { H = "left", X = 24, V = "top", Y = 24 },
                Settings = new() { ["use24h"] = Json.Element(true) }, Appearance = new() { ["radius"] = Json.Element(8) } },
            new DeskWidget { Widget = "hmgvibe.breathe", From = "market", Width = 200, Height = 200, Place = new DeskPlace { H = "right", X = 24, V = "bottom", Y = 24 } },
            new DeskWidget { Widget = "user.mine", From = "file", Width = 240, Height = 160, Theme = "my.sakura" },
        },
    };

    string WriteSample(TempData t, DeskFile desk)
    {
        var pic = t.Write("pic.png", ""); File.WriteAllBytes(pic, Png);
        var theme = t.Write("sakura.fwtheme", ""); File.WriteAllBytes(theme, Zip(("theme.json", Utf8("""{ "id": "my.sakura", "name": "Sakura", "base": "paper", "version": "1.0.0" }""")), ("theme.css", Utf8("body{}"))));
        var widget = t.Write("mine.fwz", ""); File.WriteAllBytes(widget, Zip(("widget.json", Utf8("""{ "id": "user.mine", "name": "Mine", "version": "1.0.0" }""")), ("index.html", Utf8("<p>hi</p>"))));
        var file = Path.Combine(t.Dir, "study.fwdesk");
        Desks.Write(file, desk, new Dictionary<string, string>
        {
            ["wallpaper.png"] = pic, ["themes/my.sakura.fwtheme"] = theme, ["widgets/user.mine.fwz"] = widget,
            ["notes/secret.txt"] = pic, // not something a desk holds: left out
        }, Png);
        return file;
    }

    [Fact]
    public void A_desk_written_opens_with_what_it_holds()
    {
        using var t = new TempData();
        UseSource();
        Themes.Load();
        var file = WriteSample(t, Sample());
        using (var zip = ZipFile.OpenRead(file))
            Assert.Equal(new[] { "desk.json", "preview.png", "themes/my.sakura.fwtheme", "wallpaper.png", "widgets/user.mine.fwz" }, zip.Entries.Select(e => e.FullName).Order());
        var p = Desks.Open(file);
        try
        {
            var d = p.Desk;
            Assert.Equal("Study", d.Name);
            Assert.Equal(1.5, d.Screen.Scale);
            Assert.Equal("my.sakura", d.Theme!.Id);
            Assert.Equal(new[] { "accentColor" }, d.Theme.Tweaks!.Keys); // only keys FullWidget knows
            Assert.NotNull(p.WallpaperFile);
            Assert.NotNull(p.Preview);
            Assert.Equal(new[] { "builtin", "market", "file" }, d.Widgets.Select(w => w.From));
            Assert.Equal("my.sakura", d.Widgets[2].Theme);
            Assert.True(p.Widgets.ContainsKey("user.mine"));
            Assert.True(p.Themes.ContainsKey("my.sakura"));
            var th = ThemePackages.UnpackTo(File.ReadAllBytes(p.Themes["my.sakura"]), Path.Combine(p.Dir, "theme-my.sakura"), "my.sakura");
            Assert.Equal("paper", th.Base);
        }
        finally { Desks.Drop(p); }
        Assert.False(Directory.Exists(p.Dir));
    }

    [Fact]
    public void Opening_keeps_only_what_may_be_used()
    {
        using var t = new TempData();
        UseSource();
        Themes.Load();
        var desk = Sample();
        desk.Wallpaper!.Shared = false;                 // a picture without the say-so isn't used
        desk.Wallpaper.Source = "javascript:alert(1)";  // nor an odd link
        desk.Widgets[0].Width = 99999;
        desk.Widgets[0].Place.H = "sideways";
        desk.Widgets[0].Layer = "underneath";
        desk.Widgets[1].From = "builtin";                // not a built-in id: from the market
        desk.Widgets.Add(new DeskWidget { Widget = "deskwidgets.weather", From = "market" }); // the old name of a built-in one
        desk.Widgets.Add(new DeskWidget { Widget = "../../evil", From = "file" });
        desk.Widgets.Add(new DeskWidget { Widget = "someone.else", From = "file" }); // no package in the file
        desk.Widgets.Add(new DeskWidget { Widget = "a.b", Theme = "my.not-there" });     // from the market, maybe
        desk.Widgets.Add(new DeskWidget { Widget = "c.d", Theme = "../../x" });
        var p = Desks.Open(WriteSample(t, desk));
        try
        {
            var w = p.Desk.Widgets;
            Assert.Null(p.Desk.Wallpaper); // neither a picture nor a link left
            Assert.Equal(4000, w[0].Width);
            Assert.Equal("", w[0].Place.H); // its place comes from where its centre was
            Assert.Equal("desktop", w[0].Layer);
            Assert.Equal("market", w[1].From);
            Assert.Contains(w, x => x.Widget == "fullwidget.weather" && x.From == "builtin");
            Assert.DoesNotContain(w, x => x.Widget.Contains(".."));
            Assert.Equal("market", w.Single(x => x.Widget == "someone.else").From);
            Assert.Equal("my.not-there", w.Single(x => x.Widget == "a.b").Theme);
            Assert.Null(w.Single(x => x.Widget == "c.d").Theme);
        }
        finally { Desks.Drop(p); }
    }

    [Theory]
    [InlineData("evil.exe")]
    [InlineData("../desk.json")]
    [InlineData("storage/notes.json")]
    [InlineData("widgets/x/inside.fwz")]
    public void A_file_with_anything_else_in_it_is_refused(string entry)
    {
        using var t = new TempData();
        var file = Path.Combine(t.Dir, "odd.fwdesk");
        File.WriteAllBytes(file, Zip(("desk.json", Utf8("""{ "name": "x", "widgets": [] }""")), (entry, Utf8("x"))));
        Assert.Throws<Desks.BadDeskException>(() => Desks.Open(file));
        Assert.Empty(Directory.Exists(Paths.StagingDir) ? Directory.GetDirectories(Paths.StagingDir) : Array.Empty<string>());
    }

    [Fact]
    public void A_desk_from_a_newer_FullWidget_is_refused()
    {
        using var t = new TempData();
        var file = Path.Combine(t.Dir, "new.fwdesk");
        File.WriteAllBytes(file, Zip(("desk.json", Utf8("""{ "format": 9, "name": "x" }"""))));
        Assert.Throws<Desks.BadDeskException>(() => Desks.Open(file));
    }

    [Fact]
    public void A_desk_from_the_market_carries_no_widgets()
    {
        using var t = new TempData();
        UseSource();
        Themes.Load();
        var p = Desks.Open(WriteSample(t, Sample()), fromMarket: true);
        try { Assert.Equal("market", p.Desk.Widgets.Single(w => w.Widget == "user.mine").From); }
        finally { Desks.Drop(p); }
    }

    [Fact]
    public void Built_in_settings_that_are_someones_own_are_marked()
    {
        UseSource();
        var own = new Dictionary<string, string[]>
        {
            ["weather"] = new[] { "city" }, ["forecast"] = new[] { "city" }, ["airquality"] = new[] { "city" }, ["sunmoon"] = new[] { "city" },
            ["countdown"] = new[] { "title", "date" }, ["rss"] = new[] { "url" }, ["network"] = new[] { "target" },
            ["infocard"] = new[] { "template" }, ["photoframe"] = new[] { "folder" },
        };
        foreach (var dir in Directory.GetDirectories(Paths.BuiltinWidgetsDir))
        {
            var m = Catalog.Load(dir, builtin: true);
            var want = own.GetValueOrDefault(Path.GetFileName(dir)) ?? Array.Empty<string>();
            Assert.Equal(want.Order(), m.Settings.Where(Desks.IsPrivate).Select(s => s.Key).Order());
        }
    }

    [Fact]
    public void Wallpapers_kept_once_by_their_contents()
    {
        using var t = new TempData();
        var a = t.Write("a.png", ""); File.WriteAllBytes(a, Png);
        var b = t.Write("b.whatever", ""); File.WriteAllBytes(b, Png);
        Assert.Equal("png", Desks.ImageKind(b));
        var ka = Desks.KeepWallpaper(a);
        Assert.Equal(ka, Desks.KeepWallpaper(b));
        Assert.Single(Directory.GetFiles(Paths.WallpapersDir));
        Assert.Null(Desks.KeepWallpaper(t.Write("c.txt", "not a picture")));
    }
}
