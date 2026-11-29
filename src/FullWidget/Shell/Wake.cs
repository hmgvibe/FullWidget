using System.Runtime.InteropServices;
using FullWidget.Core;
using Microsoft.Win32;

namespace FullWidget.Shell;

/// Says when widgets may have missed something and should fetch again: the PC woke from sleep,
/// or the internet came back after being away. The news waits until Windows says the internet
/// can be reached (at most a minute, for networks where Windows can't tell), and a few seconds
/// more, so a widget's request doesn't fail on a network that is still connecting.
sealed class Wake : IDisposable
{
    const long Settle = 3000, MaxWait = 60_000, MinGap = 20_000;

    readonly Action<string> fire;
    readonly Func<bool?> probe;
    readonly INetworkListManager? nlm;
    bool online;
    volatile bool resumed;      // set on the system events thread, read in Tick
    string? pending;            // "resume" or "network": a wake waiting for the internet
    long pendingAt, firedAt = -MinGap;

    /// probe: for tests, instead of asking Windows whether the internet can be reached.
    public Wake(Action<string> fire, Func<bool?>? probe = null)
    {
        this.fire = fire;
        if (probe == null)
        {
            try { nlm = (INetworkListManager?)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("DCB00C01-570F-4A9B-8D69-199FDBA5723B"))!); }
            catch (Exception ex) { Log.Warn($"Wake: Windows' network status unavailable ({ex.Message})"); }
        }
        this.probe = probe ?? Online;
        var now = this.probe();
        online = now ?? true;
        Log.Info($"Wake: Windows says the internet is {(now is bool b ? (b ? "reachable" : "not reachable") : "unknown")}");
        SystemEvents.PowerModeChanged += OnPowerModeChanged;
    }

    void OnPowerModeChanged(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode == PowerModes.Resume) resumed = true;
    }

    /// True when Windows can reach the internet, null when it can't say.
    bool? Online()
    {
        try { return nlm?.IsConnectedToInternet; }
        catch (Exception) { return null; }
    }

    /// Called every second or two, on the UI thread.
    public void Tick()
    {
        long now = Environment.TickCount64;
        bool? on = probe();
        if (resumed) { resumed = false; pending = "resume"; pendingAt = now; }
        else if (on == true && !online && pending == null) { pending = "network"; pendingAt = now; }
        if (on is bool b) online = b;

        if (pending == null || now - pendingAt < Settle) return;
        if (on == false && now - pendingAt < MaxWait) return; // still connecting
        var reason = pending;
        pending = null;
        if (now - firedAt < MinGap) return; // a network going up and down: once is enough
        firedAt = now;
        fire(reason);
    }

    public void Dispose()
    {
        SystemEvents.PowerModeChanged -= OnPowerModeChanged;
        if (nlm != null) Marshal.ReleaseComObject(nlm);
    }

    /// Windows' Network List Manager; only IsConnectedToInternet is used.
    [ComImport, Guid("DCB00000-570F-4A9B-8D69-199FDBA5723B"), InterfaceType(ComInterfaceType.InterfaceIsDual)]
    interface INetworkListManager
    {
        // the slots before it, in order; never called
        void GetNetworks();
        void GetNetwork();
        void GetNetworkConnections();
        void GetNetworkConnection();
        bool IsConnectedToInternet { [return: MarshalAs(UnmanagedType.VariantBool)] get; }
    }
}
