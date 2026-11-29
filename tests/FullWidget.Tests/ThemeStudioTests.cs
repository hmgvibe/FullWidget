using System.Text.Json;
using FullWidget.Core;
using Xunit;
using Appearance = FullWidget.Core.Appearance;

namespace FullWidget.Tests;

/// Themes made here (Core/ThemeStudio.cs): saving as a new theme, the editor, copying, export.
public class ThemeStudioTests
{
    static void UseSourceThemes() =>
        Environment.SetEnvironmentVariable("FULLWIDGET_DEV_ROOT", Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../..")));

    static Dictionary<string, JsonElement> Tweaks(params (string k, object v)[] kv) => kv.ToDictionary(x => x.k, x => Json.Element(x.v));

    static ThemeInfo Reload(string id) { Themes.Load(); return Themes.Find(id)!; }

    [Fact]
    public void Saving_paper_with_tweaks_builds_on_paper_and_looks_the_same()
    {
        using var t = new TempData();
        UseSourceThemes();
        Themes.Load();
        var tweaks = Tweaks(("accentColor", "#2a7fc0"), ("radius", 12));
        var before = Appearance.Effective(new AppConfig { ThemeId = "paper", Theme = tweaks }, null);
        var th = ThemeStudio.SaveAs(Themes.Get("paper"), tweaks, "Blue Paper", inherit: true);
        Assert.Equal("my.blue-paper", th.Id);
        var s = Reload(th.Id);
        Assert.Equal("paper", s.Base);
        Assert.True(s.Mine);
        var after = Appearance.Effective(new AppConfig { ThemeId = th.Id }, null);
        Assert.Equal(JsonSerializer.Serialize(before), JsonSerializer.Serialize(after));
        Assert.Contains("data-widget", File.ReadAllText(s.CssFile)); // the template says how to aim at one widget
    }

    [Fact]
    public void Saving_paper_on_its_own_takes_its_values_and_css_along()
    {
        using var t = new TempData();
        UseSourceThemes();
        Themes.Load();
        var th = ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(), "Alone", inherit: false);
        var s = Reload(th.Id);
        Assert.Null(s.Base);
        Assert.Equal("", s.PageThemeBase);
        var paper = Themes.Get("paper");
        Assert.Equal(paper.Appearance["background"].GetString(), s.Appearance["background"].GetString());
        Assert.Contains("--w-grain", File.ReadAllText(s.CssFile)); // paper's own CSS, so it looks the same
    }

    [Fact]
    public void Names_make_free_ids()
    {
        using var t = new TempData();
        UseSourceThemes();
        Themes.Load();
        Assert.Equal("my.sakura", ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(), "Sakura", true).Id);
        Assert.Equal("my.sakura-2", ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(), "sakura!", true).Id);
        Assert.Equal("my.theme", ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(), "櫻花", true).Id);
        Assert.Throws<ThemeStudio.StudioException>(() => ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(), "  ", true));
    }

    [Fact]
    public void The_editor_writes_its_css_and_keeps_what_the_user_wrote()
    {
        using var t = new TempData();
        UseSourceThemes();
        Themes.Load();
        var th = Reload(ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(), "Ed", true).Id);
        File.AppendAllText(th.CssFile, "\n.mine { color: red; }\n");
        ThemeStudio.Edit(th, "muted", Json.Element("#7a6a6e"));
        ThemeStudio.Edit(th, "fontTitle", Json.Element("Georgia\"; } body { x"));   // quotes and braces don't get through
        ThemeStudio.Edit(th, "check", Json.Element("square"));
        ThemeStudio.Edit(th, "border", Json.Element("none"));
        ThemeStudio.Edit(th, "accentColor", Json.Element("system"));
        var css = File.ReadAllText(th.CssFile);
        Assert.Contains("--w-fg-muted: #7a6a6e;", css);
        Assert.Contains("--w-font-title: \"Georgia  body  x\", var(--w-font);", css);
        Assert.Contains(".w-check { border-radius: 3px; }", css);
        Assert.Contains("--w-border: transparent;", css);
        Assert.Contains(".mine { color: red; }", css);
        Assert.True(css.IndexOf("主題編輯器", StringComparison.Ordinal) < css.IndexOf(".mine", StringComparison.Ordinal)); // the user's comes later and wins
        var s = Reload(th.Id);
        Assert.Equal("system", s.Appearance["accentColor"].GetString());
        Assert.Equal("square", s.Editor!["check"].GetString());

        // removing a value drops its CSS; removing all drops the editor's part
        foreach (var k in new[] { "muted", "fontTitle", "check", "border" }) ThemeStudio.Edit(s, k, null);
        css = File.ReadAllText(s.CssFile);
        Assert.DoesNotContain("主題編輯器", css);
        Assert.Contains(".mine { color: red; }", css);
        Assert.Throws<ThemeStudio.StudioException>(() => ThemeStudio.Edit(s, "check", Json.Element("hexagon")));
        Assert.Throws<ThemeStudio.StudioException>(() => ThemeStudio.Edit(s, "nope", Json.Element("x")));
        Assert.Throws<ThemeStudio.StudioException>(() => ThemeStudio.Edit(s, "base", Json.Element("neon")));
    }

    [Fact]
    public void Imports_stay_at_the_top_of_theme_css()
    {
        using var t = new TempData();
        UseSourceThemes();
        Themes.Load();
        var th = Reload(ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(), "Imp", true).Id);
        File.WriteAllText(th.CssFile, "@import url(\"fonts.css\");\n.mine { }\n");
        ThemeStudio.Edit(th, "check", Json.Element("round"));
        Assert.StartsWith("@import url(\"fonts.css\");", File.ReadAllText(th.CssFile));
    }

    [Fact]
    public void Only_themes_made_here_can_be_edited_a_market_one_is_copied()
    {
        using var t = new TempData();
        UseSourceThemes();
        var market = ThemePackages.Install(ThemeTests_Zip(("theme.json", """{ "id": "hmgvibe.sakura", "name": "Sakura", "version": "1.2.0", "author": "hmgvibe", "base": "paper" }"""), ("theme.css", "body{}"), ("fonts/OFL.txt", "x")), "hmgvibe.sakura");
        Themes.Load();
        var s = Themes.Find("hmgvibe.sakura")!;
        Assert.False(s.Mine);
        Assert.Throws<ThemeStudio.StudioException>(() => ThemeStudio.Edit(s, "check", Json.Element("round")));
        var copy = ThemeStudio.Copy(s, "My Sakura");
        Assert.Equal("my.my-sakura", copy.Id);
        var c = Reload(copy.Id);
        Assert.True(c.Mine);
        Assert.Equal("paper", c.Base);
        Assert.Equal("1.0.0", c.Version);
        Assert.Null(c.Author);
        Assert.True(File.Exists(Path.Combine(c.Dir, "fonts", "OFL.txt")));
        _ = market;
    }

    [Fact]
    public void Export_and_import_give_the_same_theme()
    {
        using var t = new TempData();
        UseSourceThemes();
        Themes.Load();
        var th = Reload(ThemeStudio.SaveAs(Themes.Get("paper"), Tweaks(("radius", 9)), "Round Trip", true).Id);
        ThemeStudio.Edit(th, "button", Json.Element("pill"));
        th = Reload(th.Id);
        var file = Path.Combine(t.Dir, "rt.fwtheme");
        ThemeStudio.Export(th, file);
        Assert.Equal("round-trip-1.0.0.fwtheme", ThemeStudio.FileName(th));

        using var other = new TempData();
        Themes.Load();
        var (seen, _) = ThemePackages.Inspect(File.ReadAllBytes(file));
        Assert.Equal(th.Id, seen.Id);
        var installed = ThemePackages.Install(File.ReadAllBytes(file), seen.Id);
        Assert.Equal(File.ReadAllText(th.CssFile), File.ReadAllText(installed.CssFile));
        var again = Reload(th.Id);
        Assert.Equal(9, again.Appearance["radius"].GetInt32());
        Assert.Equal("pill", again.Editor!["button"].GetString());
        Assert.True(again.Mine); // made by someone else's FullWidget, it's editable here too
    }

    static byte[] ThemeTests_Zip(params (string name, string text)[] files)
    {
        var ms = new MemoryStream();
        using (var z = new System.IO.Compression.ZipArchive(ms, System.IO.Compression.ZipArchiveMode.Create, leaveOpen: true))
            foreach (var (name, text) in files)
                using (var st = z.CreateEntry(name).Open()) st.Write(System.Text.Encoding.UTF8.GetBytes(text));
        return ms.ToArray();
    }
}
