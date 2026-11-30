using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// The AI services' keys: encrypted with Windows' DPAPI for this Windows account, in LocalDir
/// (ai-keys.json, one entry per service). LocalDir isn't backed up, desks never read it, and the
/// keys are never written to the log. Only FullWidget's own process reads them, to send a request.
///
/// Each key belongs to the address it was given for (its host, sealed in with the key): when a
/// service's address changes (the market's list, or the user's own), the key isn't sent to the
/// new one until the user enters it again there.
static class AiKeys
{
    static string File => Path.Combine(Paths.LocalDir, "ai-keys.json");
    const string Format = "fw1";

    /// "api.deepseek.com" from "https://api.deepseek.com/v1"; "" when it isn't an address.
    public static string HostOf(string? address) =>
        Uri.TryCreate(address ?? "", UriKind.Absolute, out var u) && u.Host.Length > 0 ? u.Authority.ToLowerInvariant() : "";

    /// The key for this service at this address, or null (none, or given for another address).
    public static string? Get(string provider, string address)
    {
        var (host, key) = Read(provider);
        return key != null && host == HostOf(address) && host.Length > 0 ? key : null;
    }

    public static bool Has(string provider, string address) => Get(provider, address) != null;

    /// The address a kept key was given for, or null.
    public static string? HostFor(string provider) => Read(provider).Key != null ? Read(provider).Host : null;

    static (string Host, string? Key) Read(string provider)
    {
        if (!Load().TryGetValue(provider, out var b64)) return ("", null);
        try
        {
            var parts = Encoding.UTF8.GetString(Unprotect(Convert.FromBase64String(b64))).Split('\n', 3);
            return parts.Length == 3 && parts[0] == Format ? (parts[1], parts[2]) : ("", null);
        }
        catch (Exception ex) when (ex is FormatException or CryptographicFailure)
        {
            Log.Warn($"Workshop: the key for {provider} can't be read on this account");
            return ("", null);
        }
    }

    /// Keeps a key (encrypted, with the address it is for), or forgets it (null or empty).
    public static void Set(string provider, string address, string? key)
    {
        var all = Load();
        if (string.IsNullOrWhiteSpace(key)) all.Remove(provider);
        else
        {
            string host = HostOf(address);
            if (host.Length == 0) throw new ArgumentException("no address for the key");
            all[provider] = Convert.ToBase64String(Protect(Encoding.UTF8.GetBytes($"{Format}\n{host}\n{key.Trim()}")));
        }
        Directory.CreateDirectory(Paths.LocalDir);
        Json.WriteAtomic(File, JsonSerializer.Serialize(all, Json.File));
        try { System.IO.File.Delete(File + ".bak"); } catch (IOException) { } // the copy before it held the old key
        Log.Info($"Workshop: key for {provider} {(string.IsNullOrWhiteSpace(key) ? "removed" : "saved")}");
    }

    static Dictionary<string, string> Load()
    {
        try { return System.IO.File.Exists(File) ? JsonSerializer.Deserialize<Dictionary<string, string>>(System.IO.File.ReadAllText(File)) ?? new() : new(); }
        catch (Exception ex) when (ex is JsonException or IOException) { return new(); }
    }

    // ── DPAPI (CryptProtectData), for the current user ──

    sealed class CryptographicFailure(string m) : Exception(m);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct Blob { public int Size; public IntPtr Data; }

    [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CryptProtectData(ref Blob input, string? description, IntPtr entropy, IntPtr reserved, IntPtr prompt, int flags, ref Blob output);

    [DllImport("crypt32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    static extern bool CryptUnprotectData(ref Blob input, IntPtr description, IntPtr entropy, IntPtr reserved, IntPtr prompt, int flags, ref Blob output);

    [DllImport("kernel32.dll")] static extern IntPtr LocalFree(IntPtr mem);

    const int CRYPTPROTECT_UI_FORBIDDEN = 0x1;

    static byte[] Protect(byte[] data) => Run(data, true);
    static byte[] Unprotect(byte[] data) => Run(data, false);

    static byte[] Run(byte[] data, bool protect)
    {
        var input = new Blob { Size = data.Length, Data = Marshal.AllocHGlobal(data.Length) };
        var output = new Blob();
        try
        {
            Marshal.Copy(data, 0, input.Data, data.Length);
            bool ok = protect
                ? CryptProtectData(ref input, "FullWidget AI key", IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CRYPTPROTECT_UI_FORBIDDEN, ref output)
                : CryptUnprotectData(ref input, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CRYPTPROTECT_UI_FORBIDDEN, ref output);
            if (!ok) throw new CryptographicFailure($"DPAPI error {Marshal.GetLastWin32Error()}");
            var result = new byte[output.Size];
            Marshal.Copy(output.Data, result, 0, output.Size);
            return result;
        }
        finally
        {
            Marshal.FreeHGlobal(input.Data);
            if (output.Data != IntPtr.Zero) LocalFree(output.Data);
        }
    }
}
