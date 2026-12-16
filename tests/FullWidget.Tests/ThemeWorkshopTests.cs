using System.Text.Json;
using System.Text.RegularExpressions;
using FullWidget.Core;
using FullWidget.Workshop;
using Xunit;

namespace FullWidget.Tests;

/// 設計主題 in the workshops: a theme made from scratch is a draft (Workshop/Draft.cs), and the
/// standard a theme standing on its own has to meet (Workshop/ThemeRules.cs).
public class ThemeWorkshopTests
{
    static readonly string Root = Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../.."));
    static void UseSource() => Environment.SetEnvironmentVariable("FULLWIDGET_DEV_ROOT", Root);

    const string Json0 = """
        { "id": "my.x", "name": "X", "version": "1.0.0", "appearance": { "background": "#101418", "textColor": "#f0f2f4", "accentColor": "#8fb8ff", "backgroundOpacity": 0.9 } }
        """;

    static string Theme(TempData t, string json, string css)
    {
        string dir = Path.Combine(t.Dir, "t" + Guid.NewGuid().ToString("N")[..6]);
        Directory.CreateDirectory(dir);
        File.WriteAllText(Path.Combine(dir, "theme.json"), json);
        File.WriteAllText(Path.Combine(dir, "theme.css"), css);
        return dir;
    }
    static void Finds(string part, List<string> problems) => Assert.True(problems.Any(p => p.Contains(part)), $"\"{part}\" in: {string.Join(" | ", problems)}");
    static JsonElement V(object v) => JsonSerializer.SerializeToElement(v);

    [Fact]
    public void Templates_StandAloneAndMeetTheStandard()
    {
        foreach (var name in new[] { "hello-theme", "hello-theme.zh-CN", "hello-theme.en" })
        {
            string dir = Path.Combine(Root, "templates", name);
            Assert.Empty(ThemeRules.Check(dir));
            Assert.Null(ThemeRules.Folder.Read(dir).Info!.Base);
        }
        // the same values in each language: only the comments differ
        static string Bare(string f) => Regex.Replace(Regex.Replace(File.ReadAllText(f), @"/\*.*?\*/", "", RegexOptions.Singleline), @"\s+|""Microsoft \w+ UI"",?", "");
        Assert.Equal(Bare(Path.Combine(Root, "templates/hello-theme/theme.css")), Bare(Path.Combine(Root, "templates/hello-theme.en/theme.css")));
        Assert.Equal(Bare(Path.Combine(Root, "templates/hello-theme/theme.css")), Bare(Path.Combine(Root, "templates/hello-theme.zh-CN/theme.css")));
    }

    [Fact]
    public void TheGuideForTheAi_NamesWhatTheCheckAsksFor()
    {
        var guide = File.ReadAllText(Path.Combine(Root, "templates/ai/theme.md"));
        foreach (var v in ThemeRules.Lines) Assert.Contains(v, guide);
        foreach (var k in ThemeRules.Numbers.Keys.Where(k => k != "opacity")) Assert.Contains(k, guide);
        // its own example is one the check lets through
        using var t = new TempData();
        var json = Regex.Match(guide, "```json\n(.*?)```", RegexOptions.Singleline).Groups[1].Value;
        Assert.True(json.Length > 0);
        Assert.Empty(ThemeRules.Check(Theme(t, json, "")));
    }

    [Fact]
    public void Drafts_AThemeIsOne()
    {
        using var t = new TempData();
        UseSource();
        var d = Draft.Create("深海", Draft.FreeWidgetId("深海", _ => false, "theme"), theme: true);
        Assert.Equal("my.theme", d.WidgetId);
        Assert.Equal(new[] { "theme.css", "theme.json" }, d.TextFilesNow().Keys.OrderBy(x => x));
        var info = ThemeRules.Folder.Read(d.WidgetDir).Info!;
        Assert.Equal(("my.theme", "深海", (string?)null), (info.Id, info.DisplayName, info.Base));
        // it keeps its id whatever is written, and holds no page and no script
        d.Write(new Dictionary<string, string> { ["theme.json"] = Json0.Replace("my.x", "someone.else") }, "ai", null);
        Assert.Contains("\"id\": \"my.theme\"", File.ReadAllText(Path.Combine(d.WidgetDir, "theme.json")));
        Assert.Throws<Draft.DraftException>(() => d.Write(new Dictionary<string, string> { ["main.js"] = "" }, "ai", null));
        Assert.Throws<Draft.DraftException>(() => d.WriteLive("index.html", ""));
        // half typed, it stays as typed
        d.WriteLive("theme.json", "{ \"id\": ");
        Assert.Equal("{ \"id\": ", File.ReadAllText(Path.Combine(d.WidgetDir, "theme.json")));
        Assert.NotNull(ThemeRules.Folder.Read(d.WidgetDir).Problem);
        Assert.True(Draft.Load(d.Id)!.IsTheme);
        Assert.Null(Draft.Create("Water", "my.water").Kind);
    }

    [Fact]
    public void Check_TheJson()
    {
        using var t = new TempData();
        Assert.Empty(ThemeRules.Check(Theme(t, Json0, "")));
        Finds("base", ThemeRules.Check(Theme(t, Json0.Replace("\"name\"", "\"base\": \"paper\", \"name\""), "")));
        Finds("#rrggbb", ThemeRules.Check(Theme(t, Json0.Replace("#8fb8ff", "tomato"), "")));
        Finds("backgroundOpacity", ThemeRules.Check(Theme(t, Json0.Replace("0.9", "90"), "")));
        Finds("glow", ThemeRules.Check(Theme(t, Json0.Replace("\"textColor\"", "\"glow\": 1, \"textColor\""), "")));
        Finds("accentColor", ThemeRules.Check(Theme(t, Json0.Replace("\"accentColor\": \"#8fb8ff\", ", ""), "")));
        Finds("theme.json", ThemeRules.Check(Theme(t, "{ nope", "")));
    }

    [Fact]
    public void Check_TheCss()
    {
        using var t = new TempData();
        List<string> With(string css, string? json = null) => ThemeRules.Check(Theme(t, json ?? Json0, css));
        Finds("theme.css", With(":root { --w-rule: red;"));
        Finds("https://x.example/a.woff2", With("@font-face { src: url(https://x.example/a.woff2); }"));
        Finds("//x.example/a.css", With("@import '//x.example/a.css';"));
        Finds("paper.png", With("body { background: url(paper.png); }"));
        Finds("../secret.png", With("body { background: url(\"../secret.png\"); }"));
        Finds("infinite", With("@keyframes a { to { opacity: 0; } } body { animation: a 2s infinite; }"));
        Finds("--w-bg", With(":root { --w-bg: red; }"));
        Finds("textColor", With(":root { --w-fg: red; }"));
        Finds("20px", With(":root { --w-shadow: 0 10px 40px rgba(0, 0, 0, 0.5); }"));
        Finds("light", With(":root { color-scheme: light; }").Select(x => x.Replace("color-scheme: dark", "light")).ToList());
        // none of these is anything wrong
        Assert.Empty(With("""
            /* url(https://x.example/in-a-comment.png) { */
            :root { --w-shadow: 0 calc(4px / var(--w-size-scale)) calc(14px / var(--w-size-scale)) rgba(0, 0, 0, 0.28), inset 0 40px 40px #000; --w-text-shadow: none; }
            body::after { content: "}"; background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'%3E%3C/svg%3E"); mask: url(#a); }
            body { color: var(--w-bg); }
            """));
    }

    [Fact]
    public void Check_WhatCantBeRead()
    {
        using var t = new TempData();
        List<string> With(string css, string? json = null) => ThemeRules.Check(Theme(t, json ?? Json0, css));
        Finds("textColor", With("", Json0.Replace("#f0f2f4", "#3a4048")));
        Finds("--w-fg-muted", With(":root { --w-fg-muted: #30363c; }"));
        Finds("--w-fg-muted", With(":root { --w-fg-muted: color-mix(in srgb, var(--w-fg) 20%, transparent); }"));
        Finds("--w-on-accent", With(":root { --w-on-accent: white; }"));
        Finds("accentColor", With("", Json0.Replace("#8fb8ff", "#1c2228")));
        Finds("--w-text-shadow", With("", Json0.Replace("0.9", "0.1")));
        Assert.Empty(With(":root { --w-text-shadow: 0 1px 4px rgba(0, 0, 0, 0.8); }", Json0.Replace("0.9", "0.1")));
        Finds("--w-track", With(":root { --w-track: rgba(0, 0, 0, 0.1); --w-rule: transparent; }"));
        // a light card: base.css's white lines can't be seen on it
        string light = Json0.Replace("#101418", "#f6f2e8").Replace("#f0f2f4", "#22201c").Replace("#8fb8ff", "#b03a2e");
        var p = With(":root { --w-on-accent: #fff; }", light);
        Finds("--w-track", p);
        Finds("color-scheme: light", p);
        Assert.Empty(With(":root { color-scheme: light; --w-on-accent: #fff; --w-border: rgba(0,0,0,.1); --w-rule: #ddd; --w-track: #ddd; --w-control-bg: #eee; --w-hover: #eee; }", light));
    }

    [Fact]
    public void RootVars_TheLaterRuleWins()
    {
        var v = ThemeRules.RootVars("@import 'x.css'; :root{--w-rule:red;--w-x:url(\"a;b}.png\")} .a{--w-rule:blue} html, :root { --w-rule : rgba(0, 0, 0,\n .1) !important } @media print { :root { --w-rule: green; } } :root[data-x] { --w-rule: pink }");
        Assert.Equal("rgba(0, 0, 0, .1)", v["--w-rule"]);
        Assert.Equal("url(\"a;b}.png\")", v["--w-x"]);
    }

    [Fact]
    public void Panel_OneValueAtATimeStaysReadable()
    {
        using var t = new TempData();
        UseSource();
        var d = Draft.Create("Test", "my.test", theme: true);
        void Set(string key, object v)
        {
            d.Write(ThemeRules.Set(d.WidgetDir, key, V(v)), "edit", null);
            Assert.Empty(ThemeRules.Check(d.WidgetDir));
        }
        Set("radius", 22);
        Set("--w-font-num", "\"Bahnschrift\", var(--w-font)");
        Set("shape.check", "4px");
        Set("shadowKind", "strong");
        var f = ThemeRules.Folder.Read(d.WidgetDir);
        Assert.Equal(22, f.Number("radius"));
        Assert.Equal("\"Bahnschrift\", var(--w-font)", f.Vars["--w-font-num"]);
        Assert.Equal("4px", CssEdit.Read(f.Css, ".w-check")["border-radius"]);
        Assert.Contains("/*", f.Css); // the comments stay
        // an accent nothing on it could be read on before: the text on it follows
        Set("accentColor", "#16324f".Replace("16324f", "3a6ea5"));
        // to a light card in two steps, as by hand: what's readable at the end is
        d.Write(ThemeRules.Set(d.WidgetDir, "background", V("#f7f1e3")), "edit", null);
        d.Write(ThemeRules.Set(d.WidgetDir, "textColor", V("#2a2620")), "edit", null);
        Assert.Empty(ThemeRules.Check(d.WidgetDir));
        f = ThemeRules.Folder.Read(d.WidgetDir);
        Assert.True(f.Light);
        Assert.Equal("light", f.Vars["color-scheme"]);
        Assert.Equal("rgba(42, 38, 32, 0.13)", f.Vars["--w-rule"]); // in the new text's colour, not the old one's
        Set("shadowKind", "none");
        Assert.False(ThemeRules.Folder.Read(d.WidgetDir).Flag("shadow"));
        // and back to dark
        d.Write(ThemeRules.Set(d.WidgetDir, "textColor", V("#f4f4f4")), "edit", null);
        d.Write(ThemeRules.Set(d.WidgetDir, "background", V("#101010")), "edit", null);
        Assert.Empty(ThemeRules.Check(d.WidgetDir));

        Assert.Equal("rgba(244, 244, 244, 0.13)", ThemeRules.Folder.Read(d.WidgetDir).Vars["--w-rule"]);
        // a line coloured by hand that can still be seen is kept
        Set("--w-rule", "rgba(51, 120, 220, 0.4)");
        Set("background", "#1c1410");
        Assert.Equal("rgba(51, 120, 220, 0.4)", ThemeRules.Folder.Read(d.WidgetDir).Vars["--w-rule"]);

        Assert.Throws<ArgumentException>(() => ThemeRules.Set(d.WidgetDir, "--w-bg", V("red")));
        Assert.Throws<ArgumentException>(() => ThemeRules.Set(d.WidgetDir, "shape.check", V("4px; } body { display: none")));
        Assert.Throws<ArgumentException>(() => ThemeRules.Set(d.WidgetDir, "background", V("red")));
    }

    [Fact]
    public void Market_TheSameRulesAsItsOwnCheck()
    {
        using var t = new TempData();
        var ok = ThemeRules.Market(Theme(t, Json0.Replace("\"name\"", "\"description\": \"d\", \"name\""), ""), "octocat.x");
        Assert.Empty(ok.Refused);
        Assert.Empty(ok.Asked);
        Assert.NotEmpty(ThemeRules.Market(Theme(t, Json0, ""), "my.x").Refused);
        var dir = Theme(t, Json0, "body::before { content: \"hi\"; }");
        File.WriteAllText(Path.Combine(dir, "a.ttf"), "");
        File.WriteAllText(Path.Combine(dir, "a.js"), "");
        var r = ThemeRules.Market(dir, "octocat.x");
        Assert.Contains(r.Refused, x => x.Contains("OFL"));
        Assert.Contains(r.Refused, x => x.Contains("a.js"));
        Assert.Contains(r.Asked, x => x.Contains("content:"));
    }

    [Fact]
    public void Prompts_AThemeFromScratch()
    {
        UseSource();
        var files = new Dictionary<string, string> { ["theme.css"] = ":root {}", ["theme.json"] = "{}" };
        var p = Prompts.ForCopy(Prompts.Request("深海", files, fresh: true, Prompts.Answer.WholeFiles, "zh-TW", theme: true), theme: true);
        Assert.Contains("stands alone", p);
        Assert.Contains("--w-track", p);
        Assert.Contains("深海", p);
        Assert.DoesNotContain("widget.json", p);
        Assert.DoesNotContain("theme from scratch", Prompts.Basics());
    }
}
