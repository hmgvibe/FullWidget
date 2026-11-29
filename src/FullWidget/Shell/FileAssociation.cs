using System.Runtime.InteropServices;
using FullWidget.Core;
using Microsoft.Win32;

namespace FullWidget.Shell;

/// Double-clicking a .fwz file opens it with FullWidget. Per-user (HKCU), no admin rights needed.
/// .dwz files (from before the rename) open the same way.
///
/// A preview copy (Core/Channel.cs) has a file type of its own (FullWidget.Preview.Package) and
/// takes .fwz only when the user turns that on in it. The stable copy's start-up check, which puts
/// the file type back when something else took it, leaves it to a preview that still exists.
static class FileAssociation
{
    const string StableProgId = "FullWidget.Package";
    const string PreviewProgId = "FullWidget.Preview.Package";
    const string LegacyProgId = "DeskWidgets.Package";
    static string ProgId => ProgIdFor(Channel.IsPreview);
    public static string ProgIdFor(bool preview) => preview ? PreviewProgId : StableProgId;
    /// .dwz belongs to the stable copy only.
    static string[] Extensions => Channel.IsPreview ? [Packages.Extension] : [Packages.Extension, Packages.LegacyExtension];
    const string Classes = @"Software\Classes\";

    static string Command(string? dataDirArg) =>
        $"\"{Environment.ProcessPath}\"" + (dataDirArg != null ? $" \"--data-dir={dataDirArg}\"" : "") + " \"%1\"";

    /// Whether .fwz files currently open with this copy of FullWidget (and this data folder).
    public static bool IsRegistered(string? dataDirArg)
    {
        if (StorePackage.IsPackaged) return true; // the package declares the file type
        using var ext = Registry.CurrentUser.OpenSubKey(Classes + Packages.Extension);
        using var cmd = Registry.CurrentUser.OpenSubKey(Classes + ProgId + @"\shell\open\command");
        return ext?.GetValue(null) as string == ProgId && cmd?.GetValue(null) as string == Command(dataDirArg);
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

    /// takeOver: the user asked for it (the switch). Without it (the check at start-up), a file
    /// type the other kind of copy has is left alone.
    public static void Register(string? dataDirArg, bool takeOver = true)
    {
        if (StorePackage.IsPackaged) return;
        if (IsRegistered(dataDirArg)) return;
        if (!takeOver && OtherCopyHasIt()) return;
        try
        {
            foreach (var e in Extensions)
                using (var ext = Registry.CurrentUser.CreateSubKey(Classes + e))
                {
                    // .dwz only if nothing else has it, or the old DeskWidgets did
                    if (e == Packages.LegacyExtension && ext.GetValue(null) is string other && other != LegacyProgId && other != ProgId) continue;
                    ext.SetValue(null, ProgId);
                    ext.SetValue("Content Type", "application/zip");
                }
            if (!Channel.IsPreview) Registry.CurrentUser.DeleteSubKeyTree(Classes + LegacyProgId, throwOnMissingSubKey: false);
            using (var prog = Registry.CurrentUser.CreateSubKey(Classes + ProgId))
            {
                prog.SetValue(null, Strings.FwzTypeName);
                using (var icon = prog.CreateSubKey("DefaultIcon")) icon.SetValue(null, $"\"{Environment.ProcessPath}\",0");
                using (var cmd = prog.CreateSubKey(@"shell\open\command")) cmd.SetValue(null, Command(dataDirArg));
            }
            Changed();
            Log.Info($"Registered .fwz file type ({ProgId})");
        }
        catch (Exception ex) { Log.Warn($"Could not register .fwz: {ex.Message}"); }
    }

    /// Removes the association, but only if it still points to this copy of FullWidget.
    public static void Unregister()
    {
        if (StorePackage.IsPackaged) return;
        try
        {
            // only if the file type opens this copy: another copy (another folder) keeps its own
            using (var cmd = Registry.CurrentUser.OpenSubKey(Classes + ProgId + @"\shell\open\command"))
                if (cmd?.GetValue(null) is string c && Environment.ProcessPath is string exe
                    && !c.StartsWith($"\"{exe}\"", StringComparison.OrdinalIgnoreCase)) return;
            var mine = Channel.IsPreview ? new[] { PreviewProgId } : new[] { StableProgId, LegacyProgId };
            bool any = false;
            foreach (var e in Extensions)
            {
                using (var ext = Registry.CurrentUser.OpenSubKey(Classes + e))
                    if (ext?.GetValue(null) is not string p || !mine.Contains(p)) continue;
                Registry.CurrentUser.DeleteSubKeyTree(Classes + e, throwOnMissingSubKey: false);
                any = true;
            }
            if (!any) return;
            foreach (var p in mine) Registry.CurrentUser.DeleteSubKeyTree(Classes + p, throwOnMissingSubKey: false);
            Changed();
            Log.Info($"Removed .fwz file type ({ProgId})");
        }
        catch (Exception ex) { Log.Warn($"Could not remove .fwz association: {ex.Message}"); }
    }

    const int SHCNE_ASSOCCHANGED = 0x08000000;

    [DllImport("shell32.dll")]
    static extern void SHChangeNotify(int eventId, uint flags, IntPtr item1, IntPtr item2);

    static void Changed() => SHChangeNotify(SHCNE_ASSOCCHANGED, 0, IntPtr.Zero, IntPtr.Zero);
}
