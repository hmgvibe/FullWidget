using FullWidget.Core;
using FullWidget.Shell;
using Xunit;

namespace FullWidget.Tests;

/// A preview copy beside the stable one (Core/Channel.cs): names of its own, and copying the
/// stable copy's data in without touching it.
public class PreviewTests
{
    [Fact]
    public void A_preview_has_names_of_its_own()
    {
        Assert.Equal("FullWidget", Channel.NameFor(false));
        Assert.Equal("FullWidget Preview", Channel.NameFor(true));
        Assert.Equal(Updater.PreviewFolder, Channel.NameFor(true));
        Assert.NotEqual(FileAssociation.ProgIdFor(false), FileAssociation.ProgIdFor(true));
        Assert.Equal("FullWidget.Package", FileAssociation.ProgIdFor(false)); // what 1.x registered
    }

    [Fact]
    public void This_build_knows_its_channel_from_its_version()
    {
        Assert.Equal(SemVer.IsPrerelease(App.Version), Channel.IsPreview);
        Assert.True(SemVer.Valid(App.Version));
    }

    [Fact]
    public void Copying_from_the_stable_copy_swaps_its_data_in_and_leaves_it_alone()
    {
        using var stable = new TempData();
        stable.Write("config.json", """{ "version": 1, "firstRunDone": true, "themeId": "type", "instances": [ { "id": "s1", "widget": "fullwidget.todo" } ] }""");
        stable.Write("storage/s1.json", """{ "items": ["寫週報"] }""");
        stable.Write("widgets/me.hello/widget.json", """{ "id": "me.hello" }""");
        var before = Directory.GetFiles(stable.Dir, "*", SearchOption.AllDirectories)
            .ToDictionary(f => f, File.ReadAllText);

        using var preview = new TempData();
        preview.Write("config.json", """{ "version": 2, "firstRunDone": true, "themeId": "paper", "instances": [] }""");

        Backup.StageStable(stable.Dir);
        Assert.Equal(Backup.FromStable, Backup.ApplyStaged(out bool failed));
        Assert.False(failed);

        var store = new ConfigStore();
        store.Load();
        Assert.Equal("type", store.Data.ThemeId);
        Assert.Equal("fullwidget.todo", Assert.Single(store.Data.Instances).Widget);
        Assert.Contains("寫週報", File.ReadAllText(Path.Combine(preview.Dir, "storage", "s1.json")));
        Assert.True(File.Exists(Path.Combine(preview.Dir, "widgets", "me.hello", "widget.json")));
        // the preview's own settings were kept first, like before a restore
        Assert.Single(Directory.GetFiles(Backup.SafetyDir, "before-restore-*"));
        // nothing of the temporary copy is left
        Assert.Empty(Directory.GetFiles(Backup.SafetyDir, "from-stable-*"));

        // the stable copy's files are exactly as they were
        var after = Directory.GetFiles(stable.Dir, "*", SearchOption.AllDirectories)
            .Where(f => !f.StartsWith(Path.Combine(stable.Dir, "local"))) // the log of the first TempData
            .ToDictionary(f => f, File.ReadAllText);
        foreach (var (f, text) in before.Where(kv => !kv.Key.StartsWith(Path.Combine(stable.Dir, "local"))))
            Assert.Equal(text, after[f]);
    }

    [Fact]
    public void The_stable_copys_summary_names_its_widgets()
    {
        using var stable = new TempData();
        stable.Write("config.json", """{ "version": 1, "instances": [ { "id": "a", "widget": "fullwidget.clock" }, { "id": "b", "widget": "fullwidget.notes", "off": true } ] }""");
        using var preview = new TempData();
        var s = Backup.InspectStable(stable.Dir, id => id == "fullwidget.clock" ? "時鐘" : null);
        Assert.Equal(2, s.Widgets);
        Assert.Equal(1, s.Off);
        Assert.Equal(["時鐘"], s.Names);
        Assert.Equal(stable.Dir, s.File);
        Assert.Equal("", s.Version);
    }
}
