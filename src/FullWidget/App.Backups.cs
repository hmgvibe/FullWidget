using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;

namespace FullWidget;

/// Backups (Core/Backup.cs), and a preview copy taking the stable copy's data.
sealed partial class App
{
    // ───────────────────────── backups (Core/Backup.cs) ─────────────────────────

    /// Everything that makes FullWidget yours, written to one file as it is right now.
    public void CreateBackup(string file)
    {
        Config.SaveNow();
        Storage.Flush();
        Backup.Create(file);
    }

    /// Unpacks a backup and restarts, which puts it in place of the current data.
    public void RestoreBackup(string file)
    {
        Backup.Stage(file);
        Log.Info($"Restoring {file}: restarting");
        Post(() => Restart());
    }

    // ── a preview copy next to the stable FullWidget (Core/Channel.cs) ──

    /// Still to ask whether to copy the stable copy's settings and widgets.
    public bool OfferCopyFromStable => Paths.StableDataDir != null && !Config.Data.CopyFromStableAsked;

    /// The user answered (either way): not asked again; the button in Settings stays.
    public void CopyFromStableAnswered()
    {
        if (Config.Data.CopyFromStableAsked) return;
        Config.Data.CopyFromStableAsked = true;
        Config.SaveSoon();
    }

    /// Copies the stable copy's settings, widgets and what they saved over this copy's, which is
    /// backed up first (like a restore), then restarts. The stable copy's folder is only read.
    public void CopyFromStable()
    {
        var from = Paths.StableDataDir ?? throw new BridgeException(Strings.NotABackup);
        CopyFromStableAnswered();
        Config.SaveNow();
        Backup.StageStable(from);
        Log.Info($"Copying the stable FullWidget's data from {from}: restarting");
        Post(() => Restart());
    }
}
