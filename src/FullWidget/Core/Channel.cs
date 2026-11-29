using System.Reflection;

namespace FullWidget.Core;

/// Which line of releases this copy belongs to, decided by its own version. One with a
/// pre-release part ("2.0.0-preview.1", set in FullWidget.csproj or with -p:Version=…) is a
/// preview: it keeps its data in folders of its own ("FullWidget Preview"), and starts with
/// Windows and opens .fwz files under names of its own, so it can be installed and run next to
/// the stable FullWidget without touching that one's settings.
static class Channel
{
    /// The full version, pre-release part included ("2.0.0-preview.1"), without build metadata.
    public static string Version { get; } = Find();

    public static bool IsPreview { get; } = SemVer.IsPrerelease(Version);

    /// What the data folders and the startup entry are called: "FullWidget" or "FullWidget Preview".
    public static string Name => NameFor(IsPreview);
    public static string NameFor(bool preview) => preview ? "FullWidget Preview" : "FullWidget";

    static string Find()
    {
        var asm = typeof(Channel).Assembly;
        var info = asm.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion?.Split('+')[0];
        return SemVer.Valid(info) ? info! : asm.GetName().Version!.ToString(3);
    }
}
