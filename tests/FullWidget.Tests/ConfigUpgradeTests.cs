using System.IO.Compression;
using System.Text.Json;
using FullWidget.Core;
using Xunit;

namespace FullWidget.Tests;

/// Settings from 1.x: backed up, then brought up to this format (AppConfig.cs, ConfigStore.Upgrade).
public class ConfigUpgradeTests
{
    /// config.json as FullWidget 1.6 writes it: two widgets, one turned off, a layout, the paper theme with a tweak.
    const string Config16 = """
        {
          "version": 1,
          "firstRunDone": true,
          "language": "auto",
          "themeId": "paper",
          "theme": { "radius": 8 },
          "fileAssociation": false,
          "instances": [
            { "id": "a1b2c3d4e5", "widget": "fullwidget.clock", "x": 100, "y": 120, "width": 260, "height": 140, "layer": "desktop",
              "settings": { "seconds": true }, "appearance": {} },
            { "id": "f6g7h8i9j0", "widget": "fullwidget.notes", "x": 400, "y": 120, "width": 240, "height": 240, "off": true,
              "settings": {}, "appearance": { "accentColor": "#ff8800" } }
          ],
          "layouts": [ { "id": "l1", "name": "工作", "widgets": { "a1b2c3d4e5": { "x": 100, "y": 120, "width": 260, "height": 140 } } } ],
          "activeLayout": "l1"
        }
        """;

    static string[] UpgradeBackups() =>
        Directory.Exists(Backup.SafetyDir) ? Directory.GetFiles(Backup.SafetyDir, "before-*" + Backup.Extension) : [];

    [Fact]
    public void Settings_from_16_are_backed_up_then_upgraded_with_everything_kept()
    {
        using var t = new TempData();
        t.Write("config.json", Config16);
        t.Write("storage/f6g7h8i9j0.json", """{ "text": "買牛奶" }""");

        var store = new ConfigStore();
        store.Load();

        var c = store.Data;
        Assert.Equal(AppConfig.CurrentVersion, c.Version);
        Assert.Equal("paper", c.ThemeId);
        Assert.Equal(8, c.Theme["radius"].GetInt32());
        Assert.Equal(["fullwidget.clock", "fullwidget.notes"], c.Instances.Select(i => i.Widget));
        Assert.True(c.Instances[1].Off);
        Assert.Equal("#ff8800", c.Instances[1].Appearance["accentColor"].GetString());
        Assert.Equal("工作", Assert.Single(c.Layouts).Name);
        Assert.Equal("l1", c.ActiveLayout);
        Assert.False(c.FileAssociation);

        // on disk in the new format
        using (var saved = JsonDocument.Parse(File.ReadAllText(Paths.ConfigFile)))
            Assert.Equal(AppConfig.CurrentVersion, saved.RootElement.GetProperty("version").GetInt32());

        // and the backup holds the 1.6 file as it was, with what the widgets saved
        var backup = Assert.Single(UpgradeBackups());
        Assert.Equal(backup, store.UpgradeBackup);
        Assert.StartsWith("before-" + App.Version + "-", Path.GetFileName(backup));
        using var zip = ZipFile.OpenRead(backup);
        using (var r = new StreamReader(zip.GetEntry("config.json")!.Open()))
            Assert.Equal(Config16, r.ReadToEnd());
        Assert.NotNull(zip.GetEntry("storage/f6g7h8i9j0.json"));
    }

    [Fact]
    public void A_backup_made_before_the_upgrade_restores_in_16()
    {
        // what 1.6 checks before restoring (Backup.Check): the manifest's backup format isn't newer than 1
        using var t = new TempData();
        t.Write("config.json", Config16);
        var store = new ConfigStore();
        store.Load();
        using var zip = ZipFile.OpenRead(store.UpgradeBackup!);
        using var m = JsonDocument.Parse(zip.GetEntry("fullwidget-backup.json")!.Open());
        Assert.Equal("FullWidget", m.RootElement.GetProperty("app").GetString());
        Assert.Equal(1, m.RootElement.GetProperty("format").GetInt32());
    }

    [Fact]
    public void Upgraded_settings_are_left_alone_the_next_time()
    {
        using var t = new TempData();
        t.Write("config.json", Config16);
        new ConfigStore().Load();
        var again = new ConfigStore();
        again.Load();
        Assert.Null(again.UpgradeBackup);
        Assert.Single(UpgradeBackups());
    }

    [Fact]
    public void A_fresh_start_needs_no_backup()
    {
        using var t = new TempData();
        var store = new ConfigStore();
        store.Load();
        Assert.Equal(AppConfig.CurrentVersion, store.Data.Version);
        Assert.Empty(UpgradeBackups());
    }

    [Fact]
    public void Settings_from_a_newer_FullWidget_keep_their_number()
    {
        using var t = new TempData();
        t.Write("config.json", """{ "version": 99, "firstRunDone": true, "instances": [] }""");
        var store = new ConfigStore();
        store.Load();
        Assert.Equal(99, store.Data.Version);
        Assert.Empty(UpgradeBackups());
    }

    [Fact]
    public void Without_a_backup_nothing_is_upgraded()
    {
        using var t = new TempData();
        t.Write("config.json", Config16);
        // a file where the backups folder should be: no backup can be written
        Directory.CreateDirectory(Path.GetDirectoryName(Backup.SafetyDir)!);
        File.WriteAllText(Backup.SafetyDir, "");
        var store = new ConfigStore();
        store.Load();
        Assert.Equal(1, store.Data.Version);
        Assert.Null(store.UpgradeBackup);
        Assert.Contains("\"version\": 1", File.ReadAllText(Paths.ConfigFile));
    }
}
