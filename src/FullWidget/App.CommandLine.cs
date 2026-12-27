using System.Globalization;
using System.Text.Json;
using FullWidget.Bridge;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;

namespace FullWidget;

/// Commands from the command line (FullWidget.exe --cmd).
sealed partial class App
{
    // ───────────────────────── command line ─────────────────────────

    WidgetWindow? FindWindow(string idOrWidget) =>
        windows.GetValueOrDefault(idOrWidget) ?? Windows.FirstOrDefault(w => w.Manifest.Id == idOrWidget);

    /// Commands from `FullWidget.exe --cmd "..."`; several may be joined with ';'.
    static int[] Rect(Rectangle r) => new[] { r.X, r.Y, r.Width, r.Height };

    void Execute(string line)
    {
        // A file path may contain spaces and ';', so "install" takes the whole rest of the line.
        if (line.StartsWith("install-desk ", StringComparison.Ordinal))
        {
            Log.Info($"Command: {line}");
            OpenDeskPackage(line["install-desk ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.StartsWith("desk-export ", StringComparison.Ordinal))
        {
            // for testing: "desk-export <request.json>", the export sheet's choices with "file" to write
            Log.Info($"Command: {line}");
            _ = ExportDeskForTestAsync(line["desk-export ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.StartsWith("install-theme ", StringComparison.Ordinal))
        {
            Log.Info($"Command: {line}");
            OpenThemePackage(line["install-theme ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.StartsWith("install ", StringComparison.Ordinal))
        {
            Log.Info($"Command: {line}");
            OpenPackage(line["install ".Length..].Trim().Trim('"'));
            return;
        }
        if (line.Contains(';'))
        {
            foreach (var part in line.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)) Execute(part);
            return;
        }
        Log.Info($"Command: {line}");
        var a = line.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        if (a.Length == 0) return;
        string Arg(int i) => i < a.Length ? a[i] : throw new ArgumentException($"'{a[0]}' needs more arguments");
        WidgetWindow Target() => FindWindow(Arg(1)) ?? throw new ArgumentException($"no widget '{Arg(1)}'");
        WidgetManifest Widget() => Catalog.Find(Arg(1)) ?? throw new ArgumentException($"widget '{Arg(1)}' not installed");
        try
        {
            switch (a[0])
            {
                case "activate": tray.Balloon(Strings.AlreadyRunning); break;
                case "exit":
                    // asked again while already exiting: something is holding it up, end now
                    if (exiting) { Log.Warn("Exit asked again while exiting: ending the process"); Environment.Exit(0); }
                    ExitThread();
                    break;
                case "add": AddWidget(Catalog.Find(Arg(1)) ?? throw new ArgumentException($"widget '{Arg(1)}' not installed")); break;
                case "remove": Remove(Target().Cfg); break;
                case "control": OpenControlCenter(a.Length > 1 ? Target().Cfg.Id : null); break;
                case "page": OpenControlCenter(page: Arg(1)); break; // for testing: "page market", "page settings" ("online" is the market's old name)
                case "workshop": OpenWorkshop(a.Length > 1 ? string.Join(' ', a.Skip(1)) : null); break; // for testing: the AI workshop, with a request in its box
                case "handshop": OpenHandshop(a.Length > 1 ? a[1] : null); break; // for testing: the workshop by hand ("handshop desk": on arranging a desk)
                case "widget-updates": _ = Market.CheckUpdatesAsync(); break; // for testing: look for new widget versions now
                case "wake": OnWake(a.Length > 1 ? a[1] : "resume"); break; // for testing: as if the PC had just woken up
                case "layout-new": CreateLayout(string.Join(' ', a.Skip(1))); break;
                case "layout": SwitchLayout(string.Join(' ', a.Skip(1))); break;
                case "layout-next": NextLayout(); break;
                case "shortcut": RunShortcut(Arg(1)); break; // for testing: as if a shortcut was pressed
                case "layout-delete": DeleteLayout(Layout(string.Join(' ', a.Skip(1)))?.Id ?? ""); break;
                case "backup": CreateBackup(string.Join(' ', a.Skip(1)).Trim('"')); break;   // for testing: "backup <file>"
                case "restore": RestoreBackup(string.Join(' ', a.Skip(1)).Trim('"')); break; // for testing: "restore <file>"
                case "menu": // for testing: open a menu at a point; "menu tray x y" or "menu <widget> x y"; "menu close"
                {
                    if (Arg(1) == "close") { menu?.Dismiss(); break; }
                    var at = new Point(int.Parse(Arg(2)), int.Parse(Arg(3)));
                    if (Arg(1) == "tray") ShowMenu(() => Menus.ForTray(this), at, fromTray: true);
                    else { var w = Target(); ShowMenu(() => Menus.ForInstance(this, w), at, fromTray: false); }
                    break;
                }
                case "edit": SetEditMode(Arg(1) == "on"); break;
#if DEBUG
                case "test-channel": WidgetWindow.DropMessages = Arg(1) == "off"; break; // for testing the health check: "test-channel off" drops every widget's messages
                case "test-load": LoadFault.Kind = Arg(1); break; // for testing pages that don't load: see Windows/LoadFault.cs
                case "test-hang": // for testing the UI watchdog: "test-hang 8" keeps the UI thread busy for 8 s
                    using (Watchdog.Doing("test-hang")) Thread.Sleep(TimeSpan.FromSeconds(double.Parse(Arg(1), System.Globalization.CultureInfo.InvariantCulture)));
                    break;
#endif
                case "identify": Target().Identify(); break;
                case "autostart": AutoStart.Enabled = Arg(1) == "on"; Config.SaveSoon(); break; // for testing (the Store copy switches its startup task)
                case "dump-state": // for UI development: the control center's state as JSON
                    File.WriteAllText(Arg(1), System.Text.Json.JsonSerializer.Serialize(new ControlBridge(this).State(), Json.Web));
                    break;
                case "lyrics": // for testing: "lyrics <out.json> <app>|<title>|<artist>|<ms>" looks a song up
                {
                    var q = string.Join(' ', a.Skip(2)).Split('|');
                    string outFile = Arg(1);
                    _ = Task.Run(async () =>
                    {
                        var r = await Providers.Lyrics.FindAsync(q[0], q[1], q.Length > 2 ? q[2] : "", "", q.Length > 3 ? long.Parse(q[3]) : 0);
                        File.WriteAllText(outFile, System.Text.Json.JsonSerializer.Serialize(r, Json.Web));
                    });
                    break;
                }
                case "wall-look": // for testing: "wall-look <out.json> <fit> <picture>" looks at a picture as the main screen's wallpaper
                {
                    string outFile = Arg(1), fit = Arg(2), pic = string.Join(' ', a.Skip(3)).Trim('"');
                    var scr = Screen.PrimaryScreen!;
                    _ = Task.Run(async () =>
                    {
                        var look = await WallLooks.AnalyzeAsync(pic, fit, scr.Bounds, scr.WorkingArea, ScaleOf(scr));
                        File.WriteAllText(outFile, System.Text.Json.JsonSerializer.Serialize(look == null ? null : new
                        {
                            look.Detail, look.Light, look.Faces, look.FacesChecked, look.Colors, look.Accent, picture = look.Picture?.Length,
                            work = new { width = scr.WorkingArea.Width / ScaleOf(scr), height = scr.WorkingArea.Height / ScaleOf(scr) },
                        }, Json.Web));
                    });
                    break;
                }
                case "dump-windows": // for testing: each widget window as Windows has it (shown, above every window)
                    File.WriteAllText(Arg(1), System.Text.Json.JsonSerializer.Serialize(Windows.Select(w => new
                    {
                        id = w.Cfg.Id,
                        hwnd = w.Handle.ToInt64(),
                        rect = Native.Win32.GetWindowRect(w.Handle, out var r) ? new[] { r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top } : null,
                        card = new[] { w.Cfg.X, w.Cfg.Y },
                        away = w.Away is { } a ? new[] { a.X, a.Y } : null,
                        locked = w.Cfg.Locked,
                        shown = Native.Win32.IsWindowVisible(w.Handle),
                        topmost = (Native.Win32.GetWindowLongPtr(w.Handle, Native.Win32.GWL_EXSTYLE).ToInt64() & Native.Win32.WS_EX_TOPMOST) != 0,
                        ruleHidden = w.RuleHidden,
                        cardRect = Rect(w.CardRect()),
                        workArea = Rect(Screen.FromRectangle(w.CardRect()).WorkingArea),
                    }), Json.Web));
                    break;
                case "dump-control": // for testing: where the control center is, if it's open
                    File.WriteAllText(Arg(1), System.Text.Json.JsonSerializer.Serialize(new
                    {
                        bounds = controlCenter is { IsDisposed: false, Visible: true } cc ? Rect(cc.Bounds) : null,
                    }, Json.Web));
                    break;
                case "rescan": RescanWidgets(); break;
                case "reload": Target().Reload(); break;
                case "lock": SetLocked(Target(), Arg(2) == "on"); break;
                case "layer": SetLayer(Target(), Arg(2)); break;
                case "clickthrough": SetClickThrough(Target(), Arg(2) == "on"); break;
                case "style": SetAppearance(Target(), "style", Arg(2)); break;
                case "shadow": SetAppearance(Target(), "shadow", Arg(2) == "on"); break;
                case "backdrop": RefreshBackdrops(a.Length > 1 ? new[] { Target() } : null); break; // retake snapshot-card pictures
                case "move": Target().MoveCardTo(int.Parse(Arg(2)), int.Parse(Arg(3))); break;
                case "size": Target().SetSizeDip(double.Parse(Arg(2), CultureInfo.InvariantCulture), double.Parse(Arg(3), CultureInfo.InvariantCulture)); break;
                case "lock-all": SetAllLocked(true); break;
                case "unlock-all": SetAllLocked(false); break;
                case "hide-all": SetHideAll(true); break;
                case "show-all": SetHideAll(false); break;
                case "devtools": Target().OpenDevTools(); break;
                case "theme": SetGlobalTheme(Arg(1)); break;
                case "theme-of": SetInstanceTheme(Target(), Arg(2) == "global" ? null : Arg(2)); break;
                case "lang": SetLanguage(Arg(1)); break;
                case "setting": SetSetting(Target(), Arg(2), ParseValue(string.Join(' ', a.Skip(3)))); break;
                case "devmode": SetDeveloperMode(Arg(1) == "on"); break;
                case "guide": OpenDeveloperGuide(a.Length > 1 ? a[1] : "widget"); break;
                case "new-widget": CreateWidget(string.Join(' ', a.Skip(1))); break;
                case "export": Packages.Export(Widget(), string.Join(' ', a.Skip(2)).Trim('"')); break;
                case "theme-export": ExportTheme(Arg(1), string.Join(' ', a.Skip(2)).Trim('"')); break; // for testing: "theme-export <id> <file>"
                case "uninstall": Uninstall(Widget()); break;
                default: Log.Warn($"Unknown command '{a[0]}'"); break;
            }
        }
        catch (Exception ex) when (ex is ArgumentException or FormatException or JsonException or BridgeException or InvalidDataException or IOException)
        {
            Log.Warn($"Command failed: {ex.Message}");
        }
    }

    /// JSON when it parses (true, 42, "text", [..]); otherwise the raw text.
    static JsonElement ParseValue(string raw)
    {
        try { return System.Text.Json.JsonSerializer.Deserialize<JsonElement>(raw); }
        catch (JsonException) { return Json.Element(raw); }
    }
}
