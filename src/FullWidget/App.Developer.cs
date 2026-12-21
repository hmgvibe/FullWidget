using System.Diagnostics;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// Developer mode: scanning widgets again, reload on save, a new widget from the template, the guides.
sealed partial class App
{
    public void RescanWidgets()
    {
        Catalog.Scan();
        foreach (var w in windows.Values.ToList())
        {
            // Pick up edited manifests by reopening; plain file edits only need a reload.
            w.Close();
            windows.Remove(w.Cfg.Id);
        }
        foreach (var inst in Config.Data.Instances) Open(inst);
    }

    /// Closes and reopens the running copies of one widget, e.g. after its widget.json changed.
    void Reopen(string widgetId)
    {
        foreach (var w in windows.Values.Where(w => w.Manifest.Id.Equals(widgetId, StringComparison.OrdinalIgnoreCase)).ToList())
        {
            w.Close();
            windows.Remove(w.Cfg.Id);
        }
        foreach (var inst in Config.Data.Instances.Where(i => i.Widget.Equals(widgetId, StringComparison.OrdinalIgnoreCase) && !windows.ContainsKey(i.Id)))
            Open(inst);
    }

    public void ToggleDeveloperMode() => SetDeveloperMode(!Config.Data.DeveloperMode);

    public void SetDeveloperMode(bool on)
    {
        if (Config.Data.DeveloperMode == on) return;
        Config.Data.DeveloperMode = on;
        Config.SaveNow();
        if (on) StartHotReload(); else StopHotReload();
        RescanWidgets(); // re-creates the web views with the new settings
    }

    // ───────────────────────── developer: reload on save ─────────────────────────

    HotReload? hotReload;

    void StartHotReload()
    {
        StopHotReload();
        var roots = new List<string> { Paths.UserWidgetsDir };
        if (Paths.DevRoot) roots.AddRange(new[] { Paths.BuiltinWidgetsDir, Paths.SdkDir }); // working on FullWidget itself
        hotReload = new HotReload(roots, OnFilesChanged);
    }

    void StopHotReload()
    {
        hotReload?.Dispose();
        hotReload = null;
    }

    /// A saved file reloads the widgets that use it; a changed widget.json (or a new or removed
    /// widget folder) re-reads the catalog first.
    void OnFilesChanged(IReadOnlyCollection<string> paths)
    {
        var sdk = Path.GetFullPath(Paths.SdkDir) + Path.DirectorySeparatorChar;
        bool sdkChanged = false, rescan = false;
        var manifests = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var files = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

        foreach (var path in paths)
        {
            if (path.StartsWith(sdk, StringComparison.OrdinalIgnoreCase)) { sdkChanged = true; continue; }
            var m = Catalog.All.FirstOrDefault(x => path.StartsWith(x.Dir + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)
                                                  || path.Equals(x.Dir, StringComparison.OrdinalIgnoreCase));
            if (m == null) { rescan = true; continue; } // a new folder, or one that didn't load before
            if (path.Equals(m.Dir, StringComparison.OrdinalIgnoreCase) || Path.GetFileName(path).Equals("widget.json", StringComparison.OrdinalIgnoreCase))
                manifests.Add(m.Id);
            else files.Add(m.Id);
        }

        if (rescan || manifests.Count > 0)
        {
            var before = Catalog.All.ToDictionary(m => m.Id, m => m, StringComparer.OrdinalIgnoreCase);
            Catalog.Scan();
            // reopen what changed, appeared or went away
            foreach (var m in Catalog.All)
                if (!before.TryGetValue(m.Id, out var old) || old.Dir != m.Dir || manifests.Contains(m.Id)) manifests.Add(m.Id);
            foreach (var id in before.Keys.Where(id => Catalog.Find(id) == null)) manifests.Add(id);
            foreach (var id in manifests) Reopen(id);
        }
        if (sdkChanged)
        {
            Themes.Load();
            foreach (var w in Windows) { w.ApplyAppearance(); w.Reload(); }
        }
        else
        {
            foreach (var w in Windows.Where(w => files.Contains(w.Manifest.Id) && !manifests.Contains(w.Manifest.Id))) w.Reload();
        }
        Log.Info($"Hot reload: {paths.Count} change(s); reloaded {string.Join(", ", files.Concat(manifests).Distinct())}{(sdkChanged ? ", sdk" : "")}");
        Config.Notify();
    }

    /// "新建組件": a new widget from the template, placed on the desktop. Developer mode turns on,
    /// so saving a file reloads the widget, and the folder opens in Explorer.
    public (InstanceConfig inst, string dir) CreateWidget(string name)
    {
        hotReload?.Mute(Paths.UserWidgetsDir); // before writing: the watcher reports from other threads
        var (id, dir) = Scaffold.Create(name, Catalog);
        Config.Data.OwnWidgets.Add(id);
        SetDeveloperMode(true);
        Catalog.Scan();
        var m = Catalog.Find(id) ?? throw new InvalidDataException(Strings.NotLoadedSeeLog);
        var inst = AddWidget(m);
        Process.Start("explorer.exe", $"\"{dir}\"");
        return (inst, dir);
    }

    DocsWindow? docs;

    /// A guide ("widget", "plugin" or "theme"), in its own window.
    public void OpenDeveloperGuide(string which = "widget")
    {
        if (which is not ("plugin" or "theme")) which = "widget"; // a guide's file by name comes only from links in the guide window
        if (!File.Exists(Paths.Guide(which))) throw new BridgeException(Strings.GuideMissing);
        if (docs == null || docs.IsDisposed)
        {
            docs = new DocsWindow(this, which);
            docs.FormClosed += (_, _) => { docs = null; Trim.Soon(); };
            docs.Show();
        }
        else
        {
            docs.ShowGuide(which);
            if (docs.WindowState == FormWindowState.Minimized) docs.WindowState = FormWindowState.Normal;
            docs.Activate();
        }
    }
}
