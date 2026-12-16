using System.IO.Compression;
using System.Text;
using FullWidget.Core;
using Xunit;
using Appearance = FullWidget.Core.Appearance;

namespace FullWidget.Tests;

/// Themes of the user's (Core/Themes.cs, Core/ThemePackages.cs): installing a market package,
/// what's refused, and how a theme built on a built-in one is put together.
public class ThemeTests
{
    /// The built-in themes, from the source tree's sdk/themes.
    static void UseSourceThemes() =>
        Environment.SetEnvironmentVariable("FULLWIDGET_DEV_ROOT", Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../..")));

    static byte[] Zip(params (string name, string text)[] files)
    {
        var ms = new MemoryStream();
        using (var z = new ZipArchive(ms, ZipArchiveMode.Create, leaveOpen: true))
            foreach (var (name, text) in files)
                using (var s = z.CreateEntry(name).Open()) s.Write(Encoding.UTF8.GetBytes(text));
        return ms.ToArray();
    }

    const string Sakura = """{ "id": "hmgvibe.sakura", "name": "Sakura", "version": "1.0.0", "base": "paper", "appearance": { "background": "#f8e9ec", "accentColor": "#c8375d" } }""";

    [Fact]
    public void A_market_theme_installs_and_builds_on_its_base()
    {
        using var t = new TempData();
        UseSourceThemes();
        var th = ThemePackages.Install(Zip(("theme.json", Sakura), ("theme.css", "body{}"), ("fonts/OFL.txt", "licence")), "hmgvibe.sakura", preview: [1, 2, 3]);
        Assert.Equal(Path.Combine(Paths.UserThemesDir, "hmgvibe.sakura"), th.Dir);
        Assert.True(File.Exists(Path.Combine(th.Dir, "theme.css")));
        Assert.True(File.Exists(Path.Combine(th.Dir, "fonts", "OFL.txt")));
        Assert.Equal([1, 2, 3], File.ReadAllBytes(Path.Combine(th.Dir, "preview.png"))); // the market's picture, kept

        Themes.Load();
        var s = Themes.Find("hmgvibe.sakura")!;
        Assert.False(s.Builtin);
        Assert.Equal("paper", s.PageTheme);        // data-theme: html[data-theme="paper"] still applies
        Assert.Equal("paper", s.PageThemeBase);    // data-theme-base
        Assert.Equal("paper", Themes.Find("paper")!.PageThemeBase);

        // values: defaults ← paper ← the theme's own
        var look = Appearance.Effective(new AppConfig { ThemeId = "hmgvibe.sakura" }, null);
        Assert.Equal("#f8e9ec", look["background"].GetString());
        Assert.Equal("#c8375d", look["accentColor"].GetString());
        Assert.Equal(Themes.Find("paper")!.Appearance["textColor"].GetString(), look["textColor"].GetString()); // from paper
        Assert.Equal(Themes.Find("paper")!.Appearance["radius"].GetDouble(), look["radius"].GetDouble());
    }

    [Fact]
    public void A_theme_on_its_own_reports_itself()
    {
        using var t = new TempData();
        UseSourceThemes();
        ThemePackages.Install(Zip(("theme.json", """{ "id": "hmgvibe.midnight", "name": "Midnight", "version": "1.0.0", "appearance": { "radius": 14 } }""")), "hmgvibe.midnight");
        Themes.Load();
        var m = Themes.Find("hmgvibe.midnight")!;
        Assert.Equal("hmgvibe.midnight", m.PageTheme);
        Assert.Equal("", m.PageThemeBase);
        var look = Appearance.Effective(new AppConfig { ThemeId = "hmgvibe.midnight" }, null);
        Assert.Equal(14, look["radius"].GetDouble());
        Assert.Equal(Appearance.Defaults["background"].GetString(), look["background"].GetString()); // nothing from a base
    }

    [Fact]
    public void An_update_replaces_the_old_version()
    {
        using var t = new TempData();
        ThemePackages.Install(Zip(("theme.json", Sakura), ("old.css", "x")), "hmgvibe.sakura");
        var th = ThemePackages.Install(Zip(("theme.json", Sakura.Replace("1.0.0", "1.1.0")), ("theme.css", "y")), "hmgvibe.sakura");
        Assert.Equal("1.1.0", th.Version);
        Assert.False(File.Exists(Path.Combine(th.Dir, "old.css")));
        Assert.Empty(Directory.GetDirectories(Paths.UserThemesDir, ".*")); // nothing left over
    }

    [Theory]
    [InlineData("../evil.css", "body{}")]                 // outside the folder
    [InlineData("run.exe", "MZ")]                          // not something a theme holds
    [InlineData("C:/x.css", "body{}")]
    public void Odd_files_are_refused(string name, string text)
    {
        using var t = new TempData();
        Assert.Throws<ThemePackages.BadThemeException>(() => ThemePackages.Install(Zip(("theme.json", Sakura), (name, text)), "hmgvibe.sakura"));
        Assert.False(Directory.Exists(Path.Combine(Paths.UserThemesDir, "hmgvibe.sakura")));
        Assert.Empty(Directory.GetDirectories(Paths.UserThemesDir));
    }

    [Theory]
    [InlineData("""{ "id": "paper", "version": "1.0.0" }""", "paper")]                                       // a built-in id
    [InlineData("""{ "id": "hmgvibe.sakura", "version": "1.0.0", "base": "neon" }""", "hmgvibe.sakura")]    // no such base
    [InlineData("""{ "id": "hmgvibe.other", "version": "1.0.0" }""", "hmgvibe.sakura")]                      // not what the market listed
    [InlineData("""{ "id": "Bad Id", "version": "1.0.0" }""", "Bad Id")]
    public void Themes_that_mustnt_be_installed_arent(string json, string id)
    {
        using var t = new TempData();
        Assert.Throws<ThemePackages.BadThemeException>(() => ThemePackages.Install(Zip(("theme.json", json)), id));
        Assert.Empty(Directory.GetDirectories(Paths.UserThemesDir));
    }

    [Fact]
    public void A_package_larger_than_10_MB_is_refused()
    {
        using var t = new TempData();
        var big = new string('a', 11 << 20);
        Assert.Throws<ThemePackages.BadThemeException>(() => ThemePackages.Install(Zip(("theme.json", Sakura), ("big.css", big)), "hmgvibe.sakura"));
    }

    [Fact]
    public void A_theme_folder_that_doesnt_match_is_skipped_when_loading()
    {
        using var t = new TempData();
        UseSourceThemes();
        t.Write("themes/hmgvibe.wrong/theme.json", Sakura); // id hmgvibe.sakura in folder hmgvibe.wrong
        t.Write("themes/.install-x/theme.json", Sakura);    // half installed
        Themes.Load();
        Assert.Null(Themes.Find("hmgvibe.sakura"));
        Assert.Equal(Themes.BuiltinIds.Order(), Themes.All.Select(x => x.Id).Order());
    }

    [Fact]
    public void Backups_carry_the_themes()
    {
        using var t = new TempData();
        ThemePackages.Install(Zip(("theme.json", Sakura), ("theme.css", "body{}")), "hmgvibe.sakura");
        var file = Path.Combine(t.Dir, "b.fwbackup");
        Backup.Create(file);
        using var zip = ZipFile.OpenRead(file);
        Assert.NotNull(zip.GetEntry("themes/hmgvibe.sakura/theme.json"));
        Assert.NotNull(zip.GetEntry("themes/hmgvibe.sakura/theme.css"));
    }

    // ── shadows: they fade out before the window ends ──

    /// How dark each side of a --w-shadow still is where the window ends, --w-margin (20 DIP) out
    /// from the card: a sum over its layers of alpha × the Gaussian's tail there (Chromium blurs
    /// with a standard deviation of half the blur radius). Inset layers stay inside the card.
    static (double Bottom, double Top, double Side) EdgeAlpha(string shadow, double margin = Appearance.ShadowMarginDip)
    {
        shadow = System.Text.RegularExpressions.Regex.Replace(shadow, @"calc\((-?[\d.]+)px / var\(--w-size-scale\)\)", "${1}px");
        var layers = new List<string>();
        int depth = 0, from = 0;
        for (int i = 0; i < shadow.Length; i++)
        {
            if (shadow[i] == '(') depth++;
            else if (shadow[i] == ')') depth--;
            else if (shadow[i] == ',' && depth == 0) { layers.Add(shadow[from..i]); from = i + 1; }
        }
        layers.Add(shadow[from..]);
        double bottom = 0, top = 0, side = 0;
        foreach (var l in layers)
        {
            if (l.Contains("inset")) continue;
            var color = System.Text.RegularExpressions.Regex.Match(l, @"rgba?\(([^)]*)\)");
            Assert.True(color.Success, "a shadow's colour as rgb() or rgba(): " + l);
            var parts = color.Groups[1].Value.Split(',', StringSplitOptions.TrimEntries);
            double alpha = parts.Length == 4 ? double.Parse(parts[3], System.Globalization.CultureInfo.InvariantCulture) : 1;
            var n = l.Replace(color.Value, " ").Split(' ', StringSplitOptions.RemoveEmptyEntries)
                .Select(x => double.Parse(x.Replace("px", ""), System.Globalization.CultureInfo.InvariantCulture)).ToArray();
            double x = n[0], y = n[1], blur = n.Length > 2 ? n[2] : 0, spread = n.Length > 3 ? n[3] : 0, sigma = blur / 2;
            double At(double room) => sigma == 0 ? (room < 0 ? alpha : 0) : alpha * 0.5 * Erfc(room / sigma / Math.Sqrt(2));
            bottom += At(margin - spread - y);
            top += At(margin - spread + y);
            side += At(margin - spread - Math.Abs(x));
        }
        return (bottom, top, side);
    }

    /// erfc, to about 1e-7 (Numerical Recipes' erfcc).
    static double Erfc(double x)
    {
        double z = Math.Abs(x), t = 1 / (1 + 0.5 * z);
        double r = t * Math.Exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806
            + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
        return x >= 0 ? r : 2 - r;
    }

    [Fact]
    public void Shadows_FadeOutBeforeTheWindowEnds()
    {
        UseSourceThemes();
        var shadows = new Dictionary<string, string>();
        string? Shadow(string css) => System.Text.RegularExpressions.Regex.Match(css, @"--w-shadow:\s*([^;]+);") is { Success: true } m ? System.Text.RegularExpressions.Regex.Replace(m.Groups[1].Value, @"\s+", " ") : null;
        shadows["base.css"] = Shadow(File.ReadAllText(Path.Combine(Paths.SdkDir, "base.css")))!;
        foreach (var dir in Directory.GetDirectories(Paths.ThemesDir))
            if (Shadow(File.ReadAllText(Path.Combine(dir, "theme.css"))) is { } s) shadows[Path.GetFileName(dir)] = s;
        foreach (var size in new[] { "soft", "strong" })
            shadows["editor " + size] = Shadow(ThemeStudio.EditorCss(new ThemeInfo { Id = "my.x", Editor = new() { ["shadowSize"] = Json.Element(size) } }))!;
        shadows["the theme template"] = Shadow(File.ReadAllText(Path.Combine(Paths.TemplatesDir, "hello-theme", "theme.css")))!;
        foreach (var (size, shadow) in Workshop.ThemeRules.Shadows) shadows["workshop " + size] = shadow;
        Assert.Contains("instrument", shadows.Keys);
        Assert.Contains("paper", shadows.Keys);
        foreach (var (name, s) in shadows)
        {
            var e = EdgeAlpha(s);
            // under one step of 255 and a half: a line there can't be seen
            Assert.True(Math.Max(e.Bottom, Math.Max(e.Top, e.Side)) < 1.5 / 255, $"{name}: the window's edge cuts its shadow at {e.Bottom * 255:0.0}/255 (bottom), {e.Side * 255:0.0}/255 (sides): {s}");
        }
        // the old ones did leave a line, as measured on the screen (21/255 at the bottom of Instrument's)
        Assert.InRange(EdgeAlpha("0 10px 26px rgba(0, 0, 0, 0.34)").Bottom * 255, 15, 25);
    }
}
