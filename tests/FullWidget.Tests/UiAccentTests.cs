using System.Text.Json;
using FullWidget.Core;
using FullWidget.Windows;
using Xunit;

namespace FullWidget.Tests;

/// The colour of FullWidget's own windows (Windows/UiAccent.cs; 設定 → 一般 → 主題色).
public class UiAccentTests
{
    static double[] Rgb(string hex) => Enumerable.Range(0, 3).Select(i => (double)Convert.ToInt32(hex.Substring(1 + i * 2, 2), 16)).ToArray();

    [Theory]
    [InlineData(null, null)]
    [InlineData("", null)]
    [InlineData("#7DE2C4", null)] // the default isn't kept
    [InlineData(" #FF9FC6 ", "#ff9fc6")]
    [InlineData("System", "system")]
    public void WhatIsKept(string? picked, string? kept) => Assert.Equal(kept, UiAccent.Clean(picked));

    [Theory]
    [InlineData("red")]
    [InlineData("#fff")]
    [InlineData("#12345g")]
    [InlineData("#7cc7ff;} body{")]
    public void NotAColourIsRefused(string picked)
    {
        Assert.Throws<ArgumentException>(() => UiAccent.Clean(picked));
        Assert.Equal(UiAccent.Default, UiAccent.Of(picked, "#0078d4").Accent); // in a config.json edited by hand
    }

    [Theory]
    [InlineData("#7cc7ff")]
    [InlineData("#ffd071")]
    public void AColourThatCanBeReadStaysAsItIs(string hex) => Assert.Equal(hex, UiAccent.Of(hex, "#0078d4").Accent);

    [Theory]
    [InlineData("#000000")]
    [InlineData("#0000ff")]
    [InlineData("#5a0012")]
    [InlineData("#ffffff")]
    [InlineData("#808080")]
    public void AlwaysReadable(string hex)
    {
        var c = UiAccent.Of(hex, "#0078d4");
        Assert.True(UiAccent.Contrast(Rgb(c.Accent), Rgb("#1b1f26")) >= 4.9, c.Accent);
        Assert.True(UiAccent.Contrast(Rgb(c.Accent), Rgb(c.Ink)) >= 4.5, $"{c.Ink} on {c.Accent}");
        Assert.Equal(string.Join(' ', Rgb(c.Accent)), c.Rgb);
    }

    [Fact]
    public void FollowsWindows()
    {
        Assert.Equal("#60cdff", UiAccent.Of("system", "#60cdff").Accent);
        Assert.NotEqual(UiAccent.Of("system", "#60cdff"), UiAccent.Of("system", "#ff8c00"));
    }

    [Fact]
    public void KeptInTheSettings()
    {
        Assert.Null(new AppConfig().UiAccent);
        var json = JsonSerializer.Serialize(new AppConfig { UiAccent = "#ff9fc6" }, Json.File);
        Assert.Equal("#ff9fc6", JsonSerializer.Deserialize<AppConfig>(json, Json.File)!.UiAccent);
    }
}
