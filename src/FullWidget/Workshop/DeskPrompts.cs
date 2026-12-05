using System.Text;
using System.Text.Json;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// What the AI is told for "one sentence, a whole desk" (stage 5): what to answer and how, then
/// the facts — the screen, the themes, what the wallpaper looks like, the widgets it may use — and
/// the user's words. The same text is copied for free mode, where the user pastes it into any AI
/// chat and the JSON back. FullWidget lays the answer out itself (Core/DeskPlan.cs): from the
/// ninth of the screen each widget goes in, or, when the model sees the screen (a picture of it
/// with a grid on it), from the box it drew for each.
static class DeskPrompts
{
    /// A theme the AI may pick: installed, or on the market.
    public sealed record Theme(string Id, string Name, string About, string Cards, bool Market);

    /// Everything the AI is told besides the user's words.
    public sealed record Facts(double Width, double Height, double Scale, IReadOnlyList<Theme> Themes, string CurrentTheme,
        WallLook? Wall, bool Picture, IReadOnlyList<PlanEntry> Widgets, string Lang);

    const string Rules = """
        You arrange a Windows desktop for FullWidget, a desktop widget app, from what the user asks for in a sentence.

        Pick widgets from WIDGETS (only those), a theme from THEMES, and where each widget goes. {PLACE}

        Answer with one JSON object in a ```json code block, and nothing else:

        ```json
        {
          "name": "a short name for this desktop, in the user's language (2–6 words)",
          "theme": "an id from THEMES, or null to keep the user's theme",
          "look": { "accentColor": "#rrggbb" },
          "widgets": [
            { "id": "an id from WIDGETS", {WHERE}, "settings": { "key": "value" } }
          ],
          "missing": [
            { "what": "a widget the user asked for that WIDGETS can't do, in one sentence in the user's language", {WHERE_MISSING} }
          ],
          "note": "one or two sentences to the user in their language: what you made and why"
        }
        ```

        Rules:
        {PLACE_RULES}
        - settings: only the keys listed for that widget, each with a value of its type (for a select, one of its values). Leave out what can stay as it is; never make up a key.
        - look (all optional): accentColor, background, textColor ("#rrggbb"); backgroundOpacity (0–1); fontScale (0.8–1.6, bigger text); radius (0–40, rounder cards); style ("transparent" or "frosted"); shadow (true or false).
        - Choose what the request needs: usually 3 to 7 widgets, fewer when the user wants it simple. Don't fill the screen.
        - Keep the middle of the screen clear unless the user wants something there; corners and edges come first.
        - WALLPAPER tells which regions of the user's wallpaper are calm or busy, light or dark, and where faces are. Put widgets in calm regions and never in a region with a face; pick a theme and accent that read well there (dark cards on light parts, light text on dark ones; the suggested accent comes from the picture).
        - Widgets with "market": true aren't installed yet (FullWidget installs them); prefer installed ones that do the same.
        - "missing" is only for what no widget in WIDGETS can do; otherwise leave it empty.
        """;

    const string ByRegion = "FullWidget works out the exact positions itself: you only say which ninth of the screen each widget goes in and how big it is.";
    const string RegionRules = """
        - region: top-left, top, top-right, left, center, right, bottom-left, bottom, bottom-right (thirds of the screen across and down). At most 3 widgets in a region; FullWidget lines them up from the screen's edge inwards.
        - size: "s" (smaller), "m" (the widget's usual size) or "l" (larger: for people who want everything big).
        """;

    const string ByBox = "You see the screen in the picture that comes with this message: put each widget where it looks best on it, in a \"box\". FullWidget keeps your boxes; it only moves one that would be on another widget or on a face.";
    const string BoxRules = """
        - The picture is the screen as it is: the wallpaper as Windows shows it (without icons or windows), with a faint grid every 10% of its width and height, numbered along the top and the left edge.
        - box: [x, y, width, height] in percent of the screen (0–100) from its top-left corner, as on the picture. Make a widget about its usual size ("pct" in WIDGETS: its width and height in percent of this screen), bigger or smaller only when the user wants it. Keep 2% from the screen's edges and 2% between widgets, and line widgets up with each other.
        - Put widgets where the picture is plain (sky, a wall, an empty table, a dark part) and along its lines and edges; never over a face or what the picture is of.
        - region: the ninth the box is mostly in (top-left, top, top-right, left, center, right, bottom-left, bottom, bottom-right), for when FullWidget has to move it.
        - Add "avoid": the regions where the picture's subject is (a person, an animal, the main thing in it).
        """;

    /// The model is sent a picture of the screen, and places the widgets itself.
    static bool Sees(Facts f) => f.Picture && f.Wall?.Picture != null;

    static string Language(string lang) => lang switch { "zh-CN" => "Simplified Chinese (简体中文)", "en" => "English", _ => "Traditional Chinese (繁體中文)" };

    /// The first question: the rules and the facts as the system's words, the request as the user's.
    public static List<AiMessage> Ask(Facts f, string request) => new()
    {
        new AiMessage("system", Instructions(f)),
        new AiMessage("user", Data(f) + "\n\nTHE USER'S REQUEST (their words):\n" + request.Trim(), Sees(f) ? WallLooks.Sketch(f.Wall!.Picture!) : null),
    };

    /// Another sentence for the desk as it stands: the first question, the plan as the AI's answer,
    /// and what to change. A model that sees also gets the desk as it is now: the widgets' boxes,
    /// numbered, over the screen.
    public static List<AiMessage> Change(Facts f, string request, IReadOnlyList<string> before, DeskPlan plan, string change)
    {
        bool sees = Sees(f);
        var msgs = Ask(f, request);
        msgs.Add(new AiMessage("assistant", "```json\n" + DeskPlans.ToJson(plan, boxes: sees) + "\n```"));
        var now = sees ? plan.Widgets.Where(w => w.Placed != null).ToList() : new();
        if (now.Count == 0) msgs.Add(new AiMessage("user", ChangeText(before, change)));
        else
            msgs.Add(new AiMessage("user",
                "The picture with this message is the desktop as it is now, each widget's box numbered: " + string.Join(", ", now.Select((w, i) => $"{i + 1} {w.Id}")) + ".\n"
                + ChangeText(before, change), WallLooks.Sketch(f.Wall!.Picture!, now.Select(w => w.Placed!).ToList())));
        return msgs;
    }

    static string ChangeText(IReadOnlyList<string> before, string change) =>
        (before.Count > 0 ? "Changes asked for before (already in the JSON above): " + string.Join(" / ", before.Select(b => b.Trim())) + "\n" : "")
        + "Change this desktop: " + change.Trim() + "\nAnswer with the whole JSON again, in the same format; keep what this doesn't change.";

    /// For free mode: all of it in one text to paste into an AI chat.
    public static string ForCopy(Facts f, string request, IReadOnlyList<string>? before = null, DeskPlan? plan = null, string? change = null)
    {
        var sb = new StringBuilder();
        sb.AppendLine(Instructions(f with { Picture = false }));
        sb.AppendLine();
        sb.AppendLine(Data(f with { Picture = false }));
        sb.AppendLine();
        sb.AppendLine("THE USER'S REQUEST (their words):");
        sb.AppendLine(request.Trim());
        if (plan != null && change != null)
        {
            sb.AppendLine();
            sb.AppendLine("The desktop so far:");
            sb.AppendLine("```json");
            sb.AppendLine(DeskPlans.ToJson(plan));
            sb.AppendLine("```");
            sb.AppendLine(ChangeText(before ?? Array.Empty<string>(), change));
        }
        return sb.ToString();
    }

    static string Instructions(Facts f)
    {
        bool sees = Sees(f);
        return Rules.Replace("{PLACE_RULES}", sees ? BoxRules : RegionRules)
                   .Replace("{PLACE}", sees ? ByBox : ByRegion)
                   .Replace("{WHERE}", sees ? "\"box\": [74, 3, 23, 16], \"region\": \"top-right\"" : "\"region\": \"top-right\", \"size\": \"m\"")
                   .Replace("{WHERE_MISSING}", sees ? "\"box\": [3, 40, 18, 15], \"region\": \"left\"" : "\"region\": \"left\", \"size\": \"m\"")
            + $"\n\nWrite the name, the note and \"missing\" in {Language(f.Lang)}.";
    }

    /// The facts, one JSON line for each thing so they stay short.
    static string Data(Facts f)
    {
        var sb = new StringBuilder();
        sb.AppendLine("SCREEN: " + JsonSerializer.Serialize(new { width = Math.Round(f.Width), height = Math.Round(f.Height), unit = "DIP", scale = f.Scale }));
        sb.AppendLine();
        sb.AppendLine("THEMES (\"cards\": how widgets look in it):");
        foreach (var t in f.Themes) sb.AppendLine(Line(new { id = t.Id, name = t.Name, about = Cut(t.About, 90), cards = t.Cards, market = t.Market ? true : (bool?)null }));
        sb.AppendLine("The user's theme now: " + f.CurrentTheme);
        sb.AppendLine();
        if (f.Wall is { } w)
        {
            var regions = new Dictionary<string, string>();
            for (int n = 0; n < 9; n++) regions[DeskPlans.Regions[n]] = w.DetailWord(n) + ", " + w.LightWord(n);
            var faces = w.Faces.Select(r => DeskPlans.Regions[WallLooks.NinthOf(r.Cx, r.Cy, f.Width, f.Height)]).Distinct().ToList();
            sb.AppendLine("WALLPAPER: " + Line(new
            {
                regions,
                faces = w.FacesChecked ? faces : null,
                colors = w.Colors,
                suggestedAccent = w.Accent,
            }));
        }
        else sb.AppendLine("WALLPAPER: none (a solid colour, a slideshow or Spotlight): any region will do.");
        sb.AppendLine();
        bool sees = Sees(f);
        sb.AppendLine(sees ? "WIDGETS (one a line; size is its usual width × height in DIP, pct the same in percent of this screen):" : "WIDGETS (one a line; size is its usual width × height in DIP):");
        foreach (var e in f.Widgets)
        {
            var settings = new Dictionary<string, string>();
            foreach (var s in e.Settings)
                if (Describe(s) is { } d) settings[s.Key] = d;
            sb.AppendLine(Line(new
            {
                id = e.Id,
                name = e.Name,
                about = Cut(e.About, 90),
                size = new[] { Math.Round(e.Size.Width), Math.Round(e.Size.Height) },
                pct = sees ? new[] { Math.Round(e.Size.Width / f.Width * 100, 1), Math.Round(e.Size.Height / f.Height * 100, 1) } : null,
                settings = settings.Count > 0 ? settings : null,
                market = e.Installed ? (bool?)null : true,
            }));
        }
        return sb.ToString().TrimEnd();
    }

    /// A setting as the AI is shown it: "toggle (24 小時制)", "select: \"c\"|\"f\" (單位)", "number 1–60".
    static string? Describe(SettingSpec s)
    {
        string label = Text.Pick(s.Label, "");
        string tail = label.Length > 0 ? $" ({Cut(label, 30)})" : "";
        switch (s.Type)
        {
            case "file":
            case "folder":
                return null;
            case "select":
                if (s.Options is not { Count: > 0 } opts) return null;
                return "select: " + string.Join("|", opts.Take(24).Select(o => o.Value.GetRawText())) + tail;
            case "number":
            case "slider":
                return "number" + (s.Min != null || s.Max != null ? $" {s.Min?.ToString() ?? ""}–{s.Max?.ToString() ?? ""}" : "") + tail;
            default:
                return s.Type + tail;
        }
    }

    static readonly JsonSerializerOptions Compact = new(Json.Web) { Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };

    static string Line(object o) => JsonSerializer.Serialize(o, Compact);

    static string Cut(string s, int max)
    {
        s = s.ReplaceLineEndings(" ").Trim();
        return s.Length > max ? s[..max] + "…" : s;
    }
}
