using System.Runtime.InteropServices;
using FullWidget.Core;
using Microsoft.Win32;

namespace FullWidget.Shell;

/// Double-clicking a .fwz (widget), .fwtheme (theme) or .fwdesk (desk) file opens it with FullWidget. Per-user
/// (HKCU), no admin rights needed. .dwz files (from before the rename) open like .fwz.
///
/// A preview copy (Core/Channel.cs) has file types of its own (FullWidget.Preview.*) and takes
/// the extensions only when the user turns that on in it. The stable copy's start-up check, which
/// puts the file types back when something else took them, leaves them to a preview that still
/// exists.
static class FileAssociation
{
    const string StableProgId = "FullWidget.Package";
    const string PreviewProgId = "FullWidget.Preview.Package";
    const string StableThemeProgId = "FullWidget.Theme";
    const string PreviewThemeProgId = "FullWidget.Preview.Theme";
    const string StableDeskProgId = "FullWidget.Desk";
    const string PreviewDeskProgId = "FullWidget.Preview.Desk";
    const string LegacyProgId = "DeskWidgets.Package";
    static string ProgId => ProgIdFor(Channel.IsPreview);
    public static string ProgIdFor(bool preview) => preview ? PreviewProgId : StableProgId;
    static string ThemeProgId => Channel.IsPreview ? PreviewThemeProgId : StableThemeProgId;
    static string DeskProgId => Channel.IsPreview ? PreviewDeskProgId : StableDeskProgId;
    const string Classes = @"Software\Classes\";

    /// Each extension this copy opens, the file type it goes to, and that type's name.
    static (string Ext, string ProgId, string Name)[] Types =>
    [
        (Packages.Extension, ProgId, Strings.FwzTypeName),
        (ThemePackages.Extension, ThemeProgId, Strings.FwthemeTypeName),
        (Desks.Extension, DeskProgId, Strings.FwdeskTypeName),
        // .dwz belongs to the stable copy only
        .. Channel.IsPreview ? Array.Empty<(string, string, string)>() : [(Packages.LegacyExtension, ProgId, Strings.FwzTypeName)],
    ];
    static string[] Mine => Channel.IsPreview ? [PreviewProgId, PreviewThemeProgId, PreviewDeskProgId] : [StableProgId, StableThemeProgId, StableDeskProgId, LegacyProgId];

    static string Command(string? dataDirArg) =>
        $"\"{Environment.ProcessPath}\"" + (dataDirArg != null ? $" \"--data-dir={dataDirArg}\"" : "") + " \"%1\"";

    /// Whether .fwz, .fwtheme and .fwdesk files currently open with this copy of FullWidget (and this data folder).
    public static bool IsRegistered(string? dataDirArg)
    {
        if (StorePackage.IsPackaged) return true; // the package declares the file types
        foreach (var (ext, progId, _) in Types.Where(t => t.Ext != Packages.LegacyExtension))
        {
            using var e = Registry.CurrentUser.OpenSubKey(Classes + ext);
            using var cmd = Registry.CurrentUser.OpenSubKey(Classes + progId + @"\shell\open\command");
            if (e?.GetValue(null) as string != progId || cmd?.GetValue(null) as string != Command(dataDirArg)) return false;
        }
        return true;
    }

    /// .fwz opens with the other kind of copy (stable or preview), which is still there.
    static bool OtherCopyHasIt()
    {
        string other = ProgIdFor(!Channel.IsPreview);
        using var ext = Registry.CurrentUser.OpenSubKey(Classes + Packages.Extension);
        if (ext?.GetValue(null) as string != other) return false;
        using var cmd = Registry.CurrentUser.OpenSubKey(Classes + other + @"\shell\open\command");
        return cmd?.GetValue(null) is string c && c.StartsWith('"') && c.IndexOf('"', 1) is int end and > 1 && File.Exists(c[1..end]);
    }

    /// takeOver: the user asked for it (the switch). Without it (the check at start-up), file
    /// types the other kind of copy has are left alone.
    public static void Register(string? dataDirArg, bool takeOver = true)
    {
        if (StorePackage.IsPackaged) return;
        if (IsRegistered(dataDirArg)) return;
        if (!takeOver && OtherCopyHasIt()) return;
        try
        {
            foreach (var (e, progId, name) in Types)
            {
                using (var ext = Registry.CurrentUser.CreateSubKey(Classes + e))
                {
                    // .dwz only if nothing else has it, or the old DeskWidgets did
                    if (e == Packages.LegacyExtension && ext.GetValue(null) is string other && other != LegacyProgId && other != progId) continue;
                    ext.SetValue(null, progId);
                    ext.SetValue("Content Type", "application/zip");
                }
                using var prog = Registry.CurrentUser.CreateSubKey(Classes + progId);
                prog.SetValue(null, name);
                using (var icon = prog.CreateSubKey("DefaultIcon")) icon.SetValue(null, $"\"{Environment.ProcessPath}\",0");
                using (var cmd = prog.CreateSubKey(@"shell\open\command")) cmd.SetValue(null, Command(dataDirArg));
            }
            if (!Channel.IsPreview) Registry.CurrentUser.DeleteSubKeyTree(Classes + LegacyProgId, throwOnMissingSubKey: false);
            Changed();
            Log.Info($"Registered the .fwz and .fwtheme file types ({ProgId}, {ThemeProgId})");
        }
        catch (Exception ex) { Log.Warn($"Could not register the file types: {ex.Message}"); }
    }

    /// Removes the associations, but only if they still point to this copy of FullWidget.
    public static void Unregister()
    {
        if (StorePackage.IsPackaged) return;
        try
        {
            // only if the file type opens this copy: another copy (another folder) keeps its own
            using (var cmd = Registry.CurrentUser.OpenSubKey(Classes + ProgId + @"\shell\open\command"))
                if (cmd?.GetValue(null) is string c && Environment.ProcessPath is string exe
                    && !c.StartsWith($"\"{exe}\"", StringComparison.OrdinalIgnoreCase)) return;
            bool any = false;
            foreach (var (e, _, _) in Types)
            {
                using (var ext = Registry.CurrentUser.OpenSubKey(Classes + e))
                    if (ext?.GetValue(null) is not string p || !Mine.Contains(p)) continue;
                Registry.CurrentUser.DeleteSubKeyTree(Classes + e, throwOnMissingSubKey: false);
                any = true;
            }
            if (!any) return;
            foreach (var p in Mine) Registry.CurrentUser.DeleteSubKeyTree(Classes + p, throwOnMissingSubKey: false);
            Changed();
            Log.Info($"Removed the .fwz and .fwtheme file types ({ProgId})");
        }
        catch (Exception ex) { Log.Warn($"Could not remove the file types: {ex.Message}"); }
    }

    const int SHCNE_ASSOCCHANGED = 0x08000000;

    [DllImport("shell32.dll")]
    static extern void SHChangeNotify(int eventId, uint flags, IntPtr item1, IntPtr item2);

    static void Changed() => SHChangeNotify(SHCNE_ASSOCCHANGED, 0, IntPtr.Zero, IntPtr.Zero);
}
