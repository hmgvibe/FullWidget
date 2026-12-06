using System.Text;
using System.Text.Json;
using FullWidget.Windows;
using FullWidget.Workshop;
using Xunit;

namespace FullWidget.Tests;

/// The workshop by hand (人工工坊, App.Handshop.cs): widget.json changed from its 組件 tab
/// (Workshop/ManifestText.cs), files written as they're typed (Draft.WriteLive), and a widget's
/// widget.json made plain JSON for the website's widget host (DeskPreview.PlainJson).
public class HandshopTests
{
    static void UseSource() =>
        Environment.SetEnvironmentVariable("FULLWIDGET_DEV_ROOT", Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "../../../../..")));

    const string Manifest = """
        {
          // 組件的說明檔。可以寫註解（像這兩行）。
          "id": "my.water",
          "name": "Water",
          "description": "我自己寫的組件",
          "size": { "width": 260, "height": 150, "minWidth": 180, "minHeight": 110, "grow": 1 },
          /* a "name": "not this one" in a comment */
          "settings": [
            { "key": "name", "type": "text", "label": "名字", "default": "x" }
          ]
        }
        """;

    [Fact]
    public void Manifest_OneValueAtATimeTheRestAsWritten()
    {
        var t = ManifestText.SetString(Manifest, "name", "喝水 \"紀錄\"");
        Assert.Contains("\"name\": \"喝水 \\\"紀錄\\\"\",", t);
        Assert.Contains("// 組件的說明檔。可以寫註解（像這兩行）。", t);
        // a setting called "name", and one in a comment, aren't the widget's name
        Assert.Contains("{ \"key\": \"name\", \"type\": \"text\"", t);
        Assert.Contains("/* a \"name\": \"not this one\" in a comment */", t);

        t = ManifestText.SetSize(t, new Dictionary<string, object> { ["width"] = 300.0, ["resizable"] = false });
        Assert.Contains("\"size\": { \"width\": 300, \"height\": 150, \"minWidth\": 180, \"minHeight\": 110, \"grow\": 1, \"resizable\": false },", t);
        ManifestText.Check(t);
        using var doc = JsonDocument.Parse(t, new JsonDocumentOptions { CommentHandling = JsonCommentHandling.Skip });
        Assert.Equal("喝水 \"紀錄\"", doc.RootElement.GetProperty("name").GetString());
        Assert.Equal(300, doc.RootElement.GetProperty("size").GetProperty("width").GetDouble());
        Assert.Equal(Manifest.Split('\n').Length, t.Split('\n').Length);
    }

    [Fact]
    public void Manifest_WhatIsntThereIsAdded()
    {
        Assert.Equal("{\n  \"description\": \"a\",\n  \"id\": \"my.x\"\n}", ManifestText.SetString("{\n  \"id\": \"my.x\"\n}", "description", "a"));
        Assert.Equal("{\r\n  \"description\": \"a\"\r\n}", ManifestText.SetString("{\r\n}", "description", "a"));
        var t = ManifestText.SetSize("{}", new Dictionary<string, object> { ["width"] = 200.0 });
        ManifestText.Check(t);
        Assert.Contains("\"size\": { \"width\": 200 }", t);
        // a name in several languages becomes the one name
        Assert.Equal("{ \"name\": \"乙\", \"id\": \"my.x\" }", ManifestText.SetString("{ \"name\": { \"zh-TW\": \"甲\", \"en\": \"A\" }, \"id\": \"my.x\" }", "name", "乙"));
        Assert.Throws<InvalidDataException>(() => ManifestText.Check("{ \"a\": }"));
    }

    [Fact]
    public void Drafts_WrittenAsTypedAVersionOnlyWhenAsked()
    {
        using var t = new TempData();
        UseSource();
        var d = Draft.Create("Water", "my.water");
        Assert.Equal("style.css", d.WriteLive("./style.css", "body { color: red; }"));
        Assert.Equal("body { color: red; }", File.ReadAllText(Path.Combine(d.WidgetDir, "style.css")));
        Assert.Single(d.Versions);
        // widget.json keeps the draft's id, as a reply's does
        var json = File.ReadAllText(Path.Combine(d.WidgetDir, "widget.json"));
        d.WriteLive("widget.json", json.Replace("\"my.water\"", "\"someone.else\""));
        Assert.Contains("\"id\": \"my.water\"", File.ReadAllText(Path.Combine(d.WidgetDir, "widget.json")));
        d.WriteLive("js/more.js", "// more");
        Assert.True(File.Exists(Path.Combine(d.WidgetDir, "js", "more.js")));

        Assert.Throws<Draft.DraftException>(() => d.WriteLive("../x.js", ""));
        Assert.Throws<Draft.DraftException>(() => d.WriteLive("run.exe", ""));
        Assert.Throws<Draft.DraftException>(() => d.WriteLive("big.js", new string('x', 6 << 20)));
        Assert.False(File.Exists(Path.Combine(d.WidgetDir, "big.js")));

        d.Snapshot("hand", "style.css、widget.json");
        Assert.Equal(new[] { "start", "hand" }, d.Versions.Select(v => v.Kind));
        d.Undo();
        Assert.DoesNotContain("color: red", File.ReadAllText(Path.Combine(d.WidgetDir, "style.css")));
    }

    [Fact]
    public void PlainJson_ForTheWidgetHost()
    {
        using var t = new TempData();
        var file = t.Write("w/widget.json", Manifest);
        using (var doc = JsonDocument.Parse(DeskPreview.PlainJson(file))) // no comments allowed here
            Assert.Equal("my.water", doc.RootElement.GetProperty("id").GetString());
        Assert.Equal("{ nope", Encoding.UTF8.GetString(DeskPreview.PlainJson(t.Write("w2/widget.json", "{ nope"))));
    }
}
