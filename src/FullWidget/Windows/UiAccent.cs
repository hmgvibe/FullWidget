using System.Globalization;
using System.Text.Json;
using FullWidget.Core;
using Microsoft.Web.WebView2.Core;

namespace FullWidget.Windows;

/// The colour of FullWidget's own windows (設定 → 一般 → 主題色): the control center, both workshops,
/// the guide and the menus. Their pages draw everything in it with --accent, --accent-rgb and
/// --accent-ink, which are set here: before a page draws, and at once when the colour changes.
/// Widgets aren't part of it; theirs come from the theme.
static class UiAccent
{
    public const string Default = "#7de2c4", System = "system";

    /// --accent, the same as "r g b" for see-through mixes, and the text on it.
    public sealed record Colors(string Accent, string Rgb, string Ink);

    public static Colors Now { get; private set; } = Of(null, Default);

    static event Action? Changed;

    /// What to keep for a colour picked: null is the default; throws on what isn't a colour.
    public static string? Clean(string? picked)
    {
        var s = picked?.Trim().ToLowerInvariant();
        if (string.IsNullOrEmpty(s) || s == Default) return null;
        if (s == System) return s;
        return s.Length == 7 && s[0] == '#' && s.Skip(1).All(Uri.IsHexDigit) ? s : throw new ArgumentException($"not a colour: {picked}");
    }

    /// The colours for a setting (what isn't a colour, in a config.json edited by hand, is the default).
    /// The accent is also text and thin lines on graphite, so one too dark for that is made lighter.
    public static Colors Of(string? setting, string windows)
    {
        string hex;
        try { hex = Clean(setting) ?? Default; } catch (ArgumentException) { hex = Default; }
        if (hex == System) hex = Appearance.ParseColor(windows) is null ? Default : windows;
        if (hex == Default) return new(Default, "125 226 196", "#0b1512");
        var (r, g, b) = Appearance.ParseColor(hex)!.Value;
        double[] c = { r, g, b };
        for (double l = (Math.Max(r, Math.Max(g, b)) + Math.Min(r, Math.Min(g, b))) / 510.0; l <= 1 && Contrast(c, Raise) < 5; l += 0.01)
            c = Lit(r, g, b, l);
        var ink = c.Select(v => v * 0.08).ToArray();
        return new(Hex(c), string.Join(' ', c.Select(v => ((int)Math.Round(v)).ToString(CultureInfo.InvariantCulture))), Hex(ink));
    }

    static readonly double[] Raise = { 0x1b, 0x1f, 0x26 }; // --raise, the lightest surface it's on

    /// The same hue and saturation (HSL) at another lightness: mixed with white it would turn grey.
    static double[] Lit(double r, double g, double b, double l)
    {
        double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b)), chroma = max - min;
        double was = (max + min) / 510, room = 1 - Math.Abs(2 * was - 1);
        double now = room > 0 ? chroma / 255 / room * (1 - Math.Abs(2 * l - 1)) : 0, low = l - now / 2;
        return new[] { r, g, b }.Select(v => Math.Clamp((low + (chroma > 0 ? (v - min) / chroma * now : 0)) * 255, 0, 255)).ToArray();
    }

    static string Hex(double[] c) => "#" + string.Concat(c.Select(v => ((int)Math.Round(v)).ToString("x2")));

    public static double Contrast(double[] a, double[] b)
    {
        static double L(double[] c)
        {
            static double F(double v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.Pow((v + 0.055) / 1.055, 2.4); }
            return 0.2126 * F(c[0]) + 0.7152 * F(c[1]) + 0.0722 * F(c[2]);
        }
        double x = L(a), y = L(b);
        return (Math.Max(x, y) + 0.05) / (Math.Min(x, y) + 0.05);
    }

    /// The setting or Windows' own colour changed.
    public static void Use(string? setting)
    {
        var next = Of(setting, Themes.SystemAccent);
        if (next == Now) return;
        Now = next;
        Changed?.Invoke();
    }

    /// Gives a window's pages the colours; before its first page is opened.
    public static async Task AttachAsync(CoreWebView2 core)
    {
        string? id = await core.AddScriptToExecuteOnDocumentCreatedAsync(PageScript(Now));
        async void Update()
        {
            try
            {
                var now = Now;
                _ = core.ExecuteScriptAsync($"window.__fwAccent && window.__fwAccent({Data(now)})");
                // for the page after a reload
                var old = id;
                id = null;
                if (old != null) core.RemoveScriptToExecuteOnDocumentCreated(old);
                var added = await core.AddScriptToExecuteOnDocumentCreatedAsync(PageScript(now));
                if (id != null) core.RemoveScriptToExecuteOnDocumentCreated(id); // changed again meanwhile
                id = added;
            }
            catch (Exception ex) when (ex is InvalidOperationException or ObjectDisposedException or global::System.Runtime.InteropServices.COMException)
            {
                Changed -= Update; // the window is gone
            }
        }
        Changed += Update;
    }

    static string Data(Colors c) => JsonSerializer.Serialize(new[] { c.Accent, c.Rgb, c.Ink });

    /// Runs in every page of the window: only FullWidget's own take it, not the widgets shown in them.
    /// The workshops' stage is a page in a frame; the page around it passes a change on.
    static string PageScript(Colors c) => """
        (() => {
          // the widgets on the workshops' stage are pages of its host too, one frame further in
          const stage = "https://stage.fullwidget.local";
          if (window === top ? !/^(app|docs|menu|workshop)\.fullwidget\.local$/.test(location.host) : location.origin !== stage || parent !== top) return;
          let now = COLORS;
          const put = () => {
            const root = document.documentElement;
            if (root) ["--accent", "--accent-rgb", "--accent-ink"].forEach((name, i) => root.style.setProperty(name, now[i]));
            return !!root;
          };
          if (!put()) new MutationObserver((_, o) => { if (put()) o.disconnect(); }).observe(document, { childList: true });
          if (window === top) window.__fwAccent = (c) => {
            now = c;
            put();
            document.querySelectorAll("iframe").forEach((f) => { if (f.src.startsWith(stage + "/")) f.contentWindow.postMessage({ fwAccent: c }, stage); });
          };
          else addEventListener("message", (e) => {
            if (e.source === parent && e.origin === "https://workshop.fullwidget.local" && e.data && Array.isArray(e.data.fwAccent)) { now = e.data.fwAccent; put(); }
          });
        })();
        """.Replace("COLORS", Data(c));
}
