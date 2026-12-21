using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;

namespace FullWidget;

/// Widget packages (.fwz): opened, shown, installed or uninstalled; the file association.
sealed partial class App
{
    // ───────────────────────── packages (.fwz) ─────────────────────────

    readonly Dictionary<string, PendingPackage> pendingPackages = new();

    /// Opens a package for installing: unpacks it and shows what it is and what it may do in the
    /// control center. Nothing is installed until the user says so there.
    /// `from`: what to show as its source instead of the file name (e.g. "from the FullWidget market").
    public void OpenPackage(string file, string? from = null)
    {
        // from the market: the control center stays on its page, where the user goes on (or back,
        // after a cancel)
        OpenControlCenter(page: from == null ? "add" : null);
        try
        {
            var p = Packages.Open(file);
            pendingPackages[p.Token] = p;
            var m = p.Manifest;
            var existing = Catalog.Find(m.Id);
            var before = existing == null ? new List<string>() : Permissions.Allowed(Config.Data, existing);
            controlCenter?.Post("install", new
            {
                token = p.Token,
                file = from ?? Path.GetFileName(file),
                id = m.Id,
                name = m.DisplayName,
                description = Text.Pick(m.Description),
                version = m.Version,
                author = m.Author,
                icon = Icons.For(m),
                permissions = m.Permissions.Where(Permissions.IsKnown).Distinct(StringComparer.OrdinalIgnoreCase),
                unknown = m.Permissions.Where(x => !Permissions.IsKnown(x)),
                newPermissions = m.Permissions.Where(x => Permissions.IsKnown(x) && !Permissions.Has(before, x)),
                update = existing == null ? null : new
                {
                    from = existing.Version,
                    count = Config.Data.Instances.Count(i => i.Widget == m.Id),
                    // "newer", "same" (reinstall) or "older" (going back)
                    kind = Packages.CompareVersions(m.Version, existing.Version) switch { > 0 => "newer", 0 => "same", _ => "older" },
                },
            });
        }
        catch (InvalidDataException ex)
        {
            Log.Warn($"Package {file} refused: {ex.Message}");
            controlCenter?.Post("installError", new { file = Path.GetFileName(file), message = ex.Message });
        }
    }

    /// The user said yes: install (or update), allow its permissions, and put a new widget on the desktop.
    public object InstallPackage(string token)
    {
        if (!pendingPackages.Remove(token, out var p)) throw new BridgeException(Strings.AlreadyHandled);
        bool update = Catalog.Find(p.Manifest.Id) != null;
        foreach (var w in windows.Values.Where(w => w.Manifest.Id == p.Manifest.Id).ToList()) { w.Close(); windows.Remove(w.Cfg.Id); }
        hotReload?.Mute(Paths.UserWidgetsDir);
        try { Packages.Install(p, Catalog); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or InvalidDataException)
        {
            Packages.Cancel(p);
            Reopen(p.Manifest.Id);
            throw new BridgeException(string.Format(Strings.InstallFailed, ex.Message));
        }
        Catalog.Scan();
        var m = Catalog.Find(p.Manifest.Id) ?? throw new BridgeException(Strings.NotLoadedSeeLog);
        Permissions.Grant(Config.Data, m);
        Reopen(m.Id);
        string? instanceId = update ? null : AddWidget(m).Id;
        Config.SaveSoon();
        return new { id = m.Id, name = m.DisplayName, version = m.Version, update, instanceId };
    }

    public void CancelPackage(string token)
    {
        if (pendingPackages.Remove(token, out var p)) Packages.Cancel(p);
    }

    /// Removes a third-party widget: its copies on the desktop, their saved data, and its folder
    /// (to the Recycle Bin).
    public void Uninstall(WidgetManifest m)
    {
        if (m.Builtin) throw new BridgeException(Strings.BuiltinCantUninstall);
        foreach (var inst in Config.Data.Instances.Where(i => i.Widget == m.Id).ToList()) Remove(inst);
        hotReload?.Mute(m.Dir);
        Packages.Recycle(m.Dir);
        Config.Data.Grants.Remove(m.Id);
        Config.Data.OwnWidgets.RemoveAll(x => x.Equals(m.Id, StringComparison.OrdinalIgnoreCase));
        Catalog.Scan();
        Config.SaveSoon();
        Log.Info($"Uninstalled {m.Id}");
    }

    public void SetFileAssociation(bool on)
    {
        Config.Data.FileAssociation = on;
        if (on) FileAssociation.Register(dataDirArg); else FileAssociation.Unregister();
        Config.SaveSoon();
    }

    public bool FileAssociationActive => FileAssociation.IsRegistered(dataDirArg);
}
