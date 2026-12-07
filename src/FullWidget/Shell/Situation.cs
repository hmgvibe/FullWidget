using System.Diagnostics;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using FullWidget.Core;
using static FullWidget.Native.Win32;

namespace FullWidget.Shell;

/// What's going on, for the rules of the automation (Core/Rules.cs): the program in front, the
/// time, the screens, the power, whether something plays, a full-screen app, the networks. The
/// cheap things are read each time; the open programs and the networks only when a rule asks for
/// them, and not every second.
///
/// For tests, FULLWIDGET_TEST_FACTS names a JSON file read instead of all of that.
sealed class Situation
{
    readonly App app;
    string? lastApp;
    uint lastPid;
    HashSet<string> running = new();
    long runningAt;
    List<string> networks = new();
    long networksAt;
    volatile bool networksChanged = true;
    Facts? test;

    public Situation(App app)
    {
        this.app = app;
        NetworkChange.NetworkAddressChanged += (_, _) => networksChanged = true;
    }

    static string? TestFile => Environment.GetEnvironmentVariable("FULLWIDGET_TEST_FACTS");

    public Facts Read(bool wantRunning, bool wantNetworks)
    {
        if (TestFile is { Length: > 0 } file) return test = ReadTest(file) ?? test ?? new Facts();
        long now = Environment.TickCount64;
        if (wantRunning && now - runningAt > 4000) { running = Running(); runningAt = now; }
        if (wantNetworks && (networksChanged || now - networksAt > 15000)) { networksChanged = false; networks = Networks(); networksAt = now; }
        return new Facts
        {
            App = InFront(),
            Running = wantRunning ? running : new HashSet<string>(),
            Now = DateTime.Now,
            Screens = Math.Max(1, GetSystemMetrics(SM_CMONITORS)),
            OnBattery = SystemInformation.PowerStatus.PowerLineStatus == PowerLineStatus.Offline,
            Playing = app.Media.Playing,
            Fullscreen = App.FullscreenMonitor() != null,
            Networks = wantNetworks ? networks : Array.Empty<string>(),
        };
    }

    const int SM_CMONITORS = 80;

    // the desktop, the taskbar, Alt+Tab, Start and search: not a program the user is working in
    static readonly HashSet<string> ShellClasses = new()
    {
        "Progman", "WorkerW", "Shell_TrayWnd", "Shell_SecondaryTrayWnd", "NotifyIconOverflowWindow",
        "TopLevelWindowForOverflowXamlIsland", "XamlExplorerHostIslandWindow", "MultitaskingViewFrame", "ForegroundStaging",
    };
    static readonly HashSet<string> ShellPrograms = new(StringComparer.OrdinalIgnoreCase)
    {
        "startmenuexperiencehost.exe", "searchhost.exe", "searchapp.exe", "shellexperiencehost.exe", "lockapp.exe",
    };

    /// The program in front. When that's FullWidget itself (the control center, a widget) or the
    /// desktop and taskbar, the one before it still counts, as long as it's open.
    string? InFront()
    {
        var fg = GetForegroundWindow();
        GetWindowThreadProcessId(fg, out uint pid);
        string? name = fg == IntPtr.Zero || pid == Environment.ProcessId ? null : ProgramOf(pid);
        var cls = new StringBuilder(64);
        if (fg != IntPtr.Zero) GetClassName(fg, cls, 64);
        bool shell = name == null || ShellClasses.Contains(cls.ToString()) || ShellPrograms.Contains(name);
        if (!shell) { lastApp = name; lastPid = pid; return name; }
        if (lastApp != null && !Alive(lastPid)) lastApp = null;
        return lastApp;
    }

    const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000, SYNCHRONIZE = 0x00100000, WAIT_TIMEOUT = 0x102;
    [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool QueryFullProcessImageName(IntPtr process, uint flags, StringBuilder name, ref int size);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h, uint ms);

    /// A process's program, as its file name in lower case; null when it can't be read.
    public static string? ProgramOf(uint pid)
    {
        var h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (h == IntPtr.Zero) return null;
        try
        {
            var sb = new StringBuilder(1024);
            int size = sb.Capacity;
            return QueryFullProcessImageName(h, 0, sb, ref size) ? Path.GetFileName(sb.ToString()).ToLowerInvariant() : null;
        }
        finally { CloseHandle(h); }
    }

    static bool Alive(uint pid)
    {
        var h = OpenProcess(SYNCHRONIZE, false, pid);
        if (h == IntPtr.Zero) return false;
        try { return WaitForSingleObject(h, 0) == WAIT_TIMEOUT; }
        finally { CloseHandle(h); }
    }

    static HashSet<string> Running()
    {
        var set = new HashSet<string>();
        foreach (var p in Process.GetProcesses())
        {
            try { set.Add(p.ProcessName.ToLowerInvariant() + ".exe"); }
            catch (InvalidOperationException) { } // gone meanwhile
            finally { p.Dispose(); }
        }
        return set;
    }

    // ── the networks: Windows' own names for them (Network List Manager), which need no permission ──

    [ComImport, Guid("DCB00000-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    interface INetworkListManager
    {
        [return: MarshalAs(UnmanagedType.Interface)] IEnumNetworks GetNetworks(int flags);
    }

    [ComImport, Guid("DCB00003-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    interface IEnumNetworks
    {
        [return: MarshalAs(UnmanagedType.IUnknown)] object NewEnum();
        // [Out]: without it an array of interfaces is only passed in, and what Next puts in it never
        // comes back (items[0] stays null)
        [PreserveSig] int Next(int count, [Out, MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.Interface, SizeParamIndex = 0)] INetwork[] items, out int fetched);
    }

    [ComImport, Guid("DCB00002-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    interface INetwork
    {
        [return: MarshalAs(UnmanagedType.BStr)] string GetName();
    }

    const int NLM_ENUM_NETWORK_CONNECTED = 1;

    static bool networksWarned;

    /// The names of the networks connected now; none when they can't be read. Never throws: the
    /// automation reads them every few seconds, and a failure here mustn't stop it (it's said in
    /// the log once).
    public static List<string> Networks()
    {
        var list = new List<string>();
        object? nlm = null;
        try
        {
            nlm = Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("DCB00C01-570F-4A9B-8D69-199FDBA5723B"))!);
            var all = ((INetworkListManager)nlm!).GetNetworks(NLM_ENUM_NETWORK_CONNECTED);
            try
            {
                var one = new INetwork[1];
                for (int n = 0; n < 64 && all.Next(1, one, out int got) == 0 && got == 1; n++)
                {
                    var item = one[0];
                    one[0] = null!;
                    if (item == null) continue;
                    try
                    {
                        var name = item.GetName();
                        if (!string.IsNullOrWhiteSpace(name) && !list.Contains(name)) list.Add(name);
                    }
                    finally { Marshal.ReleaseComObject(item); }
                }
            }
            finally { Marshal.ReleaseComObject(all); }
        }
        catch (Exception ex)
        {
            if (!networksWarned) Log.Warn($"Automation: couldn't read the networks ({ex.GetType().Name}: {ex.Message})");
            networksWarned = true;
        }
        finally { if (nlm != null) Marshal.ReleaseComObject(nlm); }
        return list;
    }

    // ── for picking a program in the control center ──

    [DllImport("user32.dll")] static extern bool EnumWindows(EnumProc f, IntPtr l);
    delegate bool EnumProc(IntPtr hwnd, IntPtr l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr hwnd, StringBuilder s, int max);

    /// The programs with a window open now (not FullWidget, not the shell): file name and the
    /// name the program gives itself, for the rule editor's list.
    public static List<(string Program, string Name)> Programs()
    {
        var pids = new HashSet<uint>();
        EnumWindows((h, _) =>
        {
            if (!IsWindowVisible(h) || GetWindow(h, 4 /* GW_OWNER */) != IntPtr.Zero) return true;
            if ((GetWindowLongPtr(h, GWL_EXSTYLE).ToInt64() & WS_EX_TOOLWINDOW) != 0) return true;
            var title = new StringBuilder(8);
            if (GetWindowText(h, title, 8) == 0) return true;
            GetWindowThreadProcessId(h, out uint pid);
            if (pid != Environment.ProcessId) pids.Add(pid);
            return true;
        }, IntPtr.Zero);
        var list = new List<(string, string)>();
        foreach (var pid in pids)
        {
            var exe = ProgramOf(pid);
            if (exe == null || ShellPrograms.Contains(exe) || list.Any(x => x.Item1 == exe)) continue;
            list.Add((exe, NameOf(pid, exe)));
        }
        return list.OrderBy(x => x.Item2, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    static string NameOf(uint pid, string exe)
    {
        try
        {
            using var p = Process.GetProcessById((int)pid);
            var file = p.MainModule?.FileName;
            var d = file != null ? FileVersionInfo.GetVersionInfo(file).FileDescription : null;
            if (!string.IsNullOrWhiteSpace(d)) return d.Trim();
        }
        catch (Exception ex) when (ex is System.ComponentModel.Win32Exception or InvalidOperationException or ArgumentException) { }
        return Path.GetFileNameWithoutExtension(exe);
    }

    // ── the test file ──

    sealed class TestFacts
    {
        public string? App { get; set; }
        public List<string>? Running { get; set; }
        public DateTime? Now { get; set; }
        public int? Screens { get; set; }
        public bool Battery { get; set; }
        public bool Playing { get; set; }
        public bool Fullscreen { get; set; }
        public List<string>? Networks { get; set; }
    }

    static Facts? ReadTest(string file)
    {
        try
        {
            var t = JsonSerializer.Deserialize<TestFacts>(File.ReadAllText(file), Json.File);
            if (t == null) return null;
            return new Facts
            {
                App = t.App is { Length: > 0 } a ? Rules.Program(a) : null,
                Running = (t.Running ?? new()).Select(Rules.Program).ToHashSet(),
                Now = t.Now ?? DateTime.Now,
                Screens = t.Screens ?? 1,
                OnBattery = t.Battery,
                Playing = t.Playing,
                Fullscreen = t.Fullscreen,
                Networks = t.Networks ?? new(),
            };
        }
        catch (Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { return null; }
    }
}
