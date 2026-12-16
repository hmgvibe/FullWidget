using System.Text;
using FullWidget.Core;

namespace FullWidget.Workshop;

/// What the AI workshop asks an AI: what FullWidget widgets are (templates/ai/guide.md and the
/// SDK's type definitions), the rules, the user's words, the widget's files, and how to answer
/// (Workshop/Replies.cs reads the answer).
static class Prompts
{
    /// How the answer is to come back: whole files (a new widget; any change in free mode, where
    /// rewriting a file is the surest), or search/replace blocks (a change through the API).
    public enum Answer { WholeFiles, Edits }

    /// What every request starts with: the guide, the types, the rules. In free mode it goes at
    /// the top of the text the user copies; through the API it is the system message.
    /// theme: what's made is a theme from scratch (templates/ai/theme.md, the standard it meets).
    public static string Basics(bool theme = false)
    {
        var sb = new StringBuilder();
        if (theme)
        {
            sb.AppendLine("You are helping someone design a theme for FullWidget, a desktop widget app for Windows: the look of every widget on their desktop. Read this guide, then do what they ask.");
            sb.AppendLine();
            sb.AppendLine(ReadOr(Path.Combine(Paths.TemplatesDir, "ai", "theme.md"), ""));
            return sb.ToString();
        }
        sb.AppendLine("You are helping someone make a widget for FullWidget, a desktop widget app for Windows. Read this guide, then do what they ask.");
        sb.AppendLine();
        sb.AppendLine(ReadOr(Path.Combine(Paths.TemplatesDir, "ai", "guide.md"), ""));
        var dts = ReadOr(Path.Combine(Paths.SdkDir, "widget.d.ts"), "");
        if (dts.Length > 0)
        {
            sb.AppendLine("## The widget object's types (sdk/widget.d.ts)");
            sb.AppendLine();
            sb.AppendLine("```ts");
            sb.AppendLine(dts.TrimEnd());
            sb.AppendLine("```");
        }
        return sb.ToString();
    }

    static string ReadOr(string file, string or) => File.Exists(file) ? File.ReadAllText(file) : or;

    static string Language(string lang) => lang switch
    {
        "zh-CN" => "Simplified Chinese (zh-CN)",
        "en" => "English",
        _ => "Traditional Chinese (zh-TW)",
    };

    static void HowToAnswer(StringBuilder sb, Answer answer, bool fresh, string lang, bool theme)
    {
        sb.AppendLine("## How to answer");
        sb.AppendLine();
        sb.AppendLine($"Say in a sentence or two what you did, in {Language(lang)}. Then the files:");
        if (answer == Answer.WholeFiles)
        {
            sb.AppendLine(theme
                ? (fresh ? "- Both files, in full" : "- Each file you change, in full (the whole file, not just the changed part)") +
                  ", each in its own fenced code block that names the file after the language: ```json theme.json and ```css theme.css." + (fresh ? "" : " Leave out files you don't change.")
                : fresh
                ? "- Every file of the widget, in full, each in its own fenced code block that names the file after the language, like ```json widget.json, ```html index.html, ```css style.css, ```js main.js."
                : "- Each file you change, in full (the whole file, not just the changed part), each in its own fenced code block that names the file after the language, like ```js main.js. Leave out files you don't change.");
        }
        else
        {
            sb.AppendLine("- For each change, the file's name on a line of its own, then a search/replace block:");
            sb.AppendLine();
            sb.AppendLine(theme ? "theme.css" : "main.js");
            sb.AppendLine("<<<<<<< SEARCH");
            sb.AppendLine("(lines exactly as they are in the file now, enough to be found once)");
            sb.AppendLine("=======");
            sb.AppendLine("(the same lines as they should become)");
            sb.AppendLine(">>>>>>> REPLACE");
            sb.AppendLine();
            sb.AppendLine("- A new file: its name, then a block with an empty SEARCH part.");
        }
        sb.AppendLine(theme
            ? "- Keep the id in theme.json as it is. Write the theme's name and description in " + Language(lang) + "."
            : "- Keep the id in widget.json as it is. Write the widget's own text in " + Language(lang) + ".");
    }

    static void Files(StringBuilder sb, IReadOnlyDictionary<string, string> files, bool theme)
    {
        sb.AppendLine(theme ? "## The theme's files now" : "## The widget's files now");
        sb.AppendLine();
        foreach (var (path, text) in files.OrderBy(f => Order(f.Key)).ThenBy(f => f.Key, StringComparer.Ordinal))
        {
            string lang = Path.GetExtension(path).TrimStart('.').ToLowerInvariant() switch { "js" or "mjs" => "js", "htm" => "html", var e => e };
            string fence = text.Contains("```") ? "````" : "```";
            sb.AppendLine($"{fence}{lang} {path}");
            sb.AppendLine(text.TrimEnd('\n', '\r'));
            sb.AppendLine(fence);
            sb.AppendLine();
        }
    }

    static int Order(string path) => path.ToLowerInvariant() switch { "widget.json" or "theme.json" => 0, "index.html" => 1, "style.css" => 2, "main.js" => 3, _ => 4 };

    /// A request about the widget: make it (fresh: the files are only the template), or change it.
    public static string Request(string request, IReadOnlyDictionary<string, string> files, bool fresh, Answer answer, string lang, bool theme = false)
    {
        var sb = new StringBuilder();
        sb.AppendLine(fresh ? "## What to make" : "## What to change");
        sb.AppendLine();
        sb.AppendLine(request.Trim());
        sb.AppendLine();
        if (fresh) sb.AppendLine(theme
            ? "The files below are a plain placeholder that shows every variable to set. Keep their structure, not their look: replace every value with your design's."
            : "Start from the files below (FullWidget's template) and replace whatever doesn't fit.");
        Files(sb, files, theme);
        HowToAnswer(sb, answer, fresh, lang, theme);
        return sb.ToString();
    }

    /// The problems FullWidget found after the last answer, to fix.
    public static string Fix(IEnumerable<string> problems, IReadOnlyDictionary<string, string> files, Answer answer, string lang, bool theme = false)
    {
        var sb = new StringBuilder();
        sb.AppendLine("## Fix these problems");
        sb.AppendLine();
        sb.AppendLine($"FullWidget checked the {(theme ? "theme" : "widget")} after your last answer and found:");
        sb.AppendLine();
        foreach (var p in problems) sb.AppendLine("- " + p);
        sb.AppendLine();
        Files(sb, files, theme);
        HowToAnswer(sb, answer, fresh: false, lang, theme);
        return sb.ToString();
    }

    /// The part of the widget the user pointed at in the preview (Workshop/Pick in the page).
    public sealed record Pointed(string Selector, string Html, string Styles, string Rules);

    public static string PointAt(string request, Pointed p, IReadOnlyDictionary<string, string> files, Answer answer, string lang)
    {
        var sb = new StringBuilder();
        sb.AppendLine("## What to change");
        sb.AppendLine();
        sb.AppendLine(request.Trim());
        sb.AppendLine();
        sb.AppendLine("## The part of the widget this is about");
        sb.AppendLine();
        sb.AppendLine($"The user pointed at `{p.Selector}` in the running widget.");
        sb.AppendLine();
        sb.AppendLine("Its HTML (as it is now, in the page):");
        sb.AppendLine("```html");
        sb.AppendLine(p.Html.Length > 3000 ? p.Html[..3000] + "\n<!-- … cut short -->" : p.Html);
        sb.AppendLine("```");
        if (p.Styles.Length > 0)
        {
            sb.AppendLine("Its computed style (what matters):");
            sb.AppendLine("```css");
            sb.AppendLine(p.Styles);
            sb.AppendLine("```");
        }
        if (p.Rules.Length > 0)
        {
            sb.AppendLine("The CSS rules that apply to it, and where they are:");
            sb.AppendLine("```css");
            sb.AppendLine(p.Rules);
            sb.AppendLine("```");
        }
        sb.AppendLine();
        Files(sb, files, theme: false);
        HowToAnswer(sb, answer, fresh: false, lang, theme: false);
        return sb.ToString();
    }

    /// Free mode: everything in one text to copy into any AI chat.
    public static string ForCopy(string request, bool theme = false) => Basics(theme) + "\n---\n\n" + request;
}
