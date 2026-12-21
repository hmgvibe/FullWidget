using System.Diagnostics;
using System.Text.Json;
using FullWidget.Core;
using FullWidget.Shell;
using FullWidget.Windows;
using FullWidget.Workshop;

namespace FullWidget.Bridge;

/// The control center's API: one state snapshot, plus a call for each change it can make.
/// Every change goes through App, so menus, commands and the control center behave alike.
sealed class ControlBridge(App app, ControlCenter? window = null)
{
    public object State()
    {
        var cfg = app.Config.Data;
        app.RefreshAiModels(); // OpenRouter's list, when it's old
        var aiModels = app.AiModelList();
        return new
        {
            version = App.Version,
            lang = Strings.Lang,
            language = cfg.Language,
            autostart = AutoStart.Enabled,
            lowResource = cfg.LowResourceMode,
            lowResourceActive = app.LowResourceActive,
            developer = cfg.DeveloperMode,
            fileAssociation = app.FileAssociationActive,
            devRoot = Paths.DevRoot,
            hideAll = cfg.HideAll,
            pauseFullscreen = cfg.PauseOnFullscreen,
            pauseCovered = cfg.PauseWhenCovered,
            firstRunHint = cfg.FirstRunHint,
            snapGap = cfg.Gap,
            uiAccent = cfg.UiAccent,
            systemAccent = Themes.SystemAccent,
            hotkeys = app.Keys?.Status(),
            layouts = cfg.Layouts.Select(l => new
            {
                id = l.Id,
                name = l.Name,
                theme = l.ThemeId,
                wallpaper = l.Wallpaper != null,
                // how many are on in it (the one in use: on the desktop now)
                on = l.Id == cfg.ActiveLayout ? cfg.Instances.Count(i => !i.Off) : cfg.Instances.Count(i => l.Widgets.TryGetValue(i.Id, out var s) && !s.Off),
            }),
            activeLayout = cfg.ActiveLayout,
            // context automation (App.Automation.cs): the rules, which hold now, and what they look at
            automation = new
            {
                on = cfg.AutomationOn,
                rules = cfg.Rules,
                matching = app.AutoMatching,
                facts = app.FactsForUi(),
                held = cfg.AutoHeld is { } h ? new { layout = h.Layout, theme = h.Theme } : null,
            },
            glancing = app.Glancing,
            backupDir = Backup.SafetyDir,
            // the AI workshop's service (App.Workshop.cs); the key itself never comes here
            ai = new
            {
                provider = cfg.Ai.Provider, baseUrl = cfg.Ai.BaseUrl, model = cfg.Ai.Model, screenshots = cfg.Ai.Screenshots,
                hasKey = app.AiKey() != null,
                keyElsewhere = app.AiKeyElsewhere(), // a key given for another address of this service: not sent
                providers = app.AiProviders().Select(x => new { id = x.Id, name = x.Name, baseUrl = x.BaseUrl, model = x.Model, models = x.Models, vision = x.Vision, keyPage = x.KeyPage }),
                canSee = app.AiCanSee(), // the model in use: a picture can go with the question
                // the service's own list of its models (OpenRouter), and whether the model in use is on it
                models = aiModels?.Select(m => new { id = m.Id, name = m.Name, vision = m.Vision, free = m.Free }),
                modelFound = aiModels == null || app.AiService() is not { } svc ? (bool?)null : AiModels.Find(aiModels, svc.Model) != null,
            },
            update = app.Updater.State(),
            // a preview copy (Core/Channel.cs): whether there's a stable FullWidget to copy from, and whether to ask
            preview = Channel.IsPreview ? new { stable = Paths.StableDataDir != null, offer = app.OfferCopyFromStable } : null,
            widgetUpdateAuto = cfg.WidgetUpdateCheck,
            plugins = app.Plugins.State(),
            pluginsDir = Plugins.Dir,
            portable = Paths.Portable,
            store = Shell.StorePackage.IsPackaged,
            autostartBlocked = Shell.StorePackage.StartupBlocked,
            editMode = app.EditMode,
            dataDir = Paths.DataDir,
            widgetsDir = Paths.UserWidgetsDir,
            themeId = cfg.ThemeId,
            themeOverrides = cfg.Theme,
            globalLook = Appearance.Effective(cfg, null),
            themes = Themes.All.Select(t => new
            {
                id = t.Id, name = t.DisplayName, description = Text.Pick(t.Description),
                builtin = t.Builtin, mine = t.Mine, version = t.Version, author = t.Author, @base = t.Base,
                // for the editor: what the theme sets itself (unset: its base's shows), and its size
                own = t.Builtin ? null : t.Appearance, editor = t.Editor, bytes = t.Builtin ? 0 : ThemeStudio.FolderBytes(t.Dir),
                preview = Previews.ThemeUrl(t),
                // for a card drawn from its colours when there's no picture
                look = Appearance.Of(t),
            }),
            catalog = Each(Sorted(app.Catalog.All), m => m.Id, m => new
            {
                id = m.Id,
                name = m.DisplayName,
                description = Text.Pick(m.Description),
                version = m.Version,
                author = m.Author,
                builtin = m.Builtin,
                category = Categories.Of(m),
                search = string.Join(" ", Text.All(m.Name).Concat(Text.All(m.Description)).Append(m.Id)).ToLowerInvariant(),
                icon = Icon(m),
                preview = Previews.Url(m, cfg.ThemeId, Strings.Lang),
                permissions = m.Permissions.Where(Permissions.IsKnown).Distinct(StringComparer.OrdinalIgnoreCase),
                pending = Permissions.Pending(cfg, m),
                own = cfg.OwnWidgets.Contains(m.Id, StringComparer.OrdinalIgnoreCase),
                folder = m.Builtin ? null : Path.GetFileName(m.Dir),
                count = cfg.Instances.Count(i => i.Widget == m.Id),
            }),
            problems = app.Catalog.Problems.Select(x => new { folder = x.Folder, message = x.Message }),
            instances = Each(cfg.Instances, i => i.Id, i =>
            {
                var m = app.Catalog.Find(i.Widget);
                var w = app.WindowOf(i.Id);
                return new
                {
                    id = i.Id,
                    widget = i.Widget,
                    name = m?.DisplayName ?? i.Widget,
                    missing = m == null,
                    builtin = m?.Builtin ?? false,
                    pending = m == null ? new List<string>() : Permissions.Pending(cfg, m),
                    icon = m == null ? null : Icon(m),
                    x = i.X,
                    y = i.Y,
                    width = i.Width,
                    height = i.Height,
                    size = m?.Size,
                    layer = i.Layer,
                    off = i.Off,
                    ruleHidden = w?.RuleHidden ?? false, // hidden for now by the automation's rules
                    locked = i.Locked,
                    clickThrough = i.ClickThrough,
                    themeId = i.ThemeId,
                    settings = w?.EffectiveSettings() ?? i.Settings,
                    schema = m == null ? null : Schema(m),
                    look = Appearance.Effective(cfg, i),
                    overrides = i.Appearance,
                    customCss = i.CustomCss,
                };
            }),
        };
    }

    /// Maps each item and checks right away that it can be sent, so one broken widget (an odd
    /// manifest, a setting that can't be written as JSON) is left out and logged, rather than
    /// the whole state failing and the control center staying blank.
    static List<object> Each<T>(IEnumerable<T> items, Func<T, string> name, Func<T, object> map)
    {
        var list = new List<object>();
        foreach (var x in items)
        {
            try
            {
                var o = map(x);
                JsonSerializer.SerializeToUtf8Bytes(o, Json.Web);
                list.Add(o);
            }
            catch (Exception ex) { Log.Error($"Control center: left out {name(x)}", ex); }
        }
        return list;
    }

    /// Built-ins in the order people look for them; everything else after, by id.
    /// Built-in widgets in library order, category by category.
    static readonly string[] BuiltinOrder =
    {
        "fullwidget.clock", "fullwidget.analogclock", "fullwidget.flipclock", "fullwidget.worldclock",
        "fullwidget.calendar", "fullwidget.countdown", "fullwidget.pomodoro", "fullwidget.timer", "fullwidget.progress",
        "fullwidget.weather", "fullwidget.forecast", "fullwidget.airquality", "fullwidget.sunmoon",
        "fullwidget.sysinfo", "fullwidget.usage", "fullwidget.netspeed", "fullwidget.disks", "fullwidget.battery",
        "fullwidget.network", "fullwidget.pcinfo", "fullwidget.recyclebin", "fullwidget.volume", "fullwidget.power",
        "fullwidget.notes", "fullwidget.todo", "fullwidget.launcher", "fullwidget.habits", "fullwidget.calculator", "fullwidget.search",
        "fullwidget.infocard", "fullwidget.rss", "fullwidget.currency", "fullwidget.dailyimage", "fullwidget.onthisday",
        "fullwidget.media", "fullwidget.photoframe", "fullwidget.whitenoise", "fullwidget.label",
    };

    public static int Order(string id) => Array.IndexOf(BuiltinOrder, id) is var i and >= 0 ? i : int.MaxValue;

    /// Library order: by category, built-in widgets first, then by name.
    public static IEnumerable<WidgetManifest> Sorted(IEnumerable<WidgetManifest> all) =>
        all.OrderBy(m => Categories.Order(Categories.Of(m))).ThenBy(m => !m.Builtin).ThenBy(m => Order(m.Id))
           .ThenBy(m => m.DisplayName, StringComparer.CurrentCultureIgnoreCase);

    static object Schema(WidgetManifest m) => m.Settings.Select(s => new
    {
        key = s.Key,
        type = s.Type,
        label = Text.Pick(s.Label, s.Key),
        description = s.Description == null ? null : Text.Pick(s.Description),
        placeholder = s.Placeholder == null ? null : Text.Pick(s.Placeholder),
        min = s.Min,
        max = s.Max,
        step = s.Step,
        options = s.Options?.Select(o => new { value = o.Value, label = Text.Pick(o.Label, o.Value.ToString()) }),
    });

    static string? Icon(WidgetManifest m) => Icons.For(m);

    public Task<object?> HandleAsync(string method, JsonElement p)
    {
        var cfg = app.Config.Data;
        InstanceConfig Inst() => cfg.Instances.FirstOrDefault(i => i.Id == Str(p, "id")) ?? throw new BridgeException("no such widget");
        WidgetWindow Win() => app.WindowOf(Inst().Id) ?? throw new BridgeException("this widget is not running");
        bool On(string key = "on") => p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.True;
        WidgetManifest Widget() => app.Catalog.Find(Req(p, "widget")) ?? throw new BridgeException(Strings.NotInstalled);

        switch (method)
        {
            case "state.get": return Done(State());
            case "fonts.list": return Done(App.FontNames);

            case "instance.setting": app.SetSetting(Win(), Req(p, "key"), Prop(p, "value")); break;
            case "instance.pickFolder":
            {
                var w = Win();
                var spec = w.Manifest.Settings.FirstOrDefault(s => s.Key == Req(p, "key") && s.Type == "folder") ?? throw new BridgeException("not a folder setting");
                var now = w.EffectiveSettings().GetValueOrDefault(spec.Key);
                var chosen = Launcher.Pick("folder", null, Text.Pick(spec.Label) is { Length: > 0 } l ? l : null,
                    now.ValueKind == JsonValueKind.String ? now.GetString() : null);
                if (chosen != null) app.SetSetting(w, spec.Key, Json.Element(chosen));
                return Done(chosen);
            }
            case "instance.appearance":
            {
                var v = Prop(p, "value");
                app.SetAppearance(Win(), Req(p, "key"), v.ValueKind == JsonValueKind.Null ? null : v);
                break;
            }
            case "instance.css": app.SetCustomCss(Win(), Str(p, "css")); break;
            case "instance.theme": app.SetInstanceTheme(Win(), Str(p, "theme")); break;
            case "instance.layer": app.SetLayer(Win(), Req(p, "layer")); break;
            case "instance.locked": app.SetLocked(Win(), On()); break;
            case "instance.clickThrough": app.SetClickThrough(Win(), On()); break;
            case "instance.size": Win().SetSizeDip(Num(p, "width") ?? Inst().Width, Num(p, "height") ?? Inst().Height); app.KeepOnScreen(Win()); break;
            case "instance.reload": Win().Reload(); break;
            case "instance.identify": app.KeepOnScreen(Win()); Win().Identify(); break;
            case "instance.backdrop": app.RefreshBackdrops(new[] { Win() }); break;
            case "instance.devtools": Win().OpenDevTools(); break;
            case "instance.remove": app.Remove(Inst()); break;
            case "instance.off": app.SetOff(Inst(), On()); break;
            case "instance.duplicate": return Done(new { id = app.Duplicate(Inst()).Id });

            case "widget.add":
            {
                var m = Widget();
                // A widget with permissions waiting for the user's OK is only added once the
                // page has shown them and the user agreed (grant: true).
                if (Permissions.Pending(cfg, m).Count > 0)
                {
                    if (!(p.TryGetProperty("grant", out var g) && g.ValueKind == JsonValueKind.True))
                        throw new BridgeException(Strings.NeedsPermission);
                    app.Grant(m);
                }
                return Done(new { id = app.AddWidget(m).Id });
            }
            case "widget.grant": app.Grant(Widget()); break;
            case "widget.uninstall": app.Uninstall(Widget()); break;
            case "widget.openFolder":
            {
                var m = Widget();
                Process.Start("explorer.exe", $"\"{m.Dir}\"");
                break;
            }
            case "widget.export":
            {
                var m = Widget();
                if (m.Builtin) throw new BridgeException(Strings.BuiltinCantExport);
                var file = window?.PickExportFile(Packages.FileName(m));
                if (file == null) return Done(null);
                try { Packages.Export(m, file); }
                catch (IOException ex) { throw new BridgeException(string.Format(Strings.ExportFailed, ex.Message)); }
                return Done(new { path = file, name = Path.GetFileName(file) });
            }
            case "widget.create":
            {
                try
                {
                    var (inst, dir) = app.CreateWidget(Req(p, "name"));
                    return Done(new { id = inst.Id, dir });
                }
                catch (InvalidDataException ex) { throw new BridgeException(ex.Message); }
                catch (IOException ex) { throw new BridgeException(string.Format(Strings.CreateFailed, ex.Message)); }
            }

            case "package.import":
            {
                var file = window?.PickPackage();
                if (file != null) app.Post(() => app.OpenPackage(file));
                break;
            }
            case "package.install": return Done(app.InstallPackage(Req(p, "token")));
            case "package.cancel": app.CancelPackage(Req(p, "token")); break;

            case "theme.global": app.SetGlobalTheme(Req(p, "id")); break;
            case "theme.override":
            {
                var v = Prop(p, "value");
                app.SetThemeOverride(Req(p, "key"), v.ValueKind == JsonValueKind.Null ? null : v);
                break;
            }
            case "theme.reset": app.ResetThemeOverrides(); break;
            case "theme.backdrops": app.RefreshBackdrops(); break;

            case "app.language": app.SetLanguage(Req(p, "lang")); break;
            case "app.autostart":
                if (Shell.StorePackage.IsPackaged) // Windows switches the startup task: show what it did
                    return Shell.StorePackage.SetStartup(On()).ContinueWith(_ => { app.Post(app.Config.Notify); return (object?)null; });
                AutoStart.Enabled = On(); app.Config.SaveSoon(); break;
            case "app.startupSettings": Process.Start(new ProcessStartInfo("ms-settings:startupapps") { UseShellExecute = true }); break;
            case "app.lowResource": app.SetLowResource(On()); break;
            case "app.restart": app.Post(() => app.Restart()); break;
            case "app.developer": app.SetDeveloperMode(On()); break;
            case "app.hideAll": app.SetHideAll(On()); break;
            case "app.hintDone": app.DismissFirstRunHint(); break;
            case "app.pauseFullscreen": app.SetPauseOnFullscreen(On()); break;
            case "app.pauseCovered": app.SetPauseWhenCovered(On()); break;
            case "app.uiAccent":
                try { app.SetUiAccent(Str(p, "color")); } catch (ArgumentException ex) { throw new BridgeException(ex.Message); }
                break;
            case "app.snapGap": app.SetSnapGap(Num(p, "gap")); break;
            case "app.hotkey": app.SetShortcut(Req(p, "action"), Str(p, "keys") ?? ""); break;
            case "app.updateCheck": return app.Updater.CheckAsync(manual: true).ContinueWith(_ => (object?)null);
            case "app.updateInstall": _ = app.Updater.InstallAsync(); break;
            case "app.updateCancel": app.Updater.Cancel(); break;
            case "app.updateAuto": app.Updater.SetAuto(On()); break;
            case "app.updatePreviews": app.Updater.SetPreviews(On()); break;
            case "app.widgetUpdateAuto": app.Market.SetAuto(On()); break;
            case "app.updatePage": app.Updater.OpenPage(); break;
            case "app.hotkeysPause": app.Keys?.Pause(On()); break;

            case "layout.create": return Done(new { id = app.CreateLayout(Req(p, "name")).Id });
            case "layout.switch": app.SwitchLayout(Req(p, "id")); break;
            case "layout.rename": app.RenameLayout(Req(p, "id"), Req(p, "name")); break;
            case "layout.delete": app.DeleteLayout(Req(p, "id")); break;

            case "rule.save":
            {
                var r = JsonSerializer.Deserialize<RuleConfig>(Prop(p, "rule").GetRawText(), Json.Web) ?? throw new BridgeException("no rule");
                return Done(app.SaveRule(r));
            }
            case "rule.delete": app.DeleteRule(Req(p, "id")); break;
            case "rule.move": app.MoveRule(Req(p, "id"), (int)(Num(p, "by") ?? 0)); break;
            case "automation.on": app.SetAutomation(On()); break;
            // the programs with a window open, to pick from (reading their names takes a moment)
            case "automation.programs":
                return Task.Run(() => (object?)Situation.Programs().Select(x => new { program = x.Program, name = x.Name }).ToList());
            case "automation.networks": return Task.Run(() => (object?)Situation.Networks());
            case "glance": app.Glance(); break;

            case "backup.create":
            {
                var file = window?.PickBackupFile(Backup.DefaultName());
                if (file == null) return Done(null);
                try { app.CreateBackup(file); }
                catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { throw new BridgeException(string.Format(Strings.BackupFailed, ex.Message)); }
                return Done(new { path = file, name = Path.GetFileName(file) });
            }
            case "backup.pick": // a backup to restore: what it holds, for the user to confirm
            {
                var file = window?.PickBackup();
                if (file == null) return Done(null);
                return Done(BackupFacts(Backup.Inspect(file, id => app.Catalog.Find(id)?.DisplayName), fromStable: false));
            }
            case "backup.restore": app.RestoreBackup(Req(p, "file")); break;
            // a preview copy: the stable FullWidget's settings and widgets (App.CopyFromStable)
            case "preview.inspectStable":
                return Done(Paths.StableDataDir is { } stable ? BackupFacts(Backup.InspectStable(stable, id => app.Catalog.Find(id)?.DisplayName), fromStable: true) : null);
            case "preview.copyStable": app.CopyFromStable(); break;
            case "preview.answered": app.CopyFromStableAnswered(); break;
            case "backup.folder":
                Directory.CreateDirectory(Backup.SafetyDir);
                Process.Start("explorer.exe", $"\"{Backup.SafetyDir}\"");
                break;
            case "app.lockAll": app.SetAllLocked(On()); break;
            case "app.editMode": app.SetEditMode(On()); break;
            case "app.rescan": app.RescanWidgets(); break;
            case "app.fileAssociation": app.SetFileAssociation(On()); break;
            case "app.guide": app.OpenDeveloperGuide(Str(p, "doc") ?? "widget"); break;

            case "plugin.allow": app.Plugins.Allow(Req(p, "name")); break;
            case "plugin.restart": app.Plugins.Restart(Req(p, "name")); break;
            case "plugin.stop": app.Plugins.StopNow(Req(p, "name")); break;
            case "plugin.folder": app.Plugins.OpenFolder(Str(p, "name")); break;
            case "plugin.create": return Task.FromResult<object?>(new { name = app.Plugins.Create(Req(p, "title")) });

            case "market.list": return app.Market.ListAsync(On() || (p.TryGetProperty("refresh", out var rf) && rf.ValueKind == JsonValueKind.True))!;
            case "market.install": return app.Market.InstallAsync(Req(p, "id"));
            case "market.installPlugin": return app.Market.InstallPluginAsync(Req(p, "id"));
            case "market.installTheme": return app.Market.InstallThemeAsync(Req(p, "id"));
            case "theme.remove": app.RemoveTheme(Req(p, "id")); break;
            // themes of the user's (Core/ThemeStudio.cs)
            case "theme.saveAs": return Done(new { id = app.SaveThemeAs(Req(p, "name"), p.TryGetProperty("inherit", out var inh) && inh.ValueKind == JsonValueKind.True).Id });
            case "theme.copy": return Done(new { id = app.CopyTheme(Req(p, "id"), Str(p, "name")).Id });
            case "theme.rename": app.RenameTheme(Req(p, "id"), Req(p, "name")); break;
            case "theme.edit": app.EditTheme(Req(p, "id"), Req(p, "key"), p.TryGetProperty("value", out var tv) ? tv : null); break;
            case "theme.texture":
            {
                var file = window?.PickTexture();
                if (file != null) app.SetThemeTexture(Req(p, "id"), file);
                return Done(file != null);
            }
            case "theme.export":
            {
                if (Themes.Find(Req(p, "id")) is not { Builtin: false } th) throw new BridgeException(Strings.BadTheme);
                var file = window?.PickThemeExport(ThemeStudio.FileName(th));
                if (file == null) return Done(null);
                app.ExportTheme(th.Id, file);
                return Done(new { path = file, name = Path.GetFileName(file) });
            }
            case "theme.open": app.OpenTheme(Req(p, "id"), On() || Str(p, "what") == "css"); break;
            case "theme.import":
            {
                var file = window?.PickThemePackage();
                if (file != null) app.Post(() => app.OpenThemePackage(file));
                break;
            }
            case "theme.installPending": return Done(app.InstallPendingTheme(Req(p, "token")));
            case "theme.cancelPending": app.CancelPendingTheme(Req(p, "token")); break;
            case "layout.theme": app.SetLayoutTheme(Req(p, "id"), Str(p, "theme")); break;

            // the AI workshop (App.Workshop.cs)
            case "workshop.open": app.Post(() => app.OpenWorkshop(Str(p, "request"))); break;
            case "workshop.edit": { var m = Widget(); app.Post(() => app.EditWithAi(m)); break; }
            // one sentence, a whole desk: arranged in the workshop (App.DeskAi.cs)
            case "workshop.desk": app.Post(app.OpenDeskInWorkshop); break;
            // the workshop by hand (App.Handshop.cs): its start page or arranging a desk, or this widget in its code editor
            case "workshop.hand": { var what = Str(p, "what"); app.Post(() => app.OpenHandshop(what)); break; }
            case "workshop.handEdit": { var m = Widget(); app.Post(() => app.EditByHand(m)); break; }
            case "ai.set":
                app.SetAi(Str(p, "provider"), Str(p, "baseUrl"), Str(p, "model"),
                    p.ValueKind == JsonValueKind.Object && p.TryGetProperty("screenshots", out var ss) && ss.ValueKind is JsonValueKind.True or JsonValueKind.False ? ss.GetBoolean() : null);
                break;
            case "ai.key": app.SetAiKey(Str(p, "key")); break;
            case "ai.test": return app.TestAiAsync().ContinueWith(t => t.IsFaulted ? throw t.Exception!.InnerException! : (object?)t.Result);
            case "ai.report": App.ReportAiContent(); break;
            case "ai.keyPage":
                if (app.AiProvider()?.KeyPage is { } kp) Process.Start(new ProcessStartInfo(kp) { UseShellExecute = true });
                break;

            // desks (.fwdesk, App.Desks.cs)
            case "desk.exportInfo": return app.DeskExportInfoAsync(Str(p, "source"), Str(p, "screen")).ContinueWith(t => (object?)t.Result);
            case "desk.export":
            {
                var file = window?.PickDeskExport(Desks.FileName(Str(p, "name") ?? Strings.DeskDefaultName));
                if (file == null) return Done(null);
                return app.ExportDeskAsync(p, file).ContinueWith(t =>
                {
                    if (t.Exception?.InnerException is { } ex) throw ex is BridgeException ? ex : new BridgeException(string.Format(Strings.ExportFailed, ex.Message));
                    return (object?)new { path = file, name = Path.GetFileName(file) };
                });
            }
            case "desk.import":
            {
                var file = window?.PickDeskPackage();
                if (file != null) app.Post(() => app.OpenDeskPackage(file));
                break;
            }
            case "desk.screen": return app.SetDeskScreen(Req(p, "token"), Str(p, "screen")).ContinueWith(_ => (object?)null);
            case "desk.installWidgets": return app.InstallDeskWidgetsAsync(Req(p, "token"), Str(p, "screen")).ContinueWith(t => (object?)t.Result);
            case "desk.look": return app.LookAtDeskAsync(Req(p, "token"), Str(p, "screen"), On("wallpaper")).ContinueWith(_ => (object?)null);
            case "desk.apply": return app.ApplyDeskAsync(Req(p, "token"), Str(p, "screen"), On("wallpaper")).ContinueWith(t => t.IsFaulted ? throw t.Exception!.InnerException! : (object?)t.Result);
            case "desk.cancel": app.CancelDesk(Req(p, "token")); break;
            case "desk.openLink": app.OpenDeskLink(Req(p, "token")); break;
            case "market.installDesk": return app.Market.InstallDeskAsync(Req(p, "id"));
            case "market.open":
            {
                // the market's website, or a widget's page on it
                var url = Str(p, "url") is { Length: > 0 } u && u.StartsWith(app.Market.SiteUri.ToString(), StringComparison.OrdinalIgnoreCase) ? u : app.Market.SiteUri.ToString();
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
                break;
            }
            case "app.reveal":
                Process.Start("explorer.exe", $"/select,\"{Req(p, "path")}\"");
                break;
            case "app.openFolder":
                Process.Start("explorer.exe", Str(p, "which") == "data" ? Paths.DataDir : Paths.UserWidgetsDir);
                break;

            default: throw new BridgeException($"unknown method '{method}'");
        }
        return Done(null);
    }

    static Task<object?> Done(object? r) => Task.FromResult(r);

    /// What a backup (or the stable copy's data folder) holds, for the restore sheet.
    static object BackupFacts(Backup.Summary s, bool fromStable) => new
    {
        file = s.File, name = Path.GetFileName(s.File), created = s.Created.ToUnixTimeMilliseconds(), version = s.Version,
        widgets = s.Widgets, off = s.Off, names = s.Names, saved = s.Saved, ownWidgets = s.OwnWidgets, plugins = s.Plugins, bytes = s.Bytes,
        fromStable,
    };

    static string? Str(JsonElement p, string key) =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;

    static double? Num(JsonElement p, string key) =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) && v.ValueKind == JsonValueKind.Number ? v.GetDouble() : null;

    static string Req(JsonElement p, string key) =>
        Str(p, key) is { Length: > 0 } s ? s : throw new BridgeException($"missing parameter '{key}'");

    static JsonElement Prop(JsonElement p, string key) =>
        p.ValueKind == JsonValueKind.Object && p.TryGetProperty(key, out var v) ? v : Json.Element<object?>(null);
}
