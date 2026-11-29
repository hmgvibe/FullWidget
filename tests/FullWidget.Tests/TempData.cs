using FullWidget.Core;
using Xunit;

// Paths (and so the log, the config, the backups) is one static place: tests take turns.
[assembly: CollectionBehavior(DisableTestParallelization = true)]

namespace FullWidget.Tests;

/// A data folder of its own for one test, as --data-dir gives one; deleted afterwards.
sealed class TempData : IDisposable
{
    public string Dir { get; } = Path.Combine(Path.GetTempPath(), "FullWidget.Tests", Guid.NewGuid().ToString("N")[..8]);

    public TempData()
    {
        Paths.Init(Dir);
    }

    public string Write(string relative, string text)
    {
        var path = Path.Combine(Dir, relative);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllText(path, text);
        return path;
    }

    public void Dispose()
    {
        try { Directory.Delete(Dir, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
