using System.Text.Json;
using FullWidget.Shell;
using Xunit;

namespace FullWidget.Tests;

/// Reads (never empties) this PC's Recycle Bin: only the local fixed drives are asked (issue #7).
public class RecycleBinTests
{
    [Fact]
    public async Task ReadsItemsAndSize()
    {
        using var data = new TempData();
        var r = JsonSerializer.SerializeToElement(await PowerActions.RecycleBinAsync());
        Assert.True(r.GetProperty("items").GetInt64() >= 0);
        Assert.True(r.GetProperty("size").GetInt64() >= 0);
    }

    [Fact]
    public async Task AskersTogetherShareOneQuery()
    {
        using var data = new TempData();
        var a = PowerActions.RecycleBinAsync();
        var b = PowerActions.RecycleBinAsync();
        Assert.Equal(JsonSerializer.Serialize(await a), JsonSerializer.Serialize(await b));
    }
}
