using System.Runtime.InteropServices;
using System.Text.Json;
using FullWidget.Core;

namespace FullWidget.Shell;

/// The desktop wallpaper of each screen, read and set through Windows' IDesktopWallpaper: for a
/// desk's wallpaper (Core/Desks.cs) and the layouts that bring one along.
///
/// FULLWIDGET_TEST_WALLPAPER names a JSON file that stands in for the desktop, so tests never
/// change the real wallpaper: { "screens": { "\\.\DISPLAY1": "C:\…\a.jpg" }, "fit": "fill" }.
static class Wallpaper
{
    static string? TestFile => Environment.GetEnvironmentVariable("FULLWIDGET_TEST_WALLPAPER") is { Length: > 0 } f ? f : null;

    static readonly string[] Fits = { "center", "tile", "stretch", "fit", "fill", "span" }; // DESKTOP_WALLPAPER_POSITION

    /// The picture on a screen now, or null (a solid colour, a slideshow, Spotlight).
    public static string? Current(Screen screen)
    {
        try
        {
            if (TestFile is { } t) return ReadTest(t).Screens.GetValueOrDefault(screen.DeviceName);
            var dw = Create();
            try
            {
                var id = MonitorId(dw, screen);
                var path = id != null ? dw.GetWallpaper(id) : null;
                return !string.IsNullOrEmpty(path) && File.Exists(path) ? path : null;
            }
            finally { Marshal.ReleaseComObject(dw); }
        }
        catch (Exception ex) when (ex is COMException or InvalidCastException or IOException or JsonException)
        {
            Log.Warn($"Wallpaper: couldn't read {screen.DeviceName}'s ({ex.Message})");
            return null;
        }
    }

    /// How pictures are shown now: fill, fit, stretch, center, tile or span.
    public static string Fit()
    {
        try
        {
            if (TestFile is { } t) return ReadTest(t).Fit ?? "fill";
            var dw = Create();
            try { return Fits.ElementAtOrDefault((int)dw.GetPosition()) ?? "fill"; }
            finally { Marshal.ReleaseComObject(dw); }
        }
        catch (Exception ex) when (ex is COMException or InvalidCastException or IOException or JsonException) { return "fill"; }
    }

    /// Puts a picture on one screen (its DeviceName), or on all of them (null or not there now).
    public static bool Set(string file, string? monitor, string? fit)
    {
        try
        {
            var screen = Screen.AllScreens.FirstOrDefault(s => s.DeviceName == monitor);
            if (TestFile is { } t)
            {
                var state = ReadTest(t);
                foreach (var s in screen != null ? new[] { screen } : Screen.AllScreens) state.Screens[s.DeviceName] = file;
                if (fit != null) state.Fit = fit;
                File.WriteAllText(t, JsonSerializer.Serialize(state, Json.File));
                return true;
            }
            var dw = Create();
            try
            {
                if (fit != null && Array.IndexOf(Fits, fit) is var n and >= 0) dw.SetPosition((uint)n);
                dw.SetWallpaper(screen != null ? MonitorId(dw, screen) : null, file);
            }
            finally { Marshal.ReleaseComObject(dw); }
            Log.Info($"Wallpaper: {Path.GetFileName(file)} on {(screen?.DeviceName ?? "every screen")}");
            return true;
        }
        catch (Exception ex) when (ex is COMException or InvalidCastException or IOException or JsonException or UnauthorizedAccessException)
        {
            Log.Warn($"Wallpaper: couldn't set {file} ({ex.Message})");
            return false;
        }
    }

    sealed class TestState
    {
        public Dictionary<string, string> Screens { get; set; } = new();
        public string? Fit { get; set; }
    }

    static TestState ReadTest(string file) =>
        File.Exists(file) ? JsonSerializer.Deserialize<TestState>(File.ReadAllText(file), Json.File) ?? new() : new();

    /// Windows names monitors by a device path; the one whose rectangle is this screen's.
    static string? MonitorId(IDesktopWallpaper dw, Screen screen)
    {
        uint n = dw.GetMonitorDevicePathCount();
        for (uint i = 0; i < n; i++)
        {
            string id;
            try { id = dw.GetMonitorDevicePathAt(i); } catch (COMException) { continue; }
            try
            {
                var r = dw.GetMonitorRECT(id);
                if (Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom) == screen.Bounds) return id;
            }
            catch (COMException) { /* a monitor that's off */ }
        }
        return null;
    }

    static IDesktopWallpaper Create() => (IDesktopWallpaper)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("C2CF3110-460E-4fc1-B9D0-8A1C0C9CC4BD"))!)!;

    [ComImport, Guid("B92B56A9-8B55-4E14-9A89-0199BBB6F93B"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDesktopWallpaper
    {
        void SetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string? monitorID, [MarshalAs(UnmanagedType.LPWStr)] string wallpaper);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetWallpaper([MarshalAs(UnmanagedType.LPWStr)] string monitorID);
        [return: MarshalAs(UnmanagedType.LPWStr)] string GetMonitorDevicePathAt(uint monitorIndex);
        uint GetMonitorDevicePathCount();
        Native.Win32.RECT GetMonitorRECT([MarshalAs(UnmanagedType.LPWStr)] string monitorID);
        void SetBackgroundColor(uint color);
        uint GetBackgroundColor();
        void SetPosition(uint position);
        uint GetPosition();
    }
}
