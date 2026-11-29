using System.Text.Json;
using FullWidget.Core;
using Xunit;

namespace FullWidget.Tests;

/// Which release the update check takes from GitHub's list (Core/Updater.cs).
public class UpdaterTests
{
    static string Release(string tag, bool pre = false, bool draft = false, bool digest = true) => $$"""
        {
          "tag_name": "{{tag}}", "prerelease": {{(pre ? "true" : "false")}}, "draft": {{(draft ? "true" : "false")}},
          "html_url": "https://github.com/hmgvibe/FullWidget/releases/tag/{{tag}}",
          "assets": [
            { "name": "FullWidget-{{tag.TrimStart('v')}}-win-x64.zip", "size": 1000,
              "browser_download_url": "https://github.com/hmgvibe/FullWidget/releases/download/{{tag}}/FullWidget-{{tag.TrimStart('v')}}-win-x64.zip"
              {{(digest ? ", \"digest\": \"sha256:ABCDEF\"" : "")}} },
            { "name": "FullWidget-{{tag.TrimStart('v')}}-setup.exe", "size": 2000, "digest": "sha256:123456",
              "browser_download_url": "https://github.com/hmgvibe/FullWidget/releases/download/{{tag}}/FullWidget-{{tag.TrimStart('v')}}-setup.exe" }
          ]
        }
        """;

    static JsonElement Feed(params string[] releases) => JsonDocument.Parse("[" + string.Join(",", releases) + "]").RootElement;

    static readonly JsonElement List = Feed(
        Release("v2.1.0-preview.1", pre: true, draft: true),
        Release("v2.0.0-preview.2", pre: true),
        Release("v2.0.0-preview.1", pre: true),
        Release("v1.6.1"),
        Release("v1.6.0"),
        Release("not-a-version"));

    [Fact]
    public void Stable_copies_take_the_newest_stable_release()
    {
        var r = Updater.Pick(List, previews: false, kind: "zip");
        Assert.NotNull(r);
        Assert.Equal("1.6.1", r.Version);
        Assert.False(r.Prerelease);
        Assert.Equal("FullWidget-1.6.1-win-x64.zip", r.Asset);
        Assert.Equal("abcdef", r.Sha256);
    }

    [Fact]
    public void With_previews_the_newest_preview_is_taken_but_never_a_draft()
    {
        var r = Updater.Pick(List, previews: true, kind: "installer");
        Assert.NotNull(r);
        Assert.Equal("2.0.0-preview.2", r.Version);
        Assert.True(r.Prerelease);
        Assert.Equal("FullWidget-2.0.0-preview.2-setup.exe", r.Asset);
    }

    [Fact]
    public void A_stable_release_comes_after_its_previews()
    {
        var feed = Feed(Release("v2.0.0-preview.3", pre: true), Release("v2.0.0"), Release("v2.0.0-rc.1", pre: true));
        Assert.Equal("2.0.0", Updater.Pick(feed, previews: true, kind: "zip")!.Version);
    }

    [Fact]
    public void A_preview_tag_counts_as_one_even_when_not_marked()
    {
        var feed = Feed(Release("v2.0.0-preview.1"), Release("v1.6.0"));
        Assert.Equal("1.6.0", Updater.Pick(feed, previews: false, kind: "zip")!.Version);
    }

    [Fact]
    public void One_release_on_its_own_works_too()
    {
        var one = JsonDocument.Parse(Release("v1.6.0")).RootElement;
        Assert.Equal("1.6.0", Updater.Pick(one, previews: false, kind: "zip")!.Version);
    }

    [Fact]
    public void No_checksum_no_release()
    {
        var feed = Feed(Release("v1.6.1", digest: false), Release("v1.6.0"));
        Assert.Null(Updater.Pick(feed, previews: false, kind: "zip")); // the newest has no checksum: nothing to offer
    }

    [Theory]
    [InlineData(true, false, "preview")]  // a stable copy found a preview: it goes next to this one
    [InlineData(false, true, "stable")]   // a preview found a stable version: that's installed on its own
    [InlineData(false, false, null)]
    [InlineData(true, true, null)]
    public void Crossing_between_stable_and_preview(bool releaseIsPreview, bool thisIsPreview, string? cross)
    {
        var r = new Updater.Release("2.0.0", "", "", "", 0, "", releaseIsPreview);
        Assert.Equal(cross, Updater.CrossFor(r, thisIsPreview));
    }
}
