using FullWidget.Core;
using Xunit;

namespace FullWidget.Tests;

public class SemVerTests
{
    [Fact]
    public void Orders_releases_and_previews()
    {
        // each comes after the one before it
        string[] order =
        [
            "1.5.1", "1.6.0", "2.0.0-alpha", "2.0.0-preview", "2.0.0-preview.1", "2.0.0-preview.2",
            "2.0.0-preview.10", "2.0.0-preview.10.1", "2.0.0-rc.1", "2.0.0", "2.0.1", "2.1.0-preview.1", "10.0.0",
        ];
        for (int i = 0; i < order.Length; i++)
            for (int j = 0; j < order.Length; j++)
                Assert.True(Math.Sign(SemVer.Compare(order[i], order[j])) == Math.Sign(i.CompareTo(j)), $"{order[i]} vs {order[j]}");
    }

    [Theory]
    [InlineData("1.6.0", "v1.6.0")]
    [InlineData("1.6", "1.6.0")]
    [InlineData("2.0.0-preview.1", "2.0.0-preview.1+abc123")]
    public void Same_version(string a, string b) => Assert.Equal(0, SemVer.Compare(a, b));

    [Theory]
    [InlineData("2.0.0-preview.1", true)]
    [InlineData("v2.0.0-rc.1+sha", true)]
    [InlineData("2.0.0", false)]
    [InlineData("2.0.0+sha", false)]
    public void Knows_a_prerelease(string v, bool pre) => Assert.Equal(pre, SemVer.IsPrerelease(v));

    [Theory]
    [InlineData("")]
    [InlineData("latest")]
    [InlineData("1.x")]
    [InlineData("2.0.0-")]
    [InlineData("2.0.0-pre..1")]
    [InlineData("1.2.3.4.5")]
    public void Rejects_what_isnt_a_version(string v)
    {
        Assert.False(SemVer.Valid(v));
        Assert.True(SemVer.Compare(v, "0.0.1") < 0); // unreadable comes first
    }

    [Fact]
    public void Core_drops_the_prerelease() => Assert.Equal("2.0.0", SemVer.Core("2.0.0-preview.1+sha"));
}
